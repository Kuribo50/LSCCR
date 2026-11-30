"""Catálogo de lugares para las actividades grupales.

Igual que el de diagnósticos: todos lo listan, cualquier profesional agrega un
lugar nuevo al citar, y el encargado (o un administrador) corrige y elimina.
`ActividadGrupal.lugar` sigue siendo texto: corregir un nombre también lo
cambia en las actividades que lo usan; si el nombre corregido ya existe, se unen.
"""

from collections import Counter

from django.db import transaction
from rest_framework import serializers, status, viewsets
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response

from apps.usuarios.models import Usuario
from apps.usuarios.permissions import IsAdminOrEncargado

from .models import ActividadGrupal, LugarActividad


def normalizar_lugar(nombre) -> str:
    return " ".join(str(nombre or "").split())


def registrar_lugar(nombre: str) -> None:
    """Suma al catálogo el lugar de una actividad recién guardada (sin distinguir mayúsculas)."""
    nombre = normalizar_lugar(nombre)
    if nombre and len(nombre) <= 150 and not LugarActividad.objects.filter(nombre__iexact=nombre).exists():
        LugarActividad.objects.create(nombre=nombre)


def _usos() -> Counter:
    conteo: Counter = Counter()
    for lugar in ActividadGrupal.objects.exclude(lugar="").values_list("lugar", flat=True):
        conteo[normalizar_lugar(lugar).lower()] += 1
    return conteo


class PuedeAgregarLugar(BasePermission):
    """Agregar: cualquier profesional que cita actividades (KINE o ADMIN)."""

    def has_permission(self, request, view):
        user = request.user
        return bool(user and user.is_authenticated and user.rol in {Usuario.Rol.KINE, Usuario.Rol.ADMIN})


class LugarActividadSerializer(serializers.ModelSerializer):
    usos = serializers.SerializerMethodField()

    class Meta:
        model = LugarActividad
        fields = ["id", "nombre", "usos"]

    def get_usos(self, obj) -> int:
        return self.context.get("usos", Counter()).get(obj.nombre.lower(), 0)


class LugarActividadViewSet(viewsets.ModelViewSet):
    queryset = LugarActividad.objects.all()
    serializer_class = LugarActividadSerializer
    pagination_class = None

    def get_permissions(self):
        if self.action in {"list", "retrieve"}:
            return [IsAuthenticated()]
        if self.action == "create":
            return [PuedeAgregarLugar()]
        return [IsAdminOrEncargado()]

    def get_serializer_context(self):
        contexto = super().get_serializer_context()
        if self.action == "list":
            contexto["usos"] = _usos()
        return contexto

    def create(self, request, *args, **kwargs):
        nombre = normalizar_lugar(request.data.get("nombre"))
        if not nombre:
            return Response({"nombre": ["Escribe el lugar."]}, status=status.HTTP_400_BAD_REQUEST)
        # Si ya existe (sin importar mayúsculas), se devuelve el existente.
        existente = LugarActividad.objects.filter(nombre__iexact=nombre).first()
        lugar = existente or LugarActividad.objects.create(nombre=nombre)
        return Response(
            self.get_serializer(lugar).data,
            status=status.HTTP_200_OK if existente else status.HTTP_201_CREATED,
        )

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        lugar = self.get_object()
        nuevo = normalizar_lugar(request.data.get("nombre"))
        if not nuevo:
            return Response({"nombre": ["Escribe el lugar."]}, status=status.HTTP_400_BAD_REQUEST)
        anterior = lugar.nombre
        actividades = ActividadGrupal.objects.filter(lugar__iexact=anterior).update(lugar=nuevo)
        existente = LugarActividad.objects.filter(nombre__iexact=nuevo).exclude(pk=lugar.pk).first()
        if existente:
            # Corregir hacia un lugar que ya existe = unir los dos.
            lugar.delete()
            lugar = existente
        else:
            lugar.nombre = nuevo
            lugar.save(update_fields=["nombre"])
        return Response(
            {**self.get_serializer(lugar).data, "actividades_actualizadas": actividades, "unido": bool(existente)}
        )

    def partial_update(self, request, *args, **kwargs):
        return self.update(request, *args, **kwargs)
