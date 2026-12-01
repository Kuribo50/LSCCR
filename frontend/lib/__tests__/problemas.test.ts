import { describe, it, expect } from "vitest";
import { ETIQUETA_ESTADO_PROBLEMA, accionesDisponibles, contarPorTomar } from "../problemas";
import { puedeConfirmarProblema, puedeCerrarProblema, puedeTomarProblema } from "../roles";
import type { EstadoProblema, ProblemaPaciente, Rol } from "../types";

const kine = { id: 1, rol: "KINE" as Rol, es_encargado: false };
const otroKine = { id: 2, rol: "KINE" as Rol, es_encargado: false };
const encargado = { id: 3, rol: "KINE" as Rol, es_encargado: true };
const admin = { id: 4, rol: "ADMIN" as Rol };
const medico = { id: 5, rol: "MEDICO" as Rol };

function problema(estado: EstadoProblema, kineAsignado: number | null = null): ProblemaPaciente {
  return { id: 10, paciente: 1, estado, kine_asignado: kineAsignado } as ProblemaPaciente;
}

describe("permisos de problemas (replican permissions.py)", () => {
  it("confirmar y descartar: KINE o ADMIN, nunca el médico", () => {
    expect([kine, encargado, admin, medico].map(puedeConfirmarProblema)).toEqual([true, true, true, false]);
  });

  it("tomar: solo KINE, igual que asignar", () => {
    expect([kine, encargado, admin, medico].map(puedeTomarProblema)).toEqual([true, true, false, false]);
  });

  it("cerrar: el responsable, un encargado o el administrador", () => {
    const enAtencion = problema("EN_ATENCION", kine.id);
    expect(puedeCerrarProblema(kine, enAtencion)).toBe(true);
    expect(puedeCerrarProblema(otroKine, enAtencion)).toBe(false);
    expect(puedeCerrarProblema(encargado, enAtencion)).toBe(true);
    expect(puedeCerrarProblema(admin, enAtencion)).toBe(true);
    expect(puedeCerrarProblema(medico, enAtencion)).toBe(false);
  });
});

describe("accionesDisponibles", () => {
  it("por confirmar: confirmar y descartar para quien puede", () => {
    const p = problema("POR_CONFIRMAR");
    expect(accionesDisponibles(p, kine)).toEqual(["confirmar", "descartar"]);
    expect(accionesDisponibles(p, admin)).toEqual(["confirmar", "descartar"]);
    expect(accionesDisponibles(p, medico)).toEqual([]);
  });

  it("por tomar: el kine puede tomar y descartar; el administrador solo descartar", () => {
    const p = problema("POR_TOMAR");
    expect(accionesDisponibles(p, kine)).toEqual(["tomar", "descartar"]);
    expect(accionesDisponibles(p, admin)).toEqual(["descartar"]);
    expect(accionesDisponibles(p, medico)).toEqual([]);
  });

  it("en atención: solo cierra quien corresponde", () => {
    const p = problema("EN_ATENCION", kine.id);
    expect(accionesDisponibles(p, kine)).toEqual(["cerrar"]);
    expect(accionesDisponibles(p, otroKine)).toEqual([]);
    expect(accionesDisponibles(p, encargado)).toEqual(["cerrar"]);
  });

  it("cerrado: ninguna acción", () => {
    expect(accionesDisponibles(problema("CERRADO"), admin)).toEqual([]);
  });
});

describe("contarPorTomar y etiquetas", () => {
  it("cuenta solo los por tomar", () => {
    const lista = [problema("POR_TOMAR"), problema("POR_CONFIRMAR"), problema("POR_TOMAR"), problema("CERRADO")];
    expect(contarPorTomar(lista)).toBe(2);
    expect(contarPorTomar([])).toBe(0);
  });

  it("etiquetas en español", () => {
    expect(ETIQUETA_ESTADO_PROBLEMA).toEqual({
      POR_CONFIRMAR: "Por confirmar",
      POR_TOMAR: "Por tomar",
      EN_ATENCION: "En atención",
      CERRADO: "Cerrado",
    });
  });
});

describe("accionesDisponibles acepta un objeto mínimo", () => {
  it("basta con estado y responsable", () => {
    expect(accionesDisponibles({ estado: "POR_TOMAR", kine_asignado: null }, kine)).toEqual(["tomar", "descartar"]);
  });
});
