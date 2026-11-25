import { NextResponse } from "next/server";
import { respuestaError } from "@/lib/api/errores";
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
    const res = await pool.query(
      "SELECT * FROM categorias ORDER BY nombre ASC"
    );
    return NextResponse.json(res.rows);
  } catch (error: any) {
    return respuestaError(error, "/api/categorias");
  }
}
