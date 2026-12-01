import { accionesDisponibles, type AccionProblema } from "@/lib/problemas";
import type { EstadoProblema, LineaDiagnostico, Rol, TipoIngreso } from "@/lib/types";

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

const ESTADOS_SIN_INGRESAR = new Set(["PENDIENTE", "RESCATE", "POR_CONFIRMAR", "POR_TOMAR"]);

/** "Derivado … · Ingresado … · Egresado …": lo que no existe se dice, no se inventa. */
export function resumenFechas(linea: LineaDiagnostico): string {
  const partes = [`Derivado ${fechaDDMMAAAA(linea.fecha_derivacion) ?? "sin dato"}`];
  const ingreso = fechaDDMMAAAA(linea.fecha_ingreso);
  if (ingreso) partes.push(`Ingresado ${ingreso}`);
  else partes.push(ESTADOS_SIN_INGRESAR.has(linea.estado) ? "sin ingresar" : "Ingresado sin dato");
  const egreso = fechaDDMMAAAA(linea.fecha_egreso);
  if (egreso) partes.push(`Egresado ${egreso}`);
  return partes.join(" · ");
}

/** Acciones sobre una línea: solo las de "Otra derivación" (con problema asociado) tienen. */
export function accionesDeLinea(
  linea: LineaDiagnostico,
  user: { id?: number; rol: Rol; es_encargado?: boolean } | null | undefined,
): AccionProblema[] {
  if (linea.problema_id === null) return [];
  return accionesDisponibles({ estado: linea.estado as EstadoProblema, kine_asignado: linea.responsable_id }, user);
}
