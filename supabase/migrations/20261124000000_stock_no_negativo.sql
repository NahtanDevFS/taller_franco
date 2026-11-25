-- B01: el inventario nunca puede quedar negativo.
-- La API ya valida el stock (con SELECT ... FOR UPDATE); estos CHECK son la
-- última barrera si algún camino de código se salta la validación.
--
-- Antes de aplicarla en producción, verificar que no haya datos que la violen
-- (si los hay, la migración falla sin cambiar nada):
--   SELECT id, nombre, stock FROM productos WHERE stock < 0;
--   SELECT id, producto_id, cantidad_restante FROM inventario_parcial WHERE cantidad_restante < 0;

ALTER TABLE "public"."productos"
  ADD CONSTRAINT "productos_stock_no_negativo" CHECK ("stock" >= 0);

ALTER TABLE "public"."inventario_parcial"
  ADD CONSTRAINT "inventario_parcial_cantidad_no_negativa" CHECK ("cantidad_restante" >= 0);
