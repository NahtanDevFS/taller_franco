-- B23: corrige el costo de las ventas hechas desde un envase abierto.
--
-- El bug: al vender desde un envase abierto (inventario_parcial), la API guardaba
-- en costo_unitario el costo del ENVASE COMPLETO como si fuera el costo por litro.
-- La corrección divide ese costo entre la capacidad del envase.
--
-- Qué líneas se corrigen (las tres condiciones):
--   1. vienen de un envase abierto (datos_extra.es_item_parcial = true) y no
--      tienen costo manual (datos_extra.costo_custom)
--   2. el producto tiene capacidad > 1 (ej. 4 o 5 litros)
--   3. costo_unitario >= 2 × (costo actual del producto / capacidad)
--      -> distingue "costo de envase" (≈ capacidad × costo por litro) de un costo
--         que ya está por litro, aunque el precio de compra haya cambiado
-- Cada línea corregida queda marcada con datos_extra.costo_corregido_b23 = true,
-- así que correr el script dos veces no divide dos veces.
--
-- USO (producción): ejecutar primero solo el bloque 1 (vista previa) y revisar.
-- Luego ejecutar el bloque 2 completo. Termina con ROLLBACK por defecto:
-- cambiar a COMMIT cuando el resultado sea el esperado.

-- 1) VISTA PREVIA -------------------------------------------------------------
SELECT
  d.id                                   AS detalle_id,
  d.venta_id,
  v.estado                               AS estado_venta,
  d.cantidad,
  d.costo_unitario                       AS costo_actual_linea,
  round(d.costo_unitario / (p.atributos->>'capacidad')::numeric, 4) AS costo_corregido,
  round(d.cantidad * (d.costo_unitario - d.costo_unitario / (p.atributos->>'capacidad')::numeric), 2)
                                         AS costo_de_mas
FROM detalle_ventas d
JOIN productos p ON p.id = d.producto_id
JOIN ventas v    ON v.id = d.venta_id
WHERE (d.datos_extra->>'es_item_parcial')::boolean IS TRUE
  AND NOT (d.datos_extra ? 'costo_custom')
  AND NOT COALESCE((d.datos_extra->>'costo_corregido_b23')::boolean, false)
  AND COALESCE((p.atributos->>'capacidad')::numeric, 1) > 1
  AND d.costo_unitario > 0
  AND d.costo_unitario >= 2 * (p.costo / (p.atributos->>'capacidad')::numeric)
ORDER BY d.id;

-- 2) CORRECCIÓN -----------------------------------------------------------------
BEGIN;

UPDATE detalle_ventas d
SET costo_unitario = round(d.costo_unitario / (p.atributos->>'capacidad')::numeric, 4),
    datos_extra    = d.datos_extra || jsonb_build_object(
                       'costo_corregido_b23', true,
                       'costo_unitario_original', d.costo_unitario)
FROM productos p
WHERE p.id = d.producto_id
  AND (d.datos_extra->>'es_item_parcial')::boolean IS TRUE
  AND NOT (d.datos_extra ? 'costo_custom')
  AND NOT COALESCE((d.datos_extra->>'costo_corregido_b23')::boolean, false)
  AND COALESCE((p.atributos->>'capacidad')::numeric, 1) > 1
  AND d.costo_unitario > 0
  AND d.costo_unitario >= 2 * (p.costo / (p.atributos->>'capacidad')::numeric);

-- verificación: debe devolver 0
SELECT count(*) AS pendientes
FROM detalle_ventas d JOIN productos p ON p.id = d.producto_id
WHERE (d.datos_extra->>'es_item_parcial')::boolean IS TRUE
  AND NOT (d.datos_extra ? 'costo_custom')
  AND NOT COALESCE((d.datos_extra->>'costo_corregido_b23')::boolean, false)
  AND COALESCE((p.atributos->>'capacidad')::numeric, 1) > 1
  AND d.costo_unitario > 0
  AND d.costo_unitario >= 2 * (p.costo / (p.atributos->>'capacidad')::numeric);

ROLLBACK;  -- cambiar a COMMIT para aplicar
