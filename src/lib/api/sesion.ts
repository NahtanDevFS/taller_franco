import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";

/**
 * Encabezado interno con el id del usuario ya verificado por `src/proxy.ts`.
 * El proxy SIEMPRE borra el que venga del navegador y solo lo escribe tras validar
 * la sesión con Supabase, así que no se puede falsificar desde afuera.
 */
export const HEADER_USUARIO = "x-taller-usuario-id";

/**
 * Usuario de la sesión actual.
 * Reutiliza la verificación que ya hizo el proxy (evita un segundo viaje a Supabase Auth
 * en cada llamada a la API); si no hay encabezado (p. ej. tests o rutas fuera del proxy),
 * verifica con Supabase como antes.
 */
export async function usuarioSesion(): Promise<{ id: string } | null> {
  try {
    const id = (await headers()).get(HEADER_USUARIO);
    if (id) return { id };
  } catch {
    // fuera de una petición de Next (tests): se verifica abajo
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? { id: user.id } : null;
}

/**
 * devuelve el usuario de la sesión o una respuesta 401 lista para retornar.
 * uso: const { user, noAutorizado } = await usuarioActual(); if (noAutorizado) return noAutorizado;
 */
export async function usuarioActual() {
  const user = await usuarioSesion();

  if (!user) {
    return {
      user: null,
      noAutorizado: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }
  return { user, noAutorizado: null };
}
