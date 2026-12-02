import { CATEGORIA_LABELS, type Categoria, type CategoriaDePaciente, type Paciente } from "@/lib/types";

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

type CategoriasDePaciente = Pick<Paciente, "categoria" | "categoria_label" | "categorias">;

/** Categorías del paciente en el orden de la planilla; sin filas, su categoría principal. */
export function categoriasDe(paciente: CategoriasDePaciente): CategoriaDePaciente[] {
  const filas = paciente.categorias ?? [];
  if (filas.length === 0) {
    return [
      {
        categoria: paciente.categoria,
        categoria_label: paciente.categoria_label ?? CATEGORIA_LABELS[paciente.categoria] ?? paciente.categoria,
        origen: "MANUAL",
        a_revisar: false,
      },
    ];
  }
  const orden = ordenarCategorias(filas.map((f) => f.categoria));
  return orden.map((categoria) => filas.find((f) => f.categoria === categoria)!);
}

/** Si el paciente tiene alguna de las categorías elegidas; sin selección pasan todos. */
export function tieneCategoria(paciente: CategoriasDePaciente, elegidas: string[]): boolean {
  if (elegidas.length === 0) return true;
  return categoriasDe(paciente).some((c) => elegidas.includes(c.categoria));
}

/** Las categorías con la principal del paciente primero (la que se ve en el resto de la app). */
export function categoriasPrincipalPrimero(paciente: CategoriasDePaciente): CategoriaDePaciente[] {
  const todas = categoriasDe(paciente);
  const principal = todas.find((c) => c.categoria === paciente.categoria);
  return principal ? [principal, ...todas.filter((c) => c !== principal)] : todas;
}

/** Para una celda compacta: la categoría principal, cuántas más tiene y si alguna está por revisar. */
export function resumenCategorias(paciente: CategoriasDePaciente): { principal: string; otras: number; aRevisar: boolean } {
  const categorias = categoriasPrincipalPrimero(paciente);
  return {
    principal: categorias[0].categoria_label,
    otras: categorias.length - 1,
    aRevisar: categorias.some((c) => c.a_revisar),
  };
}
