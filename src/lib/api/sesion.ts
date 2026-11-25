import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * devuelve el usuario de la sesión o una respuesta 401 lista para retornar.
 * uso: const { user, noAutorizado } = await usuarioActual(); if (noAutorizado) return noAutorizado;
 */
export async function usuarioActual() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      user: null,
      noAutorizado: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }
  return { user, noAutorizado: null };
}
