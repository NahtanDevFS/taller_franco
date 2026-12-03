import { NextResponse } from "next/server";
import { ErrorNegocio, respuestaError } from "@/lib/api/errores";
import { pool } from "@/lib/db";
import { usuarioSesion } from "@/lib/api/sesion";

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Cuánto se vendió de cada producto en un periodo.
 * - startDate / endDate (YYYY-MM-DD, hora de Guatemala) son opcionales: sin ellos es "desde el principio".
 * - Cuenta ventas completadas y pendientes (fiadas); las anuladas no.
 * - En líquidos `cantidad` va en la unidad de medida (Litros…) y `envases` la convierte a envases.
 * - `ingresos` es la suma de subtotales de línea (antes del descuento global de la venta).
 */
export async function GET(request: Request) {
  const user = await usuarioSesion();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get("startDate") || null;
    const endDate = searchParams.get("endDate") || null;

    for (const f of [startDate, endDate]) {
      if (f && (!FECHA.test(f) || isNaN(Date.parse(f)))) {
        throw new ErrorNegocio("Fecha inválida, usa el formato AAAA-MM-DD", 400);
      }
    }
    if (startDate && endDate && startDate > endDate) {
      throw new ErrorNegocio("La fecha inicial es posterior a la final", 400);
    }

    const sql = `
      SELECT
        p.id AS producto_id,
        p.nombre,
        p.codigo_barras,
        p.tipo,
        p.permite_fraccion,
        (p.archivado_at IS NOT NULL) AS archivado,
        c.nombre AS categoria,
        m.nombre AS marca,
        COALESCE(p.atributos->>'unidad_medida', '') AS unidad_medida,
        COALESCE((p.atributos->>'capacidad')::numeric, 0) AS capacidad,
        SUM(dv.cantidad) AS cantidad,
        CASE
          WHEN p.permite_fraccion AND COALESCE((p.atributos->>'capacidad')::numeric, 0) > 0
            THEN SUM(dv.cantidad) / (p.atributos->>'capacidad')::numeric
        END AS envases,
        COUNT(DISTINCT v.id) AS num_ventas,
        SUM(dv.subtotal) AS ingresos,
        MAX(v.fecha_venta) AS ultima_venta
      FROM detalle_ventas dv
      JOIN ventas v ON v.id = dv.venta_id
      JOIN productos p ON p.id = dv.producto_id
      LEFT JOIN categorias c ON c.id = p.categoria_id
      LEFT JOIN marcas m ON m.id = p.marca_id
      WHERE v.estado <> 'anulada'
        AND ($1::date IS NULL OR v.fecha_venta AT TIME ZONE 'America/Guatemala' >= $1::date)
        AND ($2::date IS NULL OR v.fecha_venta AT TIME ZONE 'America/Guatemala' < ($2::date + 1))
      GROUP BY p.id, c.nombre, m.nombre
      ORDER BY SUM(dv.subtotal) DESC, p.nombre
    `;

    const res = await pool.query(sql, [startDate, endDate]);

    const data = res.rows.map((r) => ({
      producto_id: Number(r.producto_id),
      nombre: r.nombre,
      codigo_barras: r.codigo_barras,
      tipo: r.tipo,
      permite_fraccion: r.permite_fraccion,
      archivado: r.archivado,
      categoria: r.categoria,
      marca: r.marca,
      unidad_medida: r.unidad_medida,
      capacidad: Number(r.capacidad),
      cantidad: Number(r.cantidad),
      envases: r.envases === null ? null : Number(r.envases),
      num_ventas: Number(r.num_ventas),
      ingresos: Number(r.ingresos),
      ultima_venta: r.ultima_venta,
    }));

    return NextResponse.json({
      startDate,
      endDate,
      totales: {
        productos: data.length,
        ingresos: Number(data.reduce((a, r) => a + r.ingresos, 0).toFixed(2)),
      },
      data,
    });
  } catch (error: any) {
    return respuestaError(error, "/api/dashboard/productos-vendidos");
  }
}
