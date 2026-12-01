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
