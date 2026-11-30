"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  FiAlertTriangle,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiClock,
  FiHelpCircle,
  FiInfo,
  FiLoader,
  FiPhoneMissed,
  FiSlash,
  FiUserX,
  FiX,
  FiXCircle,
} from "react-icons/fi";
import type { IconType } from "react-icons";
import type { Paciente, ResultadoLlamado } from "@/lib/types";
import { formatearRut } from "@/lib/rut";
import { getErrorMessage } from "@/lib/errors";
import { useToast } from "@/lib/toast-context";
import {
  aIso,
  consecuencia,
  diaHabil,
  fechaKey,
  mensajeRegistro,
  registrarLlamado,
  resultadosPara,
  type MetaResultado,
} from "@/lib/llamados";
import CampoFecha from "./CampoFecha";
import BadgeEstado from "./BadgeEstado";
import PanelPacienteLlamado from "./PanelPacienteLlamado";
import { nombreLegible } from "@/lib/utils";

const MotionOverlay = motion.create(ModalOverlay);
const MotionDialog = motion.create(Dialog);

const ICONOS: Record<ResultadoLlamado, IconType> = {
  CONTESTA_CONFIRMADO: FiCheckCircle,
  NO_CONTESTA: FiPhoneMissed,
  REAGENDAR_LLAMADO: FiClock,
  NUMERO_EQUIVOCADO: FiSlash,
  RECHAZA_ATENCION: FiUserX,
  YA_RESUELTO: FiXCircle,
  OTRO: FiHelpCircle,
};

/** Qué significa cada resultado, en una línea. */
const DESCRIPCION: Record<ResultadoLlamado, string> = {
  CONTESTA_CONFIRMADO: "Confirma que se atiende",
  NO_CONTESTA: "Suma un intento sin respuesta",
  REAGENDAR_LLAMADO: "Pidió que lo llamen otro día",
  NUMERO_EQUIVOCADO: "Teléfono incorrecto",
  RECHAZA_ATENCION: "No quiere atenderse",
  YA_RESUELTO: "Ya se atendió",
  OTRO: "Cualquier otro caso",
};

/** Lo que le pasa al paciente, en pocas palabras (se muestra bajo cada opción). */
const EFECTO_CORTO: Partial<Record<ResultadoLlamado, { texto: string; grave: boolean }>> = {
  NUMERO_EQUIVOCADO: { texto: "Solo se registra", grave: false },
  RECHAZA_ATENCION: { texto: "→ Egreso voluntario", grave: true },
  YA_RESUELTO: { texto: "→ Egreso administrativo", grave: true },
  OTRO: { texto: "Solo se registra", grave: false },
};

const TONO_ICONO: Record<MetaResultado["tono"], string> = {
  azul: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300",
  ambar: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  gris: "bg-slate-100 text-slate-600 dark:bg-ink-black-700 dark:text-ink-black-200",
  rojo: "bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-300",
};

const PRINCIPALES: ResultadoLlamado[] = ["CONTESTA_CONFIRMADO", "NO_CONTESTA", "REAGENDAR_LLAMADO"];

const INPUT =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-900 outline-none transition-colors placeholder:text-slate-500 focus:border-blue-400 focus:ring-2 focus:ring-blue-500/15 dark:border-ink-black-600 dark:bg-ink-black-800 dark:text-ink-black-50";

interface Props {
  paciente: Paciente;
  onClose: () => void;
  /** Recibe el paciente actualizado (con `ultimo_llamado` para poder deshacer). */
  onSuccess: (paciente?: Paciente, resultado?: ResultadoLlamado) => void;
  /** Resultado elegido al abrir (p. ej. desde un boton rapido). */
  resultadoInicial?: ResultadoLlamado;
  /** Compatibilidad: abre con "Contesta y agenda" elegido. */
  startWithScheduler?: boolean;
  /**
   * Si se entrega, elegir "Contesta y agenda" cierra esta ventana y abre el modal de agendar
   * (con la agenda del profesional) en vez de pedir la fecha aquí.
   */
  onAgendar?: (paciente: Paciente) => void;
  /** Tras registrar "Número equivocado", abre la edición del contacto para corregir el teléfono. */
  onCorregirTelefono?: (paciente: Paciente) => void;
  /** Muestra solo los resultados que no tienen botón propio (número equivocado, rechaza, ya resuelto, otro). */
  soloOtros?: boolean;
}

/** Sección que aparece y desaparece con una transición de altura. */
function Desplegable({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.2 }}
      className="overflow-hidden"
    >
      {children}
    </motion.div>
  );
}

/** Registro de un llamado: un solo lugar para elegir el resultado y ver su efecto. */
export default function RegistrarContactoModal({ paciente, onClose, onSuccess, resultadoInicial, startWithScheduler = false, onAgendar, soloOtros = false, onCorregirTelefono }: Props) {
  const { toast } = useToast();
  const todas = resultadosPara(paciente);
  const opciones = soloOtros ? todas.filter((o) => !PRINCIPALES.includes(o.id)) : todas;
  const principales = opciones.filter((o) => PRINCIPALES.includes(o.id));
  const otros = opciones.filter((o) => !PRINCIPALES.includes(o.id));
  const [resultado, setResultado] = useState<ResultadoLlamado | null>(
    resultadoInicial ?? (startWithScheduler ? "CONTESTA_CONFIRMADO" : null),
  );
  const [notas, setNotas] = useState("");
  // Abierto desde un botón rápido ("Volver a llamar"): se muestra solo ese resultado, sin la lista.
  const [mostrarLista, setMostrarLista] = useState(!resultadoInicial);
  const notasRef = useRef<HTMLTextAreaElement>(null);
  const [corregirTelefono, setCorregirTelefono] = useState(true);
  const [fechaCita, setFechaCita] = useState(() => diaHabil(1));
  const [horaCita, setHoraCita] = useState("09:00");
  const [fechaVolver, setFechaVolver] = useState(() => diaHabil(1));
  const [horaVolver, setHoraVolver] = useState("09:00");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  const efecto = resultado ? consecuencia(paciente, resultado) : null;
  const faltaNota = !!efecto?.requiereNota && !notas.trim();
  const faltaCita = !!efecto?.requiereFechaCita && !aIso(fechaCita, horaCita);
  const faltaVolver = !!efecto?.requiereVolverALlamar && !aIso(fechaVolver, horaVolver);
  const puedeGuardar = !!resultado && !guardando && !faltaNota && !faltaCita && !faltaVolver;
  const resultadoElegido = todas.find((o) => o.id === resultado) ?? null;

  // Cuando la observación es lo único que falta (resultados que la exigen), el cursor va directo a ella.
  useEffect(() => {
    if (efecto?.requiereNota) notasRef.current?.focus({ preventScroll: true });
  }, [efecto?.requiereNota, resultado]);

  async function guardar() {
    if (!resultado || !puedeGuardar) return;
    setGuardando(true);
    setError("");
    try {
      const actualizado = await registrarLlamado(paciente, {
        resultado,
        notas: notas.trim(),
        fecha_atencion: efecto?.requiereFechaCita ? aIso(fechaCita, horaCita) : null,
        volver_a_llamar: efecto?.requiereVolverALlamar ? aIso(fechaVolver, horaVolver) : null,
      });
      const mensaje = mensajeRegistro(paciente, actualizado, resultado);
      if (actualizado.estado === "EGRESO_ADMINISTRATIVO" || actualizado.estado === "EGRESO_VOLUNTARIO") {
        // El paciente sale de la cola: se avisa dónde encontrarlo.
        toast.warning(mensaje, {
          duration: 9000,
          accion: { label: "Ver en Lista de egresados", href: "/egresos" },
        });
      } else if (efecto?.grave) toast.warning(mensaje);
      else toast.success(mensaje);
      onSuccess(actualizado, resultado);
      if (resultado === "NUMERO_EQUIVOCADO" && corregirTelefono && onCorregirTelefono) onCorregirTelefono(actualizado);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, "No se pudo registrar el llamado."));
    } finally {
      setGuardando(false);
    }
  }

  const hoy = fechaKey(new Date());
  const horaActual = new Date().getHours();
  const atajosVolver = [
    ...(horaActual < 15 ? [{ label: "Hoy 16:00", fecha: hoy, hora: "16:00" }] : []),
    { label: "Mañana 09:00", fecha: diaHabil(1), hora: "09:00" },
    { label: "En 2 días", fecha: diaHabil(2), hora: "09:00" },
    { label: "Próxima semana", fecha: diaHabil(7), hora: "09:00" },
  ];
  // Función de render (no componente): así no se remonta ni repite la animación en cada clic.
  function renderOpcion(op: MetaResultado, indice: number) {
    const Icon = ICONOS[op.id];
    const activo = resultado === op.id;
    return (
      <motion.button
        key={op.id}
        type="button"
        role="radio"
        aria-checked={activo}
        onClick={() => {
          if (op.id === "CONTESTA_CONFIRMADO" && onAgendar) {
            onClose();
            onAgendar(paciente);
            return;
          }
          setResultado(op.id);
        }}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, delay: 0.05 + indice * 0.04 }}
        whileTap={{ scale: 0.98 }}
        className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/30 ${
          activo
            ? EFECTO_CORTO[op.id]?.grave
              ? "border-red-300 bg-red-50/70 dark:border-red-500/50 dark:bg-red-500/10"
              : "border-blue-400 bg-blue-50 dark:border-blue-500/60 dark:bg-blue-500/15"
            : "border-slate-200 hover:border-slate-300 hover:bg-slate-50 dark:border-ink-black-600 dark:hover:bg-ink-black-700"
        }`}
      >
        <span aria-hidden="true" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${TONO_ICONO[op.tono]}`}>
          <Icon size={16} />
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[13px] font-extrabold ${activo ? "text-blue-900 dark:text-blue-100" : "text-slate-900 dark:text-ink-black-50"}`}>
            {op.label}
          </span>
          <span className="block truncate text-[11.5px] font-medium text-slate-500 dark:text-ink-black-300">{DESCRIPCION[op.id]}</span>
          {EFECTO_CORTO[op.id] && (
            <span
              className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                EFECTO_CORTO[op.id]?.grave
                  ? "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-200"
                  : "bg-slate-100 text-slate-600 dark:bg-ink-black-700 dark:text-ink-black-200"
              }`}
            >
              {EFECTO_CORTO[op.id]?.texto}
            </span>
          )}
        </span>
        <span
          aria-hidden="true"
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
            activo ? "border-blue-500 bg-blue-500 text-white" : "border-slate-300 dark:border-ink-black-500"
          }`}
        >
          {activo && <FiCheck size={11} />}
        </span>
      </motion.button>
    );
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
            aria-label="Registrar llamado"
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 400, damping: 32 }}
            className="ccr-glass flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl outline-none dark:border-ink-black-600 dark:bg-ink-black-800"
          >
            <header className="flex items-start justify-between gap-4 border-b border-blue-100 bg-gradient-to-br from-[#f4f8ff] via-white to-blue-50 px-6 py-5 dark:border-ink-black-600 dark:from-ink-black-900 dark:via-ink-black-800 dark:to-ink-black-900">
              <div className="min-w-0">
                <p className="text-[11px] font-black uppercase tracking-[0.14em] text-blue-500 dark:text-blue-300">Registrar llamado</p>
                <h2 className="mt-1 truncate text-xl font-extrabold text-slate-950 dark:text-ink-black-50">{nombreLegible(paciente.nombre)}</h2>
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
            <div className="space-y-5 px-6 py-5">
              <fieldset>
                <legend className="mb-2 text-[11px] font-black uppercase tracking-[0.12em] text-slate-500 dark:text-ink-black-300">
                  {!mostrarLista && resultadoElegido ? "Resultado" : soloOtros ? "Elige el resultado" : "¿Qué pasó en el llamado?"}
                </legend>
                {!mostrarLista && resultadoElegido ? (
                  <div className="flex items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 dark:border-blue-500/50 dark:bg-blue-500/15">
                    <span aria-hidden="true" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${TONO_ICONO[resultadoElegido.tono]}`}>
                      {(() => {
                        const Icono = ICONOS[resultadoElegido.id];
                        return <Icono size={16} />;
                      })()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-extrabold text-blue-900 dark:text-blue-100">{resultadoElegido.label}</span>
                      <span className="block truncate text-[11.5px] font-medium text-slate-500 dark:text-ink-black-300">{DESCRIPCION[resultadoElegido.id]}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setMostrarLista(true)}
                      className="shrink-0 rounded-md px-2 py-1 text-[12px] font-bold text-blue-700 outline-none hover:bg-white/70 focus-visible:ring-2 focus-visible:ring-blue-500/30 dark:text-blue-200 dark:hover:bg-ink-black-700"
                    >
                      Cambiar
                    </button>
                  </div>
                ) : soloOtros ? (
                  <div role="radiogroup" aria-label="Resultado del llamado" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {otros.map((op, i) => renderOpcion(op, i))}
                  </div>
                ) : (
                  <div role="radiogroup" aria-label="Resultado del llamado" className="space-y-3">
                    <div className="grid grid-cols-1 gap-2">{principales.map((op, i) => renderOpcion(op, i))}</div>
                    {otros.length > 0 && (
                      <div>
                        <p className="mb-1.5 text-[11px] font-bold text-slate-500 dark:text-ink-black-300">Otros resultados</p>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {otros.map((op, i) => renderOpcion(op, principales.length + i))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </fieldset>

              <AnimatePresence initial={false}>
                {efecto?.requiereFechaCita && (
                  <Desplegable key="cita">
                    <p className="mb-1.5 text-[12px] font-bold text-slate-700 dark:text-ink-black-100">Fecha y hora de la cita</p>
                    <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-2">
                      <CampoFecha label="Fecha de la cita" value={fechaCita} onChange={setFechaCita} opcional={false} compacto altoCompacto="h-10" />
                      <input type="time" step={900} value={horaCita} onChange={(e) => setHoraCita(e.target.value)} aria-label="Hora de la cita" className={INPUT} />
                    </div>
                  </Desplegable>
                )}

                {efecto?.requiereVolverALlamar && (
                  <Desplegable key="volver">
                    <p className="mb-1.5 text-[12px] font-bold text-slate-700 dark:text-ink-black-100">¿Cuándo volver a llamar?</p>
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {atajosVolver.map((a) => {
                        const activo = fechaVolver === a.fecha && horaVolver === a.hora;
                        return (
                          <button
                            key={a.label}
                            type="button"
                            onClick={() => {
                              setFechaVolver(a.fecha);
                              setHoraVolver(a.hora);
                            }}
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                              activo
                                ? "border-blue-400 bg-blue-50 text-blue-700 dark:border-blue-500/60 dark:bg-blue-500/15 dark:text-blue-100"
                                : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-ink-black-600 dark:text-ink-black-200"
                            }`}
                          >
                            {a.label}
                          </button>
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-2">
                      <CampoFecha label="Volver a llamar" value={fechaVolver} onChange={setFechaVolver} opcional={false} compacto altoCompacto="h-10" />
                      <input type="time" step={900} value={horaVolver} onChange={(e) => setHoraVolver(e.target.value)} aria-label="Hora para volver a llamar" className={INPUT} />
                    </div>
                  </Desplegable>
                )}

                {resultado && (
                  <Desplegable key="notas">
                    <label className="block">
                      <span className="mb-1.5 block text-[12px] font-bold text-slate-700 dark:text-ink-black-100">
                        Observación{" "}
                        {efecto?.requiereNota ? (
                          <span className="text-red-600 dark:text-red-300">(obligatoria)</span>
                        ) : (
                          <span className="font-medium text-slate-500 dark:text-slate-400">(opcional)</span>
                        )}
                      </span>
                      <textarea
                        ref={notasRef}
                        value={notas}
                        onChange={(e) => setNotas(e.target.value)}
                        rows={2}
                        placeholder={efecto?.requiereNota ? "Explica qué pasó; queda en el historial." : "Ej.: dejó recado con la hija."}
                        className={`${INPUT} h-auto resize-none py-2 ${faltaNota ? "!border-amber-300 !bg-amber-50/60 dark:!bg-amber-950/20" : ""}`}
                      />
                    </label>
                  </Desplegable>
                )}

                {resultado === "NUMERO_EQUIVOCADO" && onCorregirTelefono && (
                  <Desplegable key="corregir-telefono">
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-ink-black-600">
                      <input
                        type="checkbox"
                        checked={corregirTelefono}
                        onChange={(e) => setCorregirTelefono(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
                      />
                      <span className="text-[12.5px] font-semibold leading-snug text-slate-700 dark:text-ink-black-100">
                        Corregir el teléfono al guardar
                        <span className="block text-[11.5px] font-medium text-slate-500 dark:text-ink-black-300">
                          Abre «Editar contacto» para cambiar el número.
                        </span>
                      </span>
                    </label>
                  </Desplegable>
                )}

                {efecto && (
                  <Desplegable key={`efecto-${resultado}`}>
                    <p
                      className={`flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-[12.5px] font-semibold leading-snug ${
                        efecto.grave
                          ? "bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-200"
                          : efecto.cambiaEstado
                            ? "bg-blue-50 text-blue-800 dark:bg-blue-500/10 dark:text-blue-100"
                            : "bg-slate-50 text-slate-700 dark:bg-ink-black-900 dark:text-ink-black-200"
                      }`}
                    >
                      {efecto.grave ? (
                        <FiAlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                      ) : efecto.cambiaEstado ? (
                        <FiCalendar size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <FiInfo size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        <span className="block text-[10.5px] font-black uppercase tracking-wide opacity-70">Qué pasará</span>
                        {efecto.texto}
                      </span>
                    </p>
                  </Desplegable>
                )}

                {error && (
                  <Desplegable key="error">
                    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:bg-red-500/10 dark:text-red-200">
                      {error}
                    </p>
                  </Desplegable>
                )}
              </AnimatePresence>
            </div>
            <PanelPacienteLlamado paciente={paciente} />
            </div>

            <footer className="flex flex-col-reverse gap-2 border-t border-slate-200 bg-slate-50/80 px-6 py-4 dark:border-ink-black-600 dark:bg-ink-black-900/60 sm:flex-row sm:items-center sm:justify-between">
              <button type="button" onClick={onClose} disabled={guardando} className="ccr-button-cancel self-start">
                Cancelar
              </button>
              <div className="flex items-center gap-3">
                <p className="hidden text-xs font-semibold text-slate-500 sm:block">Se puede deshacer durante 10 minutos.</p>
                <button
                  type="button"
                  onClick={() => void guardar()}
                  disabled={!puedeGuardar}
                  className={`ccr-control-button-primary inline-flex items-center gap-2 disabled:opacity-50 ${efecto?.grave ? "!bg-red-600 hover:!bg-red-700" : ""}`}
                >
                  {guardando ? <FiLoader size={14} className="animate-spin" aria-hidden="true" /> : <FiCheck size={15} aria-hidden="true" />}
                  {guardando ? "Guardando…" : "Registrar llamado"}
                </button>
              </div>
            </footer>
          </MotionDialog>
        </Modal>
      </MotionOverlay>
    </MotionConfig>
  );
}
