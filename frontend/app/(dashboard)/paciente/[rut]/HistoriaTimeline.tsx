'use client'

import { useMemo, useState } from 'react'
import { FiArrowRight, FiClock, FiDownload, FiEdit2, FiMessageSquare, FiPhone, FiPlus, FiTrash2 } from 'react-icons/fi'
import { BsPin, BsPinFill } from 'react-icons/bs'
import { api } from '@/lib/api'
import { getErrorMessage } from '@/lib/errors'
import { useToast } from '@/lib/toast-context'
import { MOTIVOS_FRECUENTES } from '@/lib/inasistencias'
import {
  agruparPorMes, diasEnEstadoAnterior, FILTROS_HISTORIA, filtrarHistoria, puedeJustificar, puedeLlamarDeNuevo, separarImportacion,
  type EventoHistoria, type FiltroHistoria,
} from '@/lib/historia'
import { ESTADO_LABELS, type Estado, type Paciente } from '@/lib/types'
import { formatearFechaHoraCorta } from '@/lib/utils'
import ConfirmDialog from '@/components/ConfirmDialog'
import BadgeEstado from '@/components/BadgeEstado'
import { ICONO, TIPO_META } from '@/components/TimelinePaciente'

const META_NOTA = { icon: FiMessageSquare, tono: 'amber' as const, etiqueta: 'Nota' }

/** Icono y color de cada tipo de hecho: los mismos que usa el historial de la vista rápida. */
function metaDe(tipo: string) {
  return tipo === 'NOTA' ? META_NOTA : (TIPO_META as Record<string, typeof META_NOTA>)[tipo] ?? TIPO_META.CAMBIO_ESTADO
}

const BTN_PRIMARIO = 'd-btn d-btn-primary d-btn-sm gap-1.5 text-xs'
const BTN_SECUNDARIO = 'd-btn d-btn-outline d-btn-sm gap-1.5 text-xs'
const BTN_CANCELAR = 'd-btn d-btn-ghost d-btn-sm text-xs'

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
  // Meses cuyos movimientos de importación están desplegados.
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set())

  const grupos = useMemo(() => agruparPorMes(filtrarHistoria(eventos, filtro)), [eventos, filtro])
  // El primer contacto de cada derivación (la lista viene de lo más reciente) es el último que se hizo.
  const ultimoContacto = useMemo(() => {
    const m = new Map<number, number>()
    for (const e of eventos) if (e.tipo === 'CONTACTO' && !m.has(e.paciente_id)) m.set(e.paciente_id, e.id)
    return m
  }, [eventos])
  const diasPrevios = useMemo(() => diasEnEstadoAnterior(eventos), [eventos])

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
  const conteo = (f: FiltroHistoria) => filtrarHistoria(eventos, f).length
  function alternar(clave: string) {
    setAbiertos((previo) => {
      const siguiente = new Set(previo)
      if (siguiente.has(clave)) siguiente.delete(clave)
      else siguiente.add(clave)
      return siguiente
    })
  }
  // Una sola lista: cada mes es un nodo; lo que hizo el equipo cuelga debajo y la importación va plegada al final.
  const filas = grupos.flatMap((g) => {
    const { propios, importacion } = separarImportacion(g.eventos)
    const abierto = abiertos.has(g.clave)
    return [
      { clase: 'mes' as const, clave: g.clave, etiqueta: g.etiqueta },
      ...propios.map((e) => ({ clase: 'evento' as const, e })),
      ...(importacion.length > 0 ? [{ clase: 'importacion' as const, clave: g.clave, total: importacion.length, abierto }] : []),
      ...(abierto ? importacion.map((e) => ({ clase: 'evento' as const, e })) : []),
    ]
  })

  return (
    <section
      aria-label="Historial"
      className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white dark:border-ink-black-600 dark:bg-ink-black-800"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-ink-black-700">
        <div className="flex items-center gap-2">
          <FiClock size={15} className="text-blue-600 dark:text-blue-300" aria-hidden="true" />
          <h2 className="text-[13px] font-bold text-slate-900 dark:text-ink-black-50">Historial</h2>
          <span className="d-badge d-badge-ghost d-badge-sm tabular-nums">{eventos.length}</span>
        </div>
        {puedeActuar && (
          <button type="button" onClick={onNuevaNota} className={BTN_PRIMARIO}>
            <FiPlus size={13} aria-hidden="true" /> Nota
          </button>
        )}
      </div>
      <div
        className="flex shrink-0 flex-wrap gap-1.5 border-b border-slate-100 px-4 py-2.5 dark:border-ink-black-700"
        role="group"
        aria-label="Filtrar historial por tipo"
      >
        {FILTROS_HISTORIA.map((f) => {
          const activo = filtro === f.id
          const total = conteo(f.id)
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={activo}
              disabled={f.id !== 'TODO' && total === 0}
              onClick={() => setFiltro(f.id)}
              className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/30 disabled:cursor-not-allowed disabled:opacity-40 ${
                activo
                  ? 'border-blue-500 bg-blue-500 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-ink-black-600 dark:bg-ink-black-800 dark:text-ink-black-200'
              }`}
            >
              {f.label}
              <span className={`tabular-nums ${activo ? 'text-blue-100' : 'text-slate-400'}`}>{total}</span>
            </button>
          )
        })}
      </div>
      {encima}

      <div className="p-4">
        {filas.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500 dark:border-ink-black-600 dark:text-ink-black-400">
            Sin movimientos
          </p>
        ) : (
          <ol className="relative">
            <span
              aria-hidden="true"
              className="absolute bottom-3 left-[11px] top-3 w-0.5 rounded-full bg-gradient-to-b from-blue-300 via-slate-200 to-slate-100 dark:from-blue-500/60 dark:via-ink-black-600 dark:to-ink-black-700"
            />
            {filas.map((fila) => {
              if (fila.clase === 'mes') {
                return (
                  <li key={`mes-${fila.clave}`} className="relative flex h-7 items-center pl-10 [&:not(:first-child)]:mt-2">
                    <span
                      aria-hidden="true"
                      className="absolute left-[5px] top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full border-2 border-slate-300 bg-white dark:border-ink-black-500 dark:bg-ink-black-800"
                    />
                    <span className="text-xs font-semibold text-slate-600 dark:text-ink-black-200">{fila.etiqueta}</span>
                  </li>
                )
              }
              if (fila.clase === 'importacion') {
                return (
                  <li key={`imp-${fila.clave}`} className="relative flex min-h-7 items-center pb-3 pl-10">
                    <span className="absolute left-0 top-0 flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-slate-500 ring-4 ring-white dark:bg-ink-black-700 dark:text-ink-black-300 dark:ring-ink-black-800">
                      <FiDownload size={12} aria-hidden="true" />
                    </span>
                    <button
                      type="button"
                      aria-expanded={fila.abierto}
                      onClick={() => alternar(fila.clave)}
                      className="text-xs text-slate-500 hover:text-slate-800 dark:text-ink-black-300 dark:hover:text-white"
                    >
                      {fila.total} {fila.total === 1 ? 'movimiento' : 'movimientos'} de importación ·{' '}
                      <span className="font-medium text-blue-600 dark:text-blue-300">{fila.abierto ? 'Ocultar' : 'Ver'}</span>
                    </button>
                  </li>
                )
              }
              const e = fila.e
              const derivacion = derivaciones.find((d) => d.id === e.paciente_id)
              const k = clave(e)
              const esNota = e.tipo === 'NOTA'
              const esEstado = e.tipo === 'CAMBIO_ESTADO'
              const meta = metaDe(e.tipo)
              const Icono = meta.icon
              const dias = diasPrevios[k]
              const autor = e.usuario_nombre ?? null
              const chipDerivacion = derivaciones.length > 1 ? e.id_ccr : null
              return (
                <li key={k} className="group relative pb-3 pl-10 pt-1">
                  <span className={`absolute left-0 top-1 z-10 flex h-6 w-6 items-center justify-center rounded-full ring-4 ${ICONO[meta.tono]}`}>
                    <Icono size={12} aria-hidden="true" />
                  </span>
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 ${
                      esEstado
                        ? 'border-slate-200 bg-white shadow-sm dark:border-ink-black-600 dark:bg-ink-black-800'
                        : 'border-slate-100 bg-slate-50/70 dark:border-ink-black-700 dark:bg-ink-black-900/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="text-[13px] font-semibold text-slate-900 dark:text-ink-black-50">{e.titulo}</p>
                      {esNota && e.fijada && <BsPinFill size={11} className="text-amber-600" aria-label="Fijada" />}
                      <span className="ml-auto flex shrink-0 items-center gap-0.5">
                        {puedeActuar && esNota && e.puede_editar && (
                          <span className="flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                            <BotonIcono
                              etiqueta={e.fijada ? 'Desfijar' : 'Fijar'}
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
                            <BotonIcono etiqueta="Editar" disabled={guardando} onClick={() => setEditandoNota(e.id)}>
                              <FiEdit2 size={13} aria-hidden="true" />
                            </BotonIcono>
                            <BotonIcono etiqueta="Borrar" peligro disabled={guardando} onClick={() => setBorrando(e)}>
                              <FiTrash2 size={13} aria-hidden="true" />
                            </BotonIcono>
                          </span>
                        )}
                        <time dateTime={e.fecha} className="ml-1 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          {formatearFechaHoraCorta(e.fecha)}
                        </time>
                      </span>
                    </div>

                    {esEstado && e.estado_nuevo && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {e.estado_anterior && (
                          <>
                            <BadgeEstado estado={e.estado_anterior as Estado} />
                            <FiArrowRight size={12} className="text-slate-400" aria-hidden="true" />
                          </>
                        )}
                        <BadgeEstado estado={e.estado_nuevo as Estado} />
                        {dias !== undefined && e.estado_anterior && (
                          <span className="text-[11px] text-slate-500 dark:text-ink-black-300">
                            tras {dias === 0 ? '<1 día' : `${dias} ${dias === 1 ? 'día' : 'días'}`} en {ESTADO_LABELS[e.estado_anterior as Estado] ?? e.estado_anterior}
                          </span>
                        )}
                      </div>
                    )}

                    {!esEstado && e.descripcion && (
                      <p className="mt-1 text-xs text-slate-600 dark:text-ink-black-200">{e.descripcion}</p>
                    )}
                    {(e.fecha_programada || e.nueva_fecha) && e.tipo.startsWith('AGENDA_') && (
                      <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-ink-black-200">
                        {e.fecha_programada && (
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 tabular-nums dark:bg-ink-black-700">
                            {formatearFechaHoraCorta(e.fecha_programada)}
                          </span>
                        )}
                        {e.fecha_programada && e.nueva_fecha && <FiArrowRight size={11} aria-label="cambia a" />}
                        {e.nueva_fecha && (
                          <span className="rounded-md bg-blue-50 px-1.5 py-0.5 tabular-nums text-blue-700 dark:bg-blue-500/15 dark:text-blue-200">
                            {formatearFechaHoraCorta(e.nueva_fecha)}
                          </span>
                        )}
                      </div>
                    )}

                    {editandoNota === e.id && esNota ? (
                      <EditorTexto
                        inicial={e.observacion}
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
                      e.observacion && <Observacion texto={e.observacion} destacada={esNota} />
                    )}

                    {(autor || chipDerivacion) && (
                      <p className="mt-1.5 text-[11px] text-slate-500 dark:text-ink-black-300">
                        {[autor, chipDerivacion].filter(Boolean).join(' · ')}
                      </p>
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
                          <button type="button" className={BTN_SECUNDARIO} onClick={() => setJustificando(k)}>
                            Justificar
                          </button>
                        )}
                        {derivacion &&
                          derivacion.kine_asignado !== null &&
                          puedeLlamarDeNuevo(e, ultimoContacto.get(e.paciente_id) === e.id, derivacion.estado) && (
                            <button type="button" className={BTN_SECUNDARIO} onClick={() => onLlamarDeNuevo(derivacion)}>
                              <FiPhone size={12} aria-hidden="true" /> Llamar
                            </button>
                          )}
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </div>

      <ConfirmDialog
        isOpen={borrando !== null}
        title="Borrar nota"
        message="La nota se elimina y no se puede recuperar."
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

/** Texto de un hecho: se recorta a dos líneas y se despliega con un clic cuando es largo. */
function Observacion({ texto, destacada }: { texto: string; destacada: boolean }) {
  const [abierta, setAbierta] = useState(false)
  const larga = texto.length > 130
  return (
    <div className="mt-1.5">
      <p
        className={`whitespace-pre-wrap break-words ${abierta || !larga ? '' : 'line-clamp-2'} ${
          destacada
            ? 'text-[13px] leading-relaxed text-slate-800 dark:text-ink-black-100'
            : 'border-l-2 border-slate-200 pl-2.5 text-xs leading-relaxed text-slate-500 dark:border-ink-black-600 dark:text-ink-black-300'
        }`}
      >
        {texto}
      </p>
      {larga && (
        <button
          type="button"
          onClick={() => setAbierta((v) => !v)}
          aria-expanded={abierta}
          className="mt-0.5 text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-300"
        >
          {abierta ? 'Ver menos' : 'Ver más'}
        </button>
      )}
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
      className={`d-btn d-btn-ghost d-btn-xs d-btn-circle ${peligro ? 'hover:text-error' : ''}`}
    >
      {children}
    </button>
  )
}

/** Motivo de la falta: opciones frecuentes con un clic y campo libre. */
function EditorMotivo({
  guardando, onCancelar, onGuardar,
}: { guardando: boolean; onCancelar: () => void; onGuardar: (motivo: string) => void }) {
  const [motivo, setMotivo] = useState('')
  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-1.5">
        {MOTIVOS_FRECUENTES.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={motivo === m}
            onClick={() => setMotivo(m)}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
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
        placeholder="Motivo"
        autoFocus
        className="mt-2 h-8 w-full max-w-sm rounded-lg border border-slate-200 bg-white px-2 text-sm outline-none focus:border-blue-400 dark:border-ink-black-600 dark:bg-ink-black-800"
      />
      <div className="mt-2 flex gap-1.5">
        <button type="button" className={BTN_PRIMARIO} disabled={guardando || !motivo.trim()} onClick={() => onGuardar(motivo.trim())}>
          Justificar
        </button>
        <button type="button" className={BTN_CANCELAR} onClick={onCancelar}>Cancelar</button>
      </div>
    </div>
  )
}

function EditorTexto({
  inicial, guardando, onCancelar, onGuardar,
}: { inicial: string; guardando: boolean; onCancelar: () => void; onGuardar: (texto: string) => void }) {
  const [texto, setTexto] = useState(inicial)
  return (
    <div className="mt-1">
      <textarea
        value={texto}
        onChange={(ev) => setTexto(ev.target.value)}
        aria-label="Texto de la nota"
        rows={3}
        autoFocus
        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-blue-400 dark:border-ink-black-600 dark:bg-ink-black-800"
      />
      <div className="mt-1.5 flex gap-1.5">
        <button type="button" className={BTN_PRIMARIO} disabled={guardando || !texto.trim()} onClick={() => onGuardar(texto.trim())}>
          Guardar
        </button>
        <button type="button" className={BTN_CANCELAR} onClick={onCancelar}>Cancelar</button>
      </div>
    </div>
  )
}
