import { describe, it, expect } from "vitest";
import { GET as obtenerProducto, PUT as actualizar } from "@/app/api/productos/[id]/route";
import { GET as listarProductos } from "@/app/api/productos/route";
import { POST as restock } from "@/app/api/productos/[id]/stock/route";
import { POST as crearVenta } from "@/app/api/ventas/route";
import { GET as listarSeriales } from "@/app/api/seriales/route";
import { GET as tiposSerial } from "@/app/api/seriales/productos/route";
import { crearProducto, crearSerial, q, uno } from "../helpers/db";
import { llamar, payloadVenta } from "../helpers/http";

const editar = (id: number, body: Record<string, unknown>) =>
  llamar(actualizar, {
    method: "PUT",
    params: { id: String(id) },
    body: { nombre: "X", precio: 100, costo: 60, stock_minimo: 5, ...body },
  });

const fechaPrecio = async (id: number) =>
  (await uno<{ f: Date | null }>("SELECT precio_actualizado_at f FROM productos WHERE id=$1", [id])).f;

describe("fecha de último cambio de precio", () => {
  it("empieza sin registro y no cambia con ventas, restock ni ediciones sin cambio de precio", async () => {
    const { id } = await crearProducto({ precio: 100, costo: 60, stock: 10 });
    expect(await fechaPrecio(id)).toBeNull();

    await llamar(crearVenta, {
      method: "POST",
      body: payloadVenta([{ producto_id: id, cantidad: 1, precio: 100 }]),
    });
    await llamar(restock, { method: "POST", params: { id: String(id) }, body: { cantidad: 3 } });
    await editar(id, { nombre: "Otro nombre", precio: 100 });

    expect(await fechaPrecio(id)).toBeNull();
    expect(await q("SELECT 1 FROM historial_precios WHERE producto_id=$1", [id])).toHaveLength(0);
  });

  it("al cambiar el precio guarda la fecha y el historial; la API los devuelve", async () => {
    const { id } = await crearProducto({ precio: 100, costo: 60 });
    await editar(id, { precio: 120, costo: 60 });
    await editar(id, { precio: 120, costo: 70 }); // solo costo: historial sí, fecha de precio no cambia

    const fecha1 = await fechaPrecio(id);
    expect(fecha1).not.toBeNull();

    const r = await llamar(obtenerProducto, { params: { id: String(id) } });
    expect(r.status).toBe(200);
    expect(r.body.precio_actualizado_at).not.toBeNull();
    const h = r.body.historial_precios;
    expect(h).toHaveLength(2);
    // más reciente primero
    expect(Number(h[0].costo_anterior)).toBe(60);
    expect(Number(h[0].costo_nuevo)).toBe(70);
    expect(Number(h[1].precio_anterior)).toBe(100);
    expect(Number(h[1].precio_nuevo)).toBe(120);

    const lista = await llamar(listarProductos, { url: "/api/productos?page=1" });
    const fila = lista.body.data.find((p: any) => Number(p.id) === Number(id));
    expect(fila.precio_actualizado_at).not.toBeNull();
  });
});

describe("filtro de seriales por tipo de batería", () => {
  it("lista los tipos con sus disponibles y filtra por producto", async () => {
    const a = await crearProducto({ nombre: "Batería 24R", requiere_serial: true, stock: 0 });
    const b = await crearProducto({ nombre: "Batería 42", requiere_serial: true, stock: 0 });
    await crearSerial(a.id, "A-1");
    await crearSerial(a.id, "A-2", { estado: "vendido" });
    await crearSerial(a.id, "A-3", { activo: false });
    await crearSerial(b.id, "B-1");

    const tipos = await llamar(tiposSerial);
    expect(tipos.status).toBe(200);
    const ta = tipos.body.find((t: any) => t.id === Number(a.id));
    expect(ta).toMatchObject({ nombre: "Batería 24R", disponibles: 1, total: 2 });

    const soloA = await llamar(listarSeriales, { url: `/api/seriales?producto=${a.id}` });
    expect(soloA.body.map((s: any) => s.serial).sort()).toEqual(["A-1", "A-2"]);

    const aDisp = await llamar(listarSeriales, {
      url: `/api/seriales?producto=${a.id}&estado=disponible`,
    });
    expect(aDisp.body.map((s: any) => s.serial)).toEqual(["A-1"]);

    const todos = await llamar(listarSeriales, { url: "/api/seriales" });
    expect(todos.body).toHaveLength(3);
  });

  it("rechaza un producto inválido", async () => {
    const r = await llamar(listarSeriales, { url: "/api/seriales?producto=1;DROP" });
    expect(r.status).toBe(400);
  });
});
