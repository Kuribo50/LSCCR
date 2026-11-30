"use client";

import { useLayoutEffect, useState, type CSSProperties, type RefObject } from "react";

const MARGEN = 8;
const SEPARACION = 6;

/**
 * Posición `fixed` para un desplegable (calendario, reloj, lista de opciones)
 * calculada desde su botón. Así no lo recorta un contenedor con scroll ni lo
 * tapa el pie de un modal: flota sobre todo, abre hacia arriba si abajo no hay
 * espacio y se reacomoda al hacer scroll o cambiar el tamaño de la ventana.
 *
 * El desplegable sigue en su lugar del DOM (no es un portal), así que el
 * "cerrar al hacer clic fuera" de cada componente sigue funcionando.
 */
export function usePosicionFlotante(
  abierto: boolean,
  ancla: RefObject<HTMLElement | null>,
  { ancho = 300, alto = 360, alinear = "left" }: { ancho?: number; alto?: number; alinear?: "left" | "right" } = {},
): CSSProperties {
  const [estilo, setEstilo] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    if (!abierto) return;
    function calcular() {
      const r = ancla.current?.getBoundingClientRect();
      if (!r) return;
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const abajo = vh - r.bottom - SEPARACION - MARGEN;
      const arriba = r.top - SEPARACION - MARGEN;
      const haciaArriba = abajo < Math.min(alto, arriba);
      const anchoReal = Math.max(ancho, r.width);
      const izquierda = alinear === "right" ? r.right - anchoReal : r.left;
      setEstilo({
        position: "fixed",
        left: Math.max(MARGEN, Math.min(izquierda, vw - anchoReal - MARGEN)),
        minWidth: r.width,
        zIndex: 140,
        overflowY: "auto",
        ...(haciaArriba
          ? { bottom: vh - r.top + SEPARACION, maxHeight: arriba }
          : { top: r.bottom + SEPARACION, maxHeight: abajo }),
      });
    }
    // En el siguiente cuadro: el botón ya está pintado y medido.
    const id = requestAnimationFrame(calcular);
    window.addEventListener("scroll", calcular, true);
    window.addEventListener("resize", calcular);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("scroll", calcular, true);
      window.removeEventListener("resize", calcular);
    };
  }, [abierto, ancla, ancho, alto, alinear]);

  // Mientras no hay medida se dibuja invisible para que no aparezca en otro lugar.
  return abierto && estilo ? estilo : { position: "fixed", visibility: "hidden" };
}
