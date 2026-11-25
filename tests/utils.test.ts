import { describe, it, expect } from "vitest";
import { calcularPrecioVenta, formatUnit } from "@/lib/utils";

describe("calcularPrecioVenta (costo + 35%, redondeado hacia arriba a Q10)", () => {
  it.each([
    [100, 140], // 135 -> 140
    [200, 270], // 270 exacto
    [37, 50], // 49.95 -> 50
    [1, 10],
  ])("costo %d -> precio %d", (costo, esperado) => {
    expect(calcularPrecioVenta(costo)).toBe(esperado);
  });

  it("costo 0, negativo o vacío devuelve 0", () => {
    expect(calcularPrecioVenta(0)).toBe(0);
    expect(calcularPrecioVenta(-5)).toBe(0);
    expect(calcularPrecioVenta(NaN)).toBe(0);
  });
});

describe("formatUnit", () => {
  it.each([
    ["Litros", "Lts"],
    ["galón", "Gal"],
    ["ml", "ml"],
    ["Unidades", "Unid"],
    ["kg", "kg"],
    ["pulgadas", "in"],
    ["Rollo", "Rol"], // desconocida: primeras 3 letras
  ])("%s -> %s", (entrada, esperado) => {
    expect(formatUnit(entrada)).toBe(esperado);
  });

  it("vacío o null devuelve cadena vacía", () => {
    expect(formatUnit(null)).toBe("");
    expect(formatUnit(undefined)).toBe("");
  });
});
