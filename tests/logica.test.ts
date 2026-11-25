import { describe, it, expect } from "vitest";
import { sumarMeses, esCategoriaBaterias } from "@/lib/utils";
import { stockMaximoEdicion, lineasSinCantidad, SIN_LIMITE_STOCK } from "@/lib/ventas/carrito";
import { calcularTotales } from "@/lib/ventas/inventario";
import { ErrorNegocio, respuestaError } from "@/lib/api/errores";
import { validarItemsNota } from "@/lib/notas";

const fecha = (s: string) => new Date(s + "T12:00:00Z");
const iso = (d: Date) => d.toISOString().slice(0, 10);

describe("[B15] sumarMeses", () => {
  it.each([
    ["2026-01-31", 1, "2026-02-28"],
    ["2028-01-31", 1, "2028-02-29"], // bisiesto
    ["2026-03-31", 1, "2026-04-30"],
    ["2026-03-15", 12, "2027-03-15"],
    ["2026-11-30", 3, "2027-02-28"],
    ["2026-05-10", 0, "2026-05-10"],
  ])("%s + %d meses = %s", (inicio, meses, esperado) => {
    expect(iso(sumarMeses(fecha(inicio), meses))).toBe(esperado);
  });

  it("no modifica la fecha original", () => {
    const original = fecha("2026-01-31");
    sumarMeses(original, 1);
    expect(iso(original)).toBe("2026-01-31");
  });
});

describe("[B16] esCategoriaBaterias", () => {
  it.each(["batería", "Baterías", "BATERIA", " bateria "])("'%s' es baterías", (n) => {
    expect(esCategoriaBaterias(n)).toBe(true);
  });
  it.each(["terminal de batería", "Aceites", "", null, undefined])("'%s' no es baterías", (n) => {
    expect(esCategoriaBaterias(n)).toBe(false);
  });
});

describe("[B05] stockMaximoEdicion (cantidad máxima al editar una venta)", () => {
  const base = { producto_id: 1, tipo: "producto", atributos: {}, datos_extra: {} };

  it("producto normal: stock actual + lo ya vendido en esta venta", () => {
    expect(stockMaximoEdicion({ ...base, cantidad: "2", stock: "3" })).toBe(5);
  });

  it("servicios y terceros no tienen límite", () => {
    expect(stockMaximoEdicion({ ...base, tipo: "servicio", cantidad: 1, stock: 0 })).toBe(
      SIN_LIMITE_STOCK
    );
  });

  it("serializado: máximo 1", () => {
    expect(stockMaximoEdicion({ ...base, requiere_serial: true, cantidad: 1, stock: 9 })).toBe(1);
  });

  it("líquido de bodega: envases × capacidad + lo vendido + sobrante del envase que abrió", () => {
    expect(
      stockMaximoEdicion({
        ...base,
        es_liquido: true,
        atributos: { capacidad: 4 },
        cantidad: "6",
        stock: "1",
        creado_restante: "2",
      })
    ).toBe(12); // 4 + 6 + 2
  });

  it("líquido desde envase abierto: lo que queda en el envase + lo vendido", () => {
    expect(
      stockMaximoEdicion({
        ...base,
        es_liquido: true,
        atributos: { capacidad: 4 },
        cantidad: "1",
        stock: "5",
        parcial_restante: "1.5",
        datos_extra: { es_item_parcial: true, parcial_id: 9 },
      })
    ).toBe(2.5);
  });
});

describe("[B11] lineasSinCantidad", () => {
  it("detecta líneas con cantidad 0 o vacía", () => {
    const carrito = [
      { nombre: "A", cantidad: 1 },
      { nombre: "B", cantidad: 0 },
      { nombre: "C", cantidad: NaN },
    ];
    expect(lineasSinCantidad(carrito).map((i) => i.nombre)).toEqual(["B", "C"]);
  });
});

describe("[B08] calcularTotales", () => {
  const items = [
    { producto_id: 1, cantidad: 2, precio: 100 },
    { producto_id: 2, cantidad: 1.5, precio: 50 },
  ];

  it("suma las líneas y resta el descuento", () => {
    expect(calcularTotales(items, 25)).toEqual({ subtotal: 275, descuento: 25, total: 250 });
    expect(calcularTotales(items, "")).toEqual({ subtotal: 275, descuento: 0, total: 275 });
  });

  it("rechaza descuento negativo o mayor al subtotal", () => {
    expect(() => calcularTotales(items, -1)).toThrow(/negativo/);
    expect(() => calcularTotales(items, 276)).toThrow(/mayor al total/);
  });

  it("rechaza precios negativos o no numéricos", () => {
    expect(() => calcularTotales([{ producto_id: 1, cantidad: 1, precio: -5 }], 0)).toThrow(
      /Precio inválido/
    );
    expect(() =>
      calcularTotales([{ producto_id: 1, cantidad: 1, precio: "abc" as any }], 0)
    ).toThrow(/Precio inválido/);
  });
});

describe("[B21] respuestaError", () => {
  it("error de negocio: su mensaje y status", async () => {
    const res = respuestaError(new ErrorNegocio("Sin stock", 409), "test");
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Sin stock" });
  });

  it("duplicado conocido: mensaje legible", async () => {
    const res = respuestaError({ code: "23505", constraint: "vehiculos_placa_key" }, "test");
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Ya existe un vehículo con esa placa");
  });

  it("error inesperado: 500 genérico sin detalles internos", async () => {
    const original = console.error;
    console.error = () => {};
    const res = respuestaError(new Error('relation "secreta" does not exist'), "test");
    console.error = original;
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("Error interno del servidor");
  });

  it("id con formato inválido: 400", async () => {
    const res = respuestaError({ code: "22P02" }, "test");
    expect(res.status).toBe(400);
  });
});

describe("[B22] validarItemsNota", () => {
  it("limpia espacios y descarta vacíos y no-textos", () => {
    expect(validarItemsNota(["  a ", "", "   ", 5, "b"])).toEqual(["a", "b"]);
  });
  it("rechaza notas sin ítems útiles", () => {
    expect(() => validarItemsNota(["  ", ""])).toThrow();
    expect(() => validarItemsNota(null)).toThrow();
    expect(() => validarItemsNota("texto")).toThrow();
  });
});
