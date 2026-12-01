"""Carga el catálogo diagnóstico → categoría desde la hoja `CATEGORÍAS` de la planilla.

Uso:
    manage.py sembrar_catalogo_categorias ARCHIVO.xlsx                 # solo muestra lo que haría
    manage.py sembrar_catalogo_categorias ARCHIVO.xlsx --aplicar
    manage.py sembrar_catalogo_categorias ARCHIVO.xlsx --aplicar --reemplazar-demo

Las filas del catálogo que no están en la tabla (por ejemplo las de demostración) solo se
borran con `--reemplazar-demo`.
"""

from collections import Counter

from django.core.management.base import BaseCommand
from django.db import transaction

from apps.pacientes.categorias import ORDEN_CATEGORIAS, leer_tabla_categorias, normalizar_diagnostico
from apps.pacientes.models import DiagnosticoCatalogo, Paciente


class Command(BaseCommand):
    help = "Siembra el catálogo de categorías desde la hoja CATEGORÍAS de la planilla (simula salvo --aplicar)."

    def add_arguments(self, parser):
        parser.add_argument("archivo", help="Ruta del Excel con la hoja CATEGORÍAS.")
        parser.add_argument("--aplicar", action="store_true", help="Escribe los cambios (por defecto solo simula).")
        parser.add_argument(
            "--reemplazar-demo", action="store_true",
            help="Borra las filas del catálogo que no están en la tabla de la planilla.",
        )

    def handle(self, *args, **opts):
        tabla = leer_tabla_categorias(opts["archivo"])
        por_clave: dict[str, list[tuple[int, str]]] = {}
        for pk, diagnostico, categoria in DiagnosticoCatalogo.objects.order_by("pk").values_list(
            "pk", "diagnostico", "categoria"
        ):
            por_clave.setdefault(normalizar_diagnostico(diagnostico), []).append((pk, categoria))

        crear = [d for d in tabla if d not in por_clave]
        actualizar = [d for d, c in tabla.items() if d in por_clave and por_clave[d][0][1] != c]
        sin_cambios = len(tabla) - len(crear) - len(actualizar)
        fuera = {d: filas for d, filas in por_clave.items() if d not in tabla}

        etiquetas = dict(Paciente.Categoria.choices)
        conteo = Counter(tabla.values())
        self.stdout.write(f"Tabla de la planilla: {len(tabla)} diagnósticos")
        for categoria in ORDEN_CATEGORIAS:
            if conteo.get(categoria):
                self.stdout.write(f"  {etiquetas.get(categoria, categoria)}: {conteo[categoria]}")
        self.stdout.write(f"Catálogo: crearía {len(crear)}, actualizaría {len(actualizar)}, sin cambios {sin_cambios}")
        if fuera:
            self.stdout.write(f"Filas del catálogo que no están en la tabla ({len(fuera)}):")
            for diagnostico, filas in sorted(fuera.items()):
                self.stdout.write(f"  {diagnostico} -> {etiquetas.get(filas[0][1], filas[0][1])}")

        if not opts["aplicar"]:
            self.stdout.write(self.style.WARNING("Simulación: no se escribió nada. Usa --aplicar para sembrar."))
            return

        with transaction.atomic():
            for diagnostico, categoria in tabla.items():
                filas = por_clave.get(diagnostico)
                if filas:
                    principal, *repetidas = [pk for pk, _ in filas]
                    DiagnosticoCatalogo.objects.filter(pk=principal).update(diagnostico=diagnostico, categoria=categoria)
                    if repetidas:
                        DiagnosticoCatalogo.objects.filter(pk__in=repetidas).delete()
                else:
                    DiagnosticoCatalogo.objects.create(diagnostico=diagnostico, categoria=categoria)
            borradas = 0
            if opts["reemplazar_demo"]:
                pks = [pk for filas in fuera.values() for pk, _ in filas]
                borradas = DiagnosticoCatalogo.objects.filter(pk__in=pks).delete()[0]
        self.stdout.write(self.style.SUCCESS(f"Catálogo sembrado: {len(tabla)} diagnósticos, {borradas} filas borradas."))
