import { describe, it, expect } from "vitest";
import { DELETE as eliminar, PATCH as archivar } from "@/app/api/productos/[id]/route";
import { GET as listarProductos } from "@/app/api/productos/route";
import { GET as buscarCodigo } from "@/app/api/productos/buscar-codigo/route";
import { GET as escanear } from "@/app/api/ventas/scan/route";
import { POST as restock } from "@/app/api/productos/[id]/stock/route";
import { POST as cargarLote } from "@/app/api/seriales/batch/route";
import { GET as tiposSerial } from "@/app/api/seriales/productos/route";
import { GET as resumen } from "@/app/api/dashboard/summary/route";
import { GET as productosVendidos } from "@/app/api/dashboard/productos-vendidos/route";
import { POST as crearVenta } from "@/app/api/ventas/route";
import { crearProducto, crearSerial } from "../helpers/db";
import { llamar, payloadVenta } from "../helpers/http";

const pid = (id: number | string) => ({ id: String(id) });
const ids = (filas: any[]) => filas.map((p) => Number(p.id));

async function conVenta(extra: Record<string, unknown> = {}) {
  const p = await crearProducto({ nombre: "Filtro viejo", codigo_barras: "ARCH-1", stock: 5, ...extra });
  await llamar(crearVenta, {
    method: "POST",
    body: payloadVenta([{ producto_id: p.id, cantidad: 1, precio: 100 }]),
  });
  return p;
}

const setArchivado = (id: number, archivado: unknown) =>
  llamar(archivar, { method: "PATCH", params: pid(id), body: { archivado } });

describe("eliminar / archivar productos", () => {
  it("un producto sin ventas se elimina como antes", async () => {
    const p = await crearProducto();
    const r = await llamar(eliminar, { method: "DELETE", params: pid(p.id) });
    expect(r.status).toBe(200);
  });

  it("con ventas responde 409 ofreciendo archivar e informa el stock restante", async () => {
    const p = await conVenta();
    const r = await llamar(eliminar, { method: "DELETE", params: pid(p.id) });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ tiene_ventas: true, puede_archivar: true, stock: 4 });
  });

  it("archivado: sale de la lista, el POS, alertas y el inventario; sigue en reportes de ventas", async () => {
    const p = await conVenta({ stock_minimo: 10 }); // queda en bajo stock (4 <= 10)
    const antes = await llamar(resumen);

    const r = await setArchivado(p.id, true);
    expect(r.status).toBe(200);
    expect(r.body.archivado_at).not.toBeNull();

    const lista = await llamar(listarProductos, { url: "/api/productos?page=1" });
    expect(ids(lista.body.data)).not.toContain(Number(p.id));

    const busqueda = await llamar(listarProductos, { url: "/api/productos?page=1&q=Filtro" });
    expect(ids(busqueda.body.data)).not.toContain(Number(p.id));

    const archivados = await llamar(listarProductos, { url: "/api/productos?page=1&archivados=true" });
    expect(ids(archivados.body.data)).toEqual([Number(p.id)]);

    expect((await llamar(buscarCodigo, { url: "/api/productos/buscar-codigo?codigo=ARCH-1" })).status).toBe(404);
    const scan = await llamar(escanear, { url: "/api/ventas/scan?code=ARCH-1" });
    expect(scan.body.type).not.toBe("STANDARD_PRODUCT");

    const despues = await llamar(resumen);
    expect(Number(despues.body.totalProductos)).toBe(Number(antes.body.totalProductos) - 1);
    expect(Number(despues.body.inventarioTotal)).toBe(Number(antes.body.inventarioTotal) - 400);
    expect(JSON.stringify(antes.body.bajoStock)).toContain("Filtro viejo");
    expect(JSON.stringify(despues.body.bajoStock)).not.toContain("Filtro viejo");

    const vendidos = await llamar(productosVendidos, { url: "/api/dashboard/productos-vendidos" });
    const fila = vendidos.body.data.find((f: any) => f.producto_id === Number(p.id));
    expect(fila).toMatchObject({ cantidad: 1, archivado: true });
  });

  it("no permite restock ni cargar seriales a un archivado", async () => {
    const p = await conVenta();
    await setArchivado(p.id, true);
    const r = await llamar(restock, { method: "POST", params: pid(p.id), body: { cantidad: 2 } });
    expect(r.status).toBe(400);

    const bat = await crearProducto({ requiere_serial: true, stock: 0 });
    await crearSerial(bat.id, "S-1");
    await setArchivado(bat.id, true);
    const lote = await llamar(cargarLote, {
      method: "POST",
      body: { producto_id: bat.id, seriales: ["S-2"] },
    });
    expect(lote.status).toBe(400);
    const tipos = await llamar(tiposSerial);
    expect(tipos.body.map((t: any) => t.id)).not.toContain(Number(bat.id));
  });

  it("restaurar lo devuelve a la lista", async () => {
    const p = await conVenta();
    await setArchivado(p.id, true);
    const r = await setArchivado(p.id, false);
    expect(r.body.archivado_at).toBeNull();
    const lista = await llamar(listarProductos, { url: "/api/productos?page=1" });
    expect(ids(lista.body.data)).toContain(Number(p.id));
  });

  it("valida el body y no archiva servicios ni repuestos genéricos", async () => {
    const p = await crearProducto();
    expect((await setArchivado(p.id, "si")).status).toBe(400);
    const serv = await crearProducto({ tipo: "servicio" });
    expect((await setArchivado(serv.id, true)).status).toBe(404);
  });
});
