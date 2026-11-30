"""Reglas de los grupos de pacientes compartidos y avisos al citar actividades.

- Solo el profesional encargado (o un administrador) crea y configura grupos:
  nombre, tipo, responsable, profesionales y archivar.
- Un grupo puede tener varios profesionales (responsable + `profesionales`).
  Todos ellos lo ven, agregan o quitan pacientes y crean actividades.
- Antes de crear una actividad se avisa (sin bloquear) de choques de horario y
  otras condiciones.
"""

from datetime import timedelta

from django.db.models import Q
from django.utils import timezone

from apps.usuarios.models import Usuario
from apps.usuarios.permissions import es_encargado

from .models import ActividadGrupal, Paciente

HORA_INICIO = 8
HORA_FIN = 18
# Las citas individuales no guardan duración: se asume una sesión de 45 minutos.
DURACION_CITA = timedelta(minutes=45)


def puede_configurar_grupos(user) -> bool:
    return bool(user and user.is_authenticated and (user.rol == Usuario.Rol.ADMIN or es_encargado(user)))


def profesionales_del_grupo(grupo) -> set[int]:
    ids = {grupo.responsable_id, *grupo.profesionales.values_list("id", flat=True)}
    ids.discard(None)
    return ids


def trabaja_en_grupo(user, grupo) -> bool:
    """Puede ver el grupo, agregar o quitar pacientes y citarlo a actividades."""
    if puede_configurar_grupos(user):
        return True
    return user.id in profesionales_del_grupo(grupo) or grupo.creado_por_id == user.id


def _hora(dt):
    return timezone.localtime(dt).strftime("%H:%M")


def _fecha(dt):
    return timezone.localtime(dt).strftime("%d-%m %H:%M")


def verificar_actividad(*, fecha_hora, duracion_minutos, profesional_ids, paciente_ids, grupo=None, excluir_id=None):
    """Avisos para una actividad propuesta. Cada aviso: {tipo, mensaje}. No bloquea."""
    avisos = []
    inicio = fecha_hora
    fin = fecha_hora + timedelta(minutes=duracion_minutos)
    local = timezone.localtime(inicio)

    # --- Condiciones de la fecha
    if inicio < timezone.now():
        avisos.append({"tipo": "FECHA_PASADA", "mensaje": "La fecha y hora ya pasaron."})
    if local.weekday() >= 5:
        avisos.append({"tipo": "FIN_DE_SEMANA", "mensaje": "La actividad cae en fin de semana."})
    fin_local = timezone.localtime(fin)
    if local.hour < HORA_INICIO or (fin_local.hour, fin_local.minute) > (HORA_FIN, 0) or fin_local.date() != local.date():
        avisos.append(
            {"tipo": "FUERA_DE_HORARIO", "mensaje": f"Queda fuera del horario habitual ({HORA_INICIO:02d}:00 a {HORA_FIN}:00)."}
        )
    if grupo is not None and grupo.vigente_hasta and local.date() > grupo.vigente_hasta:
        avisos.append(
            {"tipo": "GRUPO_VENCIDO", "mensaje": f"El grupo es temporal y vence el {grupo.vigente_hasta:%d-%m-%Y}."}
        )

    # Otras actividades que se cruzan con este horario (no canceladas).
    cruzadas = (
        ActividadGrupal.objects.exclude(estado=ActividadGrupal.Estado.CANCELADA)
        .filter(fecha_hora__lt=fin, fecha_hora__gte=inicio - timedelta(minutes=600))
        .select_related("responsable")
        .prefetch_related("profesionales", "participantes__paciente")
    )
    if excluir_id:
        cruzadas = cruzadas.exclude(id=excluir_id)
    cruzadas = [a for a in cruzadas if a.fecha_hora + timedelta(minutes=a.duracion_minutos) > inicio]

    # --- Profesionales: otra actividad o una cita individual a la misma hora
    profesionales = {u.id: u for u in Usuario.objects.filter(id__in=profesional_ids)}
    for pid, prof in profesionales.items():
        for a in cruzadas:
            equipo = {a.responsable_id, *[u.id for u in a.profesionales.all()]}
            if pid in equipo:
                avisos.append(
                    {
                        "tipo": "PROFESIONAL_ACTIVIDAD",
                        "mensaje": f"{prof.nombre} ya tiene «{a.nombre}» de {_hora(a.fecha_hora)} a "
                        f"{_hora(a.fecha_hora + timedelta(minutes=a.duracion_minutos))}.",
                    }
                )
        citas = Paciente.objects.filter(
            kine_asignado_id=pid,
            proxima_atencion__lt=fin,
            proxima_atencion__gt=inicio - DURACION_CITA,
        ).exclude(id__in=paciente_ids)
        for p in citas[:3]:
            avisos.append(
                {
                    "tipo": "PROFESIONAL_CITA",
                    "mensaje": f"{prof.nombre} tiene una cita con {p.nombre.title()} a las {_hora(p.proxima_atencion)}.",
                }
            )

    # --- Pacientes: otra actividad, su propia cita, o estado que no corresponde
    pacientes = list(Paciente.objects.filter(id__in=paciente_ids))
    for p in pacientes:
        if p.estado != Paciente.Estado.INGRESADO:
            avisos.append(
                {"tipo": "PACIENTE_NO_INGRESADO", "mensaje": f"{p.nombre.title()} no está ingresado ({p.get_estado_display()})."}
            )
        if p.proxima_atencion and inicio - DURACION_CITA < p.proxima_atencion < fin:
            avisos.append(
                {"tipo": "PACIENTE_CITA", "mensaje": f"{p.nombre.title()} tiene una cita el {_fecha(p.proxima_atencion)}."}
            )
        for a in cruzadas:
            if any(part.paciente_id == p.id for part in a.participantes.all()):
                avisos.append(
                    {"tipo": "PACIENTE_ACTIVIDAD", "mensaje": f"{p.nombre.title()} ya está citado a «{a.nombre}» a las {_hora(a.fecha_hora)}."}
                )
    return avisos


def filtro_grupos_visibles(user):
    """Grupos que ve un KINE: todos si es encargado; si no, donde participa."""
    if es_encargado(user):
        return Q()
    return Q(responsable=user) | Q(creado_por=user) | Q(profesionales=user)
