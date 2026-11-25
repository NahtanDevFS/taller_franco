import { NextResponse } from "next/server";
import { ErrorNegocio, respuestaError } from "@/lib/api/errores";
import { pool } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const sql = `
      SELECT 
        ip.id, 
        ip.cantidad_restante, 
        ip.codigo_referencia, 
        ip.created_at,
        p.nombre as producto_nombre,
        COALESCE(p.atributos->>'unidad_medida', 'Litros') as unidad_medida,
        p.codigo_barras as codigo_original
      FROM inventario_parcial ip
      JOIN productos p ON ip.producto_id = p.id
      WHERE ip.activo = true 
      AND ip.cantidad_restante > 0
      ORDER BY ip.created_at DESC
    `;

    const res = await pool.query(sql);
    return NextResponse.json(res.rows);
  } catch (error: any) {
    return respuestaError(error, "/api/inventario-parcial");
  }
}

//PATCH para borrado lógico
export async function PATCH(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const client = await pool.connect();
  try {
    const { id } = await request.json();

    if (!id)
      return NextResponse.json({ error: "ID requerido" }, { status: 400 });

    await client.query("BEGIN");

    const res = await client.query(
      "UPDATE inventario_parcial SET activo = false WHERE id = $1 RETURNING *",
      [id]
    );

    if (res.rowCount === 0) throw new ErrorNegocio("Registro no encontrado", 404);

    await client.query("COMMIT");
    return NextResponse.json({ message: "Item dado de baja correctamente" });
  } catch (error: any) {
    await client.query("ROLLBACK");
    return respuestaError(error, "/api/inventario-parcial");
  } finally {
    client.release();
  }
}
