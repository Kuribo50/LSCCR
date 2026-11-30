// frontend/app/(dashboard)/paciente/[rut]/FichaGraficos.tsx
'use client'

import { useReducedMotion } from 'framer-motion'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

export interface FichaGraficosData {
  /** Derivaciones por estado (donut). */
  estados: { nombre: string; total: number; color: string }[]
  /** Inasistencias vs intentos de contacto por derivación (barras). */
  contacto: { nombre: string; Inasistencias: number; Intentos: number }[]
  /** Días en lista por derivación (barra horizontal). */
  dias: { nombre: string; dias: number; color: string }[]
  /** Movimientos registrados por mes (área temporal). */
  movimientos: { mes: string; total: number }[]
}

function TooltipCaja({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: Array<{ name?: string; value?: number; color?: string; payload?: { color?: string } }>
  label?: string
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-lg bg-[var(--bg-card)] px-3 py-2 text-xs shadow-lg">
      {label && <p className="mb-1 font-bold text-[color:var(--text-primary)]">{label}</p>}
      {payload.map((item) => (
        <p key={item.name} className="flex items-center gap-2 font-semibold text-[color:var(--text-secondary)]">
          <span className="h-2 w-2 rounded-full" style={{ background: item.color ?? item.payload?.color }} aria-hidden="true" />
          {item.name}: <span className="font-bold tabular-nums text-[color:var(--text-primary)]">{item.value}</span>
        </p>
      ))}
    </div>
  )
}

/** Encabezado de cada mini-gráfico; sin bordes, solo fondo sutil. */
function PanelGrafico({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-[var(--bg-elevated)] p-3">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">{titulo}</p>
      {children}
    </div>
  )
}

export default function FichaGraficos({ data }: { data: FichaGraficosData }) {
  const animar = !useReducedMotion()
  const eje = { fontSize: 11, fill: 'var(--text-muted)', fontWeight: 600 }
  const totalEstados = data.estados.reduce((s, e) => s + e.total, 0)
  const hayContacto = data.contacto.some((c) => c.Inasistencias > 0 || c.Intentos > 0)
  const hayDias = data.dias.some((d) => d.dias > 0)
  const hayMov = data.movimientos.some((m) => m.total > 0)

  const vacio = (
    <div className="flex h-[180px] items-center justify-center rounded-xl bg-[var(--bg-card)] text-xs font-semibold text-[color:var(--text-muted)]">
      Sin datos para mostrar
    </div>
  )

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <PanelGrafico titulo="Derivaciones por estado">
        {totalEstados === 0 ? vacio : (
          <div className="h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.estados}
                  dataKey="total"
                  nameKey="nombre"
                  innerRadius={48}
                  outerRadius={72}
                  paddingAngle={2}
                  isAnimationActive={animar}
                >
                  {data.estados.map((e) => (
                    <Cell key={e.nombre} fill={e.color} stroke="var(--bg-card)" strokeWidth={2} />
                  ))}
                </Pie>
                <Tooltip content={<TooltipCaja />} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 11, color: 'var(--text-muted)' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        )}
      </PanelGrafico>

      <PanelGrafico titulo="Inasistencias vs. intentos">
        {!hayContacto ? vacio : (
          <div className="h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.contacto} margin={{ top: 8, right: 4, bottom: 0, left: -20 }}>
                <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
                <XAxis dataKey="nombre" tick={eje} axisLine={false} tickLine={false} interval={0} />
                <YAxis tick={eje} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip content={<TooltipCaja />} cursor={{ fill: 'rgba(148,163,184,0.12)' }} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 11, color: 'var(--text-muted)' }} />
                <Bar dataKey="Inasistencias" fill="#EF4444" radius={[4, 4, 0, 0]} isAnimationActive={animar} />
                <Bar dataKey="Intentos" fill="#F59E0B" radius={[4, 4, 0, 0]} isAnimationActive={animar} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </PanelGrafico>

      <PanelGrafico titulo="Días en lista por derivación">
        {!hayDias ? vacio : (
          <div className="h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                layout="vertical"
                data={data.dias}
                margin={{ top: 4, right: 12, bottom: 0, left: 8 }}
              >
                <CartesianGrid horizontal={false} stroke="var(--border-subtle)" />
                <XAxis type="number" tick={eje} axisLine={false} tickLine={false} allowDecimals={false} />
                <YAxis type="category" dataKey="nombre" tick={eje} axisLine={false} tickLine={false} width={64} />
                <Tooltip content={<TooltipCaja />} cursor={{ fill: 'rgba(148,163,184,0.12)' }} />
                <Bar dataKey="dias" name="Días" radius={[0, 4, 4, 0]} isAnimationActive={animar}>
                  {data.dias.map((d) => (
                    <Cell key={d.nombre} fill={d.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </PanelGrafico>

      <PanelGrafico titulo="Movimientos por mes">
        {!hayMov ? vacio : (
          <div className="h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.movimientos} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
                <defs>
                  <linearGradient id="gradMov" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.5} />
                    <stop offset="100%" stopColor="var(--brand)" stopOpacity={0.04} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
                <XAxis dataKey="mes" tick={eje} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                <YAxis tick={eje} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip content={<TooltipCaja />} cursor={{ stroke: 'var(--border-default)' }} />
                <Area
                  type="monotone"
                  dataKey="total"
                  name="Movimientos"
                  stroke="var(--brand)"
                  strokeWidth={2}
                  fill="url(#gradMov)"
                  isAnimationActive={animar}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </PanelGrafico>
    </div>
  )
}
