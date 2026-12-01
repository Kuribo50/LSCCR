'use client'

import { useSyncExternalStore } from 'react'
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

/** Colores de ejes, cuadrícula y tooltip según el tema: recharts pinta SVG y no lee las variables CSS. */
const PALETA = {
  claro: { eje: '#6B7179', rejilla: '#E1E4E8', fondo: '#FFFFFF', texto: '#16181B', borde: '#E1E4E8', cursor: 'rgba(100,116,139,0.08)' },
  oscuro: { eje: '#A2A8B0', rejilla: '#3A3F45', fondo: '#1C1F23', texto: '#F2F3F5', borde: '#3A3F45', cursor: 'rgba(148,163,184,0.12)' },
}

function suscribirTema(avisar: () => void) {
  const observador = new MutationObserver(avisar)
  observador.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  return () => observador.disconnect()
}

/** true cuando la app está en modo oscuro (la clase `dark` de <html>). */
function useModoOscuro() {
  return useSyncExternalStore(
    suscribirTema,
    () => document.documentElement.classList.contains('dark'),
    () => false,
  )
}

/**
 * Dos gráficos para decidir: cuántos llamados, faltas y citas hubo cada mes (¿se está atendiendo o se enfría?)
 * y cuántos días pasó el paciente en cada estado (¿dónde se queda esperando?). Solo en el cliente.
 */
export default function GraficosSeguimiento({
  actividad, estados,
}: { actividad: ActividadMes[]; estados: { estado: string; dias: number }[] }) {
  const c = PALETA[useModoOscuro() ? 'oscuro' : 'claro']
  const tick = { fontSize: 11, fill: c.eje }
  const tooltip = {
    fontSize: 12, borderRadius: 10, border: `1px solid ${c.borde}`, backgroundColor: c.fondo, color: c.texto,
  }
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
                <CartesianGrid vertical={false} stroke={c.rejilla} strokeDasharray="3 3" />
                <XAxis dataKey="mes" tick={tick} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tick={tick} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: c.cursor }} contentStyle={tooltip} itemStyle={{ color: c.texto }} />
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
                <YAxis type="category" dataKey="nombre" width={78} tick={tick} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: c.cursor }} contentStyle={tooltip} itemStyle={{ color: c.texto }} formatter={(v) => [`${v} días`, 'Tiempo']} />
                <Bar dataKey="dias" radius={[0, 4, 4, 0]} maxBarSize={22}>
                  {barras.map((b) => (
                    <Cell key={b.estado} fill={COLOR_ESTADO[b.estado] ?? '#94A3B8'} />
                  ))}
                  <LabelList dataKey="dias" position="right" formatter={(v) => `${v} d`} style={{ fontSize: 11, fill: c.eje }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </figure>
    </div>
  )
}
