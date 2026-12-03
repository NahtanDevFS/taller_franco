import { NextResponse } from "next/server";
import { ErrorNegocio, respuestaError } from "@/lib/api/errores";
import { usuarioActual } from "@/lib/api/sesion";
import { pool } from "@/lib/db";

type Params = Promise<{ id: string }>;

/**
 * restock rápido desde la lista de productos.
 * body: { modo: "sumar" | "fijar", cantidad }
 *  - sumar: stock = stock + cantidad (sobre el valor actual en la BD, no el que vio el navegador)
 *  - fijar: stock = cantidad (corrección por conteo)
 * en líquidos el stock son envases cerrados.
 */
export async function POST(request: Request, { params }: { params: Params }) {
  const { noAutorizado } = await usuarioActual();
  if (noAutorizado) return noAutorizado;

  const client = await pool.connect();
  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const modo = body?.modo ?? "sumar";
    const cantidad = Number(body?.cantidad);

    if (modo !== "sumar" && modo !== "fijar") {
      throw new ErrorNegocio("Modo inválido");
    }
    if (!Number.isInteger(cantidad)) {
      throw new ErrorNegocio("La cantidad debe ser un número entero");
    }
    if (modo === "sumar" && cantidad <= 0) {
      throw new ErrorNegocio("La cantidad a agregar debe ser mayor a 0");
    }
    if (modo === "fijar" && cantidad < 0) {
      throw new ErrorNegocio("El stock no puede ser negativo");
    }

    await client.query("BEGIN");
    const prod = await client.query(
      `SELECT id, nombre, stock, tipo, requiere_serial, archivado_at FROM productos WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (prod.rowCount === 0) throw new ErrorNegocio("Producto no encontrado", 404);

    const p = prod.rows[0];
    if (p.tipo !== "producto") {
      throw new ErrorNegocio("Los servicios no manejan stock");
    }
    if (p.archivado_at) {
      throw new ErrorNegocio("El producto está archivado: restáuralo antes de cargar stock");
    }
    if (p.requiere_serial) {
      throw new ErrorNegocio(
        "El stock de este producto se maneja ingresando sus números de serie"
      );
    }

    const stockAnterior = Number(p.stock);
    const stockNuevo = modo === "sumar" ? stockAnterior + cantidad : cantidad;

    const res = await client.query(
      `UPDATE productos SET stock = $1 WHERE id = $2 RETURNING id, nombre, stock`,
      [stockNuevo, id]
    );
    await client.query("COMMIT");

    return NextResponse.json({ ...res.rows[0], stock_anterior: stockAnterior });
  } catch (error: any) {
    await client.query("ROLLBACK").catch(() => {});
    return respuestaError(error, "/api/productos/[id]/stock");
  } finally {
    client.release();
  }
}
