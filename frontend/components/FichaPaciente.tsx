"use client";

import { useCallback, useMemo, useState } from "react";
import { useCargaAlMontar } from "@/lib/useCargaAlMontar";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Modal, ModalOverlay, Dialog } from "react-aria-components";
import { MotionConfig, motion, type Variants } from "framer-motion";
import Link from "next/link";
import { api } from "@/lib/api";
import { useAPI, unwrapResults } from "@/lib/swr";
import type {
  GrupoPacientes,
  PaginatedResponse,
  Estado,
  HistorialAccionesPaciente,
  HistorialAccionPaciente,
  HistorialCompletoPaciente,
  InasistenciaPaciente,
  LlamadoPaciente,
  Paciente,
  Usuario,
} from "@/lib/types";
import { categoriasPrincipalPrimero } from "@/lib/categorias";
import { ESTADO_LABELS } from "@/lib/types";
import { formatearRut } from "@/lib/rut";
import {
  calcularDiasDesde,
  formatearFecha,
  formatearFechaHoraCorta,
} from "@/lib/utils";
import { useToast } from "@/lib/toast-context";
import {
  FiCalendar,
  FiChevronRight,
  FiAlertTriangle,
  FiClock,
  FiCopy,
  FiEdit2,
  FiExternalLink,
  FiGitCommit,
  FiList,
  FiPhone,
  FiLogOut,
  FiRefreshCw,
  FiTrash2,
  FiUserPlus,
  FiX,
} from "react-icons/fi";
import dynamic from "next/dynamic";
import BotonCopiar, { copiarTexto } from "./BotonCopiar";
import BadgeEstado from "./BadgeEstado";
import BadgePrioridad from "./BadgePrioridad";
import TimelinePaciente from "./TimelinePaciente";
import SectorBadge from "./SectorBadge";
import FondoPestana from "./FondoPestana";
import { puedeCorregirDatos } from "@/lib/roles";
import { AlertaPanel } from "./AlertaChip";
import ObservacionesPaciente from "./ObservacionesPaciente";
import DiagnosticosPaciente from "./DiagnosticosPaciente";
import { versionDiagnosticos } from "@/lib/diagnosticos";

const MotionOverlay = motion.create(ModalOverlay);
const MotionDialog = motion.create(Dialog);

// Entrada escalonada del contenido; MotionConfig respeta "reducir movimiento".
const contenedorEntrada: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.06, delayChildren: 0.12 } },
};
const itemEntrada: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.24, ease: "easeOut" } },
};

// Sub-modals rendered only when the user clicks an action — lazy-loaded.
const CambiarEstadoModal = dynamic(() => import("./CambiarEstadoModal"), {
  ssr: false,
});
const EditarPacienteModal = dynamic(() => import("./EditarPacienteModal"), {
  ssr: false,
});
const ProximaAtencionModal = dynamic(() => import("./ProximaAtencionModal"), {
  ssr: false,
});
const RegistrarContactoModal = dynamic(() => import("./RegistrarContactoModal"), {
  ssr: false,
});
const RegistrarInasistenciaModal = dynamic(() => import("./RegistrarInasistenciaModal"), {
  ssr: false,
});

interface Props {
  paciente: Paciente;
  usuario: Usuario;
  onClose: () => void;
  onRefresh: () => void;
  /** Accion para que un kine tome al paciente desde la lista de espera. */
  onTomar?: () => void;
  /** Eliminacion definitiva (solo administradores). */
  onEliminar?: () => void;
}

function Dato({ label, value, full = false, destacado = false }: { label: string; value: ReactNode; full?: boolean; destacado?: boolean }) {
  const vacio = value === null || value === undefined || value === "";
  return (
    <div className={`min-w-0 ${full ? "sm:col-span-2 xl:col-span-3" : ""}`}>
      <dt className="text-[11px] font-semibold text-slate-500 dark:text-ink-black-300">{label}</dt>
      <dd
        className={`mt-0.5 whitespace-pre-line break-words leading-snug ${
          destacado ? "text-[15px] font-extrabold" : "text-[13px] font-semibold"
        } ${vacio ? "text-slate-400 dark:text-ink-black-400" : "text-slate-900 dark:text-ink-black-50"}`}
      >
        {vacio ? "Sin dato" : value}
      </dd>
    </div>
  );
}

type TonoKpi = "neutro" | "verde" | "ambar" | "rojo" | "azul";

const KPI_TONO: Record<TonoKpi, { chip: string; valor: string; barra: string }> = {
  neutro: { chip: "bg-slate-100 text-slate-500 dark:bg-ink-black-700 dark:text-ink-black-300", valor: "text-slate-900 dark:text-ink-black-50", barra: "bg-slate-300" },
  azul: { chip: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300", valor: "text-slate-900 dark:text-ink-black-50", barra: "bg-blue-500" },
  verde: { chip: "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300", valor: "text-slate-900 dark:text-ink-black-50", barra: "bg-green-500" },
  ambar: { chip: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300", valor: "text-amber-700 dark:text-amber-300", barra: "bg-amber-400" },
  rojo: { chip: "bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-300", valor: "text-red-600 dark:text-red-300", barra: "bg-red-500" },
};

function Indicador({
  icon,
  label,
  value,
  unidad,
  detalle,
  tono = "neutro",
  progreso,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  unidad?: string;
  detalle?: string;
  tono?: TonoKpi;
  /** 0 a 1: barra fina bajo el valor. */
  progreso?: number;
}) {
  const c = KPI_TONO[tono];
  return (
    <motion.div
      variants={itemEntrada}
      className="min-w-0 rounded-xl border border-slate-200 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-ink-black-600 dark:bg-ink-black-800"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold text-slate-500 dark:text-ink-black-300">{label}</p>
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${c.chip}`} aria-hidden="true">
          {icon}
        </span>
      </div>
      <p className={`mt-1.5 flex items-baseline gap-1 truncate text-2xl font-extrabold leading-none tabular-nums ${c.valor}`}>
        {value}
        {unidad && <span className="text-xs font-bold text-slate-400 dark:text-ink-black-400">{unidad}</span>}
      </p>
      {progreso !== undefined && (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-100 dark:bg-ink-black-700" aria-hidden="true">
          <motion.div
            className={`h-full rounded-full ${c.barra}`}
            initial={{ width: 0 }}
            animate={{ width: `${Math.round(Math.min(Math.max(progreso, 0), 1) * 100)}%` }}
            transition={{ duration: 0.8, delay: 0.25, ease: "easeOut" }}
          />
        </div>
      )}
      {detalle && <p className="mt-1.5 truncate text-[11px] font-medium text-slate-500 dark:text-ink-black-400">{detalle}</p>}
    </motion.div>
  );
}

function AccionFicha({
  icon,
  label,
  onClick,
  href,
  externo = false,
  tono = "neutro",
  disabled = false,
  titulo,
}: {
  icon: ReactNode;
  label: string;
  onClick?: () => void;
  href?: string;
  externo?: boolean;
  tono?: "neutro" | "verde" | "ambar";
  disabled?: boolean;
  titulo?: string;
}) {
  const chip = {
    neutro: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300",
    verde: "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300",
    ambar: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  }[tono];
  const clase = `group flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[13px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/30 ${
    disabled
      ? "cursor-not-allowed text-slate-500 dark:text-ink-black-500"
      : "text-slate-800 hover:bg-white dark:text-ink-black-100 dark:hover:bg-ink-black-700"
  }`;
  const contenido = (
    <>
      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${disabled ? "bg-slate-100 text-slate-500 dark:text-slate-400 dark:bg-ink-black-700" : chip}`} aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {!disabled && <FiChevronRight size={14} className="shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />}
    </>
  );
  if (href && !disabled) {
    return (
      <a href={href} className={clase} {...(externo ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
        {contenido}
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={titulo} className={clase}>
      {contenido}
    </button>
  );
}

function GrupoAcciones({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1 px-2 text-[11px] font-bold text-slate-500 dark:text-ink-black-300">{titulo}</p>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

type FiltroHistorial = "TODOS" | "ESTADO" | "CONTACTO" | "AGENDA" | "INASISTENCIA";

function grupoAccion(tipo: HistorialAccionPaciente["tipo"]): Exclude<FiltroHistorial, "TODOS"> {
  if (tipo === "CONTACTO") return "CONTACTO";
  if (tipo === "INASISTENCIA") return "INASISTENCIA";
  if (tipo.startsWith("AGENDA_") || tipo === "ACTIVIDAD_GRUPAL") return "AGENDA";
  return "ESTADO";
}

const FILTROS_HISTORIAL: { id: FiltroHistorial; label: string }[] = [
  { id: "TODOS", label: "Todos" },
  { id: "ESTADO", label: "Estado" },
  { id: "CONTACTO", label: "Contactos" },
  { id: "AGENDA", label: "Agenda" },
  { id: "INASISTENCIA", label: "Inasistencias" },
];

export default function FichaPaciente({
  paciente: pacienteInicial,
  usuario,
  onClose,
  onRefresh, onTomar, onEliminar }: Props) {
  const { warning: toastWarning, success: toastSuccess } = useToast();
  const [paciente, setPaciente] = useState<Paciente>(pacienteInicial);
  const [llamados, setLlamados] = useState<LlamadoPaciente[]>([]);
  const [inasistencias, setInasistencias] = useState<InasistenciaPaciente[]>([]);
  const [acciones, setAcciones] = useState<HistorialAccionPaciente[]>([]);
  const [loadingHistorial, setLoadingHistorial] = useState(true);
  const [vistaHistorial, setVistaHistorial] = useState<"timeline" | "tabla">("timeline");
  const [filtroHistorial, setFiltroHistorial] = useState<FiltroHistorial>("TODOS");
  const router = useRouter();
  const [error, setError] = useState("");
  const [mostrarCambioEstado, setMostrarCambioEstado] = useState(false);
  const [mostrarContacto, setMostrarContacto] = useState(false);
  const [mostrarInasistencia, setMostrarInasistencia] = useState(false);
  const [mostrarProgramacion, setMostrarProgramacion] = useState(false);
  const [mostrarEdicion, setMostrarEdicion] = useState(false);

  const diasEnLista = paciente.dias_en_lista ?? calcularDiasDesde(paciente.fecha_derivacion);
  const ultimoLlamado = llamados[0] ?? paciente.ultimo_llamado ?? null;
  const ultimaInasistencia =
    inasistencias[0] ?? paciente.ultima_inasistencia ?? null;
  const totalLlamados = paciente.llamados_count ?? llamados.length;
  const totalInasistencias =
    paciente.inasistencias_count ?? inasistencias.length;
  const inasistenciasNoJustificadas =
    inasistencias.length > 0
      ? inasistencias.filter((item) => !item.justificada).length
      : paciente.n_inasistencias ?? 0;
  const motivoUltimaInasistencia =
    ultimaInasistencia?.motivo || paciente.motivo_ultima_inasistencia || "";
  const alertaPosibleAbandono =
    paciente.estado === "INGRESADO" && inasistenciasNoJustificadas >= 2;

  function copiarResumen() {
    const resumen = [
      `${paciente.id_ccr} · ${paciente.nombre}`,
      `RUT: ${formatearRut(paciente.rut)}`,
      `Estado: ${ESTADO_LABELS[paciente.estado]}`,
      `Sector: ${paciente.sector_cesfam || "-"}`,
      `Diagnóstico: ${paciente.diagnostico || "-"}`,
    ].join("\n");
    void copiarTexto(resumen).then((ok) =>
      ok ? toastSuccess("Resumen copiado al portapapeles.") : toastWarning("No se pudo copiar al portapapeles."),
    );
  }

  const conteoHistorial = useMemo(() => {
    const conteo: Record<FiltroHistorial, number> = { TODOS: acciones.length, ESTADO: 0, CONTACTO: 0, AGENDA: 0, INASISTENCIA: 0 };
    for (const accion of acciones) conteo[grupoAccion(accion.tipo)] += 1;
    return conteo;
  }, [acciones]);
  const accionesVisibles = useMemo(
    () => (filtroHistorial === "TODOS" ? acciones : acciones.filter((a) => grupoAccion(a.tipo) === filtroHistorial)),
    [acciones, filtroHistorial],
  );
  const kineNombre = paciente.responsable_nombre ?? paciente.kine_asignado_nombre ?? null;
  // Un paciente puede estar en varios grupos a la vez.
  const { data: dataGrupos } = useAPI<GrupoPacientes[] | PaginatedResponse<GrupoPacientes>>(`/grupos-pacientes/?paciente=${paciente.id}`);
  const gruposPaciente = unwrapResults(dataGrupos);
  const edadTexto = paciente.edad > 0 ? `${paciente.edad} años` : "Edad sin dato";

  const puedeCambiarEstado = useMemo(() => {
    // El Médico solo carga derivaciones: no cambia estados.
    return usuario.rol === "KINE" || usuario.rol === "ADMIN";
  }, [usuario.rol]);

  const puedeRegistrarLlamado =
    ["PENDIENTE", "RESCATE"].includes(paciente.estado) &&
    paciente.kine_asignado !== null &&
    (usuario.rol === "ADMIN" || usuario.rol === "KINE");

  const puedeProgramar =
    ["PENDIENTE", "RESCATE", "INGRESADO"].includes(paciente.estado) &&
    paciente.kine_asignado !== null &&
    (usuario.rol === "ADMIN" ||
      (usuario.rol === "KINE" && paciente.kine_asignado === usuario.id));

  const traerHistorial = useCallback(async (id: number) => {
    try {
      const data = await api.get<HistorialCompletoPaciente>(
        `/pacientes/${id}/historial-completo/`,
      );
      setPaciente(data.paciente);
      setLlamados(data.llamados);
      setInasistencias(data.inasistencias);
    } catch {
      setLlamados([]);
      setInasistencias([]);
      const message =
        "No se pudo cargar el historial completo. Se mantienen los datos básicos del paciente.";
      setError(message);
      toastWarning(message);
    }

    try {
      const data = await api.get<HistorialAccionesPaciente>(
        `/pacientes/${id}/historial-acciones/`,
      );
      setAcciones(data.acciones);
    } catch {
      setAcciones([]);
      const message =
        "No se pudo cargar el historial de acciones. Se mantienen los datos básicos del paciente.";
      setError((prev) => prev || message);
      toastWarning(message);
    } finally {
      setLoadingHistorial(false);
    }
  }, [toastWarning]);

  const cargarHistorial = useCallback(async (id: number) => {
    setLoadingHistorial(true);
    setError("");
    await traerHistorial(id);
  }, [traerHistorial]);

  // Si el padre entrega otro paciente, se reinicia la ficha (ajuste durante el render).
  const [pacienteAplicado, setPacienteAplicado] = useState(pacienteInicial);
  if (pacienteAplicado !== pacienteInicial) {
    setPacienteAplicado(pacienteInicial);
    setPaciente(pacienteInicial);
    setLlamados([]);
    setInasistencias([]);
    setAcciones([]);
    setError("");
    setLoadingHistorial(true);
  }

  const traerHistorialInicial = useCallback(
    () => traerHistorial(pacienteInicial.id),
    [traerHistorial, pacienteInicial],
  );
  useCargaAlMontar(traerHistorialInicial);

  // Scroll locking is handled by react-aria ModalOverlay.

  async function handleCambiarEstado(estado: Estado, notas: string) {
    const actualizado = await api.post<Paciente>(
      `/pacientes/${paciente.id}/cambiar-estado/`,
      { estado, notas },
    );
    setPaciente(actualizado);
    onRefresh();
    await cargarHistorial(paciente.id);
  }

  return (
    <MotionConfig reducedMotion="user">
    <MotionOverlay
      isOpen
      onOpenChange={(open) => { if (!open) onClose(); }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18 }}
      className="ccr-ficha-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-sm"
    >
      <Modal className="w-full max-w-6xl">
        <MotionDialog
          aria-label="Ficha del paciente"
          initial={{ opacity: 0, scale: 0.96, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 380, damping: 32 }}
          className="ccr-glass ccr-ficha-printable flex h-[min(92vh,900px)] w-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_24px_60px_-28px_rgba(15,23,42,0.5)] outline-none dark:border-ink-black-600 dark:bg-ink-black-800">
        {/* ----- Cabecera ----- */}
        <header className="shrink-0 border-b border-slate-200 bg-gradient-to-br from-[#f4f8ff] via-white to-white px-6 py-5 dark:border-ink-black-600 dark:from-ink-black-900/60 dark:via-ink-black-800 dark:to-ink-black-800">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-4">
              <div className="min-w-0">
                <h2 className="break-words text-2xl font-extrabold leading-tight tracking-tight text-slate-950 dark:text-ink-black-50">
                  {paciente.nombre}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-slate-600 dark:text-ink-black-200">
                  <span className="inline-flex items-center gap-0.5">
                    <span className="font-bold tabular-nums text-slate-900 dark:text-ink-black-50">{formatearRut(paciente.rut)}</span>
                    <BotonCopiar texto={formatearRut(paciente.rut)} etiqueta="RUT" />
                  </span>
                  <span className="h-3 w-px bg-slate-200 dark:bg-ink-black-600" aria-hidden="true" />
                  <span className={paciente.edad > 0 ? "font-bold text-slate-900 dark:text-ink-black-50" : "font-medium text-slate-500 dark:text-slate-400"}>{edadTexto}</span>
                  <span className="h-3 w-px bg-slate-200 dark:bg-ink-black-600" aria-hidden="true" />
                  <span className="font-semibold">
                    {categoriasPrincipalPrimero(paciente).map((c, i) => (
                      <span key={c.categoria}>
                        {i > 0 && ", "}
                        {c.categoria_label}
                        {c.a_revisar && <span aria-label="por revisar" title="Categoría por revisar" className="ml-0.5 text-amber-500">●</span>}
                      </span>
                    ))}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <BadgeEstado estado={paciente.estado} />
                  <BadgePrioridad prioridad={paciente.prioridad} />
                  <SectorBadge sector={paciente.sector_cesfam} />
                </div>
                <AlertaPanel
                  alerta={paciente.alerta}
                  puedeResolver={puedeCorregirDatos(usuario)}
                  onResolver={async () => {
                    const actualizado = await api.patch<Paciente>(`/pacientes/${paciente.id}/`, { alerta: "" });
                    setPaciente(actualizado);
                    toastSuccess("Observación marcada como revisada.");
                    onRefresh();
                  }}
                />
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button type="button" onClick={() => router.push(`/paciente/${paciente.rut}`)} className="ccr-control-button">
                <FiExternalLink size={14} aria-hidden="true" />
                <span className="hidden sm:inline">Ficha completa</span>
              </button>
              {usuario.rol !== "MEDICO" && (
                <button type="button" onClick={() => setMostrarEdicion(true)} className="ccr-control-button-primary">
                  <FiEdit2 size={14} aria-hidden="true" />
                  Editar
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 outline-none transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-blue-500/30 dark:hover:bg-ink-black-700"
                aria-label="Cerrar ficha"
              >
                <FiX size={18} />
              </button>
            </div>
          </div>
        </header>

        {/* ----- Indicadores ----- */}
        <motion.div
          variants={contenedorEntrada}
          initial="hidden"
          animate="visible"
          className="grid shrink-0 grid-cols-2 gap-3 border-b border-slate-200 bg-slate-50/60 px-6 py-4 dark:border-ink-black-600 dark:bg-ink-black-900/40 sm:grid-cols-4"
        >
          <Indicador
            icon={<FiClock size={14} />}
            label="Días en lista"
            value={diasEnLista}
            unidad={diasEnLista === 1 ? "día" : "días"}
            tono={diasEnLista >= 90 ? "rojo" : diasEnLista >= 45 ? "ambar" : "azul"}
            progreso={diasEnLista / 90}
            detalle={`Desde ${formatearFecha(paciente.fecha_derivacion)}`}
          />
          <Indicador
            icon={<FiPhone size={14} />}
            label="Intentos de contacto"
            value={paciente.n_intentos_contacto}
            tono={paciente.n_intentos_contacto >= 3 ? "ambar" : "neutro"}
            detalle={`${totalLlamados} contacto${totalLlamados !== 1 ? "s" : ""} registrado${totalLlamados !== 1 ? "s" : ""}`}
          />
          <Indicador
            icon={<FiAlertTriangle size={14} />}
            label="Inasistencias"
            value={inasistenciasNoJustificadas}
            tono={inasistenciasNoJustificadas >= 2 ? "rojo" : inasistenciasNoJustificadas === 1 ? "ambar" : "neutro"}
            detalle={`${totalInasistencias} en total`}
          />
          <Indicador
            icon={<FiCalendar size={14} />}
            label="Próxima atención"
            value={paciente.proxima_atencion ? formatearFecha(paciente.proxima_atencion) : "Sin agenda"}
            tono={paciente.proxima_atencion ? "verde" : "neutro"}
            detalle={paciente.proxima_atencion ? formatearFechaHoraCorta(paciente.proxima_atencion) : "Pendiente de agendar"}
          />
        </motion.div>

        {/* ----- Cuerpo ----- */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_260px] lg:overflow-hidden">
          <motion.div variants={contenedorEntrada} initial="hidden" animate="visible" className="space-y-4 bg-slate-50/40 p-5 dark:bg-ink-black-900/30 lg:overflow-y-auto">
            {error && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-100">
                {error}
              </p>
            )}
            {alertaPosibleAbandono && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-100">
                <FiAlertTriangle className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  Tiene {inasistenciasNoJustificadas} inasistencias no justificadas. Evaluar cambio de estado a abandono.
                </span>
              </div>
            )}

            {/* Una sola ficha, sin secciones: solo lo que se necesita para trabajar al paciente. */}
            <motion.section
              variants={itemEntrada}
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-ink-black-600 dark:bg-ink-black-800"
            >
              {usuario.rol === "MEDICO" ? (
                <Dato label="Diagnóstico" full destacado value={paciente.diagnostico} />
              ) : (
                <DiagnosticosPaciente pacienteId={paciente.id} usuario={usuario} version={versionDiagnosticos(paciente)} />
              )}
              <dl className="mt-4 grid grid-cols-1 gap-x-8 gap-y-4 border-t border-slate-100 pt-4 dark:border-ink-black-700 sm:grid-cols-2 xl:grid-cols-3">
                <Dato label="Teléfono" value={paciente.telefono} />
                <Dato label="Teléfono recados" value={paciente.telefono_recados} />
                <Dato label="Sector territorial" value={paciente.sector_oficial} />
                <Dato label="Derivado el" value={formatearFecha(paciente.fecha_derivacion)} />
                <Dato label="Profesional que deriva" value={paciente.profesional} />
                <Dato
                  label="Responsable"
                  value={kineNombre ?? <span className="font-semibold text-amber-700 dark:text-amber-300">Sin asignar</span>}
                />
                {paciente.fecha_ingreso && <Dato label="Ingreso" value={formatearFecha(paciente.fecha_ingreso)} />}
                {paciente.fecha_egreso && <Dato label="Egreso" value={formatearFecha(paciente.fecha_egreso)} />}
                <Dato
                  label="Último contacto"
                  value={
                    ultimoLlamado
                      ? `${formatearFechaHoraCorta(ultimoLlamado.fecha)} · ${ultimoLlamado.resultado_label}${ultimoLlamado.proxima_accion ? ` → ${ultimoLlamado.proxima_accion}` : ""}`
                      : ""
                  }
                />
                {ultimaInasistencia && (
                  <Dato
                    label="Última inasistencia"
                    value={`${formatearFecha(ultimaInasistencia.fecha)} · ${ultimaInasistencia.justificada ? "Justificada" : "No justificada"}${motivoUltimaInasistencia ? ` · ${motivoUltimaInasistencia}` : ""}`}
                  />
                )}
                {gruposPaciente.length > 0 && (
                  <Dato
                    label="Grupos"
                    value={
                      <span className="flex flex-wrap gap-1.5">
                        {gruposPaciente.map((g) => (
                          <Link
                            key={g.id}
                            href={`/grupos?id=${g.id}`}
                            onClick={onClose}
                            className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-200 dark:bg-ink-black-700 dark:text-ink-black-200 dark:hover:bg-ink-black-600"
                          >
                            {g.nombre}
                          </Link>
                        ))}
                      </span>
                    }
                  />
                )}
              </dl>
            </motion.section>

            {usuario.rol !== "MEDICO" && (
              <motion.div variants={itemEntrada}>
                <ObservacionesPaciente pacienteId={paciente.id} usuario={usuario} />
              </motion.div>
            )}

            {/* ----- Historial de movimientos ----- */}
            <motion.section variants={itemEntrada} className="rounded-xl border border-slate-200 bg-white dark:border-ink-black-600 dark:bg-ink-black-800">
              <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 dark:border-ink-black-700 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <FiClock size={15} className="text-blue-600 dark:text-blue-300" aria-hidden="true" />
                  <h3 className="text-[13px] font-extrabold text-slate-900 dark:text-ink-black-50">Historial de movimientos</h3>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-slate-600 dark:bg-ink-black-700 dark:text-ink-black-200">
                    {acciones.length}
                  </span>
                </div>
                <div className="ccr-no-print inline-flex self-start rounded-lg bg-slate-100 p-0.5 dark:bg-ink-black-900">
                  {([
                    { id: "timeline", label: "Línea de tiempo", icon: <FiGitCommit size={13} /> },
                    { id: "tabla", label: "Tabla", icon: <FiList size={13} /> },
                  ] as const).map((vista) => (
                    <button
                      key={vista.id}
                      type="button"
                      onClick={() => setVistaHistorial(vista.id)}
                      aria-pressed={vistaHistorial === vista.id}
                      className={`relative inline-flex items-center rounded-md px-2.5 py-1 text-[11px] font-bold outline-none transition-colors duration-300 focus-visible:ring-2 focus-visible:ring-blue-500/30 ${
                        vistaHistorial === vista.id
                          ? "text-blue-700 dark:text-blue-200"
                          : "text-slate-500 hover:text-slate-800 dark:text-ink-black-300"
                      }`}
                    >
                      {vistaHistorial === vista.id && <FondoPestana id={`ficha-historial-${paciente.id}`} />}
                      <span className="relative z-10 inline-flex items-center gap-1.5">
                        {vista.icon} {vista.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="ccr-no-print flex flex-wrap gap-1.5 border-b border-slate-100 px-4 py-2.5 dark:border-ink-black-700" role="group" aria-label="Filtrar historial por tipo">
                {FILTROS_HISTORIAL.map((filtro) => {
                  const activo = filtroHistorial === filtro.id;
                  const total = conteoHistorial[filtro.id];
                  return (
                    <button
                      key={filtro.id}
                      type="button"
                      onClick={() => setFiltroHistorial(filtro.id)}
                      aria-pressed={activo}
                      disabled={filtro.id !== "TODOS" && total === 0}
                      className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-bold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/30 disabled:cursor-not-allowed disabled:opacity-40 ${
                        activo
                          ? "border-blue-500 bg-blue-500 text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-ink-black-600 dark:bg-ink-black-800 dark:text-ink-black-200"
                      }`}
                    >
                      {filtro.label}
                      <span className={`tabular-nums ${activo ? "text-blue-100" : "text-slate-400"}`}>{total}</span>
                    </button>
                  );
                })}
              </div>
              <div className="p-4">
                {loadingHistorial ? (
                  <div className="space-y-3" aria-label="Cargando historial">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="flex gap-3">
                        <span className="h-8 w-8 animate-pulse rounded-full bg-slate-100 dark:bg-ink-black-700" />
                        <div className="flex-1 space-y-1.5">
                          <span className="block h-3 w-1/3 animate-pulse rounded bg-slate-100 dark:bg-ink-black-700" />
                          <span className="block h-3 w-2/3 animate-pulse rounded bg-slate-100 dark:bg-ink-black-700" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : vistaHistorial === "timeline" ? (
                  <TimelinePaciente acciones={accionesVisibles} />
                ) : (
                  <HistorialAcciones items={accionesVisibles} />
                )}
              </div>
            </motion.section>
          </motion.div>

          {/* ----- Panel de acciones ----- */}
          <aside className="ccr-no-print space-y-4 border-t border-slate-200 bg-slate-50/70 p-4 dark:border-ink-black-600 dark:bg-ink-black-900/50 lg:overflow-y-auto lg:border-l lg:border-t-0">
            {/* Un solo botón principal según el momento del paciente: sin responsable se
                toma; ingresado se vuelve a citar y, debajo, se egresa; en el resto se cambia el estado. */}
            {onTomar ? (
              <button type="button" onClick={onTomar} className="ccr-control-button-primary w-full">
                <FiUserPlus size={14} aria-hidden="true" />
                Tomar paciente
              </button>
            ) : paciente.estado === "INGRESADO" && puedeProgramar ? (
              <div className="space-y-2">
                <button type="button" onClick={() => setMostrarProgramacion(true)} className="ccr-control-button-primary w-full">
                  <FiCalendar size={14} aria-hidden="true" />
                  Volver a citar
                </button>
                {puedeCambiarEstado && (
                  <button type="button" onClick={() => setMostrarCambioEstado(true)} className="ccr-control-button w-full">
                    <FiLogOut size={14} aria-hidden="true" />
                    Egresar
                  </button>
                )}
              </div>
            ) : (
              puedeCambiarEstado && (
                <button type="button" onClick={() => setMostrarCambioEstado(true)} className="ccr-control-button-primary w-full">
                  <FiRefreshCw size={14} aria-hidden="true" />
                  {paciente.estado === "INGRESADO" ? "Egresar" : "Cambiar estado"}
                </button>
              )
            )}

            <GrupoAcciones titulo="Gestión">
              {puedeRegistrarLlamado && (
                <AccionFicha icon={<FiPhone size={14} />} label="Registrar contacto" onClick={() => setMostrarContacto(true)} />
              )}
              {puedeProgramar && paciente.estado !== "INGRESADO" && (
                <AccionFicha
                  icon={<FiCalendar size={14} />}
                  label={paciente.proxima_atencion ? "Reprogramar atención" : "Programar atención"}
                  onClick={() => setMostrarProgramacion(true)}
                />
              )}
              {paciente.estado === "INGRESADO" && puedeCambiarEstado && (
                <AccionFicha icon={<FiAlertTriangle size={14} />} tono="ambar" label="Registrar inasistencia" onClick={() => setMostrarInasistencia(true)} />
              )}
              {usuario.rol === "ADMIN" && (
                <AccionFicha
                  icon={<FiUserPlus size={14} />}
                  label={paciente.kine_asignado ? "Cambiar profesional" : "Asignar profesional"}
                  onClick={() => setMostrarEdicion(true)}
                />
              )}
              <AccionFicha icon={<FiGitCommit size={14} />} label="Ver actividad" onClick={() => router.push(`/linea-tiempo?rut=${paciente.rut}`)} />
            </GrupoAcciones>

            <GrupoAcciones titulo="Comunicación">
              <AccionFicha icon={<FiCopy size={14} />} label="Copiar resumen" onClick={copiarResumen} />
            </GrupoAcciones>

            <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-ink-black-600 dark:bg-ink-black-800">
              <p className="text-[11px] font-bold text-slate-500 dark:text-ink-black-300">Profesional responsable</p>
              <p className={`mt-0.5 text-[13px] font-extrabold ${kineNombre ? "text-slate-900 dark:text-ink-black-50" : "text-amber-700 dark:text-amber-300"}`}>
                {kineNombre ?? "Sin asignar"}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-ink-black-400">
                {ESTADO_LABELS[paciente.estado]} desde {paciente.fecha_cambio_estado ? formatearFecha(paciente.fecha_cambio_estado) : formatearFecha(paciente.fecha_derivacion)}
              </p>
            </div>

            {onEliminar && (
              <div className="border-t border-slate-200 pt-4 dark:border-ink-black-600">
                <button type="button" onClick={onEliminar} className="ccr-button-cancel w-full">
                  <FiTrash2 size={14} aria-hidden="true" />
                  Eliminar paciente
                </button>
              </div>
            )}
          </aside>
        </div>

        </MotionDialog>

      {/* Los submodales van dentro de <Modal>: react-aria deja inerte todo lo que
          queda fuera del modal activo y no se podrian usar ni cerrar. */}
      {mostrarCambioEstado && (
        <CambiarEstadoModal
          paciente={paciente}
          rol={usuario.rol}
          onClose={() => setMostrarCambioEstado(false)}
          onConfirm={handleCambiarEstado}
        />
      )}

      {mostrarContacto && (
        <RegistrarContactoModal
          paciente={paciente}
          onClose={() => setMostrarContacto(false)}
          onSuccess={(actualizado) => {
            if (actualizado) setPaciente(actualizado);
            onRefresh();
            void cargarHistorial(paciente.id);
          }}
        />
      )}

      {mostrarInasistencia && (
        <RegistrarInasistenciaModal
          paciente={paciente}
          onClose={() => setMostrarInasistencia(false)}
          onSuccess={(actualizado) => {
            setPaciente(actualizado);
            onRefresh();
            void cargarHistorial(paciente.id);
          }}
        />
      )}

      {mostrarProgramacion && (
        <ProximaAtencionModal
          paciente={paciente}
          onClose={() => setMostrarProgramacion(false)}
          onConfirm={async (fechaHora, observacion) => {
            const actualizado = paciente.proxima_atencion
              ? await api.post<Paciente>(
                  `/pacientes/${paciente.id}/reagendar-atencion/`,
                  {
                    fecha_programada: paciente.proxima_atencion,
                    nueva_fecha: fechaHora,
                    observacion: observacion || "Atención reagendada desde ficha operativa.",
                  },
                )
              : await api.post<Paciente>(
                  `/pacientes/${paciente.id}/programar-atencion/`,
                  { fecha_hora: fechaHora },
                );
            setPaciente(actualizado);
            onRefresh();
            await cargarHistorial(actualizado.id);
            setMostrarProgramacion(false);
          }}
          onClear={
            paciente.proxima_atencion
              ? async () => {
                  const actualizado = await api.post<Paciente>(
                    `/pacientes/${paciente.id}/eliminar-cita/`,
                    {
                      fecha_programada: paciente.proxima_atencion,
                      observacion: "Cita eliminada desde ficha operativa.",
                    },
                  );
                  setPaciente(actualizado);
                  onRefresh();
                  await cargarHistorial(actualizado.id);
                  setMostrarProgramacion(false);
                }
              : undefined
          }
          successMessage={
            paciente.proxima_atencion
              ? "Atención reagendada correctamente."
              : "Atención programada correctamente."
          }
          clearSuccessMessage="Cita eliminada correctamente."
        />
      )}

      {mostrarEdicion && (
        <EditarPacienteModal
          paciente={paciente}
          mode={puedeCorregirDatos(usuario) ? "full" : "contact-only"}
          onClose={() => setMostrarEdicion(false)}
          onGuardado={(actualizado) => {
            setPaciente(actualizado);
            setMostrarEdicion(false);
            onRefresh();
          }}
        />
      )}
      </Modal>
    </MotionOverlay>
    </MotionConfig>
  );
}

function badgeAccion(tipo: HistorialAccionPaciente["tipo"]) {
  if (tipo === "CONTACTO") return "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-200";
  if (tipo === "INASISTENCIA" || tipo === "AGENDA_NO_ASISTIO") return "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200";
  if (tipo === "AGENDA_CANCELADO") return "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-200";
  if (tipo === "AGENDA_REAGENDADO") return "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-200";
  if (tipo.startsWith("AGENDA_")) return "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-200";
  return "bg-slate-100 text-slate-700 dark:bg-ink-black-700 dark:text-ink-black-100";
}

function labelAccion(tipo: HistorialAccionPaciente["tipo"]) {
  if (tipo === "CONTACTO") return "Contacto";
  if (tipo === "INASISTENCIA") return "Inasistencia";
  if (tipo.startsWith("AGENDA_")) return "Agenda";
  return "Estado";
}

function HistorialAcciones({ items }: { items: HistorialAccionPaciente[] }) {
  if (items.length === 0) {
    return <p className="py-6 text-center text-sm font-semibold text-slate-500 dark:text-ink-black-400">Sin movimientos para este filtro.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-ink-black-600">
      <table className="w-full min-w-[620px] table-fixed border-collapse text-[12px]">
        <thead className="bg-slate-50 text-left text-[11px] font-bold text-slate-500 dark:bg-ink-black-900 dark:text-ink-black-300">
          <tr>
            <th className="w-[18%] px-3 py-2">Fecha</th>
            <th className="w-[18%] px-3 py-2">Tipo</th>
            <th className="w-[40%] px-3 py-2">Movimiento</th>
            <th className="w-[24%] px-3 py-2">Observación</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-ink-black-700">
          {items.map((accion, index) => (
            <tr key={`${accion.tipo}-${accion.fecha}-${index}`} className="align-top hover:bg-slate-50/70 dark:hover:bg-ink-black-700/50">
              <td className="px-3 py-2.5 font-semibold tabular-nums text-slate-700 dark:text-ink-black-100">
                {formatearFechaHoraCorta(accion.fecha)}
              </td>
              <td className="px-3 py-2.5">
                <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeAccion(accion.tipo)}`}>
                  {labelAccion(accion.tipo)}
                </span>
                <p className="mt-1 truncate text-[11px] font-medium text-slate-500 dark:text-ink-black-300">
                  {accion.usuario_nombre ?? "Sistema"}
                </p>
              </td>
              <td className="px-3 py-2.5">
                <p className="break-words font-bold leading-snug text-slate-900 dark:text-ink-black-50">{accion.titulo}</p>
                {accion.descripcion && (
                  <p className="mt-0.5 break-words text-[11px] font-medium leading-snug text-slate-500 dark:text-ink-black-300">{accion.descripcion}</p>
                )}
                {(accion.fecha_programada || accion.nueva_fecha) && (
                  <p className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-ink-black-300">
                    {accion.fecha_programada && <>Programada {formatearFechaHoraCorta(accion.fecha_programada)}</>}
                    {accion.fecha_programada && accion.nueva_fecha && " → "}
                    {accion.nueva_fecha && <>Nueva {formatearFechaHoraCorta(accion.nueva_fecha)}</>}
                  </p>
                )}
              </td>
              <td className="break-words px-3 py-2.5 text-[11px] font-medium leading-snug text-slate-600 dark:text-ink-black-200">
                {accion.observacion || <span className="text-slate-300">—</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
