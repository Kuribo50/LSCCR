import { describe, it, expect } from "vitest";
import {
  citaConfirmada,
  citasEnChoque,
  citasSinCerrar,
  intentoSinConfirmar,
  siguienteDiaHabil,
  siguienteHoraLibre,
} from "../agenda";
import type { LlamadoPaciente, Paciente } from "../types";

function paciente(id: number, cita: string | null, llamado?: Partial<LlamadoPaciente>): Paciente {
  return {
    id,
    proxima_atencion: cita,
    ultimo_llamado: llamado ? ({ id: 1, paciente: id, resultado: "CONTESTA_CONFIRMADO", ...llamado } as LlamadoPaciente) : null,
  } as Paciente;
}

const min = (h: number, m = 0) => h * 60 + m;

describe("citas sin cerrar", () => {
  it("solo las que ya pasaron, de la más antigua a la más reciente", () => {
    const ahora = new Date("2026-11-30T12:00:00");
    const lista = citasSinCerrar(
      [
        paciente(1, "2026-11-30T11:30:00"),
        paciente(2, "2026-11-30T12:30:00"),
        paciente(3, "2026-11-27T09:00:00"),
        paciente(4, null),
      ],
      ahora,
    );
    expect(lista.map((p) => p.id)).toEqual([3, 1]);
  });
});

describe("siguiente día hábil", () => {
  it("de lunes a martes", () => {
    expect(siguienteDiaHabil(new Date("2026-11-30T10:00:00")).getDate()).toBe(1);
  });
  it("de viernes salta al lunes", () => {
    const d = siguienteDiaHabil(new Date("2026-12-04T10:00:00"));
    expect(d.getDay()).toBe(1);
    expect(d.getDate()).toBe(7);
  });
});

describe("confirmación de cita", () => {
  it("cuenta un 'contesta y confirma' de los días previos", () => {
    expect(citaConfirmada(paciente(1, "2026-12-01T10:00:00", { fecha: "2026-11-30T09:00:00" }))).toBe(true);
  });
  it("no cuenta una confirmación vieja ni otro resultado", () => {
    expect(citaConfirmada(paciente(1, "2026-12-01T10:00:00", { fecha: "2026-10-01T09:00:00" }))).toBe(false);
    expect(
      citaConfirmada(paciente(1, "2026-12-01T10:00:00", { fecha: "2026-11-30T09:00:00", resultado: "NO_CONTESTA" })),
    ).toBe(false);
  });
  it("muestra el intento reciente sin éxito", () => {
    const p = paciente(1, "2026-12-01T10:00:00", { fecha: "2026-11-30T09:00:00", resultado: "NO_CONTESTA" });
    expect(intentoSinConfirmar(p)?.resultado).toBe("NO_CONTESTA");
  });
});

describe("choques y horas libres", () => {
  const ocupadas = [min(9), min(9, 30), min(10, 15)];

  it("detecta superposición dentro de media hora", () => {
    const p = paciente(9, null);
    expect(citasEnChoque(min(9, 15), [{ minuto: min(9), paciente: p }])).toHaveLength(1);
    expect(citasEnChoque(min(9, 30), [{ minuto: min(9), paciente: p }])).toHaveLength(0);
  });

  it("sugiere la primera hora libre sin superponerse", () => {
    expect(siguienteHoraLibre(min(9), ocupadas)).toBe(min(10, 45));
  });

  it("salta la colación y respeta el fin de jornada", () => {
    expect(siguienteHoraLibre(min(12, 45), [])).toBe(min(14));
    expect(siguienteHoraLibre(min(17, 45), [])).toBeNull();
  });
});
