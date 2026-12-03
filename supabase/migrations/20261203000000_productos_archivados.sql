-- Productos archivados: un producto con ventas no se puede borrar (rompería el
-- historial), pero sí archivar. Archivado = deja de aparecer en Productos, en el POS,
-- en alertas de stock y en el valor del inventario; sus ventas se conservan.
-- NULL = activo. Solo agrega la columna: no modifica datos.

ALTER TABLE "public"."productos"
  ADD COLUMN IF NOT EXISTS "archivado_at" timestamp with time zone;

-- casi todas las consultas filtran por productos activos
CREATE INDEX IF NOT EXISTS "idx_productos_activos"
  ON "public"."productos" ("id") WHERE "archivado_at" IS NULL;
