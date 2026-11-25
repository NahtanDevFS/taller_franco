import { pool } from "@/lib/db";

export const TEST_USER_ID = "00000000-0000-4000-8000-000000000001";

const TABLAS = [
  "detalle_orden_servicio",
  "ordenes_servicio",
  "vehiculos",
  "clientes",
  "existencias_serializadas",
  "inventario_parcial",
  "detalle_ventas",
  "ventas",
  "productos",
  "categorias",
  "marcas",
  "notas",
  "usuarios",
];

export async function resetDb() {
  await pool.query(
    `TRUNCATE ${TABLAS.map((t) => `public.${t}`).join(", ")} RESTART IDENTITY CASCADE`
  );
  await pool.query(`DELETE FROM auth.users`);
  await pool.query(`INSERT INTO auth.users (id, email) VALUES ($1, 'test@taller.test')`, [
    TEST_USER_ID,
  ]);
  await pool.query(
    `INSERT INTO usuarios (id, nombre, rol) VALUES ($1, 'Usuario Test', 'admin')`,
    [TEST_USER_ID]
  );
}

export async function q<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const res = await pool.query(sql, params);
  return res.rows as T[];
}

export async function uno<T = any>(sql: string, params: any[] = []): Promise<T> {
  const rows = await q<T>(sql, params);
  return rows[0];
}

// ---------- fixtures ----------

interface ProductoInput {
  nombre?: string;
  codigo_barras?: string | null;
  precio?: number;
  costo?: number;
  stock?: number;
  stock_minimo?: number;
  tipo?: "producto" | "servicio" | "tercero";
  permite_fraccion?: boolean;
  requiere_serial?: boolean;
  tiene_garantia?: boolean;
  atributos?: Record<string, any>;
  categoria_id?: number | null;
}

export async function crearProducto(p: ProductoInput = {}) {
  return uno<{ id: number }>(
    `INSERT INTO productos
      (nombre, codigo_barras, precio, costo, stock, stock_minimo, tipo,
       permite_fraccion, requiere_serial, tiene_garantia, atributos, categoria_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [
      p.nombre ?? "Producto test",
      p.codigo_barras ?? null,
      p.precio ?? 100,
      p.costo ?? 60,
      p.stock ?? 10,
      p.stock_minimo ?? 5,
      p.tipo ?? "producto",
      p.permite_fraccion ?? false,
      p.requiere_serial ?? false,
      p.tiene_garantia ?? false,
      JSON.stringify(p.atributos ?? {}),
      p.categoria_id ?? null,
    ]
  );
}

/** aceite: envase de 4 litros */
export function crearLiquido(p: ProductoInput = {}) {
  return crearProducto({
    nombre: "Aceite 4L",
    precio: 200,
    costo: 120,
    stock: 3,
    permite_fraccion: true,
    atributos: { capacidad: 4, unidad_medida: "Litros" },
    ...p,
  });
}

export async function crearSerial(
  productoId: number,
  serial: string,
  extra: { estado?: string; activo?: boolean } = {}
) {
  return uno<{ id: number }>(
    `INSERT INTO existencias_serializadas (producto_id, serial, estado, activo)
     VALUES ($1,$2,$3,$4) RETURNING id`,
    [productoId, serial, extra.estado ?? "disponible", extra.activo ?? true]
  );
}

export async function crearParcial(productoId: number, cantidad: number) {
  return uno<{ id: number }>(
    `INSERT INTO inventario_parcial (producto_id, cantidad_restante, codigo_referencia)
     VALUES ($1,$2,'OPEN-TEST') RETURNING id`,
    [productoId, cantidad]
  );
}

export async function stockDe(productoId: number): Promise<number> {
  const r = await uno<{ stock: number }>(`SELECT stock FROM productos WHERE id=$1`, [
    productoId,
  ]);
  return Number(r.stock);
}
