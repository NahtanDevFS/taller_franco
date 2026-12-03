import { NextResponse } from "next/server";

/**
 * error esperado de la lógica de negocio: su mensaje se muestra al usuario.
 * 400 = dato inválido, 404 = no existe, 409 = conflicto (stock, estado, duplicado)
 */
export class ErrorNegocio extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ErrorNegocio";
    this.status = status;
  }
}

//mensajes legibles para restricciones conocidas de la base de datos
const MENSAJES_CONSTRAINT: Record<string, string> = {
  vehiculos_placa_key: "Ya existe un vehículo con esa placa",
  productos_codigo_barras_key:
    "Ya existe un producto con ese código de barras (revisa también en Productos → Ver archivados)",
  existencias_serializadas_serial_key: "Ese número de serie ya está registrado",
  productos_stock_no_negativo: "Stock insuficiente: el inventario no puede quedar negativo",
  inventario_parcial_cantidad_no_negativa: "El producto abierto no tiene suficiente cantidad",
  ordenes_servicio_estado_check: "Estado de orden no válido",
  existencias_serializadas_estado_check: "Estado de serial no válido",
  productos_precio_check: "El precio no puede ser negativo",
  productos_costo_check: "El costo no puede ser negativo",
  detalle_ventas_cantidad_check: "La cantidad debe ser mayor que cero",
};

/** convierte cualquier error en una respuesta JSON sin exponer detalles internos */
export function respuestaError(error: any, contexto: string) {
  if (error instanceof ErrorNegocio) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }

  const mensajeConstraint = error?.constraint && MENSAJES_CONSTRAINT[error.constraint];

  switch (error?.code) {
    case "23505": //unique
      return NextResponse.json(
        { error: mensajeConstraint || "Ya existe un registro con ese valor" },
        { status: 409 }
      );
    case "23503": //foreign key
      return NextResponse.json(
        { error: "El registro está relacionado con otros datos y no se puede modificar o eliminar" },
        { status: 409 }
      );
    case "23514": //check
      return NextResponse.json(
        { error: mensajeConstraint || "Algún dato está fuera del rango permitido" },
        { status: 409 }
      );
    case "23502": //not null
      return NextResponse.json({ error: "Falta un dato obligatorio" }, { status: 400 });
    case "22P02": //formato inválido (ej. id no numérico)
    case "22007": //fecha inválida
    case "22008":
      return NextResponse.json({ error: "Dato con formato inválido" }, { status: 400 });
  }

  console.error(`[${contexto}]`, error);
  return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
}
