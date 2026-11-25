//lógica pura del carrito del POS (sin React), para poder probarla con tests

/** línea de venta tal como la devuelve GET /api/ventas/[id] */
export interface LineaVentaGuardada {
  producto_id: number | string;
  cantidad: number | string;
  stock: number | string | null;
  tipo: string;
  atributos?: Record<string, any> | null;
  es_liquido?: boolean | null;
  requiere_serial?: boolean | null;
  datos_extra?: Record<string, any> | null;
  parcial_restante?: number | string | null;
  creado_restante?: number | string | null;
}

/** sin límite práctico para servicios y productos de terceros */
export const SIN_LIMITE_STOCK = 9999;

const num = (v: unknown) => {
  const n = parseFloat(String(v ?? 0));
  return Number.isFinite(n) ? n : 0;
};

/**
 * B05: cantidad máxima que se puede poner en una línea al EDITAR una venta.
 * Lo ya vendido en esta venta vuelve al inventario al guardar, así que cuenta
 * como disponible además del stock actual.
 */
export function stockMaximoEdicion(linea: LineaVentaGuardada): number {
  const cantidad = num(linea.cantidad);

  if (linea.tipo !== "producto") return SIN_LIMITE_STOCK;
  if (linea.requiere_serial) return 1;

  const datosExtra = linea.datos_extra || {};

  if (linea.es_liquido) {
    //del envase abierto: lo que queda en él + lo que esta venta le sacó
    if (datosExtra.es_item_parcial) {
      return num(linea.parcial_restante) + cantidad;
    }
    //de bodega: envases cerrados + lo vendido + lo que sobró del envase que abrió
    const capacidad = num(linea.atributos?.capacidad) || 1;
    return num(linea.stock) * capacidad + cantidad + num(linea.creado_restante);
  }

  return num(linea.stock) + cantidad;
}

/** B11: una venta no se puede cobrar si alguna línea quedó sin cantidad */
export function lineasSinCantidad<T extends { cantidad: number; nombre: string }>(
  carrito: T[]
): T[] {
  return carrito.filter((item) => !(item.cantidad > 0));
}
