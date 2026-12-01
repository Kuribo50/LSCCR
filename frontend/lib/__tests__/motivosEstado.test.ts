import { describe, it, expect } from "vitest";
import { motivosSugeridos } from "../motivosEstado";
import type { Estado } from "../types";

describe("motivosSugeridos", () => {
  const cierres: Estado[] = ["ABANDONO", "ALTA_MEDICA", "EGRESO_VOLUNTARIO", "EGRESO_ADMINISTRATIVO", "DERIVADO"];

  it.each(cierres)("el cierre %s ofrece al menos un motivo", (estado) => {
    expect(motivosSugeridos(estado).length).toBeGreaterThan(0);
  });

  it("rescate ofrece motivos de contactabilidad", () => {
    expect(motivosSugeridos("RESCATE").length).toBeGreaterThan(0);
  });

  it("ingresar no necesita motivos: la nota es opcional", () => {
    expect(motivosSugeridos("INGRESADO")).toEqual([]);
  });

  it("ningún motivo está vacío ni repetido dentro de un estado", () => {
    for (const estado of [...cierres, "RESCATE", "PENDIENTE"] as Estado[]) {
      const motivos = motivosSugeridos(estado);
      expect(motivos.every((m) => m.trim().length > 0)).toBe(true);
      expect(new Set(motivos).size).toBe(motivos.length);
    }
  });
});
