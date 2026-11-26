"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FiCheck, FiCopy } from "react-icons/fi";
import { useToast } from "@/lib/toast-context";

/** Copia al portapapeles; si la API moderna no está (p. ej. intranet por http), usa el método clásico. */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // cae al método clásico
  }
  try {
    const area = document.createElement("textarea");
    area.value = texto;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/** Botón de ícono que copia un texto y confirma con una marca animada. */
export default function BotonCopiar({ texto, etiqueta }: { texto: string; etiqueta: string }) {
  const { warning: avisar } = useToast();
  const [copiado, setCopiado] = useState(false);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (temporizador.current) clearTimeout(temporizador.current); }, []);

  async function copiar() {
    const ok = await copiarTexto(texto);
    if (!ok) {
      avisar("No se pudo copiar al portapapeles.");
      return;
    }
    setCopiado(true);
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => setCopiado(false), 1600);
  }

  return (
    <button
      type="button"
      onClick={() => void copiar()}
      aria-label={copiado ? `${etiqueta} copiado` : `Copiar ${etiqueta}`}
      title={copiado ? "Copiado" : `Copiar ${etiqueta}`}
      className={`ccr-no-print inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/30 ${
        copiado
          ? "bg-green-50 text-green-600 dark:bg-green-500/15 dark:text-green-300"
          : "text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-ink-black-400 dark:hover:bg-ink-black-700 dark:hover:text-ink-black-100"
      }`}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={copiado ? "ok" : "copiar"}
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.5, opacity: 0 }}
          transition={{ duration: 0.12 }}
          className="inline-flex"
        >
          {copiado ? <FiCheck size={13} aria-hidden="true" /> : <FiCopy size={13} aria-hidden="true" />}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}
