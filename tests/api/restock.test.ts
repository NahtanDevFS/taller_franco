import { describe, it, expect } from "vitest";
import { POST as restock } from "@/app/api/productos/[id]/stock/route";
import { PUT as actualizar } from "@/app/api/productos/[id]/route";
import { POST as crearVenta } from "@/app/api/ventas/route";
import { crearProducto, crearLiquido, stockDe } from "../helpers/db";
import { llamar, payloadVenta } from "../helpers/http";

const reponer = (id: number, body: any) =>
  llamar(restock, { method: "POST", params: { id: String(id) }, body });

describe("POST /api/productos/[id]/stock — restock rápido", () => {
  it("sumar agrega al stock actual de la BD", async () => {
    const { id } = await crearProducto({ stock: 3 });
    const res = await reponer(id, { modo: "sumar", cantidad: 12 });
    expect(res.status).toBe(200);
    expect(Number(res.body.stock_anterior)).toBe(3);
    expect(Number(res.body.stock)).toBe(15);
    expect(await stockDe(id)).toBe(15);
  });

  it("sumar no pisa una venta hecha mientras tanto", async () => {
    const { id } = await crearProducto({ stock: 10 });
    // el usuario ve 10 en pantalla; se venden 2; luego agrega 5
    await llamar(crearVenta, {
      method: "POST",
      body: payloadVenta([{ producto_id: id, cantidad: 2, precio: 100 }]),
    });
    await reponer(id, { cantidad: 5 }); // modo por defecto: sumar
    expect(await stockDe(id)).toBe(13);
  });

  it("fijar corrige el stock a un valor exacto (también a 0)", async () => {
    const { id } = await crearProducto({ stock: 10 });
    await reponer(id, { modo: "fijar", cantidad: 7 });
    expect(await stockDe(id)).toBe(7);
    await reponer(id, { modo: "fijar", cantidad: 0 });
    expect(await stockDe(id)).toBe(0);
  });

  it("líquidos: suma envases cerrados", async () => {
    const aceite = await crearLiquido({ stock: 1 });
    await reponer(aceite.id, { cantidad: 4 });
    expect(await stockDe(aceite.id)).toBe(5);
  });

  it("rechaza cantidades inválidas sin tocar el stock", async () => {
    const { id } = await crearProducto({ stock: 10 });
    for (const body of [
      { modo: "sumar", cantidad: 0 },
      { modo: "sumar", cantidad: -3 },
      { modo: "sumar", cantidad: 1.5 },
      { modo: "sumar", cantidad: "abc" },
      { modo: "fijar", cantidad: -1 },
      { modo: "otro", cantidad: 1 },
    ]) {
      expect((await reponer(id, body)).status).toBe(400);
    }
    expect(await stockDe(id)).toBe(10);
  });

  it("serializados y servicios no se reponen por aquí", async () => {
    const bat = await crearProducto({ requiere_serial: true, stock: 0 });
    const serv = await crearProducto({ tipo: "servicio", stock: 0 });
    expect((await reponer(bat.id, { cantidad: 1 })).status).toBe(400);
    expect((await reponer(serv.id, { cantidad: 1 })).status).toBe(400);
  });

  it("producto inexistente: 404", async () => {
    expect((await reponer(999999, { cantidad: 1 })).status).toBe(404);
  });
});

describe("PUT /api/productos/[id] y el stock", () => {
  it("sin campo stock (no se cambió en el formulario) no devuelve el stock vendido", async () => {
    const { id } = await crearProducto({ stock: 10 });
    // se vende 2 mientras el formulario (que cargó stock 10) está abierto
    await llamar(crearVenta, {
      method: "POST",
      body: payloadVenta([{ producto_id: id, cantidad: 2, precio: 100 }]),
    });

    await llamar(actualizar, {
      method: "PUT",
      params: { id: String(id) },
      body: { nombre: "X", precio: 120, costo: 60, stock_minimo: 5 },
    });

    expect(await stockDe(id)).toBe(8);
  });

  it("si el formulario envía stock (se cambió a mano), lo fija", async () => {
    const { id } = await crearProducto({ stock: 10 });
    const r = await llamar(actualizar, {
      method: "PUT",
      params: { id: String(id) },
      body: { nombre: "X", precio: 120, costo: 60, stock: 25, stock_minimo: 5 },
    });
    expect(r.status).toBe(200);
    expect(await stockDe(id)).toBe(25);
  });

  it("rechaza stock negativo o decimal al editar", async () => {
    const { id } = await crearProducto({ stock: 10 });
    for (const stock of [-1, 2.5]) {
      const r = await llamar(actualizar, {
        method: "PUT",
        params: { id: String(id) },
        body: { nombre: "X", precio: 120, costo: 60, stock, stock_minimo: 5 },
      });
      expect(r.status).toBe(400);
    }
    expect(await stockDe(id)).toBe(10);
  });

  it("ignora el stock enviado para productos con serial", async () => {
    const bat = await crearProducto({ requiere_serial: true, stock: 0 });
    await llamar(actualizar, {
      method: "PUT",
      params: { id: String(bat.id) },
      body: { nombre: "B", precio: 500, costo: 300, stock: 9, stock_minimo: 1, requiere_serial: true },
    });
    expect(await stockDe(bat.id)).toBe(0);
  });
});
