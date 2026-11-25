import { NextResponse } from "next/server";
import { respuestaError } from "@/lib/api/errores";
import { pool } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import {
  aplicarItemVenta,
  calcularTotales,
  ErrorVenta,
  esEstadoEditable,
  restaurarStock,
} from "@/lib/ventas/inventario";

type Params = Promise<{ id: string }>;

/** bloquea la venta hasta el COMMIT y devuelve su estado actual */
async function bloquearVenta(client: any, id: string): Promise<string> {
  const res = await client.query(
    "SELECT estado FROM ventas WHERE id = $1 FOR UPDATE",
    [id]
  );
  if (res.rowCount === 0) throw new ErrorVenta("Venta no encontrada", 404);
  return res.rows[0].estado;
}

//GET para obtener detalle de la venta
export async function GET(req: Request, { params }: { params: Params }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  try {
    const ventaRes = await pool.query(
      `SELECT v.*, u.nombre as vendedor_nombre
       FROM ventas v LEFT JOIN usuarios u ON v.usuario_id = u.id
       WHERE v.id = $1`,
      [id]
    );

    if (ventaRes.rowCount === 0)
      return NextResponse.json(
        { error: "Venta no encontrada" },
        { status: 404 }
      );

    const detallesRes = await pool.query(
      `SELECT
          d.*,
          p.nombre as producto_nombre,
          p.codigo_barras,
          p.stock,
          p.atributos,
          p.permite_fraccion as es_liquido,
          p.tipo,
          p.requiere_serial,
          p.tiene_garantia as es_bateria,
          ip.cantidad_restante as parcial_restante,
          ipc.cantidad_restante as creado_restante
       FROM detalle_ventas d
       JOIN productos p ON d.producto_id = p.id
       LEFT JOIN inventario_parcial ip
         ON ip.id = (d.datos_extra->>'parcial_id')::bigint
       LEFT JOIN inventario_parcial ipc
         ON ipc.id = (d.datos_extra->>'created_parcial_id')::bigint
       WHERE d.venta_id = $1
       ORDER BY d.id`,
      [id]
    );

    return NextResponse.json({
      ...ventaRes.rows[0],
      detalles: detallesRes.rows,
    });
  } catch (error: any) {
    return respuestaError(error, "/api/ventas/[id]");
  }
}

//DELETE para anular una venta (eliminación lógica)
export async function DELETE(req: Request, { params }: { params: Params }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const client = await pool.connect();
  const { id } = await params;

  try {
    await client.query("BEGIN");

    const estado = await bloquearVenta(client, id);
    if (estado === "anulada")
      throw new ErrorVenta("Esta venta ya está anulada", 409);

    await restaurarStock(client, id);

    await client.query("UPDATE ventas SET estado = 'anulada' WHERE id = $1", [
      id,
    ]);

    await client.query("COMMIT");
    return NextResponse.json({
      message: "Venta anulada y stock restaurado correctamente",
    });
  } catch (error: any) {
    await client.query("ROLLBACK");
    return respuestaError(error, "/api/ventas/[id]");
  } finally {
    client.release();
  }
}

//PUT para editar una venta: devuelve al inventario lo de la versión anterior
//y vuelve a aplicar los ítems nuevos con la misma lógica que al crearla
export async function PUT(req: Request, { params }: { params: Params }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const client = await pool.connect();
  const { id } = await params;

  try {
    const body = await req.json();
    const { items, descuento, cliente, estado, fecha_venta } = body;

    if (!esEstadoEditable(estado)) {
      throw new ErrorVenta(`Estado de venta no válido: ${estado}`);
    }
    if (!Array.isArray(items) || items.length === 0) {
      throw new ErrorVenta("La venta no tiene productos");
    }
    const totales = calcularTotales(items, descuento);

    await client.query("BEGIN");

    const estadoActual = await bloquearVenta(client, id);
    if (estadoActual === "anulada") {
      throw new ErrorVenta("No se puede editar una venta anulada", 409);
    }

    await restaurarStock(client, id);

    await client.query("DELETE FROM detalle_ventas WHERE venta_id = $1", [id]);

    await client.query(
      `UPDATE ventas
       SET total = $1, descuento = $2, cliente = $3, estado = $4, fecha_venta = COALESCE($5, fecha_venta)
       WHERE id = $6`,
      [totales.total, totales.descuento, cliente || "CF", estado, fecha_venta, id]
    );

    for (const item of items) {
      await aplicarItemVenta(client, id, item);
    }

    await client.query("COMMIT");
    return NextResponse.json({ message: "Venta actualizada correctamente" });
  } catch (error: any) {
    await client.query("ROLLBACK");
    return respuestaError(error, "/api/ventas/[id]");
  } finally {
    client.release();
  }
}

//PATCH para cambiar el estado de pago (pendiente <-> completada).
//anular se hace solo por DELETE, que es el que devuelve el inventario.
export async function PATCH(request: Request, { params }: { params: Params }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const client = await pool.connect();
  try {
    const body = await request.json();
    const { estado } = body;

    if (!estado)
      return NextResponse.json({ error: "Estado requerido" }, { status: 400 });
    if (!esEstadoEditable(estado))
      throw new ErrorVenta(
        `Estado no permitido: ${estado}. Para anular usa la opción Anular.`
      );

    await client.query("BEGIN");

    const estadoActual = await bloquearVenta(client, id);
    if (estadoActual === "anulada")
      throw new ErrorVenta("No se puede cambiar el estado de una venta anulada", 409);

    const res = await client.query(
      "UPDATE ventas SET estado = $1 WHERE id = $2 RETURNING *",
      [estado, id]
    );

    await client.query("COMMIT");
    return NextResponse.json(res.rows[0]);
  } catch (error: any) {
    await client.query("ROLLBACK");
    return respuestaError(error, "/api/ventas/[id]");
  } finally {
    client.release();
  }
}
