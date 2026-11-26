"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FiHelpCircle } from "react-icons/fi";

/** Explicación de cada pestaña y las bandas que puede tener dentro. */
const AYUDA_PESTANAS: {
  titulo: string;
  color: string;
  texto: string;
  bandas?: [string, string][];
}[] = [
  {
    titulo: "Todos",
    color: "bg-slate-400",
    texto: "Toda la cola junta, sin filtrar. Útil para ver el panorama completo.",
  },
  {
    titulo: "Por contactar",
    color: "bg-blue-500",
    texto: "Pacientes a los que hay que llamar ahora. Dentro se separan en bandas:",
    bandas: [
      ["Nuevos", "De la lista de espera, nunca se les ha llamado."],
      ["Ya intentados", "Se les llamó y no contestaron. Al llegar al máximo de intentos pasan a Rescate y luego a egreso."],
      ["Teléfono por corregir", "El último llamado fue a un número equivocado. Corrige el teléfono en «Editar contacto» y vuelve a llamar."],
      ["Sin teléfono", "Falta un número para poder llamar."],
    ],
  },
  {
    titulo: "Nuevos",
    color: "bg-blue-500",
    texto: "Solo los que llegaron de la lista de espera y aún no se les ha llamado.",
  },
  {
    titulo: "Ya intentados",
    color: "bg-amber-500",
    texto: "Solo los que ya se llamó sin respuesta. Se muestra cuántos intentos llevan.",
  },
  {
    titulo: "Volver a llamar",
    color: "bg-slate-400",
    texto: "Pidieron que los llamaran otro día. Aparecen con su fecha; los de hoy o atrasados van primero.",
  },
  {
    titulo: "Agendar nueva cita",
    color: "bg-emerald-500",
    texto: "Pacientes ya ingresados que no tienen una próxima atención agendada. Se les llama para darles hora.",
  },
];

/** Botón de ayuda que explica cada pestaña de Llamados. El resto lleva su propio mini ícono. */
export default function AyudaLlamados() {
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAbierto(false);
    };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", tecla);
    };
  }, [abierto]);

  return (
    <div ref={raiz} className="relative ml-2 print:hidden">
      <button
        type="button"
        aria-label="Ayuda: qué es cada pestaña"
        title="Ayuda"
        aria-expanded={abierto}
        aria-haspopup="dialog"
        onClick={() => setAbierto((a) => !a)}
        className={`inline-flex h-9 w-9 items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/30 ${
          abierto
            ? "bg-blue-500 text-white"
            : "text-slate-500 hover:bg-slate-100 hover:text-blue-600 dark:text-ink-black-300 dark:hover:bg-ink-black-700 dark:hover:text-blue-300"
        }`}
      >
        <FiHelpCircle size={17} aria-hidden="true" />
      </button>

      <AnimatePresence>
        {abierto && (
          <motion.div
            role="dialog"
            aria-label="Qué es cada pestaña"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            className="absolute left-0 top-full z-40 mt-2 max-h-[min(70vh,34rem)] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 shadow-[0_18px_40px_-16px_rgba(15,23,42,0.35)] dark:border-ink-black-600 dark:bg-ink-black-800"
          >
            <p className="text-[13px] font-extrabold text-slate-900 dark:text-ink-black-50">Qué es cada pestaña</p>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500 dark:text-ink-black-300">
              Cada pestaña filtra la misma cola. Al registrar un llamado, el paciente pasa solo a la pestaña que corresponde.
            </p>

            <div className="mt-3 space-y-3">
              {AYUDA_PESTANAS.map(({ titulo, color, texto, bandas }) => (
                <div key={titulo} className="rounded-lg border border-slate-100 p-2.5 dark:border-ink-black-700">
                  <p className="flex items-center gap-2 text-[12.5px] font-extrabold text-slate-900 dark:text-ink-black-50">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${color}`} aria-hidden="true" />
                    {titulo}
                  </p>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-slate-600 dark:text-ink-black-200">{texto}</p>
                  {bandas && (
                    <ul className="mt-1.5 space-y-1 border-l-2 border-slate-200 pl-2.5 dark:border-ink-black-600">
                      {bandas.map(([b, d]) => (
                        <li key={b} className="text-[11.5px] leading-snug text-slate-600 dark:text-ink-black-200">
                          <span className="font-bold text-slate-800 dark:text-ink-black-100">{b}:</span> {d}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>

            <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500 dark:border-ink-black-700 dark:text-ink-black-300">
              Pasa el cursor por los íconos <span aria-hidden="true">?</span> pequeños para ver qué es cada cosa.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
