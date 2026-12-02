"""Lista (solo lectura) los pacientes marcados "Aparece en varias categorías de la planilla".

Muestra categoría actual, diagnóstico, profesional que deriva, responsable y grupos,
para decidir con datos reales cómo corregirlos. No modifica nada.
"""
import csv
import sys

from django.core.management.base import BaseCommand

from apps.pacientes.models import Paciente


class Command(BaseCommand):
    help = "Lista pacientes con alerta de varias categorías en la planilla (solo lectura)."

    def add_arguments(self, parser):
        parser.add_argument("--csv", action="store_true", help="Salida en CSV (para Excel).")
        parser.add_argument("--texto", default="varias categor", help="Texto a buscar en la alerta.")

    def handle(self, *args, **opts):
        qs = (
            Paciente.objects.filter(alerta__icontains=opts["texto"])
            .select_related("kine_asignado")
            .prefetch_related("membresias_grupo__grupo")
            .order_by("categoria", "nombre")
        )
        filas = []
        for p in qs:
            grupos = [m.grupo.nombre for m in p.membresias_grupo.all() if getattr(m.grupo, "nombre", None)]
            responsable = ""
            if p.kine_asignado:
                responsable = p.kine_asignado.nombre
            filas.append([
                p.rut, p.nombre, p.get_estado_display(), p.get_categoria_display(),
                p.diagnostico, p.profesional, responsable,
                "; ".join(grupos) or "SIN GRUPO",
                " | ".join(l.strip() for l in p.alerta.splitlines() if l.strip()),
            ])

        cab = ["RUT", "Nombre", "Estado", "Categoría", "Diagnóstico", "Profesional que deriva",
               "Responsable", "Grupos", "Alerta"]
        if opts["csv"]:
            w = csv.writer(sys.stdout)
            w.writerow(cab)
            w.writerows(filas)
            return

        for f in filas:
            self.stdout.write(f"{f[0]}  {f[1]}  [{f[2]}]  cat={f[3]}  grupos={f[7]}")
            self.stdout.write(f"    dx: {f[4]}")
            self.stdout.write(f"    deriva: {f[5]} | responsable: {f[6] or 'sin responsable'}")
            self.stdout.write(f"    alerta: {f[8]}")
        sin_grupo = sum(1 for f in filas if f[7] == "SIN GRUPO")
        self.stdout.write(self.style.SUCCESS(f"\nTotal: {len(filas)} | sin grupo: {sin_grupo}"))
