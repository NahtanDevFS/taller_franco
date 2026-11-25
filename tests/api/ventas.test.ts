import { describe, it, expect } from "vitest";
import { GET as listarVentas, POST as crearVenta } from "@/app/api/ventas/route";
import {
  GET as verVenta,
  PUT as editarVenta,
  DELETE as anularVenta,
  PATCH as cambiarEstado,
} from "@/app/api/ventas/[id]/route";
import {
  q,
  uno,
  crearProducto,
  crearLiquido,
  crearSerial,
  crearParcial,
  stockDe,
} from "../helpers/db";
import { llamar, payloadVenta } from "../helpers/http";

const vender = (body: any) => llamar(crearVenta, { method: "POST", url: "/api/ventas", body });
const anular = (id: number) =>
  llamar(anularVenta, { method: "DELETE", params: { id: String(id) } });
const editar = (id: number, body: any) =>
  llamar(editarVenta, { method: "PUT", params: { id: String(id) }, body });

// ---------------------------------------------------------------------------
describe("POST /api/ventas — productos normales", () => {
  it("descuenta stock y guarda snapshot de costo, precio y subtotal", async () => {
    const { id } = await crearProducto({ stock: 10, precio: 100, costo: 60 });

    const res = await vender(payloadVenta([{ producto_id: id, cantidad: 3, precio: 100 }]));

    expect(res.status).toBe(200);
    expect(await stockDe(id)).toBe(7);
    const venta = await uno(`SELECT * FROM ventas WHERE id=$1`, [res.body.id]);
    expect(Number(venta.total)).toBe(300);
    expect(venta.estado).toBe("completada");
    const [linea] = await q(`SELECT * FROM detalle_ventas WHERE venta_id=$1`, [res.body.id]);
    expect(Number(linea.cantidad)).toBe(3);
    expect(Number(linea.costo_unitario)).toBe(60);
    expect(Number(linea.subtotal)).toBe(300);
  });

  it("el costo guardado no cambia si después se modifica el costo del producto", async () => {
    const { id } = await crearProducto({ costo: 60 });
    const res = await vender(payloadVenta([{ producto_id: id, cantidad: 1, precio: 100 }]));
    await q(`UPDATE productos SET costo = 999 WHERE id=$1`, [id]);

    const [linea] = await q(`SELECT costo_unitario FROM detalle_ventas WHERE venta_id=$1`, [
      res.body.id,
    ]);
    expect(Number(linea.costo_unitario)).toBe(60);
  });

  it("servicios y terceros no tocan inventario", async () => {
    const serv = await crearProducto({ tipo: "servicio", codigo_barras: "GEN-SERV", stock: 0 });
    const ext = await crearProducto({ tipo: "tercero", codigo_barras: "GEN-EXT", stock: 0 });

    const res = await vender(
      payloadVenta([
        { producto_id: serv.id, cantidad: 1, precio: 150, datos_extra: { es_item_libre: true } },
        {
          producto_id: ext.id,
          cantidad: 1,
          precio: 300,
          datos_extra: { es_item_libre: true, costo_custom: 220 },
        },
      ])
    );

    expect(res.status).toBe(200);
    expect(await stockDe(serv.id)).toBe(0);
    expect(await stockDe(ext.id)).toBe(0);
    const lineas = await q(
      `SELECT producto_id, costo_unitario FROM detalle_ventas WHERE venta_id=$1 ORDER BY id`,
      [res.body.id]
    );
    expect(Number(lineas[1].costo_unitario)).toBe(220); // costo_custom del tercero
  });

  it("si un ítem falla, no se guarda nada (transacción completa)", async () => {
    const ok = await crearProducto({ stock: 10 });
    const agotado = await crearProducto({ stock: 0 });

    const res = await vender(
      payloadVenta([
        { producto_id: ok.id, cantidad: 2, precio: 100 },
        { producto_id: agotado.id, cantidad: 1, precio: 100 },
      ])
    );

    expect(res.status).toBe(409);
    expect(await stockDe(ok.id)).toBe(10);
    expect(await q(`SELECT * FROM ventas`)).toHaveLength(0);
    expect(await q(`SELECT * FROM detalle_ventas`)).toHaveLength(0);
  });

  it("rechaza productos inexistentes", async () => {
    const res = await vender(payloadVenta([{ producto_id: 9999, cantidad: 1, precio: 10 }]));
    expect(res.status).toBe(400);
    expect(await q(`SELECT * FROM ventas`)).toHaveLength(0);
  });

  it("idempotencia: la misma llave no registra la venta dos veces (409)", async () => {
    const { id } = await crearProducto({ stock: 10 });
    const body = payloadVenta([{ producto_id: id, cantidad: 1, precio: 100 }]);

    const primera = await vender(body);
    const segunda = await vender(body);

    expect(primera.status).toBe(200);
    expect(segunda.status).toBe(409);
    expect(segunda.body.error).toBe("DUPLICATE_TRANSACTION");
    expect(await q(`SELECT * FROM ventas`)).toHaveLength(1);
    expect(await stockDe(id)).toBe(9);
  });

  // B01
  it("[B01] no permite vender más unidades que el stock disponible", async () => {
    const { id } = await crearProducto({ stock: 2 });

    const res = await vender(payloadVenta([{ producto_id: id, cantidad: 5, precio: 100 }]));

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/Stock insuficiente.*Disponibles: 2/);
    expect(await stockDe(id)).toBe(2);
    expect(await q(`SELECT * FROM ventas`)).toHaveLength(0);
  });

  it("[B01] permite vender exactamente todo el stock", async () => {
    const { id } = await crearProducto({ stock: 3 });
    const res = await vender(payloadVenta([{ producto_id: id, cantidad: 3, precio: 100 }]));
    expect(res.status).toBe(200);
    expect(await stockDe(id)).toBe(0);
  });

  it("[B01] el mismo producto en dos líneas no puede sumar más que el stock", async () => {
    const { id } = await crearProducto({ stock: 3 });
    const res = await vender(
      payloadVenta([
        { producto_id: id, cantidad: 2, precio: 100 },
        { producto_id: id, cantidad: 2, precio: 100 },
      ])
    );
    expect(res.status).toBe(409);
    expect(await stockDe(id)).toBe(3);
  });

  it("[B01] la base de datos rechaza stock negativo aunque se salte la API", async () => {
    const { id } = await crearProducto({ stock: 1 });
    await expect(q(`UPDATE productos SET stock = stock - 2 WHERE id=$1`, [id])).rejects.toThrow(
      /productos_stock_no_negativo/
    );
  });

  it("rechaza cantidades en cero o negativas", async () => {
    const { id } = await crearProducto({ stock: 5 });
    const res = await vender(payloadVenta([{ producto_id: id, cantidad: 0, precio: 100 }]));
    expect(res.status).toBe(400);
    expect(await stockDe(id)).toBe(5);
  });

  it("no acepta crear una venta ya anulada ni con estado inventado", async () => {
    const { id } = await crearProducto({ stock: 5 });
    for (const estado of ["anulada", "regalada"]) {
      const res = await vender(
        payloadVenta([{ producto_id: id, cantidad: 1, precio: 100 }], { estado })
      );
      expect(res.status).toBe(400);
    }
    expect(await stockDe(id)).toBe(5);
  });

  // B01 (concurrencia): la carrera entre dos ventas simultáneas depende del
  // intercalado de transacciones y no se puede reproducir de forma determinista
  // aquí; se cubre al corregir B01 con SELECT ... FOR UPDATE + CHECK (stock >= 0).
});

// ---------------------------------------------------------------------------
describe("POST /api/ventas — productos serializados", () => {
  it("marca el serial como vendido y lo liga a la venta", async () => {
    const bat = await crearProducto({ requiere_serial: true, tiene_garantia: true, stock: 0 });
    await crearSerial(bat.id, "BAT-001");

    const res = await vender(
      payloadVenta([
        { producto_id: bat.id, cantidad: 1, precio: 900, datos_extra: { numero_serie: "BAT-001" } },
      ])
    );

    expect(res.status).toBe(200);
    const s = await uno(`SELECT estado, venta_id FROM existencias_serializadas WHERE serial='BAT-001'`);
    expect(s.estado).toBe("vendido");
    expect(Number(s.venta_id)).toBe(Number(res.body.id));
  });

  it("exige número de serie", async () => {
    const bat = await crearProducto({ requiere_serial: true });
    const res = await vender(payloadVenta([{ producto_id: bat.id, cantidad: 1, precio: 900 }]));
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/requiere un número de serie/);
  });

  it("no vende un serial ya vendido", async () => {
    const bat = await crearProducto({ requiere_serial: true });
    await crearSerial(bat.id, "BAT-002", { estado: "vendido" });

    const res = await vender(
      payloadVenta([
        { producto_id: bat.id, cantidad: 1, precio: 900, datos_extra: { numero_serie: "BAT-002" } },
      ])
    );
    expect(res.status).toBe(409);
    expect(await q(`SELECT * FROM ventas`)).toHaveLength(0);
  });

  it("no vende un serial de otro producto", async () => {
    const a = await crearProducto({ requiere_serial: true });
    const b = await crearProducto({ requiere_serial: true });
    await crearSerial(b.id, "BAT-B");

    const res = await vender(
      payloadVenta([
        { producto_id: a.id, cantidad: 1, precio: 900, datos_extra: { numero_serie: "BAT-B" } },
      ])
    );
    expect(res.status).toBe(409);
  });

  // B04
  it("[B04] no vende un serial dado de baja (activo = false)", async () => {
    const bat = await crearProducto({ requiere_serial: true });
    await crearSerial(bat.id, "BAT-BAJA", { activo: false });

    const res = await vender(
      payloadVenta([
        { producto_id: bat.id, cantidad: 1, precio: 900, datos_extra: { numero_serie: "BAT-BAJA" } },
      ])
    );
    expect(res.status).not.toBe(200);
  });
});

// ---------------------------------------------------------------------------
describe("POST /api/ventas — líquidos fraccionables (envase de 4 L)", () => {
  it("vender 6 L abre 2 envases y deja 2 L como producto abierto", async () => {
    const aceite = await crearLiquido({ stock: 3, costo: 120 });

    const res = await vender(
      payloadVenta([{ producto_id: aceite.id, cantidad: 6, precio: 50 }])
    );

    expect(res.status).toBe(200);
    expect(await stockDe(aceite.id)).toBe(1);
    const parciales = await q(`SELECT * FROM inventario_parcial WHERE producto_id=$1`, [aceite.id]);
    expect(parciales).toHaveLength(1);
    expect(Number(parciales[0].cantidad_restante)).toBe(2);
    expect(parciales[0].activo).toBe(true);

    const [linea] = await q(`SELECT * FROM detalle_ventas WHERE venta_id=$1`, [res.body.id]);
    expect(Number(linea.costo_unitario)).toBe(30); // 120 / 4 por litro
    expect(linea.datos_extra.created_parcial_id).toBe(parciales[0].id);
    expect(linea.datos_extra.es_liquido).toBe(true);
  });

  it("vender exactamente 1 envase (4 L) no crea producto abierto", async () => {
    const aceite = await crearLiquido({ stock: 3 });
    await vender(payloadVenta([{ producto_id: aceite.id, cantidad: 4, precio: 50 }]));
    expect(await stockDe(aceite.id)).toBe(2);
    expect(await q(`SELECT * FROM inventario_parcial`)).toHaveLength(0);
  });

  it("vender desde un envase abierto descuenta del parcial, no del stock", async () => {
    const aceite = await crearLiquido({ stock: 3 });
    const parcial = await crearParcial(aceite.id, 2.5);

    const res = await vender(
      payloadVenta([
        {
          producto_id: aceite.id,
          cantidad: 1,
          precio: 50,
          datos_extra: { es_liquido: true, es_item_parcial: true, parcial_id: parcial.id },
        },
      ])
    );

    expect(res.status).toBe(200);
    expect(await stockDe(aceite.id)).toBe(3);
    const p = await uno(`SELECT * FROM inventario_parcial WHERE id=$1`, [parcial.id]);
    expect(Number(p.cantidad_restante)).toBe(1.5);
    expect(p.activo).toBe(true);
  });

  it("al vaciar el envase abierto se desactiva", async () => {
    const aceite = await crearLiquido();
    const parcial = await crearParcial(aceite.id, 1);

    await vender(
      payloadVenta([
        {
          producto_id: aceite.id,
          cantidad: 1,
          precio: 50,
          datos_extra: { es_item_parcial: true, parcial_id: parcial.id },
        },
      ])
    );

    const p = await uno(`SELECT * FROM inventario_parcial WHERE id=$1`, [parcial.id]);
    expect(p.activo).toBe(false);
  });

  it("no vende más de lo que queda en el envase abierto", async () => {
    const aceite = await crearLiquido();
    const parcial = await crearParcial(aceite.id, 1);

    const res = await vender(
      payloadVenta([
        {
          producto_id: aceite.id,
          cantidad: 3,
          precio: 50,
          datos_extra: { es_item_parcial: true, parcial_id: parcial.id },
        },
      ])
    );

    expect(res.status).toBe(409);
    const p = await uno(`SELECT * FROM inventario_parcial WHERE id=$1`, [parcial.id]);
    expect(Number(p.cantidad_restante)).toBe(1);
  });

  it("[B23] vender desde envase abierto guarda el costo por litro, no el del envase", async () => {
    const aceite = await crearLiquido({ costo: 120 }); // 4 L -> Q30 por litro
    const parcial = await crearParcial(aceite.id, 3);

    const res = await vender(
      payloadVenta([
        {
          producto_id: aceite.id,
          cantidad: 2,
          precio: 50,
          datos_extra: { es_item_parcial: true, parcial_id: parcial.id },
        },
      ])
    );

    const [linea] = await q(`SELECT costo_unitario FROM detalle_ventas WHERE venta_id=$1`, [
      res.body.id,
    ]);
    expect(Number(linea.costo_unitario)).toBe(30);
  });

  it("no permite usar el envase abierto de otro producto", async () => {
    const aceite = await crearLiquido({ nombre: "Aceite A" });
    const otro = await crearLiquido({ nombre: "Aceite B" });
    const parcialDeOtro = await crearParcial(otro.id, 3);

    const res = await vender(
      payloadVenta([
        {
          producto_id: aceite.id,
          cantidad: 1,
          precio: 50,
          datos_extra: { es_item_parcial: true, parcial_id: parcialDeOtro.id },
        },
      ])
    );

    expect(res.status).toBe(409);
    const p = await uno(`SELECT cantidad_restante FROM inventario_parcial WHERE id=$1`, [
      parcialDeOtro.id,
    ]);
    expect(Number(p.cantidad_restante)).toBe(3);
  });

  it("[B01] no abre más envases de los que hay en bodega", async () => {
    const aceite = await crearLiquido({ stock: 1 }); // 4 L disponibles
    const res = await vender(payloadVenta([{ producto_id: aceite.id, cantidad: 5, precio: 50 }]));
    expect(res.status).toBe(409);
    expect(await stockDe(aceite.id)).toBe(1);
    expect(await q(`SELECT * FROM inventario_parcial`)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
describe("DELETE /api/ventas/[id] — anular", () => {
  it("restaura stock normal, seriales y envases, y marca la venta como anulada", async () => {
    const normal = await crearProducto({ stock: 10 });
    const bat = await crearProducto({ requiere_serial: true });
    await crearSerial(bat.id, "BAT-X");
    const aceite = await crearLiquido({ stock: 3 });
    const parcial = await crearParcial(aceite.id, 3);

    const venta = await vender(
      payloadVenta([
        { producto_id: normal.id, cantidad: 2, precio: 100 },
        { producto_id: bat.id, cantidad: 1, precio: 900, datos_extra: { numero_serie: "BAT-X" } },
        { producto_id: aceite.id, cantidad: 6, precio: 50 }, // abre 2 envases, deja 2 L
        {
          producto_id: aceite.id,
          cantidad: 1,
          precio: 50,
          datos_extra: { es_item_parcial: true, parcial_id: parcial.id },
        },
      ])
    );
    expect(venta.status).toBe(200);

    const res = await anular(venta.body.id);

    expect(res.status).toBe(200);
    expect(await stockDe(normal.id)).toBe(10);
    expect(await stockDe(aceite.id)).toBe(3);
    const s = await uno(`SELECT estado, venta_id FROM existencias_serializadas WHERE serial='BAT-X'`);
    expect(s).toEqual({ estado: "disponible", venta_id: null });
    const p = await uno(`SELECT cantidad_restante, activo FROM inventario_parcial WHERE id=$1`, [
      parcial.id,
    ]);
    expect(Number(p.cantidad_restante)).toBe(3);
    // el envase que abrió la venta queda vacío e inactivo (B09: no se borra)
    const abiertos = await q(`SELECT cantidad_restante, activo FROM inventario_parcial WHERE id <> $1`, [parcial.id]);
    expect(abiertos.map((p) => [Number(p.cantidad_restante), p.activo])).toEqual([[0, false]]);
    const v = await uno(`SELECT estado FROM ventas WHERE id=$1`, [venta.body.id]);
    expect(v.estado).toBe("anulada");
  });

  it("no permite anular dos veces (no duplica la devolución de stock)", async () => {
    const { id } = await crearProducto({ stock: 10 });
    const venta = await vender(payloadVenta([{ producto_id: id, cantidad: 2, precio: 100 }]));

    await anular(venta.body.id);
    const segunda = await anular(venta.body.id);

    expect(segunda.status).toBe(409);
    expect(segunda.body.error).toMatch(/ya está anulada/);
    expect(await stockDe(id)).toBe(10);
  });
});

// ---------------------------------------------------------------------------
describe("PUT /api/ventas/[id] — editar", () => {
  it("cambiar cantidades ajusta el stock contra la venta original", async () => {
    const { id } = await crearProducto({ stock: 10 });
    const venta = await vender(payloadVenta([{ producto_id: id, cantidad: 2, precio: 100 }]));
    expect(await stockDe(id)).toBe(8);

    const res = await editar(
      venta.body.id,
      payloadVenta([{ producto_id: id, cantidad: 5, precio: 100 }])
    );

    expect(res.status).toBe(200);
    expect(await stockDe(id)).toBe(5);
    const lineas = await q(`SELECT cantidad FROM detalle_ventas WHERE venta_id=$1`, [venta.body.id]);
    expect(lineas.map((l) => Number(l.cantidad))).toEqual([5]);
  });

  it("quitar un producto de la venta lo devuelve al inventario", async () => {
    const a = await crearProducto({ stock: 10 });
    const b = await crearProducto({ stock: 10 });
    const venta = await vender(
      payloadVenta([
        { producto_id: a.id, cantidad: 1, precio: 100 },
        { producto_id: b.id, cantidad: 3, precio: 100 },
      ])
    );

    await editar(venta.body.id, payloadVenta([{ producto_id: a.id, cantidad: 1, precio: 100 }]));

    expect(await stockDe(a.id)).toBe(9);
    expect(await stockDe(b.id)).toBe(10);
  });

  it("cambiar el serial libera el anterior y vende el nuevo", async () => {
    const bat = await crearProducto({ requiere_serial: true });
    await crearSerial(bat.id, "S-1");
    await crearSerial(bat.id, "S-2");
    const venta = await vender(
      payloadVenta([
        { producto_id: bat.id, cantidad: 1, precio: 900, datos_extra: { numero_serie: "S-1" } },
      ])
    );

    await editar(
      venta.body.id,
      payloadVenta([
        { producto_id: bat.id, cantidad: 1, precio: 900, datos_extra: { numero_serie: "S-2" } },
      ])
    );

    const estados = await q(`SELECT serial, estado FROM existencias_serializadas ORDER BY serial`);
    expect(estados).toEqual([
      { serial: "S-1", estado: "disponible" },
      { serial: "S-2", estado: "vendido" },
    ]);
  });

  // B02
  it("[B02] no permite editar una venta anulada (inflaría el inventario)", async () => {
    const { id } = await crearProducto({ stock: 10 });
    const venta = await vender(payloadVenta([{ producto_id: id, cantidad: 2, precio: 100 }]));
    await anular(venta.body.id); // stock vuelve a 10

    const res = await editar(
      venta.body.id,
      payloadVenta([{ producto_id: id, cantidad: 2, precio: 100 }])
    );

    expect(res.status).toBe(409);
    expect(await stockDe(id)).toBe(10);
    const v = await uno(`SELECT estado FROM ventas WHERE id=$1`, [venta.body.id]);
    expect(v.estado).toBe("anulada");
  });

  it("editar no puede dejar la venta como anulada (eso es solo por Anular)", async () => {
    const { id } = await crearProducto({ stock: 10 });
    const venta = await vender(payloadVenta([{ producto_id: id, cantidad: 2, precio: 100 }]));

    const res = await editar(
      venta.body.id,
      payloadVenta([{ producto_id: id, cantidad: 2, precio: 100 }], { estado: "anulada" })
    );

    expect(res.status).toBe(400);
    expect(await stockDe(id)).toBe(8);
  });

  it("si la edición falla, la venta original queda intacta", async () => {
    const a = await crearProducto({ stock: 10 });
    const b = await crearProducto({ stock: 1 });
    const venta = await vender(payloadVenta([{ producto_id: a.id, cantidad: 2, precio: 100 }]));

    const res = await editar(
      venta.body.id,
      payloadVenta([
        { producto_id: a.id, cantidad: 1, precio: 100 },
        { producto_id: b.id, cantidad: 5, precio: 100 }, // no alcanza
      ])
    );

    expect(res.status).toBe(409);
    expect(await stockDe(a.id)).toBe(8);
    expect(await stockDe(b.id)).toBe(1);
    const lineas = await q(`SELECT producto_id, cantidad FROM detalle_ventas WHERE venta_id=$1`, [
      venta.body.id,
    ]);
    expect(lineas.map((l) => Number(l.cantidad))).toEqual([2]);
  });

  it("editar una venta de líquido recalcula envases y envase abierto", async () => {
    const aceite = await crearLiquido({ stock: 3 });
    const venta = await vender(payloadVenta([{ producto_id: aceite.id, cantidad: 6, precio: 50 }]));
    expect(await stockDe(aceite.id)).toBe(1);

    await editar(venta.body.id, payloadVenta([{ producto_id: aceite.id, cantidad: 3, precio: 50 }]));

    expect(await stockDe(aceite.id)).toBe(2); // ahora solo 1 envase abierto
    const parciales = await q(`SELECT cantidad_restante FROM inventario_parcial WHERE activo`);
    expect(parciales.map((p) => Number(p.cantidad_restante))).toEqual([1]);
  });
});

// ---------------------------------------------------------------------------
describe("PATCH /api/ventas/[id] — estado", () => {
  it("pendiente -> completada no toca el inventario", async () => {
    const { id } = await crearProducto({ stock: 10 });
    const venta = await vender(
      payloadVenta([{ producto_id: id, cantidad: 2, precio: 100 }], { estado: "pendiente" })
    );
    expect(await stockDe(id)).toBe(8);

    const res = await llamar(cambiarEstado, {
      method: "PATCH",
      params: { id: String(venta.body.id) },
      body: { estado: "completada" },
    });

    expect(res.status).toBe(200);
    expect(res.body.estado).toBe("completada");
    expect(await stockDe(id)).toBe(8);
  });

  // B03
  it("[B03] no permite marcar 'anulada' por PATCH sin devolver el stock", async () => {
    const { id } = await crearProducto({ stock: 10 });
    const venta = await vender(payloadVenta([{ producto_id: id, cantidad: 2, precio: 100 }]));

    const res = await llamar(cambiarEstado, {
      method: "PATCH",
      params: { id: String(venta.body.id) },
      body: { estado: "anulada" },
    });

    expect(res.status).toBe(400);
    expect(await stockDe(id)).toBe(8);
    const v = await uno(`SELECT estado FROM ventas WHERE id=$1`, [venta.body.id]);
    expect(v.estado).toBe("completada");
  });

  it("[B03] no permite reactivar una venta anulada por PATCH", async () => {
    const { id } = await crearProducto({ stock: 10 });
    const venta = await vender(payloadVenta([{ producto_id: id, cantidad: 2, precio: 100 }]));
    await anular(venta.body.id);

    const res = await llamar(cambiarEstado, {
      method: "PATCH",
      params: { id: String(venta.body.id) },
      body: { estado: "completada" },
    });

    expect(res.status).toBe(409);
    expect(await stockDe(id)).toBe(10);
  });

  it("PATCH sobre venta inexistente responde 404", async () => {
    const res = await llamar(cambiarEstado, {
      method: "PATCH",
      params: { id: "9999" },
      body: { estado: "completada" },
    });
    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
describe("GET /api/ventas y /api/ventas/[id]", () => {
  it("lista paginada sin anuladas por defecto, con anuladas si se pide", async () => {
    const { id } = await crearProducto({ stock: 50 });
    const v1 = await vender(payloadVenta([{ producto_id: id, cantidad: 1, precio: 100 }]));
    await vender(payloadVenta([{ producto_id: id, cantidad: 1, precio: 100 }]));
    await anular(v1.body.id);

    const sin = await llamar(listarVentas, { url: "/api/ventas?page=1" });
    const con = await llamar(listarVentas, { url: "/api/ventas?page=1&showAnuladas=true" });

    expect(sin.body.total).toBe(1);
    expect(con.body.total).toBe(2);
    expect(Number(sin.body.data[0].cantidad_items)).toBe(1);
  });

  it("detalle trae vendedor y líneas con datos del producto", async () => {
    const { id } = await crearProducto({ nombre: "Filtro", codigo_barras: "F-1" });
    const venta = await vender(payloadVenta([{ producto_id: id, cantidad: 1, precio: 100 }]));

    const res = await llamar(verVenta, { params: { id: String(venta.body.id) } });

    expect(res.status).toBe(200);
    expect(res.body.vendedor_nombre).toBe("Usuario Test");
    expect(res.body.detalles[0].producto_nombre).toBe("Filtro");
  });

  it("detalle de venta inexistente responde 404", async () => {
    const res = await llamar(verVenta, { params: { id: "9999" } });
    expect(res.status).toBe(404);
  });

  // B07: venta a las 20:00 hora de Guatemala del 10-nov = 02:00 UTC del 11-nov
  it("[B07] el filtro por fecha usa la hora de Guatemala", async () => {
    const { id } = await crearProducto();
    const venta = await vender(payloadVenta([{ producto_id: id, cantidad: 1, precio: 100 }]));
    await q(`UPDATE ventas SET fecha_venta = '2026-11-10 20:00:00-06' WHERE id=$1`, [venta.body.id]);

    const res = await llamar(listarVentas, {
      url: "/api/ventas?page=1&startDate=2026-11-10&endDate=2026-11-10",
    });

    expect(res.body.total).toBe(1);
  });
});
