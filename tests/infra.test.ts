import { describe, it, expect } from "vitest";
import { q, crearProducto, TEST_USER_ID } from "./helpers/db";

describe("infraestructura de tests", () => {
  it("usa la base taller_test y no la de desarrollo", async () => {
    const [r] = await q(`SELECT current_database() AS db`);
    expect(r.db).toBe("taller_test");
  });

  it("empieza cada test con la BD limpia y el usuario de prueba", async () => {
    await crearProducto();
    const productos = await q(`SELECT * FROM productos`);
    const usuarios = await q(`SELECT id FROM usuarios`);
    expect(productos).toHaveLength(1);
    expect(usuarios.map((u) => u.id)).toEqual([TEST_USER_ID]);
  });

  it("el test anterior no deja datos", async () => {
    expect(await q(`SELECT * FROM productos`)).toHaveLength(0);
  });
});
