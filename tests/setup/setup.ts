import { vi, beforeEach, afterAll } from "vitest";
import { TEST_USER_ID, resetDb } from "../helpers/db";

//protección: nunca correr tests contra algo que no sea la BD local de test
if (!/@127\.0\.0\.1:54322\/taller_test$/.test(process.env.DATABASE_URL || "")) {
  throw new Error(
    `DATABASE_URL de tests inesperada: abortando para no tocar datos reales`
  );
}

//sesión simulada: todos los handlers ven a un usuario autenticado de prueba
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: TEST_USER_ID, email: "test@taller.test" } },
        error: null,
      }),
    },
  }),
}));

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  const { pool } = await import("@/lib/db");
  await pool.end();
});
