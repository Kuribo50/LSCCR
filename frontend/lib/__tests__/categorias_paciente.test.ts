import { describe, it, expect } from "vitest";
import { categoriasDe, resumenCategorias, tieneCategoria } from "../categorias";
import type { Paciente } from "../types";

type P = Pick<Paciente, "categoria" | "categoria_label" | "categorias">;

const fila = (categoria: string, label: string, a_revisar = false) =>
  ({ categoria, categoria_label: label, origen: "DIAGNOSTICO", a_revisar }) as NonNullable<P["categorias"]>[number];

describe("categoriasDe", () => {
  it("usa las categorías del paciente, ordenadas como la planilla", () => {
    const p: P = {
      categoria: "LUMBAGOS",
      categorias: [fila("LUMBAGOS", "Lumbagos"), fila("OA_MENOS65", "Artrosis")],
    };
    expect(categoriasDe(p).map((c) => c.categoria)).toEqual(["OA_MENOS65", "LUMBAGOS"]);
  });

  it("sin filas cae a la categoría principal", () => {
    const p: P = { categoria: "HOMBROS", categoria_label: "Hombros" };
    expect(categoriasDe(p)).toEqual([
      { categoria: "HOMBROS", categoria_label: "Hombros", origen: "MANUAL", a_revisar: false },
    ]);
  });
});

describe("tieneCategoria", () => {
  const p: P = { categoria: "LUMBAGOS", categorias: [fila("LUMBAGOS", "Lumbagos"), fila("SDT", "SDT")] };
  it("acepta cualquiera de las categorías del paciente", () => {
    expect(tieneCategoria(p, ["SDT"])).toBe(true);
    expect(tieneCategoria(p, ["HOMBROS", "LUMBAGOS"])).toBe(true);
  });
  it("sin filtro todos pasan y sin coincidencia no", () => {
    expect(tieneCategoria(p, [])).toBe(true);
    expect(tieneCategoria(p, ["HOMBROS"])).toBe(false);
  });
});

describe("resumenCategorias", () => {
  it("muestra la categoría principal (no la primera de la planilla) y cuántas más", () => {
    const p: P = {
      categoria: "LUMBAGOS",
      categorias: [fila("OA_MENOS65", "Artrosis"), fila("LUMBAGOS", "Lumbagos"), fila("SDT", "SDT")],
    };
    expect(resumenCategorias(p)).toEqual({ principal: "Lumbagos", otras: 2, aRevisar: false });
  });
  it("avisa si alguna está por revisar", () => {
    const p: P = { categoria: "LUMBAGOS", categorias: [fila("LUMBAGOS", "Lumbagos", true)] };
    expect(resumenCategorias(p)).toEqual({ principal: "Lumbagos", otras: 0, aRevisar: true });
  });
});
