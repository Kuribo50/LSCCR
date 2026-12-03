"use client";

import { useCallback, useState } from "react";
import { api } from "@/lib/api";
import { botonPeligro, botonPrimario, botonSecundario } from "@/lib/botones";
import { ETIQUETA_TIPO_INGRESO, accionesDeLinea, resumenFechas } from "@/lib/diagnosticos";
import { getErrorMessage } from "@/lib/errors";
import type { AccionProblema } from "@/lib/problemas";
import { useToast } from "@/lib/toast-context";
import { useCargaAlMontar } from "@/lib/useCargaAlMontar";
import { CATEGORIA_LABELS } from "@/lib/types";
import { CATEGORIAS_SELECCIONABLES } from "@/lib/categorias";
import type { Categoria, LineaDiagnostico, TipoIngreso, Usuario } from "@/lib/types";

const CLASE_TIPO: Record<TipoIngreso, string> = {
  INGRESO: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-100",
  REINGRESO: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-100",
  OTRA_DERIVACION: "bg-amber-50 text-amber-800 dark:bg-amber-400/15 dark:text-amber-100",
};

const TEXTO_ACCION: Record<AccionProblema, { boton: string; ok: string }> = {
  confirmar: { boton: "Confirmar", ok: "Diagnóstico confirmado: ya aparece en la lista de espera." },
  descartar: { boton: "Descartar", ok: "Diagnóstico descartado." },
  tomar: { boton: "Tomar", ok: "Diagnóstico tomado." },
  cerrar: { boton: "Cerrar", ok: "Diagnóstico cerrado." },
};

const CAMPO =
  "mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] outline-none focus:border-blue-400 dark:border-ink-black-600 dark:bg-ink-black-800";

/**
 * Diagnósticos del paciente: una línea por ingreso, reingreso y otra derivación, con sus
 * fechas y responsable. Las filas de "Otra derivación" llevan las acciones de confirmar,
 * descartar, tomar y cerrar.
 */
export default function DiagnosticosPaciente({
  pacienteId,
  usuario,
  version,
  onCambio,
}: {
  pacienteId: number;
  usuario: Usuario;
  /** Cambia cuando cambia el paciente (ver `versionDiagnosticos`): la lista se vuelve a cargar. */
  version?: string;
  /** Se llama tras cada acción (para refrescar el resumen del paciente). */
  onCambio?: () => void;
}) {
  const { success: toastSuccess, error: toastError } = useToast();
  const [lineas, setLineas] = useState<LineaDiagnostico[] | null>(null);
  const [falloCarga, setFalloCarga] = useState(false);
  const [formulario, setFormulario] = useState<{ id: number; accion: AccionProblema } | null>(null);
  const [notas, setNotas] = useState("");
  const [diagnostico, setDiagnostico] = useState("");
  const [categoria, setCategoria] = useState<Categoria>("BORRADOR");
  const [guardando, setGuardando] = useState(false);

  const traer = useCallback(async () => {
    try {
      setLineas(await api.get<LineaDiagnostico[]>(`/pacientes/${pacienteId}/diagnosticos/`));
      setFalloCarga(false);
    } catch {
      setFalloCarga(true);
    }
    // `version` fuerza una carga nueva cuando el paciente cambia de estado o se edita.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pacienteId, version]);

  useCargaAlMontar(traer);

  const ejecutar = async (problemaId: number, accion: AccionProblema) => {
    setGuardando(true);
    try {
      const cuerpo = accion === "confirmar" ? { diagnostico, categoria } : accion === "tomar" ? undefined : { notas };
      await api.post(`/problemas-paciente/${problemaId}/${accion}/`, cuerpo);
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

  const pedir = (linea: LineaDiagnostico, accion: AccionProblema) => {
    if (linea.problema_id === null) return;
    if (accion === "tomar") {
      void ejecutar(linea.problema_id, accion);
      return;
    }
    setNotas("");
    setDiagnostico(linea.diagnostico[0]?.texto ?? "");
    setCategoria(linea.categoria as Categoria);
    setFormulario({ id: linea.problema_id, accion });
  };

  if (falloCarga) {
    return <p className="text-[12px] text-slate-500 dark:text-ink-black-300">No se pudieron cargar los diagnósticos.</p>;
  }
  if (lineas === null) {
    return <p className="text-[12px] text-slate-400 dark:text-ink-black-400">Cargando diagnósticos…</p>;
  }

  return (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold text-slate-500 dark:text-ink-black-300">
        {lineas.length > 1 ? `Diagnósticos (${lineas.length})` : "Diagnóstico"}
      </p>
      <ul className="mt-1 divide-y divide-slate-100 dark:divide-ink-black-700">
        {lineas.map((linea, indice) => {
          const acciones = accionesDeLinea(linea, usuario);
          const abierto = linea.problema_id !== null && formulario?.id === linea.problema_id ? formulario.accion : null;
          const mostrarEstado = linea.tipo === "OTRA_DERIVACION" || !linea.vigente;
          return (
            <li key={linea.problema_id ?? `${linea.tipo}-${indice}`} className="py-3 first:pt-1 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${CLASE_TIPO[linea.tipo]}`}>
                  {ETIQUETA_TIPO_INGRESO[linea.tipo]}
                </span>
                {linea.vigente && linea.tipo !== "OTRA_DERIVACION" && (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-100">
                    Vigente
                  </span>
                )}
                {mostrarEstado && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-ink-black-700 dark:text-ink-black-200">
                    {linea.estado_label}
                  </span>
                )}
              </div>

              <div className="mt-1 space-y-0.5">
                {linea.diagnostico.length === 0 ? (
                  <p className="text-[15px] font-extrabold text-slate-400 dark:text-ink-black-400">Sin dato</p>
                ) : (
                  linea.diagnostico.map((diagnostico) => (
                    <p key={diagnostico.texto} className="break-words text-[15px] font-extrabold leading-snug text-slate-900 dark:text-ink-black-50">
                      {diagnostico.texto}{" "}
                      <span
                        title={diagnostico.a_revisar ? "Categoría provisoria: falta confirmarla" : undefined}
                        className="align-middle text-[11px] font-semibold text-slate-500 dark:text-ink-black-300"
                      >
                        {diagnostico.categoria_label}
                        {diagnostico.a_revisar && <span aria-label="por revisar" className="ml-1 text-amber-500">●</span>}
                      </span>
                    </p>
                  ))
                )}
              </div>

              <p className="mt-1 text-[12px] text-slate-500 dark:text-ink-black-300">
                {resumenFechas(linea)} · {linea.responsable || "sin responsable"}
              </p>
              {linea.notas_cierre && (
                <p className="mt-0.5 break-words text-[12px] text-slate-500 dark:text-ink-black-300">{linea.notas_cierre}</p>
              )}

              {acciones.length > 0 && !abierto && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {acciones.map((accion) => (
                    <button
                      key={accion}
                      type="button"
                      disabled={guardando}
                      onClick={() => pedir(linea, accion)}
                      className={accion === "descartar" ? botonPeligro : botonPrimario}
                    >
                      {TEXTO_ACCION[accion].boton}
                    </button>
                  ))}
                </div>
              )}

              {abierto && linea.problema_id !== null && (
                <div className="mt-2 flex flex-col gap-2 rounded-lg bg-slate-50 p-3 dark:bg-ink-black-900/40">
                  {abierto === "confirmar" ? (
                    <>
                      <label className="text-[12px] font-semibold text-slate-600 dark:text-ink-black-200">
                        Diagnóstico
                        <input value={diagnostico} onChange={(e) => setDiagnostico(e.target.value)} className={`${CAMPO} h-8`} />
                      </label>
                      <label className="text-[12px] font-semibold text-slate-600 dark:text-ink-black-200">
                        Categoría
                        <select
                          value={categoria}
                          onChange={(e) => setCategoria(e.target.value as Categoria)}
                          className={`${CAMPO} h-8`}
                        >
                          {CATEGORIAS_SELECCIONABLES.map((valor) => (
                            <option key={valor} value={valor}>
                              {CATEGORIA_LABELS[valor]}
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  ) : (
                    <label className="text-[12px] font-semibold text-slate-600 dark:text-ink-black-200">
                      Nota (obligatoria)
                      <textarea value={notas} onChange={(e) => setNotas(e.target.value)} rows={2} className={`${CAMPO} py-1.5`} />
                    </label>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={guardando || (abierto !== "confirmar" && !notas.trim())}
                      onClick={() => void ejecutar(linea.problema_id as number, abierto)}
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
    </div>
  );
}
