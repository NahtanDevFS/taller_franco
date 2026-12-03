# Guía para probar las correcciones

Todas las pruebas se hacen en **desarrollo** (Supabase local), nunca en producción.

## Preparación

1. Abrir Docker Desktop.
2. `npx supabase start`
3. `npm run dev` → al arrancar debe decir `Environments: .env.development.local, .env`.
4. Entrar a http://localhost:3000 con tu usuario de siempre (está copiado en local).
5. Para revisar datos: **Supabase Studio** → http://127.0.0.1:54323 → *SQL Editor*.

**Prueba automática de todo:** `npm test` → deben pasar **186 tests**.

> Las pruebas manuales modifican la base de desarrollo. Para volver a la copia de producción:
> `npx supabase db reset` y luego
> `docker exec -i supabase_db_taller_franco psql -U postgres -d postgres --single-transaction -v ON_ERROR_STOP=1 -q < supabase/dumps/data_filtrada.sql`
> (después vuelve a correr el script de B23 si quieres los costos corregidos).

Consulta útil para ver el stock de un producto (cámbiale el nombre):
```sql
select id, nombre, stock, atributos from productos where nombre ilike '%filtro%';
```

---

## Ventas e inventario

### B01 — No vender más de lo que hay
1. Busca un producto normal con poco stock (p. ej. 2 unidades) en *Productos*.
2. En *Ventas → Nueva venta* agrégalo y escribe una cantidad mayor al stock en el campo de cantidad.
   - El carrito no deja pasar del máximo (esto ya funcionaba).
3. Para probar la protección del servidor: abre la misma venta nueva en **dos pestañas**, agrega en ambas todo el stock del producto y cobra en las dos.
   - ✅ La primera se registra; la segunda muestra *"Stock insuficiente para … Disponibles: 0"*.
   - ✅ En SQL el stock queda en 0, nunca negativo.
4. Líquidos: con un aceite de 1 envase (p. ej. 4 L), intenta vender 5 L en dos pestañas como arriba → la segunda falla y no se abren envases de más.

### B02 — Editar una venta anulada
1. *Ventas* → marca **Mostrar Anuladas**.
   - ✅ Las ventas anuladas solo tienen el botón *Ver detalle* (sin *Editar* ni *Anular*).
2. Copia el número de una anulada y abre `http://localhost:3000/ventas/nueva?id=NUMERO`.
   - ✅ Muestra *"No se puede editar una venta anulada"* y te regresa al historial.
3. Revisa en SQL que el stock de sus productos no cambió.

### B03 — Cambiar estado sin tocar inventario
1. Crea una venta marcando **Venta pendiente de pago**. Anota el stock del producto.
2. En el historial pulsa el botón *Registrar Pago* de esa venta.
   - ✅ Pasa a *Completada* y el stock no cambia.
3. (Protección de API, ya cubierta por tests) Intentar poner `anulada` por `PATCH` responde 400; reactivar una anulada responde 409.

### B04 — Seriales dados de baja
1. En *Productos seriales* da de baja un serial **disponible** de una batería. Anota el producto.
2. En *Productos* el stock de esa batería baja en 1.
3. En *Nueva venta* escanea o escribe ese serial.
   - ✅ No lo encuentra / no permite venderlo.
4. *Dashboard*: el valor de inventario y "bajo stock" ya no cuentan los seriales de baja.
5. SQL de control (en la copia hay 48):
   ```sql
   select count(*) from existencias_serializadas where activo = false and estado = 'disponible';
   ```
   Esos seriales siguen ahí pero ya no cuentan ni se venden.

### B05 — Editar una venta en el POS
1. En el historial busca una venta **completada** con un aceite vendido por litros (p. ej. la #1323: 5 L de *Edge 5w-30 garrafa*) y pulsa *Editar*.
2. Pulsa **+** en la cantidad.
   - ✅ Ahora deja aumentar hasta *lo vendido + lo que hay en bodega* (en la #1323: hasta 10 L). Antes se quedaba en la cantidad original.
   - ✅ La línea muestra la etiqueta *Líquido* y la unidad (Lts).
3. Prueba también una venta con una batería: no deja subir la cantidad de 1.
4. Si guardas, revisa que el stock y el envase abierto queden coherentes (ver B09).

### B06 — Crear y editar usan la misma lógica
No tiene prueba manual propia: se valida con B01, B05, B09, B10 y B23 (crear y editar se comportan igual).

### B07 — Filtro de fechas del historial
1. Haz una venta **después de las 18:00** (hora de Guatemala).
2. En *Ventas* filtra *Desde* y *Hasta* = **hoy**.
   - ✅ La venta aparece (antes salía en el día siguiente).
3. Compara con el *Dashboard* usando el mismo día: el total de ventas completadas debe cuadrar con la suma del historial (sin anuladas ni pendientes).

### B08 — El servidor calcula el total
1. Haz una venta con descuento (p. ej. Q10).
   - ✅ El total guardado = subtotal − descuento (revísalo en el detalle).
2. Escribe un descuento **mayor** al subtotal → el POS lo bloquea (ya existía); la API también lo rechaza.
3. El vendedor de la venta es siempre el usuario con sesión (columna *Vendedor* en el historial).

### B09 — Anular una venta que abrió un envase
1. Aceite de 4 L con 3 envases. Vende **6 L** → quedan 1 envase cerrado + un envase abierto de 2 L (*Productos abiertos*).
2. Vende **1.5 L** desde ese envase abierto (búscalo como *[ABIERTO] …*) → quedan 0.5 L.
3. Anula la **primera** venta (6 L).
   - ✅ Stock = 2 envases cerrados y el envase abierto queda con **2.5 L**.
   - Antes: stock 3 y el envase abierto desaparecía (el litro y medio de la segunda venta "volvía" al inventario).

### B10 — Cantidades enteras
1. Agrega un producto normal (no líquido) y escribe **1.5** en la cantidad. Cobra.
   - ✅ Error: *"… se vende por unidades completas (cantidad: 1.5)"*.
2. Un aceite sí acepta 1.5 (litros) y un servicio también.

### B11 — Cantidad vacía en el carrito
1. Agrega cualquier producto, borra el número de la cantidad (campo vacío).
   - ✅ El subtotal baja a Q 0.00.
2. Pulsa **Cobrar**.
   - ✅ Aviso *"Falta la cantidad de: …"* y no se envía nada.

### B12 — Garantía del serial en la venta
1. Vende una batería cuyo producto tenga garantía configurada (p. ej. 12 meses).
2. SQL:
   ```sql
   select datos_extra from detalle_ventas order by id desc limit 1;
   ```
   ✅ `garantia_meses` tiene el valor del producto (antes siempre 0).

### B23 — Costo de ventas desde envase abierto
1. Anota el costo de un aceite (p. ej. Q120 por envase de 4 L → Q30/L).
2. Vende 1 L desde un envase abierto.
3. SQL:
   ```sql
   select cantidad, costo_unitario from detalle_ventas order by id desc limit 1;
   ```
   ✅ `costo_unitario` = 30 (antes guardaba 120).
4. Datos históricos: corre el bloque *VISTA PREVIA* de `supabase/scripts/b23_corregir_costo_envases_abiertos.sql` → en desarrollo ya devuelve 0 filas (ya corregido); en producción debería listar ~38.

---

## Productos y seriales

### B13 — Escaneo por código de barras (`/api/ventas/scan`)
Ninguna pantalla lo usa hoy. Con sesión iniciada abre
`http://localhost:3000/api/ventas/scan?code=CODIGO_DE_UN_PRODUCTO`
✅ Responde JSON con `"type": "STANDARD_PRODUCT"` (antes error 500).

### B14 — Filtro "bajo stock" en Productos
1. En *Productos* activa el filtro de bajo stock.
   - ✅ Solo aparecen productos del catálogo (no envases *[ABIERTO]*).
   - ✅ El número de páginas corresponde a los resultados (antes mostraba páginas vacías).

### B15 — Garantía a fin de mes
1. Producto batería con **1 mes** de garantía (editar producto → garantía 1).
2. En *Productos seriales*, activa la garantía de un serial con fecha **31/01/2026**.
   - ✅ Fin de garantía: **28/02/2026** (antes 03/03/2026).

### B16 — Categoría de baterías
1. *Productos → Nuevo producto* → elige la categoría **batería**.
   - ✅ Se marcan solos *requiere serial* y *garantía*, y el stock queda en 0.
2. Elige **terminal de batería** → ✅ no marca nada.

---

## Taller

### B17 — Búsqueda legacy
Con sesión: `http://localhost:3000/api/taller?q=PLACA_DE_UN_VEHICULO_DADO_DE_BAJA`
✅ No aparece (devuelve lo mismo que `/api/taller/vehiculos`).

### B18 — Validaciones de taller
1. **Kilometraje 0:** abre un vehículo → nueva orden con kilometraje **0** → ✅ se crea.
2. **Placa de vehículo dado de baja:** da de baja un vehículo y regístralo otra vez con la misma placa (otros datos/cliente).
   - ✅ Se reactiva el mismo vehículo, con su historial de órdenes, y con los datos nuevos.
   - Placa de un vehículo **activo** → ✅ *"Ya existe un vehículo con la placa …"*.
3. **Borrar campos:** edita un vehículo, borra *color* y *notas*, guarda → ✅ quedan vacíos (antes se ignoraba).
4. **Teléfono duplicado:** edita un vehículo y pon al cliente el teléfono de **otro** cliente → ✅ toast *"El teléfono … ya pertenece a otro cliente."* (antes decía solo "Error al actualizar"). Igual al crear un vehículo con cliente nuevo.

---

## Transversales

### B20 — Sesión expirada en la API
1. Abre una ventana privada (sin sesión) y visita `http://localhost:3000/api/ventas`.
   - ✅ Responde `{"error":"Unauthorized"}` (antes mostraba la página de login).
2. `http://localhost:3000/ventas` sin sesión sigue redirigiendo al login.

### B21 — Mensajes de error claros
1. *Productos*: intenta borrar un producto que tiene ventas.
   - ✅ Toast *"No se puede eliminar: Este producto ya tiene historial de ventas"* (antes "Error al eliminar").
2. Crea un producto con un código de barras que ya existe.
   - ✅ *"Ya existe un producto con ese código de barras"* (antes salía el error de Postgres).
3. Con sesión abre `http://localhost:3000/api/productos/abc` → ✅ `{"error":"Dato con formato inválido"}`.

### B22 — Notas
1. *Notas* → nueva nota con un ítem de solo espacios y otro con texto → ✅ se guarda solo el que tiene texto.
2. Edita una nota y deja todos los ítems vacíos → ✅ no se guarda (*"Agrega al menos un ítem"* en el front; la API también lo rechaza).

### B24 — Registro público (en producción)
En el dashboard de Supabase de producción: *Authentication → Sign In / Providers* → **Allow new users to sign up = off**. Para comprobarlo, intenta registrar un correo nuevo desde el endpoint de signup: debe responder *"Signups not allowed for this instance"*.

---

## Mejoras (2026-11-30)

### Restock rápido desde Productos
1. *Productos* → en la fila de un producto normal pulsa el ícono verde 📦+ (*Restock*).
2. Escribe cuántas unidades llegaron (o usa +1/+5/+10/+12) → muestra *"Quedará en N"* → **Guardar** (o Enter).
   - ✅ Toast *"Producto: stock X → Y"* y la tabla se actualiza.
3. Pestaña **Corregir total**: escribe el conteo real (puede ser menor) → muestra la diferencia en rojo/verde.
4. ✅ Baterías (serial), envases *[ABIERTO]* y servicios no tienen el botón.
5. Aceites: la cantidad es en **envases cerrados**.

### Editar producto ya no pisa el stock
1. Abre *Editar* de un producto → el campo *Stock* se puede cambiar; debajo hay una nota que recomienda el botón de restock.
2. Con la edición abierta, vende 1 unidad de ese producto en otra pestaña, vuelve y guarda un cambio de **precio** sin tocar el stock.
   - ✅ El stock queda con la unidad descontada (antes volvía al valor que tenía el formulario).
3. Edita de nuevo y cambia el stock a mano (p. ej. a 20) → guarda.
   - ✅ El stock queda exactamente en 20 (si lo cambias, se guarda tal cual).

### Diseño en teléfono
Abre la app en el teléfono (o en el navegador con ancho < 768 px):
- Letra general ~12% más chica, títulos más pequeños y sin doble margen.
- *Productos*: columnas Nombre / Stock / Precio / acciones; código, categoría y marca van en gris bajo el nombre. Filtros en 2 columnas.
- *Ventas*: la fecha va bajo el número y el estado bajo el total; se ven las acciones sin desplazar.
- *Seriales*: se ocultan ingreso, vendido a e inicio de garantía (el cliente aparece bajo el producto).
- *Dashboard*: tarjetas en cuadrícula de 2 columnas (antes había que deslizar una por una).
- *Envases abiertos*: sin código de referencia, cantidades como "1.5 Lts".
- En computadora todo se ve igual que antes.

## Mejoras (2026-12-01)

### Vendido por producto
1. Menú lateral → *Vendido por producto* (o en el Dashboard, tarjeta *Más vendidos* → *Ver todos →*).
2. Elige un periodo: *Hoy*, *Este mes*, *Mes pasado*, *Este año*, *Desde el principio*, o fechas a mano en *Desde/Hasta*.
   - ✅ Cada producto muestra cantidad vendida, número de ventas, ingresos y última venta (en teléfono, ventas va bajo la cantidad).
   - ✅ Los aceites muestran litros y su equivalente en envases (p. ej. "20 Lts · 4 envases").
3. Escribe en el buscador (p. ej. "bateria", sin tilde) → filtra por nombre, código, categoría o marca; los totales de arriba se recalculan.
4. Pulsa el encabezado *Cantidad*, *Ventas*, *Ingresos* o *Producto* para ordenar.
5. Anula una venta de prueba → ✅ deja de contar. Las ventas pendientes (fiadas) sí cuentan.

### ESLint
- `npm run lint` vuelve a funcionar (0 errores; quedan avisos de `any` que no bloquean).

### Fecha del último cambio de precio
> Requiere la migración `historial_precios` (en producción, aplicarla antes de desplegar).
1. *Editar* un producto → bajo *Precio venta* dice *"Último cambio de precio: sin registro"* (los cambios anteriores a esta versión no se conocen).
2. Cambia el precio y guarda → vuelve a abrirlo.
   - ✅ Muestra la fecha y hora del cambio, y *Historial de precios (1)* con "Q antes → Q después".
   - ✅ En la lista de *Productos* aparece "act. dd/mm/aa" bajo el precio.
3. Vende ese producto o haz restock → ✅ la fecha del precio **no** cambia.
4. Cambia solo el costo → ✅ aparece en el historial, pero la fecha de precio no cambia.

### Filtro por tipo de batería (Seriales)
1. *Productos seriales* → selector *Todos los tipos* → elige una batería.
   - ✅ Cada opción dice cuántas hay disponibles, p. ej. *"Batería 24R-530 (6 disp.)"*.
   - ✅ La tabla muestra solo esa batería; se combina con *Disponible/Vendido* y con el buscador.

### Archivar productos con ventas
> Requiere la migración `productos_archivados` (en producción, aplicarla antes de desplegar).
1. *Productos* → 🗑 en un producto **sin ventas** → se elimina como antes.
2. 🗑 en un producto **con ventas** → tras confirmar, pregunta si archivarlo (si le queda stock, avisa cuántas unidades).
   - ✅ Al aceptar desaparece de la lista; no aparece al buscarlo en el POS ni al escanear su código.
   - ✅ Sale de *Bajo stock*, *Sin movimiento*, valor del inventario y conteo de productos del Dashboard.
   - ✅ Sus ventas siguen en el historial y en *Vendido por producto* (con la marca "archivado").
3. Marca *Ver archivados* → aparece con "Archivado el dd/mm/aa" y el botón ↺ *Restaurar* → vuelve a la lista normal.
4. Restock o carga de seriales de un archivado → ✅ error "restáuralo antes…".
5. Las filas **[ABIERTO]** ya no tienen botón de eliminar (borraban el producto original).

### Velocidad
- Cada llamada a la API valida la sesión con Supabase **una vez** (antes eran dos); las imágenes ya no pasan por la validación de sesión.
- Prueba de seguridad: sin iniciar sesión, una llamada a `/api/marcas` con el encabezado `x-taller-usuario-id` inventado → ✅ responde 401.
