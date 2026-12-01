from datetime import date

from django.test import TestCase

from apps.pacientes.models import Paciente, ProblemaPaciente
from apps.pacientes.services import categorias_clinicas


def crear_paciente(**extra):
    datos = dict(
        id_ccr=f"P{Paciente.objects.count() + 1:05d}",
        fecha_derivacion=date(2025, 7, 2),
        nombre="PACIENTE PRUEBA",
        rut="111111111",
        edad=50,
        diagnostico="Lumbago",
        profesional="KINESIOLOGO",
        prioridad=Paciente.Prioridad.ALTA,
        categoria=Paciente.Categoria.LUMBAGOS,
    )
    datos.update(extra)
    return Paciente.objects.create(**datos)


class CategoriasClinicasTests(TestCase):
    def test_separa_lineas_y_conserva_orden(self):
        resultado = categorias_clinicas("LUMBAGO\nCOXARTROSIS\nPARALISIS DEL BELL")
        self.assertEqual(resultado[:2], ["LUMBAGOS", "OA_MENOS65"])

    def test_ignora_sin_clasificar_y_repetidos(self):
        self.assertEqual(categorias_clinicas("XYZ\nGonartrosis\nCoxartrosis"), ["OA_MENOS65"])

    def test_texto_vacio(self):
        self.assertEqual(categorias_clinicas(""), [])


class ProblemaPacienteModelTests(TestCase):
    def test_se_crea_por_confirmar_por_defecto(self):
        paciente = crear_paciente()
        problema = ProblemaPaciente.objects.create(
            paciente=paciente,
            diagnostico="Hombro doloroso",
            categoria=Paciente.Categoria.HOMBROS,
            fecha_derivacion=date(2025, 7, 9),
        )
        self.assertEqual(problema.estado, "POR_CONFIRMAR")
        self.assertEqual(paciente.problemas.count(), 1)
