'use client'

import Link from 'next/link'
import { FiFileText, FiUser, FiUsers } from 'react-icons/fi'
import { BsPinFill } from 'react-icons/bs'
import type { GrupoPacientes, ObservacionPaciente, Paciente, PerfilPaciente } from '@/lib/types'
import { CATEGORIA_LABELS } from '@/lib/types'
import SectorBadge from '@/components/SectorBadge'
import Alerta from './Alerta'

function fmtFecha(valor?: string | null) {
  if (!valor) return null
  const d = new Date(valor.length <= 10 ? `${valor}T00:00:00` : valor)
  return Number.isNaN(d.getTime()) ? valor : d.toLocaleDateString('es-CL')
}

/** Tarjeta separada con su título, como las secciones de la vista rápida. */
function Tarjeta({ titulo, icono, children }: { titulo: string; icono: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-ink-black-600 dark:bg-ink-black-800">
      <h2 className="mb-3 flex items-center gap-2 text-[13px] font-bold text-slate-900 dark:text-ink-black-50">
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

/**
 * Etiqueta pequeña arriba y valor debajo. Sin valor se ve "—"; si además se pasa `alerta`,
 * el dato falta de verdad y se marca con un triángulo amarillo.
 */
function Dato({
  etiqueta, valor, full, alerta, children,
}: { etiqueta: string; valor?: string | null; full?: boolean; alerta?: string; children?: React.ReactNode }) {
  const vacio = !valor && !children
  // Un dato opcional que falta no se muestra; solo se marca cuando su ausencia es un problema.
  if (vacio && !alerta) return null
  return (
    <div className={`min-w-0 ${full ? 'col-span-2' : ''}`}>
      <dt className="text-[11px] text-slate-500 dark:text-ink-black-300">{etiqueta}</dt>
      <dd className="mt-0.5 flex items-center gap-1.5 break-words text-[13px] font-medium leading-snug text-slate-900 dark:text-ink-black-50">
        {vacio ? (
          alerta ? (
            <>
              <Alerta motivo={alerta} />
              <span className="text-amber-700 dark:text-amber-300">Sin dato</span>
            </>
          ) : (
            <span className="text-slate-400 dark:text-ink-black-400">—</span>
          )
        ) : (
          (children ?? valor)
        )}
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
  const responsable = actual.responsable_nombre || actual.kine_asignado_nombre
  const nacimiento = fmtFecha(actual.fecha_nacimiento)

  return (
    <aside className="order-first space-y-4 lg:order-none lg:sticky lg:top-4 lg:self-start" aria-label="Datos del paciente">
      <Tarjeta titulo="Paciente" icono={<FiUser size={15} />}>
        <Datos>
          <Dato
            etiqueta="Edad"
            valor={perfil.edad ? `${perfil.edad} años${nacimiento ? ` · ${nacimiento}` : ''}` : null}
            alerta="Sin edad registrada"
          />
          <Dato etiqueta="Teléfono" valor={actual.telefono} alerta="Sin teléfono: no se le puede llamar" />
          <Dato etiqueta="Recados" valor={actual.telefono_recados} />
          <Dato etiqueta="Email" valor={actual.email} />
          <Dato etiqueta="Sector CESFAM" alerta="Sin sector CESFAM">
            {perfil.sector_cesfam ? <SectorBadge sector={perfil.sector_cesfam} /> : null}
          </Dato>
          <Dato etiqueta="Sector territorial" valor={perfil.sector_oficial} />
          <Dato etiqueta="Percápita" valor={perfil.percapita_desde ? `Desde ${fmtFecha(perfil.percapita_desde)}` : null} />
        </Datos>
      </Tarjeta>

      <Tarjeta titulo="Derivación" icono={<FiFileText size={15} />}>
        <Datos>
          <Dato etiqueta="Diagnóstico" valor={actual.diagnostico} full alerta="Sin diagnóstico" />
          <Dato etiqueta="Tipo" valor={CATEGORIA_LABELS[actual.categoria]} />
          <Dato etiqueta="Deriva" valor={actual.profesional} />
          <Dato etiqueta="Derivado" valor={fmtFecha(actual.fecha_derivacion)} alerta="Sin fecha de derivación" />
          <Dato etiqueta="Responsable" valor={responsable} alerta="Sin responsable asignado" />
          <Dato etiqueta="En espera" valor={actual.n_meses_espera ? `${actual.n_meses_espera} meses` : null} />
          <Dato etiqueta="Estado desde" valor={fmtFecha(actual.fecha_cambio_estado)} />
          {actual.fecha_ingreso && <Dato etiqueta="Ingreso" valor={fmtFecha(actual.fecha_ingreso)} />}
          {actual.fecha_egreso && <Dato etiqueta="Egreso" valor={fmtFecha(actual.fecha_egreso)} />}
          {actual.proximo_llamado && <Dato etiqueta="Volver a llamar" valor={fmtFecha(actual.proximo_llamado)} />}
          {actual.intentos_umbral != null && (
            <Dato etiqueta="Intentos" valor={`${actual.intentos_estado ?? 0} de ${actual.intentos_umbral}`} />
          )}
        </Datos>
      </Tarjeta>

      <Tarjeta titulo="Notas fijadas" icono={<BsPinFill size={13} />}>
        {notasFijadas.length === 0 ? (
          <p className="text-[13px] text-slate-400 dark:text-ink-black-400">—</p>
        ) : (
          <ul className="space-y-3">
            {notasFijadas.map((n) => (
              <li key={n.id}>
                <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-800 dark:text-ink-black-50">{n.texto}</p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-ink-black-300">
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
                <Link href={`/grupos?grupo=${g.id}`} className="block text-[13px] font-medium text-blue-600 hover:underline dark:text-blue-300">
                  {g.nombre}
                  <span className="font-normal text-slate-500 dark:text-ink-black-300"> · {g.tipo_label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Tarjeta>
      )}
    </aside>
  )
}
