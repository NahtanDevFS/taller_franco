import { NextResponse } from "next/server";
import { ErrorNegocio, respuestaError } from "@/lib/api/errores";
import { pool } from "@/lib/db";
import { usuarioSesion } from "@/lib/api/sesion";

type Params = Promise<{ id: string }>;

//GET
export async function GET(request: Request, { params }: { params: Params }) {
  const user = await usuarioSesion();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await params;

    const sql = `
      SELECT 
        id, codigo_barras, nombre, descripcion, precio, costo, stock, stock_minimo,
        categoria_id, marca_id, url_imagen, tipo, created_at, updated_at,
        permite_fraccion, requiere_serial, tiene_garantia, atributos,
        precio_actualizado_at, archivado_at,

        permite_fraccion as es_liquido,
        tiene_garantia as es_bateria,
        COALESCE((atributos->>'capacidad')::numeric, 1) as capacidad,
        COALESCE(atributos->>'unidad_medida', 'Unidades') as unidad_medida
      FROM productos 
      WHERE id = $1
    `;

    const res = await pool.query(sql, [id]);

    if (res.rows.length === 0) {
      return NextResponse.json(
        { error: "Producto no encontrado" },
        { status: 404 }
      );
    }

    // últimos cambios de precio/costo (los registra un trigger, ver migración historial_precios)
    const historial = await pool.query(
      `SELECT precio_anterior, precio_nuevo, costo_anterior, costo_nuevo, fecha
       FROM historial_precios WHERE producto_id = $1
       ORDER BY fecha DESC, id DESC LIMIT 10`,
      [id]
    );

    return NextResponse.json({ ...res.rows[0], historial_precios: historial.rows });
  } catch (error: any) {
    return respuestaError(error, "/api/productos/[id]");
  }
}

//PUT
export async function PUT(request: Request, { params }: { params: Params }) {
  const user = await usuarioSesion();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const client = await pool.connect();

  try {
    const body = await request.json();
    const { id } = await params;
    const {
      nombre,
      codigo_barras,
      precio,
      costo,
      stock_minimo,
      marca_id,
      nueva_marca_nombre,
      categoria_id,
      nueva_categoria_nombre,
      permite_fraccion,
      requiere_serial,
      tiene_garantia,
      atributos,
      stock,
    } = body;

    const finalAtributos = atributos || {};

    const finalCodigo =
      codigo_barras && codigo_barras.trim() !== "" ? codigo_barras : null;

    let finalCategoriaId =
      categoria_id && categoria_id !== "" ? parseInt(categoria_id) : null;

    let finalMarcaId = marca_id && marca_id !== "" ? parseInt(marca_id) : null;

    await client.query("BEGIN");

    if (nueva_marca_nombre && nueva_marca_nombre.trim() !== "") {
      const nombreMarcaNorm = nueva_marca_nombre.trim();
      const checkMarca = await client.query(
        "SELECT id FROM marcas WHERE nombre ILIKE $1",
        [nombreMarcaNorm]
      );
      if (checkMarca.rows.length > 0) {
        finalMarcaId = checkMarca.rows[0].id;
      } else {
        const marcaRes = await client.query(
          "INSERT INTO marcas (nombre) VALUES ($1) RETURNING id",
          [nombreMarcaNorm]
        );
        finalMarcaId = marcaRes.rows[0].id;
      }
    }

    if (nueva_categoria_nombre && nueva_categoria_nombre.trim() !== "") {
      const nombreCatNorm = nueva_categoria_nombre.trim();
      const checkCat = await client.query(
        "SELECT id FROM categorias WHERE nombre ILIKE $1",
        [nombreCatNorm]
      );

      if (checkCat.rows.length > 0) {
        finalCategoriaId = checkCat.rows[0].id;
      } else {
        const catRes = await client.query(
          "INSERT INTO categorias (nombre) VALUES ($1) RETURNING id",
          [nombreCatNorm]
        );
        finalCategoriaId = catRes.rows[0].id;
      }
    }

    // el stock solo se escribe si el formulario lo envía (el cliente lo omite si no se cambió).
    // si se sobrescribiera siempre, una venta hecha mientras el formulario estaba abierto se "devolvería" al guardar.
    // para sumar mercadería existe POST /api/productos/[id]/stock.
    const sql = `
      UPDATE productos
      SET
        nombre = $1, codigo_barras = $2, precio = $3, costo = $4, stock_minimo = $5,
        marca_id = $6, categoria_id = $7,
        permite_fraccion = $8, requiere_serial = $9, tiene_garantia = $10, atributos = $11
      WHERE id = $12
      RETURNING *
    `;

    const res = await client.query(sql, [
      nombre,
      finalCodigo,
      precio,
      costo || 0,
      stock_minimo,
      finalMarcaId,
      finalCategoriaId,
      permite_fraccion ?? false,
      requiere_serial ?? false,
      tiene_garantia ?? false,
      JSON.stringify(finalAtributos),
      id,
    ]);

    if (res.rowCount === 0) {
      throw new ErrorNegocio("Producto no encontrado", 404);
    }

    if (stock !== undefined && stock !== null && stock !== "") {
      const nuevoStock = Number(stock);
      if (!Number.isInteger(nuevoStock) || nuevoStock < 0) {
        throw new ErrorNegocio("El stock debe ser un número entero mayor o igual a 0", 400);
      }
      const p = res.rows[0];
      // los seriales calculan su stock desde productos_series y los servicios no manejan stock
      if (p.tipo === "producto" && !p.requiere_serial) {
        const upd = await client.query(
          "UPDATE productos SET stock = $1 WHERE id = $2 RETURNING stock",
          [nuevoStock, id]
        );
        p.stock = upd.rows[0].stock;
      }
    }

    await client.query("COMMIT");
    return NextResponse.json(res.rows[0]);
  } catch (error: any) {
    await client.query("ROLLBACK");
    return respuestaError(error, "/api/productos/[id]");
  } finally {
    client.release();
  }
}

//DELETE
export async function DELETE(request: Request, { params }: { params: Params }) {
  const user = await usuarioSesion();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  try {
    //si el producto ya tiene ventas asociadas, esto fallará por la foreign key, para mantener la integridad de los datos históricos
    await pool.query("DELETE FROM productos WHERE id = $1", [id]);

    return NextResponse.json({ message: "Producto eliminado" });
  } catch (error: any) {
    //código 23503 es violación de Foreign Key en postgres (tiene ventas)
    if (error.code === "23503") {
      // el front ofrece archivarlo; le pasamos el stock para avisar si aún queda mercadería
      const info = await pool
        .query(
          `SELECT CASE WHEN p.requiere_serial THEN (
                    SELECT COUNT(*)::int FROM existencias_serializadas es
                    WHERE es.producto_id = p.id AND es.estado = 'disponible' AND es.activo = true)
                  ELSE p.stock END AS stock
           FROM productos p WHERE p.id = $1`,
          [id]
        )
        .catch(() => ({ rows: [] as { stock: number }[] }));
      return NextResponse.json(
        {
          error:
            "No se puede eliminar: Este producto ya tiene historial de ventas",
          tiene_ventas: true,
          puede_archivar: true,
          stock: info.rows[0] ? Number(info.rows[0].stock) : 0,
        },
        { status: 409 } //este status corresponde a un conflicto
      );
    }
    return respuestaError(error, "/api/productos/[id]");
  }
}

//PATCH: archivar o restaurar  { archivado: true | false }
export async function PATCH(request: Request, { params }: { params: Params }) {
  const user = await usuarioSesion();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    if (typeof body.archivado !== "boolean") {
      throw new ErrorNegocio("Indica archivado: true o false", 400);
    }

    // solo productos del catálogo: los genéricos (servicio / repuesto externo) los usa el POS
    const res = await pool.query(
      `UPDATE productos
       SET archivado_at = CASE WHEN $2::boolean THEN COALESCE(archivado_at, now()) ELSE NULL END
       WHERE id = $1 AND tipo = 'producto'
       RETURNING id, nombre, archivado_at`,
      [id, body.archivado]
    );
    if (res.rowCount === 0) {
      throw new ErrorNegocio("Producto no encontrado", 404);
    }
    return NextResponse.json(res.rows[0]);
  } catch (error: any) {
    return respuestaError(error, "/api/productos/[id]");
  }
}
