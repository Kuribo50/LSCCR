from django.test import TestCase

from apps.pacientes.categorias import categorias_del_aviso, sincronizar_pacientes
from apps.pacientes.diagnosticos import _renombrar_en_pacientes
from apps.pacientes.models import Paciente
from apps.pacientes.test_problemas import crear_paciente


def categorias(paciente):
    return sorted(paciente.categorias.values_list("categoria", flat=True))


class CambioDeCategoriaPrincipalTests(TestCase):
    def test_cambiar_la_categoria_principal_sincroniza_las_filas(self):
        paciente = crear_paciente(diagnostico="Lumbago", categoria="LUMBAGOS")
        self.assertEqual(categorias(paciente), ["LUMBAGOS"])
        paciente.categoria = "HOMBROS"
        paciente.save()
        self.assertEqual(categorias(paciente), ["HOMBROS", "LUMBAGOS"])

    def test_corregir_la_categoria_incoherente_quita_la_fila_de_la_planilla(self):
        paciente = crear_paciente(diagnostico="Lumbago", categoria="HOMBROS")
        self.assertIn("HOMBROS", categorias(paciente))
        paciente.categoria = "LUMBAGOS"
        paciente.save()
        self.assertEqual(categorias(paciente), ["LUMBAGOS"])


class AvisoDePlanillaTests(TestCase):
    def test_mayor_65_y_no_categorizado_no_son_categorias_del_aviso(self):
        reconocidas, desconocidas = categorias_del_aviso(
            "Aparece en varias categorías de la planilla (Lumbagos, Mayor o igual 65, No categorizado): confirmar."
        )
        self.assertEqual(reconocidas, ["LUMBAGOS"])
        self.assertEqual(len(desconocidas), 2)


class SincronizarVariosPacientesTests(TestCase):
    def test_sincroniza_los_pacientes_dados_tras_un_update(self):
        paciente = crear_paciente(diagnostico="Lumbago")
        Paciente.objects.filter(pk=paciente.pk).update(diagnostico="Lumbago\nHOMBRO DOLOROSO")
        self.assertEqual(categorias(paciente), ["LUMBAGOS"])
        sincronizar_pacientes([paciente.pk])
        self.assertEqual(categorias(paciente), ["HOMBROS", "LUMBAGOS"])

    def test_renombrar_un_diagnostico_del_catalogo_actualiza_las_categorias(self):
        paciente = crear_paciente(diagnostico="LUMBAGO")
        _renombrar_en_pacientes("LUMBAGO", "HOMBRO DOLOROSO")
        paciente.refresh_from_db()
        self.assertEqual(paciente.diagnostico, "HOMBRO DOLOROSO")
        self.assertIn("HOMBROS", categorias(paciente))
