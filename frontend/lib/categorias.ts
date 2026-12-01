import type { Categoria } from "@/lib/types";

/** Orden de las categorías: el de las hojas de la planilla del equipo. "Mayor 65" ya no es una categoría. */
export const ORDEN_CATEGORIAS: Categoria[] = [
  "AATT",
  "OA_MENOS65",
  "HOMBROS",
  "LUMBAGOS",
  "SDNT",
  "OTROS_NEUROS",
  "SDT",
  "NEURO_PRIORITARIOS",
  "DUPLA",
  "BORRADOR",
];

/** Las que se ofrecen al crear o editar un paciente (sin "Mayor 65", que es un dato de edad). */
export const CATEGORIAS_SELECCIONABLES: Categoria[] = [...ORDEN_CATEGORIAS];

/** Copia ordenada y sin repetidas: primero las del orden de la planilla, al final "Mayor 65" y lo desconocido. */
export function ordenarCategorias<T extends string>(categorias: T[]): T[] {
  const posicion = (categoria: string) => {
    const indice = ORDEN_CATEGORIAS.indexOf(categoria as Categoria);
    return indice === -1 ? ORDEN_CATEGORIAS.length : indice;
  };
  return [...new Set(categorias)].sort((a, b) => posicion(a) - posicion(b));
}
