'use client'

import { useMemo } from 'react'
import dynamic from 'next/dynamic'
import { FiBarChart2 } from 'react-icons/fi'
import { actividadPorMes, resumenAsistencia, resumenContactos, type EventoHistoria } from '@/lib/historia'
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
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

/** Tarjeta de cifras (DaisyUI stats) y gráficos del seguimiento del paciente, calculados con su historia. */
export default function ResumenSeguimiento({
  eventos, derivaciones,
}: { eventos: EventoHistoria[]; derivaciones: Paciente[] }) {
  const actual = derivaciones[0]
  const actividad = useMemo(() => actividadPorMes(eventos), [eventos])
  const contactos = useMemo(() => resumenContactos(eventos), [eventos])
  const asistencia = useMemo(() => resumenAsistencia(eventos), [eventos])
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
      aria-label="Seguimiento en cifras"
      className="rounded-xl border border-slate-200 bg-white dark:border-ink-black-600 dark:bg-ink-black-800"
    >
      <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-[13px] font-bold text-slate-900 dark:border-ink-black-700 dark:text-ink-black-50">
        <FiBarChart2 size={15} className="text-blue-600 dark:text-blue-300" aria-hidden="true" />
        Seguimiento en cifras
      </h2>

      <div className="space-y-4 p-4">
        <div className="d-stats d-stats-vertical w-full border border-slate-100 bg-slate-50/70 shadow-none dark:border-ink-black-700 dark:bg-ink-black-900/40 sm:d-stats-horizontal">
          <div className="d-stat px-4 py-3">
            <div className="d-stat-title text-xs">Contactos</div>
            <div className="d-stat-value !text-2xl !font-bold tabular-nums">{totalContactos}</div>
            <div className="d-stat-desc text-xs">
              {totalContactos === 0
                ? 'Sin llamados registrados'
                : `${contactos.confirmados} confirmados · ${contactos.sinRespuesta} sin respuesta`}
            </div>
          </div>

          <div className="d-stat px-4 py-3">
            <div className="d-stat-title text-xs">Asistencia a citas</div>
            <div className="d-stat-value !text-2xl !font-bold tabular-nums">
              {asistencia.porcentaje === null ? '—' : `${asistencia.porcentaje}%`}
            </div>
            <div className="d-stat-desc">
              {asistencia.porcentaje === null ? (
                <span className="text-xs">Aún sin citas cerradas</span>
              ) : (
                <>
                  <progress
                    className="d-progress d-progress-success mb-1 w-full"
                    value={asistencia.porcentaje}
                    max={100}
                    aria-label="Porcentaje de citas a las que asistió"
                  />
                  <span className="text-xs">
                    {asistencia.asistio} de {asistencia.asistio + asistencia.noAsistio} citas
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="d-stat px-4 py-3">
            <div className="d-stat-title text-xs">Faltas</div>
            <div className="d-stat-value !text-2xl !font-bold tabular-nums">{faltasTotales}</div>
            <div className="d-stat-desc text-xs">
              {faltasTotales === 0 ? 'Sin inasistencias' : `${sinJustificar} sin justificar`}
              {actual?.fecha_ultima_inasistencia ? ` · última ${fmtFecha(actual.fecha_ultima_inasistencia)}` : ''}
            </div>
          </div>

          <div className="d-stat px-4 py-3">
            <div className="d-stat-title text-xs">Último contacto</div>
            <div className="d-stat-value !text-base !font-bold">
              {ultimoContacto ? formatearFechaHoraCorta(ultimoContacto.fecha) : 'Nunca'}
            </div>
            <div className="d-stat-desc text-xs">
              {ultimoContacto ? ultimoContacto.resultado_label : `${derivaciones.length} derivación${derivaciones.length === 1 ? '' : 'es'}`}
            </div>
          </div>
        </div>

        {factores.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-500 dark:text-ink-black-300">Riesgo de abandono por:</span>
            {factores.map((f) => (
              <span key={f} className="d-badge d-badge-outline h-auto px-2 py-0.5 text-[11px] font-medium">
                {f}
              </span>
            ))}
          </div>
        )}

        {actividad.length > 0 ? (
          <GraficosSeguimiento actividad={actividad} />
        ) : (
          <p className="rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500 dark:border-ink-black-600 dark:text-ink-black-400">
            Aún no hay movimientos para graficar.
          </p>
        )}
      </div>
    </section>
  )
}
