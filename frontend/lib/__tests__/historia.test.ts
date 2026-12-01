import { describe, it, expect } from "vitest";
import {
  actividadPorMes,
  agruparPorMes,
  diasEnEstadoAnterior,
  diasPorEstado,
  resumenAsistencia,
  resumenContactos,
  ultimosResultados,
  filtrarHistoria,
  puedeAgendarDerivacion,
  puedeJustificar,
  puedeLlamarDeNuevo,
  resumenCabecera,
  type EventoHistoria,
} from "../historia";
import type { Paciente } from "../types";

function ev(tipo: string, fecha: string, extra: Partial<EventoHistoria> = {}): EventoHistoria {
  return {
    tipo,
    id: 1,
    fecha,
    paciente_id: 1,
    id_ccr: "CCR-1",
    usuario_nombre: null,
    titulo: tipo,
    descripcion: "",
    observacion: "",
    ...extra,
  };
}

describe("filtrarHistoria", () => {
  const eventos = [
    ev("CONTACTO", "2026-11-05T10:00:00Z"),
    ev("INASISTENCIA", "2026-11-04T10:00:00Z"),
    ev("AGENDA_NO_ASISTIO", "2026-11-03T10:00:00Z"),
    ev("AGENDA_ASISTIO", "2026-11-02T10:00:00Z"),
    ev("ACTIVIDAD_GRUPAL", "2026-11-01T10:00:00Z"),
    ev("CAMBIO_ESTADO", "2026-10-30T10:00:00Z"),
    ev("NOTA", "2026-10-29T10:00:00Z"),
  ];
  const tipos = (f: Parameters<typeof filtrarHistoria>[1]) => filtrarHistoria(eventos, f).map((e) => e.tipo);

  it("TODO devuelve todo", () => expect(tipos("TODO")).toHaveLength(7));
  it("LLAMADOS solo contactos", () => expect(tipos("LLAMADOS")).toEqual(["CONTACTO"]));
  it("FALTAS incluye inasistencias y faltas de agenda", () =>
    expect(tipos("FALTAS")).toEqual(["INASISTENCIA", "AGENDA_NO_ASISTIO"]));
  it("AGENDA incluye agenda y actividades grupales", () =>
    expect(tipos("AGENDA")).toEqual(["AGENDA_NO_ASISTIO", "AGENDA_ASISTIO", "ACTIVIDAD_GRUPAL"]));
  it("ESTADOS solo cambios de estado", () => expect(tipos("ESTADOS")).toEqual(["CAMBIO_ESTADO"]));
  it("NOTAS solo notas", () => expect(tipos("NOTAS")).toEqual(["NOTA"]));
});

describe("agruparPorMes", () => {
  it("agrupa por mes en orden descendente con etiqueta en español", () => {
    const grupos = agruparPorMes([
      ev("CONTACTO", "2026-11-20T12:00:00"),
      ev("CONTACTO", "2026-11-02T12:00:00"),
      ev("CONTACTO", "2026-10-15T12:00:00"),
    ]);
    expect(grupos.map((g) => g.clave)).toEqual(["2026-11", "2026-10"]);
    expect(grupos[0].etiqueta).toBe("Noviembre 2026");
    expect(grupos[0].eventos).toHaveLength(2);
  });

  it("lista vacía no da grupos", () => expect(agruparPorMes([])).toEqual([]));
});

describe("puedeJustificar", () => {
  it("no si ya está justificada", () =>
    expect(puedeJustificar(ev("INASISTENCIA", "2026-11-01T00:00:00", { justificada: true }))).toBe(false));
  it("sí para una inasistencia sin justificar", () =>
    expect(puedeJustificar(ev("INASISTENCIA", "2026-11-01T00:00:00", { justificada: false }))).toBe(true));
  it("sí para una falta de agenda con inasistencia", () =>
    expect(
      puedeJustificar(ev("AGENDA_NO_ASISTIO", "2026-11-01T00:00:00", { inasistencia_id: 7, justificada: false })),
    ).toBe(true));
  it("no para una falta de agenda sin inasistencia", () =>
    expect(puedeJustificar(ev("AGENDA_NO_ASISTIO", "2026-11-01T00:00:00", { inasistencia_id: null }))).toBe(false));
});

describe("puedeLlamarDeNuevo", () => {
  const sinRespuesta = ev("CONTACTO", "2026-11-01T00:00:00", { resultado: "NO_CONTESTA" });
  it("sí para el último sin respuesta de una derivación activa", () =>
    expect(puedeLlamarDeNuevo(sinRespuesta, true, "PENDIENTE")).toBe(true));
  it("también en rescate", () => expect(puedeLlamarDeNuevo(sinRespuesta, true, "RESCATE")).toBe(true));
  it("no si el paciente ya está ingresado: los llamados son de espera y rescate", () =>
    expect(puedeLlamarDeNuevo(sinRespuesta, true, "INGRESADO")).toBe(false));
  it("no si la derivación está cerrada", () =>
    expect(puedeLlamarDeNuevo(sinRespuesta, true, "ALTA_MEDICA")).toBe(false));
  it("no si fue confirmado", () =>
    expect(
      puedeLlamarDeNuevo(ev("CONTACTO", "2026-11-01T00:00:00", { resultado: "CONTESTA_CONFIRMADO" }), true, "PENDIENTE"),
    ).toBe(false));
  it("no si no es el último contacto", () =>
    expect(puedeLlamarDeNuevo(sinRespuesta, false, "PENDIENTE")).toBe(false));
  it("no para eventos que no son contactos", () =>
    expect(puedeLlamarDeNuevo(ev("NOTA", "2026-11-01T00:00:00"), true, "PENDIENTE")).toBe(false));
});

describe("resumenCabecera", () => {
  it("suma las faltas de todas las derivaciones y toma días y cita de la actual", () => {
    const actual = { dias_en_lista: 12, proxima_atencion: "2026-12-05T10:00:00", n_inasistencias: 1 } as Paciente;
    const vieja = { dias_en_lista: 300, proxima_atencion: null, n_inasistencias: 2 } as Paciente;
    expect(resumenCabecera(actual, [actual, vieja])).toEqual({
      diasEnLista: 12,
      faltasSinJustificar: 3,
      proximaCita: "2026-12-05T10:00:00",
    });
  });
});

describe("puedeAgendarDerivacion (replica PuedeProgramarAtencion)", () => {
  const derivacion = (extra: Partial<Paciente>) => ({ estado: "INGRESADO", kine_asignado: 5, ...extra }) as Paciente;
  it("el administrador agenda a cualquier paciente con responsable", () =>
    expect(puedeAgendarDerivacion({ id: 1, rol: "ADMIN" }, derivacion({}))).toBe(true));
  it("un profesional agenda a sus pacientes", () =>
    expect(puedeAgendarDerivacion({ id: 5, rol: "KINE" }, derivacion({}))).toBe(true));
  it("un profesional no agenda a pacientes de otro", () =>
    expect(puedeAgendarDerivacion({ id: 6, rol: "KINE" }, derivacion({}))).toBe(false));
  it("nadie agenda a un paciente sin responsable", () =>
    expect(puedeAgendarDerivacion({ id: 1, rol: "ADMIN" }, derivacion({ kine_asignado: null }))).toBe(false));
  it("no se agenda en estados cerrados", () =>
    expect(puedeAgendarDerivacion({ id: 1, rol: "ADMIN" }, derivacion({ estado: "ALTA_MEDICA" }))).toBe(false));
  it("el médico no agenda", () =>
    expect(puedeAgendarDerivacion({ id: 9, rol: "MEDICO" }, derivacion({}))).toBe(false));
});

describe("actividadPorMes", () => {
  const eventos = [
    ev("CONTACTO", "2026-11-20T12:00:00"),
    ev("INASISTENCIA", "2026-11-05T12:00:00"),
    ev("AGENDA_NO_ASISTIO", "2026-11-04T12:00:00"),
    ev("CAMBIO_ESTADO", "2026-10-10T12:00:00"),
    ev("NOTA", "2026-10-02T12:00:00"),
  ];
  it("cuenta por mes y por tipo, del mes más antiguo al más reciente", () => {
    expect(actividadPorMes(eventos)).toEqual([
      { mes: "oct 26", Llamados: 0, Faltas: 0, Agenda: 0, Estados: 1, Notas: 1 },
      { mes: "nov 26", Llamados: 1, Faltas: 2, Agenda: 1, Estados: 0, Notas: 0 },
    ]);
  });
  it("sin eventos no hay meses", () => expect(actividadPorMes([])).toEqual([]));
});

describe("resumenContactos", () => {
  it("separa confirmados de sin respuesta", () => {
    const r = resumenContactos([
      ev("CONTACTO", "2026-11-01T00:00:00", { resultado: "CONTESTA_CONFIRMADO" }),
      ev("CONTACTO", "2026-11-02T00:00:00", { resultado: "NO_CONTESTA" }),
      ev("CONTACTO", "2026-11-03T00:00:00", { resultado: "NO_CONTESTA" }),
      ev("NOTA", "2026-11-03T00:00:00"),
    ]);
    expect(r).toEqual({ confirmados: 1, sinRespuesta: 2 });
  });
});

describe("resumenAsistencia", () => {
  it("calcula el porcentaje de citas a las que asistió", () => {
    const r = resumenAsistencia([
      ev("AGENDA_ASISTIO", "2026-11-01T00:00:00"),
      ev("AGENDA_ASISTIO", "2026-11-02T00:00:00"),
      ev("AGENDA_ASISTIO", "2026-11-03T00:00:00"),
      ev("AGENDA_NO_ASISTIO", "2026-11-04T00:00:00"),
    ]);
    expect(r).toEqual({ asistio: 3, noAsistio: 1, porcentaje: 75 });
  });
  it("sin citas cerradas no hay porcentaje", () =>
    expect(resumenAsistencia([ev("CONTACTO", "2026-11-01T00:00:00")])).toEqual({ asistio: 0, noAsistio: 0, porcentaje: null }));
});

describe("diasEnEstadoAnterior", () => {
  it("días entre un cambio de estado y el anterior de la misma derivación", () => {
    const nuevo = ev("CAMBIO_ESTADO", "2026-11-11T00:00:00", { id: 2, paciente_id: 1 });
    const viejo = ev("CAMBIO_ESTADO", "2026-11-01T00:00:00", { id: 1, paciente_id: 1 });
    const otra = ev("CAMBIO_ESTADO", "2026-10-01T00:00:00", { id: 9, paciente_id: 2 });
    const r = diasEnEstadoAnterior([nuevo, viejo, otra]);
    expect(r["CAMBIO_ESTADO-2"]).toBe(10);
    expect(r["CAMBIO_ESTADO-1"]).toBeUndefined();
    expect(r["CAMBIO_ESTADO-9"]).toBeUndefined();
  });
});

describe("diasPorEstado", () => {
  const cambio = (id: number, fecha: string, nuevo: string, paciente_id = 1) =>
    ev("CAMBIO_ESTADO", fecha, { id, paciente_id, estado_nuevo: nuevo });

  it("suma los días en cada estado hasta hoy si el último sigue activo", () => {
    const r = diasPorEstado(
      [cambio(2, "2026-11-11T00:00:00", "INGRESADO"), cambio(1, "2026-11-01T00:00:00", "PENDIENTE")],
      1,
      new Date("2026-11-16T00:00:00"),
    );
    expect(r).toEqual([
      { estado: "PENDIENTE", dias: 10 },
      { estado: "INGRESADO", dias: 5 },
    ]);
  });
  it("un estado final cerrado no suma días y los de cero se omiten", () => {
    const r = diasPorEstado(
      [cambio(2, "2026-11-11T00:00:00", "ALTA_MEDICA"), cambio(1, "2026-11-01T00:00:00", "INGRESADO")],
      1,
      new Date("2026-12-31T00:00:00"),
    );
    expect(r).toEqual([{ estado: "INGRESADO", dias: 10 }]);
  });
  it("solo cuenta la derivación pedida", () => {
    const r = diasPorEstado([cambio(1, "2026-11-01T00:00:00", "PENDIENTE", 2)], 1, new Date("2026-11-16T00:00:00"));
    expect(r).toEqual([]);
  });
});

describe("ultimosResultados", () => {
  const citas = [
    ev("AGENDA_NO_ASISTIO", "2026-11-03T00:00:00"),
    ev("AGENDA_ASISTIO", "2026-11-02T00:00:00"),
    ev("AGENDA_REAGENDADO", "2026-11-02T10:00:00"),
    ev("AGENDA_ASISTIO", "2026-11-01T00:00:00"),
  ];
  it("citas: de la más antigua a la más reciente, solo asistió o no asistió", () => {
    expect(ultimosResultados(citas, "CITAS", 12).map((r) => r.ok)).toEqual([true, true, false]);
  });
  it("llamados: confirmado es ok, lo demás no", () => {
    const llamados = [
      ev("CONTACTO", "2026-11-02T00:00:00", { resultado: "NO_CONTESTA" }),
      ev("CONTACTO", "2026-11-01T00:00:00", { resultado: "CONTESTA_CONFIRMADO" }),
    ];
    expect(ultimosResultados(llamados, "LLAMADOS", 12).map((r) => r.ok)).toEqual([true, false]);
  });
  it("devuelve solo los n más recientes", () => {
    expect(ultimosResultados(citas, "CITAS", 2).map((r) => r.ok)).toEqual([true, false]);
  });
});
