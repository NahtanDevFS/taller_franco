import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { ErrorNegocio, respuestaError } from "@/lib/api/errores";
import { usuarioActual } from "@/lib/api/sesion";
import { validarItemsNota } from "@/lib/notas";

type Params = Promise<{ id: string }>;

export async function PUT(request: Request, { params }: { params: Params }) {
  const { noAutorizado } = await usuarioActual();
  if (noAutorizado) return noAutorizado;

  try {
    const { id } = await params;
    const { items } = await request.json();
    const limpios = validarItemsNota(items);

    const result = await query(
      "UPDATE notas SET items = $1 WHERE id = $2 RETURNING *",
      [JSON.stringify(limpios), id]
    );
    if (result.rowCount === 0) throw new ErrorNegocio("Nota no encontrada", 404);

    return NextResponse.json(result.rows[0]);
  } catch (error) {
    return respuestaError(error, "/api/notas/[id]");
  }
}

export async function DELETE(request: Request, { params }: { params: Params }) {
  const { noAutorizado } = await usuarioActual();
  if (noAutorizado) return noAutorizado;

  try {
    const { id } = await params;
    const result = await query("DELETE FROM notas WHERE id = $1", [id]);
    if (result.rowCount === 0) throw new ErrorNegocio("Nota no encontrada", 404);
    return NextResponse.json({ message: "Eliminado correctamente" });
  } catch (error) {
    return respuestaError(error, "/api/notas/[id]");
  }
}
