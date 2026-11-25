import type { PoolClient } from "pg";
import { ErrorNegocio } from "@/lib/api/errores";

//lógica de inventario compartida por crear (POST) y editar (PUT) ventas.
//todas las funciones deben llamarse dentro de una transacción (BEGIN ... COMMIT).

export const ESTADOS_VENTA_EDITABLES = ["completada", "pendiente"] as const;
export type EstadoVentaEditable = (typeof ESTADOS_VENTA_EDITABLES)[number];

/** error de negocio de ventas (alias del error común de la API) */
export const ErrorVenta = ErrorNegocio;

export function esEstadoEditable(estado: unknown): estado is EstadoVentaEditable {
  return ESTADOS_VENTA_EDITABLES.includes(estado as EstadoVentaEditable);
}

export interface ItemVentaInput {
  producto_id: number;
  cantidad: number;
  precio: number;
  datos_extra?: Record<string, any> | null;
}

const redondear = (n: number, decimales = 4) => parseFloat(n.toFixed(decimales));

/**
 * B08: el total se calcula en el servidor a partir de las líneas, no se confía
 * en el que manda el navegador. valida precios y descuento.
 */
export function calcularTotales(items: ItemVentaInput[], descuentoInput: unknown) {
  let subtotal = 0;
  for (const item of items) {
    const precio = Number(item.precio);
    const cantidad = Number(item.cantidad);
    if (!Number.isFinite(precio) || precio < 0) {
      throw new ErrorNegocio("Precio inválido en uno de los productos");
    }
    if (!Number.isFinite(cantidad)) {
      throw new ErrorNegocio("Cantidad inválida en uno de los productos");
    }
    subtotal += cantidad * precio;
  }
  subtotal = redondear(subtotal, 2);

  const descuento =
    descuentoInput === undefined || descuentoInput === null || descuentoInput === ""
      ? 0
      : Number(descuentoInput);
  if (!Number.isFinite(descuento) || descuento < 0) {
    throw new ErrorNegocio("El descuento no puede ser negativo");
  }
  if (descuento > subtotal) {
    throw new ErrorNegocio("El descuento no puede ser mayor al total");
  }

  return { subtotal, descuento, total: redondear(subtotal - descuento, 2) };
}

/**
 * descuenta el inventario de un ítem (stock, serial o envase abierto) y
 * registra su línea en detalle_ventas con el costo del momento.
 */
export async function aplicarItemVenta(
  client: PoolClient,
  ventaId: number | string,
  item: ItemVentaInput
) {
  //FOR UPDATE: bloquea el producto hasta el COMMIT para que dos ventas
  //simultáneas no lean el mismo stock
  const prodRes = await client.query(
    `SELECT stock, tipo, nombre, costo, permite_fraccion, atributos, requiere_serial
     FROM productos WHERE id = $1 FOR UPDATE`,
    [item.producto_id]
  );
  if (prodRes.rows.length === 0) {
    throw new ErrorVenta(`Producto ID ${item.producto_id} no encontrado`);
  }

  const producto = prodRes.rows[0];
  const atributos = producto.atributos || {};
  const cantidad = Number(item.cantidad);
  const esLiquido = !!producto.permite_fraccion;
  const capacidad = parseFloat(atributos.capacidad || 1);
  const unidadMedida = atributos.unidad_medida || "Unidades";

  if (!(cantidad > 0)) {
    throw new ErrorVenta(`Cantidad inválida para ${producto.nombre}`);
  }
  //B10: solo los productos fraccionables (líquidos) se venden por partes
  if (producto.tipo === "producto" && !esLiquido && !Number.isInteger(cantidad)) {
    throw new ErrorVenta(
      `${producto.nombre} se vende por unidades completas (cantidad: ${cantidad})`
    );
  }
  if (producto.requiere_serial && cantidad !== 1) {
    throw new ErrorVenta(
      `Los productos con número de serie se venden de uno en uno (${producto.nombre})`
    );
  }

  //copia para no arrastrar datos de una versión anterior de la venta (al editar)
  const datosExtra: Record<string, any> = { ...(item.datos_extra || {}) };
  delete datosExtra.created_parcial_id;

  const tieneCostoCustom =
    datosExtra.costo_custom !== undefined && datosExtra.costo_custom !== null;
  let costoUnitario = tieneCostoCustom
    ? parseFloat(datosExtra.costo_custom) || 0
    : parseFloat(producto.costo) || 0;

  //en líquidos la cantidad va en unidad de medida (litros): el costo también
  if (!tieneCostoCustom && esLiquido && capacidad > 0) {
    costoUnitario = costoUnitario / capacidad;
  }

  if (producto.requiere_serial) {
    const serial = datosExtra.numero_serie;
    if (!serial) {
      throw new ErrorVenta(`El producto ${producto.nombre} requiere un número de serie.`);
    }

    const serialRes = await client.query(
      `UPDATE existencias_serializadas
       SET estado = 'vendido', venta_id = $1, updated_at = NOW()
       WHERE serial = $2 AND producto_id = $3
         AND estado = 'disponible' AND activo = true`,
      [ventaId, serial, item.producto_id]
    );
    if (serialRes.rowCount === 0) {
      throw new ErrorVenta(
        `El serial ${serial} de ${producto.nombre} no está disponible o ya fue vendido.`,
        409
      );
    }
  } else if (producto.tipo === "producto") {
    if (datosExtra.es_item_parcial && datosExtra.parcial_id) {
      const parcialRes = await client.query(
        `SELECT cantidad_restante FROM inventario_parcial
         WHERE id = $1 AND producto_id = $2 AND activo = true
         FOR UPDATE`,
        [datosExtra.parcial_id, item.producto_id]
      );
      const restante = parcialRes.rows.length
        ? parseFloat(parcialRes.rows[0].cantidad_restante)
        : 0;
      if (restante + 1e-9 < cantidad) {
        throw new ErrorVenta(
          `El item abierto de ${producto.nombre} ya no tiene suficiente cantidad. Disponible: ${restante}`,
          409
        );
      }

      await client.query(
        `UPDATE inventario_parcial
         SET cantidad_restante = cantidad_restante - $1,
             activo = (cantidad_restante - $1) > 0.01
         WHERE id = $2`,
        [cantidad, datosExtra.parcial_id]
      );
    } else {
      //envases completos que hay que sacar de bodega
      let envases = cantidad;
      let remanente = 0;
      if (esLiquido && capacidad > 0) {
        envases = Math.ceil(redondear(cantidad / capacidad, 6));
        remanente = redondear(envases * capacidad - cantidad);
      }

      const stock = Number(producto.stock);
      if (stock < envases) {
        throw new ErrorVenta(
          `Stock insuficiente para ${producto.nombre}. Disponibles: ${stock}`,
          409
        );
      }

      await client.query("UPDATE productos SET stock = stock - $1 WHERE id = $2", [
        envases,
        item.producto_id,
      ]);

      if (remanente > 0) {
        const codigoRef = `OPEN-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        const parcRes = await client.query(
          `INSERT INTO inventario_parcial (producto_id, cantidad_restante, codigo_referencia)
           VALUES ($1, $2, $3) RETURNING id`,
          [item.producto_id, remanente, codigoRef]
        );
        datosExtra.created_parcial_id = parcRes.rows[0].id;
      }
    }
  }

  if (esLiquido) {
    datosExtra.unidad_medida = unidadMedida;
    datosExtra.es_liquido = true;
  }

  await client.query(
    `INSERT INTO detalle_ventas
       (venta_id, producto_id, cantidad, precio_unitario, costo_unitario, subtotal, datos_extra)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      ventaId,
      item.producto_id,
      cantidad,
      item.precio,
      costoUnitario,
      cantidad * item.precio,
      JSON.stringify(datosExtra),
    ]
  );
}

/** devuelve al inventario todo lo que descontó una venta (anular o editar) */
export async function restaurarStock(client: PoolClient, ventaId: number | string) {
  const detallesRes = await client.query(
    `SELECT d.id, d.producto_id, d.cantidad, d.datos_extra,
            p.tipo, p.permite_fraccion, p.atributos, p.requiere_serial
     FROM detalle_ventas d
     JOIN productos p ON d.producto_id = p.id
     WHERE d.venta_id = $1`,
    [ventaId]
  );

  for (const item of detallesRes.rows) {
    const datosExtra = item.datos_extra || {};
    const capacidad = parseFloat(item.atributos?.capacidad || 1);
    const esLiquido = item.permite_fraccion;

    if (item.requiere_serial) {
      const serial = datosExtra.numero_serie || datosExtra.codigo_bateria;
      if (serial) {
        await client.query(
          `UPDATE existencias_serializadas
           SET estado = 'disponible', venta_id = NULL, updated_at = NOW()
           WHERE producto_id = $1 AND serial = $2`,
          [item.producto_id, serial]
        );
      }
    } else if (item.tipo === "producto") {
      if (datosExtra.es_item_parcial && datosExtra.parcial_id) {
        await client.query(
          `UPDATE inventario_parcial
           SET cantidad_restante = cantidad_restante + $1, activo = true
           WHERE id = $2`,
          [item.cantidad, datosExtra.parcial_id]
        );
      } else {
        const cantidad = Number(item.cantidad);

        //B09: si la venta abrió un envase, el líquido vendido regresa a ESE envase
        //(aunque otra venta ya haya usado parte de él) y solo los envases que
        //vuelvan a quedar completos regresan al stock
        if (esLiquido && capacidad > 0 && datosExtra.created_parcial_id) {
          const parcialRes = await client.query(
            "SELECT cantidad_restante FROM inventario_parcial WHERE id = $1 FOR UPDATE",
            [datosExtra.created_parcial_id]
          );
          if (parcialRes.rows.length > 0) {
            const litros = parseFloat(parcialRes.rows[0].cantidad_restante) + cantidad;
            const envasesCompletos = Math.floor(redondear(litros / capacidad, 6));
            const sobrante = Math.max(0, redondear(litros - envasesCompletos * capacidad));

            if (envasesCompletos > 0) {
              await client.query("UPDATE productos SET stock = stock + $1 WHERE id = $2", [
                envasesCompletos,
                item.producto_id,
              ]);
            }
            await client.query(
              `UPDATE inventario_parcial
               SET cantidad_restante = $1, activo = $1 > 0.01
               WHERE id = $2`,
              [sobrante, datosExtra.created_parcial_id]
            );
            continue;
          }
        }

        const envases =
          esLiquido && capacidad > 0
            ? Math.ceil(redondear(cantidad / capacidad, 6))
            : Math.ceil(cantidad);

        await client.query("UPDATE productos SET stock = stock + $1 WHERE id = $2", [
          envases,
          item.producto_id,
        ]);
      }
    }
  }
}
