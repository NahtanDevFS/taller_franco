import { defineConfig } from "vitest/config";
import path from "node:path";

//base de datos SOLO para tests, dentro del postgres de supabase local (docker).
//se recrea completa en cada corrida a partir de supabase/migrations.
export const TEST_DATABASE_URL =
  "postgresql://postgres:postgres@127.0.0.1:54322/taller_test";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/setup/global-setup.ts"],
    setupFiles: ["tests/setup/setup.ts"],
    env: { DATABASE_URL: TEST_DATABASE_URL },
    //todos los archivos comparten la misma BD de test: correr en serie
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});
