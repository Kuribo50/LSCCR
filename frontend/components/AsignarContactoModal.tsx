"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion";
import { FiCheck, FiLoader, FiMessageSquare, FiPhone, FiUserCheck, FiX } from "react-icons/fi";
import BadgePrioridad from "@/components/BadgePrioridad";
import { formatearRut } from "@/lib/rut";
import { toCapitalizedWords } from "@/lib/utils";
import type { Paciente } from "@/lib/types";

export type AsignarContactoDraft = {
  telefono: string;
  telefono_recados: string;
  observaciones: string;
};

interface Props {
  paciente: Paciente;
  draft: AsignarContactoDraft;
  loading: boolean;
  error: string;
  onClose: () => void;
  onChange: (field: keyof AsignarContactoDraft, value: string) => void;
  onConfirm: () => void;
}

function Campo({
  etiqueta,
  registrado,
  children,
}: {
  etiqueta: string;
  registrado?: boolean;
  children: ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#a3a3a3]">
          {etiqueta}
        </label>
        <AnimatePresence>
          {registrado && (
            <motion.span
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
            >
              <FiCheck size={10} aria-hidden="true" />
              Ya registrado
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      {children}
    </div>
  );
}

export default function AsignarContactoModal({
  paciente,
  draft,
  loading,
  error,
  onClose,
  onChange,
  onConfirm,
}: Props) {
  const reducir = useReducedMotion();
  const primerCampo = useRef<HTMLInputElement>(null);
  const nombre = toCapitalizedWords(paciente.nombre);

  useEffect(() => {
    primerCampo.current?.focus();
  }, []);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) onClose();
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !loading) onConfirm();
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [loading, onClose, onConfirm]);

  const contenedor: Variants = {
    hidden: {},
    visible: { transition: { staggerChildren: reducir ? 0 : 0.06, delayChildren: reducir ? 0 : 0.08 } },
  };
  const item: Variants = {
    hidden: { opacity: 0, y: reducir ? 0 : 10 },
    visible: { opacity: 1, y: 0, transition: { duration: 0.22, ease: "easeOut" } },
  };

  return (
    <motion.div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/55 px-4 backdrop-blur-[3px] dark:bg-black/75"
      onClick={() => {
        if (!loading) onClose();
      }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="asignar-contacto-titulo"
        className="ccr-glass max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-[0_34px_80px_-32px_rgba(15,23,42,0.55)] dark:border-[#2a2a2a] dark:bg-[#111111]"
        onClick={(event) => event.stopPropagation()}
        initial={reducir ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reducir ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 8 }}
        transition={{ type: "spring", stiffness: 380, damping: 30 }}
      >
        <div className="border-b border-[#dbe7ff] bg-gradient-to-br from-[#f4f8ff] via-white to-blue-50 px-5 py-5 dark:border-[#2a2a2a] dark:from-[#151515] dark:via-[#111111] dark:to-[#151515] sm:px-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[11px] font-black uppercase tracking-[0.14em] text-blue-500 dark:text-ink-black-300">
                Tomar paciente
              </p>
              <h3 id="asignar-contacto-titulo" className="mt-1 truncate text-lg font-black text-slate-900 dark:text-white">
                {nombre}
              </h3>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-slate-500 dark:text-[#a3a3a3]">
                <span className="font-mono">{formatearRut(paciente.rut)}</span>
                {paciente.edad > 0 && <span>· {paciente.edad} años</span>}
                {paciente.diagnostico && <span className="truncate">· {toCapitalizedWords(paciente.diagnostico)}</span>}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <BadgePrioridad prioridad={paciente.prioridad} />
              <button
                type="button"
                onClick={onClose}
                disabled={loading}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 disabled:opacity-60 dark:border-[#2a2a2a] dark:bg-[#151515] dark:text-ink-black-50 dark:hover:bg-[#242424]"
                aria-label="Cerrar"
              >
                <FiX size={16} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#dbe7ff] bg-white/95 px-3.5 py-2.5 text-[12px] leading-5 text-slate-600 shadow-sm dark:border-[#2a2a2a] dark:bg-[#111111] dark:text-ink-black-200">
            <FiUserCheck size={15} className="mt-0.5 shrink-0 text-blue-500" aria-hidden="true" />
            <p>
              Quedarás como <strong className="font-bold text-slate-900 dark:text-white">profesional responsable</strong>.
              El paciente pasa a tu cartera y aparecerá en tu cola de <strong className="font-bold text-slate-900 dark:text-white">Llamados</strong>.
            </p>
          </div>
        </div>

        <motion.div
          className="space-y-4 bg-white px-5 py-5 dark:bg-[#111111] sm:px-6"
          variants={contenedor}
          initial="hidden"
          animate="visible"
        >
          <motion.div variants={item} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo etiqueta="Teléfono principal" registrado={Boolean(paciente.telefono) && draft.telefono === paciente.telefono}>
              <div className="relative">
                <FiPhone className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={14} aria-hidden="true" />
                <input
                  ref={primerCampo}
                  type="tel"
                  value={draft.telefono}
                  onChange={(event) => onChange("telefono", event.target.value)}
                  placeholder="+56 9 1234 5678"
                  className="ccr-control-input w-full px-9 py-2.5 text-sm"
                />
              </div>
            </Campo>
            <Campo etiqueta="Teléfono recados" registrado={Boolean(paciente.telefono_recados) && draft.telefono_recados === paciente.telefono_recados}>
              <div className="relative">
                <FiPhone className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={14} aria-hidden="true" />
                <input
                  type="tel"
                  value={draft.telefono_recados}
                  onChange={(event) => onChange("telefono_recados", event.target.value)}
                  placeholder="+56 9 9876 5432"
                  className="ccr-control-input w-full px-9 py-2.5 text-sm"
                />
              </div>
            </Campo>
          </motion.div>

          <motion.div variants={item}>
            <Campo etiqueta="Observación (opcional)">
              <div className="relative">
                <FiMessageSquare className="pointer-events-none absolute left-3 top-3 text-slate-500 dark:text-slate-400" size={14} aria-hidden="true" />
                <textarea
                  value={draft.observaciones}
                  onChange={(event) => onChange("observaciones", event.target.value)}
                  placeholder="Ej: paciente solicita llamado en la tarde."
                  rows={3}
                  className="ccr-control-input w-full resize-none py-2.5 pl-9 pr-3 text-sm"
                />
              </div>
            </Campo>
          </motion.div>

          <AnimatePresence>
            {error && (
              <motion.div
                role="alert"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden"
              >
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/35 dark:text-red-200">
                  {error}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        <div className="flex flex-col-reverse items-stretch gap-2 border-t border-slate-200 bg-slate-50/80 px-5 py-4 dark:border-[#2a2a2a] dark:bg-[#181818] sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="hidden text-[11px] text-slate-400 sm:block">Ctrl + Enter para guardar</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="ccr-control-button rounded-xl px-5 py-2.5 text-sm disabled:opacity-60"
            >
              Cancelar
            </button>
            <motion.button
              type="button"
              onClick={onConfirm}
              disabled={loading}
              whileTap={reducir ? undefined : { scale: 0.97 }}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-500 px-5 py-2.5 text-sm font-bold text-white shadow-[0_12px_24px_-14px_rgba(51,95,219,0.9)] transition hover:bg-blue-700 disabled:opacity-50"
            >
              {loading ? (
                <FiLoader size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <FiUserCheck size={14} aria-hidden="true" />
              )}
              {loading ? "Asignando..." : "Guardar y tomar"}
            </motion.button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
