'use client'

import Link from 'next/link'
import type { GrupoPacientes, ObservacionPaciente, Paciente, PerfilPaciente } from '@/lib/types'
import { CATEGORIA_LABELS } from '@/lib/types'

function fmtFecha(valor?: string | null) {
  if (!valor) return null
  const d = new Date(valor.length <= 10 ? `${valor}T00:00:00` : valor)
  return Number.isNaN(d.getTime()) ? valor : d.toLocaleDateString('es-CL')
}

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-xs font-extrabold text-slate-900 dark:text-white">{titulo}</h2>
      <div className="mt-1.5 space-y-1 text-[13px] text-slate-600 dark:text-ink-black-200">{children}</div>
    </section>
  )
}

/** Línea etiqueta/valor; si no hay dato, no se muestra. */
function Dato({ etiqueta, valor }: { etiqueta: string; valor?: string | null }) {
  if (!valor) return null
  return (
    <p>
      <span className="text-slate-500 dark:text-ink-black-300">{etiqueta}: </span>
      <span className="font-bold text-slate-900 dark:text-white">{valor}</span>
    </p>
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
    <aside className="space-y-5 border-t border-slate-200 px-5 py-4 dark:border-ink-black-600 lg:border-l lg:border-t-0" aria-label="Datos del paciente">
      <Seccion titulo="Contacto y sector">
        <Dato etiqueta="Teléfono" valor={actual.telefono} />
        <Dato etiqueta="Recados" valor={actual.telefono_recados} />
        <Dato etiqueta="Email" valor={actual.email} />
        <Dato etiqueta="Sector CESFAM" valor={perfil.sector_cesfam} />
        <Dato etiqueta="Sector territorial" valor={perfil.sector_oficial} />
        <Dato etiqueta="Percápita desde" valor={perfil.percapita_desde ? fmtFecha(perfil.percapita_desde) : null} />
        {perfil.mayor_60 && <p className="font-semibold text-emerald-700 dark:text-emerald-200">Mayor de 60 años</p>}
      </Seccion>

      <Seccion titulo="Derivación actual">
        <Dato etiqueta="Código" valor={actual.id_ccr} />
        <Dato etiqueta="Diagnóstico médico" valor={actual.diagnostico} />
        <Dato etiqueta="Diagnóstico técnico" valor={CATEGORIA_LABELS[actual.categoria]} />
        <Dato etiqueta="Deriva" valor={actual.profesional} />
        <Dato etiqueta="Fecha" valor={fmtFecha(actual.fecha_derivacion)} />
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
