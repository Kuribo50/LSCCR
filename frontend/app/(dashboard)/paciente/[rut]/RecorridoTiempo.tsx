'use client'

import { useMemo } from 'react'
import { fechaLocalMs, recorrido, type EventoHistoria, type TipoHito } from '@/lib/historia'
import type { Paciente } from '@/lib/types'
import { formatearFechaHoraCorta } from '@/lib/utils'

const DIA_MS = 24 * 60 * 60 * 1000

/** Forma y color de cada hito: la forma distingue llamados (círculo) de citas (cuadrado) y el color el resultado. */
const MARCA: Record<TipoHito, { clase: string; texto: string }> = {
  llamado_ok: { clase: 'rounded-full bg-blue-500', texto: 'Contestó' },
  llamado_no: { clase: 'rounded-full border-2 border-slate-400 bg-white dark:border-ink-black-300 dark:bg-ink-black-800', texto: 'Sin respuesta' },
  cita_ok: { clase: 'rounded-[3px] bg-emerald-600', texto: 'Asistió' },
  falta: { clase: 'rounded-[3px] bg-red-500', texto: 'No asistió' },
}

function fmt(ms: number) {
  return new Date(ms).toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

/**
 * Línea de tiempo de la derivación: del día en que lo derivaron hasta hoy (o su egreso), con cada llamado,
 * cita y falta en su fecha. El tramo ámbar es la espera y el verde, desde que ingresó.
 */
export default function RecorridoTiempo({ eventos, actual }: { eventos: EventoHistoria[]; actual: Paciente }) {
  const r = useMemo(
    () => recorrido(eventos, actual, new Date()),
    [eventos, actual],
  )
  const dias = Math.max(0, Math.round((r.fin - r.inicio) / DIA_MS))
  const cerrado = Boolean(actual.fecha_egreso)
  const ingreso = r.ingresoPos
  // Los extremos alinean su etiqueta hacia adentro para no salirse de la tarjeta.
  const alineacionIngreso = ingreso === null ? '' : ingreso < 0.12 ? '' : ingreso > 0.88 ? '-translate-x-full' : '-translate-x-1/2'

  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="text-xs font-semibold text-slate-600 dark:text-ink-black-200">
          Recorrido <span className="font-normal text-slate-500 dark:text-ink-black-300">· {dias} días</span>
        </span>
        <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-ink-black-300" aria-label="Leyenda">
          {(Object.keys(MARCA) as TipoHito[]).map((t) => (
            <li key={t} className="inline-flex items-center gap-1">
              <span className={`h-2.5 w-2.5 ${MARCA[t].clase}`} aria-hidden="true" />
              {MARCA[t].texto}
            </li>
          ))}
        </ul>
      </figcaption>

      <div className="px-2">
        <div
          className="relative h-12"
          role="img"
          aria-label={`Recorrido de ${dias} días con ${r.hitos.length} llamados, citas y faltas`}
        >
          {ingreso !== null && (
            <span
              className={`absolute top-0 whitespace-nowrap text-[11px] text-emerald-700 dark:text-emerald-300 ${alineacionIngreso}`}
              style={{ left: `${ingreso * 100}%` }}
            >
              Ingreso {fmt(fechaLocalMs(actual.fecha_ingreso as string))}
            </span>
          )}
          <div className="absolute inset-x-0 top-[34px] h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-slate-200 dark:bg-ink-black-600">
            <div className="absolute inset-y-0 left-0 bg-amber-300 dark:bg-amber-400/70" style={{ width: `${(ingreso ?? 1) * 100}%` }} />
            {ingreso !== null && (
              <div className="absolute inset-y-0 right-0 bg-emerald-400 dark:bg-emerald-500/80" style={{ left: `${ingreso * 100}%` }} />
            )}
          </div>
          {ingreso !== null && (
            <span
              className="absolute top-[22px] h-6 w-0.5 -translate-x-1/2 rounded bg-emerald-700 dark:bg-emerald-300"
              style={{ left: `${ingreso * 100}%` }}
              aria-hidden="true"
            />
          )}
          {r.hitos.map((h, i) => (
            <span
              key={`${h.fecha}-${i}`}
              title={`${MARCA[h.tipo].texto} · ${formatearFechaHoraCorta(h.fecha)}`}
              className={`absolute top-[34px] h-3 w-3 -translate-x-1/2 -translate-y-1/2 ring-2 ring-white dark:ring-ink-black-800 ${MARCA[h.tipo].clase}`}
              style={{ left: `${h.pos * 100}%` }}
            />
          ))}
        </div>
        <div className="-mt-1 flex justify-between text-[11px] text-slate-500 dark:text-ink-black-300">
          <span>Derivación {fmt(r.inicio)}</span>
          <span>{cerrado ? `Egreso ${fmt(r.fin)}` : 'Hoy'}</span>
        </div>
      </div>
    </figure>
  )
}
