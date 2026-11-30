"use client";

// Seguimiento de la Agenda: botones en la cabecera que abren paneles laterales.
// - BotonSinCerrar + PanelSinCerrar: citas cuya hora ya pasó y no tienen asistencia registrada.
// - BotonConfirmaciones + PanelConfirmaciones: a quién llamar para confirmar la cita del próximo día hábil.
import type { ReactNode } from "react";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";
import {
  FiAlertTriangle,
  FiCheck,
  FiCheckCircle,
  FiPhone,
  FiPhoneMissed,
  FiRefreshCw,
  FiX,
  FiXCircle,
} from "react-icons/fi";
import type { Paciente } from "@/lib/types";
import { citaConfirmada, intentoSinConfirmar } from "@/lib/agenda";
import { botonAviso, botonPrimario, botonSecundario } from "@/lib/botones";
import { capitalizarInicial, nombreLegible, toDateKey } from "@/lib/utils";
import { TONO_CATEGORIA } from "./AgendaGrid";

const hora = (v: string) =>
  new Date(v).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false });

function fechaCorta(v: string) {
  const d = new Date(v);
  const hoy = toDateKey(new Date());
  const ayer = toDateKey(new Date(Date.now() - 24 * 60 * 60 * 1000));
  const key = toDateKey(d);
  if (key === hoy) return `hoy ${hora(v)}`;
  if (key === ayer) return `ayer ${hora(v)}`;
  return `${new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short" }).format(d).replace(/\./g, "")} ${hora(v)}`;
}

function etiquetaDia(dateKey: string) {
  const d = new Date(`${dateKey}T00:00:00`);
  const hoy = toDateKey(new Date());
  const ayer = toDateKey(new Date(Date.now() - 24 * 60 * 60 * 1000));
  if (dateKey === hoy) return "Hoy";
  if (dateKey === ayer) return "Ayer";
  return capitalizarInicial(new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long" }).format(d));
}

const responsable = (p: Paciente) => p.responsable_nombre || p.kine_asignado_nombre || "Sin profesional";

function Identidad({ paciente, cuando, onFicha }: { paciente: Paciente; cuando: string; onFicha: () => void }) {
  return (
    <button type="button" onClick={onFicha} className="block min-w-0 max-w-full rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-slate-950/25">
      <p className="truncate text-sm font-bold text-slate-950 dark:text-white" title={paciente.nombre}>
        <span
          aria-hidden="true"
          className={`mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle ${TONO_CATEGORIA[paciente.categoria]?.dot ?? "bg-slate-400"}`}
        />
        <span className="tabular-nums">{cuando}</span>
        <span className="mx-2 text-slate-300" aria-hidden="true">|</span>
        {nombreLegible(paciente.nombre)}
      </p>
      <p className="mt-0.5 truncate text-xs font-medium text-slate-500 dark:text-ink-black-300">{responsable(paciente)}</p>
    </button>
  );
}

/** Encabezado de grupo pegado arriba al hacer scroll. */
function TituloGrupo({ children, total }: { children: ReactNode; total: number }) {
  return (
    <h3 className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-2 text-[11px] font-bold uppercase tracking-[0.08em] text-slate-500 dark:border-white/10 dark:bg-ink-black-900 dark:text-ink-black-300">
      {children}
      <span className="tabular-nums">{total}</span>
    </h3>
  );
}

function Vacio({ titulo, detalle }: { titulo: string; detalle: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
      <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
        <FiCheck size={18} aria-hidden="true" />
      </span>
      <p className="text-sm font-bold text-slate-900 dark:text-white">{titulo}</p>
      <p className="text-xs font-medium text-slate-500 dark:text-ink-black-300">{detalle}</p>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Panel lateral: entra deslizándose desde la derecha (animación en globals.css)
// -----------------------------------------------------------------------------

function PanelLateral({
  abierto,
  onClose,
  etiqueta,
  colorEtiqueta,
  titulo,
  descripcion,
  extra,
  pie,
  children,
}: {
  abierto: boolean;
  onClose: () => void;
  etiqueta: string;
  colorEtiqueta: string;
  titulo: string;
  descripcion: string;
  /** Contenido bajo la descripción (p. ej. barra de progreso). */
  extra?: ReactNode;
  pie?: ReactNode;
  children: ReactNode;
}) {
  return (
    <ModalOverlay
      isOpen={abierto}
      isDismissable
      onOpenChange={(open) => { if (!open) onClose(); }}
      className="ccr-panel-overlay fixed inset-0 z-[60] flex justify-end bg-slate-900/30 backdrop-blur-[2px]"
    >
      <Modal className="ccr-panel-lateral h-full w-full max-w-md p-0 sm:p-3">
        <Dialog aria-label={titulo} className="ccr-glass flex h-full flex-col overflow-hidden border border-slate-200 bg-white outline-none sm:rounded-2xl">
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-white/10">
            <div className="min-w-0 flex-1">
              <p className={`text-[11px] font-bold uppercase tracking-[0.12em] ${colorEtiqueta}`}>{etiqueta}</p>
              <h2 className="mt-0.5 text-lg font-bold text-slate-950 dark:text-white">{titulo}</h2>
              <p className="mt-1 text-xs font-medium text-slate-500 dark:text-ink-black-300">{descripcion}</p>
              {extra}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="-mr-1.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 outline-none transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-blue-500/30 dark:text-ink-black-300 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <FiX size={18} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">{children}</div>
          {pie && <div className="border-t border-slate-200 px-5 py-3 dark:border-white/10">{pie}</div>}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

// -----------------------------------------------------------------------------
// Citas sin cerrar
// -----------------------------------------------------------------------------

/** Botón compacto para la cabecera de la Agenda. No se muestra si no hay pendientes. */
export function BotonSinCerrar({ total, onClick }: { total: number; onClick: () => void }) {
  if (!total) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      title="Citas cuya hora ya pasó y no tienen asistencia registrada"
      className="inline-flex h-9 items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 text-xs font-bold text-amber-800 outline-none transition-colors hover:border-amber-300 hover:bg-amber-100 focus-visible:ring-2 focus-visible:ring-amber-500/30 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-950/70"
    >
      <FiAlertTriangle size={14} aria-hidden="true" />
      <span className="tabular-nums">{total}</span> sin cerrar
    </button>
  );
}

export function PanelSinCerrar({
  abierto,
  onClose,
  citas,
  puedeGestionar,
  accionEnCurso,
  cerrandoTodas,
  onAsistio,
  onNoAsistio,
  onReagendar,
  onFicha,
  onTodasAsistieron,
}: {
  abierto: boolean;
  onClose: () => void;
  citas: Paciente[];
  puedeGestionar: (p: Paciente) => boolean;
  accionEnCurso: string;
  cerrandoTodas: boolean;
  onAsistio: (p: Paciente) => void;
  onNoAsistio: (p: Paciente) => void;
  onReagendar: (p: Paciente) => void;
  onFicha: (p: Paciente) => void;
  onTodasAsistieron: (citas: Paciente[]) => void;
}) {
  const gestionables = citas.filter(puedeGestionar);
  // Agrupadas por día, del más antiguo al más reciente (citas ya viene ordenado).
  const porDia: [string, Paciente[]][] = [];
  for (const p of citas) {
    const key = toDateKey(new Date(p.proxima_atencion!));
    const grupo = porDia.find(([k]) => k === key);
    if (grupo) grupo[1].push(p);
    else porDia.push([key, [p]]);
  }

  return (
    <PanelLateral
      abierto={abierto}
      onClose={onClose}
      etiqueta="Pendientes"
      colorEtiqueta="text-amber-700 dark:text-amber-300"
      titulo={`${citas.length} cita${citas.length !== 1 ? "s" : ""} sin cerrar`}
      descripcion="Ya pasó la hora y no se registró asistencia. Ciérralas para que inasistencias y riesgo de abandono sean correctos."
      pie={
        gestionables.length > 1 ? (
          <button
            type="button"
            disabled={cerrandoTodas}
            onClick={() => onTodasAsistieron(gestionables)}
            className={`${botonSecundario} h-9 w-full justify-center`}
          >
            <FiCheck size={14} aria-hidden="true" />
            {cerrandoTodas ? "Registrando…" : `Todas asistieron (${gestionables.length})`}
          </button>
        ) : undefined
      }
    >
      {porDia.length === 0 ? (
        <Vacio titulo="Todo al día" detalle="No quedan citas pasadas sin registrar." />
      ) : (
        porDia.map(([key, grupo]) => (
          <section key={key}>
            <TituloGrupo total={grupo.length}>{etiquetaDia(key)}</TituloGrupo>
            <ul className="divide-y divide-slate-100 dark:divide-white/5">
              {grupo.map((p) => {
                const ocupado = cerrandoTodas || accionEnCurso.endsWith(`-${p.id}`);
                return (
                  <li key={p.id} className="min-w-0 px-5 py-3">
                    <Identidad paciente={p} cuando={hora(p.proxima_atencion!)} onFicha={() => onFicha(p)} />
                    {puedeGestionar(p) ? (
                      <div className="mt-2 flex items-center gap-1.5">
                        <button type="button" disabled={ocupado} onClick={() => onAsistio(p)} className={botonPrimario}>
                          <FiCheckCircle size={13} aria-hidden="true" />
                          Asistió
                        </button>
                        <button type="button" disabled={ocupado} onClick={() => onNoAsistio(p)} className={botonAviso}>
                          <FiXCircle size={13} aria-hidden="true" />
                          No asistió
                        </button>
                        <button type="button" disabled={ocupado} onClick={() => onReagendar(p)} className={botonSecundario}>
                          <FiRefreshCw size={13} aria-hidden="true" />
                          Reagendar
                        </button>
                      </div>
                    ) : (
                      <p className="mt-1.5 text-xs font-semibold text-slate-500 dark:text-ink-black-300">La cierra su profesional</p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </PanelLateral>
  );
}

// -----------------------------------------------------------------------------
// Confirmaciones de las citas del próximo día hábil
// -----------------------------------------------------------------------------

/** Botón de la cabecera: cuántas faltan por confirmar, o "confirmada" si no falta ninguna. */
export function BotonConfirmaciones({ citas, onClick }: { citas: Paciente[]; onClick: () => void }) {
  if (!citas.length) return null;
  const pendientes = citas.filter((p) => !citaConfirmada(p)).length;
  if (!pendientes) {
    return (
      <button
        type="button"
        onClick={onClick}
        title="Todas las citas del próximo día hábil están confirmadas"
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 outline-none transition-colors hover:border-emerald-300 hover:bg-emerald-100 focus-visible:ring-2 focus-visible:ring-emerald-500/30 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-950/70"
      >
        <FiCheck size={14} aria-hidden="true" />
        Mañana confirmada
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title="Citas del próximo día hábil por confirmar"
      className="inline-flex h-9 items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-bold text-blue-800 outline-none transition-colors hover:border-blue-300 hover:bg-blue-100 focus-visible:ring-2 focus-visible:ring-blue-500/30 dark:border-blue-800/60 dark:bg-blue-950/40 dark:text-blue-200 dark:hover:bg-blue-950/70"
    >
      <FiPhone size={14} aria-hidden="true" />
      <span className="tabular-nums">{pendientes}</span> por confirmar
    </button>
  );
}

function FilaConfirmacion({
  paciente,
  puedeGestionar,
  ocupado,
  onConfirmo,
  onNoContesta,
  onReagendar,
  onFicha,
}: {
  paciente: Paciente;
  puedeGestionar: boolean;
  ocupado: boolean;
  onConfirmo: () => void;
  onNoContesta: () => void;
  onReagendar: () => void;
  onFicha: () => void;
}) {
  const confirmada = citaConfirmada(paciente);
  const intento = intentoSinConfirmar(paciente);
  const telefono = paciente.telefono || paciente.telefono_recados;
  return (
    <li className="min-w-0 px-5 py-3">
      <Identidad paciente={paciente} cuando={hora(paciente.proxima_atencion!)} onFicha={onFicha} />
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold">
        {telefono ? (
          <a href={`tel:${telefono.replace(/\s/g, "")}`} className="inline-flex items-center gap-1 tabular-nums text-blue-700 hover:underline dark:text-blue-300">
            <FiPhone size={12} aria-hidden="true" />
            {telefono}
          </a>
        ) : (
          <span className="text-red-700 dark:text-red-300">Sin teléfono registrado</span>
        )}
        {confirmada ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
            <FiCheck size={11} aria-hidden="true" />
            Confirmó {fechaCorta(paciente.ultimo_llamado!.fecha)}
          </span>
        ) : intento ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-200">
            <FiPhoneMissed size={11} aria-hidden="true" />
            {intento.resultado === "NO_CONTESTA" || intento.resultado === "OTRO" ? "No contestó" : intento.resultado_label} {fechaCorta(intento.fecha)}
          </span>
        ) : null}
      </div>
      {puedeGestionar && !confirmada && (
        <div className="mt-2 flex items-center gap-1.5">
          <button type="button" disabled={ocupado} onClick={onConfirmo} className={botonPrimario}>
            <FiCheckCircle size={13} aria-hidden="true" />
            Confirmó
          </button>
          <button type="button" disabled={ocupado} onClick={onNoContesta} className={botonAviso}>
            <FiPhoneMissed size={13} aria-hidden="true" />
            No contesta
          </button>
          <button type="button" disabled={ocupado} onClick={onReagendar} className={botonSecundario}>
            <FiRefreshCw size={13} aria-hidden="true" />
            Cambiar hora
          </button>
        </div>
      )}
    </li>
  );
}

export function PanelConfirmaciones({
  abierto,
  onClose,
  dia,
  citas,
  puedeGestionar,
  accionEnCurso,
  onConfirmo,
  onNoContesta,
  onReagendar,
  onFicha,
}: {
  abierto: boolean;
  onClose: () => void;
  dia: Date;
  citas: Paciente[];
  puedeGestionar: (p: Paciente) => boolean;
  accionEnCurso: string;
  onConfirmo: (p: Paciente) => void;
  onNoContesta: (p: Paciente) => void;
  onReagendar: (p: Paciente) => void;
  onFicha: (p: Paciente) => void;
}) {
  const pendientes = citas.filter((p) => !citaConfirmada(p));
  const confirmadas = citas.filter(citaConfirmada);
  const progreso = citas.length ? (confirmadas.length / citas.length) * 100 : 0;
  const nombreDia = capitalizarInicial(new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long" }).format(dia));

  const fila = (p: Paciente) => (
    <FilaConfirmacion
      key={p.id}
      paciente={p}
      puedeGestionar={puedeGestionar(p)}
      ocupado={accionEnCurso.endsWith(`-${p.id}`)}
      onConfirmo={() => onConfirmo(p)}
      onNoContesta={() => onNoContesta(p)}
      onReagendar={() => onReagendar(p)}
      onFicha={() => onFicha(p)}
    />
  );

  return (
    <PanelLateral
      abierto={abierto}
      onClose={onClose}
      etiqueta="Confirmaciones"
      colorEtiqueta="text-blue-700 dark:text-blue-300"
      titulo={nombreDia}
      descripcion="Llama para recordar la hora y evitar inasistencias. Lo que registres queda en el historial de llamados."
      extra={
        citas.length > 0 && (
          <div className="mt-3">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-ink-black-200">
              <span>
                <span className="font-bold tabular-nums text-slate-950 dark:text-white">{confirmadas.length}</span> de{" "}
                <span className="tabular-nums">{citas.length}</span> confirmadas
              </span>
              <span className="tabular-nums">{Math.round(progreso)}%</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10" aria-hidden="true">
              <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-500 ease-out" style={{ width: `${progreso}%` }} />
            </div>
          </div>
        )
      }
    >
      {citas.length === 0 ? (
        <Vacio titulo="Sin citas" detalle="No hay citas agendadas para el próximo día hábil." />
      ) : (
        <>
          {pendientes.length > 0 && (
            <section>
              <TituloGrupo total={pendientes.length}>Por confirmar</TituloGrupo>
              <ul className="divide-y divide-slate-100 dark:divide-white/5">{pendientes.map(fila)}</ul>
            </section>
          )}
          {confirmadas.length > 0 && (
            <section>
              <TituloGrupo total={confirmadas.length}>Confirmadas</TituloGrupo>
              <ul className="divide-y divide-slate-100 dark:divide-white/5">{confirmadas.map(fila)}</ul>
            </section>
          )}
        </>
      )}
    </PanelLateral>
  );
}
