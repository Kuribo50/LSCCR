import { describe, it, expect } from "vitest";
import { ETIQUETA_TIPO_INGRESO, accionesDeLinea, fechaDDMMAAAA, resumenFechas } from "../diagnosticos";
import type { LineaDiagnostico, Rol } from "../types";

const kine = { id: 1, rol: "KINE" as Rol, es_encargado: false };
const admin = { id: 4, rol: "ADMIN" as Rol };

function linea(extra: Partial<LineaDiagnostico> = {}): LineaDiagnostico {
  return {
    tipo: "INGRESO",
    diagnostico: ["GONARTROSIS"],
    categoria: "OA_MENOS65",
    categoria_label: "OA menor 65",
    fecha_derivacion: "2026-02-05",
    fecha_ingreso: null,
    fecha_egreso: null,
    responsable: "",
    responsable_id: null,
    vigente: true,
    estado: "PENDIENTE",
    estado_label: "Pendiente",
    problema_id: null,
    ...extra,
  };
}

describe("fechaDDMMAAAA", () => {
  it("pasa de ISO a DD-MM-AAAA", () => {
    expect(fechaDDMMAAAA("2026-02-05")).toBe("05-02-2026");
  });

  it("sin fecha devuelve null", () => {
    expect(fechaDDMMAAAA(null)).toBeNull();
    expect(fechaDDMMAAAA(undefined)).toBeNull();
    expect(fechaDDMMAAAA("")).toBeNull();
  });
});

describe("ETIQUETA_TIPO_INGRESO", () => {
  it("etiquetas en español", () => {
    expect(ETIQUETA_TIPO_INGRESO).toEqual({
      INGRESO: "Ingreso",
      REINGRESO: "Reingreso",
      OTRA_DERIVACION: "Otra derivación",
    });
  });
});

describe("resumenFechas", () => {
  it("ingreso con las tres fechas", () => {
    const l = linea({ fecha_ingreso: "2026-11-17", fecha_egreso: "2027-03-10", vigente: false, estado: "ALTA_MEDICA" });
    expect(resumenFechas(l)).toBe("Derivado 05-02-2026 · Ingresado 17-11-2026 · Egresado 10-03-2027");
  });

  it("un problema por tomar aún no ingresó", () => {
    const l = linea({ tipo: "OTRA_DERIVACION", fecha_derivacion: "2026-11-10", estado: "POR_TOMAR", problema_id: 3 });
    expect(resumenFechas(l)).toBe("Derivado 10-11-2026 · sin ingresar");
  });

  it("en atención sin fecha de ingreso dice sin dato, no inventa", () => {
    expect(resumenFechas(linea({ estado: "EN_ATENCION" }))).toBe("Derivado 05-02-2026 · Ingresado sin dato");
  });

  it("sin fecha de derivación", () => {
    expect(resumenFechas(linea({ fecha_derivacion: null }))).toBe("Derivado sin dato · sin ingresar");
  });

  it("pendiente, rescate y por confirmar aún no ingresaron", () => {
    for (const estado of ["PENDIENTE", "RESCATE", "POR_CONFIRMAR", "POR_TOMAR"]) {
      expect(resumenFechas(linea({ estado }))).toContain("sin ingresar");
    }
  });
});

describe("accionesDeLinea", () => {
  it("una línea sin problema asociado no tiene acciones", () => {
    expect(accionesDeLinea(linea(), kine)).toEqual([]);
  });

  it("un problema cerrado no tiene acciones", () => {
    const cerrado = linea({ tipo: "OTRA_DERIVACION", problema_id: 3, estado: "CERRADO", vigente: false });
    expect(accionesDeLinea(cerrado, admin)).toEqual([]);
  });

  it("un problema por tomar: el kine puede tomar y descartar", () => {
    const l = linea({ tipo: "OTRA_DERIVACION", problema_id: 3, estado: "POR_TOMAR" });
    expect(accionesDeLinea(l, kine)).toEqual(["tomar", "descartar"]);
    expect(accionesDeLinea(l, admin)).toEqual(["descartar"]);
  });

  it("en atención solo cierra su responsable", () => {
    const l = linea({ tipo: "OTRA_DERIVACION", problema_id: 3, estado: "EN_ATENCION", responsable_id: 1 });
    expect(accionesDeLinea(l, kine)).toEqual(["cerrar"]);
    expect(accionesDeLinea(l, { id: 2, rol: "KINE" as Rol })).toEqual([]);
  });
});
