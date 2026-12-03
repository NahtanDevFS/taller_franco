import { describe, it, expect } from "vitest";
import { GET as listar, POST as crear } from "@/app/api/productos/route";
import { GET as ver, PUT as actualizar, DELETE as borrar } from "@/app/api/productos/[id]/route";
import { GET as buscarCodigo } from "@/app/api/productos/buscar-codigo/route";
import { GET as scan } from "@/app/api/ventas/scan/route";
import { POST as crearVenta } from "@/app/api/ventas/route";
import { q, uno, crearProducto, crearLiquido, crearSerial, crearParcial } from "../helpers/db";
import { llamar, payloadVenta } from "../helpers/http";

describe("GET /api/productos — listado unificado", () => {
  it("incluye catálogo y envases abiertos con uid único", async () => {
    const aceite = await crearLiquido({ nombre: "Aceite 4L", stock: 2 });
    await crearParcial(aceite.id, 1.5);
    await crearProducto({ nombre: "Filtro" });
    await crearProducto({ nombre: "Mano de obra", tipo: "servicio" }); // no se lista

    const res = await llamar(listar, { url: "/api/productos?page=1" });

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    const nombres = res.body.data.map((p: any) => p.nombre).sort();
    expect(nombres).toEqual(["Aceite 4L", "Filtro", "[ABIERTO] Aceite 4L"]);
    const uids = res.body.data.map((p: any) => String(p.uid));
    expect(new Set(uids).size).toBe(uids.length);
    const abierto = res.body.data.find((p: any) => p.origen === "parcial");
    expect(abierto.stock).toBe(1.5);
    expect(abierto.capacidad).toBe(4);
  });

  it("el stock de un producto serializado es el número de seriales disponibles y activos", async () => {
    const bat = await crearProducto({ nombre: "Batería", requiere_serial: true, stock: 99 });
    await crearSerial(bat.id, "A");
    await crearSerial(bat.id, "B");
    await crearSerial(bat.id, "C", { estado: "vendido" });
    await crearSerial(bat.id, "D", { activo: false });

    const res = await llamar(listar, { url: "/api/productos?page=1" });

    expect(res.body.data[0].stock).toBe(2);
  });

  it("filtra por texto (nombre o código)", async () => {
    await crearProducto({ nombre: "Bujía NGK", codigo_barras: "111" });
    await crearProducto({ nombre: "Filtro aire", codigo_barras: "222" });

    const porNombre = await llamar(listar, { url: "/api/productos?q=bujía" });
    const porCodigo = await llamar(listar, { url: "/api/productos?q=222" });

    expect(porNombre.body.data.map((p: any) => p.nombre)).toEqual(["Bujía NGK"]);
    expect(porCodigo.body.data.map((p: any) => p.nombre)).toEqual(["Filtro aire"]);
  });

  // B14
  it("[B14] con bajo stock, el total coincide con los productos devueltos", async () => {
    await crearProducto({ nombre: "Bajo", stock: 1, stock_minimo: 5 });
    await crearProducto({ nombre: "Normal 1", stock: 50, stock_minimo: 5 });
    await crearProducto({ nombre: "Normal 2", stock: 50, stock_minimo: 5 });

    const res = await llamar(listar, { url: "/api/productos?page=1&lowStock=true" });

    expect(res.body.data.map((p: any) => p.nombre)).toEqual(["Bajo"]);
    expect(res.body.total).toBe(1);
  });

  // B04
  it("[B04] all_batteries no cuenta seriales dados de baja", async () => {
    const bat = await crearProducto({ requiere_serial: true });
    await crearSerial(bat.id, "OK");
    await crearSerial(bat.id, "BAJA", { activo: false });

    const res = await llamar(listar, { url: "/api/productos?type=all_batteries" });

    expect(res.body[0].stock).toBe(1);
  });
});

describe("POST/PUT/DELETE /api/productos", () => {
  it("crea producto y reutiliza marca/categoría existentes sin duplicar (sin importar mayúsculas)", async () => {
    await q(`INSERT INTO marcas (nombre) VALUES ('Castrol')`);

    const res = await llamar(crear, {
      method: "POST",
      body: {
        nombre: "Aceite 20W-50",
        precio: 200,
        costo: 140,
        stock: 4,
        stock_minimo: 2,
        nueva_marca_nombre: "castrol",
        nueva_categoria_nombre: "Aceites",
        permite_fraccion: true,
        atributos: { capacidad: 4, unidad_medida: "Litros" },
      },
    });

    expect(res.status).toBe(200);
    expect(await q(`SELECT * FROM marcas`)).toHaveLength(1);
    expect(await q(`SELECT * FROM categorias`)).toHaveLength(1);
    expect(res.body.atributos).toEqual({ capacidad: 4, unidad_medida: "Litros" });
    expect(res.body.codigo_barras).toBeNull();
  });

  it("acepta los campos legacy es_liquido / capacidad / unidad_medida", async () => {
    const res = await llamar(crear, {
      method: "POST",
      body: {
        nombre: "Refrigerante",
        precio: 80,
        stock: 1,
        stock_minimo: 1,
        es_liquido: true,
        capacidad: "1",
        unidad_medida: "Galón",
      },
    });

    expect(res.body.permite_fraccion).toBe(true);
    expect(res.body.atributos).toEqual({ capacidad: 1, unidad_medida: "Galón" });
  });

  it("rechaza un código de barras duplicado sin crear nada", async () => {
    await crearProducto({ codigo_barras: "DUP" });
    const res = await llamar(crear, {
      method: "POST",
      body: { nombre: "Otro", codigo_barras: "DUP", precio: 1, stock: 1, stock_minimo: 1 },
    });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/^Ya existe un producto con ese código de barras/);
    expect(await q(`SELECT * FROM productos`)).toHaveLength(1);
  });

  it("actualiza un producto y devuelve los alias legacy en GET", async () => {
    const { id } = await crearProducto({ nombre: "Viejo" });

    await llamar(actualizar, {
      method: "PUT",
      params: { id: String(id) },
      body: {
        nombre: "Nuevo",
        codigo_barras: "  ",
        precio: 150,
        costo: 90,
        stock: 3,
        stock_minimo: 1,
        permite_fraccion: true,
        atributos: { capacidad: 5, unidad_medida: "Litros" },
      },
    });
    const res = await llamar(ver, { params: { id: String(id) } });

    expect(res.body.nombre).toBe("Nuevo");
    expect(res.body.codigo_barras).toBeNull();
    expect(res.body.es_liquido).toBe(true);
    expect(Number(res.body.capacidad)).toBe(5);
  });

  it("no permite borrar un producto con ventas (409)", async () => {
    const { id } = await crearProducto();
    await llamar(crearVenta, {
      method: "POST",
      body: payloadVenta([{ producto_id: id, cantidad: 1, precio: 100 }]),
    });

    const res = await llamar(borrar, { method: "DELETE", params: { id: String(id) } });

    expect(res.status).toBe(409);
    expect(await q(`SELECT * FROM productos`)).toHaveLength(1);
  });

  it("borra un producto sin ventas", async () => {
    const { id } = await crearProducto();
    const res = await llamar(borrar, { method: "DELETE", params: { id: String(id) } });
    expect(res.status).toBe(200);
    expect(await q(`SELECT * FROM productos`)).toHaveLength(0);
  });
});

describe("GET /api/productos/buscar-codigo", () => {
  it("encuentra por serial y devuelve el serial detectado", async () => {
    const bat = await crearProducto({ nombre: "Batería", requiere_serial: true });
    await crearSerial(bat.id, "SER-1");
    await crearSerial(bat.id, "SER-2");

    const res = await llamar(buscarCodigo, { url: "/api/productos/buscar-codigo?codigo=SER-1" });

    expect(res.status).toBe(200);
    expect(res.body.nombre).toBe("Batería");
    expect(res.body.numero_serie_detectado).toBe("SER-1");
    expect(res.body.stock).toBe(2);
  });

  it("encuentra por código de barras", async () => {
    await crearProducto({ nombre: "Filtro", codigo_barras: "7501", stock: 4 });
    const res = await llamar(buscarCodigo, { url: "/api/productos/buscar-codigo?codigo=7501" });
    expect(res.body.nombre).toBe("Filtro");
    expect(res.body.stock).toBe(4);
    expect(res.body.numero_serie_detectado).toBeNull();
  });

  it("no encuentra seriales vendidos ni dados de baja", async () => {
    const bat = await crearProducto({ requiere_serial: true });
    await crearSerial(bat.id, "VEND", { estado: "vendido" });
    await crearSerial(bat.id, "BAJA", { activo: false });

    const a = await llamar(buscarCodigo, { url: "/api/productos/buscar-codigo?codigo=VEND" });
    const b = await llamar(buscarCodigo, { url: "/api/productos/buscar-codigo?codigo=BAJA" });

    expect(a.status).toBe(404);
    expect(b.status).toBe(404);
  });

  it("400 sin código y 404 si no existe", async () => {
    expect((await llamar(buscarCodigo, { url: "/api/productos/buscar-codigo" })).status).toBe(400);
    expect(
      (await llamar(buscarCodigo, { url: "/api/productos/buscar-codigo?codigo=NADA" })).status
    ).toBe(404);
  });

  // B04
  it("[B04] el stock devuelto no cuenta seriales dados de baja", async () => {
    const bat = await crearProducto({ requiere_serial: true, codigo_barras: "BAT" });
    await crearSerial(bat.id, "OK");
    await crearSerial(bat.id, "BAJA", { activo: false });

    const res = await llamar(buscarCodigo, { url: "/api/productos/buscar-codigo?codigo=BAT" });

    expect(res.body.stock).toBe(1);
  });
});

describe("GET /api/ventas/scan", () => {
  it("detecta un serial disponible", async () => {
    const bat = await crearProducto({ requiere_serial: true, precio: 900 });
    await crearSerial(bat.id, "SCAN-1");

    const res = await llamar(scan, { url: "/api/ventas/scan?code=SCAN-1" });

    expect(res.body.type).toBe("SERIAL_DETECTED");
    expect(res.body.data.precio).toBe(900);
  });

  // B13
  it("[B13] detecta un producto por código de barras", async () => {
    await crearProducto({ codigo_barras: "7501" });
    const res = await llamar(scan, { url: "/api/ventas/scan?code=7501" });
    expect(res.status).toBe(200);
    expect(res.body.type).toBe("STANDARD_PRODUCT");
  });
});
