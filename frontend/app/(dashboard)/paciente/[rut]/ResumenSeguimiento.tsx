'use client'

import { useMemo } from 'react'
import dynamic from 'next/dynamic'
import { FiAlertTriangle, FiBarChart2 } from 'react-icons/fi'
import {
  actividadPorMes, diasPorEstado, resumenAsistencia, resumenContactos, ultimosResultados, type EventoHistoria,
} from '@/lib/historia'
import type { Paciente } from '@/lib/types'
import { formatearFechaHoraCorta } from '@/lib/utils'

// Recharts se carga solo en el cliente para no inflar el primer render ni medir un contenedor sin tamaño.
const GraficosSeguimiento = dynamic(() => import('./GraficosSeguimiento'), {
  ssr: false,
  loading: () => <div className="h-[190px]" aria-hidden="true" />,
})

function fmtFecha(valor?: string | null) {
  if (!valor) return null
  const d = new Date(valor.length <= 10 ? `${valor}T00:00:00` : valor)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

/** Una fila de cuadritos con el resultado de las últimas citas o llamados: se ve el patrón de un vistazo. */
function Racha({
  titulo, items, colorOk, colorMal, textoOk, textoMal,
}: {
  titulo: string
  items: { ok: boolean; fecha: string }[]
  colorOk: string
  colorMal: string
  textoOk: string
  textoMal: string
}) {
  if (items.length === 0) return null
  return (
    <div className="flex items-center gap-3">
      <span className="w-14 shrink-0 text-xs font-semibold text-slate-600 dark:text-ink-black-200">{titulo}</span>
      <ul className="flex flex-wrap gap-1" aria-label={`Últimos resultados de ${titulo.toLowerCase()}`}>
        {items.map((r, i) => (
          <li
            key={`${r.fecha}-${i}`}
            title={`${formatearFechaHoraCorta(r.fecha)} · ${r.ok ? textoOk : textoMal}`}
            className={`h-4 w-4 rounded-[5px] ${r.ok ? colorOk : colorMal}`}
          >
            <span className="sr-only">{r.ok ? textoOk : textoMal}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Cifras (DaisyUI stats), rachas y gráficos del seguimiento del paciente, calculados con su historia. */
export default function ResumenSeguimiento({
  eventos, derivaciones,
}: { eventos: EventoHistoria[]; derivaciones: Paciente[] }) {
  const actual = derivaciones[0]
  const actividad = useMemo(() => actividadPorMes(eventos), [eventos])
  const estados = useMemo(() => diasPorEstado(eventos, actual?.id ?? 0, new Date()), [eventos, actual?.id])
  const contactos = useMemo(() => resumenContactos(eventos), [eventos])
  const asistencia = useMemo(() => resumenAsistencia(eventos), [eventos])
  const citas = useMemo(() => ultimosResultados(eventos, 'CITAS', 14), [eventos])
  const llamados = useMemo(() => ultimosResultados(eventos, 'LLAMADOS', 14), [eventos])
  const faltasTotales = useMemo(
    () => eventos.filter((e) => e.tipo === 'INASISTENCIA' || e.tipo === 'AGENDA_NO_ASISTIO').length,
    [eventos],
  )
  const sinJustificar = derivaciones.reduce((s, d) => s + (d.n_inasistencias ?? 0), 0)
  const totalContactos = contactos.confirmados + contactos.sinRespuesta
  const ultimoContacto = actual?.ultimo_llamado
  const factores = actual?.riesgo_factores ?? []

  return (
    <section
      aria-label="Seguimiento"
      className="rounded-xl border border-slate-200 bg-white dark:border-ink-black-600 dark:bg-ink-black-800"
    >
      <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-[13px] font-bold text-slate-900 dark:border-ink-black-700 dark:text-ink-black-50">
        <FiBarChart2 size={15} className="text-blue-600 dark:text-blue-300" aria-hidden="true" />
        Seguimiento
      </h2>

      <div className="space-y-4 p-4">
        <div className="d-stats !grid !grid-flow-row w-full grid-cols-2 gap-px overflow-hidden border border-slate-100 bg-slate-200/70 shadow-none dark:border-ink-black-700 dark:bg-ink-black-700 sm:grid-cols-4 [&>.d-stat]:min-w-0 [&>.d-stat]:!border-0 [&>.d-stat]:bg-slate-50 dark:[&>.d-stat]:bg-ink-black-900">
          <div className="d-stat px-4 py-3">
            <div className="d-stat-title text-xs">Llamados</div>
            <div className="d-stat-value !text-2xl !font-bold tabular-nums">{totalContactos}</div>
            <div className="d-stat-desc text-xs">{totalContactos === 0 ? '—' : `${contactos.sinRespuesta} sin respuesta`}</div>
          </div>

          <div className="d-stat px-4 py-3">
            <div className="d-stat-title text-xs">Asistencia</div>
            <div className="d-stat-value !text-2xl !font-bold tabular-nums">
              {asistencia.porcentaje === null ? '—' : `${asistencia.porcentaje}%`}
            </div>
            <div className="d-stat-desc">
              {asistencia.porcentaje === null ? (
                <span className="text-xs">—</span>
              ) : (
                <progress
                  className="d-progress d-progress-success w-full"
                  value={asistencia.porcentaje}
                  max={100}
                  aria-label={`Asistió a ${asistencia.asistio} de ${asistencia.asistio + asistencia.noAsistio} citas`}
                />
              )}
            </div>
          </div>

          <div className="d-stat px-4 py-3">
            <div className="d-stat-title text-xs">Faltas</div>
            <div className={`d-stat-value !text-2xl !font-bold tabular-nums ${sinJustificar > 0 ? '!text-error' : ''}`}>
              {faltasTotales}
            </div>
            <div className="d-stat-desc text-xs">{sinJustificar > 0 ? `${sinJustificar} sin justificar` : '—'}</div>
          </div>

          <div className="d-stat px-4 py-3">
            <div className="d-stat-title text-xs">Último llamado</div>
            <div className="d-stat-value !text-base !font-bold">{ultimoContacto ? fmtFecha(ultimoContacto.fecha) : 'Nunca'}</div>
            <div className="d-stat-desc text-xs">{ultimoContacto ? ultimoContacto.resultado_label : '—'}</div>
          </div>
        </div>

        {factores.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <FiAlertTriangle size={14} className="text-amber-500" aria-label="Riesgo de abandono" />
            {factores.map((f) => (
              <span key={f} className="d-badge d-badge-outline h-auto px-2 py-0.5 text-[11px]">
                {f}
              </span>
            ))}
          </div>
        )}

        {(citas.length > 0 || llamados.length > 0) && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Racha titulo="Citas" items={citas} colorOk="bg-emerald-500" colorMal="bg-red-500" textoOk="Asistió" textoMal="No asistió" />
            <Racha titulo="Llamados" items={llamados} colorOk="bg-blue-500" colorMal="bg-slate-300 dark:bg-ink-black-500" textoOk="Contestó" textoMal="Sin respuesta" />
          </div>
        )}

        <GraficosSeguimiento actividad={actividad} estados={estados} />
      </div>
    </section>
  )
}
