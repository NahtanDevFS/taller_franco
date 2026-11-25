import { ErrorNegocio } from "@/lib/api/errores";

/** valida que la nota sea una lista no vacía de textos; devuelve los ítems limpios */
export function validarItemsNota(items: unknown): string[] {
  if (!Array.isArray(items)) throw new ErrorNegocio("La nota debe tener ítems");
  const limpios = items
    .filter((i): i is string => typeof i === "string")
    .map((i) => i.trim())
    .filter((i) => i.length > 0);
  if (limpios.length === 0) throw new ErrorNegocio("La nota debe tener ítems");
  return limpios;
}
