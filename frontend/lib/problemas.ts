import { puedeCerrarProblema, puedeConfirmarProblema, puedeTomarProblema } from "@/lib/roles";
import type { EstadoProblema, ProblemaPaciente, Rol } from "@/lib/types";

export const ETIQUETA_ESTADO_PROBLEMA: Record<EstadoProblema, string> = {
  POR_CONFIRMAR: "Por confirmar",
  POR_TOMAR: "Por tomar",
  EN_ATENCION: "En atención",
  CERRADO: "Cerrado",
};

export type AccionProblema = "confirmar" | "descartar" | "tomar" | "cerrar";

type UsuarioProblema = { id?: number; rol: Rol; es_encargado?: boolean };

/** Acciones que el usuario puede hacer sobre un problema según su estado (el backend las vuelve a validar). */
export function accionesDisponibles(
  problema: Pick<ProblemaPaciente, "estado" | "kine_asignado">,
  user: UsuarioProblema | null | undefined,
): AccionProblema[] {
  const acciones: AccionProblema[] = [];
  switch (problema.estado) {
    case "POR_CONFIRMAR":
      if (puedeConfirmarProblema(user)) acciones.push("confirmar", "descartar");
      break;
    case "POR_TOMAR":
      if (puedeTomarProblema(user)) acciones.push("tomar");
      if (puedeConfirmarProblema(user)) acciones.push("descartar");
      break;
    case "EN_ATENCION":
      if (puedeCerrarProblema(user, problema)) acciones.push("cerrar");
      break;
    default:
      break;
  }
  return acciones;
}

export function contarPorTomar(problemas: Array<Pick<ProblemaPaciente, "estado">>): number {
  return problemas.filter((p) => p.estado === "POR_TOMAR").length;
}
