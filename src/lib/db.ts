import { Pool } from "pg";

//configuración de la conexión
//variable de entorno "transaction mode"
const connectionString = process.env.DATABASE_URL;

//la base local de desarrollo (supabase en docker) no soporta SSL
const esLocal = /@(localhost|127\.0\.0\.1)(:|\/)/.test(connectionString || "");

export const pool = new Pool({
  connectionString,
  ssl: esLocal
    ? false
    : {
        rejectUnauthorized: false, //necesario para conexiones seguras a supabase/cloud
      },
});

// esto exporta una función helper para ejecutar queries
export const query = async (text: string, params?: any[]) => {
  const start = Date.now();
  const res = await pool.query(text, params);
  const duration = Date.now() - start;

  return res;
};
