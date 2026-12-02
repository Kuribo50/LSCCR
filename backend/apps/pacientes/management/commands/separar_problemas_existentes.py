"""Convierte diagnósticos de varias líneas en problemas por confirmar (simulación por defecto).

Uso:
    manage.py separar_problemas_existentes                      # solo lista lo que haría
    manage.py separar_problemas_existentes --aplicar --respaldo RUTA.csv

El respaldo trae RUT y nombres de pacientes: debe guardarse fuera del repositorio.
"""

import csv
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.pacientes.models import MovimientoPaciente, Paciente, ProblemaPaciente
from apps.pacientes.categorias import cargar_catalogo, sincronizar_categorias
from apps.pacientes.services import ESTADOS_FINALES, categorias_clinicas, separar_lineas_diagnostico

MARCA_ALERTA = "varias categor"


class Command(BaseCommand):
    help = "Separa los diagnósticos de varias líneas en problemas por confirmar (simula salvo --aplicar)."

    def add_arguments(self, parser):
        parser.add_argument("--aplicar", action="store_true", help="Escribe los cambios (por defecto solo simula).")
        parser.add_argument(
            "--todos",
            action="store_true",
            help="Incluye cualquier paciente con más de una línea, no solo los del aviso 'varias categorías'.",
        )
        parser.add_argument("--respaldo", help="CSV con el diagnóstico y la alerta previos (obligatorio con --aplicar).")

    def handle(self, *args, **opts):
        ruta = self._validar_respaldo(opts) if opts["aplicar"] else None
        candidatos = []
        for paciente in Paciente.objects.exclude(diagnostico="").exclude(estado__in=ESTADOS_FINALES).order_by("id"):
            if not opts["todos"] and MARCA_ALERTA not in (paciente.alerta or "").lower():
                continue
            principal, otras = separar_lineas_diagnostico(paciente.diagnostico, paciente.categoria)
            if otras:
                candidatos.append((paciente, principal, otras))

        for paciente, principal, otras in candidatos:
            self.stdout.write(f"{paciente.rut}  {paciente.nombre}  principal: {principal}")
            for linea in otras:
                self.stdout.write(f"    problema: {linea}")

        if not opts["aplicar"]:
            self.stdout.write(self.style.WARNING(
                f"Simulación: {len(candidatos)} pacientes, {sum(len(o) for _, _, o in candidatos)} problemas. "
                "Usa --aplicar --respaldo RUTA para escribir."
            ))
            return

        self._escribir_respaldo(ruta, candidatos)
        catalogo = cargar_catalogo()  # una sola lectura para todos los pacientes
        with transaction.atomic():
            for paciente, principal, otras in candidatos:
                self._aplicar(paciente, principal, otras, catalogo)
        self.stdout.write(self.style.SUCCESS(f"Aplicado: {len(candidatos)} pacientes. Respaldo en {ruta}."))

    def _validar_respaldo(self, opts) -> Path:
        if not opts["respaldo"]:
            raise CommandError("Con --aplicar debes indicar --respaldo RUTA.csv.")
        ruta = Path(opts["respaldo"]).resolve()
        raiz_repo = Path(settings.BASE_DIR).resolve().parent
        if raiz_repo in ruta.parents:
            raise CommandError("El respaldo trae RUT y nombres: guárdalo fuera del repositorio.")
        if ruta.exists():
            raise CommandError("El respaldo ya existe: elige otra ruta para no perder el anterior.")
        return ruta

    def _escribir_respaldo(self, ruta: Path, candidatos) -> None:
        with open(ruta, "x", encoding="utf-8", newline="") as archivo:
            escritor = csv.writer(archivo)
            escritor.writerow(["rut", "id", "diagnostico_previo", "alerta_previa"])
            for paciente, _principal, _otras in candidatos:
                escritor.writerow([paciente.rut, paciente.id, paciente.diagnostico, paciente.alerta])

    def _aplicar(self, paciente: Paciente, principal: str, otras: list[str], catalogo: dict[str, str]) -> None:
        for linea in otras:
            clinicas = categorias_clinicas(linea, catalogo)
            ProblemaPaciente.objects.create(
                paciente=paciente,
                diagnostico=linea,
                categoria=clinicas[0] if clinicas else Paciente.Categoria.BORRADOR,
                fecha_derivacion=paciente.fecha_derivacion,
            )
        campos = {"diagnostico": principal}
        if MARCA_ALERTA in (paciente.alerta or "").lower():
            campos["alerta"] = ""
        Paciente.objects.filter(pk=paciente.pk).update(**campos)
        sincronizar_categorias(Paciente.objects.get(pk=paciente.pk), catalogo)
        MovimientoPaciente.objects.create(
            paciente=paciente,
            usuario=None,
            estado_anterior=paciente.estado,
            estado_nuevo=paciente.estado,
            notas="Problemas separados del diagnóstico: " + "; ".join(otras) + ".",
        )
