"""Historia de un paciente: todo lo que le pasó en una derivación, en una sola lista.

Se usa en `historial-acciones` (una derivación) y en el perfil (todas). Solo lee.
"""

import re
from datetime import datetime

from django.utils import timezone

from .models import (
    ActividadGrupal,
    InasistenciaPaciente,
    LlamadoPaciente,
    MovimientoPaciente,
    ObservacionPaciente,
    Paciente,
    ParticipanteActividad,
    RegistroAgendaPaciente,
)
from .permissions import puede_editar_observacion

# Movimientos que crea la importación o la carga de planillas: no los hizo el equipo.
MOVIMIENTO_DE_CARGA = re.compile(
    r"importaci|carga autom|carga inicial|planilla|recurrencia|registrado nuevamente|"
    r"paso intermedio|observaci[oó]n del corte|observaci[oó]n vinculada|revisi[oó]n de importaci",
    re.IGNORECASE,
)

# Movimientos que el sistema crea al tocar la agenda: ya se ven como eventos de agenda.
AGENDA_MOVIMIENTO_NOTAS = {
    "Paciente asistió a atención programada.",
    "No asiste a atención programada.",
    "Atención reagendada.",
    "Cita eliminada desde calendario.",
}

_AGENDA_TIPOS = {
    RegistroAgendaPaciente.Resultado.ASISTIO: (
        "AGENDA_ASISTIO",
        "Asistió a atención",
        "Paciente asistió a la atención programada.",
    ),
    RegistroAgendaPaciente.Resultado.NO_ASISTIO: (
        "AGENDA_NO_ASISTIO",
        "No asistió a atención",
        "Paciente no asistió a la atención programada.",
    ),
    RegistroAgendaPaciente.Resultado.REAGENDADO: (
        "AGENDA_REAGENDADO",
        "Atención reagendada",
        "Se actualizó la fecha de atención.",
    ),
    RegistroAgendaPaciente.Resultado.CANCELADO: (
        "AGENDA_CANCELADO",
        "Cita eliminada",
        "Se eliminó la próxima atención programada.",
    ),
}


def construir_historia(paciente: Paciente, usuario=None, incluir_notas: bool = False) -> list[dict]:
    """Eventos de una derivación, del más reciente al más antiguo.

    Cada evento trae `id` (del objeto de origen), `paciente_id` e `id_ccr`.
    Las notas (`NOTA`) solo se incluyen con `incluir_notas`; `usuario` decide si se pueden editar.
    """
    estado_labels = dict(Paciente.Estado.choices)
    origen = {"paciente_id": paciente.id, "id_ccr": paciente.id_ccr}
    acciones: list[dict] = []

    movimientos = MovimientoPaciente.objects.filter(paciente=paciente).select_related("usuario")
    for mov in movimientos:
        if mov.estado_anterior == mov.estado_nuevo and mov.notas in AGENDA_MOVIMIENTO_NOTAS:
            continue
        anterior = mov.estado_anterior
        nuevo = mov.estado_nuevo
        descripcion = (
            f"{estado_labels.get(anterior, 'Sin estado previo')} -> {estado_labels.get(nuevo, nuevo)}"
            if anterior != nuevo
            else estado_labels.get(nuevo, nuevo)
        )
        acciones.append(
            {
                **origen,
                "id": mov.id,
                "tipo": "CAMBIO_ESTADO",
                "fecha": mov.fecha,
                "usuario_nombre": mov.usuario.nombre if mov.usuario else None,
                "titulo": "Cambio de estado",
                "descripcion": descripcion,
                "observacion": mov.notas,
                "estado_anterior": anterior,
                "estado_nuevo": nuevo,
                "importacion": bool(MOVIMIENTO_DE_CARGA.search(mov.notas or "")),
            }
        )

    llamados = LlamadoPaciente.objects.filter(paciente=paciente).select_related("usuario")
    for llamado in llamados:
        titulo = (
            "Contacto confirmado"
            if llamado.resultado == LlamadoPaciente.Resultado.CONTESTA_CONFIRMADO
            else "Contacto sin respuesta"
        )
        acciones.append(
            {
                **origen,
                "id": llamado.id,
                "tipo": "CONTACTO",
                "fecha": llamado.fecha,
                "usuario_nombre": llamado.usuario.nombre if llamado.usuario else None,
                "titulo": titulo,
                "descripcion": f"Resultado: {llamado.get_resultado_display()}",
                "observacion": llamado.notas,
                "estado_anterior": None,
                "estado_nuevo": None,
                "resultado": llamado.resultado,
            }
        )

    inasistencias = list(InasistenciaPaciente.objects.filter(paciente=paciente).select_related("usuario"))
    por_fecha = {i.fecha: i for i in inasistencias}
    registros_agenda = list(RegistroAgendaPaciente.objects.filter(paciente=paciente).select_related("usuario"))
    for registro in registros_agenda:
        tipo, titulo, descripcion = _AGENDA_TIPOS[registro.resultado]
        evento = {
            **origen,
            "id": registro.id,
            "tipo": tipo,
            "fecha": registro.creado_en,
            "usuario_nombre": registro.usuario.nombre if registro.usuario else None,
            "titulo": titulo,
            "descripcion": descripcion,
            "observacion": registro.observacion,
            "estado_anterior": None,
            "estado_nuevo": None,
            "fecha_programada": registro.fecha_programada,
            "nueva_fecha": registro.nueva_fecha,
        }
        if registro.resultado == RegistroAgendaPaciente.Resultado.NO_ASISTIO:
            # La falta de la agenda es la misma inasistencia del día: se justifica desde aquí.
            inasistencia = por_fecha.get(timezone.localdate(registro.fecha_programada))
            evento["inasistencia_id"] = inasistencia.id if inasistencia else None
            evento["justificada"] = inasistencia.justificada if inasistencia else None
        acciones.append(evento)

    fechas_inasistencia_agenda = {
        timezone.localdate(registro.fecha_programada)
        for registro in registros_agenda
        if registro.resultado == RegistroAgendaPaciente.Resultado.NO_ASISTIO
    }
    for inasistencia in inasistencias:
        if inasistencia.fecha in fechas_inasistencia_agenda:
            continue
        acciones.append(
            {
                **origen,
                "id": inasistencia.id,
                "tipo": "INASISTENCIA",
                "fecha": timezone.make_aware(datetime.combine(inasistencia.fecha, datetime.min.time())),
                "usuario_nombre": inasistencia.usuario.nombre if inasistencia.usuario else None,
                "titulo": "Inasistencia",
                "descripcion": "Justificada" if inasistencia.justificada else "No justificada",
                "observacion": inasistencia.motivo,
                "estado_anterior": None,
                "estado_nuevo": None,
                "justificada": inasistencia.justificada,
            }
        )

    participaciones = ParticipanteActividad.objects.filter(paciente=paciente).select_related(
        "actividad", "actividad__responsable"
    )
    for participacion in participaciones:
        actividad = participacion.actividad
        detalle = [f"Asistencia: {participacion.get_asistencia_display()}"]
        if actividad.estado == ActividadGrupal.Estado.CANCELADA:
            detalle = ["Actividad cancelada"]
        if actividad.lugar:
            detalle.append(actividad.lugar)
        acciones.append(
            {
                **origen,
                "id": participacion.id,
                "tipo": "ACTIVIDAD_GRUPAL",
                "fecha": actividad.fecha_hora,
                "usuario_nombre": actividad.responsable.nombre if actividad.responsable else None,
                "actividad_id": actividad.id,
                "titulo": actividad.nombre,
                "descripcion": " · ".join(detalle),
                "observacion": actividad.descripcion,
                "estado_anterior": None,
                "estado_nuevo": None,
            }
        )

    if incluir_notas:
        for nota in ObservacionPaciente.objects.filter(paciente=paciente).select_related("autor"):
            acciones.append(
                {
                    **origen,
                    "id": nota.id,
                    "tipo": "NOTA",
                    "fecha": nota.creado_en,
                    "usuario_nombre": nota.autor.nombre if nota.autor else None,
                    "titulo": nota.get_tipo_display(),
                    "descripcion": "",
                    "observacion": nota.texto,
                    "estado_anterior": None,
                    "estado_nuevo": None,
                    "importacion": nota.tipo == ObservacionPaciente.Tipo.IMPORTACION,
                    "nota_tipo": nota.tipo,
                    "fijada": nota.fijada,
                    "puede_editar": bool(usuario and puede_editar_observacion(usuario, nota)),
                }
            )

    acciones.sort(key=lambda item: item["fecha"], reverse=True)
    return acciones
