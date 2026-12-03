# Contexto del proyecto — Taller Franco

Sistema web interno de **Taller Franco**, un taller automotriz / venta de repuestos en **Guatemala** (moneda GTQ, zona horaria `America/Guatemala`). Combina tres áreas:

1. **Punto de venta (POS)** con inventario: productos normales, líquidos fraccionables (aceites, refrigerantes) y productos serializados con garantía (baterías).
2. **Taller**: clientes, vehículos (por placa) y órdenes de servicio con su historial.
3. **Dashboard financiero** y utilidades (notas rápidas, exportación de facturas a PDF/Excel).

Todo el código, nombres de tablas, columnas y comentarios están en **español**.

---

## Stack técnico

| Capa | Tecnología |
|---|---|
| Framework | Next.js 16 (App Router) + React 19 + TypeScript |
| Estilos | CSS Modules (`*.module.css`) + `globals.css` (variables `--color-*`). Sin Tailwind |
| Auth | Supabase Auth (`@supabase/ssr`), login email/contraseña |
| Base de datos | PostgreSQL en Supabase, accedida **con SQL crudo vía `pg` (Pool)** desde las API routes, no con el cliente de Supabase |
| UI | `lucide-react` (iconos), `sonner` (toasts), `recharts` (gráficas) |
| Escaneo | `html5-qrcode` (cámara como lector de código de barras) |
| Exportación | `@react-pdf/renderer` (factura PDF), `xlsx` + `file-saver` (Excel) |
| Backups | GitHub Actions (`.github/workflows/backup.yml`) |

Dependencias instaladas pero sin uso aparente: `postgres` (se usa `pg`).

### Variables de entorno (`.env`, no versionado)
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` — cliente de Supabase (solo auth).
- `DATABASE_URL` — cadena de conexión Postgres (pooler de Supabase en *transaction mode*, SSL con `rejectUnauthorized: false`).

### Scripts
`npm run dev` · `npm run build` · `npm run start` · `npm run lint` · `npm test` (Vitest, integración contra la BD local `taller_test`; ver [REVISION.md](REVISION.md)).

### Entorno de desarrollo (Supabase local en Docker)
- `npx supabase start` / `npx supabase stop` levantan/detienen el stack local (requiere Docker Desktop). Studio: http://127.0.0.1:54323 · API/Auth: http://127.0.0.1:54321 · Postgres: `127.0.0.1:54322` (postgres/postgres) · Mailpit: http://127.0.0.1:54324.
- `.env.development.local` (ignorado por git) apunta al stack local y **solo lo carga `npm run dev`**; `build`/`start` usan `.env` (producción).
- `src/lib/db.ts` desactiva SSL cuando `DATABASE_URL` es localhost/127.0.0.1.
- Esquema versionado en `supabase/migrations/20261116000000_esquema_inicial.sql` (copiado de producción el 2026-11-16).
- `supabase/dumps/` (ignorado por git) guarda el dump de producción con datos reales; `data_filtrada.sql` contiene `public.*` + `auth.users`/`auth.identities` (mismos usuarios y contraseñas que producción).
- Restaurar los datos tras un `npx supabase db reset`:
  `docker exec -i supabase_db_taller_franco psql -U postgres -d postgres --single-transaction -v ON_ERROR_STOP=1 -q < supabase/dumps/data_filtrada.sql`

---

## Arquitectura

```
src/
├── proxy.ts                    # "middleware" de Next 16: protege todas las rutas (incluida /api)
├── lib/
│   ├── db.ts                   # Pool de pg + helper query()
│   ├── supabase/{client,server,middleware}.ts  # clientes SSR de Supabase (solo auth)
│   ├── supabaseClient.ts       # cliente legacy (supabase-js), casi sin uso
│   ├── api/errores.ts          # ErrorNegocio + respuestaError (todas las rutas responden errores con esto)
│   ├── api/sesion.ts           # usuarioSesion()/usuarioActual(): reutilizan la sesión que validó el proxy
│   ├── ventas/inventario.ts    # aplicarItemVenta, restaurarStock, calcularTotales (única lógica de ventas)
│   ├── ventas/carrito.ts       # lógica pura del carrito del POS
│   ├── notas.ts                # validarItemsNota
│   └── utils.ts                # calcularPrecioVenta, sumarMeses, esCategoriaBaterias, formatoQuetzal, formatUnit
├── types/{database,taller}.ts  # interfaces TS de las entidades
├── components/
│   ├── layout/Sidebar.tsx      # menú lateral (colapsable, responsive)
│   ├── ventas/BarcodeScanner.tsx
│   ├── ventas/export/{ExportActions,InvoiceDocument}.tsx  # Excel / PDF de una venta
│   └── inventario/BatchUpload.tsx  # carga masiva de seriales
└── app/
    ├── login/                  # pantalla de login
    ├── (admin)/                # grupo con layout de Sidebar; todo es "use client"
    │   ├── dashboard/
    │   ├── productos/ (+ nuevo/?id= para editar)
    │   ├── productos_seriales/
    │   ├── inventario/parcial/ # "Productos abiertos"
    │   ├── ventas/ (historial) · ventas/nueva (POS, ?id= para editar) · ventas/[id] (detalle)
    │   ├── taller/ (búsqueda) · taller/nuevo · taller/nuevo/[id] (editar vehículo)
    │   │   · taller/vehiculos/[id] (historial) · taller/ordenes/[id] (detalle de orden)
    │   └── notas/
    └── api/                    # Route Handlers con SQL crudo
```

### Patrón general
- **Páginas**: componentes cliente que hacen `fetch('/api/...')` y muestran toasts con `sonner`.
- **API routes**: cada handler (1) crea el cliente Supabase de servidor y verifica `auth.getUser()` → 401 si no hay sesión, (2) ejecuta SQL parametrizado con `pool.query` o, para operaciones multi‑paso, `pool.connect()` + `BEGIN/COMMIT/ROLLBACK`.
- **Autenticación**: `src/proxy.ts` → `updateSession` redirige a `/login` si no hay usuario y de `/` o `/login` a `/dashboard` si lo hay. En `/api/*` el proxy valida la sesión **una vez** y pasa el id en el encabezado interno `x-taller-usuario-id` (borra el que mande el navegador); las rutas lo leen con `usuarioSesion()` en vez de volver a llamar a Supabase Auth.
- **Sin roles efectivos**: la tabla `usuarios` tiene `rol`, pero el código no lo verifica; cualquier usuario autenticado puede hacer todo.
- **Borrado lógico** en la mayoría de entidades (`activo = false`, ventas `estado = 'anulada'`); borrado físico solo en productos sin ventas, notas y detalles de orden.

---

## Modelo de datos (Supabase / Postgres, esquema `public`)

```
auth.users ─1:1─ usuarios ─1:N─ ventas ─1:N─ detalle_ventas ─N:1─ productos ─N:1─ categorias
                                   │                                  │   └──N:1─ marcas
                                   └──1:N── existencias_serializadas ─┘   (venta_id al venderse)
                                            inventario_parcial ─N:1─ productos

clientes ─1:N─ vehiculos ─1:N─ ordenes_servicio ─1:N─ detalle_orden_servicio
notas (independiente; items jsonb = array de strings)
```

### Tablas principales
- **`usuarios`**: perfil ligado a `auth.users` (`nombre`, `rol`, `estado`).
- **`productos`**: catálogo. Campos clave:
  - `tipo`: `'producto' | 'servicio' | 'tercero'`. Solo `producto` descuenta stock.
  - `precio` (venta), `costo` (compra), `stock`, `stock_minimo`.
  - `permite_fraccion` → producto **líquido/fraccionable** (en el código y en los alias SQL se llama `es_liquido`).
  - `requiere_serial` → su stock real es el conteo de `existencias_serializadas` disponibles, **no** la columna `stock`.
  - `tiene_garantia` → alias `es_bateria`.
  - `atributos` (jsonb): `capacidad` (cantidad por envase, ej. 4), `unidad_medida` (ej. "Litros"), `garantia_meses`, `tipo_legacy`.
- **`ventas`**: cabecera. `estado`: `'completada' | 'pendiente' | 'anulada'` (sin CHECK en BD). `cliente` es **texto libre** (default `'CF'` = Consumidor Final), no FK a `clientes`. `descuento` en monto. `idempotency_key` UNIQUE.
- **`detalle_ventas`**: líneas. `precio_unitario`, `costo_unitario` (**snapshot del costo** al momento de la venta), `subtotal`, `datos_extra` (jsonb, ver abajo).
- **`inventario_parcial`**: envases **abiertos** de productos fraccionables con `cantidad_restante`. `codigo_referencia` tipo `OPEN-<timestamp>-<rand>`.
- **`existencias_serializadas`**: unidades individuales (baterías). `estado`: `disponible | vendido | defectuoso | reservado`; `venta_id`; `fecha_inicio_garantia` / `fecha_fin_garantia`; `activo`.
- **`clientes`**, **`vehiculos`** (`placa` UNIQUE, guardada en mayúsculas), **`ordenes_servicio`** (`kilometraje_actual`, `estado`: `pendiente | en_proceso | terminado | cancelado`), **`detalle_orden_servicio`** (texto de servicio realizado + detalle). Las órdenes de taller **no están ligadas a ventas** (son solo bitácora de trabajos).
- **`notas`**: notas rápidas tipo checklist (`items` jsonb).

### `detalle_ventas.datos_extra` (jsonb) — claves usadas
| Clave | Significado |
|---|---|
| `numero_serie` (o legacy `codigo_bateria`) | Serial vendido |
| `es_item_parcial`, `parcial_id` | La línea se tomó de un envase abierto de `inventario_parcial` |
| `created_parcial_id` | La venta abrió un envase y generó este registro parcial (se borra si se anula) |
| `es_liquido`, `unidad_medida`, `descripcion_unidad` | Info de producto fraccionable |
| `es_item_libre`, `descripcion_personalizada` | Ítem libre (servicio / producto de tercero) |
| `costo_custom` | Costo manual que sobrescribe el snapshot de costo |

---

## Reglas de negocio clave

### Venta (`POST /api/ventas`, transacción)
Por cada ítem:
1. **Serializado** (`requiere_serial`): exige `datos_extra.numero_serie`; marca el serial `vendido` con `venta_id`. Falla si no está `disponible`.
2. **`tipo = 'producto'`**:
   - **Desde envase abierto** (`es_item_parcial` + `parcial_id`): resta `cantidad` de `inventario_parcial`; si queda ≤ 0.01 lo desactiva.
   - **Normal / líquido**: si es líquido, la `cantidad` está en unidades de medida (ej. litros); se descuentan `ceil(cantidad / capacidad)` envases del `stock` y el sobrante crea un registro en `inventario_parcial`. El costo unitario se prorratea (`costo / capacidad`).
3. **`servicio` / `tercero`**: no tocan inventario.
4. Inserta `detalle_ventas` con snapshot de costo.

**Idempotencia**: el POS genera un `crypto.randomUUID()` por venta; si se repite la llave, la API responde **409 `DUPLICATE_TRANSACTION`** y el front limpia el carrito.

**Ítems libres** (servicio o "tercero"): el POS busca los productos genéricos con código de barras **`GEN-SERV`** y **`GEN-EXT`**, que deben existir en la BD. Para terceros se guarda `costo_custom` = precio de compra.

### Anular / editar venta
- `DELETE /api/ventas/[id]` → `restaurarStock()` (devuelve stock, reactiva parciales, libera seriales, elimina parciales creados) y pone `estado = 'anulada'`.
- `PUT /api/ventas/[id]` → restaura stock, borra los detalles y vuelve a aplicar toda la lógica con los ítems nuevos.
- `PATCH /api/ventas/[id]` → solo cambia `estado` (ej. pendiente → completada).

### Escaneo / búsqueda por código
`GET /api/productos/buscar-codigo?codigo=` busca primero como **serial disponible** y después como **código de barras** de producto. Así, escanear una batería la agrega con su serial ya asignado.

### Seriales y garantías
- Carga masiva: `POST /api/seriales/batch` (`{producto_id, seriales[]}`); omite duplicados y reporta cuáles.
- `PATCH /api/seriales` con `action: 'delete'` (baja lógica) o `action: 'activate_warranty'` + `fecha_inicio`: calcula `fecha_fin_garantia` sumando `atributos.garantia_meses`.

### Precios
`calcularPrecioVenta(costo)` (sugerencia en el formulario de producto) = `ceil(costo × 1.35 / 10) × 10` → costo + 35 %, redondeado hacia arriba a múltiplos de Q10.

### Dashboard (`/api/dashboard/summary` y `/chart`)
- Solo cuenta ventas `completada`; fechas evaluadas en `America/Guatemala`. Rango por defecto: inicio de mes → hoy.
- Utilidad neta = ingresos − costos (snapshot o costo actual como respaldo) − **impuesto estimado del 5 %** de ingresos.
- Incluye: ventas de hoy, valor de inventario (a precio de venta), bajo stock, top 5 productos, ventas por categoría, productos sin movimiento > 90 días ("hueso").
- La gráfica agrupa por hora (≤ 2 días), día (≤ 90 días) o mes.

### Taller
- Flujo: buscar vehículo por placa o nombre de cliente → crear vehículo (y cliente nuevo en la misma transacción) → abrir orden con kilometraje → agregar servicios realizados → cambiar estado.
- Al editar vehículo/cliente se valida que el teléfono no pertenezca a otro cliente.

---

## Endpoints API

| Ruta | Métodos | Uso |
|---|---|---|
| `/api/productos` | GET (paginado 20, `q`, `cat`, `marca`, `lowStock`, `type=all_batteries`), POST | Lista unifica catálogo + envases abiertos (`origen: 'catalogo' \| 'parcial'`, `uid` único) |
| `/api/productos/[id]` | GET (incluye `precio_actualizado_at` e `historial_precios`), PUT, DELETE (409 con `puede_archivar` y `stock` si tiene ventas), PATCH `{archivado}` (archivar/restaurar; solo tipo `producto`) | CRUD (PUT solo modifica `stock` si el body lo trae; el formulario lo omite si no se cambió); crea marca/categoría nueva al vuelo (`nueva_marca_nombre`, `nueva_categoria_nombre`) |
| `/api/productos/[id]/stock` | POST `{modo, cantidad}` (modo: `sumar` o `fijar`) | Restock rápido; entero, bloquea la fila (`FOR UPDATE`); no aplica a serializados ni servicios |
| `/api/productos/buscar-codigo` | GET | Serial o código de barras |
| `/api/marcas`, `/api/categorias` | GET | Catálogos |
| `/api/inventario-parcial` | GET, PATCH (baja) | Envases abiertos |
| `/api/seriales` | GET (`q`, `estado`, `producto`), PATCH | Seriales y garantías |
| `/api/seriales/productos` | GET | Tipos de batería (productos con serial) con disponibles/total |
| `/api/seriales/batch` | POST | Carga masiva |
| `/api/ventas` | GET (paginado, `startDate`, `endDate`, `showAnuladas`), POST | Historial / registrar |
| `/api/ventas/[id]` | GET, PUT, DELETE, PATCH | Detalle / editar / anular / estado |
| `/api/ventas/scan` | GET | Escaneo alternativo (**no usado por el front**) |
| `/api/dashboard/summary`, `/api/dashboard/chart` | GET | Métricas |
| `/api/dashboard/productos-vendidos` | GET `?startDate&endDate` (opcionales) | Cantidad, nº de ventas, ingresos y última venta por producto; excluye anuladas; líquidos con `envases` |
| `/api/taller/vehiculos` | GET (`q`), POST | Búsqueda / alta vehículo+cliente |
| `/api/taller/vehiculos/[id]` | GET (vehículo + historial), PATCH, DELETE (lógico) | |
| `/api/taller/clientes` | GET (`q` ≥ 2 chars) | Autocompletar |
| `/api/taller/clientes/[id]` | PATCH | |
| `/api/taller/ordenes` | POST | Nueva orden |
| `/api/taller/ordenes/[id]` | GET, PATCH (estado, notas) | |
| `/api/taller/ordenes/[id]/detalles` | POST | Agregar servicio |
| `/api/taller/detalles/[id]` | PATCH, DELETE | |
| `/api/taller` | GET, POST | Duplicado de `/vehiculos` (**no usado por el front**) |
| `/api/notas`, `/api/notas/[id]` | GET, POST / PUT, DELETE | Notas |

---

## Backups (`.github/workflows/backup.yml`)
Diario a las 03:00 UTC (y manual). Con `pg_dump` 17 genera:
- **FULL**: dump completo de Supabase.
- **VANILLA**: solo esquema `public`, limpiado con Python (quita FKs a `auth.users`, extensiones, schemas, `set_config`, `\restrict`) e inyecta un header (`session_replication_role = replica`, crea schemas `auth/storage/extensions`) para restaurar en un Postgres normal.

Ambos se comprimen y se suben con `rclone` a Google Drive (`gdrive:backups_db/`); se borran los de más de 30 días. Secrets: `SUPABASE_DB_URL`, `GDRIVE_RCLONE_CONF`.

---

## Convenciones
- Idioma español en todo (nombres, mensajes, comentarios en minúsculas sin acentos iniciales).
- SQL siempre parametrizado (`$1, $2…`); placeholders dinámicos construidos con contadores.
- Valores numéricos de Postgres llegan como string → se convierten con `parseFloat`/`parseInt` antes de responder.
- Errores: `{ error: string }` con 400/401/404/409/500.
- Formato de moneda con `formatoQuetzal` (`es-GT`, GTQ); unidades con `formatUnit`.
- Alias legacy aún vigentes en respuestas: `es_liquido` (= `permite_fraccion`), `es_bateria` (= `tiene_garantia` o `requiere_serial` según la ruta), `capacidad`, `unidad_medida`.

---

## Observaciones / deuda técnica detectada
- `/api/ventas/scan` selecciona la columna `es_liquido`, que **no existe** en `productos` → fallaría si se usara.
- `/api/taller` (GET) tiene precedencia SQL incorrecta: `placa ILIKE $1 OR c.nombre ILIKE $1 AND v.activo = true` (devuelve vehículos inactivos por placa). La versión en `/api/taller/vehiculos` está corregida. Ambas rutas duplicadas; `/api/taller` parece obsoleta.
- `/api/notas` no verifica sesión en el handler (sí queda protegido por `proxy.ts`).
- El conteo de `/api/productos` con `lowStock=true` no aplica el filtro a los productos de catálogo (sí a parciales) → total de páginas puede no coincidir.
- En `PUT /api/ventas/[id]`, la rama serializada solo se evalúa si `tipo = 'producto'` (en POST se evalúa antes de mirar el tipo) y no respeta `costo_custom` para parciales; la lógica de POST y PUT está duplicada y divergió ligeramente.
- `ventas.estado` no tiene CHECK en BD; `usuarios.rol` no se usa.
- `updated_at` no se actualiza automáticamente en varias tablas (depende de triggers en Supabase si existen).
- `README.md` es el genérico de create-next-app.
