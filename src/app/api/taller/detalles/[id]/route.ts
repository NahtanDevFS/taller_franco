import { NextResponse } from "next/server";
import { respuestaError } from "@/lib/api/errores";
import { pool } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    await pool.query("DELETE FROM detalle_orden_servicio WHERE id = $1", [id]);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return respuestaError(error, "/api/taller/detalles/[id]");
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await request.json();
    const sql = `
      UPDATE detalle_orden_servicio
      SET servicio_realizado = COALESCE($1, servicio_realizado),
          detalle_servicio = COALESCE($2, detalle_servicio)
      WHERE id = $3
      RETURNING *
    `;
    const res = await pool.query(sql, [
      body.servicio_realizado,
      body.detalle_servicio,
      id,
    ]);
    return NextResponse.json(res.rows[0]);
  } catch (error: any) {
    return respuestaError(error, "/api/taller/detalles/[id]");
  }
}
