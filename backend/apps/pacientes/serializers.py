from datetime import date

from django.utils import timezone
from rest_framework import serializers

from .models import (
    ActividadGrupal,
    DiagnosticoCatalogo,
    GrupoPacientes,
    InasistenciaPaciente,
    LlamadoPaciente,
    MiembroGrupo,
    MovimientoPaciente,
    ObservacionPaciente,
    Paciente,
    ParticipanteActividad,
    RegistroAgendaPaciente,
)
from apps.usuarios.models import Usuario

from .llamados import intentos_en_estado, umbral_intentos
from .permissions import puede_editar_observacion
from .riesgo import ESTADOS_ACTIVOS, evaluar_riesgo
from .grupos import profesionales_del_grupo, puede_configurar_grupos, trabaja_en_grupo
from .services import ESTADOS_REQUIEREN_NOTA


class LlamadoPacienteSerializer(serializers.ModelSerializer):
    usuario_nombre = serializers.CharField(source="usuario.nombre", read_only=True)
    resultado_label = serializers.SerializerMethodField()

    class Meta:
        model = LlamadoPaciente
        fields = (
            "id",
            "paciente",
            "usuario",
            "usuario_nombre",
            "fecha",
            "telefono_usado",
            "resultado",
            "resultado_label",
            "notas",
            "proxima_accion",
            "volver_a_llamar",
        )
        read_only_fields = ("id", "usuario", "usuario_nombre", "fecha", "resultado_label")

    def get_resultado_label(self, obj: LlamadoPaciente) -> str:
        if obj.resultado == LlamadoPaciente.Resultado.REAGENDAR_LLAMADO:
            return "Reagendar contacto"
        return obj.get_resultado_display()


class InasistenciaPacienteSerializer(serializers.ModelSerializer):
    usuario_nombre = serializers.CharField(source="usuario.nombre", read_only=True)

    class Meta:
        model = InasistenciaPaciente
        fields = (
            "id",
            "paciente",
            "usuario",
            "usuario_nombre",
            "fecha",
            "justificada",
            "motivo",
            "creado_en",
        )
        read_only_fields = ("id", "usuario", "usuario_nombre", "creado_en")


class RegistroAgendaPacienteSerializer(serializers.ModelSerializer):
    usuario_nombre = serializers.CharField(source="usuario.nombre", read_only=True)
    resultado_label = serializers.CharField(source="get_resultado_display", read_only=True)

    class Meta:
        model = RegistroAgendaPaciente
        fields = (
            "id",
            "paciente",
            "usuario",
            "usuario_nombre",
            "fecha_programada",
            "resultado",
            "resultado_label",
            "observacion",
            "nueva_fecha",
            "creado_en",
        )
        read_only_fields = (
            "id",
            "usuario",
            "usuario_nombre",
            "resultado_label",
            "creado_en",
        )


class PacienteSerializer(serializers.ModelSerializer):
    """Serializer de lectura/escritura general que consume el frontend.

    Expone alias `responsable_*` junto a `kine_asignado_*` para que la UI pueda
    hablar de responsable CCR sin romper endpoints existentes.
    """

    kine_asignado_nombre = serializers.CharField(source="kine_asignado.nombre", read_only=True)
    responsable_asignado = serializers.IntegerField(source="kine_asignado_id", read_only=True)
    responsable_nombre = serializers.CharField(source="kine_asignado.nombre", read_only=True)
    categoria_label = serializers.CharField(source="get_categoria_display", read_only=True)
    # Todas las categorías del paciente (la principal es `categoria`); ordenadas como la planilla.
    categorias = serializers.SerializerMethodField()
    dias_en_lista = serializers.SerializerMethodField()
    llamados_count = serializers.SerializerMethodField()
    inasistencias_count = serializers.SerializerMethodField()
    ultimo_llamado = serializers.SerializerMethodField()
    ultima_inasistencia = serializers.SerializerMethodField()
    intentos_estado = serializers.SerializerMethodField()
    intentos_umbral = serializers.SerializerMethodField()
    # Riesgo de abandono como categoría (ALTO/MEDIO/BAJO) y sus factores; null si
    # el paciente ya no está activo (egresado, abandono…).
    riesgo_nivel = serializers.SerializerMethodField()
    riesgo_factores = serializers.SerializerMethodField()

    class Meta:
        model = Paciente
        fields = (
            "id",
            "id_ccr",
            "fecha_derivacion",
            "percapita_desde",
            "sector_oficial",
            "sector_cesfam",
            "asignado_historico",
            "nombre",
            "rut",
            "edad",
            "diagnostico",
            "profesional",
            "prioridad",
            "categoria",
            "categoria_label",
            "categorias",
            "mayor_60",
            "kine_asignado",
            "kine_asignado_nombre",
            "responsable_asignado",
            "responsable_nombre",
            "estado",
            "fecha_cambio_estado",
            "fecha_en_llamados",
            "n_intentos_contacto",
            "n_inasistencias",
            "fecha_ultima_inasistencia",
            "motivo_ultima_inasistencia",
            "observaciones",
            "alerta",
            "dias_en_lista",
            "llamados_count",
            "inasistencias_count",
            "ultimo_llamado",
            "ultima_inasistencia",
            "n_meses_espera",
            "creado_en",
            # Datos de contacto y seguimiento operativo.
            "fecha_nacimiento",
            "telefono",
            "telefono_recados",
            "email",
            "fecha_ingreso",
            "fecha_siguiente_cita",
            "proxima_atencion",
            "proximo_llamado",
            "intentos_estado",
            "intentos_umbral",
            "riesgo_nivel",
            "riesgo_factores",
            "fecha_egreso",
        )
        read_only_fields = (
            "id",
            "id_ccr",
            "mayor_60",
            "categoria_label",
            "responsable_asignado",
            "responsable_nombre",
            "fecha_cambio_estado",
            "fecha_en_llamados",
            "n_intentos_contacto",
            "n_inasistencias",
            "fecha_ultima_inasistencia",
            "motivo_ultima_inasistencia",
            "dias_en_lista",
            "llamados_count",
            "inasistencias_count",
            "ultimo_llamado",
            "ultima_inasistencia",
            "proximo_llamado",
            "intentos_estado",
            "intentos_umbral",
            "riesgo_nivel",
            "riesgo_factores",
        )

    def get_intentos_estado(self, obj: Paciente) -> int:
        """Llamados sin respuesta en el estado actual (usa los llamados ya precargados)."""
        return intentos_en_estado(obj)

    def _riesgo(self, obj: Paciente):
        # Se calcula una vez por paciente aunque lo pidan dos campos.
        if not hasattr(obj, "_riesgo_cache"):
            obj._riesgo_cache = (
                evaluar_riesgo(obj, timezone.localdate()) if obj.estado in ESTADOS_ACTIVOS else None
            )
        return obj._riesgo_cache

    def get_riesgo_nivel(self, obj: Paciente) -> str | None:
        riesgo = self._riesgo(obj)
        return riesgo[1] if riesgo else None

    def get_riesgo_factores(self, obj: Paciente) -> list[str]:
        riesgo = self._riesgo(obj)
        return riesgo[2] if riesgo else []

    def get_intentos_umbral(self, obj: Paciente) -> int | None:
        """Intentos sin respuesta que cambian el estado (None si no aplica)."""
        return umbral_intentos(obj.estado)

    def get_categorias(self, obj: Paciente) -> list[dict]:
        from .categorias import categorias_ordenadas  # import tardío: categorias importa modelos y servicios

        filas = categorias_ordenadas(list(obj.categorias.all()))  # usa el prefetch de la vista
        if not filas:
            # Aún sin filas (antes del relleno): se comporta como si solo tuviera su categoría principal.
            return [{
                "categoria": str(obj.categoria),
                "categoria_label": obj.get_categoria_display(),
                "origen": "DIAGNOSTICO",
                "a_revisar": False,
            }]
        etiquetas = dict(Paciente.Categoria.choices)
        return [
            {
                "categoria": fila.categoria,
                "categoria_label": etiquetas.get(fila.categoria, fila.categoria),
                "origen": fila.origen,
                "a_revisar": fila.a_revisar,
            }
            for fila in filas
        ]

    def get_dias_en_lista(self, obj: Paciente) -> int:
        today = self.context.get("today") or date.today()
        return (today - obj.fecha_derivacion).days

    def get_llamados_count(self, obj: Paciente) -> int:
        return len(obj.llamados.all())

    def get_inasistencias_count(self, obj: Paciente) -> int:
        return len(obj.inasistencias.all())

    def get_ultimo_llamado(self, obj: Paciente) -> dict | None:
        llamados = obj.llamados.all()
        return LlamadoPacienteSerializer(llamados[0]).data if llamados else None

    def get_ultima_inasistencia(self, obj: Paciente) -> dict | None:
        inasistencias = obj.inasistencias.all()
        return InasistenciaPacienteSerializer(inasistencias[0]).data if inasistencias else None


class PacienteCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Paciente
        fields = (
            "id",
            "fecha_derivacion",
            "percapita_desde",
            "sector_oficial",
            "sector_cesfam",
            "asignado_historico",
            "nombre",
            "rut",
            "edad",
            "diagnostico",
            "profesional",
            "prioridad",
            "categoria",
            "observaciones",
            "fecha_nacimiento",
            "telefono",
            "email",
        )
        read_only_fields = ("id",)


class CambiarEstadoSerializer(serializers.Serializer):
    """Exige notas cuando el nuevo estado corresponde a cierre operativo."""

    estado = serializers.ChoiceField(choices=Paciente.Estado.choices)
    notas = serializers.CharField(required=False, allow_blank=True, default="")

    def validate(self, attrs):
        estado = attrs["estado"]
        notas = (attrs.get("notas") or "").strip()
        if estado in ESTADOS_REQUIEREN_NOTA and not notas:
            raise serializers.ValidationError(
                {"notas": "Este cambio de estado requiere notas obligatorias."}
            )
        attrs["notas"] = notas
        return attrs


class ProgramarAtencionSerializer(serializers.Serializer):
    fecha_hora = serializers.DateTimeField(required=True)


class AgendaFechaSerializer(serializers.Serializer):
    fecha_programada = serializers.DateTimeField(required=False)
    observacion = serializers.CharField(required=False, allow_blank=True, default="")


class RegistrarInasistenciaAgendaSerializer(serializers.Serializer):
    """Registra no asistencia desde calendario y, si corresponde, inasistencia."""

    fecha_programada = serializers.DateTimeField(required=False)
    motivo = serializers.CharField(required=False, allow_blank=True, default="")
    justificada = serializers.BooleanField(default=False)


class ReagendarAtencionSerializer(serializers.Serializer):
    fecha_programada = serializers.DateTimeField(required=False)
    nueva_fecha = serializers.DateTimeField(required=True)
    observacion = serializers.CharField(required=False, allow_blank=True, default="")


class RegistrarLlamadoSerializer(serializers.Serializer):
    """Entrada del flujo de llamados. Las reglas viven en `llamados.registrar_llamado`.

    `resultado` es el dato principal; `contesto` se mantiene por compatibilidad
    (true = CONTESTA_CONFIRMADO, false = NO_CONTESTA).
    """

    resultado = serializers.ChoiceField(choices=LlamadoPaciente.Resultado.choices, required=False)
    contesto = serializers.BooleanField(required=False)
    notas = serializers.CharField(required=False, allow_blank=True, default="")
    telefono_usado = serializers.CharField(required=False, allow_blank=True, default="")
    proxima_accion = serializers.CharField(required=False, allow_blank=True, default="")
    fecha_atencion = serializers.DateTimeField(required=False, allow_null=True)
    volver_a_llamar = serializers.DateTimeField(required=False, allow_null=True)

    def validate(self, attrs):
        if "resultado" not in attrs:
            if "contesto" not in attrs:
                raise serializers.ValidationError({"resultado": "Indica el resultado del llamado."})
            attrs["resultado"] = (
                LlamadoPaciente.Resultado.CONTESTA_CONFIRMADO
                if attrs["contesto"]
                else LlamadoPaciente.Resultado.NO_CONTESTA
            )
        return attrs


class DeshacerLlamadoSerializer(serializers.Serializer):
    llamado_id = serializers.IntegerField()


class JustificarInasistenciaSerializer(serializers.Serializer):
    """Cambia la justificación de una inasistencia ya registrada del paciente."""

    inasistencia = serializers.IntegerField()
    justificada = serializers.BooleanField()
    motivo = serializers.CharField(required=False, allow_blank=True)


class RegistrarInasistenciaSerializer(serializers.Serializer):
    fecha = serializers.DateField()
    justificada = serializers.BooleanField(default=False)
    motivo = serializers.CharField(required=False, allow_blank=True, default="")


class MovimientoPacienteSerializer(serializers.ModelSerializer):
    usuario_nombre = serializers.CharField(source="usuario.nombre", read_only=True)

    class Meta:
        model = MovimientoPaciente
        fields = (
            "id",
            "paciente",
            "usuario",
            "usuario_nombre",
            "estado_anterior",
            "estado_nuevo",
            "fecha",
            "notas",
        )


class DiagnosticoCatalogoSerializer(serializers.ModelSerializer):
    class Meta:
        model = DiagnosticoCatalogo
        fields = ("id", "categoria", "diagnostico")



def validar_pacientes_para_grupo(ids, request, permitir_vacio=False, kines_extra=(), ya_validados=(), toda_la_cartera=False):
    """Valida ids de pacientes para actividades y grupos.

    Deben existir y estar ingresados; un KINE solo puede usar pacientes de su
    cartera (o de la de `kines_extra`, los co-profesionales de la actividad).
    `ya_validados` (p. ej. miembros actuales de un grupo) no se vuelven a
    revisar por cartera, y `toda_la_cartera` (encargado configurando un grupo)
    permite pacientes de cualquier profesional. Devuelve la lista sin duplicados.
    """
    ids = list(dict.fromkeys(ids))
    if not ids:
        if permitir_vacio:
            return ids
        raise serializers.ValidationError({"paciente_ids": "Selecciona al menos un paciente."})
    pacientes = list(Paciente.objects.filter(id__in=ids))
    if len(pacientes) != len(ids):
        raise serializers.ValidationError({"paciente_ids": "Hay pacientes que no existen."})
    no_ingresados = [p.nombre for p in pacientes if p.estado != Paciente.Estado.INGRESADO]
    if no_ingresados:
        raise serializers.ValidationError(
            {"paciente_ids": f"Solo pacientes ingresados pueden participar: {', '.join(no_ingresados[:3])}."}
        )
    user = getattr(request, "user", None)
    if user is not None and getattr(user, "rol", None) == "KINE" and not toda_la_cartera:
        permitidos = {user.id, *kines_extra}
        nuevos = [p for p in pacientes if p.id not in set(ya_validados)]
        if any(p.kine_asignado_id not in permitidos for p in nuevos):
            raise serializers.ValidationError(
                {"paciente_ids": "Solo puedes agregar pacientes de tu cartera."}
            )
    return ids


class ParticipanteActividadSerializer(serializers.ModelSerializer):
    paciente_id = serializers.IntegerField(source="paciente.id", read_only=True)
    nombre = serializers.CharField(source="paciente.nombre", read_only=True)
    rut = serializers.CharField(source="paciente.rut", read_only=True)
    id_ccr = serializers.CharField(source="paciente.id_ccr", read_only=True)
    categoria = serializers.CharField(source="paciente.categoria", read_only=True)
    telefono = serializers.CharField(source="paciente.telefono", read_only=True)
    asistencia_label = serializers.CharField(source="get_asistencia_display", read_only=True)

    class Meta:
        model = ParticipanteActividad
        fields = (
            "paciente_id",
            "nombre",
            "rut",
            "id_ccr",
            "categoria",
            "telefono",
            "asistencia",
            "asistencia_label",
        )


class ActividadGrupalSerializer(serializers.ModelSerializer):
    """Actividad grupal con sus participantes.

    Para crear o cambiar participantes se envia `paciente_ids`; la asistencia
    se marca con la accion `asistencia` del viewset.
    """

    participantes = ParticipanteActividadSerializer(many=True, read_only=True)
    paciente_ids = serializers.ListField(
        child=serializers.IntegerField(), write_only=True, required=False
    )
    estado_label = serializers.CharField(source="get_estado_display", read_only=True)
    responsable_nombre = serializers.CharField(source="responsable.nombre", read_only=True, default=None)
    creado_por_nombre = serializers.CharField(source="creado_por.nombre", read_only=True, default=None)
    grupo_nombre = serializers.CharField(source="grupo.nombre", read_only=True, default=None)
    total_participantes = serializers.SerializerMethodField()
    total_asistentes = serializers.SerializerMethodField()
    profesionales = serializers.SerializerMethodField()
    profesional_ids = serializers.ListField(
        child=serializers.IntegerField(), write_only=True, required=False
    )

    class Meta:
        model = ActividadGrupal
        fields = (
            "id",
            "nombre",
            "descripcion",
            "lugar",
            "fecha_hora",
            "duracion_minutos",
            "estado",
            "estado_label",
            "responsable",
            "responsable_nombre",
            "profesionales",
            "profesional_ids",
            "creado_por_nombre",
            "grupo",
            "grupo_nombre",
            "participantes",
            "paciente_ids",
            "total_participantes",
            "total_asistentes",
            "creado_en",
        )
        read_only_fields = ("id", "creado_en")

    def get_total_participantes(self, obj):
        return len(obj.participantes.all())

    def get_total_asistentes(self, obj):
        return sum(
            1 for p in obj.participantes.all()
            if p.asistencia == ParticipanteActividad.Asistencia.ASISTIO
        )

    def get_profesionales(self, obj):
        return [{"id": u.id, "nombre": u.nombre} for u in obj.profesionales.all()]

    def validate_profesional_ids(self, value):
        ids = list(dict.fromkeys(value))
        validos = set(
            Usuario.objects.filter(
                id__in=ids, rol__in=[Usuario.Rol.KINE, Usuario.Rol.ADMIN], is_active=True
            ).values_list("id", flat=True)
        )
        if len(validos) != len(ids):
            raise serializers.ValidationError("Hay profesionales que no existen o no pueden dirigir actividades.")
        return ids

    def validate_nombre(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Ingresa un nombre para la actividad.")
        return value

    def validate_duracion_minutos(self, value):
        if value < 5 or value > 600:
            raise serializers.ValidationError("La duración debe estar entre 5 y 600 minutos.")
        return value

    def validate(self, attrs):
        ids = attrs.get("paciente_ids")
        if ids is None:
            if self.instance is None:
                raise serializers.ValidationError({"paciente_ids": "Selecciona al menos un paciente."})
            return attrs
        if "profesional_ids" in attrs:
            equipo = set(attrs["profesional_ids"])
        elif self.instance is not None:
            equipo = set(self.instance.profesionales.values_list("id", flat=True))
        else:
            equipo = set()
        grupo = attrs.get("grupo", getattr(self.instance, "grupo", None))
        if grupo is not None:
            equipo |= {grupo.responsable_id, *grupo.profesionales.values_list("id", flat=True)} - {None}
        attrs["paciente_ids"] = validar_pacientes_para_grupo(
            ids, self.context.get("request"), kines_extra=equipo
        )
        return attrs

    def _guardar_participantes(self, actividad, ids):
        if ids is None:
            return
        actuales = set(actividad.participantes.values_list("paciente_id", flat=True))
        nuevos = set(ids)
        actividad.participantes.filter(paciente_id__in=actuales - nuevos).delete()
        ParticipanteActividad.objects.bulk_create(
            [ParticipanteActividad(actividad=actividad, paciente_id=pid) for pid in nuevos - actuales]
        )

    def create(self, validated_data):
        ids = validated_data.pop("paciente_ids", None)
        profesionales = validated_data.pop("profesional_ids", None)
        actividad = ActividadGrupal.objects.create(**validated_data)
        self._guardar_participantes(actividad, ids)
        self._guardar_profesionales(actividad, profesionales)
        return actividad

    def update(self, instance, validated_data):
        ids = validated_data.pop("paciente_ids", None)
        profesionales = validated_data.pop("profesional_ids", None)
        for campo, valor in validated_data.items():
            setattr(instance, campo, valor)
        instance.save()
        self._guardar_participantes(instance, ids)
        self._guardar_profesionales(instance, profesionales)
        return instance

    def _guardar_profesionales(self, actividad, ids):
        if ids is None:
            return
        # El responsable ya dirige la actividad: no se repite como profesional adicional.
        actividad.profesionales.set([i for i in ids if i != actividad.responsable_id])


class AsistenciaActividadSerializer(serializers.Serializer):
    paciente_id = serializers.IntegerField()
    asistencia = serializers.ChoiceField(choices=ParticipanteActividad.Asistencia.choices)


class MiembroGrupoSerializer(serializers.ModelSerializer):
    paciente_id = serializers.IntegerField(source="paciente.id", read_only=True)
    nombre = serializers.CharField(source="paciente.nombre", read_only=True)
    rut = serializers.CharField(source="paciente.rut", read_only=True)
    categoria = serializers.CharField(source="paciente.categoria", read_only=True)
    estado = serializers.CharField(source="paciente.estado", read_only=True)
    telefono = serializers.CharField(source="paciente.telefono", read_only=True)
    edad = serializers.IntegerField(source="paciente.edad", read_only=True)
    prioridad = serializers.CharField(source="paciente.prioridad", read_only=True)
    proxima_atencion = serializers.DateTimeField(source="paciente.proxima_atencion", read_only=True)
    kine_nombre = serializers.CharField(source="paciente.kine_asignado.nombre", read_only=True, default=None)

    class Meta:
        model = MiembroGrupo
        fields = (
            "paciente_id",
            "nombre",
            "rut",
            "categoria",
            "estado",
            "telefono",
            "edad",
            "prioridad",
            "proxima_atencion",
            "kine_nombre",
            "agregado_en",
        )


class GrupoPacientesSerializer(serializers.ModelSerializer):
    """Grupo guardado. `paciente_ids` reemplaza los miembros al crear o editar."""

    miembros = MiembroGrupoSerializer(many=True, read_only=True)
    paciente_ids = serializers.ListField(child=serializers.IntegerField(), write_only=True, required=False)
    tipo_label = serializers.CharField(source="get_tipo_display", read_only=True)
    responsable_nombre = serializers.CharField(source="responsable.nombre", read_only=True, default=None)
    total_miembros = serializers.SerializerMethodField()
    vencido = serializers.SerializerMethodField()
    total_actividades = serializers.SerializerMethodField()
    # Grupo compartido: profesionales que lo administran junto al responsable.
    profesionales = serializers.PrimaryKeyRelatedField(
        many=True,
        required=False,
        queryset=Usuario.objects.filter(rol=Usuario.Rol.KINE, is_active=True),
    )
    profesionales_detalle = serializers.SerializerMethodField()
    compartido = serializers.SerializerMethodField()
    puede_configurar = serializers.SerializerMethodField()
    puede_trabajar = serializers.SerializerMethodField()

    class Meta:
        model = GrupoPacientes
        fields = (
            "id",
            "nombre",
            "descripcion",
            "tipo",
            "tipo_label",
            "vigente_hasta",
            "vencido",
            "activo",
            "responsable",
            "responsable_nombre",
            "profesionales",
            "profesionales_detalle",
            "compartido",
            "puede_configurar",
            "puede_trabajar",
            "miembros",
            "paciente_ids",
            "total_miembros",
            "total_actividades",
            "creado_en",
        )
        read_only_fields = ("id", "creado_en")

    def get_total_miembros(self, obj):
        return len(obj.miembros.all())

    def get_vencido(self, obj):
        return bool(
            obj.tipo == GrupoPacientes.Tipo.TEMPORAL
            and obj.vigente_hasta
            and obj.vigente_hasta < date.today()
        )

    def get_total_actividades(self, obj):
        return obj.actividades.count()

    def get_profesionales_detalle(self, obj):
        return [{"id": u.id, "nombre": u.nombre} for u in obj.profesionales.all() if u.id != obj.responsable_id]

    def get_compartido(self, obj):
        return len(profesionales_del_grupo(obj)) > 1

    def _usuario(self):
        request = self.context.get("request")
        return getattr(request, "user", None)

    def get_puede_configurar(self, obj):
        return puede_configurar_grupos(self._usuario())

    def get_puede_trabajar(self, obj):
        user = self._usuario()
        return bool(user and user.is_authenticated and trabaja_en_grupo(user, obj))

    def validate_nombre(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Ingresa un nombre para el grupo.")
        return value

    def validate(self, attrs):
        tipo = attrs.get("tipo", getattr(self.instance, "tipo", GrupoPacientes.Tipo.PERMANENTE))
        vigente = attrs.get("vigente_hasta", getattr(self.instance, "vigente_hasta", None))
        if tipo == GrupoPacientes.Tipo.TEMPORAL and not vigente:
            raise serializers.ValidationError({"vigente_hasta": "Indica hasta qué fecha dura el grupo temporal."})
        if tipo == GrupoPacientes.Tipo.PERMANENTE:
            attrs["vigente_hasta"] = None
        if "paciente_ids" in attrs:
            # Pacientes del responsable y de los profesionales del grupo (grupo compartido).
            responsable = attrs.get("responsable", getattr(self.instance, "responsable", None))
            if "profesionales" in attrs:
                equipo = {u.id for u in attrs["profesionales"]}
            elif self.instance is not None:
                equipo = set(self.instance.profesionales.values_list("id", flat=True))
            else:
                equipo = set()
            if responsable is not None:
                equipo.add(responsable.id)
            request = self.context.get("request")
            actuales = set(self.instance.miembros.values_list("paciente_id", flat=True)) if self.instance else set()
            attrs["paciente_ids"] = validar_pacientes_para_grupo(
                attrs["paciente_ids"],
                request,
                permitir_vacio=True,
                kines_extra=equipo,
                ya_validados=actuales,
                # El encargado arma y edita grupos para todo el equipo.
                toda_la_cartera=puede_configurar_grupos(getattr(request, "user", None)),
            )
        return attrs

    @staticmethod
    def guardar_miembros(grupo, ids, reemplazar=True):
        actuales = set(grupo.miembros.values_list("paciente_id", flat=True))
        nuevos = set(ids)
        if reemplazar:
            grupo.miembros.filter(paciente_id__in=actuales - nuevos).delete()
        MiembroGrupo.objects.bulk_create(
            [MiembroGrupo(grupo=grupo, paciente_id=pid) for pid in nuevos - actuales]
        )

    def create(self, validated_data):
        ids = validated_data.pop("paciente_ids", [])
        profesionales = validated_data.pop("profesionales", None)
        grupo = GrupoPacientes.objects.create(**validated_data)
        self.guardar_miembros(grupo, ids)
        if profesionales is not None:
            grupo.profesionales.set([u for u in profesionales if u.id != grupo.responsable_id])
        return grupo

    def update(self, instance, validated_data):
        ids = validated_data.pop("paciente_ids", None)
        profesionales = validated_data.pop("profesionales", None)
        for campo, valor in validated_data.items():
            setattr(instance, campo, valor)
        instance.save()
        if ids is not None:
            self.guardar_miembros(instance, ids)
        if profesionales is not None:
            instance.profesionales.set([u for u in profesionales if u.id != instance.responsable_id])
        return instance


class MiembrosGrupoSerializer(serializers.Serializer):
    paciente_ids = serializers.ListField(child=serializers.IntegerField(), allow_empty=False)


class ObservacionPacienteSerializer(serializers.ModelSerializer):
    tipo_label = serializers.CharField(source="get_tipo_display", read_only=True)
    autor_nombre = serializers.CharField(source="autor.nombre", read_only=True, default=None)
    puede_editar = serializers.SerializerMethodField()

    class Meta:
        model = ObservacionPaciente
        fields = (
            "id", "paciente", "tipo", "tipo_label", "texto", "fijada",
            "autor", "autor_nombre", "creado_en", "actualizado_en", "puede_editar",
        )
        read_only_fields = ("id", "autor", "autor_nombre", "creado_en", "actualizado_en", "puede_editar")

    def validate_paciente(self, valor):
        # Una observación no cambia de paciente: se borra y se crea en el otro.
        if self.instance is not None and valor.pk != self.instance.paciente_id:
            raise serializers.ValidationError("No se puede mover una observación a otro paciente.")
        return valor

    def validate_texto(self, valor):
        valor = (valor or "").strip()
        if not valor:
            raise serializers.ValidationError("La observación no puede quedar vacía.")
        return valor

    def get_puede_editar(self, obj) -> bool:
        request = self.context.get("request")
        return bool(request and puede_editar_observacion(request.user, obj))
