import { describe, it, expect } from "vitest";
import { POST as cargarLote } from "@/app/api/seriales/batch/route";
import { GET as listarSeriales, PATCH as accionSerial } from "@/app/api/seriales/route";
import {
  GET as listarParciales,
  PATCH as bajaParcial,
} from "@/app/api/inventario-parcial/route";
import { q, uno, crearProducto, crearLiquido, crearSerial, crearParcial } from "../helpers/db";
import { GET as buscarCodigo } from "@/app/api/productos/buscar-codigo/route";
import { POST as crearVenta } from "@/app/api/ventas/route";
import { llamar, payloadVenta } from "../helpers/http";

describe("POST /api/seriales/batch — carga masiva", () => {
  it("agrega seriales nuevos, limpia espacios y omite duplicados", async () => {
    const bat = await crearProducto({ requiere_serial: true });
    await crearSerial(bat.id, "EXISTE");

    const res = await llamar(cargarLote, {
      method: "POST",
      body: { producto_id: bat.id, seriales: [" N-1 ", "N-2", "N-2", "", "EXISTE"] },
    });

    expect(res.status).toBe(200);
    expect(res.body.agregados).toBe(2);
    expect(res.body.detalle_omitidos).toEqual(["EXISTE"]);
    const seriales = await q(`SELECT serial FROM existencias_serializadas ORDER BY serial`);
    expect(seriales.map((s) => s.serial)).toEqual(["EXISTE", "N-1", "N-2"]);
  });

  it("rechaza productos que no manejan seriales", async () => {
    const normal = await crearProducto();
    const res = await llamar(cargarLote, {
      method: "POST",
      body: { producto_id: normal.id, seriales: ["X"] },
    });
    expect(res.status).toBe(400);
    expect(await q(`SELECT * FROM existencias_serializadas`)).toHaveLength(0);
  });

  it("400 si la lista viene vacía", async () => {
    const bat = await crearProducto({ requiere_serial: true });
    const res = await llamar(cargarLote, {
      method: "POST",
      body: { producto_id: bat.id, seriales: [] },
    });
    expect(res.status).toBe(400);
  });
});

describe("/api/seriales — listado, baja y garantía", () => {
  it("lista solo activos y filtra por estado", async () => {
    const bat = await crearProducto({ requiere_serial: true });
    await crearSerial(bat.id, "D-1");
    await crearSerial(bat.id, "V-1", { estado: "vendido" });
    await crearSerial(bat.id, "BAJA", { activo: false });

    const todos = await llamar(listarSeriales, { url: "/api/seriales" });
    const vendidos = await llamar(listarSeriales, { url: "/api/seriales?estado=vendido" });

    expect(todos.body.map((s: any) => s.serial).sort()).toEqual(["D-1", "V-1"]);
    expect(vendidos.body.map((s: any) => s.serial)).toEqual(["V-1"]);
  });

  it("dar de baja marca activo = false", async () => {
    const bat = await crearProducto({ requiere_serial: true });
    const s = await crearSerial(bat.id, "X");

    const res = await llamar(accionSerial, {
      method: "PATCH",
      body: { id: s.id, action: "delete" },
    });

    expect(res.status).toBe(200);
    expect((await uno(`SELECT activo FROM existencias_serializadas WHERE id=$1`, [s.id])).activo).toBe(false);
  });

  // B04
  it("[B04] un serial dado de baja deja de contar como stock y no se puede vender", async () => {
    const bat = await crearProducto({ requiere_serial: true, codigo_barras: "BAT" });
    const s = await crearSerial(bat.id, "X");
    await crearSerial(bat.id, "Y");

    await llamar(accionSerial, { method: "PATCH", body: { id: s.id, action: "delete" } });

    const busqueda = await llamar(buscarCodigo, { url: "/api/productos/buscar-codigo?codigo=BAT" });
    expect(busqueda.body.stock).toBe(1);
    const venta = await llamar(crearVenta, {
      method: "POST",
      body: payloadVenta([
        { producto_id: bat.id, cantidad: 1, precio: 900, datos_extra: { numero_serie: "X" } },
      ]),
    });
    expect(venta.status).toBe(409);
  });

  it("activar garantía calcula la fecha fin con garantia_meses", async () => {
    const bat = await crearProducto({
      requiere_serial: true,
      tiene_garantia: true,
      atributos: { garantia_meses: 12 },
    });
    const s = await crearSerial(bat.id, "G-1");

    const res = await llamar(accionSerial, {
      method: "PATCH",
      body: { id: s.id, action: "activate_warranty", fecha_inicio: "2026-03-15" },
    });

    expect(res.status).toBe(200);
    const r = await uno(
      `SELECT fecha_inicio_garantia::date::text AS ini, fecha_fin_garantia::date::text AS fin
       FROM existencias_serializadas WHERE id=$1`,
      [s.id]
    );
    expect(r).toEqual({ ini: "2026-03-15", fin: "2027-03-15" });
  });

  it("no activa garantía si el producto no la tiene configurada", async () => {
    const bat = await crearProducto({ requiere_serial: true });
    const s = await crearSerial(bat.id, "G-2");
    const res = await llamar(accionSerial, {
      method: "PATCH",
      body: { id: s.id, action: "activate_warranty", fecha_inicio: "2026-03-15" },
    });
    expect(res.status).toBe(400);
  });

  // B15
  it("[B15] garantía de 1 mes desde el 31 de enero termina el 28 de febrero", async () => {
    const bat = await crearProducto({ requiere_serial: true, atributos: { garantia_meses: 1 } });
    const s = await crearSerial(bat.id, "G-3");

    await llamar(accionSerial, {
      method: "PATCH",
      body: { id: s.id, action: "activate_warranty", fecha_inicio: "2026-01-31" },
    });

    const r = await uno(
      `SELECT fecha_fin_garantia::date::text AS fin FROM existencias_serializadas WHERE id=$1`,
      [s.id]
    );
    expect(r.fin).toBe("2026-02-28");
  });
});

describe("/api/inventario-parcial — productos abiertos", () => {
  it("lista solo envases activos con cantidad", async () => {
    const aceite = await crearLiquido();
    await crearParcial(aceite.id, 2);
    const vacio = await crearParcial(aceite.id, 0);
    const baja = await crearParcial(aceite.id, 1);
    await q(`UPDATE inventario_parcial SET activo=false WHERE id=$1`, [baja.id]);

    const res = await llamar(listarParciales, { url: "/api/inventario-parcial" });

    expect(res.body).toHaveLength(1);
    expect(Number(res.body[0].cantidad_restante)).toBe(2);
    expect(res.body[0].unidad_medida).toBe("Litros");
    expect(vacio.id).toBeDefined();
  });

  it("dar de baja un envase lo desactiva", async () => {
    const aceite = await crearLiquido();
    const p = await crearParcial(aceite.id, 2);

    const res = await llamar(bajaParcial, { method: "PATCH", body: { id: p.id } });

    expect(res.status).toBe(200);
    expect((await uno(`SELECT activo FROM inventario_parcial WHERE id=$1`, [p.id])).activo).toBe(false);
  });
});
