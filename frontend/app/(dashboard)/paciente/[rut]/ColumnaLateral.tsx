'use client'

import Link from 'next/link'
import { FiFileText, FiUser, FiUsers } from 'react-icons/fi'
import { BsPinFill } from 'react-icons/bs'
import type { GrupoPacientes, ObservacionPaciente, Paciente, PerfilPaciente } from '@/lib/types'
import { CATEGORIA_LABELS } from '@/lib/types'
import SectorBadge from '@/components/SectorBadge'

function fmtFecha(valor?: string | null) {
  if (!valor) return null
  const d = new Date(valor.length <= 10 ? `${valor}T00:00:00` : valor)
  return Number.isNaN(d.getTime()) ? valor : d.toLocaleDateString('es-CL')
}

/** Tarjeta separada con su título, como las secciones de la vista rápida. */
function Tarjeta({ titulo, icono, children }: { titulo: string; icono: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-ink-black-600 dark:bg-ink-black-800">
      <h2 className="mb-3 flex items-center gap-2 text-[13px] font-extrabold text-slate-900 dark:text-ink-black-50">
        <span className="text-blue-600 dark:text-blue-300" aria-hidden="true">{icono}</span>
        {titulo}
      </h2>
      {children}
    </section>
  )
}

function Datos({ children }: { children: React.ReactNode }) {
  return <dl className="grid grid-cols-2 gap-x-4 gap-y-3">{children}</dl>
}

/** Etiqueta pequeña arriba y valor debajo, igual que en la vista rápida. */
function Dato({ etiqueta, valor, full, children }: { etiqueta: string; valor?: string | null; full?: boolean; children?: React.ReactNode }) {
  const vacio = !valor && !children
  return (
    <div className={`min-w-0 ${full ? 'col-span-2' : ''}`}>
      <dt className="text-[11px] font-semibold text-slate-500 dark:text-ink-black-300">{etiqueta}</dt>
      <dd
        className={`mt-0.5 break-words text-[13px] font-semibold leading-snug ${
          vacio ? 'text-slate-400 dark:text-ink-black-400' : 'text-slate-900 dark:text-ink-black-50'
        }`}
      >
        {vacio ? 'Sin dato' : (children ?? valor)}
      </dd>
    </div>
  )
}

export default function ColumnaLateral({
  perfil, actual, notasFijadas, grupos,
}: {
  perfil: PerfilPaciente
  actual: Paciente
  notasFijadas: ObservacionPaciente[]
  grupos: GrupoPacientes[]
}) {
  return (
    <aside className="custom-scrollbar space-y-4 lg:overflow-y-auto" aria-label="Datos del paciente">
      <Tarjeta titulo="Datos del paciente" icono={<FiUser size={15} />}>
        <Datos>
          <Dato etiqueta="Teléfono" valor={actual.telefono} />
          <Dato etiqueta="Recados" valor={actual.telefono_recados} />
          <Dato etiqueta="Email" valor={actual.email} full />
          <Dato etiqueta="Sector CESFAM">{perfil.sector_cesfam ? <SectorBadge sector={perfil.sector_cesfam} /> : null}</Dato>
          <Dato etiqueta="Sector territorial" valor={perfil.sector_oficial} />
          <Dato etiqueta="Percápita desde" valor={perfil.percapita_desde ? fmtFecha(perfil.percapita_desde) : null} />
          {perfil.mayor_60 && <Dato etiqueta="Mayor de 60" valor="Sí" />}
        </Datos>
      </Tarjeta>

      <Tarjeta titulo="Derivación actual" icono={<FiFileText size={15} />}>
        <Datos>
          <Dato etiqueta="Diagnóstico médico" valor={actual.diagnostico} full />
          <Dato etiqueta="Código" valor={actual.id_ccr} />
          <Dato etiqueta="Derivado el" valor={fmtFecha(actual.fecha_derivacion)} />
          <Dato etiqueta="Diagnóstico técnico" valor={CATEGORIA_LABELS[actual.categoria]} />
          <Dato etiqueta="Profesional que deriva" valor={actual.profesional} />
        </Datos>
      </Tarjeta>

      <Tarjeta titulo="Notas fijadas" icono={<BsPinFill size={13} />}>
        {notasFijadas.length === 0 ? (
          <p className="text-[13px] font-semibold text-slate-400 dark:text-ink-black-400">Sin notas fijadas</p>
        ) : (
          <ul className="space-y-3">
            {notasFijadas.map((n) => (
              <li key={n.id}>
                <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-800 dark:text-ink-black-50">{n.texto}</p>
                <p className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-ink-black-300">
                  {n.tipo_label}
                  {n.autor_nombre ? ` · ${n.autor_nombre}` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>

      {grupos.length > 0 && (
        <Tarjeta titulo="Grupos" icono={<FiUsers size={15} />}>
          <ul className="space-y-1.5">
            {grupos.map((g) => (
              <li key={g.id}>
                <Link href={`/grupos?grupo=${g.id}`} className="block text-[13px] font-bold text-blue-600 hover:underline dark:text-blue-300">
                  {g.nombre}
                  <span className="font-semibold text-slate-500 dark:text-ink-black-300"> · {g.tipo_label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Tarjeta>
      )}
    </aside>
  )
}
