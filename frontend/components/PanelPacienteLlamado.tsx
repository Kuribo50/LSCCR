"use client";

import { FiPhone } from "react-icons/fi";
import type { LlamadoPaciente, Paciente } from "@/lib/types";
import { CATEGORIA_LABELS, PRIORIDAD_LABELS } from "@/lib/types";
import { useAPI } from "@/lib/swr";
import { META_RESULTADO } from "@/lib/llamados";
import { formatearFechaHoraCorta } from "@/lib/utils";
import { TONO_CATEGORIA } from "./AgendaGrid";
import BotonCopiar from "./BotonCopiar";

/** Panel lateral de las ventanas de llamados: datos del paciente, teléfonos y últimos llamados. */
export default function PanelPacienteLlamado({ paciente }: { paciente: Paciente }) {
  const { data: historial } = useAPI<{ llamados: LlamadoPaciente[] }>(`/pacientes/${paciente.id}/historial-completo/`);
  const llamados = (historial?.llamados ?? []).slice(0, 5);
  const tono = TONO_CATEGORIA[paciente.categoria];
  const categoria = paciente.categoria_label ?? CATEGORIA_LABELS[paciente.categoria] ?? "Sin categoría";
  const profesional = paciente.responsable_nombre || paciente.kine_asignado_nombre || "Sin asignar";
  const telefonos = [
    { label: "Principal", valor: paciente.telefono },
    { label: "Recados", valor: paciente.telefono_recados },
  ].filter((t) => t.valor?.trim());

  return (
    <aside className="space-y-4 border-t border-slate-200 bg-slate-50 px-5 py-5 dark:border-ink-black-600 dark:bg-ink-black-900 md:border-l md:border-t-0">
      <div>
        <p className="text-xs font-bold text-slate-500 dark:text-ink-black-300">Paciente</p>
        <dl className="mt-2 space-y-2 text-[13px]">
          <div className="flex items-center justify-between gap-3">
            <dt className="font-medium text-slate-500">Categoría</dt>
            <dd className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-bold text-slate-800 dark:text-ink-black-100 ${tono?.bg ?? ""} ${tono?.border ?? ""}`}>
              <span className={`h-2 w-2 rounded-full ${tono?.dot ?? "bg-slate-400"}`} aria-hidden="true" />
              {categoria}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="font-medium text-slate-500">Prioridad</dt>
            <dd className="font-bold text-slate-950 dark:text-white">{PRIORIDAD_LABELS[paciente.prioridad] ?? paciente.prioridad}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="font-medium text-slate-500">En lista</dt>
            <dd className="font-bold tabular-nums text-slate-950 dark:text-white">{paciente.dias_en_lista ?? 0} días</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="font-medium text-slate-500">Profesional</dt>
            <dd className="truncate font-bold text-slate-950 dark:text-white">{profesional}</dd>
          </div>
        </dl>
      </div>

      <div className="border-t border-slate-200 pt-4 dark:border-ink-black-600">
        <p className="text-xs font-bold text-slate-500 dark:text-ink-black-300">Teléfonos</p>
        {telefonos.length > 0 ? (
          <ul className="mt-2 space-y-1.5">
            {telefonos.map((t) => (
              <li key={t.label} className="flex items-center justify-between gap-2 text-[13px]">
                <span className="inline-flex items-center gap-1.5 font-bold tabular-nums text-slate-950 dark:text-white">
                  <FiPhone size={12} aria-hidden="true" className="text-slate-400" />
                  {t.valor}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                  {t.label}
                  <BotonCopiar texto={t.valor} etiqueta={`teléfono ${t.label.toLowerCase()}`} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-300">Sin teléfono registrado.</p>
        )}
      </div>

      <div className="border-t border-slate-200 pt-4 dark:border-ink-black-600">
        <p className="text-xs font-bold text-slate-500 dark:text-ink-black-300">Llamados anteriores</p>
        {llamados.length === 0 ? (
          <p className="mt-2 text-xs font-medium text-slate-500">Todavía no se le ha llamado.</p>
        ) : (
          <ul className="mt-2 max-h-[170px] space-y-1 overflow-y-auto">
            {llamados.map((ll) => (
              <li key={ll.id} className="flex items-baseline gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-700 dark:text-ink-black-200">
                <span className="shrink-0 font-semibold tabular-nums text-slate-500">{formatearFechaHoraCorta(ll.fecha)}</span>
                <span className="min-w-0 truncate font-bold">{META_RESULTADO[ll.resultado]?.corto ?? ll.resultado_label}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
