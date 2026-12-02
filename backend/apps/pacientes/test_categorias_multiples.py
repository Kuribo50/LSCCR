from django.db import IntegrityError, transaction
from django.test import TestCase

from apps.pacientes.models import CategoriaPaciente, Paciente
from apps.pacientes.test_problemas import crear_paciente


class CategoriaPacienteModeloTests(TestCase):
    def test_se_crea_con_origen_diagnostico_y_sin_revisar_por_defecto(self):
        paciente = crear_paciente()
        fila = CategoriaPaciente.objects.create(paciente=paciente, categoria="LUMBAGOS")
        self.assertEqual(fila.origen, CategoriaPaciente.Origen.DIAGNOSTICO)
        self.assertFalse(fila.a_revisar)
        self.assertEqual(fila.motivo, "")
        self.assertEqual(paciente.categorias.count(), 1)

    def test_no_admite_la_misma_categoria_dos_veces_para_un_paciente(self):
        paciente = crear_paciente()
        CategoriaPaciente.objects.create(paciente=paciente, categoria="LUMBAGOS")
        with self.assertRaises(IntegrityError), transaction.atomic():
            CategoriaPaciente.objects.create(paciente=paciente, categoria="LUMBAGOS")

    def test_dos_pacientes_pueden_tener_la_misma_categoria(self):
        a = crear_paciente(rut="111111111")
        b = crear_paciente(rut="222222222")
        CategoriaPaciente.objects.create(paciente=a, categoria="LUMBAGOS")
        CategoriaPaciente.objects.create(paciente=b, categoria="LUMBAGOS")
        self.assertEqual(CategoriaPaciente.objects.filter(categoria="LUMBAGOS").count(), 2)

    def test_se_borra_con_el_paciente(self):
        paciente = crear_paciente()
        CategoriaPaciente.objects.create(paciente=paciente, categoria="LUMBAGOS")
        Paciente.objects.filter(pk=paciente.pk).delete()
        self.assertEqual(CategoriaPaciente.objects.count(), 0)


from types import SimpleNamespace

from django.test import SimpleTestCase

from apps.pacientes.categorias import categorias_ordenadas, sincronizar_categorias
from apps.pacientes.models import DiagnosticoCatalogo
from apps.pacientes.test_problemas import crear_problema


def filas_de(paciente):
    return {fila.categoria: fila for fila in paciente.categorias.all()}


class SincronizarCategoriasTests(TestCase):
    def setUp(self):
        for diagnostico, categoria in (
            ("LUMBAGO", "LUMBAGOS"), ("COXARTROSIS", "OA_MENOS65"), ("ACV", "NEURO_PRIORITARIOS"),
        ):
            DiagnosticoCatalogo.objects.create(diagnostico=diagnostico, categoria=categoria)

    def test_diagnostico_de_dos_lineas_crea_dos_filas(self):
        paciente = crear_paciente(diagnostico="LUMBAGO\nCOXARTROSIS", categoria="LUMBAGOS")
        sincronizar_categorias(paciente)
        filas = filas_de(paciente)
        self.assertEqual(set(filas), {"LUMBAGOS", "OA_MENOS65"})
        self.assertTrue(all(f.origen == "DIAGNOSTICO" and not f.a_revisar for f in filas.values()))

    def test_una_linea_repetida_no_duplica(self):
        paciente = crear_paciente(diagnostico="LUMBAGO\nlumbago", categoria="LUMBAGOS")
        sincronizar_categorias(paciente)
        self.assertEqual(paciente.categorias.count(), 1)

    def test_cambiar_el_diagnostico_actualiza_las_filas(self):
        paciente = crear_paciente(diagnostico="LUMBAGO\nCOXARTROSIS", categoria="LUMBAGOS")
        sincronizar_categorias(paciente)
        Paciente.objects.filter(pk=paciente.pk).update(diagnostico="LUMBAGO")
        paciente.refresh_from_db()
        sincronizar_categorias(paciente)
        self.assertEqual(set(filas_de(paciente)), {"LUMBAGOS"})

    def test_un_problema_abierto_suma_su_categoria(self):
        paciente = crear_paciente(diagnostico="LUMBAGO", categoria="LUMBAGOS")
        crear_problema(paciente, categoria="HOMBROS", estado="POR_TOMAR")
        sincronizar_categorias(paciente)
        filas = filas_de(paciente)
        self.assertEqual(set(filas), {"LUMBAGOS", "HOMBROS"})
        self.assertFalse(filas["HOMBROS"].a_revisar)

    def test_un_problema_cerrado_no_cuenta(self):
        paciente = crear_paciente(diagnostico="LUMBAGO", categoria="LUMBAGOS")
        crear_problema(paciente, categoria="HOMBROS", estado="CERRADO")
        sincronizar_categorias(paciente)
        self.assertEqual(set(filas_de(paciente)), {"LUMBAGOS"})

    def test_reglas_y_por_defecto_quedan_a_revisar_y_el_catalogo_no(self):
        por_reglas = crear_paciente(rut="111111111", diagnostico="Cervicalgia", categoria="LUMBAGOS")
        sincronizar_categorias(por_reglas)
        fila = filas_de(por_reglas)["LUMBAGOS"]
        self.assertTrue(fila.a_revisar)
        self.assertEqual(fila.motivo, "Coincidencia parcial con el diagnóstico (reglas)")

        por_defecto = crear_paciente(rut="222222222", diagnostico="ZZZ RARO", categoria="OTROS_NEUROS")
        sincronizar_categorias(por_defecto)
        fila = filas_de(por_defecto)["OTROS_NEUROS"]
        self.assertTrue(fila.a_revisar)
        self.assertEqual(fila.motivo, "Diagnóstico fuera de la tabla de categorías")

        del_catalogo = crear_paciente(rut="333333333", diagnostico="LUMBAGO", categoria="LUMBAGOS")
        sincronizar_categorias(del_catalogo)
        self.assertFalse(filas_de(del_catalogo)["LUMBAGOS"].a_revisar)

    def test_si_una_categoria_viene_del_catalogo_en_otra_linea_no_queda_a_revisar(self):
        paciente = crear_paciente(diagnostico="Cervicalgia\nLUMBAGO", categoria="LUMBAGOS")
        sincronizar_categorias(paciente)
        self.assertFalse(filas_de(paciente)["LUMBAGOS"].a_revisar)

    def test_no_borra_ni_duplica_filas_manuales_o_de_planilla(self):
        paciente = crear_paciente(diagnostico="LUMBAGO\nCOXARTROSIS", categoria="LUMBAGOS")
        CategoriaPaciente.objects.create(paciente=paciente, categoria="SDT", origen="MANUAL")
        CategoriaPaciente.objects.create(paciente=paciente, categoria="AATT", origen="PLANILLA", a_revisar=True)
        CategoriaPaciente.objects.create(paciente=paciente, categoria="OA_MENOS65", origen="MANUAL")
        sincronizar_categorias(paciente)
        filas = filas_de(paciente)
        self.assertEqual(set(filas), {"LUMBAGOS", "OA_MENOS65", "SDT", "AATT"})
        self.assertEqual(filas["OA_MENOS65"].origen, "MANUAL")
        self.assertEqual(filas["AATT"].origen, "PLANILLA")
        self.assertTrue(filas["AATT"].a_revisar)
        self.assertEqual(paciente.categorias.filter(categoria="OA_MENOS65").count(), 1)

    def test_la_categoria_guardada_incoherente_queda_como_planilla_a_revisar(self):
        paciente = crear_paciente(diagnostico="LUMBAGO", categoria="HOMBROS")
        sincronizar_categorias(paciente)
        filas = filas_de(paciente)
        self.assertEqual(set(filas), {"LUMBAGOS", "HOMBROS"})
        self.assertEqual(filas["LUMBAGOS"].origen, "DIAGNOSTICO")
        self.assertEqual(filas["HOMBROS"].origen, "PLANILLA")
        self.assertTrue(filas["HOMBROS"].a_revisar)
        self.assertEqual(filas["HOMBROS"].motivo, "La categoría guardada no coincide con el diagnóstico")
        paciente.refresh_from_db()
        self.assertEqual(paciente.categoria, "HOMBROS")

    def test_categoria_guardada_borrador_o_mas65_no_agrega_fila(self):
        for rut, categoria in (("111111111", "BORRADOR"), ("222222222", "MAS65")):
            paciente = crear_paciente(rut=rut, diagnostico="LUMBAGO", categoria=categoria)
            sincronizar_categorias(paciente)
            self.assertEqual(set(filas_de(paciente)), {"LUMBAGOS"})

    def test_nunca_modifica_la_categoria_del_paciente(self):
        paciente = crear_paciente(diagnostico="LUMBAGO", categoria="MAS65")
        sincronizar_categorias(paciente)
        paciente.refresh_from_db()
        self.assertEqual(paciente.categoria, "MAS65")

    def test_es_idempotente(self):
        paciente = crear_paciente(diagnostico="Cervicalgia\nCOXARTROSIS", categoria="HOMBROS")
        sincronizar_categorias(paciente)
        antes = sorted(paciente.categorias.values_list("id", "categoria", "origen", "a_revisar", "motivo"))
        sincronizar_categorias(paciente)
        despues = sorted(paciente.categorias.values_list("id", "categoria", "origen", "a_revisar", "motivo"))
        self.assertEqual(antes, despues)


class CategoriasOrdenadasTests(SimpleTestCase):
    def test_ordena_segun_la_planilla_y_deja_las_desconocidas_al_final(self):
        filas = [SimpleNamespace(categoria=c) for c in ("SDT", "AATT", "OA_MENOS65", "MAS65")]
        self.assertEqual([f.categoria for f in categorias_ordenadas(filas)], ["AATT", "OA_MENOS65", "SDT", "MAS65"])
