// Reglas de la Agenda que no dependen de la pantalla: citas sin cerrar,
// confirmaciones del proximo dia habil y choques de horario.
import type { Paciente } from "./types";
import { toDateKey } from "./utils";

/** Cada cita ocupa media hora: el sistema solo guarda la hora de inicio. */
export const DURACION_CITA_MIN = 30;
/** Jornada en la que se buscan horas libres (minutos desde medianoche). */
export const JORNADA_INICIO_MIN = 8 * 60;
export const JORNADA_FIN_MIN = 18 * 60;
/** Colacion: no se sugiere como hora libre. */
export const COLACION = { inicio: 13 * 60, fin: 14 * 60 };
/** Un llamado confirmado cuenta para la cita si fue en los dias previos. */
export const DIAS_VALIDEZ_CONFIRMACION = 7;

const pad = (n: number) => String(n).padStart(2, "0");

export function minutosDelDia(fecha: Date) {
  return fecha.getHours() * 60 + fecha.getMinutes();
}

export function hhmm(minutos: number) {
  return `${pad(Math.floor(minutos / 60))}:${pad(minutos % 60)}`;
}

/** Citas cuya hora ya paso y que nadie marco como asistio / no asistio. Mas antiguas primero. */
export function citasSinCerrar(pacientes: Paciente[], ahora: Date = new Date()) {
  const limite = ahora.getTime();
  return pacientes
    .filter((p) => p.proxima_atencion && new Date(p.proxima_atencion).getTime() < limite)
    .sort((a, b) => new Date(a.proxima_atencion!).getTime() - new Date(b.proxima_atencion!).getTime());
}

/** Dia siguiente, saltando sabado y domingo (el viernes se confirma el lunes). */
export function siguienteDiaHabil(desde: Date = new Date()) {
  const d = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return d;
}

/** Citas de un dia (clave YYYY-MM-DD), ordenadas por hora. */
export function citasDelDia(pacientes: Paciente[], dateKey: string) {
  return pacientes
    .filter((p) => p.proxima_atencion && toDateKey(new Date(p.proxima_atencion)) === dateKey)
    .sort((a, b) => new Date(a.proxima_atencion!).getTime() - new Date(b.proxima_atencion!).getTime());
}

/**
 * La cita esta confirmada si el ultimo llamado fue "Contesta y confirma" y se hizo
 * en los dias previos a la cita (no uno viejo de otra cita).
 */
export function citaConfirmada(paciente: Paciente) {
  const llamado = paciente.ultimo_llamado;
  if (!paciente.proxima_atencion || !llamado || llamado.resultado !== "CONTESTA_CONFIRMADO") return false;
  const cita = new Date(paciente.proxima_atencion).getTime();
  const fecha = new Date(llamado.fecha).getTime();
  return fecha <= cita && cita - fecha <= DIAS_VALIDEZ_CONFIRMACION * 24 * 60 * 60 * 1000;
}

/** Ultimo intento de confirmacion sin exito, para mostrar "No contesta (hoy 10:15)". */
export function intentoSinConfirmar(paciente: Paciente) {
  const llamado = paciente.ultimo_llamado;
  if (!paciente.proxima_atencion || !llamado || llamado.resultado === "CONTESTA_CONFIRMADO") return null;
  const cita = new Date(paciente.proxima_atencion).getTime();
  const fecha = new Date(llamado.fecha).getTime();
  if (fecha > cita || cita - fecha > DIAS_VALIDEZ_CONFIRMACION * 24 * 60 * 60 * 1000) return null;
  return llamado;
}

/** Citas que se superponen con [inicio, inicio + duracion) en minutos del dia. */
export function citasEnChoque(inicio: number, ocupadas: { minuto: number; paciente: Paciente }[]) {
  return ocupadas.filter(({ minuto }) => Math.abs(minuto - inicio) < DURACION_CITA_MIN).map((o) => o.paciente);
}

/**
 * Primera hora libre desde `desde` (incluida), en pasos de 15 minutos, dentro de la
 * jornada y fuera de la colacion. `null` si el dia esta lleno.
 */
export function siguienteHoraLibre(desde: number, ocupadas: number[], paso = 15) {
  const inicio = Math.max(desde, JORNADA_INICIO_MIN);
  const primero = Math.ceil(inicio / paso) * paso;
  for (let m = primero; m + DURACION_CITA_MIN <= JORNADA_FIN_MIN; m += paso) {
    const enColacion = m < COLACION.fin && m + DURACION_CITA_MIN > COLACION.inicio;
    if (enColacion) continue;
    if (ocupadas.every((o) => Math.abs(o - m) >= DURACION_CITA_MIN)) return m;
  }
  return null;
}
