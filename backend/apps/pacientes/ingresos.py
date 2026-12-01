"""Líneas de ingreso, reingreso y otra derivación de un paciente, para la tarjeta de diagnósticos.

`construir_ingresos` no hace consultas: recibe los objetos ya cargados y solo lee
atributos. Los ciclos de ingreso se reconstruyen del historial de cambios de estado
(`MovimientoPaciente`, que guarda la señal de `Paciente`); los problemas adicionales
salen de `ProblemaPaciente`. Un dato que no existe queda en `None`: no se inventa.
"""

from datetime import date, datetime

from django.utils import timezone

from .models import Paciente, ProblemaPaciente
from .services import ESTADOS_FINALES

INGRESO = "INGRESO"
REINGRESO = "REINGRESO"
OTRA_DERIVACION = "OTRA_DERIVACION"


def _dia(valor):
    """Día (date) de un datetime con zona horaria local; None si no hay valor."""
    if valor is None:
        return None
    if isinstance(valor, datetime):
        if timezone.is_aware(valor):
            valor = timezone.localtime(valor)
        return valor.date()
    return valor


def _lineas_de_texto(texto) -> list[str]:
    return [linea.strip() for linea in (texto or "").splitlines() if linea.strip()]


def _persona(usuario) -> tuple[str, int | None]:
    return (usuario.nombre, usuario.id) if usuario else ("", None)


def _ciclos(movimientos) -> list[dict]:
    """Un ciclo por cada paso por la lista: el primero siempre existe (la señal no guarda
    movimiento al crear el paciente) y cada regreso desde un estado final abre uno nuevo."""
    nuevo = lambda inicio: {  # noqa: E731
        "inicio": inicio, "ingreso": None, "egreso": None,
        "estado_cierre": None, "ingresado_por": None, "cerrado": False,
    }
    ciclos = [nuevo(None)]
    actual = ciclos[0]
    cambios = sorted(
        (m for m in movimientos if m.estado_anterior != m.estado_nuevo),
        key=lambda m: (m.fecha, m.id),
    )
    for movimiento in cambios:
        if movimiento.estado_nuevo in ESTADOS_FINALES:
            actual["egreso"] = _dia(movimiento.fecha)
            actual["estado_cierre"] = movimiento.estado_nuevo
            actual["cerrado"] = True
            continue
        if actual["cerrado"]:
            actual = nuevo(_dia(movimiento.fecha))
            ciclos.append(actual)
        if movimiento.estado_nuevo == Paciente.Estado.INGRESADO and actual["ingreso"] is None:
            actual["ingreso"] = _dia(movimiento.fecha)
            actual["ingresado_por"] = movimiento.usuario
    return ciclos


def construir_ingresos(paciente, movimientos, problemas) -> list[dict]:
    """Líneas del paciente, la más reciente primero (las sin fecha de derivación, al final)."""
    estados = dict(Paciente.Estado.choices)
    estados_problema = dict(ProblemaPaciente.Estado.choices)
    categorias = dict(Paciente.Categoria.choices)
    en_estado_final = paciente.estado in ESTADOS_FINALES
    texto = _lineas_de_texto(paciente.diagnostico)

    ciclos = _ciclos(movimientos)
    entradas: list[tuple] = []  # (fecha de derivación, secuencia, línea)

    for secuencia, ciclo in enumerate(ciclos):
        es_primero = secuencia == 0
        es_ultimo = secuencia == len(ciclos) - 1
        vigente = es_ultimo and not en_estado_final

        if es_primero:
            # Con reingresos, "Volver a lista" ya sobrescribió la derivación del paciente.
            derivacion = paciente.fecha_derivacion if len(ciclos) == 1 else _dia(paciente.creado_en)
        else:
            derivacion = ciclo["inicio"]
        ingreso = paciente.fecha_ingreso if es_primero and paciente.fecha_ingreso else ciclo["ingreso"]
        egreso = ciclo["egreso"]
        if es_ultimo and egreso is None and en_estado_final:
            egreso = paciente.fecha_egreso
        responsable, responsable_id = _persona(paciente.kine_asignado if vigente else ciclo["ingresado_por"])
        estado = paciente.estado if vigente else (ciclo["estado_cierre"] or paciente.estado)

        entradas.append((derivacion, secuencia, {
            "tipo": INGRESO if es_primero else REINGRESO,
            "diagnostico": list(texto),
            "categoria": paciente.categoria,
            "categoria_label": categorias.get(paciente.categoria, paciente.categoria),
            "fecha_derivacion": derivacion,
            "fecha_ingreso": ingreso,
            "fecha_egreso": egreso,
            "responsable": responsable,
            "responsable_id": responsable_id,
            "vigente": vigente,
            "estado": estado,
            "estado_label": estados.get(estado, estado),
            "problema_id": None,
        }))

    for desplazamiento, problema in enumerate(problemas, start=len(ciclos)):
        responsable, responsable_id = _persona(problema.kine_asignado)
        entradas.append((problema.fecha_derivacion, desplazamiento, {
            "tipo": OTRA_DERIVACION,
            "diagnostico": [problema.diagnostico],
            "categoria": problema.categoria,
            "categoria_label": categorias.get(problema.categoria, problema.categoria),
            "fecha_derivacion": problema.fecha_derivacion,
            "fecha_ingreso": _dia(problema.fecha_toma),
            "fecha_egreso": _dia(problema.fecha_cierre),
            "responsable": responsable,
            "responsable_id": responsable_id,
            "vigente": problema.estado != ProblemaPaciente.Estado.CERRADO,
            "estado": problema.estado,
            "estado_label": estados_problema.get(problema.estado, problema.estado),
            "problema_id": problema.id,
        }))

    entradas.sort(key=lambda e: (e[0] is not None, e[0] or date.min, e[1]), reverse=True)
    return [linea for _fecha, _secuencia, linea in entradas]
