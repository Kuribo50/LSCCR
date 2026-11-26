"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FiHelpCircle } from "react-icons/fi";

const ANCHO = 256; // px, igual a w-64

/**
 * Mini ícono de ayuda: al pasar el cursor (o enfocarlo con el teclado) explica qué es
 * el elemento que acompaña. El globo va en un portal para que ningún scroll lo recorte.
 */
export default function PistaAyuda({ texto, etiqueta = "Qué es esto" }: { texto: string; etiqueta?: string }) {
  const id = useId();
  const boton = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; arriba: boolean } | null>(null);

  function mostrar() {
    const r = boton.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - ANCHO / 2), window.innerWidth - ANCHO - 8);
    const arriba = r.bottom + 140 > window.innerHeight && r.top > 160;
    setPos({ left, top: arriba ? r.top - 8 : r.bottom + 8, arriba });
  }

  useEffect(() => {
    if (!pos) return;
    const cerrar = () => setPos(null);
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPos(null);
    };
    window.addEventListener("scroll", cerrar, true);
    window.addEventListener("resize", cerrar);
    document.addEventListener("keydown", tecla);
    return () => {
      window.removeEventListener("scroll", cerrar, true);
      window.removeEventListener("resize", cerrar);
      document.removeEventListener("keydown", tecla);
    };
  }, [pos]);

  return (
    <>
      <span
        ref={boton}
        role="img"
        tabIndex={0}
        aria-label={`${etiqueta}: ${texto}`}
        aria-describedby={pos ? id : undefined}
        onMouseEnter={mostrar}
        onMouseLeave={() => setPos(null)}
        onFocus={mostrar}
        onBlur={() => setPos(null)}
        onClick={(e) => e.stopPropagation()}
        className="inline-flex h-4 w-4 shrink-0 cursor-help items-center justify-center rounded-full align-middle text-slate-400 outline-none transition-colors hover:text-blue-600 focus-visible:ring-2 focus-visible:ring-blue-500/40 dark:text-ink-black-400 dark:hover:text-blue-300"
      >
        <FiHelpCircle size={13} aria-hidden="true" />
      </span>
      {pos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            id={id}
            role="tooltip"
            style={{
              position: "fixed",
              left: pos.left,
              top: pos.top,
              width: ANCHO,
              transform: pos.arriba ? "translateY(-100%)" : undefined,
            }}
            className="pointer-events-none z-[100] rounded-lg bg-slate-900 px-3 py-2 text-[12px] font-medium leading-relaxed text-white shadow-lg dark:bg-ink-black-50 dark:text-ink-black-900"
          >
            {texto}
          </div>,
          document.body,
        )}
    </>
  );
}
