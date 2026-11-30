"use client";

import { startTransition, Suspense, useDeferredValue, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  FiAlertTriangle,
  FiArrowLeft,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiEye,
  FiRotateCcw,
  FiSearch,
  FiUserX,
  FiX,
} from "react-icons/fi";
import BadgeEstado from "@/components/BadgeEstado";
import BotonActualizar from "@/components/BotonActualizar";
import BotonCopiar from "@/components/BotonCopiar";
import PistaAyuda from "@/components/PistaAyuda";
import SelectFiltro from "@/components/SelectFiltro";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { getErrorMessage } from "@/lib/errors";
import {
  AYUDA_RIESGO,
  enRiesgo,
  ESTADOS_AGENDABLES,
  esVistaInasistencias,
  justificarInasistencia,
  MOTIVOS_FRECUENTES,
  NIVEL_RIESGO,
  VISTAS_INASISTENCIAS,
  type VistaInasistencias,
} from "@/lib/inasistencias";
import { formatearRut, limpiarRut } from "@/lib/rut";
import { useAPI } from "@/lib/swr";
import { useToast } from "@/lib/toast-context";
import type { InasistenciaDetalle, InasistenciaPacienteResumen, InasistenciasResumen, Paciente } from "@/lib/types";
import { formatearFecha, formatearFechaHoraCorta, nombreLegible } from "@/lib/utils";

const FichaPaciente = dynamic(() => import("@/components/FichaPaciente"), { ssr: false });
const ProximaAtencionModal = dynamic(() => import("@/components/ProximaAtencionModal"), { ssr: false });

const PERIODOS = [
  { value: "", label: "Todo el historial" },
  { value: "30", label: "Últimos 30 días" },
  { value: "90", label: "Últimos 90 días" },
  { value: "365", label: "Último año" },
];

function hace(dias: number) {
  const f = new Date();
  f.setDate(f.getDate() - dias);
  return f.toISOString().slice(0, 10);
}

/** Días desde una fecha AAAA-MM-DD hasta hoy, en palabras cortas. */
function haceCuanto(iso: string) {
  const dias = Math.round((Date.now() - new Date(`${iso}T12:00:00`).getTime()) / 86_400_000);
  if (dias <= 0) return "hoy";
  if (dias === 1) return "ayer";
  return `hace ${dias} días`;
}

/** Deslizamiento de la lista al cambiar de pestaña; `sentido` 1 = hacia la derecha. */
const DESLIZAR_LISTA = {
  entrar: (sentido: number) => ({ opacity: 0, x: sentido * 28 }),
  centro: { opacity: 1, x: 0, transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const } },
  salir: (sentido: number) => ({ opacity: 0, x: sentido * -28, transition: { duration: 0.14, ease: "easeIn" as const } }),
};

// =============================================================================
// Página
// =============================================================================

export default function InasistenciasPage() {
  return (
    <Suspense fallback={null}>
      <Inasistencias />
    </Suspense>
  );
}

function Inasistencias() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const reducir = useReducedMotion();

  const [periodo, setPeriodo] = useState("");
  const query = periodo ? `?desde=${hace(Number(periodo))}` : "";
  const { data, error, isLoading, mutate } = useAPI<InasistenciasResumen>(
    user ? `/pacientes/inasistencias-resumen/${query}` : null,
    { keepPreviousData: true },
  );

  // Se abre en "Todas", o en la pestaña que pida el enlace (?vista=riesgo, por
  // ejemplo, desde la antigua pantalla de Riesgo de abandono).
  const [vistaElegida, setVistaElegida] = useState<VistaInasistencias>(() => {
    const pedida = searchParams.get("vista");
    return esVistaInasistencias(pedida) ? pedida : "todas";
  });
  // La pastilla cambia al instante; la lista se dibuja en segundo plano.
  const vista = useDeferredValue(vistaElegida);
  const defVista = VISTAS_INASISTENCIAS.find((v) => v.id === vista)!;
  const indiceVista = VISTAS_INASISTENCIAS.findIndex((v) => v.id === vista);
  const [vistaPrevia, setVistaPrevia] = useState({ indice: indiceVista, sentido: 1 });
  if (vistaPrevia.indice !== indiceVista) {
    setVistaPrevia({ indice: indiceVista, sentido: indiceVista > vistaPrevia.indice ? 1 : -1 });
  }

  const [busqueda, setBusqueda] = useState("");
  const [kine, setKine] = useState("TODOS");
  const [seleccionId, setSeleccionId] = useState<number | null>(null);
  const [verDetalleMovil, setVerDetalleMovil] = useState(false);
  const [ficha, setFicha] = useState<Paciente | null>(null);
  const [agendando, setAgendando] = useState<Paciente | null>(null);

  const items = useMemo(() => data?.items ?? [], [data]);
  const kines = useMemo(
    () => Array.from(new Set(items.map((i) => i.kine_nombre || "Sin responsable"))).sort((a, b) => a.localeCompare(b, "es")),
    [items],
  );
  // Filtros comunes (búsqueda y responsable): alimentan las pestañas y sus contadores.
  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const qRut = limpiarRut(busqueda).toLowerCase();
    return items.filter((i) => {
      if (kine !== "TODOS" && (i.kine_nombre || "Sin responsable") !== kine) return false;
      if (!q) return true;
      return (
        i.nombre.toLowerCase().includes(q) ||
        (qRut.length > 2 && i.rut.toLowerCase().includes(qRut))
      );
    });
  }, [items, kine, busqueda]);
  const conteo = useMemo(
    () => Object.fromEntries(VISTAS_INASISTENCIAS.map((v) => [v.id, filtrados.filter(v.incluye).length])) as Record<VistaInasistencias, number>,
    [filtrados],
  );
  // Lo más urgente primero: más faltas sin justificar, luego mayor riesgo de
  // abandono y, a igualdad, la falta más reciente.
  const lista = useMemo(
    () =>
      filtrados
        .filter(defVista.incluye)
        .sort(
          (a, b) =>
            b.no_justificadas - a.no_justificadas ||
            (b.riesgo_score ?? 0) - (a.riesgo_score ?? 0) ||
            (b.ultima_fecha ?? "").localeCompare(a.ultima_fecha ?? ""),
        ),
    [filtrados, defVista],
  );
  const seleccionado = lista.find((i) => i.paciente_id === seleccionId) ?? lista[0] ?? null;

  function cambiarVista(id: VistaInasistencias) {
    if (id === vistaElegida) return;
    setVistaElegida(id);
    startTransition(() => setSeleccionId(null));
  }

  // Ficha y agenda necesitan el paciente completo, no solo el resumen.
  async function traerPaciente(id: number) {
    try {
      return await api.get<Paciente>(`/pacientes/${id}/`);
    } catch (e) {
      toast.error(getErrorMessage(e, "No se pudo cargar el paciente."));
      return null;
    }
  }

  if (!user) return null;
  const hayFiltros = !!busqueda || kine !== "TODOS";

  return (
    <div className="flex flex-col gap-3 text-[13px] lg:h-[max(560px,calc(100dvh-64px-2rem))]">
      <h1 className="sr-only">Inasistencias</h1>
      <div className="ccr-panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl">
        {/* Filtros */}
        <header className="flex shrink-0 flex-wrap items-center gap-2 px-5 py-4">
          <div className="relative min-w-[180px] flex-1 sm:max-w-sm">
            <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={14} aria-hidden="true" />
            <input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Nombre o RUT"
              aria-label="Buscar paciente"
              className="ccr-control-input w-full pl-9 pr-3"
            />
          </div>
          <div className="w-[190px]">
            <SelectFiltro label="Periodo" value={periodo} onChange={setPeriodo} opciones={PERIODOS} />
          </div>
          {kines.length > 1 && (
            <div className="w-[190px]">
              <SelectFiltro
                label="Responsable"
                value={kine}
                todos={{ value: "TODOS", label: "Todos" }}
                opciones={kines.map((k) => ({ value: k, label: k }))}
                onChange={setKine}
              />
            </div>
          )}
          {hayFiltros && (
            <button
              type="button"
              aria-label="Limpiar filtros"
              title="Limpiar filtros"
              onClick={() => {
                setBusqueda("");
                setKine("TODOS");
              }}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 text-red-600 outline-none hover:bg-red-50 focus-visible:ring-2 focus-visible:ring-red-500/30 dark:border-red-500/40 dark:text-red-300 dark:hover:bg-red-500/10"
            >
              <FiX size={14} aria-hidden="true" />
            </button>
          )}
          <div className="ml-auto">
            <BotonActualizar titulo="Actualizar inasistencias" onClick={() => mutate()} />
          </div>
        </header>

        {/* Pestañas */}
        <div className="flex shrink-0 items-center gap-3 border-t border-slate-200 bg-slate-50/60 px-5 py-2.5 dark:border-ink-black-600 dark:bg-ink-black-900/40">
          <div
            role="tablist"
            aria-label="Inasistencias"
            className="inline-flex min-w-0 max-w-full items-center gap-0.5 overflow-x-auto rounded-xl bg-slate-100 p-1 [scrollbar-width:none] dark:bg-ink-black-900 [&::-webkit-scrollbar]:hidden"
          >
            {VISTAS_INASISTENCIAS.map(({ id, label, ayuda }) => {
              const activa = vistaElegida === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={activa}
                  title={ayuda}
                  onClick={() => cambiarVista(id)}
                  className={`relative inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-lg px-3 text-xs font-bold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                    activa ? "text-white" : "text-slate-500 hover:text-slate-900 dark:text-ink-black-300 dark:hover:text-white"
                  }`}
                >
                  {activa && (
                    <motion.span
                      layoutId="inasistencias-tab-activo"
                      aria-hidden="true"
                      className={`absolute inset-0 rounded-lg shadow-sm bg-blue-500`}
                      transition={reducir ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 32, mass: 0.9 }}
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    {id === "riesgo" && <FiAlertTriangle size={11} aria-hidden="true" />}
                    {label}
                    <span
                      className={`rounded-full px-1.5 text-[10px] tabular-nums leading-4 ${
                        activa ? "bg-white/25 text-white" : "bg-slate-200/70 text-slate-600 dark:bg-ink-black-600 dark:text-ink-black-200"
                      }`}
                    >
                      {conteo[id]}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <PistaAyuda
            etiqueta="Cómo se usa esta pantalla"
            texto="Aquí llegan los pacientes que faltaron a una cita (marcado en la Agenda o en su ficha) y los ingresados con riesgo alto de abandono. Los de lista de espera o rescate con riesgo alto se trabajan en Llamados, donde aparecen primero y con la etiqueta Riesgo alto. Elige uno: a la derecha ves sus faltas y sus datos de contacto. Para darle una nueva cita, primero justifica todas sus faltas con el motivo; el botón Reagendar te guía falta por falta. Si no hay motivo y sigue faltando, evalúa el egreso por abandono desde Ver ficha."
          />
        </div>

        {error && (
          <p className="mx-4 mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
            {getErrorMessage(error, "No se pudieron cargar las inasistencias.")}
          </p>
        )}

        <div className="grid min-h-0 flex-1 grid-cols-1 border-t border-slate-200 dark:border-ink-black-600 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
          {/* Lista */}
          <section
            aria-label="Pacientes con inasistencias"
            className={`relative min-h-0 flex-col overflow-hidden lg:border-r lg:border-slate-200 dark:lg:border-ink-black-600 ${verDetalleMovil ? "hidden lg:flex" : "flex"}`}
          >
            <AnimatePresence mode="popLayout" initial={false} custom={vistaPrevia.sentido}>
              <motion.div
                key={vista}
                custom={vistaPrevia.sentido}
                variants={reducir ? undefined : DESLIZAR_LISTA}
                initial="entrar"
                animate="centro"
                exit="salir"
                className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-2"
              >
                {isLoading && !data ? (
                  <div className="space-y-2 p-1">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div key={i} className="h-[66px] animate-pulse rounded-xl bg-slate-100 dark:bg-ink-black-700" />
                    ))}
                  </div>
                ) : lista.length === 0 ? (
                  <div className="px-4 py-12 text-center">
                    <FiUserX className="mx-auto text-slate-300" size={26} aria-hidden="true" />
                    <p className="mt-2 text-sm font-bold text-slate-700 dark:text-ink-black-100">
                      {hayFiltros ? "Nadie coincide con los filtros" : defVista.vacio}
                    </p>
                    {items.length === 0 && !hayFiltros && (
                      <p className="mx-auto mt-1 max-w-xs text-xs font-medium text-slate-500 dark:text-ink-black-300">
                        Se registran desde la Agenda o desde la ficha del paciente ingresado, al marcar que no asistió.
                      </p>
                    )}
                  </div>
                ) : (
                  <ul className="space-y-1">
                    {lista.map((item, i) => (
                      <motion.li
                        key={item.paciente_id}
                        initial={reducir || i >= 15 ? false : { opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.18, delay: Math.min(i, 8) * 0.02 }}
                      >
                        <ItemPaciente
                          item={item}
                          activo={seleccionado?.paciente_id === item.paciente_id}
                          onClick={() => {
                            setSeleccionId(item.paciente_id);
                            setVerDetalleMovil(true);
                          }}
                        />
                      </motion.li>
                    ))}
                  </ul>
                )}
              </motion.div>
            </AnimatePresence>
            {lista.length > 0 && (
              <p className="hidden shrink-0 border-t border-slate-100 px-4 py-2 text-[11px] font-medium text-slate-500 dark:border-ink-black-700 dark:text-slate-400 lg:block">
                {lista.length} paciente{lista.length !== 1 ? "s" : ""} · {lista.reduce((n, i) => n + i.no_justificadas, 0)} sin justificar
              </p>
            )}
          </section>

          {/* Detalle */}
          <section
            aria-label="Paciente seleccionado"
            className={`min-h-0 flex-col lg:overflow-hidden ${verDetalleMovil ? "flex" : "hidden lg:flex"}`}
          >
            <AnimatePresence mode="wait" initial={false}>
              {seleccionado ? (
                <motion.div
                  key={seleccionado.paciente_id}
                  initial={reducir ? false : { opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={reducir ? undefined : { opacity: 0, x: -6 }}
                  transition={{ duration: 0.18, ease: "easeOut" }}
                  className="flex min-h-0 flex-1 flex-col"
                >
                  <Detalle
                    item={seleccionado}
                    onVolver={() => setVerDetalleMovil(false)}
                    onCambio={() => {
                      // Se queda en la misma persona aunque la lista se reordene.
                      setSeleccionId(seleccionado.paciente_id);
                      void mutate();
                    }}
                    onFicha={async () => {
                      const p = await traerPaciente(seleccionado.paciente_id);
                      if (p) setFicha(p);
                    }}
                    onAgendar={async () => {
                      const p = await traerPaciente(seleccionado.paciente_id);
                      if (p) setAgendando(p);
                    }}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="vacio"
                  initial={reducir ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={reducir ? undefined : { opacity: 0 }}
                  className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center"
                >
                  <FiUserX className="text-slate-300" size={30} aria-hidden="true" />
                  <p className="mt-2 text-sm font-bold text-slate-700 dark:text-ink-black-100">Sin paciente seleccionado</p>
                </motion.div>
              )}
            </AnimatePresence>
          </section>
        </div>
      </div>

      {ficha && (
        <FichaPaciente paciente={ficha} usuario={user} onClose={() => setFicha(null)} onRefresh={() => void mutate()} />
      )}
      {agendando && (
        <ProximaAtencionModal
          paciente={agendando}
          onClose={() => setAgendando(null)}
          successMessage={agendando.proxima_atencion ? "Atención reagendada." : "Atención agendada."}
          onConfirm={async (fechaHora, observacion) => {
            if (agendando.proxima_atencion) {
              await api.post(`/pacientes/${agendando.id}/reagendar-atencion/`, {
                fecha_programada: agendando.proxima_atencion,
                nueva_fecha: fechaHora,
                observacion: observacion || "Reagendada desde Inasistencias.",
              });
            } else {
              await api.post(`/pacientes/${agendando.id}/programar-atencion/`, { fecha_hora: fechaHora });
            }
            setAgendando(null);
            await mutate();
          }}
        />
      )}
    </div>
  );
}

// =============================================================================
// Lista
// =============================================================================

function tonoPendientes(n: number) {
  if (n >= 2) return "bg-slate-900 text-white dark:bg-white dark:text-ink-black-900 ring-transparent";
  if (n === 1) return "bg-white text-slate-800 ring-slate-300 dark:bg-transparent dark:text-ink-black-100 dark:ring-ink-black-500";
  return "bg-slate-100 text-slate-500 ring-slate-200 dark:bg-ink-black-700 dark:text-ink-black-300 dark:ring-ink-black-600";
}

function ItemPaciente({ item, activo, onClick }: { item: InasistenciaPacienteResumen; activo: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={activo ? "true" : undefined}
      className={`w-full rounded-xl border px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/30 ${
        activo
          ? "border-blue-300 bg-blue-50/70 dark:border-blue-500/50 dark:bg-blue-500/10"
          : "border-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-ink-black-600 dark:hover:bg-ink-black-700"
      }`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[13px] font-extrabold text-slate-900 dark:text-ink-black-50">{nombreLegible(item.nombre)}</span>
        <span
          className={`shrink-0 rounded px-1.5 py-px text-[10.5px] font-bold tabular-nums ring-1 ring-inset ${
            item.total === 0
              ? "bg-slate-50 text-slate-600 ring-slate-200 dark:bg-ink-black-700 dark:text-ink-black-200 dark:ring-ink-black-600"
              : tonoPendientes(item.no_justificadas)
          }`}
          title={`${item.no_justificadas} sin justificar de ${item.total}`}
        >
          {item.no_justificadas > 0 ? `${item.no_justificadas} sin justificar` : item.total > 0 ? "Justificadas" : "Sin faltas"}
        </span>
      </span>
      {item.ultima_fecha ? (
        <span className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-ink-black-300">
          <FiCalendar size={11} className="shrink-0" aria-hidden="true" />
          <span className="tabular-nums">Faltó {formatearFecha(item.ultima_fecha)}</span>
          <span aria-hidden="true">·</span>
          <span>{haceCuanto(item.ultima_fecha)}</span>
          {item.total > 1 && <span className="ml-auto shrink-0 tabular-nums">{item.total} en total</span>}
        </span>
      ) : (
        <span className="mt-1 block truncate text-[11px] font-semibold text-slate-500 dark:text-ink-black-300">
          {item.riesgo_factores.slice(0, 2).join(" · ")}
        </span>
      )}
      <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-ink-black-300">
        {item.riesgo_nivel === "ALTO" && (
          <span className="inline-flex shrink-0 items-center gap-1 font-bold text-slate-900 dark:text-white">
            <FiAlertTriangle size={10} aria-hidden="true" /> Riesgo alto
          </span>
        )}
        <span className="truncate">
          {item.total > 0 ? `${item.ultimo_motivo || "Sin motivo registrado"} · ` : ""}
          {item.kine_nombre || "Sin responsable"}
        </span>
      </span>
    </button>
  );
}

// =============================================================================
// Detalle
// =============================================================================

function Dato({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500 dark:text-ink-black-300">{label}</p>
      <div className="mt-0.5 text-[13px] font-semibold text-slate-800 dark:text-ink-black-100">{children}</div>
    </div>
  );
}

function Detalle({
  item,
  onVolver,
  onCambio,
  onFicha,
  onAgendar,
}: {
  item: InasistenciaPacienteResumen;
  onVolver: () => void;
  onCambio: () => void;
  onFicha: () => Promise<void>;
  onAgendar: () => Promise<void>;
}) {
  const telefonos = [
    { etiqueta: "Principal", numero: item.telefono?.trim() },
    { etiqueta: "Recados", numero: item.telefono_recados?.trim() },
  ].filter((t): t is { etiqueta: string; numero: string } => !!t.numero);
  const agendable = ESTADOS_AGENDABLES.has(item.estado);
  // Regla: no se reagenda mientras quede alguna falta sin justificar. Reagendar
  // las va abriendo una a una (de la más reciente a la más antigua) y, al
  // justificar la última, sigue directo a la cita.
  const pendientes = item.detalle.filter((d) => !d.justificada);
  const pendiente = pendientes[0] ?? null;
  const [abriendo, setAbriendo] = useState<"ficha" | "agenda" | null>(null);
  const [editando, setEditando] = useState<number | null>(null);
  const [agendarAlJustificar, setAgendarAlJustificar] = useState(false);

  function editar(id: number | null, luegoAgendar = false) {
    setEditando(id);
    setAgendarAlJustificar(id !== null && luegoAgendar);
    if (id !== null) {
      requestAnimationFrame(() =>
        document.getElementById(`inasistencia-${id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
      );
    }
  }

  async function abrir(cual: "ficha" | "agenda", fn: () => Promise<void>) {
    setAbriendo(cual);
    try {
      await fn();
    } finally {
      setAbriendo(null);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="custom-scrollbar min-h-0 flex-1 space-y-4 px-5 pb-32 pt-4 lg:overflow-y-auto lg:pb-4">
        <button
          type="button"
          onClick={onVolver}
          className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 lg:hidden"
        >
          <FiArrowLeft size={13} aria-hidden="true" /> Volver a la lista
        </button>

        {/* Encabezado */}
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-extrabold text-slate-950 dark:text-white">{nombreLegible(item.nombre)}</h2>
            <p className="mt-1 flex items-center gap-1 text-[13px] font-bold tabular-nums text-slate-600 dark:text-ink-black-200">
              {formatearRut(item.rut)}
              <BotonCopiar texto={formatearRut(item.rut)} etiqueta="Copiar RUT" />
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <BadgeEstado estado={item.estado} />
            <button
              type="button"
              onClick={() => void abrir("ficha", onFicha)}
              disabled={abriendo !== null}
              aria-busy={abriendo === "ficha" || undefined}
              title="Ver la ficha completa del paciente"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-[12px] font-bold text-slate-700 outline-none transition-colors hover:border-blue-300 hover:bg-blue-50/60 hover:text-blue-600 focus-visible:ring-2 focus-visible:ring-blue-500/30 disabled:opacity-60 dark:border-ink-black-600 dark:bg-ink-black-800 dark:text-ink-black-200 dark:hover:bg-ink-black-700"
            >
              <FiEye size={13} aria-hidden="true" className={abriendo === "ficha" ? "animate-pulse" : undefined} />
              Ver ficha
            </button>
          </div>
        </header>

        {/* Riesgo de abandono */}
        {enRiesgo(item) && <TarjetaRiesgo item={item} />}

        {/* Contacto y cita */}
        <section aria-label="Contacto" className="grid gap-3 rounded-xl border border-slate-200 p-4 dark:border-ink-black-600 sm:grid-cols-2 xl:grid-cols-4">
          {telefonos.length > 0 ? (
            telefonos.map((t) => (
              <Dato key={t.etiqueta} label={t.etiqueta}>
                <span className="flex items-center gap-1 text-[14px] font-extrabold tabular-nums">
                  {t.numero}
                  <BotonCopiar texto={t.numero} etiqueta={`Copiar teléfono ${t.etiqueta.toLowerCase()}`} />
                </span>
              </Dato>
            ))
          ) : (
            <Dato label="Teléfono">
              <span className="font-bold text-slate-900 dark:text-white">Sin teléfono registrado</span>
            </Dato>
          )}
          <Dato label="Responsable">{item.kine_nombre || "Sin responsable"}</Dato>
          <Dato label="Próxima atención">
            {item.proxima_atencion ? (
              <span className="tabular-nums">{formatearFechaHoraCorta(item.proxima_atencion)}</span>
            ) : (
              <span className="text-slate-500 dark:text-ink-black-300">Sin cita</span>
            )}
          </Dato>
          {item.diagnostico && (
            <div className="sm:col-span-2 xl:col-span-4">
              <Dato label="Diagnóstico">
                <span className="line-clamp-2 font-medium">{item.diagnostico}</span>
              </Dato>
            </div>
          )}
        </section>

        {/* Inasistencias */}
        <section aria-label="Inasistencias">
          <h3 className="mb-2 flex items-center gap-2 text-[12px] font-extrabold text-slate-700 dark:text-ink-black-100">
            Inasistencias
            <span className="tabular-nums text-slate-400">{item.total}</span>
            <PistaAyuda
              etiqueta="Cómo justificar"
              texto="Justificar es registrar por qué no vino (elige un motivo o escríbelo). Las faltas sin justificar suman para la alerta de abandono: con 2 o más el paciente pasa a En riesgo. Puedes corregir el motivo o quitar la justificación si te equivocaste."
            />
          </h3>
          {item.detalle.length === 0 && (
            <p className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-[12px] font-medium text-slate-500 dark:border-ink-black-600 dark:text-ink-black-300">
              No tiene inasistencias registradas. Aparece aquí porque está en tratamiento y tiene riesgo alto de abandono: conviene contactarlo y confirmar su próxima atención.
            </p>
          )}
          <ol className="space-y-2">
            {item.detalle.map((d) => (
              <FilaInasistencia
                key={d.id}
                pacienteId={item.paciente_id}
                inasistencia={d}
                editando={editando === d.id}
                luegoAgendar={editando === d.id && agendarAlJustificar}
                faltan={pendientes.length}
                onEditar={(si) => editar(si ? d.id : null)}
                onCambio={onCambio}
                onJustificada={(luegoAgendar) => {
                  if (!luegoAgendar) return;
                  const siguiente = pendientes.find((p) => p.id !== d.id);
                  if (siguiente) editar(siguiente.id, true);
                  else void abrir("agenda", onAgendar);
                }}
              />
            ))}
          </ol>
        </section>
      </div>

      {/* Acciones */}
      <div className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-2 gap-2 border-t border-slate-200 bg-white/95 p-3 backdrop-blur dark:border-ink-black-600 dark:bg-ink-black-800/95 lg:static lg:shrink-0 lg:bg-slate-50/60 lg:px-5 dark:lg:bg-ink-black-900/40">
        <AccionGrande
          tono="azul"
          icono={<FiCalendar size={16} aria-hidden="true" />}
          titulo={item.proxima_atencion ? "Reagendar" : "Agendar cita"}
          detalle={
            !agendable
              ? "No disponible en este estado"
              : pendientes.length
                ? `Primero justifica ${pendientes.length === 1 ? "su falta" : `sus ${pendientes.length} faltas`}`
                : item.proxima_atencion
                  ? "Mover su próxima atención"
                  : "Darle una nueva atención"
          }
          disabled={!agendable || abriendo !== null}
          cargando={abriendo === "agenda"}
          onClick={() => {
            if (pendiente) editar(pendiente.id, true);
            else void abrir("agenda", onAgendar);
          }}
        />
        <AccionGrande
          tono="verde"
          icono={<FiCheckCircle size={16} aria-hidden="true" />}
          titulo="Justificar"
          detalle={pendiente ? `La del ${formatearFecha(pendiente.fecha)}` : item.total > 0 ? "Todas están justificadas" : "No tiene faltas"}
          disabled={!pendiente}
          onClick={() => pendiente && editar(pendiente.id)}
        />
      </div>
    </div>
  );
}

/** Por qué el paciente está en riesgo de abandono: faltas sin justificar y/o riesgo alto. */
function TarjetaRiesgo({ item }: { item: InasistenciaPacienteResumen }) {
  const nivel = item.riesgo_nivel ? NIVEL_RIESGO[item.riesgo_nivel] : null;
  return (
    <section
      aria-label="Riesgo de abandono"
      className="rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 dark:border-ink-black-500 dark:bg-ink-black-900/60"
    >
      <div className="flex items-start gap-3">
        <FiAlertTriangle size={16} className="mt-0.5 shrink-0 text-slate-900 dark:text-white" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 text-[13px] font-extrabold text-slate-900 dark:text-white">
            {item.no_justificadas >= 2 ? `${item.no_justificadas} inasistencias sin justificar` : "Riesgo de abandono"}
            {nivel && (
              <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide ${nivel.chip}`}>
                {nivel.label}
              </span>
            )}
            <PistaAyuda etiqueta="Cómo se clasifica el riesgo" texto={AYUDA_RIESGO} />
          </p>
          {item.riesgo_factores.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Factores de riesgo">
              {item.riesgo_factores.map((f) => (
                <li key={f} className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-ink-black-600 dark:bg-ink-black-800 dark:text-ink-black-100">
                  {f}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[12px] font-medium text-slate-600 dark:text-ink-black-200">
            {item.no_justificadas > 0
              ? "Contacta al paciente y justifica sus faltas. Si no hay motivo y no responde, evalúa el egreso por abandono desde Ver ficha."
              : "Contacta al paciente y confirma que sigue interesado. Si no responde, evalúa el egreso por abandono desde Ver ficha."}
          </p>
        </div>
      </div>
    </section>
  );
}

const TONOS_ACCION = {
  azul: "border-blue-500 bg-blue-500 text-white hover:bg-blue-600 [&_.detalle]:text-blue-50",
  verde: "border-slate-300 bg-white text-slate-900 hover:bg-slate-50 dark:border-ink-black-500 dark:bg-ink-black-800 dark:text-white dark:hover:bg-ink-black-700",
  gris: "border-slate-200 bg-white text-slate-800 hover:bg-slate-50 dark:border-ink-black-600 dark:bg-ink-black-800 dark:text-ink-black-100 dark:hover:bg-ink-black-700",
} as const;

function AccionGrande({
  tono,
  icono,
  titulo,
  detalle,
  disabled,
  cargando,
  onClick,
}: {
  tono: keyof typeof TONOS_ACCION;
  icono: ReactNode;
  titulo: string;
  detalle: string;
  disabled?: boolean;
  cargando?: boolean;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      whileTap={disabled ? undefined : { scale: 0.98 }}
      onClick={onClick}
      disabled={disabled}
      aria-busy={cargando || undefined}
      className={`flex min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/30 disabled:cursor-not-allowed disabled:opacity-50 ${TONOS_ACCION[tono]}`}
    >
      <span className={cargando ? "animate-pulse" : undefined}>{icono}</span>
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-extrabold leading-tight">{titulo}</span>
        <span className="detalle block truncate text-[11px] font-medium leading-tight opacity-80">{detalle}</span>
      </span>
    </motion.button>
  );
}

/** Una inasistencia del historial, con su justificación editable en el lugar. */
function FilaInasistencia({
  pacienteId,
  inasistencia: d,
  editando,
  luegoAgendar,
  faltan,
  onEditar,
  onCambio,
  onJustificada,
}: {
  pacienteId: number;
  inasistencia: InasistenciaDetalle;
  editando: boolean;
  /** Se abrió desde Reagendar: al justificar se sigue directo a la cita. */
  luegoAgendar: boolean;
  /** Faltas sin justificar del paciente (incluida esta), para guiar el paso a la cita. */
  faltan: number;
  onEditar: (si: boolean) => void;
  onCambio: () => void;
  onJustificada: (luegoAgendar: boolean) => void;
}) {
  const { toast } = useToast();
  const reducir = useReducedMotion();
  const [guardando, setGuardando] = useState(false);

  async function guardar(justificada: boolean, motivo?: string) {
    setGuardando(true);
    try {
      await justificarInasistencia(pacienteId, d.id, justificada, justificada ? (motivo ?? "").trim() : undefined);
      toast.success(justificada ? `Inasistencia del ${formatearFecha(d.fecha)} justificada.` : "Se quitó la justificación.");
      onEditar(false);
      onCambio();
      if (justificada) onJustificada(luegoAgendar);
    } catch (err) {
      toast.error(getErrorMessage(err, "No se pudo guardar la justificación."));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <li
      id={`inasistencia-${d.id}`}
      className={`scroll-my-3 rounded-xl border px-4 py-3 transition-colors ${
        editando ? "border-slate-400 bg-slate-50 dark:border-ink-black-400 dark:bg-ink-black-900/60" : "border-slate-200 dark:border-ink-black-600"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-extrabold tabular-nums text-slate-900 dark:text-white">{formatearFecha(d.fecha)}</span>
        <span className="text-[11px] font-medium text-slate-500 dark:text-ink-black-300">{haceCuanto(d.fecha)}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
            d.justificada
              ? "bg-slate-100 text-slate-600 dark:bg-ink-black-700 dark:text-ink-black-200"
              : "bg-slate-900 text-white dark:bg-white dark:text-ink-black-900"
          }`}
        >
          {d.justificada ? "Justificada" : "Sin justificar"}
        </span>
        {!editando && (
          <span className="ml-auto flex items-center gap-1">
            {d.justificada ? (
              <>
                <button type="button" onClick={() => onEditar(true)} className="ccr-control-button h-7 px-2.5 text-[11px]">
                  Editar motivo
                </button>
                <button
                  type="button"
                  disabled={guardando}
                  onClick={() => void guardar(false)}
                  title="Volver a dejarla sin justificar"
                  className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50 dark:text-ink-black-300 dark:hover:bg-ink-black-700"
                >
                  <FiRotateCcw size={11} aria-hidden="true" /> Quitar
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onEditar(true)}
                className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold bg-slate-900 text-white hover:bg-slate-700 dark:bg-white dark:text-ink-black-900 dark:hover:bg-ink-black-100"
              >
                <FiCheck size={12} aria-hidden="true" /> Justificar
              </button>
            )}
          </span>
        )}
      </div>
      {!editando && (
        <p className="mt-1 text-[12px] text-slate-600 dark:text-ink-black-200">
          {d.motivo || <span className="text-slate-400">Sin motivo registrado</span>}
          {d.usuario_nombre && <span className="text-slate-400"> · registró {d.usuario_nombre}</span>}
        </p>
      )}

      <AnimatePresence initial={false}>
        {editando && (
          <motion.div
            initial={reducir ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reducir ? undefined : { height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <EditorMotivo
              inicial={d.motivo}
              yaJustificada={d.justificada}
              luegoAgendar={luegoAgendar}
              faltan={faltan}
              guardando={guardando}
              onCancelar={() => onEditar(false)}
              onGuardar={(motivo) => void guardar(true, motivo)}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

/** Formulario del motivo; parte del motivo guardado cada vez que se abre. */
function EditorMotivo({
  inicial,
  yaJustificada,
  luegoAgendar,
  faltan,
  guardando,
  onCancelar,
  onGuardar,
}: {
  inicial: string;
  yaJustificada: boolean;
  luegoAgendar: boolean;
  faltan: number;
  guardando: boolean;
  onCancelar: () => void;
  onGuardar: (motivo: string) => void;
}) {
  const [motivo, setMotivo] = useState(inicial);
  return (
    <>
      {luegoAgendar && (
        <p className="mt-3 rounded-lg bg-blue-50 px-3 py-2 text-[11.5px] font-semibold text-blue-800 dark:bg-blue-500/10 dark:text-blue-200">
          {faltan > 1
            ? `Para darle una nueva cita, justifica todas sus faltas. Quedan ${faltan}.`
            : "Es la última sin justificar: al guardarla se abre la cita."}
        </p>
      )}
      <p className="mt-3 text-[11px] font-bold text-slate-600 dark:text-ink-black-200">¿Por qué no asistió?</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {MOTIVOS_FRECUENTES.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={motivo === m}
            onClick={() => setMotivo(m)}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors ${
              motivo === m
                ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-ink-black-900"
                : "border-slate-200 bg-white text-slate-600 hover:border-slate-400 hover:text-slate-900 dark:border-ink-black-600 dark:bg-ink-black-800 dark:text-ink-black-200"
            }`}
          >
            {m}
          </button>
        ))}
      </div>
      <textarea
        value={motivo}
        onChange={(e) => setMotivo(e.target.value)}
        rows={2}
        placeholder="Detalle del motivo (opcional)"
        aria-label="Motivo de la inasistencia"
        className="ccr-control-input mt-2 w-full resize-none px-3 py-2 text-[12px]"
      />
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" onClick={onCancelar} disabled={guardando} className="ccr-control-button h-8 px-3 text-[12px]">
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => onGuardar(motivo)}
          disabled={guardando || !motivo.trim()}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-bold bg-slate-900 text-white hover:bg-slate-700 dark:bg-white dark:text-ink-black-900 dark:hover:bg-ink-black-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <FiCheck size={13} aria-hidden="true" />
          {guardando ? "Guardando…" : luegoAgendar ? (faltan > 1 ? "Justificar y seguir" : "Justificar y agendar") : yaJustificada ? "Guardar motivo" : "Justificar"}
        </button>
      </div>
    </>
  );
}
