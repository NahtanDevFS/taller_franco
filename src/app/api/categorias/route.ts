import { NextResponse } from "next/server";
import { respuestaError } from "@/lib/api/errores";
import { pool } from "@/lib/db";
import { usuarioSesion } from "@/lib/api/sesion";

export async function GET() {
  const user = await usuarioSesion();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const res = await pool.query(
      "SELECT * FROM categorias ORDER BY nombre ASC"
    );
    return NextResponse.json(res.rows);
  } catch (error: any) {
    return respuestaError(error, "/api/categorias");
  }
}
