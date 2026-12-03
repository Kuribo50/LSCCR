"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { FiChevronDown, FiChevronUp, FiLayers } from "react-icons/fi";
import { api } from "@/lib/api";
import { botonPrimario } from "@/lib/botones";
import { getErrorMessage } from "@/lib/errors";
import { contarPorTomar } from "@/lib/problemas";
import { puedeTomarProblema } from "@/lib/roles";
import { unwrapResults } from "@/lib/swr";
import { useToast } from "@/lib/toast-context";
import { useCargaAlMontar } from "@/lib/useCargaAlMontar";
import type { PaginatedResponse, ProblemaPaciente, Usuario } from "@/lib/types";

function fechaDDMMAAAA(iso: string) {
  const [a, m, d] = iso.split("-");
  return a && m && d ? `${d}/${m}/${a}` : iso;
}

/** Problemas adicionales ya confirmados que esperan a un kine, para la lista de espera. */
export default function ProblemasPorTomar({ usuario }: { usuario: Usuario }) {
  const { success: toastSuccess, error: toastError } = useToast();
  const [items, setItems] = useState<ProblemaPaciente[]>([]);
  const [abierto, setAbierto] = useState(true);
  const [tomando, setTomando] = useState<number | null>(null);
  const puedeTomar = puedeTomarProblema(usuario);

  const traer = useCallback(async () => {
    try {
      const datos = await api.get<ProblemaPaciente[] | PaginatedResponse<ProblemaPaciente>>(
        "/problemas-paciente/?estado=POR_TOMAR",
      );
      setItems(unwrapResults(datos));
    } catch (e) {
      toastError(getErrorMessage(e, "No se pudieron cargar los diagnósticos por tomar."));
    }
  }, [toastError]);

  useCargaAlMontar(traer);

  const tomar = async (problema: ProblemaPaciente) => {
    setTomando(problema.id);
    try {
      await api.post(`/problemas-paciente/${problema.id}/tomar/`);
      toastSuccess(`Tomaste el problema de ${problema.paciente_nombre}.`);
      await traer();
    } catch (e) {
      toastError(getErrorMessage(e, "No se pudo tomar el problema."));
      await traer();
    } finally {
      setTomando(null);
    }
  };

  const cantidad = contarPorTomar(items);
  if (cantidad === 0) return null;

  return (
    <section className="shrink-0 border-b border-slate-200 bg-blue-50/40 px-5 py-2.5 dark:border-ink-black-600 dark:bg-blue-500/5">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
        className="flex w-full items-center gap-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30"
      >
        <FiLayers size={14} className="text-blue-600 dark:text-blue-300" aria-hidden="true" />
        <span className="text-[13px] font-extrabold text-slate-900 dark:text-ink-black-50">Diagnósticos por tomar</span>
        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-700 dark:bg-blue-500/20 dark:text-blue-100">
          {cantidad}
        </span>
        <span className="ml-auto text-slate-500 dark:text-ink-black-300">
          {abierto ? <FiChevronUp size={15} aria-hidden="true" /> : <FiChevronDown size={15} aria-hidden="true" />}
        </span>
      </button>

      {abierto && (
        <div className="mt-2 max-h-44 overflow-y-auto">
          <table className="w-full text-left text-[12px]">
            <thead className="text-[11px] uppercase text-slate-500 dark:text-ink-black-300">
              <tr>
                <th className="py-1 pr-3 font-semibold">Paciente</th>
                <th className="py-1 pr-3 font-semibold">Diagnóstico</th>
                <th className="py-1 pr-3 font-semibold">Categoría</th>
                <th className="py-1 pr-3 font-semibold">Derivado</th>
                <th className="py-1 pr-3 text-right font-semibold">Días</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-ink-black-700">
              {items.map((p) => (
                <tr key={p.id}>
                  <td className="py-1.5 pr-3">
                    <Link
                      href={`/paciente/${p.paciente_rut}`}
                      className="font-semibold text-blue-700 hover:underline dark:text-blue-300"
                    >
                      {p.paciente_nombre}
                    </Link>
                  </td>
                  <td className="py-1.5 pr-3 text-slate-800 dark:text-ink-black-100">{p.diagnostico}</td>
                  <td className="py-1.5 pr-3 text-slate-600 dark:text-ink-black-200">{p.categoria_label}</td>
                  <td className="py-1.5 pr-3 tabular-nums text-slate-600 dark:text-ink-black-200">
                    {fechaDDMMAAAA(p.fecha_derivacion)}
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums text-slate-600 dark:text-ink-black-200">
                    {p.dias_espera}
                  </td>
                  <td className="py-1.5 text-right">
                    {puedeTomar && (
                      <button
                        type="button"
                        disabled={tomando === p.id}
                        onClick={() => void tomar(p)}
                        className={botonPrimario}
                      >
                        {tomando === p.id ? "Tomando…" : "Tomar"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
