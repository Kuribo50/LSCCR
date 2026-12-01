'use client'

import {
  Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import type { ActividadMes } from '@/lib/historia'
import { ESTADO_LABELS, type Estado } from '@/lib/types'

/** Color de cada serie del gráfico mensual; los mismos en la leyenda. */
export const COLOR_SERIE = { Llamados: '#3B82F6', Faltas: '#EF4444', Agenda: '#8B5CF6' } as const
const SERIES = Object.keys(COLOR_SERIE) as (keyof typeof COLOR_SERIE)[]

/** Color de cada estado en el gráfico de tiempo (los mismos de las insignias de estado). */
const COLOR_ESTADO: Record<string, string> = {
  PENDIENTE: '#F59E0B',
  INGRESADO: '#10B981',
  RESCATE: '#F97316',
  ABANDONO: '#EF4444',
  ALTA_MEDICA: '#8B5CF6',
  EGRESO_VOLUNTARIO: '#64748B',
  EGRESO_ADMINISTRATIVO: '#94A3B8',
  DERIVADO: '#3B82F6',
}

const TICK = { fontSize: 11, fill: '#6B7179' }
const TOOLTIP = { fontSize: 12, borderRadius: 10, border: '1px solid #E1E4E8' }

/**
 * Dos gráficos para decidir: cuántos llamados, faltas y citas hubo cada mes (¿se está atendiendo o se enfría?)
 * y cuántos días pasó el paciente en cada estado (¿dónde se queda esperando?). Solo en el cliente.
 */
export default function GraficosSeguimiento({
  actividad, estados,
}: { actividad: ActividadMes[]; estados: { estado: string; dias: number }[] }) {
  const barras = estados.map((e) => ({
    estado: e.estado,
    nombre: ESTADO_LABELS[e.estado as Estado] ?? e.estado,
    dias: e.dias,
  }))

  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
      <figure className="min-w-0">
        <figcaption className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-slate-600 dark:text-ink-black-200">
          Por mes
          <span className="flex items-center gap-2.5 font-normal text-slate-500 dark:text-ink-black-300">
            {SERIES.map((s) => (
              <span key={s} className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: COLOR_SERIE[s] }} aria-hidden="true" />
                {s}
              </span>
            ))}
          </span>
        </figcaption>
        <div className="h-[170px]" role="img" aria-label="Gráfico de barras: llamados, faltas y citas por mes">
          {actividad.length === 0 ? (
            <p className="flex h-full items-center justify-center text-xs text-slate-400">Sin datos</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={actividad} margin={{ top: 4, right: 4, bottom: 0, left: -24 }}>
                <CartesianGrid vertical={false} stroke="#E1E4E8" strokeDasharray="3 3" />
                <XAxis dataKey="mes" tick={TICK} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tick={TICK} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: 'rgba(100,116,139,0.08)' }} contentStyle={TOOLTIP} />
                {SERIES.map((s, i) => (
                  <Bar
                    key={s}
                    dataKey={s}
                    stackId="mes"
                    fill={COLOR_SERIE[s]}
                    radius={i === SERIES.length - 1 ? [4, 4, 0, 0] : 0}
                    maxBarSize={34}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </figure>

      <figure className="min-w-0">
        <figcaption className="mb-2 text-xs font-semibold text-slate-600 dark:text-ink-black-200">Días en cada estado</figcaption>
        <div className="h-[170px]" role="img" aria-label="Gráfico de barras: días que estuvo en cada estado">
          {barras.length === 0 ? (
            <p className="flex h-full items-center justify-center text-xs text-slate-400">Sin cambios de estado</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barras} layout="vertical" margin={{ top: 4, right: 34, bottom: 0, left: 0 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="nombre" width={78} tick={TICK} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: 'rgba(100,116,139,0.08)' }} contentStyle={TOOLTIP} formatter={(v) => [`${v} días`, 'Tiempo']} />
                <Bar dataKey="dias" radius={[0, 4, 4, 0]} maxBarSize={22}>
                  {barras.map((b) => (
                    <Cell key={b.estado} fill={COLOR_ESTADO[b.estado] ?? '#94A3B8'} />
                  ))}
                  <LabelList dataKey="dias" position="right" formatter={(v) => `${v} d`} style={{ fontSize: 11, fill: '#6B7179' }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </figure>
    </div>
  )
}
