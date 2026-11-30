"use client";

import { useState } from "react";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { FiAlertTriangle, FiCheck, FiInfo, FiLoader, FiPhoneMissed, FiX } from "react-icons/fi";
import type { Paciente } from "@/lib/types";
import { formatearRut } from "@/lib/rut";
import { getErrorMessage } from "@/lib/errors";
import { useToast } from "@/lib/toast-context";
import { consecuencia, mensajeRegistro, registrarLlamado } from "@/lib/llamados";
import { nombreLegible } from "@/lib/utils";
import BadgeEstado from "./BadgeEstado";
import PanelPacienteLlamado from "./PanelPacienteLlamado";

const MotionOverlay = motion.create(ModalOverlay);
const MotionDialog = motion.create(Dialog);

interface Props {
  paciente: Paciente;
  onClose: () => void;
  /** Recibe el paciente actualizado (con `ultimo_llamado` para poder deshacer). */
  onSuccess: (paciente: Paciente) => void;
}

/** Confirma un llamado sin respuesta: muestra el intento, lo que pasará y el historial antes de registrarlo. */
export default function NoContestaModal({ paciente, onClose, onSuccess }: Props) {
  const { toast } = useToast();
  const [notas, setNotas] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  const efecto = consecuencia(paciente, "NO_CONTESTA");
  const umbral = paciente.intentos_umbral ?? null;
  const hechos = umbral ? Math.min(paciente.intentos_estado ?? 0, umbral) : 0;
  const esteIntento = umbral ? Math.min(hechos + 1, umbral) : hechos + 1;
  const faltaNota = efecto.requiereNota && !notas.trim();
  const puedeGuardar = !guardando && !faltaNota;

  async function confirmar() {
    if (!puedeGuardar) return;
    setGuardando(true);
    setError("");
    try {
      const despues = await registrarLlamado(paciente, { resultado: "NO_CONTESTA", notas: notas.trim() });
      const mensaje = mensajeRegistro(paciente, despues, "NO_CONTESTA");
      if (despues.estado === "EGRESO_ADMINISTRATIVO" || despues.estado === "EGRESO_VOLUNTARIO") {
        // El paciente sale de la cola: se avisa dónde encontrarlo.
        toast.warning(mensaje, {
          duration: 9000,
          accion: { label: "Ver en Lista de egresados", href: "/egresos" },
        });
      } else if (efecto.grave || despues.estado !== paciente.estado) toast.warning(mensaje);
      else toast.info(mensaje);
      onSuccess(despues);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, "No se pudo registrar el llamado."));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <MotionOverlay
        isOpen
        isDismissable={!guardando}
        onOpenChange={(open) => {
          if (!open && !guardando) onClose();
        }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.18 }}
        className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-slate-900/45 px-4 py-6 backdrop-blur-sm"
      >
        <Modal className="m-auto w-full max-w-4xl">
          <MotionDialog
            aria-label="Confirmar llamado sin respuesta"
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 400, damping: 32 }}
            className="ccr-glass flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl outline-none dark:border-ink-black-600 dark:bg-ink-black-800"
          >
            {/* Encabezado */}
            <header className="flex items-start justify-between gap-4 border-b border-blue-100 bg-gradient-to-br from-[#f4f8ff] via-white to-blue-50 px-6 py-5 dark:border-ink-black-600 dark:from-ink-black-900 dark:via-ink-black-800 dark:to-ink-black-900">
              <div className="min-w-0">
                <p className="text-[11px] font-black uppercase tracking-[0.14em] text-blue-500 dark:text-blue-300">No contesta</p>
                <h2 className="mt-1 truncate text-xl font-extrabold text-slate-950 dark:text-white">{nombreLegible(paciente.nombre)}</h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-medium text-slate-500 dark:text-ink-black-300">
                  <span className="tabular-nums">{formatearRut(paciente.rut)}</span>
                  {paciente.edad ? (
                    <>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="font-bold text-slate-700 dark:text-ink-black-100">{paciente.edad} años</span>
                    </>
                  ) : null}
                  <BadgeEstado estado={paciente.estado} />
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={guardando}
                aria-label="Cerrar"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 outline-none transition-colors hover:bg-white/80 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-blue-500/30 dark:text-slate-400 dark:hover:bg-ink-black-700"
              >
                <FiX size={18} />
              </button>
            </header>

            <div className="custom-scrollbar grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[minmax(0,1fr)_300px]">
              {/* Formulario */}
              <div className="space-y-5 px-6 py-5">
                <p className="text-sm font-bold text-slate-800 dark:text-ink-black-100">
                  ¿Confirmas que llamaste y el paciente no contestó?
                </p>

                {/* Intento */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-ink-black-600 dark:bg-ink-black-900">
                  <div className="flex items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                    >
                      <FiPhoneMissed size={18} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-ink-black-300">Este será el</p>
                      <p className="text-lg font-extrabold leading-tight tabular-nums text-slate-900 dark:text-ink-black-50">
                        {umbral ? `Intento ${esteIntento} de ${umbral}` : "Intento sin respuesta"}
                      </p>
                      {umbral ? (
                        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-bold">
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
                            En {paciente.estado === "RESCATE" ? "Rescate" : "Pendiente"}
                          </span>
                          {esteIntento === umbral && (
                            <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-700 dark:bg-red-500/15 dark:text-red-200">
                              Último intento: pasa a {paciente.estado === "RESCATE" ? "egreso" : "Rescate"}
                            </span>
                          )}
                        </p>
                      ) : null}
                    </div>
                    {umbral ? (
                      <div className="flex items-center gap-1.5" role="img" aria-label={`Intento ${esteIntento} de ${umbral}`}>
                        {Array.from({ length: umbral }, (_, i) => {
                          const n = i + 1;
                          const hecho = n < esteIntento;
                          const actual = n === esteIntento;
                          const ultimo = actual && esteIntento === umbral;
                          return (
                            <motion.span
                              key={n}
                              initial={{ scale: 0.6, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              transition={{ delay: 0.1 + i * 0.06 }}
                              className={`h-3 w-3 rounded-full ${
                                hecho
                                  ? "bg-amber-400"
                                  : actual
                                    ? ultimo
                                      ? "bg-red-500 ring-4 ring-red-100 dark:ring-red-500/20"
                                      : "bg-amber-500 ring-4 ring-amber-100 dark:ring-amber-500/20"
                                    : "bg-slate-200 dark:bg-ink-black-600"
                              }`}
                            />
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Qué pasará */}
                <p
                  className={`flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-[12.5px] font-semibold leading-snug ${
                    efecto.grave
                      ? "bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-200"
                      : efecto.cambiaEstado
                        ? "bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-100"
                        : "bg-slate-50 text-slate-700 dark:bg-ink-black-900 dark:text-ink-black-200"
                  }`}
                >
                  {efecto.grave || efecto.cambiaEstado ? (
                    <FiAlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <FiInfo size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    <span className="block text-[10.5px] font-black uppercase tracking-wide opacity-70">Qué pasará</span>
                    {efecto.texto}
                  </span>
                </p>

                {/* Observación */}
                <label className="block">
                  <span className="text-sm font-bold text-slate-800 dark:text-ink-black-100">
                    Observación{" "}
                    {efecto.requiereNota ? (
                      <span className="font-semibold text-red-600 dark:text-red-300">(obligatoria)</span>
                    ) : (
                      <span className="font-medium text-slate-500">(opcional)</span>
                    )}
                  </span>
                  <textarea
                    value={notas}
                    onChange={(e) => setNotas(e.target.value)}
                    rows={3}
                    placeholder={efecto.requiereNota ? "Explica qué pasó; queda en el historial." : "Ej.: sonó y no contestaron; se dejó mensaje."}
                    className={`mt-1.5 w-full resize-none rounded-xl border bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-500/15 dark:bg-ink-black-800 dark:text-ink-black-50 ${
                      faltaNota ? "border-amber-300 bg-amber-50/60 dark:border-amber-500/40" : "border-slate-200 dark:border-ink-black-600"
                    }`}
                  />
                </label>

                <AnimatePresence>
                  {error && (
                    <motion.p
                      role="alert"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700"
                    >
                      {error}
                    </motion.p>
                  )}
                </AnimatePresence>
              </div>

              <PanelPacienteLlamado paciente={paciente} />
            </div>

            {/* Pie */}
            <footer className="flex flex-col-reverse gap-2 border-t border-slate-200 bg-slate-50/80 px-6 py-4 dark:border-ink-black-600 dark:bg-ink-black-900/60 sm:flex-row sm:items-center sm:justify-between">
              <button type="button" onClick={onClose} disabled={guardando} className="ccr-button-cancel self-start">
                Cancelar
              </button>
              <div className="flex items-center gap-3">
                <p className="hidden text-xs font-semibold text-slate-500 sm:block">
                  {umbral
                    ? `Intento ${esteIntento} de ${umbral} · ${paciente.estado === "RESCATE" ? "Rescate" : "Pendiente"}${esteIntento === umbral ? " · último" : ""}`
                    : "Llamado sin respuesta"}
                </p>
                <button
                  type="button"
                  onClick={() => void confirmar()}
                  disabled={!puedeGuardar}
                  className={`ccr-control-button-primary inline-flex items-center gap-2 disabled:opacity-50 ${efecto.grave ? "!bg-red-600 hover:!bg-red-700" : ""}`}
                >
                  {guardando ? <FiLoader size={14} className="animate-spin" aria-hidden="true" /> : <FiCheck size={15} aria-hidden="true" />}
                  {guardando ? "Guardando…" : "Confirmar intento"}
                </button>
              </div>
            </footer>
          </MotionDialog>
        </Modal>
      </MotionOverlay>
    </MotionConfig>
  );
}
