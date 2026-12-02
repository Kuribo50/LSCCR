"""Rellena las categorías de los pacientes existentes (tabla `CategoriaPaciente`).

Uso:
    manage.py rellenar_categorias              # simula: cuenta lo que haría y no escribe nada
    manage.py rellenar_categorias --aplicar

Para cada paciente sincroniza las categorías de su diagnóstico y de sus problemas abiertos y suma,
como filas de origen PLANILLA a revisar, las que nombra el aviso "Aparece en varias categorías de la
planilla (A, B)". No modifica `Paciente.categoria` ni `Paciente.alerta`. Es idempotente.
La simulación corre lo mismo que `--aplicar` dentro de una transacción que se deshace, así que sus
conteos son los reales.
"""

from collections import Counter

from django.core.management.base import BaseCommand
from django.db import transaction

from apps.pacientes.categorias import (
    MOTIVO_AVISO_PLANILLA,
    cargar_catalogo,
    categorias_del_aviso,
    sincronizar_categorias,
)
from apps.pacientes.models import CategoriaPaciente, Paciente


class Command(BaseCommand):
    help = "Rellena las categorías de los pacientes existentes (simula salvo --aplicar)."

    def add_arguments(self, parser):
        parser.add_argument("--aplicar", action="store_true", help="Escribe los cambios (por defecto solo simula).")

    def handle(self, *args, **opts):
        antes = Counter(CategoriaPaciente.objects.values_list("origen", flat=True))
        catalogo = cargar_catalogo()
        desconocidos: Counter = Counter()
        recorridos = 0

        with transaction.atomic():
            for paciente in Paciente.objects.order_by("id"):
                recorridos += 1
                sincronizar_categorias(paciente, catalogo)
                reconocidas, sin_reconocer = categorias_del_aviso(paciente.alerta)
                desconocidos.update(sin_reconocer)
                tiene = set(CategoriaPaciente.objects.filter(paciente=paciente).values_list("categoria", flat=True))
                for categoria in reconocidas:
                    if categoria not in tiene:
                        CategoriaPaciente.objects.create(
                            paciente=paciente, categoria=categoria, origen=CategoriaPaciente.Origen.PLANILLA,
                            a_revisar=True, motivo=MOTIVO_AVISO_PLANILLA,
                        )
            despues = Counter(CategoriaPaciente.objects.values_list("origen", flat=True))
            con_revision = CategoriaPaciente.objects.filter(a_revisar=True).values("paciente_id").distinct().count()
            if not opts["aplicar"]:
                transaction.set_rollback(True)

        nuevas = {origen: despues[origen] - antes[origen] for origen in ("DIAGNOSTICO", "PLANILLA", "MANUAL")}
        self.stdout.write(f"Pacientes recorridos: {recorridos}")
        self.stdout.write(f"Filas nuevas: DIAGNOSTICO {nuevas['DIAGNOSTICO']}, PLANILLA {nuevas['PLANILLA']}")
        self.stdout.write(f"Pacientes con alguna categoría a revisar: {con_revision}")
        if desconocidos:
            self.stdout.write("Nombres de aviso que no se reconocen: " + ", ".join(sorted(desconocidos)))
        if opts["aplicar"]:
            self.stdout.write(self.style.SUCCESS("Aplicado."))
        else:
            self.stdout.write(self.style.WARNING("Simulación: no se escribió nada. Usa --aplicar para rellenar."))
