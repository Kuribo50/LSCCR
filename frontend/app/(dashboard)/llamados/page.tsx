"use client";

import { memo, startTransition, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useVirtualizer, defaultRangeExtractor, type Range } from "@tanstack/react-virtual";
import {
  FiAlertTriangle,
  FiArrowDown,
  FiArrowLeft,
  FiArrowUp,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiEdit2,
  FiEye,
  FiMoreHorizontal,
  FiPhoneCall,
  FiPhoneMissed,
  FiPrinter,
  FiRefreshCw,
  FiRotateCcw,
  FiSearch,
  FiFilter,
  FiX
} from "react-icons/fi";
import BadgePrioridad from "@/components/BadgePrioridad";
import MultiSelectFiltro from "@/components/MultiSelectFiltro";
import CalendarioCola, { claveDia } from "@/components/CalendarioCola";
import AyudaLlamados from "@/components/AyudaLlamados";
import PistaAyuda from "@/components/PistaAyuda";
import BotonCopiar from "@/components/BotonCopiar";
import { useAuth } from "@/lib/auth-context";
import { getErrorMessage } from "@/lib/errors";
import {
  consecuencia,
  deshacerLlamado,
  enCola,
  META_RESULTADO,
  MINUTOS_PARA_DESHACER,
  registrarLlamado,
} from "@/lib/llamados";
import { AYUDA_RIESGO } from "@/lib/inasistencias";
import { formatearRut } from "@/lib/rut";
import { sectorColorClasses } from "@/lib/sectores";
import { precargar, useAPI, unwrapResults } from "@/lib/swr";
import { useToast } from "@/lib/toast-context";
import MenuAcciones from "@/components/MenuAcciones";
import type { LlamadoPaciente, Paciente, ResultadoLlamado } from "@/lib/types";
import { CATEGORIA_LABELS, ESTADO_LABELS, PRIORIDAD_LABELS } from "@/lib/types";
import { formatearFecha, formatearFechaHoraCorta, normalizeRut, normalizeSearchText, nombreLegible } from "@/lib/utils";

const RegistrarContactoModal = dynamic(() => import("@/components/RegistrarContactoModal"), { ssr: false });
const NoContestaModal = dynamic(() => import("@/components/NoContestaModal"), { ssr: false });
const ProximaAtencionModal = dynamic(() => import("@/components/ProximaAtencionModal"), { ssr: false });
const EditarPacienteModal = dynamic(() => import("@/components/EditarPacienteModal"), { ssr: false });
const FichaPaciente = dynamic(() => import("@/components/FichaPaciente"), { ssr: false });

type Cola = { por_contactar: Paciente[]; por_citar: Paciente[] };
/** Situación interna de cada paciente (fina). */
type Seccion = "contactar" | "nocontesta" | "volver" | "numero" | "citar";
/** Vista visible, derivada de ?seccion=. "todos" lista toda la cola; el resto filtra. */
type Vista = "todos" | "contactar" | "nuevos" | "yaintentados" | "volver" | "citar";

/**
 * Las vistas visibles y qué situaciones incluye cada una.
 * - "todos": toda la cola (lista general de Llamados).
 * - "contactar": nuevos + ya intentados + número por corregir.
 * - "nuevos" / "yaintentados": colas finas dentro de "por contactar".
 */
const VISTAS: { id: Vista; label: string; vacio: string; titulo: string; incluye: Seccion[] }[] = [
  {
    id: "todos",
    label: "Todos",
    vacio: "No hay pacientes en la cola",
    titulo: "Todos los llamados",
    incluye: ["contactar", "nocontesta", "numero", "volver", "citar"],
  },
  {
    id: "contactar",
    label: "Por contactar",
    vacio: "No hay pacientes por contactar",
    titulo: "Por contactar",
    incluye: ["contactar", "nocontesta", "numero"],
  },
  { id: "nuevos", label: "Nuevos", vacio: "No hay pacientes nuevos por contactar", titulo: "Nuevos por contactar", incluye: ["contactar"] },
  { id: "yaintentados", label: "Ya intentados", vacio: "Nadie quedó sin respuesta todavía", titulo: "Ya intentados", incluye: ["nocontesta"] },
  { id: "volver", label: "Volver a llamar", vacio: "Nadie pidió que lo llamen otro día", titulo: "Volver a llamar", incluye: ["volver"] },
  { id: "citar", label: "Agendar nueva cita", vacio: "Todos los ingresados tienen cita agendada", titulo: "Agendar nueva cita", incluye: ["citar"] },
];

/** Situación interna de un paciente de la cola. */
function seccionDe(p: Paciente): Seccion {
  // El último llamado fue a un número equivocado: queda aquí hasta corregir el teléfono y volver a llamar.
  if (p.ultimo_llamado?.resultado === "NUMERO_EQUIVOCADO") return "numero";
  if (p.proximo_llamado) return "volver";
  if (enCola(p)) return (p.intentos_estado ?? 0) > 0 ? "nocontesta" : "contactar";
  return "citar";
}

/** A qué vista "angosta" lleva la situación de un paciente (para volver tras deshacer). */
function vistaDe(p: Paciente): Vista {
  const s = seccionDe(p);
  if (s === "contactar") return "nuevos";
  if (s === "nocontesta") return "yaintentados";
  if (s === "numero") return "contactar";
  return s as Vista; // "volver" | "citar"
}

/** Traduce el ?seccion= de la URL a una vista. Acepta nombres nuevos o situaciones antiguas. */
function vistaDesdeQuery(pedida: string | null): Vista {
  if (VISTAS.some((v) => v.id === pedida)) return pedida as Vista;
  // Enlaces/situaciones antiguas: mapear a la vista equivalente.
  if (pedida === "nocontesta") return "yaintentados";
  if (pedida === "numero") return "contactar";
  return VISTAS.find((v) => v.incluye.includes(pedida as Seccion))?.id ?? "todos";
}
type Grupo = { id: string; titulo: string; ayuda: string; pacientes: Paciente[] };
type UltimoRegistro = { paciente: Paciente; llamadoId: number; resultado: ResultadoLlamado; en: number };

function tieneTelefono(p: Paciente) {
  return !!(p.telefono?.trim() || p.telefono_recados?.trim());
}

function finDeHoy() {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

function haceDias(iso: string) {
  const dias = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (dias <= 0) return "hoy";
  if (dias === 1) return "ayer";
  return `hace ${dias} días`;
}

/** Pidio que lo llamen mas adelante (fecha futura). */
function reprogramadoAFuturo(p: Paciente) {
  return !!p.proximo_llamado && new Date(p.proximo_llamado).getTime() > Date.now();
}

/**
 * Fecha en que el paciente se movió a esta lista: cuando entró a Llamados (Nuevos por contactar)
 * o cuando ingresó (Agendar nueva cita).
 */
function fechaDeMovimiento(p: Paciente): string {
  const seccion = seccionDe(p);
  if (seccion === "volver" && p.proximo_llamado) return p.proximo_llamado;
  if ((seccion === "nocontesta" || seccion === "numero") && p.ultimo_llamado?.fecha) return p.ultimo_llamado.fecha;
  if (seccion === "citar") return p.fecha_ingreso || p.fecha_cambio_estado || p.creado_en || p.fecha_derivacion || "";
  return p.fecha_en_llamados || p.fecha_cambio_estado || p.creado_en || p.fecha_derivacion || "";
}

/** Separa la cola en bandas por situación: número por corregir, nuevos, ya intentados, reprogramados, por citar y sin teléfono. */
function agrupar(pacientes: Paciente[], comparar?: (a: Paciente, b: Paciente) => number): Grupo[] {
  const porFecha = (a: Paciente, b: Paciente) => (a.proximo_llamado ?? "").localeCompare(b.proximo_llamado ?? "");
  const ordenar = (lista: Paciente[]) => (comparar ? [...lista].sort(comparar) : lista);
  const limite = finDeHoy();

  const numeroEquivocado: Paciente[] = [];
  const porCitar: Paciente[] = [];
  const reprogramados: Paciente[] = [];
  const sinTelefono: Paciente[] = [];
  const vencidos: Paciente[] = [];
  const nuevos: Paciente[] = [];
  const yaIntentados: Paciente[] = [];
  pacientes.forEach((p) => {
    const s = seccionDe(p);
    if (s === "numero") return void numeroEquivocado.push(p);
    if (s === "citar") return void porCitar.push(p);
    const cuando = p.proximo_llamado ? new Date(p.proximo_llamado).getTime() : null;
    if (cuando !== null && cuando > limite) reprogramados.push(p);
    else if (!tieneTelefono(p)) sinTelefono.push(p);
    else if (cuando !== null) vencidos.push(p);
    else if (s === "nocontesta") yaIntentados.push(p);
    else nuevos.push(p);
  });
  return [
    { id: "numero", titulo: "Teléfono por corregir", ayuda: "El último llamado fue a un número equivocado. Corrige el teléfono en «Editar contacto» y vuelve a llamar.", pacientes: ordenar(numeroEquivocado) },
    { id: "nuevos", titulo: "Nuevos por contactar", ayuda: "Llegaron desde la lista de espera y todavía no se les ha llamado.", pacientes: [...vencidos.sort(porFecha), ...ordenar(nuevos)] },
    { id: "ya-intentados", titulo: "Ya intentados", ayuda: "Ya se les llamó al menos una vez sin respuesta. Toca volver a intentar.", pacientes: ordenar(yaIntentados) },
    { id: "reprogramados", titulo: "Reprogramados", ayuda: "Pidieron que los llamaran otro día. Aparecen desde esa fecha.", pacientes: reprogramados.sort(porFecha) },
    { id: "citar", titulo: "Agendar nueva cita", ayuda: "Ingresados que aún no tienen una próxima cita agendada.", pacientes: ordenar(porCitar) },
    { id: "sin-telefono", titulo: "Sin teléfono", ayuda: "Hay que conseguir un número antes de poder llamar.", pacientes: ordenar(sinTelefono) },
  ].filter((g) => g.pacientes.length > 0);
}

/** Riesgo alto de abandono según el puntaje que trae la cola. */
function riesgoAlto(p: Paciente) {
  return p.riesgo_nivel === "ALTO";
}

/** ¿El paciente sigue perteneciendo a esta seccion despues de un cambio? */
function perteneceA(seccion: "contactar" | "citar", p: Paciente) {
  return seccion === "contactar" ? enCola(p) : p.estado === "INGRESADO" && !p.proxima_atencion;
}

export default function LlamadosPage() {
  return (
    <Suspense fallback={null}>
      <Llamados />
    </Suspense>
  );
}

function Llamados() {
  const { user } = useAuth();
  const { toast } = useToast();
  const reducir = useReducedMotion();
  const searchParams = useSearchParams();
  const esKine = user?.rol === "KINE";

  const { data, isLoading, error, mutate } = useAPI<Cola>(user ? "/pacientes/cola-llamados/" : null, {
    keepPreviousData: true,
  });
  const [refrescando, setRefrescando] = useState(false);

  // Actualizar de verdad: vuelve a pedir la cola y muestra el estado de carga mientras llega.
  async function actualizarCola() {
    setRefrescando(true);
    try {
      await Promise.all([mutate(), new Promise((r) => setTimeout(r, 400))]);
    } finally {
      setRefrescando(false);
    }
  }
  // La vista activa se deriva de la URL (?seccion=); el sidebar y los tabs la cambian navegando.
  const vistaUrl = vistaDesdeQuery(searchParams.get("seccion"));
  // La pestaña marcada sigue a la URL al instante; la lista (más pesada) se
  // renderiza en segundo plano con useDeferredValue, sin congelar el clic.
  const vista = useDeferredValue(vistaUrl);
  const defVista = VISTAS.find((v) => v.id === vista)!;
  // Sentido del cambio de pestaña (1 = hacia la derecha): la lista entra desde ese lado.
  const indiceVista = VISTAS.findIndex((v) => v.id === vista);
  const [vistaPrevia, setVistaPrevia] = useState({ indice: indiceVista, sentido: 1 });
  if (vistaPrevia.indice !== indiceVista) {
    setVistaPrevia({ indice: indiceVista, sentido: indiceVista > vistaPrevia.indice ? 1 : -1 });
  }
  const sentido = vistaPrevia.sentido;
  /**
   * Cambia de pestaña sin ir al servidor: Next sincroniza useSearchParams con
   * history.replaceState, así que el cambio es inmediato (router.replace volvía
   * a pedir la página completa en cada clic).
   */
  function irAVista(id: Vista) {
    // Ojo: el estado debe ir en null. Si se pasa history.state (que trae la marca
    // interna __NA de Next), Next no sincroniza y la pestaña no cambia.
    window.history.replaceState(null, "", `/llamados?seccion=${id}`);
  }
  // La barra de tabs se desplaza sola para que el tab activo quede a la vista.
  const barraTabs = useRef<HTMLDivElement>(null);
  const tabActivo = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    tabActivo.current?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [vista]);
  const [busqueda, setBusqueda] = useState("");
  const [masFiltros, setMasFiltros] = useState(false);
  const [estados, setEstados] = useState<string[]>([]);
  const [prioridades, setPrioridades] = useState<string[]>([]);
  const [responsables, setResponsables] = useState<string[]>([]);
  const [sectores, setSectores] = useState<string[]>([]);
  const [categorias, setCategorias] = useState<string[]>([]);
  const [antiguedades, setAntiguedades] = useState<string[]>([]);
  const [historiales, setHistoriales] = useState<string[]>([]);
  const [dia, setDia] = useState<string | null>(null);
  const [masAntiguosPrimero, setMasAntiguosPrimero] = useState(false);
  const [seleccionId, setSeleccionId] = useState<number | null>(null);
  const [verDetalleMovil, setVerDetalleMovil] = useState(false);
  const [modal, setModal] = useState<{ paciente: Paciente; resultado?: ResultadoLlamado } | null>(null);
  const [ultimo, setUltimo] = useState<UltimoRegistro | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [ficha, setFicha] = useState<Paciente | null>(null);
  const [edicion, setEdicion] = useState<Paciente | null>(null);
  // "Contesta y agenda" usa el mismo modal de agendar que el resto de la app.
  const [agendando, setAgendando] = useState<Paciente | null>(null);
  // "No contesta" pide confirmar el intento antes de registrarlo.
  const [sinRespuesta, setSinRespuesta] = useState<Paciente | null>(null);
  const { data: agendaData } = useAPI<Paciente[]>(
    agendando ? (esKine ? "/pacientes/?estado=INGRESADO&solo_mios=1" : "/pacientes/?estado=INGRESADO") : null,
  );

  const porContactar = useMemo(() => data?.por_contactar ?? [], [data]);
  const porCitar = useMemo(() => data?.por_citar ?? [], [data]);
  const todos = useMemo(() => [...porContactar, ...porCitar], [porContactar, porCitar]);
  // Cuántos pacientes caen en cada vista (alimenta los contadores de pestañas y del sidebar).
  const conteoVista = useMemo(() => {
    const m = {} as Record<Vista, number>;
    VISTAS.forEach((v) => (m[v.id] = 0));
    todos.forEach((p) => {
      const s = seccionDe(p);
      VISTAS.forEach((v) => v.incluye.includes(s) && (m[v.id] += 1));
    });
    return m;
  }, [todos]);
  // La base de la vista activa: la cola filtrada por las situaciones que incluye.
  const base = useMemo(() => todos.filter((p) => defVista.incluye.includes(seccionDe(p))), [todos, defVista]);

  const opcionesResponsable = useMemo(() => {
    const mapa = new Map<string, { label: string; total: number }>();
    base.forEach((p) => {
      if (!p.kine_asignado) return;
      const k = String(p.kine_asignado);
      mapa.set(k, { label: p.responsable_nombre ?? "Sin nombre", total: (mapa.get(k)?.total ?? 0) + 1 });
    });
    return Array.from(mapa.entries()).map(([value, v]) => ({ value, ...v })).sort((a, b) => a.label.localeCompare(b.label, "es"));
  }, [base]);

  const opcionesSector = useMemo(() => {
    const c = new Map<string, number>();
    base.forEach((p) => p.sector_cesfam && c.set(p.sector_cesfam, (c.get(p.sector_cesfam) ?? 0) + 1));
    return Array.from(c.entries()).map(([value, total]) => ({ value, label: value, total })).sort((a, b) => a.label.localeCompare(b.label, "es"));
  }, [base]);
  const opcionesCategoria = useMemo(() => {
    const c = new Map<string, number>();
    base.forEach((p) => p.categoria && c.set(p.categoria, (c.get(p.categoria) ?? 0) + 1));
    return Array.from(c.entries())
      .map(([value, total]) => ({ value, label: CATEGORIA_LABELS[value as keyof typeof CATEGORIA_LABELS] ?? value, total }))
      .sort((a, b) => a.label.localeCompare(b.label, "es"));
  }, [base]);
  const tramoAntiguedad = (d: number) => (d >= 365 ? "ANIO" : d >= 180 ? "SEMESTRE" : "RECIENTE");

  const visibles = useMemo(() => {
    const q = normalizeSearchText(busqueda);
    const rut = normalizeRut(busqueda);
    return base.filter((p) => {
      if (dia && claveDia(fechaDeMovimiento(p)) !== dia) return false;
      if (vista !== "citar" && estados.length && !estados.includes(p.estado)) return false;
      if (prioridades.length && !prioridades.includes(p.prioridad)) return false;
      if (responsables.length && !responsables.includes(String(p.kine_asignado))) return false;
      if (sectores.length && !sectores.includes(p.sector_cesfam)) return false;
      if (categorias.length && !categorias.includes(p.categoria)) return false;
      if (antiguedades.length && !antiguedades.includes(tramoAntiguedad(p.dias_en_lista))) return false;
      if (historiales.length && !historiales.includes(p.ultimo_llamado ? "CON" : "SIN")) return false;
      if (!q) return true;
      const texto = normalizeSearchText([p.nombre, p.id_ccr, p.diagnostico, p.sector_cesfam, p.telefono, p.telefono_recados].join(" "));
      return texto.includes(q) || (!!rut && normalizeRut(p.rut).includes(rut));
    });
  }, [base, busqueda, dia, estados, prioridades, responsables, sectores, categorias, antiguedades, historiales, vista]);

  // Por el día en que se movió a esta lista: del más nuevo al más antiguo, o al revés.
  // Dentro de cada grupo, los de riesgo alto de abandono van primero.
  const comparar = useMemo(() => {
    const signo = masAntiguosPrimero ? 1 : -1;
    return (a: Paciente, b: Paciente) =>
      Number(riesgoAlto(b)) - Number(riesgoAlto(a)) ||
      signo * (fechaDeMovimiento(a).localeCompare(fechaDeMovimiento(b)) || a.id - b.id);
  }, [masAntiguosPrimero]);
  // Cuántos pacientes se movieron cada día (alimenta el calendario).
  const conteosPorDia = useMemo(() => {
    const m = new Map<string, number>();
    base.forEach((p) => {
      const k = claveDia(fechaDeMovimiento(p));
      if (k) m.set(k, (m.get(k) ?? 0) + 1);
    });
    return m;
  }, [base]);
  const grupos = useMemo(() => agrupar(visibles, comparar), [visibles, comparar]);
  const orden = useMemo(() => grupos.flatMap((g) => g.pacientes), [grupos]);
  const seleccionado = orden.find((p) => p.id === seleccionId) ?? orden[0] ?? null;

  // El historial del siguiente paciente se pide por adelantado: tras registrar
  // un llamado la bandeja salta a él y su detalle aparece sin esperar.
  const siguienteId = seleccionado ? orden[orden.indexOf(seleccionado) + 1]?.id : undefined;
  useEffect(() => {
    if (siguienteId) precargar(`/pacientes/${siguienteId}/historial-completo/`);
  }, [siguienteId]);

  // La lista se memoriza: al marcar otra pestaña (render urgente) no se vuelven a
  // renderizar cientos de filas; solo cuando cambian los datos o la selección.
  const seleccionadoId = seleccionado?.id;
  const hayFiltros = !!(busqueda || estados.length || prioridades.length || responsables.length || sectores.length || categorias.length || antiguedades.length || historiales.length);
  const cargandoLista = isLoading || refrescando;
  // Estable entre renders: así la lista memorizada no se invalida por el callback.
  const elegirPaciente = useCallback((id: number) => {
    setSeleccionId(id);
    setVerDetalleMovil(true);
  }, []);
  const contenidoLista = useMemo(
    () => (
      <>
            {cargandoLista ? (
              <div className="space-y-2 p-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="h-[58px] animate-pulse rounded-xl bg-slate-100 dark:bg-ink-black-700" />
                ))}
              </div>
            ) : orden.length === 0 ? (
              <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-12 text-center">
                <FiPhoneCall className="mx-auto text-slate-300" size={26} aria-hidden="true" />
                <p className="mt-2 text-sm font-bold text-slate-700 dark:text-ink-black-100">
                  {hayFiltros ? "Nadie coincide con los filtros" : defVista.vacio}
                </p>
              </div>
            ) : (
              <ListaVirtual grupos={grupos} seleccionadoId={seleccionadoId} reducir={!!reducir} onElegir={elegirPaciente} />
            )}
      </>
    ),
    [cargandoLista, orden.length, hayFiltros, defVista, grupos, seleccionadoId, reducir, elegirPaciente],
  );

  /** Al pasar por una pestaña se precarga el detalle del primer paciente que mostrará. */
  function precargarVista(id: Vista) {
    const def = VISTAS.find((v) => v.id === id);
    if (!def || id === vistaUrl) return;
    const primero = agrupar(todos.filter((p) => def.incluye.includes(seccionDe(p))), comparar)[0]?.pacientes[0];
    if (primero) precargar(`/pacientes/${primero.id}/historial-completo/`);
  }

  // El "deshacer" vence a los 10 minutos.
  useEffect(() => {
    if (!ultimo) return;
    const resta = ultimo.en + MINUTOS_PARA_DESHACER * 60_000 - Date.now();
    const t = window.setTimeout(() => setUltimo(null), Math.max(0, resta));
    return () => window.clearTimeout(t);
  }, [ultimo]);

  /** Aplica el paciente actualizado a la cola y deja seleccionado al siguiente. */
  function aplicarRegistro(antes: Paciente, despues: Paciente, resultado: ResultadoLlamado) {
    const i = orden.findIndex((p) => p.id === antes.id);
    const siguiente = orden.filter((p) => p.id !== antes.id)[Math.max(0, i)] ?? null;
    void mutate(
      (d) =>
        d && {
          por_contactar: d.por_contactar.flatMap((p) => (p.id !== despues.id ? [p] : enCola(despues) ? [despues] : [])),
          por_citar: d.por_citar.flatMap((p) => (p.id !== despues.id ? [p] : perteneceA("citar", despues) ? [despues] : [])),
        },
      { revalidate: true },
    );
    // Tras registrar se pasa al siguiente de la lista, como en una bandeja de trabajo.
    setSeleccionId(siguiente?.id ?? null);
    if (despues.ultimo_llamado) setUltimo({ paciente: antes, llamadoId: despues.ultimo_llamado.id, resultado, en: Date.now() });
  }

  async function deshacer() {
    if (!ultimo) return;
    setOcupado(true);
    try {
      await deshacerLlamado(ultimo.paciente.id, ultimo.llamadoId);
      await mutate();
      irAVista(vistaDe(ultimo.paciente));
      setSeleccionId(ultimo.paciente.id);
      toast.info(`Se deshizo el llamado a ${nombreLegible(ultimo.paciente.nombre)}.`);
      setUltimo(null);
    } catch (err) {
      toast.error(getErrorMessage(err, "No se pudo deshacer el llamado."));
    } finally {
      setOcupado(false);
    }
  }

  if (!user) return null;

  const nExtra = prioridades.length + responsables.length + sectores.length + categorias.length + antiguedades.length + historiales.length;
  const filtrosActivos = busqueda || estados.length || nExtra;

  return (
    <div className="flex flex-col gap-3 text-[13px] lg:h-[max(560px,calc(100dvh-64px-2rem))]">
      <div className="ccr-panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl print:hidden">
      <header className="shrink-0 px-5 py-4 print:hidden">
        <div className="space-y-3">
          <h1 className="sr-only">Llamados</h1>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
            <div className="relative min-w-[180px] flex-1 sm:max-w-sm">
              <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={14} aria-hidden="true" />
              <input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="ccr-control-input w-full pl-9 pr-3"
                placeholder="Nombre, RUT, teléfono o diagnóstico"
                aria-label="Buscar paciente"
              />
            </div>
          {vista !== "citar" && (
            <MultiSelectFiltro
                sinAnimacion
              label="Estado"
              textoTodos
              values={estados}
              opciones={[
                { value: "PENDIENTE", label: "Pendiente", total: base.filter((p) => p.estado === "PENDIENTE").length },
                { value: "RESCATE", label: "Rescate", total: base.filter((p) => p.estado === "RESCATE").length },
              ]}
              onChange={setEstados}
            />
          )}
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMasAntiguosPrimero((v) => !v)}
                title="Cambiar el orden de la lista"
                className="ccr-control-button"
              >
                {masAntiguosPrimero ? <FiArrowUp size={13} aria-hidden="true" /> : <FiArrowDown size={13} aria-hidden="true" />}
                {masAntiguosPrimero ? "Más antiguos primero" : "Más nuevos primero"}
              </button>
              {vista !== "citar" && vista !== "volver" && (
                <CalendarioCola
                  conteos={conteosPorDia}
                  valor={dia}
                  onChange={setDia}
                  titulo="Pasaron a Llamados por día"
                />
              )}
            </div>
            <button
              type="button"
              aria-expanded={masFiltros}
              aria-controls="llamados-mas-filtros"
              onClick={() => setMasFiltros((v) => !v)}
              className="ccr-control-button"
            >
              <FiFilter size={13} aria-hidden="true" />
              Filtros
              {nExtra > 0 && <span className="rounded-full bg-blue-500 px-1.5 text-[10px] font-bold leading-4 text-white">{nExtra}</span>}
            </button>
            {filtrosActivos ? (
              <button
                type="button"
                aria-label="Limpiar filtros"
                title="Limpiar filtros"
                onClick={() => {
                  setBusqueda("");
                  setEstados([]);
                  setPrioridades([]);
                  setResponsables([]);
                  setSectores([]);
                  setCategorias([]);
                  setAntiguedades([]);
                  setHistoriales([]);
                }}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 text-red-600 outline-none hover:bg-red-50 focus-visible:ring-2 focus-visible:ring-red-500/30 dark:border-red-500/40 dark:text-red-300 dark:hover:bg-red-500/10"
              >
                <FiX size={14} aria-hidden="true" />
              </button>
            ) : null}
            <MenuAcciones
              acciones={[
                {
                  label: "Actualizar",
                  detalle: "Vuelve a cargar la cola",
                  tono: "azul",
                  icon: <FiRefreshCw size={13} aria-hidden="true" />,
                  onClick: () => void actualizarCola(),
                },
                {
                  label: "Imprimir",
                  detalle: "Lista de pacientes por llamar",
                  tono: "verde",
                  icon: <FiPrinter size={13} aria-hidden="true" />,
                  onClick: () => window.print(),
                },
              ]}
            />
          </div>

          {masFiltros && (
            <div id="llamados-mas-filtros" className="grid grid-cols-1 gap-2 border-t border-slate-100 pt-3 dark:border-ink-black-700 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
          <MultiSelectFiltro
            anchoCompleto
            sinAnimacion
            label="Prioridad"
            values={prioridades}
            opciones={(["ALTA", "MEDIANA", "MODERADA", "LICENCIA_MEDICA"] as const).map((v) => ({
              value: v,
              label: PRIORIDAD_LABELS[v],
              total: base.filter((p) => p.prioridad === v).length,
            }))}
            onChange={setPrioridades}
          />
          {!esKine && opcionesResponsable.length > 1 && (
            <MultiSelectFiltro anchoCompleto sinAnimacion label="Responsable" textoTodos values={responsables} opciones={opcionesResponsable} onChange={setResponsables} />
          )}
          {opcionesSector.length > 1 && (
            <MultiSelectFiltro anchoCompleto sinAnimacion label="Sector" textoTodos values={sectores} opciones={opcionesSector} onChange={setSectores} />
          )}
          {opcionesCategoria.length > 1 && (
            <MultiSelectFiltro anchoCompleto sinAnimacion label="Categoría" values={categorias} opciones={opcionesCategoria} onChange={setCategorias} />
          )}
          <MultiSelectFiltro
            anchoCompleto
            sinAnimacion
            label="Antigüedad"
            values={antiguedades}
            opciones={[
              { value: "ANIO", label: "1 año o más", total: base.filter((p) => tramoAntiguedad(p.dias_en_lista) === "ANIO").length },
              { value: "SEMESTRE", label: "6 a 12 meses", total: base.filter((p) => tramoAntiguedad(p.dias_en_lista) === "SEMESTRE").length },
              { value: "RECIENTE", label: "Menos de 6 meses", total: base.filter((p) => tramoAntiguedad(p.dias_en_lista) === "RECIENTE").length },
            ]}
            onChange={setAntiguedades}
          />
          <MultiSelectFiltro
            anchoCompleto
            sinAnimacion
            label="Llamados"
            textoTodos
            values={historiales}
            opciones={[
              { value: "SIN", label: "Sin llamados previos", total: base.filter((p) => !p.ultimo_llamado).length },
              { value: "CON", label: "Ya llamados", total: base.filter((p) => !!p.ultimo_llamado).length },
            ]}
            onChange={setHistoriales}
          />
            </div>
          )}
        </div>
      </header>

      <div className="flex shrink-0 items-center gap-3 border-t border-slate-200 bg-slate-50/60 px-5 py-2.5 dark:border-ink-black-600 dark:bg-ink-black-900/40 print:hidden">
          <div
            ref={barraTabs}
            className="inline-flex min-w-0 max-w-full scroll-px-1 items-center gap-0.5 overflow-x-auto scroll-smooth rounded-xl bg-slate-100 p-1 [scrollbar-width:none] dark:bg-ink-black-900 [&::-webkit-scrollbar]:hidden"
            role="tablist"
            aria-label="Sección"
          >
            {VISTAS.map(({ id, label }) => {
              const activa = vistaUrl === id;
              const total = conteoVista[id];
              return (
              <button
                key={id}
                ref={activa ? tabActivo : undefined}
                type="button"
                role="tab"
                aria-selected={activa}
                onPointerEnter={() => precargarVista(id)}
                onFocus={() => precargarVista(id)}
                onClick={() => {
                  if (activa) return;
                  // Se reinician en una transición (junto con la lista diferida) y sin
                  // crear arreglos nuevos, para que la pastilla se mueva sin esperar.
                  startTransition(() => {
                    setSeleccionId(null);
                    setEstados((e) => (e.length ? [] : e));
                    setDia(null);
                  });
                  // La URL es la fuente de la vista; cambiarla sincroniza el sidebar.
                  irAVista(id);
                }}
                className={`relative inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-lg px-3 text-xs font-bold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                  activa ? "text-white" : "text-slate-500 hover:text-slate-900 dark:text-ink-black-300 dark:hover:text-white"
                }`}
              >
                {activa && (
                  <motion.span
                    layoutId="llamados-tab-activo"
                    aria-hidden="true"
                    className="absolute inset-0 rounded-lg bg-blue-500 shadow-sm dark:bg-blue-500"
                    transition={reducir ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 32, mass: 0.9 }}
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  {label}
                  <span
                    className={`rounded-full px-1.5 text-[10px] tabular-nums leading-4 ${
                      activa ? "bg-white/25 text-white" : "bg-slate-200/70 text-slate-600 dark:bg-ink-black-600 dark:text-ink-black-200"
                    }`}
                  >
                    {total}
                  </span>
                </span>
              </button>
              );
            })}
          </div>
          <AyudaLlamados />
          {seleccionado && (
            <div className="ml-auto flex items-center gap-2">
              <span className="h-6 w-px bg-slate-200 dark:bg-ink-black-600" aria-hidden="true" />
              <button
                type="button"
                onClick={() => setEdicion(seleccionado)}
                title="Editar los datos de contacto del paciente"
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-[12px] font-bold text-slate-700 outline-none transition-colors hover:border-blue-300 hover:bg-blue-50/60 hover:text-blue-600 focus-visible:ring-2 focus-visible:ring-blue-500/30 dark:border-ink-black-600 dark:bg-ink-black-800 dark:text-ink-black-200 dark:hover:bg-ink-black-700"
              >
                <FiEdit2 size={13} aria-hidden="true" />
                Editar contacto
              </button>
              <button
                type="button"
                onClick={() => setFicha(seleccionado)}
                title="Ver la ficha completa del paciente"
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-[12px] font-bold text-slate-700 outline-none transition-colors hover:border-blue-300 hover:bg-blue-50/60 hover:text-blue-600 focus-visible:ring-2 focus-visible:ring-blue-500/30 dark:border-ink-black-600 dark:bg-ink-black-800 dark:text-ink-black-200 dark:hover:bg-ink-black-700"
              >
                <FiEye size={13} aria-hidden="true" />
                Ficha
              </button>
            </div>
          )}
      </div>

      <AnimatePresence initial={false}>
        {ultimo && (
          <motion.div
            initial={reducir ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducir ? undefined : { opacity: 0, y: -6 }}
            role="status"
            className="mx-4 mb-3 flex shrink-0 items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm print:hidden dark:border-ink-black-600 dark:bg-ink-black-800"
          >
            <FiCheckCircle size={15} className="shrink-0 text-blue-600 dark:text-blue-300" aria-hidden="true" />
            <p className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-slate-700 dark:text-ink-black-100">
              {META_RESULTADO[ultimo.resultado].corto}: <span className="font-bold">{nombreLegible(ultimo.paciente.nombre)}</span>
            </p>
            <button type="button" disabled={ocupado} onClick={() => void deshacer()} className="ccr-control-button disabled:opacity-50">
              <FiRotateCcw size={13} aria-hidden="true" />
              Deshacer
            </button>
            <button
              type="button"
              onClick={() => setUltimo(null)}
              aria-label="Cerrar aviso"
              title="Cerrar"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 outline-none transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-blue-500/30 dark:text-ink-black-300 dark:hover:bg-ink-black-700"
            >
              <FiX size={14} aria-hidden="true" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {error && (
        <p className="mx-4 mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700 print:hidden">
          {getErrorMessage(error, "No se pudo cargar la cola de llamados.")}
        </p>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 border-t border-slate-200 print:hidden dark:border-ink-black-600 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
        {/* Lista */}
        <section
          aria-label="Pacientes por llamar"
          className={`relative min-h-0 flex-col overflow-hidden lg:border-r lg:border-slate-200 dark:lg:border-ink-black-600 ${verDetalleMovil ? "hidden lg:flex" : "flex"}`}
        >
          {/* Al cambiar de pestaña la lista se desliza hacia el lado de la pestaña elegida,
              acompañando a la pastilla. La nueva entra a la vez que sale la anterior
              (popLayout), así no hay que esperar a que termine la salida. */}
          <AnimatePresence mode="popLayout" initial={false} custom={sentido}>
          <motion.div
            key={vista}
            custom={sentido}
            variants={reducir ? undefined : DESLIZAR_LISTA}
            initial="entrar"
            animate="centro"
            exit="salir"
            className="flex min-h-0 flex-1 flex-col"
          >
            {contenidoLista}
          </motion.div>
          </AnimatePresence>
          {orden.length > 0 && (
            <p className="hidden shrink-0 items-center gap-1.5 border-t border-slate-100 px-4 py-2 text-[11px] font-medium text-slate-500 dark:text-slate-400 dark:border-ink-black-700 lg:flex">
              {orden.length} paciente{orden.length !== 1 ? "s" : ""}
              <PistaAyuda
                etiqueta="Cómo leer cada fila"
                texto="Arriba de cada nombre va la fecha en que el paciente se movió a esta lista; a la derecha, los días que lleva esperando. El punto de color es la prioridad (rojo alta, ámbar mediana, verde moderada). “Intentos 1/3” son los llamados sin respuesta sobre el máximo."
              />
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
              key={seleccionado.id}
              initial={reducir ? false : { opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reducir ? undefined : { opacity: 0, x: -6 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              className="flex min-h-0 flex-1 flex-col"
            >
              <Detalle
                paciente={seleccionado}
                mostrarResponsable={!esKine}
                ocupado={ocupado}
                onVolver={() => setVerDetalleMovil(false)}
                onResultado={(resultado) =>
                  resultado === "CONTESTA_CONFIRMADO" ? setAgendando(seleccionado) : setModal({ paciente: seleccionado, resultado })
                }
                onNoContesta={() => setSinRespuesta(seleccionado)}
                onEditar={() => setEdicion(seleccionado)}
              />
            </motion.div>
          ) : (
            <motion.div
              key="vacio"
              initial={reducir ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={reducir ? undefined : { opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center"
            >
              <FiPhoneCall className="text-slate-300" size={30} aria-hidden="true" />
              <p className="mt-2 text-sm font-bold text-slate-700 dark:text-ink-black-100">Sin paciente seleccionado</p>
            </motion.div>
          )}
          </AnimatePresence>
        </section>
      </div>
      </div>

      {modal && (
        <RegistrarContactoModal
          paciente={modal.paciente}
          resultadoInicial={modal.resultado}
          onAgendar={(p) => setAgendando(p)}
          soloOtros={!modal.resultado}
          onCorregirTelefono={(p) => setEdicion(p)}
          onClose={() => setModal(null)}
          onSuccess={(despues, resultado) => {
            if (despues && resultado) aplicarRegistro(modal.paciente, despues, resultado);
          }}
        />
      )}

      {sinRespuesta && (
        <NoContestaModal
          paciente={sinRespuesta}
          onClose={() => setSinRespuesta(null)}
          onSuccess={(despues) => aplicarRegistro(sinRespuesta, despues, "NO_CONTESTA")}
        />
      )}

      {agendando && (
        <ProximaAtencionModal
          paciente={agendando}
          agenda={unwrapResults(agendaData)}
          onClose={() => setAgendando(null)}
          onConfirm={async (fechaHora, observacion) => {
            const antes = agendando;
            const despues = await registrarLlamado(antes, {
              resultado: "CONTESTA_CONFIRMADO",
              notas: observacion ?? "",
              fecha_atencion: fechaHora,
            });
            aplicarRegistro(antes, despues, "CONTESTA_CONFIRMADO");
          }}
          successMessage="Llamado registrado y cita agendada."
        />
      )}

      {edicion && (
        <EditarPacienteModal
          paciente={edicion}
          mode="contact-only"
          onClose={() => setEdicion(null)}
          onGuardado={() => {
            setEdicion(null);
            void mutate();
          }}
        />
      )}

      {ficha && <FichaPaciente paciente={ficha} usuario={user} onClose={() => setFicha(null)} onRefresh={() => void mutate()} />}

      <TablaImpresion titulo={defVista.titulo} pacientes={orden} />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Lista
// -----------------------------------------------------------------------------

/** Intentos sin respuesta en el estado actual y si el proximo cambia el estado. */
function intentosDe(p: Paciente) {
  const umbral = p.intentos_umbral ?? null;
  const hechos = umbral ? Math.min(p.intentos_estado ?? 0, umbral) : 0;
  return { umbral, hechos, ultimo: umbral !== null && hechos === umbral - 1 };
}

function tonoIntentos(hechos: number, ultimo: boolean) {
  if (ultimo) return "bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/15 dark:text-red-200 dark:ring-red-500/30";
  if (hechos > 0) return "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-200 dark:ring-amber-500/30";
  return "bg-slate-50 text-slate-500 ring-slate-200 dark:bg-ink-black-800 dark:text-ink-black-300 dark:ring-ink-black-600";
}

/** Insignia "Intentos 2/3" de la lista. Ingresados por citar: total de llamados. */
function Intentos({ paciente }: { paciente: Paciente }) {
  const { umbral, hechos, ultimo } = intentosDe(paciente);
  if (!umbral) {
    const total = paciente.llamados_count ?? 0;
    if (!total) return null;
    return (
      <span className={`shrink-0 rounded px-1.5 py-px text-[10.5px] font-bold tabular-nums ring-1 ring-inset ${tonoIntentos(0, false)}`}>
        {total} {total === 1 ? "llamado" : "llamados"}
      </span>
    );
  }
  const texto = `${hechos} de ${umbral} intentos sin respuesta`;
  return (
    <span
      className={`shrink-0 rounded px-1.5 py-px text-[10.5px] font-bold tabular-nums ring-1 ring-inset ${tonoIntentos(hechos, ultimo)}`}
      title={ultimo ? `${texto}. El próximo sin respuesta cambia el estado.` : texto}
      aria-label={texto}
    >
      Intentos {hechos}/{umbral}
    </span>
  );
}

/** Filas de la lista que llevan animación de entrada y de reordenamiento. */
const FILAS_ANIMADAS = 20;

/** Deslizamiento de la lista al cambiar de pestaña; `sentido` 1 = hacia la derecha. */
const DESLIZAR_LISTA = {
  entrar: (sentido: number) => ({ opacity: 0, x: sentido * 28 }),
  centro: { opacity: 1, x: 0, transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const } },
  salir: (sentido: number) => ({ opacity: 0, x: sentido * -28, transition: { duration: 0.14, ease: "easeIn" as const } }),
};

/** Entrada suave de las tarjetas del panel; sin movimiento si el usuario lo pidió. */
function useEntrada(indice: number) {
  const reducir = useReducedMotion();
  return reducir
    ? {}
    : {
        initial: { opacity: 0, y: 8 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.28, delay: indice * 0.06, ease: [0.22, 1, 0.36, 1] as const },
      };
}

/** Puntos de intentos: cada uno aparece con un pequeño rebote; el último intento pulsa en rojo. */
function PuntosIntentos({ hechos, umbral, ultimo }: { hechos: number; umbral: number; ultimo: boolean }) {
  const reducir = useReducedMotion();
  return (
    <span className="flex items-center gap-1.5" role="img" aria-label={`${hechos} de ${umbral} intentos sin respuesta`}>
      {Array.from({ length: umbral }, (_, i) => {
        const lleno = i < hechos;
        const pulsa = ultimo && lleno && i === hechos - 1 && !reducir;
        return (
          <motion.span
            key={i}
            initial={reducir ? false : { scale: 0.3, opacity: 0 }}
            animate={pulsa ? { scale: [1, 1.35, 1], opacity: 1 } : { scale: 1, opacity: 1 }}
            transition={
              pulsa
                ? { duration: 1.4, repeat: Infinity, repeatDelay: 1.2, ease: "easeInOut" }
                : { type: "spring", stiffness: 520, damping: 18, delay: 0.18 + i * 0.07 }
            }
            className={`h-2.5 w-2.5 rounded-full ${lleno ? (ultimo ? "bg-red-500" : "bg-amber-500") : "bg-black/10 dark:bg-white/20"}`}
          />
        );
      })}
    </span>
  );
}

/** Número grande que se desliza al cambiar de valor. */
function NumeroAnimado({ valor, className = "" }: { valor: number | string; className?: string }) {
  const reducir = useReducedMotion();
  return (
    <span className={`relative inline-flex overflow-hidden tabular-nums ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={String(valor)}
          initial={reducir ? false : { y: "70%", opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={reducir ? undefined : { y: "-70%", opacity: 0 }}
          transition={{ duration: 0.22, ease: "easeOut" }}
          className="inline-block"
        >
          {valor}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** Intentos y llamados totales: una tarjeta de dos filas que acompaña a la de teléfonos. */
function ContadorIntentos({ paciente: p }: { paciente: Paciente }) {
  const { umbral, hechos, ultimo } = intentosDe(p);
  const total = p.llamados_count ?? 0;
  const enRescate = p.estado === "RESCATE";
  const entrada = useEntrada(1);
  return (
    <motion.div {...entrada} className={`flex flex-col justify-center rounded-lg px-3 ring-1 ring-inset ${tonoIntentos(umbral ? hechos : 0, umbral ? ultimo : false)}`}>
      <div className="flex items-center justify-between gap-2 py-1.5">
        <p className="flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold">
          Intentos
          <PistaAyuda
            texto={
              umbral
                ? "Llamados en que el paciente no contestó, sobre el máximo permitido. Al llegar al máximo pasa a Rescate y, si sigue sin contestar, a egreso administrativo."
                : "Solo se cuentan en pacientes de la lista de espera. Los ingresados no pasan a Rescate por no contestar."
            }
          />
        </p>
        {umbral ? (
          <p className="flex items-center gap-2 whitespace-nowrap">
            <span className="flex items-baseline gap-1">
              <NumeroAnimado valor={hechos} className="text-[15px] font-extrabold leading-tight" />
              <span className="text-[11.5px] font-bold">de {umbral}</span>
            </span>
            <PuntosIntentos hechos={hechos} umbral={umbral} ultimo={ultimo} />
          </p>
        ) : (
          <p className="text-[11px] font-semibold">No aplica a ingresados</p>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-black/5 py-1.5 dark:border-white/10">
        <p className="flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold">
          Llamados totales
          <PistaAyuda texto="Todos los llamados registrados a este paciente, con o sin respuesta." />
        </p>
        <NumeroAnimado valor={total} className="text-[15px] font-extrabold leading-tight text-slate-900 dark:text-ink-black-50" />
      </div>
      {umbral && ultimo ? (
        <p className="border-t border-black/5 py-1 text-[10.5px] font-semibold dark:border-white/10">
          Si no contesta: {enRescate ? "egreso administrativo" : "pasa a Rescate"}
        </p>
      ) : null}
    </motion.div>
  );
}

type FilaVirtual =
  | { tipo: "grupo"; key: string; grupo: Grupo; primero: boolean }
  | { tipo: "paciente"; key: string; paciente: Paciente; pos: number };

/**
 * Lista de la cola virtualizada: solo existen en el DOM las filas visibles
 * (más un margen), así una pestaña con cientos de pacientes abre al instante.
 * El título del grupo en curso queda fijo arriba mientras se desplaza.
 */
const ListaVirtual = memo(function ListaVirtual({
  grupos,
  seleccionadoId,
  reducir,
  onElegir,
}: {
  grupos: Grupo[];
  seleccionadoId: number | undefined;
  reducir: boolean;
  onElegir: (id: number) => void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const filas = useMemo(() => {
    const out: FilaVirtual[] = [];
    let pos = 0;
    grupos.forEach((g, i) => {
      out.push({ tipo: "grupo", key: `g-${g.id}`, grupo: g, primero: i === 0 });
      g.pacientes.forEach((p) => out.push({ tipo: "paciente", key: `p-${p.id}`, paciente: p, pos: pos++ }));
    });
    return out;
  }, [grupos]);
  const indicesGrupo = useMemo(() => filas.flatMap((f, i) => (f.tipo === "grupo" ? [i] : [])), [filas]);
  const grupoActivo = useRef(0);

  const virtual = useVirtualizer({
    count: filas.length,
    getScrollElement: () => scroll.current,
    estimateSize: (i) => (filas[i].tipo === "grupo" ? 30 : 74),
    getItemKey: (i) => filas[i].key,
    overscan: 8,
    paddingEnd: 8,
    // Siempre se incluye el título del grupo en curso, aunque ya haya pasado de largo.
    rangeExtractor: useCallback(
      (rango: Range) => {
        grupoActivo.current = [...indicesGrupo].reverse().find((i) => rango.startIndex >= i) ?? 0;
        const indices = new Set([grupoActivo.current, ...defaultRangeExtractor(rango)]);
        return [...indices].sort((x, y) => x - y);
      },
      [indicesGrupo],
    ),
  });

  // Cada fila anima su entrada una sola vez: al volver a aparecer por scroll ya no.
  const yaAnimadas = useRef(new Set<number>());

  return (
    <div ref={scroll} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
      <ul className="relative w-full" style={{ height: virtual.getTotalSize() }}>
        {virtual.getVirtualItems().map((item) => {
          const fila = filas[item.index];
          if (fila.tipo === "grupo") {
            const fijo = item.index === grupoActivo.current;
            return (
              <li
                key={item.key}
                data-index={item.index}
                ref={virtual.measureElement}
                aria-hidden={fijo && item.start < (scroll.current?.scrollTop ?? 0) ? true : undefined}
                className={`left-0 top-0 z-10 w-full bg-white/95 px-4 pb-1 text-[11px] font-bold text-slate-500 backdrop-blur dark:bg-ink-black-800/95 dark:text-ink-black-300 ${
                  fila.primero ? "pt-2.5" : "pt-3"
                } ${fijo ? "sticky" : "absolute"}`}
                style={fijo ? undefined : { transform: `translateY(${item.start}px)` }}
              >
                {fila.grupo.titulo} <span className="tabular-nums text-slate-500">{fila.grupo.pacientes.length}</span>
              </li>
            );
          }
          const p = fila.paciente;
          const animar = !reducir && fila.pos < FILAS_ANIMADAS && !yaAnimadas.current.has(p.id);
          yaAnimadas.current.add(p.id);
          return (
            <li
              key={item.key}
              data-index={item.index}
              ref={virtual.measureElement}
              className="absolute left-0 top-0 w-full px-2 pb-1"
              style={{ transform: `translateY(${item.start}px)` }}
            >
              <motion.div
                initial={animar ? { opacity: 0, x: -8 } : false}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.18, delay: Math.min(fila.pos, 8) * 0.02 }}
              >
                <ItemLista paciente={p} fecha={fechaDeMovimiento(p)} activo={seleccionadoId === p.id} onClick={() => onElegir(p.id)} />
              </motion.div>
            </li>
          );
        })}
      </ul>
    </div>
  );
});

function ItemLista({ paciente: p, fecha, activo, onClick }: { paciente: Paciente; fecha: string; activo: boolean; onClick: () => void }) {
  const ultimo = p.ultimo_llamado;
  const reprogramado = reprogramadoAFuturo(p);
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
      <span className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-[13px] font-extrabold text-slate-900 dark:text-ink-black-50">{nombreLegible(p.nombre)}</span>
        <span className="shrink-0 text-[11px] font-bold tabular-nums text-slate-500 dark:text-slate-400" title="Días en lista de espera">
          {p.dias_en_lista} d
        </span>
      </span>
      <span className="mt-1 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-500 dark:text-ink-black-300">
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${p.prioridad === "ALTA" ? "bg-red-500" : p.prioridad === "MEDIANA" ? "bg-amber-500" : p.prioridad === "MODERADA" ? "bg-emerald-500" : "bg-slate-400"}`} aria-hidden="true" />
          <span className="shrink-0">{PRIORIDAD_LABELS[p.prioridad]}</span>
          <span aria-hidden="true">·</span>
          <FiCalendar size={11} className="shrink-0" aria-hidden="true" />
          <span className="truncate tabular-nums">{formatearFecha(fecha)}</span>
        </span>
        <Intentos paciente={p} />
      </span>
      <span className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-ink-black-300">
        {riesgoAlto(p) && (
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded bg-red-50 px-1.5 py-px text-[10.5px] font-bold text-red-700 dark:bg-red-500/15 dark:text-red-200"
            title={`Riesgo alto de abandono: ${(p.riesgo_factores ?? []).join(", ")}`}
          >
            <FiAlertTriangle size={10} aria-hidden="true" /> Riesgo alto
          </span>
        )}
        {p.estado === "RESCATE" && <span className="shrink-0 rounded bg-amber-50 px-1.5 py-px text-[10.5px] font-bold text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">Rescate</span>}
        <span className="min-w-0 truncate">
          {reprogramado
            ? `Llamar ${formatearFechaHoraCorta(p.proximo_llamado)}`
            : ultimo
              ? `${META_RESULTADO[ultimo.resultado]?.corto ?? ultimo.resultado_label} ${haceDias(ultimo.fecha)}`
              : "Sin llamados"}
        </span>
      </span>
    </button>
  );
}

// -----------------------------------------------------------------------------
// Detalle
// -----------------------------------------------------------------------------

/** Tarjeta de acción de la barra inferior: ícono, título y qué hará. */
function AccionLlamado({
  icon,
  titulo,
  detalle,
  onClick,
  disabled,
  principal = false,
}: {
  icon: ReactNode;
  titulo: string;
  detalle: string;
  onClick: () => void;
  disabled: boolean;
  principal?: boolean;
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      disabled={disabled}
      whileTap={disabled ? undefined : { scale: 0.98 }}
      className={`group flex min-w-0 items-center gap-3 rounded-xl border px-3.5 py-3 text-left outline-none transition-all duration-150 focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 dark:focus-visible:ring-offset-ink-black-900 ${
        principal
          ? "border-blue-600 bg-gradient-to-b from-blue-500 to-blue-600 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,0.7)] hover:from-blue-500 hover:to-blue-700 hover:shadow-[0_10px_22px_-8px_rgba(37,99,235,0.8)]"
          : "border-slate-200 bg-white text-slate-800 shadow-sm hover:-translate-y-px hover:border-blue-300 hover:shadow-md dark:border-ink-black-600 dark:bg-ink-black-800 dark:text-ink-black-100 dark:hover:border-blue-500/50 dark:hover:bg-ink-black-700"
      }`}
    >
      <span
        aria-hidden="true"
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors ${
          principal
            ? "bg-white/20 text-white"
            : "bg-slate-100 text-slate-500 group-hover:bg-blue-50 group-hover:text-blue-600 dark:bg-ink-black-700 dark:text-ink-black-200 dark:group-hover:bg-blue-500/15 dark:group-hover:text-blue-300"
        }`}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-bold leading-tight">{titulo}</span>
        <span className={`mt-0.5 block truncate text-[11px] font-medium leading-tight ${principal ? "text-blue-100" : "text-slate-500 dark:text-ink-black-300"}`}>
          {detalle}
        </span>
      </span>
    </motion.button>
  );
}

function Telefono({ etiqueta, numero }: { etiqueta: string; numero: string }) {
  return (
    <div className="flex items-center gap-3 px-3 py-1.5 transition-colors hover:bg-blue-50/40 dark:hover:bg-blue-500/10">
      <p className="w-[58px] shrink-0 text-[11px] font-semibold text-slate-500">{etiqueta}</p>
      <p className="min-w-0 flex-1 truncate text-[14px] font-extrabold leading-tight tabular-nums text-slate-900 dark:text-ink-black-50">{numero}</p>
      <BotonCopiar texto={numero} etiqueta={`teléfono ${etiqueta.toLowerCase()}`} />
    </div>
  );
}

function Telefonos({ telefonos }: { telefonos: { etiqueta: string; numero: string }[] }) {
  const entrada = useEntrada(0);
  return (
    <motion.div {...entrada} className="flex flex-col justify-center divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 dark:divide-ink-black-700 dark:border-ink-black-600">
      {telefonos.map((t) => (
        <Telefono key={t.etiqueta} etiqueta={t.etiqueta} numero={t.numero} />
      ))}
    </motion.div>
  );
}

function Dato({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="text-[10.5px] font-semibold leading-tight text-slate-500">{label}</dt>
      <dd className="break-words text-[12.5px] font-bold leading-snug text-slate-800 dark:text-ink-black-100">{children}</dd>
    </div>
  );
}

/** Separa "nota libre | Datos de la carga: Clave: valor. Clave: valor." en nota y etiquetas. */
function parsearObservaciones(texto: string): { nota: string; datos: { clave: string; valor: string }[] } {
  const notas: string[] = [];
  const datos: { clave: string; valor: string }[] = [];
  for (const parte of texto.split(" | ").map((t) => t.trim()).filter(Boolean)) {
    if (!/^Datos de la carga:/i.test(parte)) {
      notas.push(parte);
      continue;
    }
    const cuerpo = parte.replace(/^Datos de la carga:\s*/i, "");
    for (const par of cuerpo.split(/\.\s+(?=[^:.]{2,30}:)/)) {
      const i = par.indexOf(":");
      if (i < 0) continue;
      const clave = par.slice(0, i).trim();
      // El sector ya se muestra como chip en "Datos del paciente": no lo repitas aquí.
      if (/^sector/i.test(clave)) continue;
      let valor = par.slice(i + 1).trim().replace(/\.$/, "");
      if (/categor/i.test(clave)) valor = (CATEGORIA_LABELS as Record<string, string>)[valor] ?? valor;
      else if (/estado/i.test(clave)) valor = (ESTADO_LABELS as Record<string, string>)[valor] ?? valor;
      if (clave && valor) datos.push({ clave, valor });
    }
  }
  return { nota: notas.join(" · "), datos };
}

/** Nota del paciente (recortable) y datos de la carga como etiquetas. */
function Observaciones({ texto }: { texto: string }) {
  const reducir = useReducedMotion();
  const [abierto, setAbierto] = useState(false);
  const { nota, datos } = useMemo(() => parsearObservaciones(texto), [texto]);
  const largo = nota.length > 110;
  return (
    <div className="space-y-1.5 border-t border-slate-100 px-3 py-2 dark:border-ink-black-700">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[10.5px] font-semibold text-slate-500">{nota ? "Observaciones" : "Datos de la carga"}</p>
        {largo && (
          <button
            type="button"
            onClick={() => setAbierto((v) => !v)}
            aria-expanded={abierto}
            className="text-[10.5px] font-bold text-blue-600 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-blue-500/30 dark:text-blue-300"
          >
            {abierto ? "Ver menos" : "Ver más"}
          </button>
        )}
      </div>
      {nota && (
        <motion.p
          layout={reducir ? false : "size"}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className={`border-l-2 border-slate-200 pl-2.5 text-[12px] leading-snug text-slate-700 dark:border-ink-black-600 dark:text-ink-black-100 ${abierto ? "" : "line-clamp-2"}`}
        >
          {nota}
        </motion.p>
      )}
      {datos.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {datos.map((d, i) => (
            <motion.span
              key={d.clave}
              initial={reducir ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: 0.1 + i * 0.05 }}
              className="inline-flex items-baseline gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] dark:bg-ink-black-900"
            >
              <span className="font-medium text-slate-500 dark:text-ink-black-300">{d.clave}</span>
              <span className="font-bold text-slate-800 dark:text-ink-black-50">{d.valor}</span>
            </motion.span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Sector como chip con color (ROJO, AZUL…); gris neutro si el nombre no es un color. */
function ChipSector({ sector }: { sector?: string | null }) {
  const nombre = sector?.trim();
  if (!nombre) return <span className="text-slate-400">—</span>;
  const { dot, chip } = sectorColorClasses(nombre);
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[11.5px] font-bold ${chip}`}>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
      {nombre}
    </span>
  );
}

function DatosPaciente({ paciente: p, mostrarResponsable }: { paciente: Paciente; mostrarResponsable: boolean }) {
  const entrada = useEntrada(2);
  return (
    <motion.section {...entrada} aria-label="Datos del paciente" className="overflow-hidden rounded-lg border border-slate-200 dark:border-ink-black-600">
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 px-3 py-2 sm:grid-cols-4">
        <Dato label="Edad">{p.edad ? `${p.edad} años` : "—"}</Dato>
        {p.estado === "INGRESADO" ? (
          <Dato label="Ingresó">{formatearFecha(p.fecha_ingreso) || "—"}</Dato>
        ) : (
          <Dato label="En lista">{p.dias_en_lista} días</Dato>
        )}
        <Dato label="Sector"><ChipSector sector={p.sector_cesfam || p.sector_oficial} /></Dato>
        {mostrarResponsable && <Dato label="Responsable">{p.responsable_nombre ?? "—"}</Dato>}
        <Dato label="Diagnóstico" className="col-span-full">{p.diagnostico || "—"}</Dato>
      </dl>
      {riesgoAlto(p) && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-red-100 bg-red-50/70 px-3 py-2 text-[11px] dark:border-red-500/20 dark:bg-red-500/10">
          <span className="inline-flex items-center gap-1 font-extrabold text-red-700 dark:text-red-200">
            <FiAlertTriangle size={11} aria-hidden="true" /> Riesgo de abandono
            <span className="rounded-full bg-red-600 px-2 py-px text-[10px] font-bold uppercase tracking-wide text-white dark:bg-red-500">Alto</span>
          </span>
          {(p.riesgo_factores ?? []).map((f) => (
            <span key={f} className="rounded-full bg-white/80 px-2 py-px font-semibold text-red-800 dark:bg-red-500/15 dark:text-red-100">
              {f}
            </span>
          ))}
          <PistaAyuda etiqueta="Qué es el riesgo de abandono" texto={AYUDA_RIESGO} />
        </div>
      )}
      {p.observaciones && <Observaciones texto={p.observaciones} />}
    </motion.section>
  );
}

const PUNTO_TONO = { azul: "bg-blue-500", ambar: "bg-amber-500", rojo: "bg-red-500", gris: "bg-slate-400" } as const;
const TEXTO_TONO = {
  azul: "text-blue-700 dark:text-blue-300",
  ambar: "text-amber-800 dark:text-amber-200",
  rojo: "text-red-700 dark:text-red-300",
  gris: "text-slate-800 dark:text-ink-black-100",
} as const;

/** Llamados como un árbol: tronco con la raíz "Ahora" y una rama por llamado, del más reciente al más antiguo. */
function ArbolLlamados({ llamados, estado }: { llamados: LlamadoPaciente[]; estado: string }) {
  const reducir = useReducedMotion();
  const visibles = llamados.slice(0, 8);
  const retardo = (i: number) => (reducir ? 0 : 0.12 + i * 0.1);
  return (
    <ol className="relative" aria-label="Historial de llamados">
      <li className="relative flex h-[22px] items-center pl-8">
        <motion.span
          aria-hidden="true"
          initial={reducir ? false : { scaleY: 0 }}
          animate={{ scaleY: 1 }}
          transition={{ duration: 0.2 }}
          className="absolute bottom-[-10px] left-[9px] top-[17px] w-px origin-top bg-slate-300 dark:bg-ink-black-600"
        />
        <motion.span
          aria-hidden="true"
          initial={reducir ? false : { scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 500, damping: 20 }}
          className="absolute left-[3px] top-[5px] h-[13px] w-[13px] rounded-full bg-blue-600 ring-4 ring-blue-100 dark:ring-blue-500/25"
        />
        <span className="text-[11.5px] font-bold text-slate-700 dark:text-ink-black-100">
          Ahora · <span className="text-blue-700 dark:text-blue-300">{ESTADO_LABELS[estado as keyof typeof ESTADO_LABELS] ?? estado}</span>
        </span>
      </li>
      {visibles.map((ll, i) => {
        const meta = META_RESULTADO[ll.resultado];
        const tono = meta?.tono ?? "gris";
        const ultimo = i === visibles.length - 1;
        return (
          <li key={ll.id} className="relative pb-2.5 pl-8 pt-2.5 last:pb-0">
            <motion.span
              aria-hidden="true"
              initial={reducir ? false : { scaleY: 0 }}
              animate={{ scaleY: 1 }}
              transition={{ duration: 0.18, delay: Math.max(retardo(i) - 0.08, 0) }}
              className={`absolute left-[9px] top-0 w-px origin-top bg-slate-300 dark:bg-ink-black-600 ${ultimo ? "h-[27px]" : "h-full"}`}
            />
            <motion.span
              aria-hidden="true"
              initial={reducir ? false : { scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 0.16, delay: retardo(i) }}
              className="absolute left-[9px] top-[27px] h-px w-[19px] origin-left bg-slate-300 dark:bg-ink-black-600"
            />
            <motion.span
              aria-hidden="true"
              initial={reducir ? false : { scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ type: "spring", stiffness: 520, damping: 18, delay: retardo(i) }}
              className={`absolute left-[5px] top-[23px] h-[9px] w-[9px] rounded-full ring-2 ring-white dark:ring-ink-black-800 ${PUNTO_TONO[tono]}`}
            />
            <motion.div
              initial={reducir ? false : { opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.22, delay: retardo(i) + 0.08, ease: "easeOut" }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 dark:border-ink-black-600 dark:bg-ink-black-800"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className={`text-[12.5px] font-bold ${TEXTO_TONO[tono]}`}>{meta?.label ?? ll.resultado_label}</span>
                <span className="text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">{formatearFechaHoraCorta(ll.fecha)}</span>
              </div>
              {(ll.volver_a_llamar || ll.usuario_nombre) && (
                <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {ll.usuario_nombre && <span>Por {ll.usuario_nombre}</span>}
                  {ll.volver_a_llamar && (
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-600 dark:text-ink-black-200">
                      <FiClock size={11} aria-hidden="true" />
                      Volver a llamar {formatearFechaHoraCorta(ll.volver_a_llamar)}
                    </span>
                  )}
                </p>
              )}
              {ll.notas && (
                <p className="mt-1 rounded-md bg-slate-50 px-2.5 py-1.5 text-[12px] leading-snug text-slate-600 dark:bg-ink-black-900 dark:text-ink-black-200">{ll.notas}</p>
              )}
            </motion.div>
          </li>
        );
      })}
    </ol>
  );
}

function Detalle({
  paciente: p,
  mostrarResponsable,
  ocupado,
  onVolver,
  onResultado,
  onNoContesta,
  onEditar,
}: {
  paciente: Paciente;
  mostrarResponsable: boolean;
  ocupado: boolean;
  onVolver: () => void;
  onResultado: (resultado?: ResultadoLlamado) => void;
  onNoContesta: () => void;
  onEditar: () => void;
}) {
  const { data: historial } = useAPI<{ llamados: LlamadoPaciente[] }>(`/pacientes/${p.id}/historial-completo/`);
  const llamados = historial?.llamados ?? [];
  const efectoNo = consecuencia(p, "NO_CONTESTA");
  const intentosNo = intentosDe(p);
  const reprogramado = reprogramadoAFuturo(p);
  const telefonos = [
    { etiqueta: "Principal", numero: p.telefono?.trim() },
    { etiqueta: "Recados", numero: p.telefono_recados?.trim() },
  ].filter((t): t is { etiqueta: string; numero: string } => !!t.numero);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="custom-scrollbar min-h-0 flex-1 space-y-4 px-5 pb-36 pt-4 lg:overflow-y-auto lg:pb-4">
        <button type="button" onClick={onVolver} className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 lg:hidden">
          <FiArrowLeft size={13} aria-hidden="true" /> Volver a la lista
        </button>

        {/* Banda de identidad: nombre grande, RUT y estado/prioridad. */}
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-slate-200 pb-4 dark:border-ink-black-700">
          <div className="min-w-0">
            <h2 className="text-xl font-extrabold leading-tight text-slate-950 dark:text-ink-black-50">{nombreLegible(p.nombre)}</h2>
            <p className="mt-1 flex items-center gap-1 text-[15px] font-bold tabular-nums text-slate-700 dark:text-ink-black-100">
              <span>{formatearRut(p.rut)}</span>
              <BotonCopiar texto={formatearRut(p.rut)} etiqueta="RUT" />
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${p.estado === "RESCATE" ? "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200" : "bg-slate-100 text-slate-600 dark:bg-ink-black-700 dark:text-ink-black-200"}`}>
              {ESTADO_LABELS[p.estado] ?? p.estado}
            </span>
            <BadgePrioridad prioridad={p.prioridad} />
          </div>
        </header>

        {/* Banda de contacto: teléfonos e intentos. */}
        <section aria-label="Contacto e intentos" className="space-y-2">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-slate-400 dark:text-ink-black-400">Contacto</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:items-stretch">
            {telefonos.length > 0 ? (
              <Telefonos key={`tel-${p.id}`} telefonos={telefonos} />
            ) : (
              <div className="flex flex-col items-start justify-center gap-2 rounded-lg bg-amber-50 px-3 py-2.5 dark:bg-amber-500/10">
                <p className="text-[12px] font-semibold text-amber-900 dark:text-amber-100">Sin teléfono registrado. Consíguelo antes de llamar (CESFAM, ficha clínica).</p>
                <button type="button" onClick={onEditar} className="ccr-control-button">
                  Agregar teléfono
                </button>
              </div>
            )}
            <ContadorIntentos key={`cont-${p.id}`} paciente={p} />
          </div>
        </section>

        {reprogramado && (
          <p className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-4 py-2.5 text-[12.5px] font-semibold text-slate-700 dark:bg-ink-black-900 dark:text-ink-black-200">
            <FiClock size={14} className="text-blue-600" aria-hidden="true" />
            Pidió que lo llamaran el {formatearFechaHoraCorta(p.proximo_llamado)}.
          </p>
        )}

        {/* Banda de datos del paciente. */}
        <section aria-label="Datos" className="space-y-2">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-slate-400 dark:text-ink-black-400">Datos del paciente</p>
          <DatosPaciente
            key={`datos-${p.id}`}
            paciente={p}
            mostrarResponsable={mostrarResponsable}
          />
        </section>

        {/* Banda de historial. */}
        <section aria-label="Llamados anteriores" className="space-y-2">
          <p className="flex items-baseline gap-2 text-[10.5px] font-bold uppercase tracking-[0.12em] text-slate-400 dark:text-ink-black-400">
            Llamados anteriores
            {llamados.length > 0 && <span className="tabular-nums text-slate-400">{llamados.length}</span>}
          </p>
          {llamados.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 px-4 py-4 text-center text-xs font-medium text-slate-500 dark:text-slate-400 dark:border-ink-black-600">Todavía no se le ha llamado.</p>
          ) : (
            <>
              <ArbolLlamados llamados={llamados} estado={p.estado} />
              {llamados.length > 8 && (
                <p className="mt-2 pl-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">Se muestran los 8 más recientes de {llamados.length}. El historial completo está en la ficha.</p>
              )}
            </>
          )}
        </section>
      </div>

      {/* En movil la barra queda fija al pie de la pantalla para tenerla siempre a mano. */}
      <footer className="fixed inset-x-0 bottom-0 z-30 shrink-0 border-t border-slate-200 bg-white px-5 py-3.5 shadow-[0_-8px_24px_-16px_rgba(15,23,42,0.35)] dark:border-ink-black-600 dark:bg-ink-black-800 lg:static lg:bg-slate-50/70 lg:shadow-none lg:dark:bg-ink-black-900/60">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-slate-500 dark:text-ink-black-300">¿Qué pasó en el llamado?</p>
          {efectoNo.cambiaEstado && (
            <p
              className={`inline-flex items-center gap-1.5 text-[11.5px] font-semibold ${
                efectoNo.grave ? "text-red-700 dark:text-red-300" : "text-amber-700 dark:text-amber-300"
              }`}
            >
              <FiAlertTriangle size={12} aria-hidden="true" />
              Si no contesta: {efectoNo.texto.replace(/^Intento \d+ de \d+( sin respuesta| en Rescate)?: /, "").toLowerCase()}
            </p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <AccionLlamado
            principal
            icon={<FiCheckCircle size={16} aria-hidden="true" />}
            titulo="Contesta y agenda"
            detalle={p.estado === "INGRESADO" ? "Da la fecha de cita" : "Confirma e ingresa"}
            disabled={ocupado}
            onClick={() => onResultado("CONTESTA_CONFIRMADO")}
          />
          <AccionLlamado
            icon={<FiPhoneMissed size={16} aria-hidden="true" />}
            titulo="No contesta"
            detalle={
              intentosNo.umbral
                ? `Intento ${Math.min(intentosNo.hechos + 1, intentosNo.umbral)} de ${intentosNo.umbral}${intentosNo.hechos + 1 >= intentosNo.umbral ? " · último" : ""}`
                : "Queda registrado"
            }
            disabled={ocupado}
            onClick={onNoContesta}
          />
          <AccionLlamado
            icon={<FiClock size={16} aria-hidden="true" />}
            titulo="Volver a llamar"
            detalle="Elige otro día"
            disabled={ocupado}
            onClick={() => onResultado("REAGENDAR_LLAMADO")}
          />
          <AccionLlamado
            icon={<FiMoreHorizontal size={16} aria-hidden="true" />}
            titulo="Otro resultado"
            detalle="Rechaza, ya resuelto…"
            disabled={ocupado}
            onClick={() => onResultado()}
          />
        </div>
      </footer>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Impresion
// -----------------------------------------------------------------------------

const TablaImpresion = memo(function TablaImpresion({ titulo, pacientes }: { titulo: string; pacientes: Paciente[] }) {
  return (
    <section className="ccr-llamados-print hidden">
      {/* Al imprimir solo se ve esta tabla, no el resto de la app. */}
      <style>{`@media print {
        body * { visibility: hidden !important; }
        .ccr-llamados-print, .ccr-llamados-print * { visibility: visible !important; }
        .ccr-llamados-print { display: block !important; position: absolute; left: 0; top: 0; width: 100%; padding: 16px; background: white; color: #111827; }
      }`}</style>
      <h1 className="text-lg font-bold">{titulo}</h1>
      <p className="mb-3 text-[11px]">Impreso el {new Date().toLocaleString("es-CL")}</p>
      <table className="w-full border-collapse text-[9px]">
        <thead>
          <tr>
            {["Nombre", "RUT", "Prioridad", "Estado", "Responsable", "Teléfono", "Recados", "Intentos", "Último llamado", "Anotar resultado"].map((h) => (
              <th key={h} className="border border-slate-300 bg-slate-100 px-1 py-0.5 text-left">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pacientes.map((p) => (
            <tr key={p.id}>
              <td className="border border-slate-300 px-1 py-0.5">{p.nombre}</td>
              <td className="border border-slate-300 px-1 py-0.5">{formatearRut(p.rut)}</td>
              <td className="border border-slate-300 px-1 py-0.5">{PRIORIDAD_LABELS[p.prioridad]}</td>
              <td className="border border-slate-300 px-1 py-0.5">{ESTADO_LABELS[p.estado]}</td>
              <td className="border border-slate-300 px-1 py-0.5">{p.responsable_nombre ?? ""}</td>
              <td className="border border-slate-300 px-1 py-0.5">{p.telefono}</td>
              <td className="border border-slate-300 px-1 py-0.5">{p.telefono_recados}</td>
              <td className="border border-slate-300 px-1 py-0.5">{p.intentos_umbral ? `${p.intentos_estado ?? 0}/${p.intentos_umbral}` : ""}</td>
              <td className="border border-slate-300 px-1 py-0.5">{p.ultimo_llamado ? `${p.ultimo_llamado.resultado_label} ${formatearFechaHoraCorta(p.ultimo_llamado.fecha)}` : ""}</td>
              <td className="w-[18%] border border-slate-300 px-1 py-0.5" />
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
});
