"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Search, X, ArrowDown } from "lucide-react";
import tabla from "../../productos/productos.module.css";
import styles from "./vendidos.module.css";
import { formatoQuetzal, formatUnit } from "@/lib/utils";

interface Fila {
  producto_id: number;
  nombre: string;
  codigo_barras: string | null;
  tipo: string;
  permite_fraccion: boolean;
  archivado: boolean;
  categoria: string | null;
  marca: string | null;
  unidad_medida: string;
  capacidad: number;
  cantidad: number;
  envases: number | null;
  num_ventas: number;
  ingresos: number;
  ultima_venta: string;
}

type Orden = "ingresos" | "cantidad" | "num_ventas" | "nombre";
type Preset = "hoy" | "mes" | "mesPasado" | "anio" | "todo" | "custom";

const TZ = "America/Guatemala";
const iso = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });

function rangoDe(preset: Preset): { start: string; end: string } {
  // "hoy" según Guatemala, sin importar la zona del teléfono
  const [y, m] = iso(new Date()).split("-").map(Number);
  const hoy = iso(new Date());
  const primero = (yy: number, mm: number) =>
    `${yy}-${String(mm).padStart(2, "0")}-01`;
  switch (preset) {
    case "hoy":
      return { start: hoy, end: hoy };
    case "mes":
      return { start: primero(y, m), end: hoy };
    case "mesPasado": {
      const py = m === 1 ? y - 1 : y;
      const pm = m === 1 ? 12 : m - 1;
      const ultimo = new Date(Date.UTC(py, pm, 0)).getUTCDate();
      return {
        start: primero(py, pm),
        end: `${py}-${String(pm).padStart(2, "0")}-${ultimo}`,
      };
    }
    case "anio":
      return { start: `${y}-01-01`, end: hoy };
    default:
      return { start: "", end: "" };
  }
}

const PRESETS: { id: Preset; label: string }[] = [
  { id: "hoy", label: "Hoy" },
  { id: "mes", label: "Este mes" },
  { id: "mesPasado", label: "Mes pasado" },
  { id: "anio", label: "Este año" },
  { id: "todo", label: "Desde el principio" },
];

const num = (n: number) =>
  Number.isInteger(n) ? String(n) : n.toLocaleString("es-GT", { maximumFractionDigits: 2 });

function cantidadTexto(f: Fila) {
  if (f.permite_fraccion && f.envases !== null) {
    const u = formatUnit(f.unidad_medida) || f.unidad_medida;
    return { principal: `${num(f.cantidad)} ${u}`, extra: `${num(f.envases)} envases` };
  }
  return { principal: num(f.cantidad), extra: null };
}

export default function VendidosPorProductoPage() {
  const [preset, setPreset] = useState<Preset>("mes");
  const [rango, setRango] = useState(rangoDe("mes"));
  const [filas, setFilas] = useState<Fila[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [orden, setOrden] = useState<Orden>("ingresos");

  useEffect(() => {
    let cancelado = false;
    const params = new URLSearchParams();
    if (rango.start) params.set("startDate", rango.start);
    if (rango.end) params.set("endDate", rango.end);
    fetch(`/api/dashboard/productos-vendidos?${params}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Error al cargar");
        return data;
      })
      .then((data) => {
        if (cancelado) return;
        setFilas(data.data);
        setError("");
      })
      .catch((e) => !cancelado && setError(e.message))
      .finally(() => !cancelado && setCargando(false));
    return () => {
      cancelado = true;
    };
  }, [rango]);

  const elegirPreset = (p: Preset) => {
    setPreset(p);
    setCargando(true);
    setRango(rangoDe(p));
  };

  const cambiarFecha = (campo: "start" | "end", valor: string) => {
    setPreset("custom");
    setCargando(true);
    setRango((r) => ({ ...r, [campo]: valor }));
  };

  const visibles = useMemo(() => {
    // sin tildes ni mayúsculas: "bateria" encuentra "Batería"
    const norm = (t: string) =>
      t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const q = norm(busqueda.trim());
    const lista = q
      ? filas.filter((f) =>
          [f.nombre, f.codigo_barras, f.categoria, f.marca]
            .filter(Boolean)
            .some((t) => norm(String(t)).includes(q)),
        )
      : filas;
    return [...lista].sort((a, b) =>
      orden === "nombre"
        ? a.nombre.localeCompare(b.nombre, "es")
        : b[orden] - a[orden],
    );
  }, [filas, busqueda, orden]);

  const totalIngresos = visibles.reduce((a, f) => a + f.ingresos, 0);
  const totalUnidades = visibles
    .filter((f) => f.tipo === "producto" && !f.permite_fraccion)
    .reduce((a, f) => a + f.cantidad, 0);

  const th = (campo: Orden, texto: string, extraClass = "") => (
    <th
      className={`${styles.thOrden} ${orden === campo ? styles.thActivo : ""} ${extraClass}`}
      onClick={() => setOrden(campo)}
      title="Ordenar"
    >
      {texto}
      {orden === campo && <ArrowDown size={12} />}
    </th>
  );

  return (
    <div className={tabla.container}>
      <div className={styles.encabezado}>
        <Link href="/dashboard" className={styles.volver} title="Volver al dashboard">
          <ArrowLeft size={20} />
        </Link>
        <div>
          <h1 className={tabla.title} style={{ margin: 0 }}>
            Vendido por producto
          </h1>
          <small className={styles.nota}>
            Incluye ventas completadas y pendientes; no las anuladas.
          </small>
        </div>
      </div>

      <div className={styles.presets}>
        {PRESETS.map((p) => (
          <button
            key={p.id}
            className={`${styles.chip} ${preset === p.id ? styles.chipActivo : ""}`}
            onClick={() => elegirPreset(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className={styles.filtros}>
        <label className={styles.fecha}>
          Desde
          <input
            type="date"
            value={rango.start}
            max={rango.end || undefined}
            onChange={(e) => cambiarFecha("start", e.target.value)}
          />
        </label>
        <label className={styles.fecha}>
          Hasta
          <input
            type="date"
            value={rango.end}
            min={rango.start || undefined}
            onChange={(e) => cambiarFecha("end", e.target.value)}
          />
        </label>
        <div className={`${tabla.searchContainer} ${styles.buscador}`}>
          <Search size={18} className={tabla.searchIcon} />
          <input
            className={tabla.searchInput}
            placeholder="Buscar producto, código, categoría o marca..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
          />
          {busqueda && (
            <button className={styles.limpiar} onClick={() => setBusqueda("")} title="Limpiar">
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      <div className={styles.resumen}>
        <div className={styles.tarjeta}>
          <span>Productos</span>
          <strong>{visibles.length}</strong>
        </div>
        <div className={styles.tarjeta}>
          <span>Unidades</span>
          <strong>{num(totalUnidades)}</strong>
        </div>
        <div className={styles.tarjeta}>
          <span>Ingresos</span>
          <strong>{formatoQuetzal.format(totalIngresos)}</strong>
        </div>
      </div>

      {error && <div className={styles.error}>{error}</div>}

      <div className={tabla.tableContainer}>
        <table className={tabla.table}>
          <thead>
            <tr>
              {th("nombre", "Producto")}
              {th("cantidad", "Cantidad")}
              {th("num_ventas", "Ventas", "ocultarMovil")}
              {th("ingresos", "Ingresos")}
              <th className="ocultarMovil">Última venta</th>
            </tr>
          </thead>
          <tbody>
            {cargando ? (
              <tr>
                <td colSpan={5} className={styles.vacio}>
                  Cargando...
                </td>
              </tr>
            ) : visibles.length === 0 ? (
              <tr>
                <td colSpan={5} className={styles.vacio}>
                  No hay ventas en este periodo.
                </td>
              </tr>
            ) : (
              visibles.map((f) => {
                const c = cantidadTexto(f);
                const sub = [
                  f.archivado ? "archivado" : null,
                  f.codigo_barras,
                  f.categoria,
                  f.marca,
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <tr key={f.producto_id}>
                    <td>
                      {f.nombre}
                      {sub && <div className={tabla.subtitulo}>{sub}</div>}
                    </td>
                    <td className={styles.numero}>
                      <strong>{c.principal}</strong>
                      {c.extra && <div className={tabla.subtitulo}>{c.extra}</div>}
                      <div className={`${tabla.subtitulo} soloMovil`}>
                        {f.num_ventas} {f.num_ventas === 1 ? "venta" : "ventas"}
                      </div>
                    </td>
                    <td className={`${styles.numero} ocultarMovil`}>{f.num_ventas}</td>
                    <td className={styles.numero}>{formatoQuetzal.format(f.ingresos)}</td>
                    <td className="ocultarMovil">
                      {new Date(f.ultima_venta).toLocaleDateString("es-GT", {
                        timeZone: TZ,
                      })}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <p className={styles.nota} style={{ marginTop: 10 }}>
        Ingresos = suma de las líneas de venta, antes del descuento general de cada
        venta. Las unidades del resumen cuentan solo productos de inventario: no
        incluyen líquidos (se miden en litros), servicios ni repuestos externos.
      </p>
    </div>
  );
}
