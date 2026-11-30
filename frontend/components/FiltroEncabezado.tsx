"use client";

// Filtros por columna para tablas HTML simples (las que no usan TanStack Table):
// cada encabezado lleva un embudo que abre la lista de valores de esa columna,
// con buscador, casillas y cuántas filas tiene cada valor. El mismo estilo que
// el filtro de Lista de espera e Ingresados.

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FiCheck, FiFilter, FiSearch, FiX } from "react-icons/fi";
import { normalizeSearchText } from "@/lib/utils";

const ANCHO_PANEL = 280;

export type ColumnaFiltrable<T> = {
  id: string;
  /** Valor visible de la fila para esta columna (lo que se lista en el filtro). */
  valor: (fila: T) => string;
};

/** Filtros activos por columna (valores marcados) y las filas que pasan todos. */
export function useFiltrosColumna<T>(filas: T[], columnas: ColumnaFiltrable<T>[]) {
  const [filtros, setFiltros] = useState<Record<string, string[]>>({});
  const porId = useMemo(() => new Map(columnas.map((c) => [c.id, c])), [columnas]);

  const filtradas = useMemo(
    () =>
      filas.filter((f) =>
        Object.entries(filtros).every(([id, valores]) => {
          const col = porId.get(id);
          return !col || valores.length === 0 || valores.includes(col.valor(f) || "—");
        }),
      ),
    [filas, filtros, porId],
  );

  /** Valores de una columna con su cantidad, contando solo con los demás filtros aplicados. */
  function opciones(id: string) {
    const col = porId.get(id);
    if (!col) return [];
    const otras = filas.filter((f) =>
      Object.entries(filtros).every(([otro, valores]) => {
        if (otro === id || valores.length === 0) return true;
        const c = porId.get(otro);
        return !c || valores.includes(c.valor(f) || "—");
      }),
    );
    const conteo = new Map<string, number>();
    otras.forEach((f) => {
      const v = col.valor(f) || "—";
      conteo.set(v, (conteo.get(v) ?? 0) + 1);
    });
    return Array.from(conteo.entries())
      .map(([valor, total]) => ({ valor, total }))
      .sort((a, b) => a.valor.localeCompare(b.valor, "es", { numeric: true }));
  }

  return {
    filtradas,
    filtros,
    opciones,
    activos: Object.values(filtros).filter((v) => v.length > 0).length,
    cambiar: (id: string, valores: string[]) => setFiltros((prev) => ({ ...prev, [id]: valores })),
    limpiar: () => setFiltros({}),
  };
}

/** Texto del encabezado con su embudo; el embudo se pinta azul si la columna está filtrada. */
export default function EncabezadoFiltrable({
  label,
  opciones,
  seleccion,
  onCambiar,
  alinear = "left",
  soloIcono = false,
}: {
  label: string;
  opciones: { valor: string; total: number }[];
  seleccion: string[];
  onCambiar: (valores: string[]) => void;
  alinear?: "left" | "center";
  /** Solo el embudo, para encabezados que ya muestran su texto (por ejemplo, con botón de orden). */
  soloIcono?: boolean;
}) {
  const boton = useRef<HTMLButtonElement>(null);
  // Posición del panel, calculada al abrir (bajo el embudo, dentro de la ventana).
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const abierto = pos !== null;
  const activo = seleccion.length > 0;
  return (
    <span className={`flex min-w-0 items-center gap-1 ${alinear === "center" ? "justify-center" : "justify-between"}`}>
      {!soloIcono && <span className="truncate">{label}</span>}
      <button
        ref={boton}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (abierto) return setPos(null);
          const r = e.currentTarget.getBoundingClientRect();
          setPos({ top: r.bottom + 6, left: Math.min(Math.max(8, r.right - ANCHO_PANEL), window.innerWidth - ANCHO_PANEL - 8) });
        }}
        aria-label={`Filtrar ${label}`}
        aria-expanded={abierto}
        title={activo ? `Filtrando ${label} (${seleccion.length})` : `Filtrar ${label}`}
        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/30 ${
          activo
            ? "bg-blue-500 text-white"
            : "text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-ink-black-700 dark:hover:text-white"
        }`}
      >
        <FiFilter size={11} aria-hidden="true" />
      </button>
      {abierto && (
        <Popover
          anclaje={boton}
          pos={pos}
          label={label}
          opciones={opciones}
          seleccion={seleccion}
          onCambiar={onCambiar}
          onCerrar={() => setPos(null)}
        />
      )}
    </span>
  );
}

function Popover({
  anclaje,
  pos,
  label,
  opciones,
  seleccion,
  onCambiar,
  onCerrar,
}: {
  anclaje: React.RefObject<HTMLButtonElement | null>;
  pos: { top: number; left: number };
  label: string;
  opciones: { valor: string; total: number }[];
  seleccion: string[];
  onCambiar: (valores: string[]) => void;
  onCerrar: () => void;
}) {
  const raiz = useRef<HTMLDivElement>(null);
  const [busqueda, setBusqueda] = useState("");

  useEffect(() => {
    const fuera = (e: MouseEvent) => {
      if (raiz.current?.contains(e.target as Node) || anclaje.current?.contains(e.target as Node)) return;
      onCerrar();
    };
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && onCerrar();
    // Al desplazar la tabla el embudo se mueve: se cierra en vez de quedar flotando.
    const scroll = (e: Event) => {
      if (!raiz.current?.contains(e.target as Node)) onCerrar();
    };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", tecla);
    window.addEventListener("scroll", scroll, true);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", tecla);
      window.removeEventListener("scroll", scroll, true);
    };
  }, [anclaje, onCerrar]);

  const q = normalizeSearchText(busqueda);
  const visibles = q ? opciones.filter((o) => normalizeSearchText(o.valor).includes(q)) : opciones;

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={raiz}
      role="dialog"
      aria-label={`Filtrar ${label}`}
      onClick={(e) => e.stopPropagation()}
      style={{ top: pos.top, left: pos.left, width: ANCHO_PANEL }}
      className="fixed z-[100] flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-[0_18px_48px_-16px_rgba(22,24,27,0.35)] dark:border-ink-black-600 dark:bg-ink-black-800"
    >
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-3 py-2.5 dark:border-ink-black-700">
        <div className="min-w-0">
          <p className="text-[10px] font-bold text-slate-500 dark:text-ink-black-400">Filtrar columna</p>
          <p className="truncate text-[13px] font-extrabold text-slate-900 dark:text-ink-black-50">{label}</p>
        </div>
        <button
          type="button"
          onClick={onCerrar}
          aria-label="Cerrar filtro"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 outline-none hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-blue-500/30 dark:hover:bg-ink-black-700"
        >
          <FiX size={15} aria-hidden="true" />
        </button>
      </div>
      <div className="space-y-2 p-3">
        <div className="relative">
          <FiSearch className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" size={13} aria-hidden="true" />
          <input
            autoFocus
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar valor"
            aria-label={`Buscar valor de ${label}`}
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2 text-xs font-medium text-slate-800 outline-none placeholder:text-slate-500 focus:border-blue-400 focus:ring-2 focus:ring-blue-500/15 dark:border-ink-black-600 dark:bg-ink-black-900 dark:text-ink-black-50"
          />
        </div>
        <p className="px-0.5 text-[11px] font-semibold text-slate-500 dark:text-ink-black-400">
          {seleccion.length ? `${seleccion.length} marcado${seleccion.length !== 1 ? "s" : ""}` : `${opciones.length} valores`}
        </p>
        <ul className="-mx-1 max-h-56 overflow-y-auto">
          {visibles.length === 0 ? (
            <li className="px-2 py-3 text-center text-xs font-medium text-slate-500">Sin coincidencias</li>
          ) : (
            visibles.map(({ valor, total }) => {
              const marcado = seleccion.includes(valor);
              return (
                <li key={valor}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={marcado}
                    onClick={() => onCambiar(marcado ? seleccion.filter((v) => v !== valor) : [...seleccion, valor])}
                    className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs outline-none hover:bg-slate-50 focus-visible:bg-slate-100 dark:hover:bg-ink-black-700"
                  >
                    <span
                      aria-hidden="true"
                      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        marcado ? "border-blue-500 bg-blue-500 text-white" : "border-slate-300 bg-white dark:border-ink-black-500 dark:bg-ink-black-900"
                      }`}
                    >
                      {marcado && <FiCheck size={11} strokeWidth={3} />}
                    </span>
                    <span className={`min-w-0 flex-1 truncate ${marcado ? "font-semibold text-slate-800 dark:text-ink-black-50" : "font-medium text-slate-600 dark:text-ink-black-300"}`} title={valor}>
                      {valor}
                    </span>
                    <span className="shrink-0 tabular-nums text-[11px] font-semibold text-slate-400">{total}</span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
      <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-3 py-2.5 dark:border-ink-black-700 dark:bg-ink-black-900/60">
        <button
          type="button"
          onClick={() => onCambiar([])}
          disabled={!seleccion.length}
          className="text-[11px] font-bold text-red-600 outline-none hover:underline disabled:cursor-not-allowed disabled:text-slate-300 disabled:no-underline dark:text-red-300"
        >
          Quitar filtro
        </button>
        <button
          type="button"
          onClick={onCerrar}
          className="inline-flex h-8 items-center rounded-lg bg-[color:var(--action)] px-4 text-[11px] font-bold text-white outline-none hover:bg-[color:var(--action)] focus-visible:ring-2 focus-visible:ring-blue-500/40"
        >
          Listo
        </button>
      </div>
    </div>,
    document.body,
  );
}
