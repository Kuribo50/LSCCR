from rest_framework.permissions import BasePermission

from apps.usuarios.models import Usuario
from .models import Paciente


class PuedeAsignarPaciente(BasePermission):
    """Permite que un KINE tome pacientes desde lista de espera."""

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated)

    def has_object_permission(self, request, view, obj):
        return request.user.rol == Usuario.Rol.KINE


class PuedeCambiarEstado(BasePermission):
    """Restringe cambios de estado segun rol.

    ADMIN puede corregir globalmente y KINE trabaja su cartera. MEDICO solo
    carga derivaciones: no cambia estados de pacientes.
    """

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated)

    def has_object_permission(self, request, view, obj):
        return request.user.rol in {Usuario.Rol.KINE, Usuario.Rol.ADMIN}


class PuedeRegistrarLlamado(BasePermission):
    """Los llamados los hace el KINE a su propia cartera (y ADMIN para corregir)."""

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        return user.rol in {Usuario.Rol.ADMIN, Usuario.Rol.KINE}


class PuedeProgramarAtencion(BasePermission):
    """Controla agenda: solo pacientes activos y con responsable CCR."""

    ESTADOS_PROGRAMABLES = {
        Paciente.Estado.PENDIENTE,
        Paciente.Estado.RESCATE,
        Paciente.Estado.INGRESADO,
    }

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        return user.rol in {Usuario.Rol.KINE, Usuario.Rol.ADMIN}

    def has_object_permission(self, request, view, obj):
        if obj.estado not in self.ESTADOS_PROGRAMABLES:
            return False
        if obj.kine_asignado_id is None:
            return False
        if request.user.rol == Usuario.Rol.KINE:
            return obj.kine_asignado_id == request.user.id
        return request.user.rol == Usuario.Rol.ADMIN


class PuedeGestionarActividadGrupal(BasePermission):
    """Todos los usuarios ven actividades; KINE y ADMIN las crean y gestionan.

    Un KINE solo modifica actividades que le pertenecen (responsable o creador).
    """

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if request.method in ("GET", "HEAD", "OPTIONS"):
            return True
        return user.rol in {Usuario.Rol.KINE, Usuario.Rol.ADMIN}

    def has_object_permission(self, request, view, obj):
        if request.method in ("GET", "HEAD", "OPTIONS"):
            return True
        if request.user.rol == Usuario.Rol.ADMIN:
            return True
        # El profesional encargado coordina al equipo: gestiona grupos y actividades de todos.
        if getattr(request.user, "es_encargado", False):
            return True
        if request.user.id in {obj.responsable_id, obj.creado_por_id}:
            return True
        # Los demas profesionales de la actividad (o del grupo compartido) tambien la gestionan.
        return obj.profesionales.filter(id=request.user.id).exists()


def puede_editar_observacion(user, observacion) -> bool:
    """Edita o borra: quien la escribió, el encargado o el administrador."""
    from apps.usuarios.permissions import es_encargado

    if not user or not user.is_authenticated:
        return False
    if user.rol == Usuario.Rol.ADMIN or es_encargado(user):
        return True
    return user.rol == Usuario.Rol.KINE and observacion.autor_id == user.id


class PuedeGestionarObservacion(BasePermission):
    """Todos (menos el Médico, bloqueado aparte) leen; Admin y profesionales escriben."""

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if request.method in ("GET", "HEAD", "OPTIONS"):
            return True
        return user.rol in {Usuario.Rol.ADMIN, Usuario.Rol.KINE}

    def has_object_permission(self, request, view, obj):
        if request.method in ("GET", "HEAD", "OPTIONS"):
            return True
        return puede_editar_observacion(request.user, obj)


class PuedeConfirmarProblema(BasePermission):
    """Confirmar o descartar un problema nuevo: KINE o ADMIN (el MEDICO no)."""

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.rol in {Usuario.Rol.KINE, Usuario.Rol.ADMIN})


class PuedeTomarProblema(BasePermission):
    """Tomar un problema desde la lista de espera: solo KINE, igual que `asignar`."""

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.rol == Usuario.Rol.KINE)


class PuedeCerrarProblema(BasePermission):
    """Cerrar un problema: su responsable, un KINE encargado o ADMIN."""

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated)

    def has_object_permission(self, request, view, obj):
        user = request.user
        if user.rol == Usuario.Rol.ADMIN:
            return True
        if user.rol != Usuario.Rol.KINE:
            return False
        return obj.kine_asignado_id == user.id or bool(user.es_encargado)
