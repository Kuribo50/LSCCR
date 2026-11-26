import type { RiesgoNivel } from "@/lib/types";
import { TONO_CHIP, TONO_DOT, type Tono } from "@/lib/tonos";

const RIESGO: Record<RiesgoNivel, { label: string; tono: Tono }> = {
  ALTO: { label: "Alto", tono: "red" },
  MEDIO: { label: "Medio", tono: "amber" },
  BAJO: { label: "Bajo", tono: "green" },
};

/** Orden para ordenar tablas: alto primero. */
export const ORDEN_RIESGO: Record<RiesgoNivel, number> = { ALTO: 0, MEDIO: 1, BAJO: 2 };

export function etiquetaRiesgo(nivel: RiesgoNivel | null | undefined) {
  return nivel ? RIESGO[nivel].label : "—";
}

/** Categoría de riesgo de abandono (sin puntaje). Al pasar el mouse muestra los factores. */
export default function BadgeRiesgo({ nivel, factores = [] }: { nivel: RiesgoNivel | null | undefined; factores?: string[] }) {
  if (!nivel) return <span className="text-[11px] text-slate-400">—</span>;
  const { label, tono } = RIESGO[nivel];
  return (
    <span
      title={factores.length ? `Riesgo ${label.toLowerCase()} de abandono: ${factores.join(", ")}` : `Riesgo ${label.toLowerCase()} de abandono`}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-tight ${TONO_CHIP[tono]}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${TONO_DOT[tono]}`} aria-hidden="true" />
      {label}
    </span>
  );
}
