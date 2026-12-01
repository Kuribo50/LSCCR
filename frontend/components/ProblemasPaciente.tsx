"use client";

import { useCallback, useState } from "react";
import { FiLayers } from "react-icons/fi";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { botonPeligro, botonPrimario, botonSecundario } from "@/lib/botones";
import { ETIQUETA_ESTADO_PROBLEMA, accionesDisponibles, type AccionProblema } from "@/lib/problemas";
import { unwrapResults } from "@/lib/swr";
import { useToast } from "@/lib/toast-context";
import { useCargaAlMontar } from "@/lib/useCargaAlMontar";
import { CATEGORIA_LABELS } from "@/lib/types";
import type { Categoria, EstadoProblema, PaginatedResponse, ProblemaPaciente, Usuario } from "@/lib/types";

const CLASE_ESTADO: Record<EstadoProblema, string> = {
  POR_CONFIRMAR: "bg-amber-50 text-amber-800 dark:bg-amber-400/15 dark:text-amber-100",
  POR_TOMAR: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-100",
  EN_ATENCION: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-100",
  CERRADO: "bg-slate-100 text-slate-600 dark:bg-ink-black-700 dark:text-ink-black-200",
};

const TEXTO_ACCION: Record<AccionProblema, { boton: string; ok: string }> = {
  confirmar: { boton: "Confirmar", ok: "Problema confirmado: ya aparece en la lista de espera." },
  descartar: { boton: "Descartar", ok: "Problema descartado." },
  tomar: { boton: "Tomar", ok: "Problema tomado." },
  cerrar: { boton: "Cerrar", ok: "Problema cerrado." },
};

function fechaDDMMAAAA(iso: string) {
  const [a, m, d] = iso.split("-");
  return a && m && d ? `${d}/${m}/${a}` : iso;
}

/** Problemas adicionales del paciente: confirmar, descartar, tomar y cerrar según el rol. */
export default function ProblemasPaciente({
  pacienteId,
  usuario,
  onCambio,
}: {
  pacienteId: number;
  usuario: Usuario;
  /** Se llama tras cada acción (para refrescar el resumen del paciente). */
  onCambio?: () => void;
}) {
  const { success: toastSuccess, error: toastError } = useToast();
  const [items, setItems] = useState<ProblemaPaciente[]>([]);
  const [formulario, setFormulario] = useState<{ id: number; accion: AccionProblema } | null>(null);
  const [notas, setNotas] = useState("");
  const [diagnostico, setDiagnostico] = useState("");
  const [categoria, setCategoria] = useState<Categoria>("BORRADOR");
  const [guardando, setGuardando] = useState(false);

  const traer = useCallback(async () => {
    try {
      const datos = await api.get<ProblemaPaciente[] | PaginatedResponse<ProblemaPaciente>>(
        `/problemas-paciente/?paciente=${pacienteId}`,
      );
      setItems(unwrapResults(datos));
    } catch (e) {
      toastError(getErrorMessage(e, "No se pudieron cargar los problemas del paciente."));
    }
  }, [pacienteId, toastError]);

  useCargaAlMontar(traer);

  const ejecutar = async (problema: ProblemaPaciente, accion: AccionProblema) => {
    setGuardando(true);
    try {
      const cuerpo =
        accion === "confirmar" ? { diagnostico, categoria } : accion === "tomar" ? undefined : { notas };
      await api.post(`/problemas-paciente/${problema.id}/${accion}/`, cuerpo);
      toastSuccess(TEXTO_ACCION[accion].ok);
      setFormulario(null);
      await traer();
      onCambio?.();
    } catch (e) {
      toastError(getErrorMessage(e, "No se pudo completar la acción."));
    } finally {
      setGuardando(false);
    }
  };

  const pedir = (problema: ProblemaPaciente, accion: AccionProblema) => {
    if (accion === "tomar") {
      void ejecutar(problema, accion);
      return;
    }
    setNotas("");
    setDiagnostico(problema.diagnostico);
    setCategoria(problema.categoria as Categoria);
    setFormulario({ id: problema.id, accion });
  };

  if (items.length === 0) return null;

  return (
    <section className="rounded-xl border border-slate-200 bg-white dark:border-ink-black-600 dark:bg-ink-black-800">
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 dark:border-ink-black-700">
        <FiLayers size={15} className="text-blue-600 dark:text-blue-300" aria-hidden="true" />
        <h3 className="text-[13px] font-extrabold text-slate-900 dark:text-ink-black-50">Problemas</h3>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-ink-black-700 dark:text-ink-black-200">
          {items.length}
        </span>
      </div>
      <ul className="divide-y divide-slate-100 dark:divide-ink-black-700">
        {items.map((p) => {
          const acciones = accionesDisponibles(p, usuario);
          const abierto = formulario?.id === p.id ? formulario.accion : null;
          return (
            <li key={p.id} className="px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-slate-900 dark:text-ink-black-50">{p.diagnostico}</p>
                  <p className="mt-0.5 text-[12px] text-slate-500 dark:text-ink-black-300">
                    {p.categoria_label} · derivado el {fechaDDMMAAAA(p.fecha_derivacion)}
                    {p.kine_asignado_nombre ? ` · responsable: ${p.kine_asignado_nombre}` : ""}
                  </p>
                  {p.estado === "CERRADO" && p.notas_cierre && (
                    <p className="mt-0.5 text-[12px] text-slate-500 dark:text-ink-black-300">{p.notas_cierre}</p>
                  )}
                </div>
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${CLASE_ESTADO[p.estado]}`}>
                  {ETIQUETA_ESTADO_PROBLEMA[p.estado]}
                </span>
              </div>

              {acciones.length > 0 && !abierto && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {acciones.map((accion) => (
                    <button
                      key={accion}
                      type="button"
                      disabled={guardando}
                      onClick={() => pedir(p, accion)}
                      className={accion === "descartar" ? botonPeligro : botonPrimario}
                    >
                      {TEXTO_ACCION[accion].boton}
                    </button>
                  ))}
                </div>
              )}

              {abierto && (
                <div className="mt-2 flex flex-col gap-2 rounded-lg bg-slate-50 p-3 dark:bg-ink-black-900/40">
                  {abierto === "confirmar" ? (
                    <>
                      <label className="text-[12px] font-semibold text-slate-600 dark:text-ink-black-200">
                        Diagnóstico
                        <input
                          value={diagnostico}
                          onChange={(e) => setDiagnostico(e.target.value)}
                          className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] outline-none focus:border-blue-400 dark:border-ink-black-600 dark:bg-ink-black-800"
                        />
                      </label>
                      <label className="text-[12px] font-semibold text-slate-600 dark:text-ink-black-200">
                        Categoría
                        <select
                          value={categoria}
                          onChange={(e) => setCategoria(e.target.value as Categoria)}
                          className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] outline-none focus:border-blue-400 dark:border-ink-black-600 dark:bg-ink-black-800"
                        >
                          {Object.entries(CATEGORIA_LABELS).map(([valor, etiqueta]) => (
                            <option key={valor} value={valor}>
                              {etiqueta}
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  ) : (
                    <label className="text-[12px] font-semibold text-slate-600 dark:text-ink-black-200">
                      Nota (obligatoria)
                      <textarea
                        value={notas}
                        onChange={(e) => setNotas(e.target.value)}
                        rows={2}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[12px] outline-none focus:border-blue-400 dark:border-ink-black-600 dark:bg-ink-black-800"
                      />
                    </label>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={guardando || (abierto !== "confirmar" && !notas.trim())}
                      onClick={() => void ejecutar(p, abierto)}
                      className={botonPrimario}
                    >
                      {guardando ? "Guardando…" : TEXTO_ACCION[abierto].boton}
                    </button>
                    <button type="button" disabled={guardando} onClick={() => setFormulario(null)} className={botonSecundario}>
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
