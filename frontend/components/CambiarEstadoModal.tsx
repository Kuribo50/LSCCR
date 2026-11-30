"use client";

import { useMemo, useState } from "react";
import { Modal, ModalOverlay, Dialog } from "react-aria-components";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { FiArrowRight, FiCheck, FiLoader } from "react-icons/fi";
import type { Estado, Paciente, Rol } from "@/lib/types";
import { ESTADO_LABELS } from "@/lib/types";
import { formatearRut } from "@/lib/rut";
import { getErrorMessage } from "@/lib/errors";
import { useToast } from "@/lib/toast-context";
import BadgeEstado from "./BadgeEstado";

const MotionOverlay = motion.create(ModalOverlay);
const MotionDialog = motion.create(Dialog);

const ESTADOS_EGRESO = new Set<Estado>([
  "ABANDONO",
  "ALTA_MEDICA",
  "EGRESO_VOLUNTARIO",
  "EGRESO_ADMINISTRATIVO",
  "DERIVADO",
]);

// Los cierres siempre piden nota; además, todo cambio desde un estado de egreso.
const ESTADOS_NOTA_OBLIGATORIA = ESTADOS_EGRESO;

/** Qué pasa con el paciente al elegir cada estado y dónde pasa a verse. */
const DESTINO: Record<Estado, { descripcion: string; donde: string }> = {
  PENDIENTE: {
    descripcion: "Vuelve a la lista de espera para un nuevo intento de contacto.",
    donde: "Lista de espera · Llamados",
  },
  RESCATE: {
    descripcion: "Pasa a rescate: contactabilidad fallida antes del ingreso.",
    donde: "Lista de espera · Llamados",
  },
  INGRESADO: {
    descripcion: "Pasará a Ingresado: confirma asistencia, inicia el seguimiento CCR y sale de la lista de espera.",
    donde: "Ingresados",
  },
  ABANDONO: {
    descripcion: "Cierre posterior al ingreso por abandono evaluado.",
    donde: "Lista de egresados",
  },
  ALTA_MEDICA: {
    descripcion: "Cierre por alta indicada por el profesional.",
    donde: "Lista de egresados",
  },
  EGRESO_VOLUNTARIO: {
    descripcion: "Cierre porque el paciente decide terminar el proceso.",
    donde: "Lista de egresados",
  },
  EGRESO_ADMINISTRATIVO: {
    descripcion: "Cierre operativo por contactabilidad fallida antes del ingreso.",
    donde: "Lista de egresados",
  },
  DERIVADO: {
    descripcion: "Cierre por derivación a otro dispositivo o nivel de atención.",
    donde: "Lista de egresados",
  },
};

const PUNTO_ESTADO: Record<Estado, string> = {
  PENDIENTE: "bg-amber-500",
  RESCATE: "bg-orange-500",
  INGRESADO: "bg-green-500",
  ABANDONO: "bg-red-500",
  ALTA_MEDICA: "bg-red-500",
  EGRESO_VOLUNTARIO: "bg-red-500",
  EGRESO_ADMINISTRATIVO: "bg-slate-400",
  DERIVADO: "bg-red-500",
};

interface Props {
  paciente: Paciente;
  rol: Rol;
  onClose: () => void;
  onConfirm: (estado: Estado, notas: string) => Promise<void>;
}

export default function CambiarEstadoModal({
  paciente,
  rol,
  onClose,
  onConfirm,
}: Props) {
  const { toast } = useToast();
  const [estadoNuevo, setEstadoNuevo] = useState<Estado | "">("");
  const [notas, setNotas] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const esEgreso = paciente.estado === "INGRESADO";

  // Orden del flujo: primero lo que devuelve al paciente a la lista de espera,
  // luego el ingreso y al final los cierres.
  const estadosPermitidos = useMemo(() => {
    // El Médico solo carga derivaciones: no cambia estados.
    if (rol === "MEDICO") return [] as Estado[];

    if (ESTADOS_EGRESO.has(paciente.estado)) {
      return ["PENDIENTE", "RESCATE", "INGRESADO"] as Estado[];
    }
    if (paciente.estado === "PENDIENTE") {
      return ["RESCATE", "INGRESADO"] as Estado[];
    }
    if (paciente.estado === "RESCATE") {
      return ["PENDIENTE", "INGRESADO", "EGRESO_ADMINISTRATIVO"] as Estado[];
    }
    if (paciente.estado === "INGRESADO") {
      return ["ALTA_MEDICA", "EGRESO_VOLUNTARIO", "DERIVADO", "ABANDONO"] as Estado[];
    }
    return [] as Estado[];
  }, [paciente.estado, rol]);

  const opciones = estadosPermitidos.filter((estado) => estado !== paciente.estado);
  const requiereNotaEn = (estado: Estado) =>
    ESTADOS_NOTA_OBLIGATORIA.has(estado) || ESTADOS_EGRESO.has(paciente.estado);
  // Si todas las opciones piden nota se avisa una sola vez, no en cada tarjeta.
  const notaEnTodas = opciones.length > 0 && opciones.every(requiereNotaEn);

  const requiereNota = estadoNuevo ? requiereNotaEn(estadoNuevo) : false;
  const puedeConfirmar = Boolean(estadoNuevo) && (!requiereNota || Boolean(notas.trim()));

  async function handleConfirm() {
    if (!estadoNuevo) {
      setError("Seleccione un estado.");
      toast.warning("Seleccione un estado.");
      return;
    }
    if (requiereNota && !notas.trim()) {
      setError("Este cambio de estado requiere una nota.");
      toast.warning("Este cambio de estado requiere una nota.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      await onConfirm(estadoNuevo, notas.trim());
      toast.success("Estado actualizado correctamente.");
      onClose();
    } catch (e: unknown) {
      const detail = getErrorMessage(e, "No se pudo cambiar el estado.");
      setError(detail);
      toast.error(detail);
    } finally {
      setLoading(false);
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <MotionOverlay
        isOpen
        onOpenChange={(open) => { if (!open) onClose(); }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.18 }}
        className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 px-4 py-4 backdrop-blur-sm"
      >
        <Modal className="w-full max-w-xl">
          <MotionDialog
            aria-label={esEgreso ? "Egresar paciente" : "Cambiar estado del paciente"}
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 400, damping: 32 }}
            className="ccr-glass flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xl outline-none dark:border-[#2a2a2a] dark:bg-[#0f0f10]"
          >
            <div className="shrink-0 border-b border-blue-100 bg-blue-50 px-6 py-5 dark:border-[#2a2a2a] dark:bg-[#151515]">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-700 dark:text-blue-300">
                    {esEgreso ? "Egresar paciente" : "Cambiar estado operativo"}
                  </p>
                  <h3 className="mt-1 truncate text-lg font-bold text-slate-950 dark:text-white">
                    {paciente.nombre}
                  </h3>
                  <p className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-500">
                    RUT {paciente.rut ? formatearRut(paciente.rut) : "No registrado"}
                  </p>
                </div>
                <BadgeEstado estado={paciente.estado} />
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6">
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-[0.06em] text-slate-600 dark:text-slate-300">
                  {esEgreso ? "Motivo del egreso" : "Nuevo estado"}
                </p>
                <div className="grid grid-cols-1 gap-2.5" role="radiogroup" aria-label="Nuevo estado">
                  {opciones.map((estado, i) => {
                    const seleccionado = estadoNuevo === estado;
                    const destino = DESTINO[estado];
                    return (
                      <motion.button
                        key={estado}
                        type="button"
                        role="radio"
                        aria-checked={seleccionado}
                        onClick={() => {
                          setEstadoNuevo(estado);
                          setError("");
                        }}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2, delay: 0.05 + i * 0.05 }}
                        whileTap={{ scale: 0.99 }}
                        className={`flex items-start gap-3 rounded-lg border p-3.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/30 ${
                          seleccionado
                            ? "border-blue-500 bg-blue-50 shadow-sm dark:bg-blue-950/30"
                            : "border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/50 dark:border-[#2a2a2a] dark:bg-[#151515] dark:hover:border-blue-500 dark:hover:bg-blue-950/20"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                            seleccionado ? "border-blue-500 bg-blue-500 text-white" : "border-slate-300 dark:border-[#3a3a3a]"
                          }`}
                        >
                          {seleccionado && <FiCheck size={11} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className={`h-2 w-2 shrink-0 rounded-full ${PUNTO_ESTADO[estado]}`} aria-hidden="true" />
                            <span className="text-sm font-bold text-slate-900 dark:text-white">{ESTADO_LABELS[estado]}</span>
                            {!notaEnTodas && requiereNotaEn(estado) && (
                              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-700 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-300">
                                Requiere nota
                              </span>
                            )}
                          </span>
                          <span className="mt-1 block text-xs leading-5 text-slate-600 dark:text-slate-400">
                            {destino.descripcion}
                          </span>
                          <span className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-[#202020] dark:text-slate-300">
                            Se verá en: {destino.donde}
                          </span>
                        </span>
                      </motion.button>
                    );
                  })}
                </div>
              </div>

              <AnimatePresence>
                {estadoNuevo && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-100 bg-white px-4 py-3 dark:border-[#2a2a2a] dark:bg-[#151515]">
                      <BadgeEstado estado={paciente.estado} />
                      <FiArrowRight size={14} className="text-slate-400" aria-hidden="true" />
                      <BadgeEstado estado={estadoNuevo} />
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        · {DESTINO[estadoNuevo].donde}
                      </span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div>
                <label className="mb-1.5 block text-xs font-bold uppercase tracking-[0.06em] text-slate-600 dark:text-slate-300">
                  Notas{" "}
                  {notaEnTodas || requiereNota ? (
                    <span className="normal-case tracking-normal text-amber-700 dark:text-amber-400">* obligatoria</span>
                  ) : (
                    <span className="normal-case tracking-normal text-slate-500 dark:text-slate-500">(opcional)</span>
                  )}
                </label>
                <textarea
                  value={notas}
                  onChange={(e) => {
                    setNotas(e.target.value);
                    if (error) setError("");
                  }}
                  rows={3}
                  placeholder={
                    notaEnTodas || requiereNota
                      ? "Describe el motivo del cambio para mantener trazabilidad."
                      : "Notas adicionales del cambio."
                  }
                  className={`w-full resize-none rounded-lg border px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 dark:text-white dark:placeholder:text-slate-500 ${
                    requiereNota && !notas.trim()
                      ? "border-amber-300 bg-amber-50 focus:border-amber-500 focus:ring-2 focus:ring-amber-100 dark:border-amber-500/40 dark:bg-amber-950/20 dark:focus:ring-amber-500/20"
                      : "border-slate-200 bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-[#2a2a2a] dark:bg-[#151515] dark:focus:ring-blue-500/20"
                  }`}
                />
              </div>

              <AnimatePresence>
                {error && (
                  <motion.div
                    role="alert"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                      {error}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="flex shrink-0 flex-col-reverse gap-3 border-t border-blue-100 bg-slate-50 px-6 py-4 dark:border-[#2a2a2a] dark:bg-[#151515] sm:flex-row">
              <button
                type="button"
                onClick={handleConfirm}
                disabled={loading || !puedeConfirmar}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-blue-500 py-2.5 text-sm font-bold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 dark:disabled:bg-[#2a2a2a] dark:disabled:text-slate-500"
              >
                {loading && <FiLoader size={14} className="animate-spin" aria-hidden="true" />}
                {loading
                  ? "Guardando..."
                  : estadoNuevo
                    ? `Pasar a ${ESTADO_LABELS[estadoNuevo]}`
                    : "Confirmar cambio"}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-[#2a2a2a] dark:bg-[#151515] dark:text-slate-300 dark:hover:bg-[#202020]"
              >
                Cancelar
              </button>
            </div>
          </MotionDialog>
        </Modal>
      </MotionOverlay>
    </MotionConfig>
  );
}
