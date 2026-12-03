"use client";
import { useState, useEffect, useCallback } from "react";
import styles from "./productos.module.css";
import { fechaGT, formatoQuetzal, formatUnit } from "@/lib/utils";
import { Toaster, toast } from "sonner";
import {
  Search,
  X,
  Edit,
  Trash2,
  AlertTriangle,
  Info,
  PackagePlus,
  Archive,
  RotateCcw,
} from "lucide-react";
import Link from "next/link";
import RestockModal, {
  ProductoRestock,
} from "@/components/productos/RestockModal";

export default function ProductosPage() {
  const [productos, setProductos] = useState<any[]>([]);
  const [marcas, setMarcas] = useState<any[]>([]);
  const [categorias, setCategorias] = useState<any[]>([]);

  const [searchTerm, setSearchTerm] = useState("");
  const [filterCategoria, setFilterCategoria] = useState("");
  const [filterMarca, setFilterMarca] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [restock, setRestock] = useState<ProductoRestock | null>(null);
  const [verArchivados, setVerArchivados] = useState(false);

  const fetchProductos = useCallback(async () => {
    const params = new URLSearchParams({
      page: page.toString(),
      q: searchTerm,
      cat: filterCategoria,
      marca: filterMarca,
      lowStock: lowStockOnly.toString(),
      archivados: verArchivados.toString(),
    });
    const res = await fetch(`/api/productos?${params}`);
    const data = await res.json();
    if (data.data) {
      setProductos(data.data);
      setTotalPages(data.totalPages);
    }
  }, [page, searchTerm, filterCategoria, filterMarca, lowStockOnly, verArchivados]);

  useEffect(() => {
    const fetchMetadata = async () => {
      try {
        const [resMarcas, resCat] = await Promise.all([
          fetch("/api/marcas"),
          fetch("/api/categorias"),
        ]);
        if (resMarcas.ok) setMarcas(await resMarcas.json());
        if (resCat.ok) setCategorias(await resCat.json());
      } catch (e) {
        console.error(e);
      }
    };
    fetchMetadata();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchProductos();
    }, 300);
    return () => clearTimeout(timer);
  }, [fetchProductos]);

  const cambiarArchivado = async (p: any, archivado: boolean) => {
    const res = await fetch(`/api/productos/${p.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archivado }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      toast.error(data.error || "No se pudo completar");
      return;
    }
    toast.success(
      archivado
        ? `${p.nombre} archivado. Puedes verlo en "Ver archivados".`
        : `${p.nombre} restaurado`,
    );
    fetchProductos();
  };

  // si tiene ventas no se puede borrar: se ofrece archivarlo
  const handleDelete = async (p: any) => {
    if (!confirm(`¿Eliminar "${p.nombre}"?`)) return;

    const res = await fetch(`/api/productos/${p.id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Producto eliminado");
      fetchProductos();
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 409 && data.puede_archivar) {
      const stock = Number(data.stock) || 0;
      const aviso =
        stock > 0
          ? `\n\nOjo: le quedan ${stock} unidad(es) en inventario; dejarán de contarse en el valor del inventario.`
          : "";
      if (
        confirm(
          `"${p.nombre}" tiene ventas, así que no se puede borrar.\n\n` +
            `¿Archivarlo? Dejará de aparecer en Productos y en el POS, pero sus ventas y reportes se conservan. ` +
            `Puedes restaurarlo cuando quieras.${aviso}`,
        )
      ) {
        await cambiarArchivado(p, true);
      }
      return;
    }
    toast.error(data.error || "Error al eliminar");
  };

  const clearFilters = () => {
    setSearchTerm("");
    setFilterCategoria("");
    setFilterMarca("");
    setLowStockOnly(false);
    setPage(1);
  };

  const getPrecioRemanente = (p: any) => {
    const attrs = p.atributos || {};
    const capacidad = parseFloat(attrs.capacidad || 1);
    const stockActual = parseFloat(p.stock || 0);
    if (capacidad > 0) {
      return (p.precio / capacidad) * stockActual;
    }
    return p.precio;
  };

  return (
    <div className={styles.container}>
      <Toaster position="top-right" />
      {restock && (
        <RestockModal
          producto={restock}
          onClose={() => setRestock(null)}
          onSaved={({ stock, stock_anterior }) => {
            toast.success(
              `${restock.nombre}: stock ${stock_anterior} → ${stock}`,
            );
            setRestock(null);
            fetchProductos();
          }}
        />
      )}

      <div className={styles.header}>
        <h1 className={styles.title}>
          {verArchivados ? "Productos archivados" : "Inventario"}
        </h1>

        <Link href="/productos/nuevo">
          <button className={styles.btnPrimary}>+ Nuevo Producto</button>
        </Link>
      </div>

      <div className={styles.filterBar}>
        <div className={styles.searchContainer}>
          <Search size={18} className={styles.searchIcon} />
          <input
            className={styles.searchInput}
            placeholder="Buscar..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <select
          className={styles.filterSelect}
          value={filterCategoria}
          onChange={(e) => {
            setFilterCategoria(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Todas las Categorías</option>
          {categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
        <select
          className={styles.filterSelect}
          value={filterMarca}
          onChange={(e) => {
            setFilterMarca(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Todas las Marcas</option>
          {marcas.map((m) => (
            <option key={m.id} value={m.id}>
              {m.nombre}
            </option>
          ))}
        </select>
        <label
          className={styles.checkboxLabel}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontSize: "0.9rem",
            cursor: "pointer",
            userSelect: "none",
            color: lowStockOnly ? "#ef4444" : "#64748b",
            fontWeight: lowStockOnly ? 600 : 400,
            border: `1px solid ${lowStockOnly ? "#ef4444" : "#e2e8f0"}`,
            padding: "6px 12px",
            borderRadius: 6,
            background: lowStockOnly ? "#fef2f2" : "white",
          }}
        >
          <input
            type="checkbox"
            checked={lowStockOnly}
            onChange={(e) => {
              setLowStockOnly(e.target.checked);
              setPage(1);
            }}
            style={{ accentColor: "#ef4444" }}
          />
          <AlertTriangle size={16} />
          Bajo stock
        </label>
        <label
          className={styles.checkboxLabel}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontSize: "0.9rem",
            cursor: "pointer",
            userSelect: "none",
            color: verArchivados ? "#475569" : "#64748b",
            fontWeight: verArchivados ? 600 : 400,
            border: `1px solid ${verArchivados ? "#64748b" : "#e2e8f0"}`,
            padding: "6px 12px",
            borderRadius: 6,
            background: verArchivados ? "#f1f5f9" : "white",
          }}
        >
          <input
            type="checkbox"
            checked={verArchivados}
            onChange={(e) => {
              setVerArchivados(e.target.checked);
              setPage(1);
            }}
          />
          <Archive size={16} />
          Ver archivados
        </label>
        {(searchTerm || filterCategoria || filterMarca) && (
          <button onClick={clearFilters} className={styles.clearBtn}>
            <X size={18} />
          </button>
        )}
      </div>

      <div className={styles.tableContainer}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th className="ocultarMovil">Código</th>
              <th>Nombre</th>
              <th className="ocultarMovil">Categoría</th>
              <th className="ocultarMovil">Marca</th>
              <th>Stock</th>
              <th>Precio</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {productos.length > 0 ? (
              productos.map((p) => {
                const esAbierto = p.nombre.includes("[ABIERTO]");
                const attrs = p.atributos || {};
                const unidad = formatUnit(attrs.unidad_medida);
                const capacidad = parseFloat(attrs.capacidad || 0);
                const archivado = !!p.archivado_at;
                const puedeRestock =
                  !archivado &&
                  !esAbierto &&
                  p.origen !== "parcial" &&
                  p.tipo === "producto" &&
                  !p.requiere_serial;
                const subtitulo = [
                  esAbierto ? null : p.codigo_barras,
                  p.categoria_nombre,
                  p.marca_nombre,
                ]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <tr key={p.uid || p.id}>
                    <td className={`${styles.cellId} ocultarMovil`}>
                      {p.codigo_barras || "-"}
                    </td>
                    <td>
                      {p.nombre}
                      {p.requiere_serial && (
                        <span className={styles.badgeBateria}>Serial</span>
                      )}
                      {subtitulo && (
                        <div className={`${styles.subtitulo} soloMovil`}>
                          {subtitulo}
                        </div>
                      )}
                      {archivado && (
                        <div className={styles.subtitulo}>
                          Archivado el {fechaGT(p.archivado_at)}
                        </div>
                      )}
                    </td>
                    <td className="ocultarMovil">{p.categoria_nombre || "-"}</td>
                    <td className="ocultarMovil">{p.marca_nombre || "Genérico"}</td>

                    <td
                      className={
                        p.stock <= p.stock_minimo ? styles.lowStock : ""
                      }
                    >
                      {esAbierto && capacidad > 0 ? (
                        <span
                          style={{
                            fontWeight: 500,
                            color: "var(--color-primary)",
                          }}
                        >
                          {parseFloat(p.stock).toFixed(2)} / {capacidad}{" "}
                          {unidad}
                        </span>
                      ) : (
                        p.stock
                      )}
                    </td>

                    <td>
                      {esAbierto ? (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 5,
                            cursor: "pointer",
                          }}
                          title={`Precio calculado proporcional al remanente (${parseFloat(
                            p.stock,
                          ).toFixed(2)} ${unidad})`}
                          onClick={() =>
                            toast.info(
                              `Precio calculado según remanente: ${parseFloat(
                                p.stock,
                              ).toFixed(2)} ${unidad}`,
                            )
                          }
                        >
                          <span
                            style={{ color: "#059669", fontWeight: "bold" }}
                          >
                            {formatoQuetzal.format(getPrecioRemanente(p))}
                          </span>
                          <Info size={14} color="#059669" />
                        </div>
                      ) : (
                        <>
                          {formatoQuetzal.format(p.precio)}
                          {p.precio_actualizado_at && (
                            <div
                              className={styles.subtitulo}
                              title="Fecha del último cambio de precio"
                            >
                              act. {fechaGT(p.precio_actualizado_at)}
                            </div>
                          )}
                        </>
                      )}
                    </td>

                    <td className={styles.cellAcciones}>
                      {puedeRestock && (
                        <button
                          className={`${styles.btnIcon} ${styles.btnRestock}`}
                          title="Restock"
                          aria-label={`Restock de ${p.nombre}`}
                          onClick={() => setRestock(p)}
                        >
                          <PackagePlus size={18} />
                        </button>
                      )}
                      <Link href={`/productos/nuevo?id=${p.id}`}>
                        <button className={styles.btnIcon} title="Editar">
                          <Edit size={18} />
                        </button>
                      </Link>

                      {archivado ? (
                        <button
                          onClick={() => cambiarArchivado(p, false)}
                          className={`${styles.btnIcon} ${styles.btnRestock}`}
                          title="Restaurar"
                          aria-label={`Restaurar ${p.nombre}`}
                        >
                          <RotateCcw size={18} />
                        </button>
                      ) : (
                        !esAbierto && (
                          <button
                            onClick={() => handleDelete(p)}
                            className={`${styles.btnIcon} ${styles.btnDelete}`}
                            title="Eliminar"
                          >
                            <Trash2 size={18} />
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td
                  colSpan={7}
                  style={{ textAlign: "center", padding: 20, color: "#999" }}
                >
                  No se encontraron productos.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div
        style={{
          marginTop: 20,
          display: "flex",
          justifyContent: "center",
          gap: 10,
        }}
      >
        <button
          disabled={page === 1}
          onClick={() => setPage((p) => p - 1)}
          className={styles.pageBtn}
        >
          &lt; Anterior
        </button>
        <span
          style={{ fontWeight: "bold", color: "#64748b", alignSelf: "center" }}
        >
          Página {page} de {totalPages}
        </span>
        <button
          disabled={page === totalPages}
          onClick={() => setPage((p) => p + 1)}
          className={styles.pageBtn}
        >
          Siguiente &gt;
        </button>
      </div>
    </div>
  );
}
