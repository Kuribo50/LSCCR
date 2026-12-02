from datetime import date, timedelta

from django.db.models import Count, F
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.pacientes.categorias import ORDEN_CATEGORIAS
from apps.pacientes.exports import excel_response, sanitizar_celda_excel
from apps.pacientes.models import CategoriaPaciente, Paciente
from apps.pacientes.services import ESTADOS_FINALES
from apps.usuarios.models import Usuario
from apps.usuarios.permissions import BloqueaMedicoMixin


MESES = {
    1: "Enero",
    2: "Febrero",
    3: "Marzo",
    4: "Abril",
    5: "Mayo",
    6: "Junio",
    7: "Julio",
    8: "Agosto",
    9: "Septiembre",
    10: "Octubre",
    11: "Noviembre",
    12: "Diciembre",
}

# Activos para reportes: siguen en gestion operativa y no deben contarse como
# egresados aunque tengan responsable o citas.
ESTADOS_ACTIVOS = {
    Paciente.Estado.PENDIENTE,
    Paciente.Estado.RESCATE,
    Paciente.Estado.INGRESADO,
}


def obtener_mes_anio(request):
    hoy = date.today()
    try:
        mes = int(request.query_params.get("mes", hoy.month))
        anio = int(request.query_params.get("año", request.query_params.get("anio", hoy.year)))
    except ValueError:
        mes = hoy.month
        anio = hoy.year

    if mes < 1 or mes > 12:
        mes = hoy.month
    return mes, anio


def obtener_anio(request):
    hoy = date.today()
    try:
        return int(request.query_params.get("anio", hoy.year))
    except ValueError:
        return hoy.year


def periodo_label(mes, anio):
    return f"{MESES[mes]} {anio}"


def filtrar_mes(queryset, campo, mes, anio):
    return queryset.filter(**{f"{campo}__month": mes, f"{campo}__year": anio})


def promedio_dias(pacientes, inicio_attr, fin_attr):
    dias = []
    for paciente in pacientes:
        inicio = getattr(paciente, inicio_attr)
        fin = getattr(paciente, fin_attr)
        if inicio and fin:
            dias.append((fin - inicio).days)
    if not dias:
        return 0
    return round(sum(dias) / len(dias), 1)


def promedio_dias_desde_derivacion(pacientes, hoy=None):
    hoy = hoy or date.today()
    dias = [(hoy - paciente.fecha_derivacion).days for paciente in pacientes]
    if not dias:
        return 0
    return round(sum(dias) / len(dias), 1)


def conteo_estado(queryset, estado):
    return queryset.filter(estado=estado).count()


def resumen_corte(corte, hoy=None):
    """Resumen del corte mensual segun fecha de derivacion."""
    hoy = hoy or date.today()
    activos = corte.filter(estado__in=ESTADOS_ACTIVOS)
    return {
        "total_derivados": corte.count(),
        "pendientes": conteo_estado(corte, Paciente.Estado.PENDIENTE),
        "rescate": conteo_estado(corte, Paciente.Estado.RESCATE),
        "ingresados_actuales": conteo_estado(corte, Paciente.Estado.INGRESADO),
        "altas_medicas": conteo_estado(corte, Paciente.Estado.ALTA_MEDICA),
        "egresos_voluntarios": conteo_estado(corte, Paciente.Estado.EGRESO_VOLUNTARIO),
        "egresos_administrativos": conteo_estado(
            corte, Paciente.Estado.EGRESO_ADMINISTRATIVO
        ),
        "abandonos": conteo_estado(corte, Paciente.Estado.ABANDONO),
        "derivados": conteo_estado(corte, Paciente.Estado.DERIVADO),
        "sin_responsable": corte.filter(kine_asignado__isnull=True).count(),
        "con_responsable": corte.filter(kine_asignado__isnull=False).count(),
        "sobre_90_dias": corte.filter(
            estado__in=[Paciente.Estado.PENDIENTE, Paciente.Estado.RESCATE],
            fecha_derivacion__lt=hoy - timedelta(days=90),
        ).count(),
        "promedio_dias_en_lista_actual": promedio_dias_desde_derivacion(activos, hoy),
    }


def ingresos_reales(queryset):
    """Pacientes con fecha de ingreso, sin contar la carga inicial.

    Quienes llegaron ya ingresados en una importación tienen como fecha de ingreso solo el
    día de la carga, no una atención nueva: contarlos distorsiona el mes en que se cargaron.
    """
    return queryset.exclude(fecha_ingreso__isnull=True).exclude(
        importacion_origen__isnull=False,
        creado_en__date=F("fecha_ingreso"),
    )


def resumen_actividad_mes(mes, anio, queryset=None):
    """Actividad ocurrida en el mes, aunque el paciente venga de otro corte."""
    if queryset is None:
        queryset = Paciente.objects.all()
    ingresos = filtrar_mes(ingresos_reales(queryset), "fecha_ingreso", mes, anio)
    egresos = filtrar_mes(
        queryset.filter(estado__in=ESTADOS_FINALES).exclude(fecha_egreso__isnull=True),
        "fecha_egreso",
        mes,
        anio,
    )
    return {
        "ingresos": ingresos.count(),
        "egresos_total": egresos.count(),
        "altas_medicas": conteo_estado(egresos, Paciente.Estado.ALTA_MEDICA),
        "egresos_voluntarios": conteo_estado(egresos, Paciente.Estado.EGRESO_VOLUNTARIO),
        "egresos_administrativos": conteo_estado(
            egresos, Paciente.Estado.EGRESO_ADMINISTRATIVO
        ),
        "abandonos": conteo_estado(egresos, Paciente.Estado.ABANDONO),
        "derivados": conteo_estado(egresos, Paciente.Estado.DERIVADO),
        "promedio_dias_hasta_ingreso": promedio_dias(ingresos, "fecha_derivacion", "fecha_ingreso"),
    }


def distribucion_por_choice(queryset, campo, choices, key):
    conteos = {
        item[campo]: item["total"]
        for item in queryset.values(campo).annotate(total=Count("id"))
    }
    return [
        {key: valor, "label": label, "total": conteos.get(valor, 0)}
        for valor, label in choices
    ]


def distribucion_por_categoria(queryset):
    """Pacientes distintos por categoría, en el orden de la planilla.

    Un paciente cuenta en todas sus categorías (por eso la suma puede superar el total de
    pacientes); si aún no tiene filas, cuenta en su categoría principal. "Mayor o igual 65" solo
    aparece si todavía quedan pacientes con ese valor.
    """
    conteos = {
        item["categoria"]: item["total"]
        for item in CategoriaPaciente.objects.filter(paciente__in=queryset)
        .values("categoria")
        .annotate(total=Count("paciente", distinct=True))
    }
    for item in queryset.filter(categorias__isnull=True).values("categoria").annotate(total=Count("id")):
        conteos[item["categoria"]] = conteos.get(item["categoria"], 0) + item["total"]
    etiquetas = dict(Paciente.Categoria.choices)
    valores = list(ORDEN_CATEGORIAS) + ([Paciente.Categoria.MAS65.value] if conteos.get(Paciente.Categoria.MAS65.value) else [])
    return [
        {"categoria": valor, "label": etiquetas.get(valor, valor), "total": conteos.get(valor, 0)}
        for valor in valores
    ]


def distribucion_por_texto(queryset, campo, key, limit=12):
    filas = (
        queryset.values(campo)
        .annotate(total=Count("id"))
        .order_by("-total", campo)[:limit]
    )
    return [
        {
            key: item[campo] or "Sin dato",
            "label": item[campo] or "Sin dato",
            "total": item["total"],
        }
        for item in filas
    ]


def reporte_por_responsable_data(mes, anio):
    """Construye el contrato JSON usado por estadisticas y exportacion Excel."""
    hoy = date.today()
    corte = Paciente.objects.filter(fecha_derivacion__month=mes, fecha_derivacion__year=anio)
    responsables = []

    for kine in Usuario.objects.filter(rol=Usuario.Rol.KINE).order_by("nombre"):
        corte_kine = corte.filter(kine_asignado=kine)
        ingresos_mes = filtrar_mes(
            ingresos_reales(Paciente.objects.filter(kine_asignado=kine)),
            "fecha_ingreso",
            mes,
            anio,
        )
        egresos_mes = filtrar_mes(
            Paciente.objects.filter(kine_asignado=kine, estado__in=ESTADOS_FINALES).exclude(
                fecha_egreso__isnull=True
            ),
            "fecha_egreso",
            mes,
            anio,
        )
        activos_corte = corte_kine.filter(estado__in=ESTADOS_ACTIVOS)
        responsables.append(
            {
                "responsable_id": kine.id,
                "responsable_nombre": kine.nombre,
                "kine_asignado": kine.id,
                "kine_asignado__nombre": kine.nombre,
                "total_asignados_corte": corte_kine.count(),
                "total": corte_kine.count(),
                "pendientes": conteo_estado(corte_kine, Paciente.Estado.PENDIENTE),
                "rescate": conteo_estado(corte_kine, Paciente.Estado.RESCATE),
                "ingresados_actuales": conteo_estado(corte_kine, Paciente.Estado.INGRESADO),
                "ingresados": conteo_estado(corte_kine, Paciente.Estado.INGRESADO),
                "ingresos_mes": ingresos_mes.count(),
                "egresos_mes": egresos_mes.count(),
                "altas_medicas_mes": conteo_estado(egresos_mes, Paciente.Estado.ALTA_MEDICA),
                "altas": conteo_estado(corte_kine, Paciente.Estado.ALTA_MEDICA),
                "egresos_voluntarios_mes": conteo_estado(
                    egresos_mes, Paciente.Estado.EGRESO_VOLUNTARIO
                ),
                "egresos_administrativos_mes": conteo_estado(
                    egresos_mes, Paciente.Estado.EGRESO_ADMINISTRATIVO
                ),
                "abandonos_mes": conteo_estado(egresos_mes, Paciente.Estado.ABANDONO),
                "derivados_mes": conteo_estado(egresos_mes, Paciente.Estado.DERIVADO),
                "promedio_dias_hasta_ingreso": promedio_dias(
                    ingresos_mes, "fecha_derivacion", "fecha_ingreso"
                ),
                "promedio_dias_en_lista_actual": promedio_dias_desde_derivacion(
                    activos_corte, hoy
                ),
            }
        )

    sin_responsable = corte.filter(kine_asignado__isnull=True)
    return {
        "mes": mes,
        "anio": anio,
        "periodo_label": periodo_label(mes, anio),
        "responsables": responsables,
        "kines": responsables,
        "sin_responsable": {
            "total_corte": sin_responsable.count(),
            "pendientes": conteo_estado(sin_responsable, Paciente.Estado.PENDIENTE),
            "rescate": conteo_estado(sin_responsable, Paciente.Estado.RESCATE),
            "sobre_90_dias": sin_responsable.filter(
                estado__in=[Paciente.Estado.PENDIENTE, Paciente.Estado.RESCATE],
                fecha_derivacion__lt=hoy - timedelta(days=90),
            ).count(),
        },
    }


def crear_excel_responsables(data):
    """Exportacion mensual por responsable CCR."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Responsables"
    ws["A1"] = "Reporte por responsable CCR"
    ws["A1"].font = Font(bold=True, size=16, color="1B5E3B")
    ws["A2"] = f"Periodo: {data['periodo_label']}"
    ws["A3"] = f"Fecha de generación: {date.today().strftime('%d/%m/%Y')}"
    headers = [
        "Responsable CCR",
        "Asignados corte",
        "Pendientes",
        "Rescate",
        "Ingresados actuales",
        "Ingresos mes",
        "Egresos mes",
        "Altas médicas",
        "Egresos voluntarios",
        "Egresos administrativos",
        "Abandonos",
        "Derivados",
        "Promedio días hasta ingreso",
        "Promedio días en lista actual",
    ]
    ws.append([])
    ws.append(headers)
    header_row = 5
    for cell in ws[header_row]:
        cell.fill = PatternFill("solid", fgColor="1B5E3B")
        cell.font = Font(bold=True, color="FFFFFF")
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)

    for item in data["responsables"]:
        fila = [
            item["responsable_nombre"] or "Sin nombre",
            item["total_asignados_corte"],
            item["pendientes"],
            item["rescate"],
            item["ingresados_actuales"],
            item["ingresos_mes"],
            item["egresos_mes"],
            item["altas_medicas_mes"],
            item["egresos_voluntarios_mes"],
            item["egresos_administrativos_mes"],
            item["abandonos_mes"],
            item["derivados_mes"],
            item["promedio_dias_hasta_ingreso"],
            item["promedio_dias_en_lista_actual"],
        ]
        ws.append([sanitizar_celda_excel(valor) for valor in fila])
    ws.freeze_panes = "A6"
    ws.auto_filter.ref = f"A{header_row}:N{max(header_row, ws.max_row)}"
    for index, width in enumerate([28, 16, 12, 12, 18, 14, 14, 14, 20, 22, 12, 12, 24, 26], start=1):
        ws.column_dimensions[ws.cell(row=1, column=index).column_letter].width = width
    return wb


class ResumenReporteView(BloqueaMedicoMixin, APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        mes, anio = obtener_mes_anio(request)
        hoy = date.today()
        corte = Paciente.objects.filter(fecha_derivacion__month=mes, fecha_derivacion__year=anio)
        return Response(
            {
                "mes": mes,
                "anio": anio,
                "periodo_label": periodo_label(mes, anio),
                "corte": resumen_corte(corte, hoy),
                "actividad_mes": resumen_actividad_mes(mes, anio),
                "por_estado": distribucion_por_choice(
                    corte, "estado", Paciente.Estado.choices, "estado"
                ),
                "por_prioridad": distribucion_por_choice(
                    corte, "prioridad", Paciente.Prioridad.choices, "prioridad"
                ),
                "por_categoria": distribucion_por_categoria(corte),
                "por_categoria_total_pacientes": corte.count(),
                "por_sector_cesfam": distribucion_por_texto(
                    corte, "sector_cesfam", "sector_cesfam"
                ),
                "por_sector_oficial": distribucion_por_texto(
                    corte, "sector_oficial", "sector_oficial"
                ),
                "por_diagnostico": distribucion_por_texto(
                    corte, "diagnostico", "diagnostico"
                ),
            }
        )


class PorKineReporteView(BloqueaMedicoMixin, APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        mes, anio = obtener_mes_anio(request)
        return Response(reporte_por_responsable_data(mes, anio))


class PorResponsableExportarView(BloqueaMedicoMixin, APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        mes, anio = obtener_mes_anio(request)
        data = reporte_por_responsable_data(mes, anio)
        workbook = crear_excel_responsables(data)
        return excel_response(workbook, f"reporte-responsables-ccr-{anio}-{mes:02d}.xlsx")


class SerieMensualReporteView(BloqueaMedicoMixin, APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        anio = obtener_anio(request)
        meses = []
        for mes in range(1, 13):
            corte = Paciente.objects.filter(fecha_derivacion__month=mes, fecha_derivacion__year=anio)
            actividad = resumen_actividad_mes(mes, anio)
            meses.append(
                {
                    "mes": mes,
                    "periodo_label": periodo_label(mes, anio),
                    "total_derivados": corte.count(),
                    "ingresos": actividad["ingresos"],
                    "egresos_total": actividad["egresos_total"],
                    "rescates_actuales": conteo_estado(corte, Paciente.Estado.RESCATE),
                    "abandonos": actividad["abandonos"],
                    "altas_medicas": actividad["altas_medicas"],
                    "egresos_voluntarios": actividad["egresos_voluntarios"],
                    "egresos_administrativos": actividad["egresos_administrativos"],
                    "derivados": actividad["derivados"],
                }
            )
        return Response({"anio": anio, "meses": meses})
