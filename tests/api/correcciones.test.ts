import { describe, it, expect } from "vitest";
import { POST as crearVenta } from "@/app/api/ventas/route";
import {
  GET as verVenta,
  PUT as editarVenta,
  DELETE as anularVenta,
} from "@/app/api/ventas/[id]/route";
import { POST as crearVehiculo } from "@/app/api/taller/vehiculos/route";
import {
  PATCH as editarVehiculo,
  DELETE as bajaVehiculo,
} from "@/app/api/taller/vehiculos/[id]/route";
import { PATCH as editarCliente } from "@/app/api/taller/clientes/[id]/route";
import { POST as crearOrden } from "@/app/api/taller/ordenes/route";
import { PATCH as editarOrden } from "@/app/api/taller/ordenes/[id]/route";
import { POST as crearNota } from "@/app/api/notas/route";
import { PUT as editarNota, DELETE as borrarNota } from "@/app/api/notas/[id]/route";
import { GET as verProducto } from "@/app/api/productos/[id]/route";
import {
  q,
  uno,
  crearProducto,
  crearLiquido,
  crearSerial,
  crearParcial,
  stockDe,
  TEST_USER_ID,
} from "../helpers/db";
import { llamar, payloadVenta } from "../helpers/http";

const vender = (body: any) => llamar(crearVenta, { method: "POST", body });
const anular = (id: number | string) =>
  llamar(anularVenta, { method: "DELETE", params: { id: String(id) } });

// ---------------------------------------------------------------------------
describe("[B08] el servidor calcula el total y toma el vendedor de la sesión", () => {
  it("ignora total y usuario_id del navegador", async () => {
    const { id } = await crearProducto({ stock: 10 });
    const otroUsuario = "00000000-0000-4000-8000-000000000099";
    await q(`INSERT INTO auth.users (id) VALUES ($1)`, [otroUsuario]);
    await q(`INSERT INTO usuarios (id, nombre) VALUES ($1, 'Otro')`, [otroUsuario]);

    const res = await vender(
      payloadVenta([{ producto_id: id, cantidad: 2, precio: 100 }], {
        total: 1,
        descuento: 20,
        usuario_id: otroUsuario,
      })
    );

    const v = await uno(`SELECT total, descuento, usuario_id FROM ventas WHERE id=$1`, [
      res.body.id,
    ]);
    expect(Number(v.total)).toBe(180);
    expect(Number(v.descuento)).toBe(20);
    expect(v.usuario_id).toBe(TEST_USER_ID);
  });

  it("rechaza descuento negativo o mayor al subtotal", async () => {
    const { id } = await crearProducto({ stock: 10 });
    for (const descuento of [-10, 500]) {
      const res = await vender(
        payloadVenta([{ producto_id: id, cantidad: 1, precio: 100 }], { descuento })
      );
      expect(res.status).toBe(400);
    }
    expect(await stockDe(id)).toBe(10);
  });

  it("al editar también recalcula el total", async () => {
    const { id } = await crearProducto({ stock: 10 });
    const venta = await vender(payloadVenta([{ producto_id: id, cantidad: 1, precio: 100 }]));

    await llamar(editarVenta, {
      method: "PUT",
      params: { id: String(venta.body.id) },
      body: payloadVenta([{ producto_id: id, cantidad: 3, precio: 100 }], {
        total: 5,
        descuento: 50,
      }),
    });

    const v = await uno(`SELECT total FROM ventas WHERE id=$1`, [venta.body.id]);
    expect(Number(v.total)).toBe(250);
  });
});

// ---------------------------------------------------------------------------
describe("[B09] anular devuelve el líquido al envase aunque otra venta lo haya usado", () => {
  it("venta A abre envase, venta B usa parte; anular A no infla el inventario", async () => {
    const aceite = await crearLiquido({ stock: 3 }); // 12 L en 3 envases

    // A: 6 L -> abre 2 envases, quedan 2 L abiertos
    const a = await vender(payloadVenta([{ producto_id: aceite.id, cantidad: 6, precio: 50 }]));
    const lineaA = await uno(`SELECT datos_extra FROM detalle_ventas WHERE venta_id=$1`, [a.body.id]);
    const parcialId = lineaA.datos_extra.created_parcial_id;

    // B: 1.5 L del envase abierto -> quedan 0.5 L
    await vender(
      payloadVenta([
        {
          producto_id: aceite.id,
          cantidad: 1.5,
          precio: 50,
          datos_extra: { es_item_parcial: true, parcial_id: parcialId },
        },
      ])
    );

    await anular(a.body.id);

    // antes de anular A: 1 envase cerrado (4 L) + 0.5 L en el abierto.
    // A devuelve sus 6 L al envase abierto: 0.5 + 6 = 6.5 L
    // => 1 envase vuelve a quedar completo (stock 1 + 1 = 2) y quedan 2.5 L abiertos
    expect(await stockDe(aceite.id)).toBe(2);
    const p = await uno(`SELECT cantidad_restante, activo FROM inventario_parcial WHERE id=$1`, [
      parcialId,
    ]);
    expect(Number(p.cantidad_restante)).toBe(2.5);
    expect(p.activo).toBe(true);
    // conservación: litros totales = 12 - 1.5 vendidos por B
    expect(2 * 4 + 2.5).toBe(12 - 1.5);
  });
});

// ---------------------------------------------------------------------------
describe("[B10] cantidades por unidad", () => {
  it("rechaza decimales en productos no fraccionables", async () => {
    const { id } = await crearProducto({ stock: 10 });
    const res = await vender(payloadVenta([{ producto_id: id, cantidad: 1.5, precio: 100 }]));
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/unidades completas/);
    expect(await stockDe(id)).toBe(10);
  });

  it("permite decimales en líquidos y en servicios", async () => {
    const aceite = await crearLiquido();
    const serv = await crearProducto({ tipo: "servicio" });
    const res = await vender(
      payloadVenta([
        { producto_id: aceite.id, cantidad: 1.5, precio: 50 },
        { producto_id: serv.id, cantidad: 1.5, precio: 100 },
      ])
    );
    expect(res.status).toBe(200);
  });

  it("los serializados se venden de uno en uno", async () => {
    const bat = await crearProducto({ requiere_serial: true });
    await crearSerial(bat.id, "S1");
    const res = await vender(
      payloadVenta([
        { producto_id: bat.id, cantidad: 2, precio: 900, datos_extra: { numero_serie: "S1" } },
      ])
    );
    expect(res.status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
describe("[B05] detalle de venta para editar en el POS", () => {
  it("incluye lo que queda en el envase usado y en el que abrió la venta", async () => {
    const aceite = await crearLiquido({ stock: 3 });
    const parcial = await crearParcial(aceite.id, 3);
    const venta = await vender(
      payloadVenta([
        { producto_id: aceite.id, cantidad: 6, precio: 50 },
        {
          producto_id: aceite.id,
          cantidad: 1,
          precio: 50,
          datos_extra: { es_item_parcial: true, parcial_id: parcial.id },
        },
      ])
    );

    const res = await llamar(verVenta, { params: { id: String(venta.body.id) } });

    const [deBodega, deAbierto] = res.body.detalles;
    expect(Number(deBodega.creado_restante)).toBe(2);
    expect(Number(deAbierto.parcial_restante)).toBe(2);
    expect(deBodega.es_liquido).toBe(true);
    expect(Number(deBodega.stock)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
describe("[B18] taller", () => {
  const nuevo = (body: any) => llamar(crearVehiculo, { method: "POST", body });

  it("volver a registrar la placa de un vehículo dado de baja lo reactiva", async () => {
    const v = await nuevo({ placa: "REA1", marca: "Mazda", nuevo_cliente_nombre: "Ana" });
    await llamar(bajaVehiculo, { method: "DELETE", params: { id: String(v.body.id) } });

    const otra = await nuevo({ placa: "rea1", marca: "Nissan", nuevo_cliente_nombre: "Luis" });

    expect(otra.status).toBe(200);
    expect(String(otra.body.id)).toBe(String(v.body.id));
    expect(otra.body.activo).toBe(true);
    expect(otra.body.marca).toBe("Nissan");
  });

  it("placa de un vehículo activo: 409 con mensaje claro", async () => {
    await nuevo({ placa: "DUP1" });
    const res = await nuevo({ placa: "dup1" });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/Ya existe un vehículo con la placa DUP1/);
  });

  it("placa vacía: 400", async () => {
    expect((await nuevo({ placa: "  " })).status).toBe(400);
  });

  it("cliente nuevo con teléfono ya usado: 409", async () => {
    await nuevo({ placa: "T1", nuevo_cliente_nombre: "Ana", nuevo_cliente_telefono: "1234" });
    const res = await nuevo({ placa: "T2", nuevo_cliente_nombre: "Beto", nuevo_cliente_telefono: "1234" });
    expect(res.status).toBe(409);
    expect(await q(`SELECT * FROM clientes`)).toHaveLength(1);
  });

  it("editar permite vaciar campos opcionales pero no la placa", async () => {
    const v = await nuevo({ placa: "E1", color: "Rojo", notas: "Golpe" });

    const ok = await llamar(editarVehiculo, {
      method: "PATCH",
      params: { id: String(v.body.id) },
      body: { color: "", notas: "", anio: "" },
    });
    expect(ok.body.color).toBeNull();
    expect(ok.body.notas).toBeNull();

    const sinPlaca = await llamar(editarVehiculo, {
      method: "PATCH",
      params: { id: String(v.body.id) },
      body: { placa: "" },
    });
    expect(sinPlaca.status).toBe(400);
  });

  it("editar cliente no permite teléfono duplicado", async () => {
    const a = await nuevo({ placa: "C1", nuevo_cliente_nombre: "Ana", nuevo_cliente_telefono: "111" });
    await nuevo({ placa: "C2", nuevo_cliente_nombre: "Beto", nuevo_cliente_telefono: "222" });

    const res = await llamar(editarCliente, {
      method: "PATCH",
      params: { id: String(a.body.cliente_id) },
      body: { telefono: "222" },
    });
    expect(res.status).toBe(409);
  });

  it("estado de orden inválido: 400", async () => {
    const v = await nuevo({ placa: "O1" });
    const orden = await llamar(crearOrden, {
      method: "POST",
      body: { vehiculo_id: v.body.id, kilometraje: 10 },
    });
    const res = await llamar(editarOrden, {
      method: "PATCH",
      params: { id: String(orden.body.id) },
      body: { estado: "volando" },
    });
    expect(res.status).toBe(400);
  });

  it("kilometraje negativo o no numérico: 400", async () => {
    const v = await nuevo({ placa: "K1" });
    for (const kilometraje of [-5, "abc"]) {
      const res = await llamar(crearOrden, {
        method: "POST",
        body: { vehiculo_id: v.body.id, kilometraje },
      });
      expect(res.status).toBe(400);
    }
  });
});

// ---------------------------------------------------------------------------
describe("[B21] errores sin detalles internos", () => {
  it("id con formato inválido responde 400 legible", async () => {
    const res = await llamar(verProducto, { params: { id: "abc" } });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Dato con formato inválido");
  });
});

// ---------------------------------------------------------------------------
describe("[B22] notas", () => {
  it("limpia ítems vacíos y valida al editar", async () => {
    const nota = await llamar(crearNota, { method: "POST", body: { items: [" a ", "  ", "b"] } });
    expect(nota.body.items).toEqual(["a", "b"]);

    const vacia = await llamar(editarNota, {
      method: "PUT",
      params: { id: String(nota.body.id) },
      body: { items: ["   "] },
    });
    expect(vacia.status).toBe(400);
  });

  it("editar o borrar una nota inexistente responde 404", async () => {
    const put = await llamar(editarNota, {
      method: "PUT",
      params: { id: "999" },
      body: { items: ["x"] },
    });
    const del = await llamar(borrarNota, { method: "DELETE", params: { id: "999" } });
    expect(put.status).toBe(404);
    expect(del.status).toBe(404);
  });
});
