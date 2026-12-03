# Revisión de bugs — Taller Franco

Revisión del 2026-11-19; correcciones del 2026-11-24. Cómo probar cada corrección a mano: [GUIA_PRUEBAS.md](GUIA_PRUEBAS.md).

## Estado

| ID | Sev. | Problema | Estado |
|---|---|---|---|
| B01 | 🔴 | Se podía vender más stock del que había (y dos ventas a la vez) | ✅ |
| B02 | 🔴 | Editar una venta anulada volvía a sumar el stock | ✅ |
| B03 | 🔴 | `PATCH estado` anulaba/reactivaba sin tocar inventario | ✅ |
| B04 | 🔴 | Seriales dados de baja seguían vendibles y contando como stock (48 en prod.) | ✅ |
| B05 | 🟠 | Editar venta en el POS cargaba mal los productos (no dejaba aumentar cantidades) | ✅ |
| B06 | 🟠 | Lógica de crear y editar venta duplicada y distinta | ✅ |
| B07 | 🟠 | Filtro de fechas del historial en UTC (no cuadraba con el dashboard) | ✅ |
| B08 | 🟠 | La API confiaba en el total, descuento y vendedor que mandaba el navegador | ✅ |
| B09 | 🟡 | Anular una venta que abrió un envase inflaba el inventario si otra venta lo había usado | ✅ |
| B10 | 🟡 | Cantidades decimales en productos que se venden por unidad | ✅ |
| B11 | 🟡 | Cantidad vacía en el carrito: mutaba el estado y fallaba al cobrar | ✅ |
| B12 | 🟡 | La garantía del serial se guardaba en 0 meses en la venta | ✅ |
| B13 | 🟠 | `/api/ventas/scan` fallaba con código de barras | ✅ |
| B14 | 🟠 | Paginación incorrecta con filtro "bajo stock" | ✅ |
| B15 | 🟡 | Garantía: 31-ene + 1 mes = 3-mar | ✅ |
| B16 | 🟡 | Categoría de baterías fija por id (`"6"`) | ✅ |
| B17 | 🟠 | `/api/taller` devolvía vehículos dados de baja | ✅ |
| B18 | 🟡 | Validaciones de taller (km 0, placa de vehículo dado de baja, borrar campos, teléfono duplicado, estado) | ✅ |
| B19 | 🟠 | Sin control de roles | ⏸ pospuesto (hoy solo hay 2 admins) |
| B20 | 🟡 | API sin sesión respondía con redirect HTML | ✅ |
| B21 | 🟡 | Errores internos de Postgres expuestos al usuario | ✅ |
| B22 | 🟡 | `/api/notas` sin chequeo de sesión ni validación al editar | ✅ |
| B23 | 🔴 | Venta desde envase abierto guardaba el costo del envase completo por litro | ✅ código · ⚠️ datos en prod. |
| B24 | 🔴 | Cualquier cuenta de Auth tiene acceso total a la BD vía REST | ⚠️ acción en Supabase |

## Producción

Aplicado el 2026-11-25: migración `stock_no_negativo`, script B23 (38 líneas) y registro público desactivado (B24).

**Pendiente:** migración [`20261203000000_productos_archivados.sql`](supabase/migrations/20261203000000_productos_archivados.sql) (columna `archivado_at` + índice; no modifica datos). **Aplicarla antes de desplegar**: casi todas las APIs de productos filtran por `archivado_at`.

**Aplicada (2026-12):** migración [`20261201000000_historial_precios.sql`](supabase/migrations/20261201000000_historial_precios.sql) (fecha de último cambio de precio + historial de precios/costos). Solo agrega una columna, una tabla y dos triggers; no modifica datos. **Hay que aplicarla antes de desplegar el código nuevo**: las APIs de productos ya leen `precio_actualizado_at` y `historial_precios`.

## Pendiente en producción (histórico)

1. **Migración** [`20261124000000_stock_no_negativo.sql`](supabase/migrations/20261124000000_stock_no_negativo.sql): `CHECK (stock >= 0)` en productos y `CHECK (cantidad_restante >= 0)` en envases abiertos. Antes, correr las 2 consultas de verificación del encabezado.
2. **Script B23** [`supabase/scripts/b23_corregir_costo_envases_abiertos.sql`](supabase/scripts/b23_corregir_costo_envases_abiertos.sql): corrige el costo de **38 líneas** (≈ **Q12,666** de costo de más en ventas completadas, según la copia del 16-nov). Correr la vista previa, revisar, y luego el bloque de corrección (termina en `ROLLBACK`; cambiar a `COMMIT`). Es idempotente. Ya aplicado en la base de desarrollo.
3. **B24 — desactivar el registro público** en Supabase → *Authentication → Sign In / Providers → "Allow new users to sign up"* = **off**. Las políticas RLS son `TO authenticated USING (true)`: cualquiera que logre crear una cuenta con la `ANON_KEY` (pública, va en el navegador) puede leer y modificar todas las tablas por la API REST de Supabase, sin pasar por la app. Los usuarios nuevos se crean desde el dashboard (*Authentication → Users → Add user*).

## B19 — roles (pendiente de decisión)
Hoy existen 2 usuarios y ambos tienen `rol = 'admin'`. Para implementarlo necesito saber qué roles quieres (p. ej. *admin* y *vendedor*) y qué puede hacer cada uno (anular ventas, borrar productos, editar stock/precios, ver costos y utilidad del dashboard…).

---

## Qué se cambió

**Módulos nuevos**
- [`src/lib/ventas/inventario.ts`](src/lib/ventas/inventario.ts): `aplicarItemVenta`, `restaurarStock`, `calcularTotales` — única lógica de inventario para crear y editar ventas (B01, B04, B06, B08, B09, B10, B23).
- [`src/lib/ventas/carrito.ts`](src/lib/ventas/carrito.ts): `stockMaximoEdicion`, `lineasSinCantidad` — lógica pura del POS (B05, B11).
- [`src/lib/api/errores.ts`](src/lib/api/errores.ts): `ErrorNegocio` + `respuestaError` usado por todos los endpoints (B21).
- [`src/lib/api/sesion.ts`](src/lib/api/sesion.ts), [`src/lib/notas.ts`](src/lib/notas.ts) (B22).
- `sumarMeses`, `esCategoriaBaterias` en [`src/lib/utils.ts`](src/lib/utils.ts) (B15, B16).

**Detalle por bug**
- **B01** — el producto se bloquea (`SELECT … FOR UPDATE`) hasta el fin de la venta y se valida `stock >= envases a descontar`; los envases abiertos también se bloquean, se valida lo que queda y que sean del mismo producto. `CHECK` en la BD como última barrera.
- **B02** — `PUT` bloquea la venta y responde 409 si está anulada; el historial no muestra *Editar* en anuladas; el POS redirige si se abre la URL.
- **B03** — `PATCH` solo `pendiente ↔ completada` y nunca sobre anuladas; `POST`/`PUT` tampoco aceptan `anulada` (anular = solo `DELETE`, que devuelve inventario).
- **B04** — todas las consultas de seriales disponibles filtran `activo = true` (venta, búsqueda, listado, dashboard, `all_batteries`, scan). No se tocaron datos.
- **B05** — el POS lee los campos planos del detalle; la API agrega `parcial_restante` y `creado_restante` para calcular el máximo editable.
- **B07** — el historial filtra por día en `America/Guatemala`, igual que el dashboard.
- **B08** — total = Σ(cantidad × precio) − descuento calculado en el servidor; descuento entre 0 y el subtotal; precios ≥ 0; vendedor = usuario de la sesión (al editar se conserva el original).
- **B09** — al anular/editar, el líquido vuelve al envase que abrió la venta y solo los envases que quedan completos regresan al stock; el envase se desactiva en vez de borrarse.
- **B10** — productos no fraccionables solo con cantidades enteras; serializados de 1 en 1. *Nota:* la única venta histórica con decimales en un producto no fraccionable no se podrá editar sin corregir la cantidad.
- **B11** — cantidad vacía no muta el estado, pone subtotal 0 y *Cobrar* avisa qué línea falta.
- **B12** — `garantia_meses` se toma de `atributos` del producto.
- **B13** — se quitó la columna inexistente.
- **B14** — "bajo stock" solo considera productos del catálogo y el conteo usa el mismo filtro que los datos.
- **B15** — `sumarMeses` no desborda fin de mes; se valida el formato de la fecha.
- **B16** — se reconoce la categoría por nombre ("Batería"/"Baterías", sin importar tildes ni mayúsculas; "Terminal de batería" no cuenta).
- **B17** — `/api/taller` reexporta la implementación de `/api/taller/vehiculos`.
- **B18** — km 0 válido (negativo/no numérico → 400); registrar la placa de un vehículo dado de baja lo **reactiva** con los datos nuevos (placa de uno activo → 409); `PATCH` de vehículo permite vaciar campos opcionales, no la placa; teléfono duplicado validado también al crear cliente y al editar cliente; estado de orden validado (400).
- **B20** — `/api/*` sin sesión → `401` JSON.
- **B21** — errores de negocio 400/404/409 con su mensaje; errores de Postgres conocidos traducidos (placa/código/serial duplicado, stock insuficiente, formato inválido…); los inesperados → 500 "Error interno del servidor" y detalle solo en el log del servidor. El front de productos y de edición de vehículo ahora muestra el mensaje de la API.
- **B22** — notas: sesión verificada, ítems limpiados/validados al crear y editar, 404 si no existe.
- **B23** — el costo de líquidos (de bodega o de envase abierto) siempre se guarda por unidad de medida, salvo costo manual.

---

## Tests

```bash
npm test          # 160 tests, ~8 s
npm run test:watch
```

**Requisitos:** Docker Desktop abierto y `npx supabase start`. Cada corrida recrea `taller_test` (en el Postgres local, puerto 54322) desde `supabase/migrations/` y la limpia antes de cada test; `tests/setup/setup.ts` aborta si `DATABASE_URL` no es `taller_test`. Nunca toca desarrollo ni producción.

| Archivo | Cubre |
|---|---|
| `tests/utils.test.ts` | `calcularPrecioVenta`, `formatUnit` |
| `tests/logica.test.ts` | B05, B08, B11, B15, B16, B21, B22 (lógica pura) |
| `tests/proxy.test.ts` | B20 (sesión en el proxy) |
| `tests/infra.test.ts` | aislamiento de la BD de test |
| `tests/api/ventas.test.ts` | ventas: normal/servicio/tercero, seriales, líquidos y envases abiertos, transacciones, idempotencia, anular, editar, estados, historial (B01–B04, B07, B23) |
| `tests/api/correcciones.test.ts` | B05, B08, B09, B10, B18, B21, B22 contra la BD |
| `tests/api/productos.test.ts` | listado, CRUD, búsqueda, scan (B04, B13, B14) |
| `tests/api/seriales-inventario.test.ts` | carga masiva, baja, garantías, envases abiertos (B04, B15) |
| `tests/api/taller.test.ts` | vehículos, clientes, órdenes (B17, B18) |
| `tests/api/dashboard-notas.test.ts` | métricas, bajo stock, gráfica, notas (B04) |

Ya no quedan tests `it.fails`: todos los bugs documentados están corregidos y protegidos por tests normales.

**No cubierto automáticamente:** la carrera de concurrencia de B01 (mitigada con `FOR UPDATE` + `CHECK`, no reproducible de forma determinista) y la interacción de las pantallas (B02, B05, B11, B16 se verificaron a mano; ver la guía).
