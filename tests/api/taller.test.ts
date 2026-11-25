import { describe, it, expect } from "vitest";
import { GET as buscarLegacy } from "@/app/api/taller/route";
import { GET as buscarVehiculos, POST as crearVehiculo } from "@/app/api/taller/vehiculos/route";
import {
  GET as verVehiculo,
  PATCH as editarVehiculo,
  DELETE as bajaVehiculo,
} from "@/app/api/taller/vehiculos/[id]/route";
import { GET as buscarClientes } from "@/app/api/taller/clientes/route";
import { POST as crearOrden } from "@/app/api/taller/ordenes/route";
import { GET as verOrden, PATCH as editarOrden } from "@/app/api/taller/ordenes/[id]/route";
import { POST as agregarDetalle } from "@/app/api/taller/ordenes/[id]/detalles/route";
import {
  PATCH as editarDetalle,
  DELETE as borrarDetalle,
} from "@/app/api/taller/detalles/[id]/route";
import { q, uno } from "../helpers/db";
import { llamar } from "../helpers/http";

async function nuevoVehiculo(placa = "p123abc", cliente = "Juan Pérez", telefono = "5555-0001") {
  const res = await llamar(crearVehiculo, {
    method: "POST",
    body: {
      placa,
      marca: "Toyota",
      modelo: "Hilux",
      anio: "2015",
      nuevo_cliente_nombre: cliente,
      nuevo_cliente_telefono: telefono,
    },
  });
  return res.body;
}

describe("vehículos y clientes", () => {
  it("crea vehículo con cliente nuevo en una transacción y guarda la placa en mayúsculas", async () => {
    const v = await nuevoVehiculo("p123abc");

    expect(v.placa).toBe("P123ABC");
    expect(v.anio).toBe(2015);
    const cliente = await uno(`SELECT * FROM clientes WHERE id=$1`, [v.cliente_id]);
    expect(cliente.nombre).toBe("Juan Pérez");
  });

  it("una placa repetida no crea cliente huérfano", async () => {
    await nuevoVehiculo("P1");
    const res = await llamar(crearVehiculo, {
      method: "POST",
      body: { placa: "p1", nuevo_cliente_nombre: "Otro" },
    });
    expect(res.status).toBe(409);
    expect(await q(`SELECT * FROM clientes`)).toHaveLength(1);
  });

  it("busca por placa o por nombre del cliente y excluye inactivos", async () => {
    const a = await nuevoVehiculo("AAA111", "María López");
    await nuevoVehiculo("BBB222", "Pedro Gómez", "5555-0002");
    await llamar(bajaVehiculo, { method: "DELETE", params: { id: String(a.id) } });

    const porPlaca = await llamar(buscarVehiculos, { url: "/api/taller/vehiculos?q=bbb" });
    const porNombre = await llamar(buscarVehiculos, { url: "/api/taller/vehiculos?q=maría" });

    expect(porPlaca.body.data.map((v: any) => v.placa)).toEqual(["BBB222"]);
    expect(porNombre.body.data).toHaveLength(0);
  });

  // B17
  it("[B17] /api/taller (legacy) no devuelve vehículos dados de baja", async () => {
    const v = await nuevoVehiculo("ZZZ999");
    await llamar(bajaVehiculo, { method: "DELETE", params: { id: String(v.id) } });

    const res = await llamar(buscarLegacy, { url: "/api/taller?q=ZZZ" });

    expect(res.body.data).toHaveLength(0);
  });

  it("autocompletar clientes requiere al menos 2 caracteres", async () => {
    await nuevoVehiculo("C1", "Carlos Ruiz");
    expect((await llamar(buscarClientes, { url: "/api/taller/clientes?q=c" })).body).toEqual([]);
    const res = await llamar(buscarClientes, { url: "/api/taller/clientes?q=car" });
    expect(res.body.map((c: any) => c.nombre)).toEqual(["Carlos Ruiz"]);
  });

  it("no permite asignar a un cliente un teléfono que ya usa otro cliente", async () => {
    const a = await nuevoVehiculo("A1", "Ana", "1111");
    await nuevoVehiculo("B1", "Beto", "2222");

    const res = await llamar(editarVehiculo, {
      method: "PATCH",
      params: { id: String(a.id) },
      body: { cliente_id: a.cliente_id, actualizar_telefono: true, telefono_nuevo: "2222" },
    });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/ya pertenece a otro cliente/);
    expect((await uno(`SELECT telefono FROM clientes WHERE id=$1`, [a.cliente_id])).telefono).toBe("1111");
  });

  it("editar datos del vehículo", async () => {
    const v = await nuevoVehiculo("E1");
    const res = await llamar(editarVehiculo, {
      method: "PATCH",
      params: { id: String(v.id) },
      body: { color: "Rojo", placa: "e2" },
    });
    expect(res.body.color).toBe("Rojo");
    expect(res.body.placa).toBe("E2");
  });
});

describe("órdenes de servicio", () => {
  it("flujo completo: abrir orden, agregar/editar/borrar trabajos, terminar y ver historial", async () => {
    const v = await nuevoVehiculo("ORD1");

    const orden = await llamar(crearOrden, {
      method: "POST",
      body: { vehiculo_id: v.id, kilometraje: 120500, notas_generales: "Ruido en frenos" },
    });
    expect(orden.status).toBe(200);
    const oid = String(orden.body.id);

    const d1 = await llamar(agregarDetalle, {
      method: "POST",
      params: { id: oid },
      body: { servicio_realizado: "Cambio de pastillas" },
    });
    const d2 = await llamar(agregarDetalle, {
      method: "POST",
      params: { id: oid },
      body: { servicio_realizado: "Cambio de aceite", detalle_servicio: "20W-50" },
    });
    await llamar(editarDetalle, {
      method: "PATCH",
      params: { id: String(d1.body.id) },
      body: { detalle_servicio: "Delanteras" },
    });
    await llamar(borrarDetalle, { method: "DELETE", params: { id: String(d2.body.id) } });
    await llamar(editarOrden, {
      method: "PATCH",
      params: { id: oid },
      body: { estado: "terminado" },
    });

    const detalle = await llamar(verOrden, { params: { id: oid } });
    expect(detalle.body.orden.estado).toBe("terminado");
    expect(detalle.body.orden.placa).toBe("ORD1");
    expect(detalle.body.detalles).toHaveLength(1);
    expect(detalle.body.detalles[0].detalle_servicio).toBe("Delanteras");

    const hist = await llamar(verVehiculo, { params: { id: String(v.id) } });
    expect(hist.body.historial).toHaveLength(1);
    expect(hist.body.historial[0].resumen_trabajos).toBe("Cambio de pastillas");
  });

  it("una orden cancelada desaparece del historial y del detalle", async () => {
    const v = await nuevoVehiculo("CAN1");
    const orden = await llamar(crearOrden, {
      method: "POST",
      body: { vehiculo_id: v.id, kilometraje: 1000 },
    });
    await llamar(editarOrden, {
      method: "PATCH",
      params: { id: String(orden.body.id) },
      body: { estado: "cancelado" },
    });

    const hist = await llamar(verVehiculo, { params: { id: String(v.id) } });
    const det = await llamar(verOrden, { params: { id: String(orden.body.id) } });
    expect(hist.body.historial).toHaveLength(0);
    expect(det.status).toBe(404);
  });

  it("detalle sin nombre de servicio responde 400", async () => {
    const v = await nuevoVehiculo("D400");
    const orden = await llamar(crearOrden, {
      method: "POST",
      body: { vehiculo_id: v.id, kilometraje: 1 },
    });
    const res = await llamar(agregarDetalle, {
      method: "POST",
      params: { id: String(orden.body.id) },
      body: { detalle_servicio: "sin nombre" },
    });
    expect(res.status).toBe(400);
  });

  // B18
  it("[B18] acepta kilometraje 0 (vehículo nuevo / odómetro no registrado)", async () => {
    const v = await nuevoVehiculo("KM0");
    const res = await llamar(crearOrden, {
      method: "POST",
      body: { vehiculo_id: v.id, kilometraje: 0 },
    });
    expect(res.status).toBe(200);
  });
});
