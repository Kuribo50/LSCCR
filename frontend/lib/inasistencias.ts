import { api } from "./api";
import type { InasistenciaDetalle, InasistenciaPacienteResumen, Paciente, RiesgoNivel } from "./types";

/** Motivos frecuentes que se ofrecen con un clic al justificar. */
export const MOTIVOS_FRECUENTES = [
  "Enfermedad",
  "Trabajo",
  "Problema de transporte",
  "Trámite o control médico",
  "Cuidado de un familiar",
  "Olvido",
] as const;

/** Pestañas de la pantalla y qué pacientes entran en cada una. */
export const VISTAS_INASISTENCIAS = [
  {
    id: "todas",
    label: "Todas",
    vacio: "Aún no hay inasistencias ni pacientes en riesgo",
    ayuda: "Todos: quienes tienen inasistencias y los ingresados con riesgo alto de abandono.",
    incluye: () => true,
  },
  {
    id: "pendientes",
    label: "Sin justificar",
    vacio: "No hay inasistencias sin justificar",
    ayuda: "Tienen al menos una falta sin motivo. Justifícalas para poder darles una nueva cita.",
    incluye: (i: InasistenciaPacienteResumen) => i.no_justificadas > 0,
  },
  {
    id: "riesgo",
    label: "En riesgo",
    vacio: "Nadie está en riesgo de abandono",
    ayuda: "Ingresados con 2 o más faltas sin justificar o con riesgo alto de abandono. Los de espera o rescate en riesgo están marcados en Llamados.",
    incluye: (i: InasistenciaPacienteResumen) => enRiesgo(i),
  },
  {
    id: "justificadas",
    label: "Justificadas",
    vacio: "Aún no hay pacientes con todo justificado",
    ayuda: "Todas sus faltas tienen motivo: ya se les puede dar una nueva cita.",
    incluye: (i: InasistenciaPacienteResumen) => i.total > 0 && i.no_justificadas === 0,
  },
] as const;

/** Nivel de riesgo de abandono como categoría (no se muestra el puntaje interno). */
export const NIVEL_RIESGO: Record<RiesgoNivel, { label: string; chip: string }> = {
  ALTO: { label: "Riesgo alto", chip: "bg-slate-900 text-white dark:bg-white dark:text-ink-black-900" },
  MEDIO: { label: "Riesgo medio", chip: "border border-slate-400 bg-white text-slate-800 dark:border-ink-black-400 dark:bg-transparent dark:text-ink-black-100" },
  BAJO: { label: "Riesgo bajo", chip: "bg-slate-100 text-slate-600 dark:bg-ink-black-700 dark:text-ink-black-200" },
};

/** Explicación común del riesgo de abandono (Inasistencias y Llamados). */
export const AYUDA_RIESGO =
  "El riesgo se clasifica en alto, medio o bajo según cuántos factores se juntan: faltas sin justificar, llamados sin respuesta, estar en rescate, no tener teléfono y el tiempo esperando en la lista. Los de riesgo alto van primero para contactarlos antes. Es una ayuda para priorizar, no reemplaza tu criterio.";

/** En riesgo de abandono: 2 o más faltas sin justificar, o riesgo alto. */
export function enRiesgo(i: InasistenciaPacienteResumen) {
  return i.no_justificadas >= 2 || i.riesgo_nivel === "ALTO";
}

export function esVistaInasistencias(valor: string | null): valor is VistaInasistencias {
  return VISTAS_INASISTENCIAS.some((v) => v.id === valor);
}

export type VistaInasistencias = (typeof VISTAS_INASISTENCIAS)[number]["id"];

/** Marca una inasistencia ya registrada como justificada (o lo revierte). */
export function justificarInasistencia(pacienteId: number, inasistencia: number, justificada: boolean, motivo?: string) {
  return api.post<{ inasistencia: InasistenciaDetalle; paciente: Paciente }>(
    `/pacientes/${pacienteId}/justificar-inasistencia/`,
    motivo === undefined ? { inasistencia, justificada } : { inasistencia, justificada, motivo },
  );
}

/** Estados en los que se puede dar o mover una cita (misma regla que el backend). */
export const ESTADOS_AGENDABLES = new Set(["PENDIENTE", "RESCATE", "INGRESADO"]);
