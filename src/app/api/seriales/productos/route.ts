import { NextResponse } from "next/server";
import { respuestaError } from "@/lib/api/errores";
import { pool } from "@/lib/db";
import { usuarioSesion } from "@/lib/api/sesion";

/** productos con serial (tipos de batería) y cuántas unidades hay disponibles de cada uno */
export async function GET() {
  const user = await usuarioSesion();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const res = await pool.query(`
      SELECT
        p.id,
        p.nombre,
        COUNT(es.id) FILTER (WHERE es.estado = 'disponible')::int AS disponibles,
        COUNT(es.id)::int AS total
      FROM productos p
      LEFT JOIN existencias_serializadas es
        ON es.producto_id = p.id AND es.activo = true
      WHERE p.requiere_serial = true AND p.archivado_at IS NULL
      GROUP BY p.id, p.nombre
      ORDER BY p.nombre
    `);
    return NextResponse.json(
      res.rows.map((r) => ({ ...r, id: Number(r.id) }))
    );
  } catch (error: any) {
    return respuestaError(error, "/api/seriales/productos");
  }
}
