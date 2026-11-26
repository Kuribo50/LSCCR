"use client";

import { useState } from "react";
import { FiRefreshCw } from "react-icons/fi";

/**
 * Botón de ícono para volver a cargar una pantalla. Reemplaza al menú de tres
 * puntos cuando "Actualizar" es la única acción: un clic en vez de dos.
 * El ícono gira mientras dura la carga (al menos un instante, para que se note).
 */
export default function BotonActualizar({
  onClick,
  titulo = "Actualizar",
  cargando = false,
}: {
  onClick: () => unknown;
  /** Texto del tooltip y del lector de pantalla. */
  titulo?: string;
  /** Carga en curso controlada desde afuera (además de la propia del clic). */
  cargando?: boolean;
}) {
  const [girando, setGirando] = useState(false);

  async function actualizar() {
    if (girando) return;
    setGirando(true);
    try {
      await Promise.all([onClick(), new Promise((r) => setTimeout(r, 450))]);
    } finally {
      setGirando(false);
    }
  }

  const activo = girando || cargando;
  return (
    <button
      type="button"
      onClick={() => void actualizar()}
      disabled={girando}
      aria-label={titulo}
      title={titulo}
      aria-busy={activo || undefined}
      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-900 outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500/30 disabled:cursor-progress dark:text-ink-black-50 dark:hover:bg-ink-black-700"
    >
      <FiRefreshCw size={15} aria-hidden="true" className={activo ? "animate-spin" : undefined} />
    </button>
  );
}
