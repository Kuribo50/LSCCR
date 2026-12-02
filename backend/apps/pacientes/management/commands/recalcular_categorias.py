"""Recalcula la categoría principal de los pacientes a partir de su diagnóstico (sin la edad).

Uso:
    manage.py recalcular_categorias                                   # solo muestra lo que haría
    manage.py recalcular_categorias --aplicar --respaldo RUTA.csv
    manage.py recalcular_categorias --revisar RUTA.csv                # lista las líneas a revisar

Solo cambian dos grupos: los pacientes con "Mayor o igual 65" (dato de edad, no categoría) y
los que hoy son Otros neuros pero su primer diagnóstico es de Neuro prioritarios por catálogo.
A los demás no se les cambia nada: los que no coinciden con su diagnóstico solo se listan.

Los CSV traen RUT de pacientes: deben guardarse fuera del repositorio y no se sobrescriben.
"""

import csv
from collections import Counter
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.pacientes.categorias import (
    FUENTES_RECONOCIDAS,
    a_revisar,
    cargar_catalogo,
    clasificar_diagnostico,
    sincronizar_categorias,
)
from apps.pacientes.models import MovimientoPaciente, Paciente

C = Paciente.Categoria


class Command(BaseCommand):
    help = "Recalcula las categorías por diagnóstico, sin la edad (simula salvo --aplicar)."

    def add_arguments(self, parser):
        parser.add_argument("--aplicar", action="store_true", help="Escribe los cambios (por defecto solo simula).")
        parser.add_argument("--respaldo", help="CSV con la categoría previa (obligatorio con --aplicar).")
        parser.add_argument("--revisar", help="CSV con las líneas de diagnóstico a revisar.")

    def handle(self, *args, **opts):
        ruta_respaldo = self._validar_ruta(opts["respaldo"], "--respaldo") if opts["aplicar"] else None
        ruta_revisar = self._validar_ruta(opts["revisar"], "--revisar") if opts["revisar"] else None

        catalogo = cargar_catalogo()
        cambios: list[tuple[int, str, str, str, str]] = []  # (id, rut, estado, previa, nueva)
        a_revisar_filas: list[tuple[str, int, str, str, str]] = []  # (rut, id, línea, categoría, fuente)
        incoherentes: list[int] = []
        pacientes_a_revisar = set()

        for pk, rut, estado, categoria, diagnostico in Paciente.objects.order_by("id").values_list(
            "id", "rut", "estado", "categoria", "diagnostico"
        ):
            clasificaciones = clasificar_diagnostico(diagnostico, catalogo)
            # La primera línea reconocida decide; si ninguna se reconoce, Otros neuros (o sin categoría si no hay diagnóstico).
            principal = next(
                (c.categoria for c in clasificaciones if c.fuente in FUENTES_RECONOCIDAS),
                C.OTROS_NEUROS.value if clasificaciones else C.BORRADOR.value,
            )
            for clasificacion in clasificaciones:
                if a_revisar(clasificacion):
                    a_revisar_filas.append((rut, pk, clasificacion.texto, clasificacion.categoria, clasificacion.fuente))
                    pacientes_a_revisar.add(pk)

            es_neuro_prioritario = (
                categoria == C.OTROS_NEUROS
                and clasificaciones
                and clasificaciones[0].categoria == C.NEURO_PRIORITARIOS
                and clasificaciones[0].fuente == "CATALOGO"
            )
            if categoria == C.MAS65 or es_neuro_prioritario:
                if principal != categoria:
                    cambios.append((pk, rut, estado, str(categoria), principal))
                continue
            reconocidas = [c.categoria for c in clasificaciones if c.fuente in FUENTES_RECONOCIDAS]
            if reconocidas and categoria != C.BORRADOR and categoria not in reconocidas:
                incoherentes.append(pk)

        self._informar(cambios, a_revisar_filas, pacientes_a_revisar, incoherentes)

        if ruta_revisar:
            self._escribir_csv(
                ruta_revisar, ["rut", "id", "diagnostico_linea", "categoria_propuesta", "fuente"], a_revisar_filas
            )
        if not opts["aplicar"]:
            self.stdout.write(self.style.WARNING("Simulación: no se cambió nada. Usa --aplicar --respaldo RUTA para escribir."))
            return

        self._escribir_csv(ruta_respaldo, ["rut", "id", "categoria_previa"], [(rut, pk, previa) for pk, rut, _e, previa, _n in cambios])
        with transaction.atomic():
            for pk, _rut, estado, previa, nueva in cambios:
                Paciente.objects.filter(pk=pk).update(categoria=nueva)
                sincronizar_categorias(Paciente.objects.get(pk=pk), catalogo)
                MovimientoPaciente.objects.create(
                    paciente_id=pk,
                    usuario=None,
                    estado_anterior=estado,
                    estado_nuevo=estado,
                    notas=f"Categoría recalculada: {previa} → {nueva}.",
                )
        self.stdout.write(self.style.SUCCESS(f"Aplicado: {len(cambios)} pacientes. Respaldo en {ruta_respaldo}."))

    def _informar(self, cambios, a_revisar_filas, pacientes_a_revisar, incoherentes):
        etiquetas = dict(Paciente.Categoria.choices)

        def etiqueta(valor):
            return etiquetas.get(valor, valor)

        self.stdout.write(f"Pacientes que cambian: {len(cambios)}")
        for (previa, nueva), cantidad in sorted(Counter((c[3], c[4]) for c in cambios).items()):
            self.stdout.write(f"  {etiqueta(previa)} → {etiqueta(nueva)}: {cantidad}")
        self.stdout.write(f"Pacientes con líneas a revisar: {len(pacientes_a_revisar)}")
        lineas = Counter((fila[2], fila[3], fila[4]) for fila in a_revisar_filas)
        for (texto, categoria, fuente), cantidad in lineas.most_common(30):
            self.stdout.write(f"  {cantidad:4d}  {texto}  → {etiqueta(categoria)} ({fuente})")
        if len(lineas) > 30:
            self.stdout.write(f"  … y {len(lineas) - 30} líneas distintas más (usa --revisar para verlas todas)")
        self.stdout.write(
            f"Con otra categoría que no coincide con su diagnóstico: {len(incoherentes)} (ids: "
            + ", ".join(str(pk) for pk in incoherentes[:40])
            + (" …" if len(incoherentes) > 40 else "")
            + ")"
        )

    def _validar_ruta(self, valor, opcion: str) -> Path:
        if not valor:
            raise CommandError(f"Con --aplicar debes indicar {opcion} RUTA.csv.")
        ruta = Path(valor).resolve()
        if Path(settings.BASE_DIR).resolve().parent in ruta.parents:
            raise CommandError(f"{opcion} trae RUT de pacientes: guárdalo fuera del repositorio.")
        if ruta.exists():
            raise CommandError(f"{opcion} ya existe: elige otra ruta para no perder el archivo anterior.")
        return ruta

    def _escribir_csv(self, ruta: Path, columnas: list[str], filas) -> None:
        with open(ruta, "x", encoding="utf-8", newline="") as archivo:
            escritor = csv.writer(archivo)
            escritor.writerow(columnas)
            escritor.writerows(filas)
