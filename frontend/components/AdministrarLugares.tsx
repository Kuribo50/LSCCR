"use client";

// Ventana para mantener el catálogo de lugares de las actividades grupales:
// buscar, agregar, corregir y eliminar. Corregir un nombre también lo cambia en
// las actividades que lo usan; si el nombre corregido ya existe, los dos se unen.

import { useState } from "react";
import { Dialog, Modal, ModalOverlay } from "react-aria-components";
import { FiCheck, FiEdit2, FiMapPin, FiPlus, FiSearch, FiTrash2, FiX } from "react-icons/fi";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useToast } from "@/lib/toast-context";
import { normalizeSearchText } from "@/lib/utils";

export interface Lugar {
  id: number;
  nombre: string;
  usos?: number;
}

const actividades = (n = 0) => `${n} actividad${n !== 1 ? "es" : ""}`;

export default function AdministrarLugares({
  lugares,
  onCerrar,
  onCambio,
}: {
  lugares: Lugar[];
  onCerrar: () => void;
  onCambio: () => void;
}) {
  const { toast } = useToast();
  const [busqueda, setBusqueda] = useState("");
  const [nuevo, setNuevo] = useState("");
  const [editando, setEditando] = useState<{ id: number; nombre: string } | null>(null);
  const [aBorrar, setABorrar] = useState<Lugar | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const q = normalizeSearchText(busqueda);
  const visibles = q ? lugares.filter((l) => normalizeSearchText(l.nombre).includes(q)) : lugares;

  async function ejecutar(fn: () => Promise<void>, error: string) {
    setOcupado(true);
    try {
      await fn();
      onCambio();
    } catch (e) {
      toast.error(getErrorMessage(e, error));
    } finally {
      setOcupado(false);
    }
  }

  const agregar = () =>
    nuevo.trim() &&
    ejecutar(async () => {
      const l = await api.post<Lugar>("/lugares-actividad/", { nombre: nuevo });
      toast.success(`${l.nombre} agregado.`);
      setNuevo("");
    }, "No se pudo agregar el lugar.");

  const guardarEdicion = () =>
    editando?.nombre.trim() &&
    ejecutar(async () => {
      const r = await api.patch<Lugar & { actividades_actualizadas: number; unido: boolean }>(
        `/lugares-actividad/${editando.id}/`,
        { nombre: editando.nombre },
      );
      toast.success(
        `${r.unido ? `Unido con ${r.nombre}` : `Corregido a ${r.nombre}`}${r.actividades_actualizadas ? ` · ${actividades(r.actividades_actualizadas)}` : ""}.`,
      );
      setEditando(null);
    }, "No se pudo corregir el lugar.");

  const borrar = () =>
    aBorrar &&
    ejecutar(async () => {
      await api.delete(`/lugares-actividad/${aBorrar.id}/`);
      toast.success(`${aBorrar.nombre} eliminado.`);
      setABorrar(null);
    }, "No se pudo eliminar el lugar.");

  return (
    <ModalOverlay
      isOpen
      isDismissable={!ocupado}
      onOpenChange={(abierto) => !abierto && onCerrar()}
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/45 px-4 py-6 backdrop-blur-sm"
    >
      <Modal className="w-full max-w-lg">
        <Dialog
          aria-label="Administrar lugares"
          className="ccr-glass flex max-h-[80vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl outline-none dark:border-ink-black-600 dark:bg-ink-black-800"
        >
          <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-ink-black-700">
            <div>
              <h2 className="text-[16px] font-extrabold text-slate-950 dark:text-white">Lugares de actividades</h2>
              <p className="mt-0.5 text-[12px] font-medium text-slate-500 dark:text-ink-black-300">
                Corregir un lugar también lo cambia en las actividades que lo usan.
              </p>
            </div>
            <button
              type="button"
              onClick={onCerrar}
              aria-label="Cerrar"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-ink-black-700"
            >
              <FiX size={16} aria-hidden="true" />
            </button>
          </header>

          <div className="space-y-3 border-b border-slate-100 px-5 py-3 dark:border-ink-black-700">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                // Se abre dentro de otro formulario: el envío no debe llegar a ese formulario.
                e.stopPropagation();
                void agregar();
              }}
              className="flex gap-2"
            >
              <input
                value={nuevo}
                onChange={(e) => setNuevo(e.target.value)}
                placeholder="Nuevo lugar, ej: Sala multiuso"
                aria-label="Nuevo lugar"
                className="ccr-control-input min-w-0 flex-1 px-3"
              />
              <button type="submit" disabled={ocupado || !nuevo.trim()} className="ccr-control-button-primary disabled:opacity-50">
                <FiPlus size={14} aria-hidden="true" /> Agregar
              </button>
            </form>
            {lugares.length > 6 && (
              <div className="relative">
                <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={13} aria-hidden="true" />
                <input
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar lugar"
                  aria-label="Buscar lugar"
                  className="ccr-control-input w-full pl-8 pr-3"
                />
              </div>
            )}
          </div>

          <ul className="custom-scrollbar min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-ink-black-700">
            {visibles.length === 0 && (
              <li className="px-5 py-8 text-center text-[12px] font-medium text-slate-500">
                {lugares.length ? "Ningún lugar coincide." : "Aún no hay lugares. Agrega el primero arriba."}
              </li>
            )}
            {visibles.map((l) =>
              editando?.id === l.id ? (
                <li key={l.id} className="px-5 py-2.5">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      void guardarEdicion();
                    }}
                    className="flex gap-2"
                  >
                    <input
                      autoFocus
                      value={editando.nombre}
                      onChange={(e) => setEditando({ id: l.id, nombre: e.target.value })}
                      aria-label={`Corregir ${l.nombre}`}
                      className="ccr-control-input min-w-0 flex-1 px-3"
                    />
                    <button type="submit" disabled={ocupado} title="Guardar" className="ccr-control-button-primary disabled:opacity-50">
                      <FiCheck size={14} aria-hidden="true" />
                    </button>
                    <button type="button" onClick={() => setEditando(null)} title="Cancelar" className="ccr-control-button">
                      <FiX size={14} aria-hidden="true" />
                    </button>
                  </form>
                </li>
              ) : aBorrar?.id === l.id ? (
                <li key={l.id} className="flex flex-wrap items-center gap-2 bg-slate-50 px-5 py-2.5 dark:bg-ink-black-900/60">
                  <p className="min-w-0 flex-1 text-[12px] font-semibold text-slate-800 dark:text-ink-black-100">
                    ¿Eliminar <b>{l.nombre}</b>? Las actividades que lo usan conservan el texto.
                  </p>
                  <button type="button" onClick={() => setABorrar(null)} className="ccr-control-button h-8 px-3 text-[12px]">
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => void borrar()}
                    className="inline-flex h-8 items-center rounded-lg bg-slate-900 px-3 text-[12px] font-bold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-white dark:text-ink-black-900"
                  >
                    Eliminar
                  </button>
                </li>
              ) : (
                <li key={l.id} className="group flex items-center gap-3 px-5 py-2.5">
                  <FiMapPin size={13} className="shrink-0 text-slate-400" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-800 dark:text-ink-black-100">{l.nombre}</span>
                  <span className="shrink-0 text-[11px] tabular-nums text-slate-400">{actividades(l.usos)}</span>
                  <button
                    type="button"
                    onClick={() => setEditando({ id: l.id, nombre: l.nombre })}
                    aria-label={`Corregir ${l.nombre}`}
                    title="Corregir"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-ink-black-700"
                  >
                    <FiEdit2 size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setABorrar(l)}
                    aria-label={`Eliminar ${l.nombre}`}
                    title="Eliminar"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-ink-black-700"
                  >
                    <FiTrash2 size={13} aria-hidden="true" />
                  </button>
                </li>
              ),
            )}
          </ul>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
