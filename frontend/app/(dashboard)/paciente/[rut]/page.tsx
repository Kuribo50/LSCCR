// frontend/app/(dashboard)/paciente/[rut]/page.tsx
'use client'

import { use, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { FiArrowLeft, FiCalendar, FiCopy, FiEdit3, FiGitCommit, FiPhone, FiRefreshCw } from 'react-icons/fi'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth-context'
import { useToast } from '@/lib/toast-context'
import { getErrorMessage } from '@/lib/errors'
import type { GrupoPacientes, Paciente, PerfilPaciente, TipoObservacion } from '@/lib/types'
import { formatearRut } from '@/lib/rut'
import { ESTADO_LABELS } from '@/lib/types'
import { puedeCorregirDatos } from '@/lib/roles'
import { puedeAgendarDerivacion, resumenCabecera } from '@/lib/historia'
import { nombreLegible } from '@/lib/utils'
import BotonCopiar, { copiarTexto } from '@/components/BotonCopiar'
import Alerta from './Alerta'
import { useCargaAlMontar } from '@/lib/useCargaAlMontar'
import EditarPacienteModal from '@/components/EditarPacienteModal'
import CambiarEstadoModal from '@/components/CambiarEstadoModal'
import RegistrarContactoModal from '@/components/RegistrarContactoModal'
import ProximaAtencionModal from '@/components/ProximaAtencionModal'
import { TIPOS_OBSERVACION } from '@/components/ObservacionesPaciente'
import DiagnosticosPaciente from '@/components/DiagnosticosPaciente'
import { versionDiagnosticos } from '@/lib/diagnosticos'
import BadgeEstado from '@/components/BadgeEstado'
import BadgePrioridad from '@/components/BadgePrioridad'
import BadgeRiesgo from '@/components/BadgeRiesgo'
import HistoriaTimeline from './HistoriaTimeline'
import ResumenSeguimiento from './ResumenSeguimiento'
import ColumnaLateral from './ColumnaLateral'

function fmtFecha(valor?: string | null) {
  if (!valor) return null
  const d = new Date(valor.length <= 10 ? `${valor}T00:00:00` : valor)
  return Number.isNaN(d.getTime()) ? valor : d.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export default function PerfilPacientePage({ params }: { params: Promise<{ rut: string }> }) {
  const { rut } = use(params)
  const { user } = useAuth()
  const { success: toastSuccess, error: toastError, warning: toastWarning } = useToast()
  const router = useRouter()
  const [perfil, setPerfil] = useState<PerfilPaciente | null>(null)
  const [grupos, setGrupos] = useState<GrupoPacientes[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Modales: cada uno actúa sobre una derivación (registro de paciente).
  const [editarPaciente, setEditarPaciente] = useState<Paciente | null>(null)
  const [cambiarEstadoPaciente, setCambiarEstadoPaciente] = useState<Paciente | null>(null)
  const [registrarContactoPaciente, setRegistrarContactoPaciente] = useState<Paciente | null>(null)
  const [agendando, setAgendando] = useState<Paciente | null>(null)
  const [notaAbierta, setNotaAbierta] = useState(false)

  // Al cambiar de paciente se vuelve a mostrar la carga (ajuste durante el render).
  const [rutCargado, setRutCargado] = useState(rut)
  if (rutCargado !== rut) {
    setRutCargado(rut)
    setLoading(true)
    setError('')
  }

  const traerPerfil = useCallback(async () => {
    try {
      setPerfil(await api.get<PerfilPaciente>(`/pacientes/perfil/${rut}/`))
    } catch (e: unknown) {
      setError(e && typeof e === 'object' && 'detail' in e ? (e as { detail: string }).detail : 'Ocurrió un error al cargar el paciente.')
    } finally {
      setLoading(false)
    }
  }, [rut])

  const loadPerfil = useCallback(async () => {
    setLoading(true)
    setError('')
    await traerPerfil()
  }, [traerPerfil])

  useCargaAlMontar(traerPerfil)

  // Recarga sin la pantalla de carga: la historia cambia en el lugar.
  const refrescar = useCallback(() => void traerPerfil(), [traerPerfil])

  // Grupos a los que pertenece el paciente (varias derivaciones comparten el mismo paciente_id).
  const pacienteId = perfil?.derivaciones[0]?.id
  useEffect(() => {
    if (!pacienteId) return
    let vivo = true
    api
      .get<{ results?: GrupoPacientes[] } | GrupoPacientes[]>(`/grupos-pacientes/?paciente=${pacienteId}`)
      .then((r) => vivo && setGrupos(Array.isArray(r) ? r : r.results ?? []))
      .catch(() => vivo && setGrupos([]))
    return () => {
      vivo = false
    }
  }, [pacienteId])

  const actual = perfil?.derivaciones[0]
  const resumen = useMemo(
    () => (actual && perfil ? resumenCabecera(actual, perfil.derivaciones) : null),
    [actual, perfil],
  )

  if (!user) return null

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="animate-pulse text-sm font-medium text-[color:var(--text-muted)]">Cargando perfil...</div>
      </div>
    )
  }

  if (error || !perfil || !actual || !resumen) {
    return (
      <div className="flex flex-col items-center justify-center space-y-4 pt-12">
        <p className="text-sm font-semibold text-red-600 dark:text-red-300">{error || 'Paciente no encontrado.'}</p>
        <Link href="/lista-espera" className="text-sm font-semibold text-[color:var(--brand)] hover:underline">
          Volver a Lista de Espera
        </Link>
      </div>
    )
  }

  // El Médico solo carga derivaciones: no edita ni cambia estados (el backend lo bloquea igual).
  const puedeActuar = user.rol === 'ADMIN' || user.rol === 'KINE'
  const puedeLlamar = ['PENDIENTE', 'RESCATE'].includes(actual.estado) && actual.kine_asignado !== null

  const copiarResumen = () => {
    const responsable = actual.responsable_nombre || actual.kine_asignado_nombre
    const texto = [
      nombreLegible(perfil.nombre),
      `RUT: ${formatearRut(perfil.rut)}`,
      `Estado: ${ESTADO_LABELS[actual.estado]}`,
      `Sector: ${perfil.sector_cesfam || '-'}`,
      `Diagnóstico: ${actual.diagnostico || '-'}`,
      `Teléfono: ${actual.telefono || '-'}`,
      `Responsable: ${responsable || 'Sin asignar'}`,
    ].join('\n')
    void copiarTexto(texto).then((ok) =>
      ok ? toastSuccess('Resumen copiado.') : toastWarning('No se pudo copiar al portapapeles.'),
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-3 text-[13px]">
      <button
        type="button"
        onClick={() => router.back()}
        className="inline-flex w-fit items-center gap-1 text-xs font-bold text-blue-600 hover:underline dark:text-blue-300"
      >
        <FiArrowLeft size={13} aria-hidden="true" /> Volver
      </button>

      <div className="ccr-panel rounded-2xl">
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 px-5 py-4">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-slate-950 dark:text-white sm:truncate">{nombreLegible(perfil.nombre)}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[13px] tabular-nums text-slate-600 dark:text-ink-black-200">
              <span className="font-semibold">{formatearRut(perfil.rut)}</span>
              <BotonCopiar texto={formatearRut(perfil.rut)} etiqueta="RUT" />
              {perfil.edad ? (
                <span className="text-slate-500 dark:text-ink-black-300">· {perfil.edad} años</span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                  · <Alerta motivo="Sin edad registrada" /> Sin edad
                </span>
              )}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <BadgeEstado estado={actual.estado} />
              <BadgePrioridad prioridad={actual.prioridad} />
              <BadgeRiesgo nivel={actual.riesgo_nivel} factores={actual.riesgo_factores ?? []} />
              {actual.alerta && (
                <span
                  title={actual.alerta}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200"
                >
                  <Alerta motivo="Revisar" size={12} />
                  <span className="truncate">{actual.alerta}</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:items-end">
            {puedeActuar && (
              <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                <BotonAccion etiqueta="Editar" onClick={() => setEditarPaciente(actual)}>
                  <FiEdit3 size={13} aria-hidden="true" />
                </BotonAccion>
                <BotonAccion
                  etiqueta={actual.estado === 'INGRESADO' ? 'Egresar' : 'Cambiar estado'}
                  onClick={() => setCambiarEstadoPaciente(actual)}
                >
                  <FiRefreshCw size={13} aria-hidden="true" />
                </BotonAccion>
                {puedeLlamar && (
                  <BotonAccion etiqueta="Registrar llamado" onClick={() => setRegistrarContactoPaciente(actual)}>
                    <FiPhone size={13} aria-hidden="true" />
                  </BotonAccion>
                )}
                <BotonAccion etiqueta="Copiar resumen" onClick={copiarResumen}>
                  <FiCopy size={13} aria-hidden="true" />
                </BotonAccion>
                <BotonAccion etiqueta="Ver actividad" onClick={() => router.push(`/linea-tiempo?rut=${perfil.rut}`)}>
                  <FiGitCommit size={13} aria-hidden="true" />
                </BotonAccion>
                {puedeAgendarDerivacion(user, actual) && (
                  <button type="button" className="d-btn d-btn-primary d-btn-sm gap-1.5 text-xs" onClick={() => setAgendando(actual)}>
                    <FiCalendar size={13} aria-hidden="true" /> {actual.proxima_atencion ? 'Reagendar' : 'Agendar'}
                  </button>
                )}
              </div>
            )}
            <dl className="grid grid-cols-2 gap-3 sm:flex sm:items-stretch sm:gap-0">
              <Cifra etiqueta="Días en lista" valor={String(resumen.diasEnLista)} />
              <Cifra
                etiqueta="Próx. cita"
                valor={resumen.proximaCita ? (fmtFecha(resumen.proximaCita) ?? '') : '—'}
                aviso={!resumen.proximaCita && actual.estado === 'INGRESADO' ? 'Ingresado sin próxima cita' : undefined}
              />
            </dl>
          </div>
        </header>

        <div className="grid grid-cols-1 gap-4 rounded-b-2xl border-t border-slate-200 bg-slate-50/70 p-4 dark:border-ink-black-600 dark:bg-ink-black-900/50 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col gap-4">
            <ResumenSeguimiento eventos={perfil.historia} derivaciones={perfil.derivaciones} />
            {user.rol !== 'MEDICO' && (
              <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-ink-black-600 dark:bg-ink-black-800">
                <DiagnosticosPaciente pacienteId={actual.id} usuario={user} version={versionDiagnosticos(actual)} onCambio={refrescar} />
              </section>
            )}
          <HistoriaTimeline
            eventos={perfil.historia}
            derivaciones={perfil.derivaciones}
            puedeActuar={puedeActuar}
            onLlamarDeNuevo={setRegistrarContactoPaciente}
            onCambio={refrescar}
            onNuevaNota={() => setNotaAbierta(true)}
            encima={
              notaAbierta && (
                <NuevaNota
                  pacienteId={actual.id}
                  onCerrar={() => setNotaAbierta(false)}
                  onCreada={() => {
                    setNotaAbierta(false)
                    refrescar()
                  }}
                  onError={(msg) => toastError(msg)}
                  onOk={(msg) => toastSuccess(msg)}
                />
              )
            }
          />
          </div>
          <ColumnaLateral perfil={perfil} actual={actual} notasFijadas={perfil.notas_fijadas} grupos={grupos} />
        </div>
      </div>

      {editarPaciente && (
        <EditarPacienteModal
          paciente={editarPaciente}
          mode={puedeCorregirDatos(user) ? 'full' : 'contact-only'}
          onClose={() => setEditarPaciente(null)}
          onGuardado={() => {
            setEditarPaciente(null)
            void loadPerfil()
          }}
        />
      )}

      {cambiarEstadoPaciente && (
        <CambiarEstadoModal
          paciente={cambiarEstadoPaciente}
          rol={user.rol}
          onClose={() => setCambiarEstadoPaciente(null)}
          onConfirm={async (estado, notas) => {
            await api.post<Paciente>(`/pacientes/${cambiarEstadoPaciente.id}/cambiar-estado/`, { estado, notas })
            setCambiarEstadoPaciente(null)
            void loadPerfil()
          }}
        />
      )}

      {registrarContactoPaciente && (
        <RegistrarContactoModal
          paciente={registrarContactoPaciente}
          onClose={() => setRegistrarContactoPaciente(null)}
          onSuccess={() => {
            setRegistrarContactoPaciente(null)
            void loadPerfil()
          }}
        />
      )}

      {agendando && (
        <ProximaAtencionModal
          paciente={agendando}
          onClose={() => setAgendando(null)}
          successMessage={agendando.proxima_atencion ? 'Atención reagendada.' : 'Atención agendada.'}
          onConfirm={async (fechaHora, observacion) => {
            if (agendando.proxima_atencion) {
              await api.post(`/pacientes/${agendando.id}/reagendar-atencion/`, {
                fecha_programada: agendando.proxima_atencion,
                nueva_fecha: fechaHora,
                observacion: observacion || 'Reagendada desde la ficha del paciente.',
              })
            } else {
              await api.post(`/pacientes/${agendando.id}/programar-atencion/`, { fecha_hora: fechaHora })
            }
            setAgendando(null)
            void loadPerfil()
          }}
        />
      )}
    </div>
  )
}

/** Formulario breve para escribir una nota nueva sobre la derivación actual. */
function NuevaNota({
  pacienteId, onCerrar, onCreada, onError, onOk,
}: {
  pacienteId: number
  onCerrar: () => void
  onCreada: () => void
  onError: (mensaje: string) => void
  onOk: (mensaje: string) => void
}) {
  const [texto, setTexto] = useState('')
  const [tipo, setTipo] = useState<TipoObservacion>('GENERAL')
  const [guardando, setGuardando] = useState(false)

  async function guardar() {
    if (!texto.trim()) return
    setGuardando(true)
    try {
      await api.post('/observaciones-paciente/', { paciente: pacienteId, tipo, texto: texto.trim() })
      onOk('Nota agregada.')
      onCreada()
    } catch (e) {
      onError(getErrorMessage(e, 'No se pudo guardar la nota.'))
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="border-b border-slate-100 px-5 py-4 dark:border-ink-black-700">
      <div className="flex items-center gap-2">
        <label htmlFor="nota-tipo" className="text-[11px] font-bold text-slate-600 dark:text-ink-black-200">Tipo</label>
        <select
          id="nota-tipo"
          value={tipo}
          onChange={(e) => setTipo(e.target.value as TipoObservacion)}
          className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold dark:border-ink-black-600 dark:bg-ink-black-800"
        >
          {TIPOS_OBSERVACION.filter((t) => t.value !== 'IMPORTACION').map((t) => (
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>
      </div>
      <textarea
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        aria-label="Texto de la nota"
        rows={3}
        autoFocus
        className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-blue-400 dark:border-ink-black-600 dark:bg-ink-black-800"
      />
      <div className="mt-2 flex gap-1.5">
        <button type="button" className="d-btn d-btn-primary d-btn-sm text-xs" disabled={guardando || !texto.trim()} onClick={() => void guardar()}>
          Guardar
        </button>
        <button type="button" className="d-btn d-btn-ghost d-btn-sm text-xs" onClick={onCerrar}>Cancelar</button>
      </div>
    </div>
  )
}

/** Cifra de la cabecera: número destacado y etiqueta tenue, separadas por una línea fina. `aviso` marca un problema. */
function Cifra({ etiqueta, valor, alerta, aviso }: { etiqueta: string; valor: string; alerta?: boolean; aviso?: string }) {
  return (
    <div className="sm:pr-7 sm:[&:not(:first-child)]:border-l sm:[&:not(:first-child)]:border-slate-200 sm:[&:not(:first-child)]:pl-7 dark:sm:[&:not(:first-child)]:border-ink-black-600">
      <dd className={`flex items-center gap-1.5 text-base font-bold tabular-nums ${alerta ? 'text-red-600 dark:text-red-300' : 'text-slate-950 dark:text-white'}`}>
        {aviso && <Alerta motivo={aviso} />}
        {valor}
      </dd>
      <dt className="text-xs font-normal text-slate-500 dark:text-ink-black-300">{etiqueta}</dt>
    </div>
  )
}

/** Acción de la cabecera: botón con icono y nombre visible (DaisyUI). */
function BotonAccion({ etiqueta, onClick, children }: { etiqueta: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="d-btn d-btn-outline d-btn-sm gap-1.5 text-xs">
      {children}
      {etiqueta}
    </button>
  )
}
