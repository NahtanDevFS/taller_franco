import { NextResponse } from "next/server";
import { ErrorNegocio, respuestaError } from "@/lib/api/errores";
import { pool } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") || "";

  try {
    if (!q) {
      const sqlRecent = `
        SELECT v.*, c.nombre as cliente_nombre, c.telefono as cliente_telefono
        FROM vehiculos v
        LEFT JOIN clientes c ON v.cliente_id = c.id
        WHERE v.activo = true
        ORDER BY v.updated_at DESC
        LIMIT 5
      `;
      const res = await pool.query(sqlRecent);
      return NextResponse.json({ data: res.rows });
    }

    const sqlSearch = `
      SELECT v.*, c.nombre as cliente_nombre, c.telefono as cliente_telefono
      FROM vehiculos v
      LEFT JOIN clientes c ON v.cliente_id = c.id
      WHERE v.activo = true AND v.placa ILIKE $1 OR v.activo = true AND c.nombre ILIKE $1
      ORDER BY v.placa ASC
      LIMIT 10
    `;
    const res = await pool.query(sqlSearch, [`%${q}%`]);

    return NextResponse.json({ data: res.rows });
  } catch (error: any) {
    return respuestaError(error, "/api/taller/vehiculos");
  }
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const client = await pool.connect();

  try {
    const body = await request.json();

    const placa = String(body.placa || "").trim().toUpperCase();
    if (!placa) throw new ErrorNegocio("La placa es obligatoria");

    await client.query("BEGIN");

    let clienteId = body.cliente_id;

    if (!clienteId && body.nuevo_cliente_nombre) {
      const telefono = body.nuevo_cliente_telefono?.trim() || null;
      if (telefono) {
        const dup = await client.query("SELECT id FROM clientes WHERE telefono = $1", [telefono]);
        if (dup.rows.length > 0)
          throw new ErrorNegocio(`El teléfono ${telefono} ya pertenece a otro cliente.`, 409);
      }
      const insertClienteSql = `
        INSERT INTO clientes (nombre, telefono, nit_rfc)
        VALUES ($1, $2, $3)
        RETURNING id
      `;
      const resC = await client.query(insertClienteSql, [
        body.nuevo_cliente_nombre,
        telefono,
        body.nuevo_cliente_nit || null,
      ]);
      clienteId = resC.rows[0].id;
    }

    const valores = [
      clienteId,
      placa,
      body.marca || null,
      body.modelo || null,
      body.color || null,
      body.vin || null,
      body.anio ? parseInt(body.anio) : null,
      body.notas || null,
    ];

    //B18: si la placa pertenece a un vehículo dado de baja, se reactiva con los datos nuevos
    const existente = await client.query(
      "SELECT id, activo FROM vehiculos WHERE placa = $1 FOR UPDATE",
      [placa]
    );
    let resV;
    if (existente.rows.length > 0) {
      if (existente.rows[0].activo)
        throw new ErrorNegocio(`Ya existe un vehículo con la placa ${placa}`, 409);
      resV = await client.query(
        `UPDATE vehiculos
         SET cliente_id = $1, placa = $2, marca = $3, modelo = $4, color = $5,
             vin = $6, anio = $7, notas = $8, activo = true, updated_at = NOW()
         WHERE id = $9
         RETURNING *`,
        [...valores, existente.rows[0].id]
      );
    } else {
      resV = await client.query(
        `INSERT INTO vehiculos (cliente_id, placa, marca, modelo, color, vin, anio, notas)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        valores
      );
    }

    await client.query("COMMIT");
    return NextResponse.json(resV.rows[0]);
  } catch (error: any) {
    await client.query("ROLLBACK");
    return respuestaError(error, "/api/taller/vehiculos");
  } finally {
    client.release();
  }
}
