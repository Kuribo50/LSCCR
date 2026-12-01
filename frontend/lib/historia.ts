import type { Estado, ObservacionPaciente, Paciente, TipoObservacion, Usuario } from "./types";

/** Un hecho de la historia del paciente (lo arma el backend en `historia.py`). */
export interface EventoHistoria {
  tipo: string;
  /** Id del objeto de origen (llamado, inasistencia, registro de agenda, movimiento, nota). */
  id: number;
  fecha: string;
  paciente_id: number;
  id_ccr: string;
  usuario_nombre: string | null;
  titulo: string;
  descripcion: string;
  observacion: string;
  estado_anterior?: string | null;
  estado_nuevo?: string | null;
  /** Hecho que creó la importación o la carga de planillas: no lo hizo el equipo. */
  importacion?: boolean;
  /** Solo CONTACTO. */
  resultado?: string;
  /** INASISTENCIA y AGENDA_NO_ASISTIO. */
  justificada?: boolean | null;
  inasistencia_id?: number | null;
  /** Solo NOTA. */
  nota_tipo?: TipoObservacion;
  fijada?: boolean;
  puede_editar?: boolean;
  fecha_programada?: string;
  nueva_fecha?: string | null;
}

export type FiltroHistoria = "TODO" | "LLAMADOS" | "FALTAS" | "AGENDA" | "ESTADOS" | "NOTAS";

export const FILTROS_HISTORIA: { id: FiltroHistoria; label: string }[] = [
  { id: "TODO", label: "Todo" },
  { id: "LLAMADOS", label: "Llamados" },
  { id: "FALTAS", label: "Faltas" },
  { id: "AGENDA", label: "Agenda" },
  { id: "ESTADOS", label: "Estados" },
  { id: "NOTAS", label: "Notas" },
];

const INCLUYE: Record<FiltroHistoria, (tipo: string) => boolean> = {
  TODO: () => true,
  LLAMADOS: (t) => t === "CONTACTO",
  FALTAS: (t) => t === "INASISTENCIA" || t === "AGENDA_NO_ASISTIO",
  AGENDA: (t) => t.startsWith("AGENDA_") || t === "ACTIVIDAD_GRUPAL",
  ESTADOS: (t) => t === "CAMBIO_ESTADO",
  NOTAS: (t) => t === "NOTA",
};

export function filtrarHistoria(eventos: EventoHistoria[], filtro: FiltroHistoria): EventoHistoria[] {
  return eventos.filter((e) => INCLUYE[filtro](e.tipo));
}

const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

/** Agrupa por mes conservando el orden de entrada (la historia ya viene de lo más reciente a lo más antiguo). */
export function agruparPorMes(
  eventos: EventoHistoria[],
): { clave: string; etiqueta: string; eventos: EventoHistoria[] }[] {
  const grupos = new Map<string, { clave: string; etiqueta: string; eventos: EventoHistoria[] }>();
  for (const e of eventos) {
    const d = new Date(e.fecha);
    const valida = !Number.isNaN(d.getTime());
    const clave = valida ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` : "sin-fecha";
    const etiqueta = valida ? `${MESES[d.getMonth()][0].toUpperCase()}${MESES[d.getMonth()].slice(1)} ${d.getFullYear()}` : "Sin fecha";
    const grupo = grupos.get(clave) ?? { clave, etiqueta, eventos: [] };
    grupo.eventos.push(e);
    grupos.set(clave, grupo);
  }
  return Array.from(grupos.values());
}

export function resumenContactos(eventos: EventoHistoria[]): { confirmados: number; sinRespuesta: number } {
  const contactos = eventos.filter((e) => e.tipo === "CONTACTO");
  const confirmados = contactos.filter((e) => e.resultado === "CONTESTA_CONFIRMADO").length;
  return { confirmados, sinRespuesta: contactos.length - confirmados };
}

/** Citas cerradas: a cuántas asistió y a cuántas no. `porcentaje` es null si aún no hay ninguna. */
export function resumenAsistencia(
  eventos: EventoHistoria[],
): { asistio: number; noAsistio: number; porcentaje: number | null } {
  const asistio = eventos.filter((e) => e.tipo === "AGENDA_ASISTIO").length;
  const noAsistio = eventos.filter((e) => e.tipo === "AGENDA_NO_ASISTIO").length;
  const total = asistio + noAsistio;
  return { asistio, noAsistio, porcentaje: total === 0 ? null : Math.round((asistio / total) * 100) };
}

const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Días que el paciente estuvo en el estado anterior: entre un cambio de estado y el cambio anterior
 * de la misma derivación. La clave es `${tipo}-${id}` del evento; el primer cambio no tiene valor.
 */
export function diasEnEstadoAnterior(eventos: EventoHistoria[]): Record<string, number> {
  const resultado: Record<string, number> = {};
  const cambios = eventos.filter((e) => e.tipo === "CAMBIO_ESTADO");
  for (const e of cambios) {
    const previos = cambios
      .filter((o) => o.paciente_id === e.paciente_id && new Date(o.fecha) < new Date(e.fecha))
      .sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime());
    if (previos[0]) {
      resultado[`${e.tipo}-${e.id}`] = Math.round((new Date(e.fecha).getTime() - new Date(previos[0].fecha).getTime()) / DIA_MS);
    }
  }
  return resultado;
}

/** Últimas citas (asistió / no asistió) o llamados (confirmado / no), de la más antigua a la más reciente. */
export function ultimosResultados(
  eventos: EventoHistoria[],
  tipo: "CITAS" | "LLAMADOS",
  n: number,
): { ok: boolean; fecha: string; etiqueta: string }[] {
  const filas = eventos
    .filter((e) => (tipo === "CITAS" ? e.tipo === "AGENDA_ASISTIO" || e.tipo === "AGENDA_NO_ASISTIO" : e.tipo === "CONTACTO"))
    .sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime())
    .map((e) => ({
      ok: tipo === "CITAS" ? e.tipo === "AGENDA_ASISTIO" : e.resultado === "CONTESTA_CONFIRMADO",
      fecha: e.fecha,
      etiqueta: e.titulo,
    }));
  return filas.slice(-n);
}

/** Milisegundos de una fecha del backend: sin hora es la medianoche local (no UTC, que la correría un día en Chile). */
export function fechaLocalMs(valor: string): number {
  return new Date(valor.length <= 10 ? `${valor}T00:00:00` : valor).getTime();
}

export type TipoHito = "llamado_ok" | "llamado_no" | "cita_ok" | "falta";

export interface Hito {
  tipo: TipoHito;
  /** Posición en el recorrido, de 0 (derivación) a 1 (hoy o egreso). */
  pos: number;
  fecha: string;
  etiqueta: string;
}

/**
 * Recorrido de una derivación sobre una línea de tiempo: de la derivación a hoy (o al egreso), con cada llamado,
 * cita y falta en su fecha real. Los cambios de estado y las notas no entran: nacen al importar y no marcan cuándo ocurrió algo.
 */
export function recorrido(
  eventos: EventoHistoria[],
  ficha: { id: number; fecha_derivacion: string; fecha_ingreso: string | null; fecha_egreso: string | null },
  hoy: Date,
): { inicio: number; fin: number; ingresoPos: number | null; hitos: Hito[] } {
  const tipoDe = (e: EventoHistoria): TipoHito | null => {
    if (e.tipo === "CONTACTO") return e.resultado === "CONTESTA_CONFIRMADO" ? "llamado_ok" : "llamado_no";
    if (e.tipo === "AGENDA_ASISTIO") return "cita_ok";
    if (e.tipo === "INASISTENCIA" || e.tipo === "AGENDA_NO_ASISTIO") return "falta";
    return null;
  };
  const propios = eventos
    .filter((e) => e.paciente_id === ficha.id && tipoDe(e) !== null)
    .map((e) => ({ e, ms: fechaLocalMs(e.fecha) }))
    .filter(({ ms }) => !Number.isNaN(ms))
    .sort((a, b) => a.ms - b.ms);

  const derivacion = fechaLocalMs(ficha.fecha_derivacion);
  const cierre = ficha.fecha_egreso ? fechaLocalMs(ficha.fecha_egreso) : hoy.getTime();
  const inicio = Math.min(Number.isNaN(derivacion) ? Infinity : derivacion, propios[0]?.ms ?? Infinity, cierre);
  const fin = Math.max(cierre, propios[propios.length - 1]?.ms ?? -Infinity);
  const largo = fin - inicio;
  const pos = (ms: number) => (largo > 0 ? Math.min(1, Math.max(0, (ms - inicio) / largo)) : 0);

  return {
    inicio,
    fin,
    ingresoPos: ficha.fecha_ingreso ? pos(fechaLocalMs(ficha.fecha_ingreso)) : null,
    hitos: propios.map(({ e, ms }) => ({ tipo: tipoDe(e) as TipoHito, pos: pos(ms), fecha: e.fecha, etiqueta: e.titulo })),
  };
}

/** Llamados sin respuesta frente al umbral que cambia el estado. Null cuando no aplica. */
export function progresoIntentos(
  p: Pick<Paciente, "intentos_umbral"> & Partial<Pick<Paciente, "intentos_estado">>,
): { intentos: number; umbral: number; restantes: number; nivel: "ok" | "aviso" | "limite" } | null {
  const umbral = p.intentos_umbral;
  if (!umbral) return null;
  const intentos = p.intentos_estado ?? 0;
  const restantes = Math.max(0, umbral - intentos);
  return { intentos, umbral, restantes, nivel: restantes === 0 ? "limite" : restantes === 1 ? "aviso" : "ok" };
}

/** Los hechos de importación van aparte para no tapar lo que hizo el equipo; cada lista conserva su orden. */
export function separarImportacion(eventos: EventoHistoria[]): { propios: EventoHistoria[]; importacion: EventoHistoria[] } {
  return {
    propios: eventos.filter((e) => !e.importacion),
    importacion: eventos.filter((e) => e.importacion),
  };
}

const FACTOR_REPETIDO = /\d+\s+(d[ií]as?\s+en\s+lista|mes(es)?\s+en\s+espera|inasistencias?\b)/i;

/** Factores de riesgo que no repiten algo que la ficha ya muestra (días en lista, meses en espera, faltas). */
export function factoresNuevos(factores: string[]): string[] {
  return factores.filter((f) => !FACTOR_REPETIDO.test(f));
}

/** Una falta se justifica desde su fila si tiene inasistencia registrada y aún no está justificada. */
export function puedeJustificar(e: EventoHistoria): boolean {
  const tieneInasistencia = e.tipo === "INASISTENCIA" || (e.tipo === "AGENDA_NO_ASISTIO" && e.inasistencia_id != null);
  return tieneInasistencia && !e.justificada;
}

/** Los llamados son de espera y rescate (igual que la pantalla de Llamados). */
const ESTADOS_DE_LLAMADO: Estado[] = ["PENDIENTE", "RESCATE"];

/** "Llamar de nuevo" solo en el último contacto sin respuesta de una derivación en espera o rescate. */
export function puedeLlamarDeNuevo(e: EventoHistoria, esUltimoContacto: boolean, estadoDerivacion: Estado): boolean {
  return (
    e.tipo === "CONTACTO" &&
    e.resultado !== "CONTESTA_CONFIRMADO" &&
    esUltimoContacto &&
    ESTADOS_DE_LLAMADO.includes(estadoDerivacion)
  );
}

const ESTADOS_PROGRAMABLES: Estado[] = ["PENDIENTE", "RESCATE", "INGRESADO"];

/** Replica PuedeProgramarAtencion: estado activo, con responsable, y un profesional solo agenda a los suyos. */
export function puedeAgendarDerivacion(user: Pick<Usuario, "id" | "rol">, derivacion: Paciente): boolean {
  if (!ESTADOS_PROGRAMABLES.includes(derivacion.estado) || derivacion.kine_asignado === null) return false;
  if (user.rol === "ADMIN") return true;
  return user.rol === "KINE" && derivacion.kine_asignado === user.id;
}

export function resumenCabecera(
  actual: Paciente,
  derivaciones: Paciente[],
): { diasEnLista: number; faltasSinJustificar: number; proximaCita: string | null } {
  return {
    diasEnLista: actual.dias_en_lista ?? 0,
    faltasSinJustificar: derivaciones.reduce((s, d) => s + (d.n_inasistencias ?? 0), 0),
    proximaCita: actual.proxima_atencion ?? null,
  };
}

export type { ObservacionPaciente };
