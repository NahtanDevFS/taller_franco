import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

//sesión controlada por cada test
let usuario: { id: string } | null = null;
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: usuario }, error: null }) },
  }),
}));

const { updateSession } = await import("@/lib/supabase/middleware");
const pedir = (ruta: string) => updateSession(new NextRequest(`http://localhost${ruta}`));

describe("[B20] proxy / middleware de sesión", () => {
  beforeEach(() => {
    usuario = null;
  });

  it("API sin sesión responde 401 en JSON (no redirect HTML)", async () => {
    const res = await pedir("/api/ventas");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  it("página sin sesión redirige a /login", async () => {
    const res = await pedir("/dashboard");
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
  });

  it("/login sin sesión se muestra", async () => {
    const res = await pedir("/login");
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("con sesión: /login redirige al dashboard y la API pasa", async () => {
    usuario = { id: "u1" };
    const login = await pedir("/login");
    expect(new URL(login.headers.get("location")!).pathname).toBe("/dashboard");
    const api = await pedir("/api/ventas");
    expect(api.headers.get("x-middleware-next")).toBe("1");
  });
});
