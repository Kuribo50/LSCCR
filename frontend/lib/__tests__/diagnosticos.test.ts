import { describe, it, expect } from "vitest";
import { ETIQUETA_TIPO_INGRESO, accionesDeLinea, fechaDDMMAAAA, resumenFechas, versionDiagnosticos } from "../diagnosticos";
import type { LineaDiagnostico, Rol } from "../types";

const kine = { id: 1, rol: "KINE" as Rol, es_encargado: false };
const admin = { id: 4, rol: "ADMIN" as Rol };

function linea(extra: Partial<LineaDiagnostico> = {}): LineaDiagnostico {
  return {
    tipo: "INGRESO",
    diagnostico: [{ texto: "GONARTROSIS", categoria: "OA_MENOS65", categoria_label: "Artrosis", a_revisar: false }],
    categoria: "OA_MENOS65",
    categoria_label: "OA menor 65",
    fecha_derivacion: "2026-02-05",
    fecha_ingreso: null,
    fecha_egreso: null,
    ingreso: false,
    responsable: "",
    responsable_id: null,
    vigente: true,
    estado: "PENDIENTE",
    estado_label: "Pendiente",
    notas_cierre: "",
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
    const l = linea({ fecha_ingreso: "2026-11-17", fecha_egreso: "2027-03-10", ingreso: true, vigente: false, estado: "ALTA_MEDICA" });
    expect(resumenFechas(l)).toBe("Derivado 05-02-2026 · Ingresado 17-11-2026 · Egresado 10-03-2027");
  });

  it("un problema por tomar aún no ingresó", () => {
    const l = linea({ tipo: "OTRA_DERIVACION", fecha_derivacion: "2026-11-10", estado: "POR_TOMAR", problema_id: 3 });
    expect(resumenFechas(l)).toBe("Derivado 10-11-2026 · sin ingresar");
  });

  it("en atención sin fecha de ingreso dice sin dato, no inventa", () => {
    expect(resumenFechas(linea({ estado: "EN_ATENCION", ingreso: true }))).toBe("Derivado 05-02-2026 · Ingresado sin dato");
  });

  it("sin fecha de derivación", () => {
    expect(resumenFechas(linea({ fecha_derivacion: null }))).toBe("Derivado sin dato · sin ingresar");
  });

  it("un ciclo cerrado que nunca ingresó dice sin ingresar, no ingresado sin dato", () => {
    const l = linea({ estado: "EGRESO_ADMINISTRATIVO", fecha_egreso: "2026-06-01", vigente: false });
    expect(resumenFechas(l)).toBe("Derivado 05-02-2026 · sin ingresar · Egresado 01-06-2026");
  });

  it("un problema descartado sin tomar dice Descartado", () => {
    const l = linea({
      tipo: "OTRA_DERIVACION", problema_id: 3, estado: "CERRADO", fecha_egreso: "2026-12-05", vigente: false,
    });
    expect(resumenFechas(l)).toBe("Derivado 05-02-2026 · sin ingresar · Descartado 05-12-2026");
  });

  it("un problema atendido y cerrado dice Egresado", () => {
    const l = linea({
      tipo: "OTRA_DERIVACION", problema_id: 3, estado: "CERRADO", ingreso: true,
      fecha_ingreso: "2026-11-20", fecha_egreso: "2026-12-05", vigente: false,
    });
    expect(resumenFechas(l)).toBe("Derivado 05-02-2026 · Ingresado 20-11-2026 · Egresado 05-12-2026");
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

describe("versionDiagnosticos", () => {
  const base = { estado: "PENDIENTE", fecha_cambio_estado: null, diagnostico: "LUMBAGO", kine_asignado: null, fecha_ingreso: null } as const;

  it("es igual para los mismos datos", () => {
    expect(versionDiagnosticos({ ...base })).toBe(versionDiagnosticos({ ...base }));
  });

  it("cambia cuando cambia el estado, el diagnóstico, el responsable o el ingreso", () => {
    const original = versionDiagnosticos({ ...base });
    expect(versionDiagnosticos({ ...base, estado: "ALTA_MEDICA" })).not.toBe(original);
    expect(versionDiagnosticos({ ...base, diagnostico: "HOMBRO DOLOROSO" })).not.toBe(original);
    expect(versionDiagnosticos({ ...base, kine_asignado: 7 })).not.toBe(original);
    expect(versionDiagnosticos({ ...base, fecha_ingreso: "2026-11-17" })).not.toBe(original);
    expect(versionDiagnosticos({ ...base, fecha_cambio_estado: "2026-11-17T10:00:00Z" })).not.toBe(original);
  });
});
