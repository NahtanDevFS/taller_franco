import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { HEADER_USUARIO } from "@/lib/api/sesion";

export async function updateSession(request: NextRequest) {
  // nunca confiar en este encabezado si viene del navegador
  const headersLimpios = new Headers(request.headers);
  headersLimpios.delete(HEADER_USUARIO);

  let response = NextResponse.next({
    request: {
      headers: headersLimpios,
    },
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set(name, value);
            // mantener las cookies renovadas también en los headers que recibe la ruta
            headersLimpios.set("cookie", request.cookies.toString());
          });
          response = NextResponse.next({
            request: {
              headers: headersLimpios,
            },
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  //las llamadas a la API reciben 401 en JSON (no un redirect a HTML) para que
  //el front pueda mostrar "sesión expirada" en vez de fallar al parsear
  if (!user && request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!user && !request.nextUrl.pathname.startsWith("/login")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (
    user &&
    (request.nextUrl.pathname === "/" || request.nextUrl.pathname === "/login")
  ) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  if (user && request.nextUrl.pathname.startsWith("/api/")) {
    // la ruta reutiliza esta verificación (ver usuarioSesion) en vez de repetirla
    headersLimpios.set(HEADER_USUARIO, user.id);
    const conUsuario = NextResponse.next({
      request: { headers: headersLimpios },
    });
    response.cookies.getAll().forEach((c) => conUsuario.cookies.set(c));
    return conUsuario;
  }

  return response;
}
