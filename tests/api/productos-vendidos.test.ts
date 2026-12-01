import { describe, it, expect } from "vitest";
import { GET as productosVendidos } from "@/app/api/dashboard/productos-vendidos/route";
import { POST as crearVenta } from "@/app/api/ventas/route";
import { crearProducto, crearLiquido, q } from "../helpers/db";
import { llamar, payloadVenta } from "../helpers/http";

const consultar = (qs = "") =>
  llamar(productosVendidos, { url: `/api/dashboard/productos-vendidos${qs}` });

async function vender(items: { producto_id: number; cantidad: number; precio: number; datos_extra?: any }[], extra = {}) {
  const r = await llamar(crearVenta, { method: "POST", body: payloadVenta(items, extra) });
  expect(r.status).toBeLessThan(300);
  return r.body.id ?? r.body.venta_id ?? r.body.venta?.id;
}

const fila = (body: any, id: number) =>
  body.data.find((r: any) => r.producto_id === Number(id));

describe("GET /api/dashboard/productos-vendidos", () => {
  it("suma cantidad, ventas e ingresos por producto (desde el principio)", async () => {
    const a = await crearProducto({ nombre: "Filtro A", stock: 50 });
    const b = await crearProducto({ nombre: "Bujía B", stock: 50 });
    await vender([{ producto_id: a.id, cantidad: 2, precio: 100 }]);
    await vender([
      { producto_id: a.id, cantidad: 3, precio: 90 },
      { producto_id: b.id, cantidad: 1, precio: 40 },
    ]);

    const r = await consultar();
    expect(r.status).toBe(200);
    const fa = fila(r.body, a.id);
    expect(fa.cantidad).toBe(5);
    expect(fa.num_ventas).toBe(2);
    expect(fa.ingresos).toBe(470);
    expect(fila(r.body, b.id).cantidad).toBe(1);
    expect(r.body.totales.ingresos).toBe(510);
    // ordenado por ingresos
    expect(r.body.data[0].producto_id).toBe(Number(a.id));
  });

  it("no cuenta ventas anuladas", async () => {
    const a = await crearProducto({ stock: 50 });
    await vender([{ producto_id: a.id, cantidad: 1, precio: 100 }]);
    const anulada = await crearProducto({ stock: 50 });
    await vender([{ producto_id: anulada.id, cantidad: 4, precio: 100 }]);
    await q("UPDATE ventas SET estado='anulada' WHERE id IN (SELECT venta_id FROM detalle_ventas WHERE producto_id=$1)", [anulada.id]);

    const r = await consultar();
    expect(fila(r.body, a.id).cantidad).toBe(1);
    expect(fila(r.body, anulada.id)).toBeUndefined();
  });

  it("filtra por rango de fechas en hora de Guatemala", async () => {
    const a = await crearProducto({ stock: 50 });
    await vender([{ producto_id: a.id, cantidad: 1, precio: 100 }]);
    await vender([{ producto_id: a.id, cantidad: 2, precio: 100 }]);
    const ventas = await q<{ venta_id: number }>(
      "SELECT venta_id FROM detalle_ventas WHERE producto_id=$1 ORDER BY venta_id", [a.id]);
    // 2026-01-31 23:30 en Guatemala = 2026-02-01 05:30 UTC: debe contar en enero
    await q("UPDATE ventas SET fecha_venta='2026-02-01T05:30:00Z' WHERE id=$1", [ventas[0].venta_id]);
    await q("UPDATE ventas SET fecha_venta='2026-03-10T15:00:00Z' WHERE id=$1", [ventas[1].venta_id]);

    const enero = await consultar("?startDate=2026-01-01&endDate=2026-01-31");
    expect(fila(enero.body, a.id).cantidad).toBe(1);

    const febrero = await consultar("?startDate=2026-02-01&endDate=2026-02-28");
    expect(fila(febrero.body, a.id)).toBeUndefined();

    const desdeFeb = await consultar("?startDate=2026-02-01");
    expect(fila(desdeFeb.body, a.id).cantidad).toBe(2);
  });

  it("en líquidos convierte la cantidad a envases", async () => {
    const aceite = await crearLiquido({ stock: 10 }); // envase de 4 litros
    await vender([
      { producto_id: aceite.id, cantidad: 6, precio: 50, datos_extra: { es_liquido: true } },
    ]);
    const r = await consultar();
    const f = fila(r.body, aceite.id);
    expect(f.cantidad).toBe(6);
    expect(f.envases).toBe(1.5);
  });

  it("rechaza fechas inválidas o invertidas", async () => {
    expect((await consultar("?startDate=ayer")).status).toBe(400);
    expect((await consultar("?startDate=2026-05-01&endDate=2026-04-01")).status).toBe(400);
  });
});
