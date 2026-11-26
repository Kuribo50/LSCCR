"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FiCalendar, FiChevronLeft, FiChevronRight, FiX } from "react-icons/fi";

const MESES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];
const DIAS = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];

/** Clave AAAA-MM-DD en hora local, a partir de una fecha ISO (con o sin hora). */
export function claveDia(iso: string | null | undefined): string | null {
  if (!iso) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function claveDe(anio: number, mes: number, dia: number) {
  return `${anio}-${String(mes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

function etiquetaCorta(clave: string) {
  const [, m, d] = clave.split("-").map(Number);
  return `${d} ${MESES[m - 1].slice(0, 3).toLowerCase()}`;
}

interface Props {
  /** Cuántos pacientes se movieron cada día (clave AAAA-MM-DD). */
  conteos: Map<string, number>;
  valor: string | null;
  onChange: (dia: string | null) => void;
  /** Texto del encabezado del calendario, p. ej. "Pasaron a Llamados". */
  titulo: string;
}

/** Botón de calendario: muestra cuántos pacientes se movieron cada día y filtra por un día. */
export default function CalendarioCola({ conteos, valor, onChange, titulo }: Props) {
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);

  // Mes inicial: el del día elegido o el del movimiento más reciente.
  const mesInicial = useMemo(() => {
    const referencia = valor ?? Array.from(conteos.keys()).sort().at(-1) ?? claveDia(new Date().toISOString())!;
    const [a, m] = referencia.split("-").map(Number);
    return { anio: a, mes: m - 1 };
  }, [valor, conteos]);
  const [vista, setVista] = useState(mesInicial);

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

  const { anio, mes } = vista;
  const primerDia = new Date(anio, mes, 1);
  const desfase = (primerDia.getDay() + 6) % 7;
  const diasMes = new Date(anio, mes + 1, 0).getDate();
  const maximo = Math.max(1, ...Array.from({ length: diasMes }, (_, i) => conteos.get(claveDe(anio, mes, i + 1)) ?? 0));
  const totalMes = Array.from({ length: diasMes }, (_, i) => conteos.get(claveDe(anio, mes, i + 1)) ?? 0).reduce((a, b) => a + b, 0);

  function moverMes(delta: number) {
    const f = new Date(anio, mes + delta, 1);
    setVista({ anio: f.getFullYear(), mes: f.getMonth() });
  }

  return (
    <div ref={raiz} className="relative">
      <div className="inline-flex items-center">
        <button
          type="button"
          aria-expanded={abierto}
          aria-haspopup="dialog"
          onClick={() => {
            if (!abierto) setVista(mesInicial);
            setAbierto((a) => !a);
          }}
          className={`ccr-control-button ${valor ? "!rounded-r-none" : ""}`}
        >
          <FiCalendar size={13} aria-hidden="true" />
          {valor ? `${etiquetaCorta(valor)} · ${conteos.get(valor) ?? 0}` : "Calendario"}
        </button>
        {valor && (
          <button
            type="button"
            aria-label="Quitar filtro de día"
            title="Ver todos los días"
            onClick={() => onChange(null)}
            className="ccr-control-button !rounded-l-none border-l border-white/70 !px-2"
          >
            <FiX size={13} aria-hidden="true" />
          </button>
        )}
      </div>

      <AnimatePresence>
        {abierto && (
          <motion.div
            role="dialog"
            aria-label={titulo}
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            className="absolute right-0 top-full z-40 mt-2 w-[19rem] rounded-xl border border-slate-200 bg-white p-3 shadow-[0_18px_40px_-16px_rgba(15,23,42,0.35)] dark:border-ink-black-600 dark:bg-ink-black-800"
          >
            <p className="px-1 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-ink-black-300">{titulo}</p>
            <div className="mt-1 flex items-center justify-between">
              <button
                type="button"
                aria-label="Mes anterior"
                onClick={() => moverMes(-1)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500/30 dark:hover:bg-ink-black-700"
              >
                <FiChevronLeft size={16} aria-hidden="true" />
              </button>
              <div className="text-center">
                <p className="text-sm font-extrabold text-slate-900 dark:text-ink-black-50">{MESES[mes]} {anio}</p>
                <p className="text-[11px] font-medium text-slate-500 dark:text-ink-black-300">
                  {totalMes} paciente{totalMes !== 1 ? "s" : ""} en el mes
                </p>
              </div>
              <button
                type="button"
                aria-label="Mes siguiente"
                onClick={() => moverMes(1)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500/30 dark:hover:bg-ink-black-700"
              >
                <FiChevronRight size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="mt-2 grid grid-cols-7 gap-1 text-center">
              {DIAS.map((d) => (
                <span key={d} className="py-1 text-[10px] font-bold uppercase text-slate-400 dark:text-ink-black-400">{d}</span>
              ))}
              {Array.from({ length: desfase }).map((_, i) => (
                <span key={`v${i}`} aria-hidden="true" />
              ))}
              {Array.from({ length: diasMes }, (_, i) => {
                const dia = i + 1;
                const clave = claveDe(anio, mes, dia);
                const n = conteos.get(clave) ?? 0;
                const elegido = valor === clave;
                const intensidad = n === 0 ? 0 : 0.14 + 0.5 * (n / maximo);
                return (
                  <button
                    key={clave}
                    type="button"
                    disabled={n === 0}
                    aria-pressed={elegido}
                    aria-label={`${dia} de ${MESES[mes]}: ${n} paciente${n !== 1 ? "s" : ""}`}
                    onClick={() => {
                      onChange(elegido ? null : clave);
                      setAbierto(false);
                    }}
                    style={!elegido && n > 0 ? { backgroundColor: `rgba(59, 130, 246, ${intensidad})` } : undefined}
                    className={`flex h-10 flex-col items-center justify-center rounded-lg text-[12px] font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                      elegido
                        ? "bg-blue-600 text-white shadow-sm"
                        : n > 0
                          ? "text-slate-900 hover:ring-2 hover:ring-blue-400 dark:text-ink-black-50"
                          : "cursor-default text-slate-300 dark:text-ink-black-500"
                    }`}
                  >
                    <span className="leading-none">{dia}</span>
                    {n > 0 && (
                      <span className={`mt-0.5 text-[10px] font-bold leading-none tabular-nums ${elegido ? "text-blue-100" : "text-blue-700 dark:text-blue-200"}`}>
                        {n}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {valor && (
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  setAbierto(false);
                }}
                className="mt-3 w-full rounded-lg border border-slate-200 py-1.5 text-xs font-bold text-slate-600 outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-blue-500/30 dark:border-ink-black-600 dark:text-ink-black-200 dark:hover:bg-ink-black-700"
              >
                Ver todos los días
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
