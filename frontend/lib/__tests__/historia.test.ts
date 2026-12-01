import { describe, it, expect } from "vitest";
import {
  agruparPorMes,
  diasEnEstadoAnterior,
  recorrido,
  resumenAsistencia,
  separarImportacion,
  resumenContactos,
  ultimosResultados,
  factoresNuevos,
  fechaLocalMs,
  filtrarHistoria,
  progresoIntentos,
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

describe("recorrido", () => {
  const ficha = { id: 1, fecha_derivacion: "2026-01-01", fecha_ingreso: null as string | null, fecha_egreso: null as string | null };
  const hoy = new Date("2026-01-11T00:00:00");

  it("va de la derivación a hoy y coloca cada hecho según su fecha", () => {
    const r = recorrido(
      [
        ev("CONTACTO", "2026-01-03T00:00:00", { resultado: "NO_CONTESTA" }),
        ev("AGENDA_ASISTIO", "2026-01-06T00:00:00"),
        ev("INASISTENCIA", "2026-01-09T00:00:00"),
      ],
      { ...ficha, fecha_ingreso: "2026-01-06" },
      hoy,
    );
    expect(r.ingresoPos).toBeCloseTo(0.5);
    expect(r.hitos.map((h) => [h.tipo, Math.round(h.pos * 100) / 100])).toEqual([
      ["llamado_no", 0.2],
      ["cita_ok", 0.5],
      ["falta", 0.8],
    ]);
  });
  it("llamado confirmado y falta de agenda tienen su propio tipo", () => {
    const r = recorrido(
      [ev("CONTACTO", "2026-01-02T00:00:00", { resultado: "CONTESTA_CONFIRMADO" }), ev("AGENDA_NO_ASISTIO", "2026-01-04T00:00:00")],
      ficha,
      hoy,
    );
    expect(r.hitos.map((h) => h.tipo)).toEqual(["llamado_ok", "falta"]);
  });
  it("si ya egresó, el recorrido termina en el egreso", () => {
    const r = recorrido([ev("CONTACTO", "2026-01-05T00:00:00", { resultado: "NO_CONTESTA" })], { ...ficha, fecha_egreso: "2026-01-06" }, hoy);
    expect(r.fin).toBe(new Date("2026-01-06T00:00:00").getTime());
    expect(r.hitos[0].pos).toBeCloseTo(0.8);
  });
  it("solo cuenta los hechos de la derivación pedida y omite estados y notas", () => {
    const r = recorrido(
      [ev("CONTACTO", "2026-01-05T00:00:00", { paciente_id: 2 }), ev("CAMBIO_ESTADO", "2026-01-05T00:00:00"), ev("NOTA", "2026-01-05T00:00:00")],
      ficha,
      hoy,
    );
    expect(r.hitos).toEqual([]);
  });
  it("con la derivación hoy mismo no divide por cero", () => {
    const r = recorrido([], { ...ficha, fecha_derivacion: "2026-01-11" }, hoy);
    expect(r.ingresoPos).toBeNull();
    expect(Number.isFinite(r.fin - r.inicio)).toBe(true);
  });
});

describe("progresoIntentos", () => {
  it("sin umbral no hay progreso", () =>
    expect(progresoIntentos({ intentos_estado: 2, intentos_umbral: null })).toBeNull());
  it("lejos del umbral es ok", () =>
    expect(progresoIntentos({ intentos_estado: 1, intentos_umbral: 4 })).toEqual({ intentos: 1, umbral: 4, restantes: 3, nivel: "ok" }));
  it("a un intento del umbral es aviso", () =>
    expect(progresoIntentos({ intentos_estado: 2, intentos_umbral: 3 })).toEqual({ intentos: 2, umbral: 3, restantes: 1, nivel: "aviso" }));
  it("en el umbral es límite", () =>
    expect(progresoIntentos({ intentos_estado: 3, intentos_umbral: 3 })).toMatchObject({ restantes: 0, nivel: "limite" }));
  it("intentos ausentes cuentan como cero", () =>
    expect(progresoIntentos({ intentos_umbral: 3 })).toMatchObject({ intentos: 0, restantes: 3, nivel: "ok" }));
});

describe("fechaLocalMs", () => {
  it("una fecha sin hora es la medianoche local, no UTC", () =>
    expect(fechaLocalMs("2026-10-27")).toBe(new Date("2026-10-27T00:00:00").getTime()));
  it("una fecha con hora se respeta", () =>
    expect(fechaLocalMs("2026-10-27T15:30:00")).toBe(new Date("2026-10-27T15:30:00").getTime()));
});

describe("factoresNuevos", () => {
  it("quita los factores que repiten datos ya visibles en la ficha", () => {
    expect(
      factoresNuevos(["1 inasistencia sin justificar", "2 meses en espera", "244 días en lista", "Sin teléfono", "3 intentos de contacto"]),
    ).toEqual(["Sin teléfono", "3 intentos de contacto"]);
  });
  it("con varias faltas también las quita", () =>
    expect(factoresNuevos(["3 inasistencias sin justificar"])).toEqual([]));
  it("sin factores no hay nada que mostrar", () => expect(factoresNuevos([])).toEqual([]));
});

describe("separarImportacion", () => {
  it("separa los hechos de importación sin perder el orden de cada grupo", () => {
    const a = ev("CAMBIO_ESTADO", "2026-11-03T00:00:00", { id: 1, importacion: true });
    const b = ev("CONTACTO", "2026-11-02T00:00:00", { id: 2 });
    const c = ev("NOTA", "2026-11-01T00:00:00", { id: 3, importacion: true });
    const d = ev("INASISTENCIA", "2026-10-30T00:00:00", { id: 4, importacion: false });
    expect(separarImportacion([a, b, c, d])).toEqual({ propios: [b, d], importacion: [a, c] });
  });
});
