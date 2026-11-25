import { NextResponse } from "next/server";
import { ErrorNegocio, respuestaError } from "@/lib/api/errores";
import { pool } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";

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

    //B18: mismo control de teléfono duplicado que al editar el vehículo
    const telefono = typeof body.telefono === "string" ? body.telefono.trim() : null;
    if (telefono) {
      const dup = await pool.query(
        "SELECT id FROM clientes WHERE telefono = $1 AND id != $2",
        [telefono, id]
      );
      if (dup.rows.length > 0)
        throw new ErrorNegocio(`El teléfono ${telefono} ya pertenece a otro cliente.`, 409);
    }

    const sql = `
      UPDATE clientes 
      SET nombre = COALESCE($1, nombre), 
          telefono = COALESCE($2, telefono),
          updated_at = NOW()
      WHERE id = $3
      RETURNING *
    `;
    const res = await pool.query(sql, [body.nombre?.trim() || null, telefono || null, id]);
    if (res.rowCount === 0) throw new ErrorNegocio("Cliente no encontrado", 404);
    return NextResponse.json(res.rows[0]);
  } catch (error: any) {
    return respuestaError(error, "/api/taller/clientes/[id]");
  }
}
