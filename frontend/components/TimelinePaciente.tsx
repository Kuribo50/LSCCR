"use client";

import { motion, useReducedMotion } from "framer-motion";
import type { IconType } from "react-icons";
import {
  FiAlertTriangle,
  FiArrowRight,
  FiCalendar,
  FiCheckCircle,
  FiPhone,
  FiRefreshCw,
  FiTrash2,
  FiUsers,
  FiXCircle,
} from "react-icons/fi";
import { formatearFechaHoraCorta } from "@/lib/utils";
import BadgeEstado from "@/components/BadgeEstado";
import type { HistorialAccionPaciente, HistorialAccionTipo } from "@/lib/types";

// Cada tipo de evento del historial mapea a un icono, un color y una etiqueta.
export const TIPO_META: Record<HistorialAccionTipo, { icon: IconType; tono: Tono; etiqueta: string }> = {
  CAMBIO_ESTADO: { icon: FiRefreshCw, tono: "indigo", etiqueta: "Estado" },
  CONTACTO: { icon: FiPhone, tono: "blue", etiqueta: "Contacto" },
  INASISTENCIA: { icon: FiAlertTriangle, tono: "amber", etiqueta: "Inasistencia" },
  AGENDA_ASISTIO: { icon: FiCheckCircle, tono: "green", etiqueta: "Asistió" },
  AGENDA_NO_ASISTIO: { icon: FiXCircle, tono: "rose", etiqueta: "No asistió" },
  AGENDA_REAGENDADO: { icon: FiCalendar, tono: "sky", etiqueta: "Reagendada" },
  AGENDA_CANCELADO: { icon: FiTrash2, tono: "slate", etiqueta: "Cancelada" },
  ACTIVIDAD_GRUPAL: { icon: FiUsers, tono: "violet", etiqueta: "Actividad grupal" },
};

export type Tono = "slate" | "blue" | "amber" | "green" | "red" | "violet" | "indigo" | "rose" | "sky";

export const ICONO: Record<Tono, string> = {
  slate: "bg-slate-100 text-slate-600 ring-white dark:bg-ink-black-700 dark:text-ink-black-100 dark:ring-ink-black-800",
  blue: "bg-blue-50 text-blue-600 ring-white dark:bg-blue-500/15 dark:text-blue-300 dark:ring-ink-black-800",
  amber: "bg-amber-50 text-amber-700 ring-white dark:bg-amber-500/15 dark:text-amber-300 dark:ring-ink-black-800",
  green: "bg-green-50 text-green-700 ring-white dark:bg-green-500/15 dark:text-green-300 dark:ring-ink-black-800",
  red: "bg-red-50 text-red-700 ring-white dark:bg-red-500/15 dark:text-red-300 dark:ring-ink-black-800",
  violet: "bg-violet-50 text-violet-700 ring-white dark:bg-violet-500/15 dark:text-violet-300 dark:ring-ink-black-800",
  indigo: "bg-indigo-50 text-indigo-700 ring-white dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-ink-black-800",
  rose: "bg-rose-50 text-rose-700 ring-white dark:bg-rose-500/15 dark:text-rose-300 dark:ring-ink-black-800",
  sky: "bg-sky-50 text-sky-700 ring-white dark:bg-sky-500/15 dark:text-sky-300 dark:ring-ink-black-800",
};

export const PILL: Record<Tono, string> = {
  slate: "bg-slate-100 text-slate-600 dark:bg-ink-black-700 dark:text-ink-black-200",
  blue: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-200",
  amber: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200",
  green: "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-200",
  red: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-200",
  violet: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-200",
  indigo: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200",
  rose: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-200",
  sky: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-200",
};

/** Franja de color a la izquierda de cada evento y punto del filtro. */
export const BARRA: Record<Tono, string> = {
  slate: "border-l-slate-300 dark:border-l-slate-500",
  blue: "border-l-blue-400",
  amber: "border-l-amber-400",
  green: "border-l-green-500",
  red: "border-l-red-500",
  violet: "border-l-violet-500",
  indigo: "border-l-indigo-500",
  rose: "border-l-rose-500",
  sky: "border-l-sky-400",
};

export const PUNTO: Record<Tono, string> = {
  slate: "bg-slate-400",
  blue: "bg-blue-500",
  amber: "bg-amber-400",
  green: "bg-green-500",
  red: "bg-red-500",
  violet: "bg-violet-500",
  indigo: "bg-indigo-500",
  rose: "bg-rose-500",
  sky: "bg-sky-400",
};

const MES = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric" });

function claveMes(fecha: string) {
  const d = new Date(fecha);
  if (Number.isNaN(d.getTime())) return "Sin fecha";
  const texto = MES.format(d);
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

type Fila =
  | { clase: "mes"; mes: string; total: number }
  | { clase: "evento"; accion: HistorialAccionPaciente };

/**
 * Historial como un árbol: los cambios de estado forman el tronco y todo lo que
 * ocurre entre ellos (contactos, agenda, inasistencias) cuelga como una rama.
 * Del más reciente al más antiguo, con un nodo por mes.
 */
export default function TimelinePaciente({
  acciones,
}: {
  acciones: HistorialAccionPaciente[];
}) {
  const reducir = useReducedMotion();

  if (acciones.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm font-semibold text-slate-500 dark:border-ink-black-600 dark:text-ink-black-400">
        Sin movimientos registrados.
      </p>
    );
  }

  const totales = new Map<string, number>();
  for (const a of acciones) {
    const mes = claveMes(a.fecha);
    totales.set(mes, (totales.get(mes) ?? 0) + 1);
  }
  const filas: Fila[] = [];
  let mesActual = "";
  for (const accion of acciones) {
    const mes = claveMes(accion.fecha);
    if (mes !== mesActual) {
      filas.push({ clase: "mes", mes, total: totales.get(mes) ?? 0 });
      mesActual = mes;
    }
    filas.push({ clase: "evento", accion });
  }

  return (
    <div>
      <ol className="relative">
        <motion.span
          aria-hidden="true"
          initial={reducir ? false : { scaleY: 0 }}
          animate={{ scaleY: 1 }}
          transition={{ duration: 0.7, ease: "easeOut" }}
          style={{ originY: 0 }}
          className="absolute bottom-3 left-[11px] top-3 w-0.5 rounded-full bg-gradient-to-b from-blue-300 via-slate-200 to-slate-100 dark:from-blue-500/60 dark:via-ink-black-600 dark:to-ink-black-700"
        />
        {filas.map((fila, index) => {
          const retraso = reducir ? 0 : Math.min(index * 0.045, 0.6);
          const entrada = {
            initial: reducir ? false : ({ opacity: 0, x: -10 } as const),
            animate: { opacity: 1, x: 0 },
            transition: { duration: 0.28, delay: retraso, ease: "easeOut" as const },
          };

          if (fila.clase === "mes") {
            return (
              <motion.li
                key={`mes-${fila.mes}`}
                {...entrada}
                className="relative flex h-7 items-center pl-10 [&:not(:first-child)]:mt-2"
              >
                <span
                  aria-hidden="true"
                  className="absolute left-[5px] top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full border-2 border-slate-300 bg-white dark:border-ink-black-500 dark:bg-ink-black-800"
                />
                <span className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500 dark:text-ink-black-300">
                  {fila.mes}
                </span>
                <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold tabular-nums text-slate-500 dark:bg-ink-black-700 dark:text-ink-black-300">
                  {fila.total}
                </span>
              </motion.li>
            );
          }

          const { accion } = fila;
          const meta = TIPO_META[accion.tipo] ?? TIPO_META.CAMBIO_ESTADO;
          const Icon = meta.icon;
          const esTronco = accion.tipo === "CAMBIO_ESTADO";

          // "A -> B" ya se ve como insignias de estado: no repetirlo en texto.
          const repiteEstados = esTronco && Boolean(accion.estado_anterior && accion.estado_nuevo) && accion.descripcion.includes("->");
          const detalle = (
            <>
              {accion.descripcion && !repiteEstados && (
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-ink-black-200">{accion.descripcion}</p>
              )}
              {(accion.fecha_programada || accion.nueva_fecha) && (
                <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-ink-black-200">
                  {accion.fecha_programada && (
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 tabular-nums dark:bg-ink-black-700">
                      {formatearFechaHoraCorta(accion.fecha_programada)}
                    </span>
                  )}
                  {accion.fecha_programada && accion.nueva_fecha && (
                    <FiArrowRight size={11} className="text-slate-500 dark:text-slate-400" aria-label="cambia a" />
                  )}
                  {accion.nueva_fecha && (
                    <span className="rounded-md bg-blue-50 px-1.5 py-0.5 tabular-nums text-blue-700 dark:bg-blue-500/15 dark:text-blue-200">
                      {formatearFechaHoraCorta(accion.nueva_fecha)}
                    </span>
                  )}
                </div>
              )}
              {accion.observacion && (
                <p className="mt-1.5 border-l-2 border-slate-200 pl-2.5 text-xs italic leading-relaxed text-slate-500 dark:border-ink-black-600 dark:text-ink-black-300">
                  {accion.observacion}
                </p>
              )}
            </>
          );

          if (esTronco) {
            return (
              <motion.li key={`${accion.tipo}-${accion.fecha}-${index}`} {...entrada} className="relative pb-3 pl-10 pt-1">
                <span className={`absolute left-0 top-1 z-10 flex h-6 w-6 items-center justify-center rounded-full ring-4 ${ICONO[meta.tono]}`}>
                  <Icon size={12} aria-hidden="true" />
                </span>
                <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm dark:border-ink-black-600 dark:bg-ink-black-800">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="text-[13px] font-extrabold text-slate-900 dark:text-ink-black-50">{accion.titulo}</p>
                    <time dateTime={accion.fecha} className="ml-auto shrink-0 text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                      {formatearFechaHoraCorta(accion.fecha)}
                    </time>
                  </div>
                  {accion.estado_anterior && accion.estado_nuevo && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <BadgeEstado estado={accion.estado_anterior} />
                      <FiArrowRight size={12} className="text-slate-400" aria-hidden="true" />
                      <BadgeEstado estado={accion.estado_nuevo} />
                    </div>
                  )}
                  <p className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-ink-black-300">
                    {accion.usuario_nombre ?? "Sistema"}
                  </p>
                  {detalle}
                </div>
              </motion.li>
            );
          }

          return (
            <motion.li key={`${accion.tipo}-${accion.fecha}-${index}`} {...entrada} className="relative pb-2.5 pl-[60px]">
              {/* Rama: sale del tronco, dobla y termina en el nodo del evento. */}
              <span
                aria-hidden="true"
                className="absolute -top-2 left-[11px] h-[30px] w-[22px] rounded-bl-[12px] border-b-2 border-l-2 border-slate-200 dark:border-ink-black-600"
              />
              <span className={`absolute left-[33px] top-[12px] z-10 flex h-[22px] w-[22px] items-center justify-center rounded-full ring-4 ${ICONO[meta.tono]}`}>
                <Icon size={11} aria-hidden="true" />
              </span>
              <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-ink-black-700 dark:bg-ink-black-900/40">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-[13px] font-bold text-slate-900 dark:text-ink-black-50">{accion.titulo}</p>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${PILL[meta.tono]}`}>{meta.etiqueta}</span>
                  <time dateTime={accion.fecha} className="ml-auto shrink-0 text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                    {formatearFechaHoraCorta(accion.fecha)}
                  </time>
                </div>
                <p className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-ink-black-300">
                  {accion.usuario_nombre ?? "Sistema"}
                </p>
                {detalle}
              </div>
            </motion.li>
          );
        })}
      </ol>
      <p className="mt-2 border-t border-slate-100 pt-3 text-[11px] font-semibold text-slate-500 dark:border-ink-black-700 dark:text-slate-400">
        {acciones.length} evento{acciones.length !== 1 ? "s" : ""} · del más reciente al más antiguo
      </p>
    </div>
  );
}
