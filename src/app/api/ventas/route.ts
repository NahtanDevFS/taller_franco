import { NextResponse } from "next/server";
import { respuestaError } from "@/lib/api/errores";
import { pool, query } from "@/lib/db";
import {
  aplicarItemVenta,
  calcularTotales,
  ErrorVenta,
  esEstadoEditable,
} from "@/lib/ventas/inventario";
import { createClient } from "@/lib/supabase/server";

//GET para el historial de ventas paginado
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get("page") || "1");
  const limit = 20;
  const offset = (page - 1) * limit;
  const startDate = searchParams.get("startDate"); // YYYY-MM-DD
  const endDate = searchParams.get("endDate"); // YYYY-MM-DD
  const showAnuladas = searchParams.get("showAnuladas") === "true";

  try {
    let filterConditions = [];
    let filterParams = [];
    let pCount = 1;

    if (!showAnuladas) {
      filterConditions.push("v.estado IN ('completada', 'pendiente')");
    }

    //B07: los días se cuentan en hora de Guatemala (igual que el dashboard)
    if (startDate) {
      filterConditions.push(
        `v.fecha_venta AT TIME ZONE 'America/Guatemala' >= $${pCount}::date`
      );
      filterParams.push(startDate);
      pCount++;
    }
    if (endDate) {
      filterConditions.push(
        `v.fecha_venta AT TIME ZONE 'America/Guatemala' < ($${pCount}::date + 1)`
      );
      filterParams.push(endDate);
      pCount++;
    }

    const whereString =
      filterConditions.length > 0
        ? `WHERE ${filterConditions.join(" AND ")}`
        : "";

    const sql = `
      SELECT v.*, u.nombre as vendedor_nombre, v.cliente,
      (SELECT COUNT(*) FROM detalle_ventas WHERE venta_id = v.id) as cantidad_items
      FROM ventas v
      LEFT JOIN usuarios u ON v.usuario_id = u.id
      ${whereString}
      ORDER BY v.fecha_venta DESC
      LIMIT $${pCount} OFFSET $${pCount + 1}
    `;

    const countSql = `SELECT COUNT(*) FROM ventas v ${whereString}`;

    const [ventasRes, countRes] = await Promise.all([
      query(sql, [...filterParams, limit, offset]),
      query(countSql, filterParams),
    ]);

    return NextResponse.json({
      data: ventasRes.rows,
      total: parseInt(countRes.rows[0].count),
      page,
      totalPages: Math.ceil(parseInt(countRes.rows[0].count) / limit),
    });
  } catch (error: any) {
    return respuestaError(error, "/api/ventas");
  }
}

//POST para registrar una nueva venta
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
    //B08: el vendedor sale de la sesión y el total se recalcula en el servidor
    //(se ignoran usuario_id y total del body)
    const { items, cliente, estado, idempotency_key, descuento } = body;

    //si el frontend no mandó llave (cache viejo), generamos una para que no falle el insert, aunque perdemos la protección de idempotencia en ese caso específico
    const transactionKey = idempotency_key || crypto.randomUUID();

    const estadoFinal = estado || "completada";
    if (!esEstadoEditable(estadoFinal)) {
      throw new ErrorVenta(`Estado de venta no válido: ${estadoFinal}`);
    }
    if (!Array.isArray(items) || items.length === 0) {
      throw new ErrorVenta("La venta no tiene productos");
    }
    const totales = calcularTotales(items, descuento);

    await client.query("BEGIN");

    const ventaRes = await client.query(
      `INSERT INTO ventas (usuario_id, total, estado, cliente, idempotency_key, descuento)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        user.id,
        totales.total,
        estadoFinal,
        cliente || "CF",
        transactionKey,
        totales.descuento,
      ]
    );
    const ventaId = ventaRes.rows[0].id;

    for (const item of items) {
      await aplicarItemVenta(client, ventaId, item);
    }

    await client.query("COMMIT");
    return NextResponse.json({ message: "Venta registrada", id: ventaId });
  } catch (error: any) {
    await client.query("ROLLBACK");

    if (
      error.code === "23505" &&
      error.constraint?.includes("idempotency_key")
    ) {
      return NextResponse.json(
        {
          error: "DUPLICATE_TRANSACTION",
          message: "Esta venta ya fue procesada previamente",
        },
        { status: 409 }
      );
    }
    return respuestaError(error, "/api/ventas");
  } finally {
    client.release();
  }
}
