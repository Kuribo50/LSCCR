"""API de problemas adicionales del paciente: listar, confirmar, descartar, tomar y cerrar.

Las reglas de transición viven en `services.py`; aquí solo se validan permisos y datos.
"""

from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.usuarios.models import Usuario
from apps.usuarios.permissions import BloqueaMedicoMixin

from . import services
from .models import Paciente, ProblemaPaciente
from .permissions import PuedeCerrarProblema, PuedeConfirmarProblema, PuedeTomarProblema


class ProblemaPacienteSerializer(serializers.ModelSerializer):
    paciente_nombre = serializers.CharField(source="paciente.nombre", read_only=True)
    paciente_rut = serializers.CharField(source="paciente.rut", read_only=True)
    paciente_estado = serializers.CharField(source="paciente.estado", read_only=True)
    categoria_label = serializers.CharField(source="get_categoria_display", read_only=True)
    estado_label = serializers.CharField(source="get_estado_display", read_only=True)
    kine_asignado_nombre = serializers.CharField(source="kine_asignado.nombre", read_only=True, default="")
    confirmado_por_nombre = serializers.CharField(source="confirmado_por.nombre", read_only=True, default="")
    dias_espera = serializers.SerializerMethodField()

    class Meta:
        model = ProblemaPaciente
        fields = [
            "id", "paciente", "paciente_nombre", "paciente_rut", "paciente_estado",
            "diagnostico", "categoria", "categoria_label", "fecha_derivacion",
            "estado", "estado_label", "kine_asignado", "kine_asignado_nombre",
            "confirmado_por_nombre", "fecha_confirmacion", "fecha_toma", "fecha_cierre", "notas_cierre",
            "dias_espera",
        ]
        read_only_fields = fields

    def get_dias_espera(self, obj) -> int:
        return max((timezone.localdate() - obj.fecha_derivacion).days, 0)


class ConfirmarProblemaSerializer(serializers.Serializer):
    diagnostico = serializers.CharField(required=False, allow_blank=True)
    categoria = serializers.ChoiceField(choices=Paciente.Categoria.choices, required=False)


class NotasSerializer(serializers.Serializer):
    notas = serializers.CharField(required=False, allow_blank=True, default="")


class ProblemaPacienteViewSet(BloqueaMedicoMixin, viewsets.ReadOnlyModelViewSet):
    """Filtros: `estado` (uno o varios separados por coma) y `paciente` (id)."""

    serializer_class = ProblemaPacienteSerializer

    def get_queryset(self):
        queryset = ProblemaPaciente.objects.select_related(
            "paciente", "kine_asignado", "confirmado_por"
        ).order_by("fecha_derivacion", "id")
        estados = [e.strip() for e in self.request.query_params.get("estado", "").split(",") if e.strip()]
        if estados:
            queryset = queryset.filter(estado__in=estados)
        paciente = self.request.query_params.get("paciente")
        if paciente and paciente.isdigit():
            queryset = queryset.filter(paciente_id=int(paciente))
        return queryset

    def _responder(self, problema):
        problema = self.get_queryset().get(pk=problema.pk)
        return Response(self.get_serializer(problema).data)

    @action(detail=True, methods=["post"], permission_classes=[PuedeConfirmarProblema])
    def confirmar(self, request, pk=None):
        problema = self.get_object()
        datos = ConfirmarProblemaSerializer(data=request.data)
        datos.is_valid(raise_exception=True)
        services.confirmar_problema(
            problema,
            request.user,
            diagnostico=datos.validated_data.get("diagnostico"),
            categoria=datos.validated_data.get("categoria"),
        )
        return self._responder(problema)

    @action(detail=True, methods=["post"], permission_classes=[PuedeConfirmarProblema])
    def descartar(self, request, pk=None):
        problema = self.get_object()
        datos = NotasSerializer(data=request.data)
        datos.is_valid(raise_exception=True)
        services.descartar_problema(problema, request.user, datos.validated_data["notas"])
        return self._responder(problema)

    @action(detail=True, methods=["post"], permission_classes=[PuedeTomarProblema])
    def tomar(self, request, pk=None):
        problema = self.get_object()
        services.tomar_problema(problema, request.user)
        return self._responder(problema)

    @action(detail=True, methods=["post"], permission_classes=[PuedeCerrarProblema])
    def cerrar(self, request, pk=None):
        problema = self.get_object()
        datos = NotasSerializer(data=request.data)
        datos.is_valid(raise_exception=True)
        services.cerrar_problema(problema, request.user, datos.validated_data["notas"])
        return self._responder(problema)
