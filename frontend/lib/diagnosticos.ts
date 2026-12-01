import { accionesDisponibles, type AccionProblema } from "@/lib/problemas";
import type { EstadoProblema, LineaDiagnostico, Paciente, Rol, TipoIngreso } from "@/lib/types";

export const ETIQUETA_TIPO_INGRESO: Record<TipoIngreso, string> = {
  INGRESO: "Ingreso",
  REINGRESO: "Reingreso",
  OTRA_DERIVACION: "Otra derivación",
};

/** De `2026-02-05` a `05-02-2026` (el formato de fechas de la ficha); null si no hay fecha. */
export function fechaDDMMAAAA(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const [anio, mes, dia] = iso.split("-");
  return anio && mes && dia ? `${dia}-${mes}-${anio}` : null;
}

/** "Derivado … · Ingresado … · Egresado …": lo que no existe se dice, no se inventa. */
export function resumenFechas(linea: LineaDiagnostico): string {
  const partes = [`Derivado ${fechaDDMMAAAA(linea.fecha_derivacion) ?? "sin dato"}`];
  const ingreso = fechaDDMMAAAA(linea.fecha_ingreso);
  if (ingreso) partes.push(`Ingresado ${ingreso}`);
  else partes.push(linea.ingreso ? "Ingresado sin dato" : "sin ingresar");
  const egreso = fechaDDMMAAAA(linea.fecha_egreso);
  if (egreso) {
    // Un problema que se cerró sin haberse tomado fue descartado, no egresado.
    const descartado = linea.tipo === "OTRA_DERIVACION" && !linea.ingreso && linea.estado === "CERRADO";
    partes.push(`${descartado ? "Descartado" : "Egresado"} ${egreso}`);
  }
  return partes.join(" · ");
}

/**
 * Cambia cuando cambia algo del paciente que modifica sus líneas (estado, diagnóstico, responsable,
 * ingreso): el componente recarga la lista al cambiar este valor.
 */
export function versionDiagnosticos(
  paciente: Pick<Paciente, "estado" | "fecha_cambio_estado" | "diagnostico" | "kine_asignado" | "fecha_ingreso">,
): string {
  return [
    paciente.estado,
    paciente.fecha_cambio_estado ?? "",
    paciente.diagnostico,
    paciente.kine_asignado ?? "",
    paciente.fecha_ingreso ?? "",
  ].join("|");
}

/** Acciones sobre una línea: solo las de "Otra derivación" (con problema asociado) tienen. */
export function accionesDeLinea(
  linea: LineaDiagnostico,
  user: { id?: number; rol: Rol; es_encargado?: boolean } | null | undefined,
): AccionProblema[] {
  if (linea.problema_id === null) return [];
  return accionesDisponibles({ estado: linea.estado as EstadoProblema, kine_asignado: linea.responsable_id }, user);
}
