'use client'

import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { ActividadMes } from '@/lib/historia'

/** Un color por tipo de hecho; los mismos en las barras, el anillo y la leyenda. */
export const COLOR_TIPO = {
  Llamados: '#3B82F6',
  Faltas: '#EF4444',
  Agenda: '#8B5CF6',
  Estados: '#10B981',
  Notas: '#F59E0B',
} as const

const TIPOS = Object.keys(COLOR_TIPO) as (keyof typeof COLOR_TIPO)[]

const TICK = { fontSize: 11, fill: '#6B7179' }

/** Gráficos de la ficha: hechos por mes (barras apiladas) y reparto por tipo (anillo). Se cargan solo en el cliente. */
export default function GraficosSeguimiento({ actividad }: { actividad: ActividadMes[] }) {
  const totales = TIPOS.map((t) => ({ nombre: t, total: actividad.reduce((s, m) => s + m[t], 0) })).filter((d) => d.total > 0)
  const suma = totales.reduce((s, d) => s + d.total, 0)

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <figure className="min-w-0">
        <figcaption className="mb-2 text-xs font-semibold text-slate-600 dark:text-ink-black-200">Hechos por mes</figcaption>
        <div className="h-[190px]" role="img" aria-label="Gráfico de barras: hechos por mes y por tipo">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={actividad} margin={{ top: 4, right: 4, bottom: 0, left: -22 }}>
              <CartesianGrid vertical={false} stroke="#E1E4E8" strokeDasharray="3 3" />
              <XAxis dataKey="mes" tick={TICK} tickLine={false} axisLine={false} />
              <YAxis allowDecimals={false} tick={TICK} tickLine={false} axisLine={false} />
              <Tooltip
                cursor={{ fill: 'rgba(100,116,139,0.08)' }}
                contentStyle={{ fontSize: 12, borderRadius: 10, border: '1px solid #E1E4E8' }}
              />
              {TIPOS.map((t, i) => (
                <Bar
                  key={t}
                  dataKey={t}
                  stackId="hechos"
                  fill={COLOR_TIPO[t]}
                  radius={i === TIPOS.length - 1 ? [4, 4, 0, 0] : 0}
                  maxBarSize={36}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </figure>

      <figure className="min-w-0">
        <figcaption className="mb-2 text-xs font-semibold text-slate-600 dark:text-ink-black-200">Qué ha pasado</figcaption>
        <div className="flex items-center gap-3">
          <div className="h-[150px] w-[150px] shrink-0" role="img" aria-label="Gráfico de anillo: reparto de hechos por tipo">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={totales} dataKey="total" nameKey="nombre" innerRadius={44} outerRadius={68} paddingAngle={2} stroke="none">
                  {totales.map((d) => (
                    <Cell key={d.nombre} fill={COLOR_TIPO[d.nombre]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 10, border: '1px solid #E1E4E8' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="min-w-0 flex-1 space-y-1.5 text-xs">
            {totales.map((d) => (
              <li key={d.nombre} className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: COLOR_TIPO[d.nombre] }} aria-hidden="true" />
                <span className="text-slate-600 dark:text-ink-black-200">{d.nombre}</span>
                <span className="ml-auto tabular-nums text-slate-500 dark:text-ink-black-300">
                  {d.total} · {Math.round((d.total / suma) * 100)}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      </figure>
    </div>
  )
}
