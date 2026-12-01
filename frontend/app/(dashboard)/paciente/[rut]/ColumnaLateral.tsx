'use client'

import Link from 'next/link'
import type { GrupoPacientes, ObservacionPaciente, Paciente, PerfilPaciente } from '@/lib/types'
import { CATEGORIA_LABELS } from '@/lib/types'
import SectorBadge from '@/components/SectorBadge'

function fmtFecha(valor?: string | null) {
  if (!valor) return null
  const d = new Date(valor.length <= 10 ? `${valor}T00:00:00` : valor)
  return Number.isNaN(d.getTime()) ? valor : d.toLocaleDateString('es-CL')
}

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-xs font-extrabold text-slate-900 dark:text-white">{titulo}</h2>
      <div className="mt-2">{children}</div>
    </section>
  )
}

/** Pares etiqueta/valor: la etiqueta tenue a la izquierda, el valor con el peso normal del texto. */
function Datos({ children }: { children: React.ReactNode }) {
  return <dl className="grid grid-cols-[112px_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2 text-[13px]">{children}</dl>
}

function Dato({ etiqueta, valor, children }: { etiqueta: string; valor?: string | null; children?: React.ReactNode }) {
  if (!valor && !children) return null
  return (
    <>
      <dt className="text-xs font-medium text-slate-500 dark:text-ink-black-300">{etiqueta}</dt>
      <dd className="min-w-0 break-words font-semibold text-slate-800 dark:text-ink-black-50">{children ?? valor}</dd>
    </>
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
    <aside className="custom-scrollbar space-y-6 border-t border-slate-200 px-5 py-4 dark:border-ink-black-600 lg:overflow-y-auto lg:border-l lg:border-t-0" aria-label="Datos del paciente">
      <Seccion titulo="Contacto y sector">
        <Datos>
          <Dato etiqueta="Teléfono" valor={actual.telefono} />
          <Dato etiqueta="Recados" valor={actual.telefono_recados} />
          <Dato etiqueta="Email" valor={actual.email} />
          {perfil.sector_cesfam && (
            <Dato etiqueta="Sector CESFAM">
              <SectorBadge sector={perfil.sector_cesfam} />
            </Dato>
          )}
          <Dato etiqueta="Sector territorial" valor={perfil.sector_oficial} />
          <Dato etiqueta="Percápita desde" valor={perfil.percapita_desde ? fmtFecha(perfil.percapita_desde) : null} />
          {perfil.mayor_60 && <Dato etiqueta="Mayor de 60" valor="Sí" />}
        </Datos>
      </Seccion>

      <Seccion titulo="Derivación actual">
        <Datos>
          <Dato etiqueta="Código" valor={actual.id_ccr} />
          <Dato etiqueta="Dx médico" valor={actual.diagnostico} />
          <Dato etiqueta="Dx técnico" valor={CATEGORIA_LABELS[actual.categoria]} />
          <Dato etiqueta="Deriva" valor={actual.profesional} />
          <Dato etiqueta="Fecha" valor={fmtFecha(actual.fecha_derivacion)} />
        </Datos>
      </Seccion>

      <Seccion titulo="Notas fijadas">
        {notasFijadas.length === 0 ? (
          <p className="text-slate-500 dark:text-ink-black-300">Sin notas fijadas.</p>
        ) : (
          notasFijadas.map((n) => (
            <div key={n.id}>
              <p className="whitespace-pre-wrap break-words text-slate-800 dark:text-ink-black-50">{n.texto}</p>
              <p className="text-[11px] font-medium text-slate-500 dark:text-ink-black-300">
                {n.tipo_label}
                {n.autor_nombre ? ` · ${n.autor_nombre}` : ''}
              </p>
            </div>
          ))
        )}
      </Seccion>

      {grupos.length > 0 && (
        <Seccion titulo="Grupos">
          {grupos.map((g) => (
            <Link
              key={g.id}
              href={`/grupos?grupo=${g.id}`}
              className="block font-bold text-blue-600 hover:underline dark:text-blue-300"
            >
              {g.nombre}
              <span className="font-medium text-slate-500 dark:text-ink-black-300"> · {g.tipo_label}</span>
            </Link>
          ))}
        </Seccion>
      )}
    </aside>
  )
}
