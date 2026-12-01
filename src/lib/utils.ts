export const calcularPrecioVenta = (costo: number): number => {
  if (!costo || costo < 0) return 0;

  //costo + 35%
  const conPorcentaje = costo * 1.35;

  //sumar 20 fijos
  //const conFijo = conPorcentaje + 20;

  //redondear hacia arriba al múltiplo de 10 más cercano
  //51 / 10 = 5.1 -> Math.ceil(5.1) = 6 -> 6 * 10 = 60
  //return Math.ceil(conFijo / 10) * 10;
  return Math.ceil(conPorcentaje / 10) * 10; //sin envío
};

/**
 * suma meses a una fecha (en UTC) sin desbordar: si el día no existe en el mes
 * destino se usa el último día de ese mes (31-ene + 1 mes = 28-feb, o 29 en bisiesto)
 */
export const sumarMeses = (fecha: Date, meses: number): Date => {
  const resultado = new Date(fecha);
  const dia = resultado.getUTCDate();
  resultado.setUTCDate(1);
  resultado.setUTCMonth(resultado.getUTCMonth() + meses);
  const ultimoDiaMes = new Date(
    Date.UTC(resultado.getUTCFullYear(), resultado.getUTCMonth() + 1, 0)
  ).getUTCDate();
  resultado.setUTCDate(Math.min(dia, ultimoDiaMes));
  return resultado;
};

/**
 * B16: la categoría de baterías se reconoce por nombre (no por id fijo).
 * coincide con "Batería"/"Baterías" sin importar mayúsculas ni tildes,
 * pero no con otras como "Terminal de batería".
 */
export const esCategoriaBaterias = (nombre: string | null | undefined): boolean => {
  if (!nombre) return false;
  const normalizado = nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
  return normalizado === "bateria" || normalizado === "baterias";
};

//formateador de moneda para Guatemala
export const formatoQuetzal = new Intl.NumberFormat("es-GT", {
  style: "currency",
  currency: "GTQ",
  minimumFractionDigits: 2,
});

export const formatoQuetzalCuatroDecimales = new Intl.NumberFormat("es-GT", {
  style: "currency",
  currency: "GTQ",
  minimumFractionDigits: 4,
});

export const formatUnit = (unit: string | null | undefined): string => {
  if (!unit) return "";
  const lower = unit.toLowerCase().trim();

  if (lower.startsWith("lit")) return "Lts";
  if (lower.startsWith("gal")) return "Gal";
  if (lower.startsWith("mil") || lower === "ml") return "ml";
  if (lower.startsWith("onz")) return "Oz";
  if (lower.startsWith("bot")) return "Bot";
  if (lower.startsWith("caj")) return "Caja";
  if (lower.startsWith("uni")) return "Unid";
  if (lower.startsWith("met")) return "Mts";

  if (lower.startsWith("cen") || lower === "cm") return "cm";
  if (lower.startsWith("gra") || lower === "gr") return "gr";
  if (lower.startsWith("kil") || lower === "kg") return "kg";
  if (lower.startsWith("pul") || lower === "in") return "in"; //pulgadas

  return unit.substring(0, 3); //fallback de primeras 3 letras si no conocemos la unidad
};

/** fecha (y opcionalmente hora) en hora de Guatemala, formato corto dd/mm/aa */
export const fechaGT = (fecha: string | Date, conHora = false): string =>
  new Date(fecha).toLocaleString("es-GT", {
    timeZone: "America/Guatemala",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    ...(conHora ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
