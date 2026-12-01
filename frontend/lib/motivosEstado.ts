import type { Estado } from "./types";

/** Motivos que se ofrecen con un clic al cambiar de estado; rellenan la nota. Los cierres siempre piden nota. */
const MOTIVOS: Partial<Record<Estado, readonly string[]>> = {
  PENDIENTE: ["Pidió que lo llamen más adelante"],
  RESCATE: ["No contesta el teléfono", "Teléfono apagado o fuera de servicio"],
  ABANDONO: ["No contesta tras varios intentos", "Dejó de asistir sin avisar", "No quiere continuar"],
  ALTA_MEDICA: ["Cumplió los objetivos del tratamiento", "Alta indicada por el profesional"],
  EGRESO_VOLUNTARIO: ["El paciente decide terminar", "Se cambió de ciudad o de centro"],
  EGRESO_ADMINISTRATIVO: ["No se logró contactar al paciente", "Teléfono erróneo o sin datos"],
  DERIVADO: ["Derivado a otro dispositivo", "Derivado a otro nivel de atención"],
};

export function motivosSugeridos(estado: Estado): readonly string[] {
  return MOTIVOS[estado] ?? [];
}
