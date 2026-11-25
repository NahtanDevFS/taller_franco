import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { respuestaError } from "@/lib/api/errores";
import { usuarioActual } from "@/lib/api/sesion";
import { validarItemsNota } from "@/lib/notas";

export async function GET() {
  const { noAutorizado } = await usuarioActual();
  if (noAutorizado) return noAutorizado;

  try {
    const result = await query("SELECT * FROM notas ORDER BY created_at DESC");
    return NextResponse.json(result.rows);
  } catch (error) {
    return respuestaError(error, "/api/notas");
  }
}

export async function POST(request: Request) {
  const { noAutorizado } = await usuarioActual();
  if (noAutorizado) return noAutorizado;

  try {
    const { items } = await request.json();
    const limpios = validarItemsNota(items);

    const result = await query(
      "INSERT INTO notas (items) VALUES ($1) RETURNING *",
      [JSON.stringify(limpios)]
    );

    return NextResponse.json(result.rows[0]);
  } catch (error) {
    return respuestaError(error, "/api/notas");
  }
}
