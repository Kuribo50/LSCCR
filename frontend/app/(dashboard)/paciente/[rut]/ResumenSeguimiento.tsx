'use client'

import { useMemo } from 'react'
import { FiAlertTriangle, FiBarChart2 } from 'react-icons/fi'
import {
  factoresNuevos, progresoIntentos, resumenAsistencia, resumenContactos, ultimosResultados, type EventoHistoria,
} from '@/lib/historia'
import type { Paciente } from '@/lib/types'
import { formatearFechaHoraCorta } from '@/lib/utils'
import Alerta from './Alerta'
import RecorridoTiempo from './RecorridoTiempo'

function fmtFecha(valor?: string | null) {
  if (!valor) return null
  const d = new Date(valor.length <= 10 ? `${valor}T00:00:00` : valor)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

/** Columnas del escritorio según cuántas cifras hay: solo se muestran las que tienen datos. */
const COLUMNAS: Record<number, string> = { 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4' }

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

/** Llamados sin respuesta frente al umbral que cambia el estado. */
function Intentos({ paciente }: { paciente: Paciente }) {
  const p = progresoIntentos(paciente)
  if (!p) return null
  const color = p.nivel === 'limite' ? 'd-progress-error' : p.nivel === 'aviso' ? 'd-progress-warning' : 'd-progress-info'
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-600 dark:text-ink-black-200">Sin respuesta</span>
        <span className="tabular-nums text-slate-500 dark:text-ink-black-300">
          {p.intentos} de {p.umbral}
        </span>
      </div>
      <progress className={`d-progress w-full ${color}`} value={p.intentos} max={p.umbral} aria-label={`${p.intentos} de ${p.umbral} llamados sin respuesta`} />
      {p.nivel !== 'ok' && (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
          <Alerta motivo="Cerca del umbral" size={13} />
          {p.nivel === 'limite' ? 'Llegó al umbral' : 'Un intento más cambia el estado'}
        </p>
      )}
    </div>
  )
}

/** Cifras (DaisyUI stats), recorrido en el tiempo y rachas del paciente, calculados con su historia. */
export default function ResumenSeguimiento({
  eventos, derivaciones,
}: { eventos: EventoHistoria[]; derivaciones: Paciente[] }) {
  const actual = derivaciones[0]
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
  const factores = factoresNuevos(actual?.riesgo_factores ?? [])
  const hayRachas = citas.length > 0 || llamados.length > 0
  const hayIntentos = progresoIntentos(actual) !== null
  // Un paciente en espera o rescate al que nunca se ha llamado es un problema, no un dato vacío.
  const sinLlamados = ['PENDIENTE', 'RESCATE'].includes(actual.estado) && totalContactos === 0 && !ultimoContacto

  // Solo se muestran las cifras que tienen algo que decir.
  const cifras = [
    totalContactos > 0 && (
      <div key="llamados" className="d-stat px-4 py-3">
        <div className="d-stat-title text-xs">Llamados</div>
        <div className="d-stat-value !text-2xl !font-bold tabular-nums">{totalContactos}</div>
        <div className="d-stat-desc text-xs">{contactos.sinRespuesta > 0 ? `${contactos.sinRespuesta} sin respuesta` : 'Todos contestaron'}</div>
      </div>
    ),
    asistencia.porcentaje !== null && (
      <div key="asistencia" className="d-stat px-4 py-3">
        <div className="d-stat-title text-xs">Asistencia</div>
        <div className="d-stat-value !text-2xl !font-bold tabular-nums">{asistencia.porcentaje}%</div>
        <div className="d-stat-desc">
          <progress
            className="d-progress d-progress-success w-full"
            value={asistencia.porcentaje}
            max={100}
            aria-label={`Asistió a ${asistencia.asistio} de ${asistencia.asistio + asistencia.noAsistio} citas`}
          />
        </div>
      </div>
    ),
    faltasTotales > 0 && (
      <div key="faltas" className="d-stat px-4 py-3">
        <div className="d-stat-title text-xs">Faltas</div>
        <div className={`d-stat-value !text-2xl !font-bold tabular-nums ${sinJustificar > 0 ? '!text-error' : ''}`}>{faltasTotales}</div>
        <div className="d-stat-desc text-xs">{sinJustificar > 0 ? `${sinJustificar} sin justificar` : 'Todas justificadas'}</div>
      </div>
    ),
    ultimoContacto && (
      <div key="ultimo" className="d-stat px-4 py-3">
        <div className="d-stat-title text-xs">Último llamado</div>
        <div className="d-stat-value !text-base !font-bold">{fmtFecha(ultimoContacto.fecha)}</div>
        <div className="d-stat-desc text-xs">{ultimoContacto.resultado_label}</div>
      </div>
    ),
  ].filter(Boolean)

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
        {sinLlamados && (
          <p className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200">
            <Alerta motivo="Sin llamados" size={14} />
            Aún no se le ha llamado
          </p>
        )}

        {cifras.length > 0 && (
          <div
            className={`d-stats !grid !grid-flow-row w-full ${cifras.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} ${COLUMNAS[cifras.length]} gap-px overflow-hidden border border-slate-100 bg-slate-200/70 shadow-none dark:border-ink-black-700 dark:bg-ink-black-700 [&>.d-stat]:min-w-0 [&>.d-stat]:!border-0 [&>.d-stat]:bg-slate-50 dark:[&>.d-stat]:bg-ink-black-900`}
          >
            {cifras}
          </div>
        )}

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

        <RecorridoTiempo eventos={eventos} actual={actual} />

        {(hayIntentos || hayRachas) && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Intentos paciente={actual} />
            {hayRachas && (
              <div className="space-y-2">
                <Racha titulo="Citas" items={citas} colorOk="bg-emerald-500" colorMal="bg-red-500" textoOk="Asistió" textoMal="No asistió" />
                <Racha titulo="Llamados" items={llamados} colorOk="bg-blue-500" colorMal="bg-slate-300 dark:bg-ink-black-500" textoOk="Contestó" textoMal="Sin respuesta" />
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
