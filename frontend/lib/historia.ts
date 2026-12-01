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

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export interface ActividadMes {
  mes: string;
  Llamados: number;
  Faltas: number;
  Agenda: number;
  Estados: number;
  Notas: number;
}

/** Hechos por mes y por tipo, del mes más antiguo al más reciente (para el gráfico de barras). */
export function actividadPorMes(eventos: EventoHistoria[]): ActividadMes[] {
  const meses = new Map<string, ActividadMes>();
  for (const e of eventos) {
    const d = new Date(e.fecha);
    if (Number.isNaN(d.getTime())) continue;
    const clave = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const fila = meses.get(clave) ?? {
      mes: `${MESES_CORTOS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`,
      Llamados: 0, Faltas: 0, Agenda: 0, Estados: 0, Notas: 0,
    };
    if (INCLUYE.LLAMADOS(e.tipo)) fila.Llamados += 1;
    if (INCLUYE.FALTAS(e.tipo)) fila.Faltas += 1;
    if (INCLUYE.AGENDA(e.tipo)) fila.Agenda += 1;
    if (INCLUYE.ESTADOS(e.tipo)) fila.Estados += 1;
    if (INCLUYE.NOTAS(e.tipo)) fila.Notas += 1;
    meses.set(clave, fila);
  }
  return Array.from(meses.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, fila]) => fila);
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

const ESTADOS_ACTIVOS: Estado[] = ["PENDIENTE", "RESCATE", "INGRESADO"];

/**
 * Días que una derivación pasó en cada estado, en el orden en que los vivió. El último estado corre hasta
 * `hoy` si sigue activo; si es de cierre no suma días. Los estados con cero días se omiten.
 */
export function diasPorEstado(eventos: EventoHistoria[], pacienteId: number, hoy: Date): { estado: string; dias: number }[] {
  const cambios = eventos
    .filter((e) => e.tipo === "CAMBIO_ESTADO" && e.paciente_id === pacienteId && e.estado_nuevo)
    .sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime());
  const totales = new Map<string, number>();
  cambios.forEach((c, i) => {
    const inicio = new Date(c.fecha).getTime();
    const siguiente = cambios[i + 1];
    const estado = c.estado_nuevo as string;
    const fin = siguiente ? new Date(siguiente.fecha).getTime() : ESTADOS_ACTIVOS.includes(estado as Estado) ? hoy.getTime() : inicio;
    totales.set(estado, (totales.get(estado) ?? 0) + Math.round((fin - inicio) / DIA_MS));
  });
  return Array.from(totales.entries())
    .filter(([, dias]) => dias > 0)
    .map(([estado, dias]) => ({ estado, dias }));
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
