'use client'

import { useMemo, useState } from 'react'
import { FiEdit2, FiPhone, FiPlus, FiTrash2 } from 'react-icons/fi'
import { BsPin, BsPinFill } from 'react-icons/bs'
import { api } from '@/lib/api'
import { getErrorMessage } from '@/lib/errors'
import { useToast } from '@/lib/toast-context'
import { MOTIVOS_FRECUENTES } from '@/lib/inasistencias'
import { botonPrimario, botonSecundario } from '@/lib/botones'
import {
  agruparPorMes, FILTROS_HISTORIA, filtrarHistoria, puedeJustificar, puedeLlamarDeNuevo,
  type EventoHistoria, type FiltroHistoria,
} from '@/lib/historia'
import type { Paciente } from '@/lib/types'
import ConfirmDialog from '@/components/ConfirmDialog'

/** Color del punto por tipo de evento: acento visual, el texto siempre dice lo mismo. */
function colorPunto(tipo: string) {
  if (tipo === 'INASISTENCIA' || tipo === 'AGENDA_NO_ASISTIO') return 'bg-red-500'
  if (tipo === 'CONTACTO') return 'bg-sky-500'
  if (tipo.startsWith('AGENDA_') || tipo === 'ACTIVIDAD_GRUPAL') return 'bg-violet-500'
  if (tipo === 'NOTA') return 'bg-amber-500'
  return 'bg-emerald-500'
}

function fmtFechaHora(valor: string) {
  const d = new Date(valor)
  if (Number.isNaN(d.getTime())) return ''
  const hora = d.getHours() === 0 && d.getMinutes() === 0 ? '' : ` ${d.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}`
  return `${d.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' })}${hora}`
}

interface Props {
  eventos: EventoHistoria[]
  derivaciones: Paciente[]
  /** Replica del backend: Administrador y profesionales pueden actuar; el Médico no entra a esta pantalla. */
  puedeActuar: boolean
  onLlamarDeNuevo: (derivacion: Paciente) => void
  /** Tras justificar o tocar una nota, la página recarga el perfil. */
  onCambio: () => void
  onNuevaNota: () => void
  /** Formulario entre los filtros y la lista (p. ej. nueva nota). */
  encima?: React.ReactNode
}

export default function HistoriaTimeline({
  eventos, derivaciones, puedeActuar, onLlamarDeNuevo, onCambio, onNuevaNota, encima,
}: Props) {
  const { success: toastSuccess, error: toastError } = useToast()
  const [filtro, setFiltro] = useState<FiltroHistoria>('TODO')
  const [justificando, setJustificando] = useState<string | null>(null)
  const [editandoNota, setEditandoNota] = useState<number | null>(null)
  const [borrando, setBorrando] = useState<EventoHistoria | null>(null)
  const [guardando, setGuardando] = useState(false)

  const actual = derivaciones[0]
  const grupos = useMemo(() => agruparPorMes(filtrarHistoria(eventos, filtro)), [eventos, filtro])
  // El primer contacto de cada derivación (la lista viene de lo más reciente) es el último que se hizo.
  const ultimoContacto = useMemo(() => {
    const m = new Map<number, number>()
    for (const e of eventos) if (e.tipo === 'CONTACTO' && !m.has(e.paciente_id)) m.set(e.paciente_id, e.id)
    return m
  }, [eventos])

  async function ejecutar(accion: () => Promise<unknown>, mensaje: string, alTerminar?: () => void) {
    setGuardando(true)
    try {
      await accion()
      toastSuccess(mensaje)
      alTerminar?.()
      onCambio()
    } catch (e) {
      toastError(getErrorMessage(e, 'No se pudo guardar el cambio.'))
    } finally {
      setGuardando(false)
    }
  }

  const clave = (e: EventoHistoria) => `${e.tipo}-${e.id}`

  return (
    <section aria-label="Historia del paciente" className="flex min-h-0 min-w-0 flex-col">
      <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 bg-slate-50/60 px-5 py-2.5 dark:border-ink-black-600 dark:bg-ink-black-900/40">
        <div
          role="group"
          aria-label="Filtrar historia"
          className="inline-flex min-w-0 max-w-full items-center gap-0.5 overflow-x-auto rounded-xl bg-slate-100 p-1 [scrollbar-width:none] dark:bg-ink-black-900 [&::-webkit-scrollbar]:hidden"
        >
          {FILTROS_HISTORIA.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filtro === f.id}
              onClick={() => setFiltro(f.id)}
              className={`inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-lg px-3 text-xs font-bold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                filtro === f.id
                  ? 'bg-blue-500 text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-900 dark:text-ink-black-300 dark:hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        {puedeActuar && (
          <button type="button" onClick={onNuevaNota} className={`${botonPrimario} ml-auto`}>
            <FiPlus size={13} aria-hidden="true" /> Nota
          </button>
        )}
      </div>
      {encima}

      <div className="custom-scrollbar min-h-0 flex-1 px-5 pb-6 pt-2 lg:overflow-y-auto">
        {grupos.length === 0 ? (
          <p className="py-14 text-center text-sm font-bold text-slate-500 dark:text-ink-black-300">
            {eventos.length === 0 ? 'Aún no hay movimientos.' : 'No hay movimientos de este tipo.'}
          </p>
        ) : (
          grupos.map((grupo) => (
            <div key={grupo.clave} className="mt-5 first:mt-3">
              <h3 className="pl-6 text-xs font-extrabold capitalize text-slate-900 dark:text-white">{grupo.etiqueta}</h3>
              {/* Hilo continuo: los puntos de cada hecho se apoyan en él. */}
              <ul className="relative mt-2 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-slate-300 dark:before:bg-ink-black-500">
                {grupo.eventos.map((e) => {
                  const derivacion = derivaciones.find((d) => d.id === e.paciente_id)
                  const k = clave(e)
                  const esNota = e.tipo === 'NOTA'
                  return (
                    <li key={k} className="group relative py-2.5 pl-6">
                      <span
                        className={`absolute left-0 top-[15px] h-[11px] w-[11px] rounded-full ring-4 ring-white dark:ring-[var(--bg-card)] ${colorPunto(e.tipo)}`}
                        aria-hidden="true"
                      />
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold text-slate-900 dark:text-white">
                            {e.titulo}
                            {esNota && e.fijada && (
                              <span className="ml-2 align-middle text-[11px] font-bold text-amber-700 dark:text-amber-200">Fijada</span>
                            )}
                          </p>
                          <p className="text-xs font-medium tabular-nums text-slate-500 dark:text-ink-black-300">
                            {fmtFechaHora(e.fecha)}
                            {e.usuario_nombre ? ` · ${e.usuario_nombre}` : ''}
                            {actual && e.paciente_id !== actual.id ? ` · ${e.id_ccr}` : ''}
                          </p>
                        </div>
                        {puedeActuar && esNota && e.puede_editar && (
                          <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                            <BotonIcono
                              etiqueta={e.fijada ? 'Desfijar nota' : 'Fijar nota'}
                              disabled={guardando}
                              onClick={() =>
                                void ejecutar(
                                  () => api.patch(`/observaciones-paciente/${e.id}/`, { fijada: !e.fijada }),
                                  e.fijada ? 'Nota desfijada.' : 'Nota fijada.',
                                )
                              }
                            >
                              {e.fijada ? <BsPinFill size={12} aria-hidden="true" /> : <BsPin size={12} aria-hidden="true" />}
                            </BotonIcono>
                            <BotonIcono etiqueta="Editar nota" disabled={guardando} onClick={() => setEditandoNota(e.id)}>
                              <FiEdit2 size={13} aria-hidden="true" />
                            </BotonIcono>
                            <BotonIcono etiqueta="Borrar nota" peligro disabled={guardando} onClick={() => setBorrando(e)}>
                              <FiTrash2 size={13} aria-hidden="true" />
                            </BotonIcono>
                          </span>
                        )}
                      </div>

                      {e.descripcion && (
                        <p className="mt-1 text-xs font-medium text-slate-600 dark:text-ink-black-200">{e.descripcion}</p>
                      )}
                      {e.fecha_programada && e.tipo.startsWith('AGENDA_') && (
                        <p className="mt-0.5 text-xs font-medium tabular-nums text-slate-500 dark:text-ink-black-300">
                          Cita del {fmtFechaHora(e.fecha_programada)}
                          {e.nueva_fecha ? ` → ${fmtFechaHora(e.nueva_fecha)}` : ''}
                        </p>
                      )}

                      {editandoNota === e.id && esNota ? (
                        <EditorTexto
                          inicial={e.observacion}
                          etiqueta="Texto de la nota"
                          guardando={guardando}
                          onCancelar={() => setEditandoNota(null)}
                          onGuardar={(texto) =>
                            void ejecutar(
                              () => api.patch(`/observaciones-paciente/${e.id}/`, { texto }),
                              'Nota actualizada.',
                              () => setEditandoNota(null),
                            )
                          }
                        />
                      ) : (
                        e.observacion && (
                          <p className="mt-1 max-w-[70ch] whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-700 dark:text-ink-black-100">
                            {e.observacion}
                          </p>
                        )
                      )}

                      {justificando === k && (
                        <EditorMotivo
                          guardando={guardando}
                          onCancelar={() => setJustificando(null)}
                          onGuardar={(motivo) =>
                            void ejecutar(
                              () =>
                                api.post(`/pacientes/${e.paciente_id}/justificar-inasistencia/`, {
                                  inasistencia: e.tipo === 'INASISTENCIA' ? e.id : e.inasistencia_id,
                                  justificada: true,
                                  motivo,
                                }),
                              'Falta justificada.',
                              () => setJustificando(null),
                            )
                          }
                        />
                      )}

                      {puedeActuar && (
                        <div className="mt-2 flex flex-wrap gap-1.5 empty:hidden">
                          {puedeJustificar(e) && justificando !== k && (
                            <button type="button" className={botonSecundario} onClick={() => setJustificando(k)}>
                              Justificar
                            </button>
                          )}
                          {derivacion &&
                            derivacion.kine_asignado !== null &&
                            puedeLlamarDeNuevo(e, ultimoContacto.get(e.paciente_id) === e.id, derivacion.estado) && (
                              <button type="button" className={botonSecundario} onClick={() => onLlamarDeNuevo(derivacion)}>
                                <FiPhone size={12} aria-hidden="true" /> Llamar de nuevo
                              </button>
                            )}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          ))
        )}
      </div>

      <ConfirmDialog
        isOpen={borrando !== null}
        title="Borrar nota"
        message="La nota se elimina de la historia y no se puede recuperar."
        confirmLabel="Borrar"
        loading={guardando}
        onCancel={() => setBorrando(null)}
        onConfirm={() => {
          const nota = borrando
          if (!nota) return
          void ejecutar(() => api.delete(`/observaciones-paciente/${nota.id}/`), 'Nota eliminada.', () => setBorrando(null))
        }}
      />
    </section>
  )
}

/** Motivo de la falta: opciones frecuentes con un clic y campo libre. */
function EditorMotivo({
  guardando, onCancelar, onGuardar,
}: { guardando: boolean; onCancelar: () => void; onGuardar: (motivo: string) => void }) {
  const [motivo, setMotivo] = useState('')
  return (
    <div className="mt-2">
      <p className="text-[11px] font-bold text-slate-600 dark:text-ink-black-200">¿Por qué no asistió?</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {MOTIVOS_FRECUENTES.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={motivo === m}
            onClick={() => setMotivo(m)}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors ${
              motivo === m
                ? 'border-[color:var(--action)] bg-[color:var(--action)] text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-400 dark:border-ink-black-600 dark:bg-ink-black-800 dark:text-ink-black-200'
            }`}
          >
            {m}
          </button>
        ))}
      </div>
      <input
        value={motivo}
        onChange={(ev) => setMotivo(ev.target.value)}
        aria-label="Motivo de la falta"
        autoFocus
        placeholder="O escribe otro motivo"
        className="mt-2 h-8 w-full max-w-sm rounded-lg border border-slate-200 bg-white px-2 text-sm outline-none focus:border-blue-400 dark:border-ink-black-600 dark:bg-ink-black-800"
      />
      <div className="mt-2 flex gap-1.5">
        <button type="button" className={botonPrimario} disabled={guardando || !motivo.trim()} onClick={() => onGuardar(motivo.trim())}>
          Guardar
        </button>
        <button type="button" className={botonSecundario} onClick={onCancelar}>Cancelar</button>
      </div>
    </div>
  )
}

function EditorTexto({
  inicial, etiqueta, guardando, onCancelar, onGuardar,
}: { inicial: string; etiqueta: string; guardando: boolean; onCancelar: () => void; onGuardar: (texto: string) => void }) {
  const [texto, setTexto] = useState(inicial)
  return (
    <div className="mt-1">
      <textarea
        value={texto}
        onChange={(ev) => setTexto(ev.target.value)}
        aria-label={etiqueta}
        rows={3}
        autoFocus
        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-blue-400 dark:border-ink-black-600 dark:bg-ink-black-800"
      />
      <div className="mt-1.5 flex gap-1.5">
        <button type="button" className={botonPrimario} disabled={guardando || !texto.trim()} onClick={() => onGuardar(texto.trim())}>
          Guardar
        </button>
        <button type="button" className={botonSecundario} onClick={onCancelar}>Cancelar</button>
      </div>
    </div>
  )
}

/** Acción sin texto sobre una nota: aparece al pasar el mouse o al enfocar la fila. */
function BotonIcono({
  etiqueta, onClick, disabled, peligro, children,
}: { etiqueta: string; onClick: () => void; disabled?: boolean; peligro?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={etiqueta}
      title={etiqueta}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-50 dark:text-ink-black-300 ${
        peligro
          ? 'hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-300'
          : 'hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-ink-black-700 dark:hover:text-white'
      }`}
    >
      {children}
    </button>
  )
}
