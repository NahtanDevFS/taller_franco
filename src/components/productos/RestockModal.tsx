"use client";
import { useEffect, useRef, useState } from "react";
import { X, PackagePlus } from "lucide-react";
import { formatUnit } from "@/lib/utils";
import styles from "./RestockModal.module.css";

export interface ProductoRestock {
  id: number;
  nombre: string;
  stock: number | string;
  permite_fraccion?: boolean;
  atributos?: { capacidad?: number | string; unidad_medida?: string } | null;
}

interface Props {
  producto: ProductoRestock;
  onClose: () => void;
  /** se llama con el producto actualizado ({ stock, stock_anterior }) */
  onSaved: (res: { stock: number; stock_anterior: number }) => void;
}

const RAPIDOS = [1, 5, 10, 12];

export default function RestockModal({ producto, onClose, onSaved }: Props) {
  const [modo, setModo] = useState<"sumar" | "fijar">("sumar");
  const [cantidad, setCantidad] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const stockActual = Number(producto.stock) || 0;
  const esLiquido = !!producto.permite_fraccion;
  const capacidad = Number(producto.atributos?.capacidad) || 0;
  const unidadTxt = esLiquido
    ? `envases${capacidad ? ` de ${capacidad} ${formatUnit(producto.atributos?.unidad_medida)}` : ""}`
    : "unidades";

  const n = cantidad === "" ? NaN : Number(cantidad);
  const valido =
    Number.isInteger(n) && (modo === "sumar" ? n > 0 : n >= 0);
  const quedara = valido ? (modo === "sumar" ? stockActual + n : n) : null;

  useEffect(() => {
    inputRef.current?.focus();
  }, [modo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const guardar = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!valido || guardando) return;
    setGuardando(true);
    setError("");
    try {
      const res = await fetch(`/api/productos/${producto.id}/stock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modo, cantidad: n }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "No se pudo actualizar el stock");
      onSaved({ stock: Number(data.stock), stock_anterior: Number(data.stock_anterior) });
    } catch (err: any) {
      setError(err.message);
      setGuardando(false);
    }
  };

  return (
    <div className={styles.overlay} onClick={onClose}>
      <form
        className={styles.modal}
        onClick={(e) => e.stopPropagation()}
        onSubmit={guardar}
        role="dialog"
        aria-label={`Restock de ${producto.nombre}`}
      >
        <div className={styles.header}>
          <div>
            <div className={styles.titulo}>
              <PackagePlus size={18} /> Restock
            </div>
            <div className={styles.nombre}>{producto.nombre}</div>
          </div>
          <button type="button" className={styles.cerrar} onClick={onClose} aria-label="Cerrar">
            <X size={20} />
          </button>
        </div>

        <div className={styles.actual}>
          Stock actual: <strong>{stockActual}</strong> {unidadTxt}
        </div>

        <div className={styles.tabs}>
          <button
            type="button"
            className={modo === "sumar" ? styles.tabActivo : styles.tab}
            onClick={() => setModo("sumar")}
          >
            Agregar
          </button>
          <button
            type="button"
            className={modo === "fijar" ? styles.tabActivo : styles.tab}
            onClick={() => setModo("fijar")}
          >
            Corregir total
          </button>
        </div>

        <label className={styles.label}>
          {modo === "sumar" ? `¿Cuántas ${unidadTxt} llegaron?` : `¿Cuántas ${unidadTxt} hay en total?`}
        </label>
        <input
          ref={inputRef}
          className={styles.input}
          type="number"
          inputMode="numeric"
          min={modo === "sumar" ? 1 : 0}
          step={1}
          value={cantidad}
          onChange={(e) => setCantidad(e.target.value)}
          placeholder="0"
        />

        {modo === "sumar" && (
          <div className={styles.rapidos}>
            {RAPIDOS.map((r) => (
              <button
                key={r}
                type="button"
                className={styles.rapido}
                onClick={() => setCantidad(String((Number(cantidad) || 0) + r))}
              >
                +{r}
              </button>
            ))}
          </div>
        )}

        <div className={styles.resultado}>
          {quedara !== null ? (
            <>
              Quedará en <strong>{quedara}</strong>
              {modo === "fijar" && quedara !== stockActual && (
                <span className={quedara < stockActual ? styles.menos : styles.mas}>
                  {" "}
                  ({quedara > stockActual ? "+" : ""}
                  {quedara - stockActual})
                </span>
              )}
            </>
          ) : cantidad !== "" ? (
            <span className={styles.menos}>Escribe un número entero{modo === "sumar" ? " mayor a 0" : ""}</span>
          ) : (
            " "
          )}
        </div>

        {error && <div className={styles.error}>{error}</div>}

        <div className={styles.acciones}>
          <button type="button" className={styles.btnSec} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className={styles.btnPrim} disabled={!valido || guardando}>
            {guardando ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </form>
    </div>
  );
}
