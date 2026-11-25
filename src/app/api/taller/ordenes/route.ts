import { NextResponse } from "next/server";
import { respuestaError } from "@/lib/api/errores";
import { pool } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await request.json();
    const { vehiculo_id, kilometraje, notas_generales } = body;

    //B18: kilometraje 0 es válido (odómetro no registrado / vehículo nuevo)
    const km = Number(kilometraje);
    if (!vehiculo_id || kilometraje === undefined || kilometraje === null || kilometraje === "") {
      return NextResponse.json({ error: "Faltan datos" }, { status: 400 });
    }
    if (!Number.isFinite(km) || km < 0) {
      return NextResponse.json({ error: "Kilometraje inválido" }, { status: 400 });
    }

    const sql = `
      INSERT INTO ordenes_servicio (vehiculo_id, kilometraje_actual, estado, fecha_ingreso, notas_generales)
      VALUES ($1, $2, 'en_proceso', NOW(), $3)
      RETURNING id
    `;

    const res = await pool.query(sql, [
      vehiculo_id,
      km,
      notas_generales || null,
    ]);

    return NextResponse.json({ id: res.rows[0].id });
  } catch (error: any) {
    return respuestaError(error, "/api/taller/ordenes");
  }
}
