import { describe, it, expect } from "vitest";
import { CATEGORIAS_SELECCIONABLES, ORDEN_CATEGORIAS, ordenarCategorias } from "../categorias";
import { CATEGORIA_LABELS } from "../types";

describe("categorías", () => {
  it("el orden es el de las hojas de la planilla", () => {
    expect(ORDEN_CATEGORIAS).toEqual([
      "AATT", "OA_MENOS65", "HOMBROS", "LUMBAGOS", "SDNT", "OTROS_NEUROS", "SDT",
      "NEURO_PRIORITARIOS", "DUPLA", "BORRADOR",
    ]);
  });

  it("Mayor o igual 65 ya no es una categoría seleccionable", () => {
    expect(CATEGORIAS_SELECCIONABLES).not.toContain("MAS65");
    expect(CATEGORIAS_SELECCIONABLES).toEqual(ORDEN_CATEGORIAS);
  });

  it("ordena según la planilla, sin repetir, y deja Mayor 65 y lo desconocido al final", () => {
    expect(ordenarCategorias(["SDT", "AATT", "MAS65", "LUMBAGOS", "SDT"])).toEqual(["AATT", "LUMBAGOS", "SDT", "MAS65"]);
  });

  it("no modifica la lista original", () => {
    const original = ["SDT", "AATT"];
    ordenarCategorias(original);
    expect(original).toEqual(["SDT", "AATT"]);
  });

  it("Artrosis y Neuro prioritarios tienen su etiqueta", () => {
    expect(CATEGORIA_LABELS.OA_MENOS65).toBe("Artrosis");
    expect(CATEGORIA_LABELS.NEURO_PRIORITARIOS).toBe("Neuro prioritarios");
  });

  it("toda categoría del orden tiene etiqueta", () => {
    for (const categoria of ORDEN_CATEGORIAS) expect(CATEGORIA_LABELS[categoria]).toBeTruthy();
  });
});
