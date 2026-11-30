'use client'

import { useCallback, useMemo, useState } from 'react'
import { useCargaAlMontar } from '@/lib/useCargaAlMontar'
import { FiAlertTriangle, FiDownload, FiFilter, FiRefreshCw, FiSearch, FiX } from 'react-icons/fi'
import { esEncargado } from '@/lib/roles'
import { descargarBlob, normalizeRut, normalizeSearchText } from '@/lib/utils'
import { formatearRut } from '@/lib/rut'
import { useAuth } from '@/lib/auth-context'
import { api } from '@/lib/api'
import { unwrapResults } from '@/lib/swr'
import type { Estado, Paciente, PaginatedResponse } from '@/lib/types'
import { CATEGORIA_LABELS, ESTADO_LABELS, PRIORIDAD_LABELS } from '@/lib/types'
import FichaPaciente from '@/components/FichaPaciente'
import NivelNeutro from '@/components/NivelNeutro'
import SectorBadge from '@/components/SectorBadge'
import EncabezadoFiltrable, { useFiltrosColumna, type ColumnaFiltrable } from '@/components/FiltroEncabezado'
import { TONO_CATEGORIA } from '@/components/AgendaGrid'
import EmptyState from '@/components/EmptyState'
import MenuAcciones from '@/components/MenuAcciones'
import FiltroPildoras from '@/components/FiltroPildoras'
import { TableSkeleton } from '@/components/Skeleton'

type EgresoState = Extract<Estado, 'ALTA_MEDICA' | 'EGRESO_VOLUNTARIO' | 'EGRESO_ADMINISTRATIVO' | 'ABANDONO' | 'DERIVADO'>

const EGRESO_STATES: EgresoState[] = [
  'ALTA_MEDICA',
  'EGRESO_VOLUNTARIO',
  'EGRESO_ADMINISTRATIVO',
  'ABANDONO',
  'DERIVADO',
]

const MESES = [
  { value: '', label: 'Todos los meses' },
  { value: '1', label: 'Enero' },
  { value: '2', label: 'Febrero' },
  { value: '3', label: 'Marzo' },
  { value: '4', label: 'Abril' },
  { value: '5', label: 'Mayo' },
  { value: '6', label: 'Junio' },
  { value: '7', label: 'Julio' },
  { value: '8', label: 'Agosto' },
  { value: '9', label: 'Septiembre' },
  { value: '10', label: 'Octubre' },
  { value: '11', label: 'Noviembre' },
  { value: '12', label: 'Diciembre' },
]

function toCapitalizedWords(value: string) {
  const normalized = String(value ?? '')
    .trim()
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('es-CL')
  return normalized.replace(/\p{L}+/gu, (word) => {
    const [first = '', ...rest] = Array.from(word)
    return `${first.toLocaleUpperCase('es-CL')}${rest.join('')}`
  })
}

function calcularDiasDesde(fecha: string | null | undefined) {
  if (!fecha) return null
  const inicio = new Date(`${fecha}T00:00:00`)
  if (Number.isNaN(inicio.getTime())) return null

  const hoy = new Date()
  hoy.setHours(0, 0, 0, 0)
  const diffMs = hoy.getTime() - inicio.getTime()
  if (diffMs < 0) return 0
  return Math.floor(diffMs / 86400000)
}

function calcularDiferenciaDias(
  desde: string | null | undefined,
  hasta: string | null | undefined,
) {
  if (!desde || !hasta) return null
  const inicio = new Date(`${desde}T00:00:00`)
  const fin = new Date(`${hasta}T00:00:00`)
  if (Number.isNaN(inicio.getTime()) || Number.isNaN(fin.getTime())) return null

  const diffMs = fin.getTime() - inicio.getTime()
  if (diffMs < 0) return 0
  return Math.floor(diffMs / 86400000)
}

const NIVEL_GRAVEDAD = { ALTA: 3, MEDIANA: 2, MODERADA: 1, LICENCIA_MEDICA: 0 } as const

const fechaEgreso = (p: Paciente) =>
  p.fecha_egreso ? new Date(`${p.fecha_egreso}T00:00:00`).toLocaleDateString('es-CL') : 'Sin fecha'

/** Columnas con filtro en el encabezado: el valor es lo que se ve en la celda. */
const COLUMNAS_FILTRO: ColumnaFiltrable<Paciente>[] = [
  { id: 'nombre', valor: (p) => toCapitalizedWords(p.nombre) },
  { id: 'rut', valor: (p) => formatearRut(p.rut) },
  { id: 'responsable', valor: (p) => toCapitalizedWords(p.responsable_nombre ?? p.kine_asignado_nombre ?? 'Sin asignar') },
  { id: 'sector', valor: (p) => p.sector_cesfam || '—' },
  { id: 'sector_oficial', valor: (p) => p.sector_oficial || '—' },
  { id: 'diagnostico', valor: (p) => p.diagnostico || 'Sin diagnóstico' },
  { id: 'gravedad', valor: (p) => PRIORIDAD_LABELS[p.prioridad] ?? p.prioridad },
  { id: 'categoria', valor: (p) => toCapitalizedWords(CATEGORIA_LABELS[p.categoria] ?? p.categoria) },
  { id: 'tipo', valor: (p) => ESTADO_LABELS[p.estado] ?? p.estado },
  { id: 'fecha', valor: fechaEgreso },
  { id: 'observacion', valor: (p) => (esFallecido(p) ? 'Fallecido' : p.observaciones ? 'Con observación' : 'Sin observación') },
  { id: 'dias', valor: (p) => `${calcularDiasAtendido(p)}d` },
]

function calcularDiasAtendido(paciente: Paciente) {
  if (!paciente.fecha_ingreso) return paciente.dias_en_lista
  const diasAtendido = calcularDiferenciaDias(
    paciente.fecha_ingreso,
    paciente.fecha_egreso ?? paciente.fecha_cambio_estado,
  )
  if (diasAtendido !== null) return diasAtendido

  const diasDesdeIngreso = calcularDiasDesde(paciente.fecha_ingreso)
  return diasDesdeIngreso ?? paciente.dias_en_lista
}

/** Egreso por fallecimiento (marcado al cruzar con el histórico de Tomé). */
function esFallecido(paciente: Paciente) {
  return /FALLECID/i.test(paciente.observaciones ?? '')
}

export default function EgresosPage() {
  const { user } = useAuth()
  const [pacientes, setPacientes] = useState<Paciente[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [filtroEstado, setFiltroEstado] = useState<EgresoState | ''>('')
  const [filtroKine, setFiltroKine] = useState('')
  const [filtroMes, setFiltroMes] = useState('')
  const [filtroAnio, setFiltroAnio] = useState(String(new Date().getFullYear()))
  const [showTableFilters, setShowTableFilters] = useState(false)
  const [seleccionado, setSeleccionado] = useState<Paciente | null>(null)

  const traer = useCallback(async () => {
    try {
      // El profesional ve sus egresos; el encargado y el administrador, todos.
      if (user?.rol === 'KINE' && !esEncargado(user)) {
        const data = await api.get<Paciente[] | PaginatedResponse<Paciente>>('/pacientes/?solo_mios=1')
        setPacientes(unwrapResults(data).filter((p) => EGRESO_STATES.includes(p.estado as EgresoState)))
      } else {
        const data = await api.get<Paciente[] | PaginatedResponse<Paciente>>('/pacientes/?is_egreso=1')
        setPacientes(unwrapResults(data))
      }
    } catch {
      setPacientes([])
      setError('No se pudo cargar el historial de egresos.')
    } finally {
      setLoading(false)
    }
  }, [user])

  const cargar = useCallback(async () => {
    setLoading(true)
    setError('')
    await traer()
  }, [traer])

  useCargaAlMontar(traer)

  const kineOptions = useMemo(
    () =>
      Array.from(
        new Set(
          pacientes
            .map((p) => p.kine_asignado_nombre?.trim())
            .filter((value): value is string => Boolean(value)),
        ),
      ).sort((a, b) => a.localeCompare(b, 'es')),
    [pacientes],
  )

  const pacientesBaseFiltrados = useMemo(() => {
    const queryText = normalizeSearchText(search)
    const queryRut = normalizeRut(search)

    return pacientes
      .filter((p) => {
        if (filtroKine && (p.kine_asignado_nombre ?? '') !== filtroKine) return false
        if (filtroMes || filtroAnio) {
          if (!p.fecha_egreso) return false
          const fechaEgreso = new Date(`${p.fecha_egreso}T00:00:00`)
          if (Number.isNaN(fechaEgreso.getTime())) return false
          if (filtroMes && fechaEgreso.getMonth() + 1 !== Number(filtroMes)) return false
          if (filtroAnio && fechaEgreso.getFullYear() !== Number(filtroAnio)) return false
        }

        if (!queryText && !queryRut) return true

        const matchesText =
          normalizeSearchText(p.nombre).includes(queryText) ||
          normalizeSearchText(p.id_ccr).includes(queryText) ||
          normalizeSearchText(p.diagnostico).includes(queryText) ||
          normalizeSearchText(p.sector_cesfam).includes(queryText) ||
          normalizeSearchText(p.sector_oficial).includes(queryText) ||
          normalizeSearchText(p.kine_asignado_nombre ?? '').includes(queryText) ||
          normalizeSearchText(p.responsable_nombre ?? '').includes(queryText) ||
          normalizeSearchText(p.observaciones ?? '').includes(queryText)
        const matchesRut = Boolean(queryRut) && normalizeRut(p.rut).includes(queryRut)

        return matchesText || matchesRut
      })
  }, [pacientes, filtroAnio, filtroKine, filtroMes, search])

  const pacientesFiltrados = useMemo(
    () =>
      pacientesBaseFiltrados
        .filter((p) => (filtroEstado ? p.estado === filtroEstado : true))
        .sort((a, b) => calcularDiasAtendido(b) - calcularDiasAtendido(a)),
    [pacientesBaseFiltrados, filtroEstado],
  )

  // Filtros en el encabezado de cada columna, sobre lo que dejan los filtros de arriba.
  const filtrosColumna = useFiltrosColumna(pacientesFiltrados, COLUMNAS_FILTRO)
  const filasTabla = filtrosColumna.filtradas

  const resumenEgresos = useMemo(
    () =>
      EGRESO_STATES.map((estado) => ({
        estado,
        total: pacientesBaseFiltrados.filter((paciente) => paciente.estado === estado).length,
      })),
    [pacientesBaseFiltrados],
  )

  const activeFilterCount = [
    search.trim(),
    filtroEstado,
    filtroKine,
    filtroMes,
    filtroAnio,
  ].filter(Boolean).length

  const indicadores = useMemo(() => {
    const total = pacientesFiltrados.length
    const altas = pacientesFiltrados.filter((p) => p.estado === 'ALTA_MEDICA').length
    const dias = pacientesFiltrados.map(calcularDiasAtendido).filter((d) => Number.isFinite(d))
    const fallecidos = pacientesFiltrados.filter((p) => esFallecido(p)).length
    return {
      total,
      altasPct: total ? Math.round((altas / total) * 100) : 0,
      promedioDias: dias.length ? Math.round(dias.reduce((a, b) => a + b, 0) / dias.length) : 0,
      abandonos: pacientesFiltrados.filter((p) => p.estado === 'ABANDONO').length,
      fallecidos,
    }
  }, [pacientesFiltrados])

  const [exportando, setExportando] = useState(false)

  async function exportarExcel() {
    setExportando(true)
    try {
      const params = new URLSearchParams()
      params.set('estado', (filtroEstado ? [filtroEstado] : EGRESO_STATES).join(','))
      if (search.trim()) params.set('search', search.trim())
      if (user?.rol === 'KINE' && !esEncargado(user)) params.set('solo_mios', '1')
      const blob = await api.getBlob(`/pacientes/exportar/?${params.toString()}`)
      descargarBlob(blob, `egresos-ccr-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}.xlsx`)
    } catch {
      setError('No se pudo exportar el historial de egresos.')
    } finally {
      setExportando(false)
    }
  }

  function clearFilters() {
    setSearch('')
    setFiltroEstado('')
    setFiltroKine('')
    setFiltroMes('')
    setFiltroAnio(String(new Date().getFullYear()))
  }

  if (!user) return null

  return (
    <div className="ccr-page-fill space-y-3 text-[13px]">
      <header className="ccr-waitlist-toolbar ccr-panel rounded-2xl p-4 sm:p-5">
        <h1 className="sr-only">Historial de egresos</h1>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
            <div className="relative order-1 min-w-0 flex-1 sm:max-w-sm">
              <FiSearch
                className="ccr-waitlist-search-icon pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
                size={15}
              />
              <input
                type="text"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.preventDefault()
                }}
                placeholder="Buscar nombre, RUT, sector o diagnóstico"
                className="ccr-control-input w-full pl-9 pr-3"
                aria-label="Buscar egresos"
              />
            </div>
            <div className="order-1 w-52 shrink-0">
              <FiltroPildoras
                ariaLabel="Filtrar egresos por estado"
                valor={filtroEstado}
                onChange={(v) => setFiltroEstado(v as typeof filtroEstado)}
                opciones={[
                  { value: '', label: 'Todos', total: pacientesBaseFiltrados.length },
                  ...resumenEgresos.map(({ estado, total }) => ({ value: estado, label: ESTADO_LABELS[estado], total })),
                ]}
              />
            </div>
            <button
              type="button"
              onClick={() => setShowTableFilters((open) => !open)}
              className="ccr-control-button order-2 ml-auto"
              aria-expanded={showTableFilters}
              aria-controls="egresos-table-filters"
            >
              <FiFilter size={13} aria-hidden="true" />
              Filtros
              {activeFilterCount > 0 && (
                <span className="rounded-full bg-blue-500 px-1.5 text-[10px] font-bold leading-4 text-white">{activeFilterCount}</span>
              )}
            </button>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearFilters}
                aria-label="Quitar todos los filtros"
                title="Quitar filtros"
                className="order-2 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-white text-red-600 outline-none transition-colors hover:bg-red-50 focus-visible:ring-2 focus-visible:ring-red-500/30 dark:border-red-900/60 dark:bg-transparent dark:text-red-300"
              >
                <FiX size={15} aria-hidden="true" />
              </button>
            )}
            <div className="order-2">
              <MenuAcciones
                acciones={[
                  {
                    label: 'Actualizar',
                    detalle: 'Vuelve a cargar los egresos',
                    tono: 'azul',
                    icon: <FiRefreshCw size={13} aria-hidden="true" />,
                    onClick: () => void cargar(),
                  },
                  {
                    label: exportando ? 'Exportando…' : 'Exportar Excel',
                    detalle: 'Descarga lo que ves en la tabla',
                    tono: 'verde',
                    icon: <FiDownload size={13} aria-hidden="true" />,
                    onClick: () => void exportarExcel(),
                    disabled: exportando,
                  },
                ]}
              />
            </div>
          </div>

          {showTableFilters && (
            <div id="egresos-table-filters" className="border-t border-slate-100 pt-3 dark:border-ink-black-700">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                <label className="text-[11px] font-semibold text-slate-500">
                  Responsable
                  <select
                    value={filtroKine}
                    onChange={(event) => setFiltroKine(event.target.value)}
                    className="ccr-control-input mt-1 w-full px-3 py-2 text-xs"
                  >
                    <option value="">Todos</option>
                    {kineOptions.map((kine) => (
                      <option key={kine} value={kine}>
                        {toCapitalizedWords(kine)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-[11px] font-semibold text-slate-500">
                  Mes
                  <select
                    value={filtroMes}
                    onChange={(event) => setFiltroMes(event.target.value)}
                    className="ccr-control-input mt-1 w-full px-3 py-2 text-xs"
                  >
                    {MESES.map((mes) => (
                      <option key={mes.value || 'todos'} value={mes.value}>
                        {mes.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-[11px] font-semibold text-slate-500">
                  Año
                  <input
                    type="number"
                    value={filtroAnio}
                    onChange={(event) => setFiltroAnio(event.target.value)}
                    className="ccr-control-input mt-1 w-full px-3 py-2 text-xs"
                    placeholder="Año"
                    aria-label="Año de egreso"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      </header>

      <section className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        {[
          { label: 'Egresos en la vista', valor: indicadores.total, tono: 'text-slate-900 dark:!text-white' },
          { label: 'Alta médica', valor: `${indicadores.altasPct}%`, tono: 'text-slate-900 dark:!text-white' },
          { label: 'Días promedio de atención', valor: indicadores.promedioDias, tono: 'text-slate-900 dark:!text-white' },
          { label: 'Abandonos', valor: indicadores.abandonos, tono: 'text-slate-900 dark:!text-white' },
          { label: 'Fallecidos', valor: indicadores.fallecidos, tono: 'text-slate-900 dark:!text-white' },
        ].map((kpi) => (
          <div key={kpi.label} className="ccr-panel rounded-2xl px-4 py-3">
            <p className={`text-2xl font-extrabold tabular-nums leading-none ${kpi.tono}`}>{kpi.valor}</p>
            <p className="mt-1.5 text-[11px] font-semibold text-[var(--text-muted)]">{kpi.label}</p>
          </div>
        ))}
      </section>

      {error && (
        <EmptyState variant="error" compact message={error} />
      )}

      {loading ? (
        <div className="ccr-fill ccr-panel ccr-data-table ccr-operational-table rounded-lg bg-white p-4">
          <TableSkeleton rows={6} />
        </div>
      ) : (
        <section className="ccr-fill ccr-panel ccr-data-table ccr-operational-table relative overflow-hidden rounded-lg bg-white dark:bg-[#0f0f10]">
          <div className="ccr-table-scroll overflow-auto border-b border-gray-100 [animation:tableFadeIn_260ms_ease-out] dark:border-[#262626]">
            <table className="w-full min-w-[1660px] table-fixed border-collapse text-[12px]">
              <colgroup>
                <col style={{ width: 180 }} />
                <col style={{ width: 110 }} />
                <col style={{ width: 150 }} />
                <col style={{ width: 150 }} />
                <col style={{ width: 150 }} />
                <col style={{ width: 210 }} />
                <col style={{ width: 100 }} />
                <col style={{ width: 105 }} />
                <col style={{ width: 125 }} />
                <col style={{ width: 110 }} />
                <col style={{ width: 210 }} />
                <col style={{ width: 70 }} />
              </colgroup>
              <thead className="sticky top-0 z-10">
                <tr className="ccr-table-head border-b border-gray-200 bg-gray-50/80 dark:border-[#262626] dark:bg-[#202020]">
                  <th className="border-r border-gray-200 px-2 py-1.5 text-left font-semibold text-gray-700 dark:border-[#262626] dark:text-ink-black-100">
                    <EncabezadoFiltrable label="Paciente" opciones={filtrosColumna.opciones("nombre")} seleccion={filtrosColumna.filtros["nombre"] ?? []} onCambiar={(v) => filtrosColumna.cambiar("nombre", v)} />
                  </th>
                  <th className="border-r border-gray-200 px-2 py-1.5 text-left font-semibold text-gray-700 dark:border-[#262626] dark:text-ink-black-100">
                    <EncabezadoFiltrable label="RUT" opciones={filtrosColumna.opciones("rut")} seleccion={filtrosColumna.filtros["rut"] ?? []} onCambiar={(v) => filtrosColumna.cambiar("rut", v)} />
                  </th>
                  <th className="border-r border-gray-200 px-2 py-1.5 text-left font-semibold text-gray-700 dark:border-[#262626] dark:text-ink-black-100">
                    <EncabezadoFiltrable label="Responsable CCR" opciones={filtrosColumna.opciones("responsable")} seleccion={filtrosColumna.filtros["responsable"] ?? []} onCambiar={(v) => filtrosColumna.cambiar("responsable", v)} />
                  </th>
                  <th className="border-r border-gray-200 px-2 py-1.5 text-left font-semibold text-gray-700 dark:border-[#262626] dark:text-ink-black-100">
                    <EncabezadoFiltrable label="Sector" opciones={filtrosColumna.opciones("sector")} seleccion={filtrosColumna.filtros["sector"] ?? []} onCambiar={(v) => filtrosColumna.cambiar("sector", v)} />
                  </th>
                  <th className="border-r border-gray-200 px-2 py-1.5 text-left font-semibold text-gray-700 dark:border-[#262626] dark:text-ink-black-100">
                    <EncabezadoFiltrable label="Sector territorial" opciones={filtrosColumna.opciones("sector_oficial")} seleccion={filtrosColumna.filtros["sector_oficial"] ?? []} onCambiar={(v) => filtrosColumna.cambiar("sector_oficial", v)} />
                  </th>
                  <th className="border-r border-gray-200 px-2 py-1.5 text-left font-semibold text-gray-700 dark:border-[#262626] dark:text-ink-black-100">
                    <EncabezadoFiltrable label="Diagnóstico" opciones={filtrosColumna.opciones("diagnostico")} seleccion={filtrosColumna.filtros["diagnostico"] ?? []} onCambiar={(v) => filtrosColumna.cambiar("diagnostico", v)} />
                  </th>
                  <th className="border-r border-gray-200 px-2 py-1.5 text-left font-semibold text-gray-700 dark:border-[#262626] dark:text-ink-black-100">
                    <EncabezadoFiltrable label="Gravedad" opciones={filtrosColumna.opciones("gravedad")} seleccion={filtrosColumna.filtros["gravedad"] ?? []} onCambiar={(v) => filtrosColumna.cambiar("gravedad", v)} />
                  </th>
                  <th className="border-r border-gray-200 px-2 py-1.5 text-left font-semibold text-gray-700 dark:border-[#262626] dark:text-ink-black-100">
                    <EncabezadoFiltrable label="Categoría" opciones={filtrosColumna.opciones("categoria")} seleccion={filtrosColumna.filtros["categoria"] ?? []} onCambiar={(v) => filtrosColumna.cambiar("categoria", v)} />
                  </th>
                  <th className="border-r border-gray-200 px-2 py-1.5 text-left font-semibold text-gray-700 dark:border-[#262626] dark:text-ink-black-100">
                    <EncabezadoFiltrable label="Tipo egreso" opciones={filtrosColumna.opciones("tipo")} seleccion={filtrosColumna.filtros["tipo"] ?? []} onCambiar={(v) => filtrosColumna.cambiar("tipo", v)} />
                  </th>
                  <th className="border-r border-gray-200 px-2 py-1.5 text-left font-semibold text-gray-700 dark:border-[#262626] dark:text-ink-black-100">
                    <EncabezadoFiltrable label="Fecha egreso" opciones={filtrosColumna.opciones("fecha")} seleccion={filtrosColumna.filtros["fecha"] ?? []} onCambiar={(v) => filtrosColumna.cambiar("fecha", v)} />
                  </th>
                  <th className="border-r border-gray-200 px-2 py-1.5 text-left font-semibold text-gray-700 dark:border-[#262626] dark:text-ink-black-100">
                    <EncabezadoFiltrable label="Observación operativa" opciones={filtrosColumna.opciones("observacion")} seleccion={filtrosColumna.filtros["observacion"] ?? []} onCambiar={(v) => filtrosColumna.cambiar("observacion", v)} />
                  </th>
                  <th className="border-r border-gray-200 px-2 py-1.5 text-center font-semibold text-gray-700 dark:border-[#262626] dark:text-ink-black-100">
                    <EncabezadoFiltrable label="Días" alinear="center" opciones={filtrosColumna.opciones("dias")} seleccion={filtrosColumna.filtros["dias"] ?? []} onCambiar={(v) => filtrosColumna.cambiar("dias", v)} />
                  </th>
                </tr>
              </thead>
              <tbody className="ccr-stagger">
                {filasTabla.length === 0 ? (
                  <tr className="bg-white dark:bg-[#151515]">
                    <td colSpan={12} className="h-[260px] border-r border-gray-100 px-4 py-6 align-middle dark:border-[#262626]">
                      <EmptyState
                        variant="search"
                        compact
                        message="No hay egresos que coincidan con los filtros."
                      />
                    </td>
                  </tr>
                ) : filasTabla.map((paciente) => {
                  const diasAtendido = calcularDiasAtendido(paciente)

                  return (
                    <tr
                      key={paciente.id}
                      className="ccr-table-row cursor-pointer border-b border-gray-100 bg-white transition hover:bg-blue-50/50 dark:border-[#262626] dark:bg-[#151515] dark:hover:bg-[#202020]"
                      onClick={() => setSeleccionado(paciente)}
                    >
                      <td className="max-w-[190px] border-r border-gray-100 px-2 py-1 align-middle dark:border-[#262626]">
                        <div className="truncate font-bold text-gray-900 dark:text-white">
                          {toCapitalizedWords(paciente.nombre)}
                        </div>
                      </td>
                      <td className="whitespace-nowrap border-r border-gray-100 px-2 py-1 align-middle font-mono text-gray-600 dark:border-[#262626] dark:text-ink-black-200">
                        {formatearRut(paciente.rut)}
                      </td>
                      <td className="max-w-[150px] border-r border-gray-100 px-2 py-1 align-middle text-gray-700 dark:border-[#262626] dark:text-ink-black-100">
                        <div className="truncate">
                          {toCapitalizedWords(paciente.responsable_nombre ?? paciente.kine_asignado_nombre ?? 'Sin asignar')}
                        </div>
                      </td>
                      <td className="max-w-[150px] border-r border-gray-100 px-2 py-1 align-middle text-gray-600 dark:border-[#262626] dark:text-ink-black-200">
                        <SectorBadge sector={paciente.sector_cesfam || '-'} />
                      </td>
                      <td className="max-w-[150px] border-r border-gray-100 px-2 py-1 align-middle text-gray-600 dark:border-[#262626] dark:text-ink-black-200">
                        <div className="truncate" title={paciente.sector_oficial || '-'}>
                          {paciente.sector_oficial || '-'}
                        </div>
                      </td>
                      <td className="max-w-[210px] border-r border-gray-100 px-2 py-1 align-middle text-gray-600 dark:border-[#262626] dark:text-ink-black-200">
                        <div className="truncate" title={paciente.diagnostico || 'Sin diagnóstico'}>
                          {paciente.diagnostico || 'Sin diagnóstico'}
                        </div>
                      </td>
                      <td className="border-r border-gray-100 px-2 py-1 align-middle dark:border-[#262626]">
                        <NivelNeutro
                          nivel={NIVEL_GRAVEDAD[paciente.prioridad] ?? 0}
                          label={PRIORIDAD_LABELS[paciente.prioridad] ?? paciente.prioridad}
                        />
                      </td>
                      <td className="border-r border-gray-100 px-2 py-1 align-middle text-gray-600 dark:border-[#262626] dark:text-ink-black-200">
                        <span
                          className={`inline-flex max-w-full items-center gap-1.5 truncate rounded-md border px-2 py-0.5 text-[11px] font-bold text-slate-800 dark:text-ink-black-100 ${TONO_CATEGORIA[paciente.categoria]?.bg ?? ''} ${TONO_CATEGORIA[paciente.categoria]?.border ?? 'border-slate-200'}`}
                        >
                          <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${TONO_CATEGORIA[paciente.categoria]?.dot ?? 'bg-slate-400'}`} />
                          <span className="truncate">{toCapitalizedWords(CATEGORIA_LABELS[paciente.categoria] ?? paciente.categoria)}</span>
                        </span>
                      </td>
                      <td className="border-r border-gray-100 px-2 py-1 align-middle dark:border-[#262626]">
                        <span className="font-semibold text-slate-700 dark:text-ink-black-100">{ESTADO_LABELS[paciente.estado] ?? paciente.estado}</span>
                      </td>
                      <td className="whitespace-nowrap border-r border-gray-100 px-2 py-1 align-middle font-semibold text-gray-700 dark:border-[#262626] dark:text-white">
                        {fechaEgreso(paciente)}
                      </td>
                      <td className="max-w-[220px] border-r border-gray-100 px-2 py-1 align-middle text-gray-600 dark:border-[#262626] dark:text-ink-black-200">
                        <div className="flex items-center gap-1.5">
                          {esFallecido(paciente) && (
                            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-slate-900 dark:text-white">
                              <FiAlertTriangle size={11} aria-hidden="true" /> Fallecido ·
                            </span>
                          )}
                          <span className="line-clamp-1" title={paciente.observaciones || ''}>
                            {paciente.observaciones || 'Sin observación registrada'}
                          </span>
                        </div>
                      </td>
                      <td className="border-r border-gray-100 px-2 py-1 align-middle text-center font-semibold text-gray-700 dark:border-[#262626] dark:text-white">
                        {diasAtendido}d
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-1 border-t border-gray-200 bg-gray-50/50 px-4 py-2 text-[11px] font-medium text-gray-600 dark:border-[#262626] dark:bg-[#0f0f10] dark:text-ink-black-200 sm:flex-row sm:items-center sm:justify-between">
            <p>
              {filasTabla.length} egreso
              {filasTabla.length !== 1 ? 's' : ''} en la tabla
              {filtrosColumna.activos > 0 && (
                <button type="button" onClick={filtrosColumna.limpiar} className="ml-2 font-bold text-blue-700 hover:underline dark:text-blue-300">
                  Quitar filtros de columnas ({filtrosColumna.activos})
                </button>
              )}
            </p>
            <p className="text-slate-500 dark:text-[color:var(--text-muted)]">
              Mostrando {filasTabla.length} de {pacientes.length}
            </p>
          </div>
        </section>
      )}

      {seleccionado && (
        <FichaPaciente
          paciente={seleccionado}
          usuario={user}
          onClose={() => setSeleccionado(null)}
          onRefresh={() => {
            void cargar()
            setSeleccionado(null)
          }}
        />
      )}
    </div>
  )
}
