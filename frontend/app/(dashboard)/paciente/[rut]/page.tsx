// frontend/app/(dashboard)/paciente/[rut]/page.tsx
'use client'

import { use, useCallback, useEffect, useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { useCargaAlMontar } from '@/lib/useCargaAlMontar'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  FiArrowLeft, FiEdit3, FiPhone, FiRefreshCw, FiMail, FiUser, FiUsers,
  FiAlertTriangle, FiCalendar, FiClock, FiMapPin, FiActivity, FiPhoneMissed,
  FiLayers, FiTrendingUp, FiGift,
} from 'react-icons/fi'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth-context'
import type {
  Estado, GrupoPacientes, Paciente, PacienteConMovimientos, PerfilPaciente, RiesgoNivel,
} from '@/lib/types'
import { CATEGORIA_LABELS, ESTADO_LABELS, getKineColor } from '@/lib/types'
import { formatearRut } from '@/lib/rut'
import { puedeCorregirDatos } from '@/lib/roles'
import EditarPacienteModal from '@/components/EditarPacienteModal'
import CambiarEstadoModal from '@/components/CambiarEstadoModal'
import RegistrarContactoModal from '@/components/RegistrarContactoModal'
import BadgeEstado from '@/components/BadgeEstado'
import BadgePrioridad from '@/components/BadgePrioridad'
import type { FichaGraficosData } from './FichaGraficos'

// Gráficos recharts cargados en cliente (sin SSR) para no inflar el render inicial.
const FichaGraficos = dynamic(() => import('./FichaGraficos'), {
  ssr: false,
  loading: () => (
    <div className="flex h-[260px] items-center justify-center text-xs font-medium text-[color:var(--text-muted)]">
      Cargando gráficos…
    </div>
  ),
})

const RIESGO_LABELS: Record<RiesgoNivel, string> = { ALTO: 'Alto', MEDIO: 'Medio', BAJO: 'Bajo' }
const RIESGO_COLOR: Record<RiesgoNivel, string> = {
  ALTO: 'text-red-700 bg-red-50 dark:bg-red-500/15 dark:text-red-200',
  MEDIO: 'text-amber-700 bg-amber-50 dark:bg-amber-500/15 dark:text-amber-200',
  BAJO: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-500/15 dark:text-emerald-200',
}
const RIESGO_HEX: Record<RiesgoNivel, string> = { ALTO: '#EF4444', MEDIO: '#F59E0B', BAJO: '#10B981' }

// Color por estado: alimenta el donut y el punto del timeline (acento, no borde).
const ESTADO_HEX: Record<Estado, string> = {
  PENDIENTE: '#F59E0B',
  INGRESADO: '#10B981',
  RESCATE: '#F97316',
  ABANDONO: '#EF4444',
  ALTA_MEDICA: '#8B5CF6',
  EGRESO_VOLUNTARIO: '#64748B',
  EGRESO_ADMINISTRATIVO: '#94A3B8',
  DERIVADO: '#3B82F6',
}

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** Iniciales para el avatar de la cabecera. */
function iniciales(nombre: string) {
  const partes = nombre.trim().split(/\s+/).filter(Boolean)
  if (partes.length === 0) return '?'
  return (partes[0][0] + (partes[1]?.[0] ?? '')).toUpperCase()
}

function fmtFecha(valor?: string | null) {
  if (!valor) return null
  const d = new Date(valor.length <= 10 ? `${valor}T00:00:00` : valor)
  return isNaN(d.getTime()) ? valor : d.toLocaleDateString('es-CL')
}

export default function PerfilPacientePage({ params }: { params: Promise<{ rut: string }> }) {
  const { rut } = use(params)
  const { user } = useAuth()
  const router = useRouter()
  const [perfil, setPerfil] = useState<PerfilPaciente | null>(null)
  const [grupos, setGrupos] = useState<GrupoPacientes[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Modal state — tracks which derivacion (paciente record) is being acted on
  const [editarPaciente, setEditarPaciente] = useState<PacienteConMovimientos | null>(null)
  const [cambiarEstadoPaciente, setCambiarEstadoPaciente] = useState<PacienteConMovimientos | null>(null)
  const [registrarContactoPaciente, setRegistrarContactoPaciente] = useState<PacienteConMovimientos | null>(null)

  // Al cambiar de paciente se vuelve a mostrar la carga (ajuste durante el render).
  const [rutCargado, setRutCargado] = useState(rut)
  if (rutCargado !== rut) {
    setRutCargado(rut)
    setLoading(true)
    setError('')
  }

  const traerPerfil = useCallback(async () => {
    try {
      const data = await api.get<PerfilPaciente>(`/pacientes/perfil/${rut}/`)
      setPerfil(data)
    } catch (e: unknown) {
      if (e && typeof e === 'object' && 'detail' in e) {
        setError((e as { detail: string }).detail)
      } else {
        setError('Ocurrió un error al cargar el paciente.')
      }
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

  // Grupos a los que pertenece el paciente (varias derivaciones comparten el mismo paciente_id).
  const pacienteId = perfil?.derivaciones[0]?.id
  useEffect(() => {
    if (!pacienteId) return
    let vivo = true
    api
      .get<{ results?: GrupoPacientes[] } | GrupoPacientes[]>(`/grupos-pacientes/?paciente=${pacienteId}`)
      .then((r) => {
        if (!vivo) return
        setGrupos(Array.isArray(r) ? r : r.results ?? [])
      })
      .catch(() => vivo && setGrupos([]))
    return () => {
      vivo = false
    }
  }, [pacienteId])

  async function handleCambiarEstado(estado: Estado, notas: string) {
    if (!cambiarEstadoPaciente) return
    await api.post<Paciente>(
      `/pacientes/${cambiarEstadoPaciente.id}/cambiar-estado/`,
      { estado, notas },
    )
    // Refresh the full profile to pick up the new state across all derivaciones
    void loadPerfil()
  }

  // Datos de contacto y seguimiento: se toman de la derivación más reciente.
  const actual = perfil?.derivaciones[0]
  const riesgo = useMemo(() => {
    const nivel = actual?.riesgo_nivel
    return nivel ? { nivel, factores: actual?.riesgo_factores ?? [] } : null
  }, [actual])

  // Agregados para KPIs y gráficos.
  const derivaciones = useMemo(() => perfil?.derivaciones ?? [], [perfil])
  const totalInasistencias = useMemo(
    () => derivaciones.reduce((s, d) => s + (d.n_inasistencias ?? 0), 0),
    [derivaciones],
  )
  const totalIntentos = useMemo(
    () => derivaciones.reduce((s, d) => s + (d.n_intentos_contacto ?? 0), 0),
    [derivaciones],
  )
  const activas = useMemo(
    () => derivaciones.filter((d) => ['PENDIENTE', 'RESCATE', 'INGRESADO'].includes(d.estado)).length,
    [derivaciones],
  )
  const maxMeses = useMemo(
    () => derivaciones.reduce((m, d) => Math.max(m, d.n_meses_espera ?? 0), 0),
    [derivaciones],
  )

  const graficos: FichaGraficosData = useMemo(() => {
    // Donut: derivaciones por estado.
    const porEstado = new Map<Estado, number>()
    derivaciones.forEach((d) => porEstado.set(d.estado, (porEstado.get(d.estado) ?? 0) + 1))
    const estados = Array.from(porEstado.entries()).map(([estado, total]) => ({
      nombre: ESTADO_LABELS[estado] ?? estado,
      total,
      color: ESTADO_HEX[estado] ?? '#94A3B8',
    }))
    // Barras: inasistencias vs intentos de contacto por derivación.
    const contacto = derivaciones.map((d) => ({
      nombre: d.id_ccr,
      Inasistencias: d.n_inasistencias ?? 0,
      Intentos: d.n_intentos_contacto ?? 0,
    }))
    // Barra horizontal: días en lista por derivación (color por estado).
    const dias = derivaciones.map((d) => ({
      nombre: d.id_ccr,
      dias: d.dias_en_lista ?? 0,
      color: ESTADO_HEX[d.estado] ?? '#94A3B8',
    }))
    // Área temporal: movimientos registrados por mes (de todas las derivaciones).
    const porMes = new Map<string, number>()
    derivaciones.forEach((d) =>
      d.movimientos.forEach((mov) => {
        const f = new Date(mov.fecha)
        if (isNaN(f.getTime())) return
        const clave = `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}`
        porMes.set(clave, (porMes.get(clave) ?? 0) + 1)
      }),
    )
    const movimientos = Array.from(porMes.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([clave, total]) => {
        const [anio, mes] = clave.split('-')
        return { mes: `${MESES_CORTOS[Number(mes) - 1]} ${anio.slice(2)}`, total }
      })
    return { estados, contacto, dias, movimientos }
  }, [derivaciones])

  if (!user) return null

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="animate-pulse text-sm font-medium text-[color:var(--text-muted)]">Cargando perfil...</div>
      </div>
    )
  }

  if (error || !perfil || !actual) {
    return (
      <div className="flex flex-col items-center justify-center space-y-4 pt-12">
        <p className="text-sm font-semibold text-red-600 dark:text-red-300">{error || 'Paciente no encontrado.'}</p>
        <Link href="/lista-espera" className="text-sm font-semibold text-[color:var(--brand)] hover:underline">
          Volver a Lista de Espera
        </Link>
      </div>
    )
  }

  const kineColor = getKineColor(actual.kine_asignado_nombre)
  const kineNombre = actual.responsable_nombre || actual.kine_asignado_nombre

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => router.back()}
          className="ccr-control-button inline-flex items-center gap-1.5 px-3 py-2 text-xs"
        >
          <FiArrowLeft size={14} />
          Volver
        </button>
      </div>

      {/* Un solo bloque cohesionado: cabecera + KPIs + contenido, superficie continua.
          La separación entre secciones la da el fondo y el espaciado, nunca un borde gris. */}
      <div className="ccr-panel overflow-hidden">
        {/* Cabecera: franja de acento por kiné + identidad + responsable */}
        <div className="h-1.5 w-full" style={{ background: `linear-gradient(90deg, ${kineColor}, transparent)` }} />
        <div className="flex flex-wrap items-center gap-5 px-6 pb-5 pt-5">
          <div
            className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl text-2xl font-bold text-white shadow-md"
            style={{ backgroundColor: kineColor }}
          >
            {iniciales(perfil.nombre)}
          </div>

          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold uppercase tracking-wide text-[color:var(--text-primary)]">
              {perfil.nombre}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[color:var(--text-muted)]">
              <span>
                RUT <span className="font-mono font-semibold text-[color:var(--text-secondary)]">{formatearRut(perfil.rut)}</span>
              </span>
              <span>{perfil.edad ? `${perfil.edad} años` : 'Edad sin dato'}</span>
              {perfil.percapita_desde && <span>Percápita desde {fmtFecha(perfil.percapita_desde)}</span>}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <BadgeEstado estado={actual.estado} />
              <BadgePrioridad prioridad={actual.prioridad} />
              {perfil.mayor_60 && (
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200">
                  +60 años
                </span>
              )}
              {riesgo && (
                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${RIESGO_COLOR[riesgo.nivel]}`}>
                  <FiAlertTriangle size={11} />
                  Riesgo {RIESGO_LABELS[riesgo.nivel]}
                </span>
              )}
            </div>
          </div>

          {/* Responsable CCR destacado con fondo tintado del color del kiné (sin borde gris) */}
          <div
            className="flex min-w-[220px] items-center gap-3 rounded-2xl px-4 py-3"
            style={{ backgroundColor: `${kineColor}1A` }}
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full text-white" style={{ backgroundColor: kineColor }}>
              <FiUser size={16} />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">Responsable CCR</p>
              <p className="truncate text-sm font-bold text-[color:var(--text-primary)]">{kineNombre || 'Sin asignar'}</p>
            </div>
          </div>
        </div>

        {/* Fila de KPIs grandes con acento de color (mosaico sobre fondo elevado, sin bordes) */}
        <div className="grid grid-cols-2 gap-2 px-4 pb-4 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
          <Kpi icono={<FiLayers size={18} />} valor={derivaciones.length} etiqueta="Derivaciones" color={kineColor} />
          <Kpi icono={<FiActivity size={18} />} valor={activas} etiqueta="Activas" color="#10B981" />
          <Kpi icono={<FiClock size={18} />} valor={actual.dias_en_lista} etiqueta="Días en lista" color="#3B82F6" />
          <Kpi icono={<FiCalendar size={18} />} valor={maxMeses} etiqueta="Meses espera" color="#0EA5E9" />
          <Kpi icono={<FiPhoneMissed size={18} />} valor={totalInasistencias} etiqueta="Inasistencias" color="#EF4444" />
          <Kpi icono={<FiPhone size={18} />} valor={totalIntentos} etiqueta="Intentos" color="#F59E0B" />
          <Kpi icono={<FiUsers size={18} />} valor={grupos.length} etiqueta="Grupos" color="#8B5CF6" />
          <Kpi
            icono={<FiTrendingUp size={18} />}
            texto={riesgo ? RIESGO_LABELS[riesgo.nivel] : '—'}
            etiqueta="Riesgo"
            color={riesgo ? RIESGO_HEX[riesgo.nivel] : '#94A3B8'}
          />
          <Kpi
            icono={<FiGift size={18} />}
            texto={perfil.edad ? `${perfil.edad}` : '—'}
            etiqueta={perfil.mayor_60 ? 'Edad · +60' : 'Edad'}
            color={perfil.mayor_60 ? '#059669' : '#64748B'}
          />
        </div>

        {/* Contenido en dos columnas sobre fondo elevado continuo (sin divisores) */}
        <div className="grid grid-cols-1 gap-4 bg-[var(--bg-elevated)] p-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          {/* Columna izquierda */}
          <div className="space-y-4">
            {/* Datos de contacto, sector y seguimiento */}
            <section className="rounded-2xl bg-[var(--bg-card)] p-5">
              <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-[color:var(--text-primary)]">
                <FiUser size={16} className="text-[color:var(--text-muted)]" />
                Datos del paciente
              </h2>
              <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                <Dato icono={<FiPhone size={13} />} etiqueta="Teléfono">{actual.telefono || '—'}</Dato>
                <Dato icono={<FiPhone size={13} />} etiqueta="Recados">{actual.telefono_recados || '—'}</Dato>
                <Dato icono={<FiMail size={13} />} etiqueta="Email">{actual.email || '—'}</Dato>
                <Dato icono={<FiMapPin size={13} />} etiqueta="Sector CESFAM">{perfil.sector_cesfam || '—'}</Dato>
                <Dato icono={<FiMapPin size={13} />} etiqueta="Sector territorial">{perfil.sector_oficial || '—'}</Dato>
                <Dato icono={<FiCalendar size={13} />} etiqueta="Próxima cita">{fmtFecha(actual.fecha_siguiente_cita) ?? 'Sin agendar'}</Dato>
              </div>
              {riesgo && riesgo.factores.length > 0 && (
                <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-[var(--bg-elevated)] px-3 py-2 text-xs">
                  <span className="font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">Riesgo</span>
                  {riesgo.factores.map((f) => (
                    <span key={f} className="rounded-full bg-[var(--bg-card)] px-2.5 py-0.5 text-[color:var(--text-secondary)]">{f}</span>
                  ))}
                </div>
              )}
            </section>

            {/* Gráficos recharts */}
            <section className="rounded-2xl bg-[var(--bg-card)] p-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-[color:var(--text-primary)]">
                <FiActivity size={16} className="text-[color:var(--text-muted)]" />
                Resumen gráfico
              </h2>
              <FichaGraficos data={graficos} />
            </section>

            {/* Grupos compactos */}
            <section className="rounded-2xl bg-[var(--bg-card)] p-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-[color:var(--text-primary)]">
                <FiUsers size={16} className="text-[color:var(--text-muted)]" />
                Grupos ({grupos.length})
              </h2>
              {grupos.length === 0 ? (
                <p className="text-sm text-[color:var(--text-muted)]">Sin grupos.</p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {grupos.map((g) => (
                    <Link
                      key={g.id}
                      href={`/grupos?grupo=${g.id}`}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-elevated)] px-3 py-2 transition hover:brightness-95 dark:hover:brightness-125"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-[color:var(--text-primary)]">{g.nombre}</span>
                        <span className="text-[11px] text-[color:var(--text-muted)]">
                          {g.total_miembros} pac.{g.responsable_nombre ? ` · ${g.responsable_nombre}` : ''}
                          {g.vencido ? ' · vencido' : ''}
                        </span>
                      </span>
                      <span className="shrink-0 rounded-full bg-[var(--bg-card)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--text-muted)]">
                        {g.tipo_label}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Columna derecha: historial de derivaciones como timeline pulido */}
          <section className="rounded-2xl bg-[var(--bg-card)] p-5">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-[color:var(--text-primary)]">
              <FiClock size={16} className="text-[color:var(--text-muted)]" />
              Historial de derivaciones ({derivaciones.length})
            </h2>

            <div className="space-y-3">
              {derivaciones.map((derivacion) => {
                const puedeRegistrarLlamado =
                  ['PENDIENTE', 'RESCATE'].includes(derivacion.estado) && derivacion.kine_asignado !== null
                const col = getKineColor(derivacion.kine_asignado_nombre)
                const estCol = ESTADO_HEX[derivacion.estado] ?? '#94A3B8'

                return (
                  <article
                    key={derivacion.id}
                    className="overflow-hidden rounded-2xl bg-[var(--bg-elevated)]"
                  >
                    {/* Acento de color por kiné como franja superior, no como borde */}
                    <div className="h-1 w-full" style={{ backgroundColor: col }} />
                    <div className="p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-[color:var(--text-primary)]">{derivacion.id_ccr}</span>
                          <span className="text-[11px] text-[color:var(--text-muted)]">
                            {fmtFecha(derivacion.fecha_derivacion)} · {derivacion.dias_en_lista}d
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <BadgeEstado estado={derivacion.estado} />
                          <BadgePrioridad prioridad={derivacion.prioridad} />
                        </div>
                      </div>

                      {/* Datos clave en etiquetas cortas, sin párrafos */}
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[color:var(--text-secondary)]">
                        <Mini etiqueta="Dx téc." valor={CATEGORIA_LABELS[derivacion.categoria]} />
                        <Mini etiqueta="Dx méd." valor={derivacion.diagnostico} />
                        <Mini etiqueta="Deriva" valor={derivacion.profesional} />
                        {derivacion.proxima_atencion && <Mini etiqueta="Próx." valor={fmtFecha(derivacion.proxima_atencion) ?? ''} />}
                      </div>

                      {derivacion.observaciones && (
                        <p className="mt-2 rounded-lg bg-[var(--bg-card)] px-2.5 py-1.5 text-xs italic text-[color:var(--text-secondary)]">
                          {derivacion.observaciones}
                        </p>
                      )}

                      <div className="mt-3 flex flex-wrap gap-2">
                        {/* El Médico solo carga derivaciones: no edita ni cambia estados. */}
                        {user?.rol !== 'MEDICO' && (
                          <>
                            <button
                              type="button"
                              onClick={() => setEditarPaciente(derivacion)}
                              className="ccr-control-button-primary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
                            >
                              <FiEdit3 size={12} />
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => setCambiarEstadoPaciente(derivacion)}
                              className="ccr-control-button inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
                            >
                              <FiRefreshCw size={12} />
                              {derivacion.estado === 'INGRESADO' ? 'Egresar' : 'Estado'}
                            </button>
                          </>
                        )}
                        {puedeRegistrarLlamado && (
                          <button
                            type="button"
                            onClick={() => setRegistrarContactoPaciente(derivacion)}
                            className="ccr-control-button inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
                          >
                            <FiPhone size={12} />
                            Llamado
                          </button>
                        )}
                      </div>

                      {/* Timeline de movimientos: línea suave con gradiente y punto por estado */}
                      {derivacion.movimientos.length > 0 && (
                        <div
                          className="relative mt-4 space-y-3 pl-5"
                          style={{
                            backgroundImage: `linear-gradient(to bottom, ${estCol}33, ${estCol}10)`,
                            backgroundSize: '2px 100%',
                            backgroundPosition: '3px 0',
                            backgroundRepeat: 'no-repeat',
                          }}
                        >
                          {derivacion.movimientos.map((mov) => {
                            const movCol = ESTADO_HEX[mov.estado_nuevo as Estado] ?? estCol
                            return (
                              <div key={mov.id} className="relative">
                                <span
                                  className="absolute -left-5 top-1 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--bg-elevated)]"
                                  style={{ backgroundColor: movCol }}
                                />
                                <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                                  <span className="text-xs font-bold text-[color:var(--text-primary)]">
                                    {mov.estado_anterior
                                      ? `${ESTADO_LABELS[mov.estado_anterior as keyof typeof ESTADO_LABELS] || mov.estado_anterior} → ${ESTADO_LABELS[mov.estado_nuevo as keyof typeof ESTADO_LABELS]}`
                                      : ESTADO_LABELS[mov.estado_nuevo as keyof typeof ESTADO_LABELS]}
                                  </span>
                                  <span className="font-mono text-[10px] font-semibold text-[color:var(--text-muted)]">
                                    {new Date(mov.fecha).toLocaleDateString('es-CL')}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-[11px] text-[color:var(--text-muted)]">
                                  <span className="font-semibold text-[color:var(--text-secondary)]">{mov.usuario_nombre || 'Sistema'}</span>
                                  {mov.notas ? ` · ${mov.notas}` : ''}
                                </p>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          </section>
        </div>
      </div>

      {/* Modals */}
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

      {cambiarEstadoPaciente && user && (
        <CambiarEstadoModal
          paciente={cambiarEstadoPaciente}
          rol={user.rol}
          onClose={() => setCambiarEstadoPaciente(null)}
          onConfirm={async (estado, notas) => {
            await handleCambiarEstado(estado, notas)
            setCambiarEstadoPaciente(null)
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
    </div>
  )
}

/** Tarjeta KPI grande: número/texto grande + etiqueta corta + ícono con acento de color. */
function Kpi({
  icono, valor, texto, etiqueta, color,
}: {
  icono: React.ReactNode
  valor?: number
  texto?: string
  etiqueta: string
  color: string
}) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-[var(--bg-elevated)] p-3">
      <span
        className="flex h-9 w-9 items-center justify-center rounded-xl text-white"
        style={{ backgroundColor: color }}
      >
        {icono}
      </span>
      <div className="min-w-0">
        <p className="truncate text-2xl font-extrabold leading-none text-[color:var(--text-primary)]">
          {texto ?? valor}
        </p>
        <p className="mt-1 truncate text-[11px] font-semibold uppercase tracking-wide text-[color:var(--text-muted)]">
          {etiqueta}
        </p>
      </div>
    </div>
  )
}

/** Dato etiqueta/valor con ícono dentro del panel de datos del paciente. */
function Dato({ icono, etiqueta, children }: { icono: React.ReactNode; etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <span className="mt-0.5 text-[color:var(--text-muted)]">{icono}</span>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">{etiqueta}</p>
        <p className="truncate text-sm text-[color:var(--text-secondary)]">{children}</p>
      </div>
    </div>
  )
}

/** Etiqueta corta + valor para los datos clave de cada derivación. */
function Mini({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  if (!valor) return null
  return (
    <span>
      <span className="font-semibold text-[color:var(--text-muted)]">{etiqueta}:</span> {valor}
    </span>
  )
}
