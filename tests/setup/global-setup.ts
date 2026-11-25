import { Client } from "pg";
import fs from "node:fs";
import path from "node:path";

const ADMIN_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const TEST_DB = "taller_test";

//quita del dump lo que depende de la infraestructura de supabase
//(extensiones, vault, publicaciones de realtime)
function limpiarMigracion(sql: string) {
  return sql
    .replace(/^CREATE EXTENSION[^;]*;/gm, "")
    .replace(/^COMMENT ON EXTENSION[^;]*;/gm, "")
    .replace(/^ALTER PUBLICATION[^;]*;/gm, "")
    .replace(/^ALTER DEFAULT PRIVILEGES[^;]*;/gm, "");
}

export default async function setup() {
  const admin = new Client({ connectionString: ADMIN_URL });
  try {
    await admin.connect();
  } catch (e: any) {
    throw new Error(
      `No se pudo conectar al Postgres local (127.0.0.1:54322). ` +
        `¿Está corriendo Docker y 'npx supabase start'? Detalle: ${e.message}`
    );
  }

  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DB}`);
  await admin.end();

  const db = new Client({
    connectionString: ADMIN_URL.replace(/\/postgres$/, `/${TEST_DB}`),
  });
  await db.connect();

  //esquemas mínimos que en supabase ya existen
  await db.query(`
    CREATE SCHEMA IF NOT EXISTS extensions;
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY, email text);
  `);

  const dir = path.resolve(__dirname, "../../supabase/migrations");
  const archivos = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const archivo of archivos) {
    const sql = limpiarMigracion(fs.readFileSync(path.join(dir, archivo), "utf8"));
    try {
      await db.query(sql);
    } catch (e: any) {
      throw new Error(`Error aplicando migración ${archivo}: ${e.message}`);
    }
  }

  await db.end();
}
