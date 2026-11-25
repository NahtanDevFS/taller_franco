import { describe, it, expect } from "vitest";
import { GET as resumen } from "@/app/api/dashboard/summary/route";
import { GET as grafica } from "@/app/api/dashboard/chart/route";
import { POST as crearVenta } from "@/app/api/ventas/route";
import { DELETE as anularVenta } from "@/app/api/ventas/[id]/route";
import { GET as listarNotas, POST as crearNota } from "@/app/api/notas/route";
import { PUT as editarNota, DELETE as borrarNota } from "@/app/api/notas/[id]/route";
import { q, crearProducto, crearLiquido, crearSerial } from "../helpers/db";
import { llamar, payloadVenta } from "../helpers/http";

const hoyGT = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Guatemala" });

const vender = (body: any) => llamar(crearVenta, { method: "POST", body });

describe("GET /api/dashboard/summary", () => {
  it("calcula ingresos, costos, impuesto (5%) y utilidad solo con ventas completadas", async () => {
    const p = await crearProducto({ stock: 20, precio: 100, costo: 60 });
    await vender(payloadVenta([{ producto_id: p.id, cantidad: 2, precio: 100 }])); // 200 / costo 120
    await vender(
      payloadVenta([{ producto_id: p.id, cantidad: 1, precio: 100 }], { descuento: 10 })
    ); // 90 / costo 60
    const anulada = await vender(payloadVenta([{ producto_id: p.id, cantidad: 5, precio: 100 }]));
    await llamar(anularVenta, { method: "DELETE", params: { id: String(anulada.body.id) } });
    await vender(
      payloadVenta([{ producto_id: p.id, cantidad: 1, precio: 100 }], { estado: "pendiente" })
    );

    const hoy = hoyGT();
    const res = await llamar(resumen, {
      url: `/api/dashboard/summary?startDate=${hoy}&endDate=${hoy}`,
    });

    expect(res.status).toBe(200);
    expect(res.body.ventasMes).toBe(290);
    expect(res.body.ventasHoy).toBe(290);
    expect(res.body.costosMes).toBe(180);
    expect(res.body.totalDescuentos).toBe(10);
    expect(res.body.impuestosEstimados).toBeCloseTo(14.5);
    expect(res.body.utilidadNeta).toBeCloseTo(290 - 180 - 14.5);
    expect(res.body.ticketPromedio).toBe(145);
  });

  it("costo de líquidos por litro y top de productos en envases", async () => {
    const aceite = await crearLiquido({ stock: 5, costo: 120 });
    await vender(payloadVenta([{ producto_id: aceite.id, cantidad: 6, precio: 50 }]));

    const hoy = hoyGT();
    const res = await llamar(resumen, {
      url: `/api/dashboard/summary?startDate=${hoy}&endDate=${hoy}`,
    });

    expect(res.body.costosMes).toBe(180); // 6 L * 30
    expect(res.body.topProductos[0].cantidad_vendida).toBe("1.5"); // 6 L / 4 L
  });

  it("lista bajo stock (incluye serializados por conteo de seriales)", async () => {
    await crearProducto({ nombre: "Bajo", stock: 1, stock_minimo: 5 });
    await crearProducto({ nombre: "Ok", stock: 50, stock_minimo: 5 });
    const bat = await crearProducto({ nombre: "Batería", requiere_serial: true, stock_minimo: 2 });
    await crearSerial(bat.id, "S1");

    const res = await llamar(resumen, { url: "/api/dashboard/summary" });

    expect(res.body.bajoStock.map((p: any) => p.nombre).sort()).toEqual(["Bajo", "Batería"]);
  });

  // B04
  it("[B04] el valor de inventario no incluye seriales dados de baja", async () => {
    const bat = await crearProducto({ requiere_serial: true, precio: 1000 });
    await crearSerial(bat.id, "OK");
    await crearSerial(bat.id, "BAJA", { activo: false });

    const res = await llamar(resumen, { url: "/api/dashboard/summary" });

    expect(res.body.inventarioTotal).toBe(1000);
  });
});

describe("GET /api/dashboard/chart", () => {
  it("exige fechas", async () => {
    expect((await llamar(grafica, { url: "/api/dashboard/chart" })).status).toBe(400);
  });

  it("agrupa las ventas completadas del rango", async () => {
    const p = await crearProducto({ stock: 20 });
    await vender(payloadVenta([{ producto_id: p.id, cantidad: 1, precio: 100 }]));
    await vender(payloadVenta([{ producto_id: p.id, cantidad: 2, precio: 100 }]));

    const hoy = hoyGT();
    const res = await llamar(grafica, {
      url: `/api/dashboard/chart?startDate=${hoy}&endDate=${hoy}`,
    });

    const total = res.body.reduce((a: number, r: any) => a + r.total, 0);
    expect(total).toBe(300);
  });
});

describe("/api/notas", () => {
  it("CRUD completo", async () => {
    const creada = await llamar(crearNota, {
      method: "POST",
      body: { items: ["Comprar filtros", "Llamar a cliente"] },
    });
    expect(creada.body.items).toEqual(["Comprar filtros", "Llamar a cliente"]);
    const id = String(creada.body.id);

    await llamar(editarNota, { method: "PUT", params: { id }, body: { items: ["Hecho"] } });
    const lista = await llamar(listarNotas);
    expect(lista.body.map((n: any) => n.items)).toEqual([["Hecho"]]);

    await llamar(borrarNota, { method: "DELETE", params: { id } });
    expect(await q(`SELECT * FROM notas`)).toHaveLength(0);
  });

  it("no crea notas vacías", async () => {
    const res = await llamar(crearNota, { method: "POST", body: { items: [] } });
    expect(res.status).toBe(400);
  });
});
