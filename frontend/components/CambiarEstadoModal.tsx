"use client";

import { useMemo, useState } from "react";
import { Modal, ModalOverlay, Dialog } from "react-aria-components";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { FiAlertTriangle, FiCheck, FiLoader } from "react-icons/fi";
import type { Estado, Paciente, Rol } from "@/lib/types";
import { ESTADO_LABELS } from "@/lib/types";
import { motivosSugeridos } from "@/lib/motivosEstado";
import { formatearRut } from "@/lib/rut";
import { nombreLegible } from "@/lib/utils";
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

/** Qué significa cada estado (una línea) y en qué pantalla pasa a verse el paciente. */
const DESTINO: Record<Estado, { descripcion: string; donde: string }> = {
  PENDIENTE: { descripcion: "Vuelve a la lista de espera.", donde: "Llamados" },
  RESCATE: { descripcion: "Contactabilidad fallida antes del ingreso.", donde: "Llamados" },
  INGRESADO: { descripcion: "Confirma asistencia e inicia el seguimiento.", donde: "Ingresados" },
  ABANDONO: { descripcion: "Abandono evaluado después del ingreso.", donde: "Egresados" },
  ALTA_MEDICA: { descripcion: "Alta indicada por el profesional.", donde: "Egresados" },
  EGRESO_VOLUNTARIO: { descripcion: "El paciente decide terminar el proceso.", donde: "Egresados" },
  EGRESO_ADMINISTRATIVO: { descripcion: "Sin contacto antes del ingreso.", donde: "Egresados" },
  DERIVADO: { descripcion: "Derivado a otro dispositivo o nivel de atención.", donde: "Egresados" },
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
  const motivos = estadoNuevo ? motivosSugeridos(estadoNuevo) : [];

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
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-6 py-4 dark:border-[#2a2a2a]">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-950 dark:text-white">
                  {esEgreso ? "Egresar paciente" : "Cambiar estado"}
                </h3>
                <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                  {nombreLegible(paciente.nombre)}
                  {paciente.rut ? ` · ${formatearRut(paciente.rut)}` : ""}
                </p>
              </div>
              <BadgeEstado estado={paciente.estado} />
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6">
              <div role="radiogroup" aria-label={esEgreso ? "Motivo del egreso" : "Nuevo estado"} className="grid grid-cols-1 gap-2">
                {opciones.map((estado) => {
                  const seleccionado = estadoNuevo === estado;
                  const destino = DESTINO[estado];
                  return (
                    <button
                      key={estado}
                      type="button"
                      role="radio"
                      aria-checked={seleccionado}
                      onClick={() => {
                        setEstadoNuevo(estado);
                        setError("");
                      }}
                      className={`flex items-center gap-3 rounded-lg border px-3.5 py-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/30 ${
                        seleccionado
                          ? "border-blue-500 bg-blue-50 shadow-sm dark:bg-blue-950/30"
                          : "border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/50 dark:border-[#2a2a2a] dark:bg-[#151515] dark:hover:border-blue-500 dark:hover:bg-blue-950/20"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                          seleccionado ? "border-blue-500 bg-blue-500 text-white" : "border-slate-300 dark:border-[#3a3a3a]"
                        }`}
                      >
                        {seleccionado && <FiCheck size={11} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${PUNTO_ESTADO[estado]}`} aria-hidden="true" />
                          <span className="text-[13px] font-semibold text-slate-900 dark:text-white">{ESTADO_LABELS[estado]}</span>
                          {!notaEnTodas && requiereNotaEn(estado) && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                              <FiAlertTriangle size={11} aria-hidden="true" /> Pide nota
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{destino.descripcion}</span>
                      </span>
                      <span className="hidden shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-[#202020] dark:text-slate-300 sm:inline">
                        {destino.donde}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div>
                <label htmlFor="cambio-estado-nota" className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Nota
                  {notaEnTodas || requiereNota ? (
                    <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-300">
                      <FiAlertTriangle size={11} aria-hidden="true" /> Obligatoria
                    </span>
                  ) : (
                    <span className="font-normal text-slate-500">opcional</span>
                  )}
                </label>

                <AnimatePresence initial={false}>
                  {motivos.length > 0 && (
                    <motion.div
                      key={estadoNuevo}
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Motivos frecuentes">
                        {motivos.map((m) => (
                          <button
                            key={m}
                            type="button"
                            aria-pressed={notas === m}
                            onClick={() => {
                              setNotas(m);
                              setError("");
                            }}
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                              notas === m
                                ? "border-blue-500 bg-blue-500 text-white"
                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-400 dark:border-[#2a2a2a] dark:bg-[#151515] dark:text-slate-300"
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <textarea
                  id="cambio-estado-nota"
                  value={notas}
                  onChange={(e) => {
                    setNotas(e.target.value);
                    if (error) setError("");
                  }}
                  rows={3}
                  placeholder={notaEnTodas || requiereNota ? "Motivo del cambio" : "Detalle del cambio"}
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

            <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-4 dark:border-[#2a2a2a] dark:bg-[#151515] sm:flex-row sm:justify-end">
              <button type="button" onClick={onClose} className="d-btn d-btn-ghost d-btn-sm text-xs">
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={loading || !puedeConfirmar}
                className="d-btn d-btn-primary d-btn-sm gap-1.5 text-xs"
              >
                {loading && <FiLoader size={14} className="animate-spin" aria-hidden="true" />}
                {loading
                  ? "Guardando…"
                  : estadoNuevo
                    ? `Pasar a ${ESTADO_LABELS[estadoNuevo]}`
                    : "Confirmar cambio"}
              </button>
            </div>
          </MotionDialog>
        </Modal>
      </MotionOverlay>
    </MotionConfig>
  );
}
