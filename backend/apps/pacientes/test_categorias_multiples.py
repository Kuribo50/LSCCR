from django.db import IntegrityError, transaction
from django.test import TestCase

from apps.pacientes.models import CategoriaPaciente, Paciente
from apps.pacientes.test_problemas import crear_paciente


def paciente_sin_filas(**extra):
    """Un paciente sin filas de categoría (las señales crean la suya al guardarlo)."""
    paciente = crear_paciente(**extra)
    paciente.categorias.all().delete()
    return paciente


class CategoriaPacienteModeloTests(TestCase):
    def test_se_crea_con_origen_diagnostico_y_sin_revisar_por_defecto(self):
        paciente = paciente_sin_filas()
        fila = CategoriaPaciente.objects.create(paciente=paciente, categoria="LUMBAGOS")
        self.assertEqual(fila.origen, CategoriaPaciente.Origen.DIAGNOSTICO)
        self.assertFalse(fila.a_revisar)
        self.assertEqual(fila.motivo, "")
        self.assertEqual(paciente.categorias.count(), 1)

    def test_no_admite_la_misma_categoria_dos_veces_para_un_paciente(self):
        paciente = paciente_sin_filas()
        CategoriaPaciente.objects.create(paciente=paciente, categoria="LUMBAGOS")
        with self.assertRaises(IntegrityError), transaction.atomic():
            CategoriaPaciente.objects.create(paciente=paciente, categoria="LUMBAGOS")

    def test_dos_pacientes_pueden_tener_la_misma_categoria(self):
        a = paciente_sin_filas(rut="111111111")
        b = paciente_sin_filas(rut="222222222")
        CategoriaPaciente.objects.create(paciente=a, categoria="LUMBAGOS")
        CategoriaPaciente.objects.create(paciente=b, categoria="LUMBAGOS")
        self.assertEqual(CategoriaPaciente.objects.filter(categoria="LUMBAGOS").count(), 2)

    def test_se_borra_con_el_paciente(self):
        paciente = paciente_sin_filas()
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
        paciente.categorias.all().delete()  # las señales ya crearon las filas del diagnóstico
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


from io import StringIO
from pathlib import Path
import shutil
import tempfile
from unittest import mock

from django.core.management import call_command

from apps.pacientes import services
from apps.pacientes.test_problemas import crear_kine


class SenalesDeCategoriasTests(TestCase):
    def setUp(self):
        for diagnostico, categoria in (("LUMBAGO", "LUMBAGOS"), ("COXARTROSIS", "OA_MENOS65"), ("ACV", "NEURO_PRIORITARIOS")):
            DiagnosticoCatalogo.objects.create(diagnostico=diagnostico, categoria=categoria)
        self.kine = crear_kine()

    def test_crear_un_paciente_con_dos_lineas_deja_dos_filas(self):
        paciente = crear_paciente(diagnostico="LUMBAGO\nCOXARTROSIS", categoria="LUMBAGOS")
        self.assertEqual(set(filas_de(paciente)), {"LUMBAGOS", "OA_MENOS65"})

    def test_editar_el_diagnostico_actualiza_las_filas(self):
        paciente = crear_paciente(diagnostico="LUMBAGO\nCOXARTROSIS", categoria="LUMBAGOS")
        paciente.diagnostico = "LUMBAGO"
        paciente.save()
        self.assertEqual(set(filas_de(paciente)), {"LUMBAGOS"})

    def test_guardar_otro_campo_no_vuelve_a_sincronizar(self):
        paciente = crear_paciente(diagnostico="LUMBAGO", categoria="LUMBAGOS")
        CategoriaPaciente.objects.create(paciente=paciente, categoria="SDT", origen="MANUAL")
        with mock.patch("apps.pacientes.signals.sincronizar_categorias") as sincronizar:
            paciente.telefono = "+56912345678"
            paciente.save()
            sincronizar.assert_not_called()
            paciente.diagnostico = "LUMBAGO\nCOXARTROSIS"
            paciente.save()
            sincronizar.assert_called_once()
        self.assertIn("SDT", filas_de(paciente))

    def test_un_problema_abierto_suma_su_categoria(self):
        paciente = crear_paciente(diagnostico="LUMBAGO", categoria="LUMBAGOS")
        crear_problema(paciente, categoria="HOMBROS", estado="POR_TOMAR")
        self.assertEqual(set(filas_de(paciente)), {"LUMBAGOS", "HOMBROS"})

    def test_confirmar_un_problema_con_otra_categoria_la_cambia(self):
        paciente = crear_paciente(diagnostico="LUMBAGO", categoria="LUMBAGOS")
        problema = crear_problema(paciente, categoria="HOMBROS")
        services.confirmar_problema(problema, self.kine, categoria="SDT")
        self.assertEqual(set(filas_de(paciente)), {"LUMBAGOS", "SDT"})

    def test_descartar_y_cerrar_un_problema_quitan_su_categoria(self):
        paciente = crear_paciente(diagnostico="LUMBAGO", categoria="LUMBAGOS")
        descartado = crear_problema(paciente, categoria="HOMBROS")
        services.descartar_problema(descartado, self.kine, "No es un problema aparte")
        self.assertEqual(set(filas_de(paciente)), {"LUMBAGOS"})
        atendido = crear_problema(paciente, categoria="SDT", estado="EN_ATENCION", kine_asignado=self.kine)
        self.assertIn("SDT", filas_de(paciente))
        services.cerrar_problema(atendido, self.kine, "Listo")
        self.assertEqual(set(filas_de(paciente)), {"LUMBAGOS"})

    def test_borrar_el_paciente_con_problemas_no_falla(self):
        paciente = crear_paciente(diagnostico="LUMBAGO", categoria="LUMBAGOS")
        crear_problema(paciente, categoria="HOMBROS")
        paciente.delete()
        self.assertEqual(CategoriaPaciente.objects.count(), 0)

    def test_la_categoria_guardada_incoherente_desaparece_cuando_deja_de_serlo(self):
        paciente = crear_paciente(diagnostico="LUMBAGO", categoria="HOMBROS")
        self.assertIn("HOMBROS", filas_de(paciente))
        # La categoría principal pasa a una coherente: la fila "guardada incoherente" sobra.
        Paciente.objects.filter(pk=paciente.pk).update(categoria="LUMBAGOS")
        paciente.refresh_from_db()
        sincronizar_categorias(paciente)
        self.assertEqual(set(filas_de(paciente)), {"LUMBAGOS"})

    def test_si_el_diagnostico_pasa_a_coincidir_la_fila_guardada_se_vuelve_de_diagnostico(self):
        paciente = crear_paciente(diagnostico="LUMBAGO", categoria="HOMBROS")
        DiagnosticoCatalogo.objects.create(diagnostico="HOMBRO DOLOROSO", categoria="HOMBROS")
        paciente.diagnostico = "LUMBAGO\nHOMBRO DOLOROSO"
        paciente.save()
        fila = filas_de(paciente)["HOMBROS"]
        self.assertEqual(fila.origen, "DIAGNOSTICO")
        self.assertFalse(fila.a_revisar)


class ComandosYCategoriasTests(TestCase):
    def setUp(self):
        for diagnostico, categoria in (("LUMBAGO", "LUMBAGOS"), ("COXARTROSIS", "OA_MENOS65"), ("ACV", "NEURO_PRIORITARIOS")):
            DiagnosticoCatalogo.objects.create(diagnostico=diagnostico, categoria=categoria)
        self.carpeta = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.carpeta, ignore_errors=True)

    def test_separar_problemas_deja_las_filas_del_principal_y_de_cada_problema(self):
        paciente = crear_paciente(
            diagnostico="LUMBAGO\nCOXARTROSIS", categoria="LUMBAGOS",
            alerta="Aparece en varias categorías de la planilla (Lumbagos, Artrosis): confirmar la categoría.",
        )
        call_command("separar_problemas_existentes", "--aplicar", "--respaldo", str(Path(self.carpeta) / "r.csv"), stdout=StringIO())
        paciente.refresh_from_db()
        self.assertEqual(paciente.diagnostico, "LUMBAGO")
        self.assertEqual(set(filas_de(paciente)), {"LUMBAGOS", "OA_MENOS65"})

    def test_recalcular_categorias_deja_filas_coherentes_con_la_nueva_categoria(self):
        paciente = crear_paciente(rut="777777777", diagnostico="ACV", categoria="OTROS_NEUROS")
        self.assertIn("OTROS_NEUROS", filas_de(paciente))  # categoría guardada incoherente, a revisar
        call_command("recalcular_categorias", "--aplicar", "--respaldo", str(Path(self.carpeta) / "r.csv"), stdout=StringIO())
        paciente.refresh_from_db()
        self.assertEqual(paciente.categoria, "NEURO_PRIORITARIOS")
        self.assertEqual(set(filas_de(paciente)), {"NEURO_PRIORITARIOS"})


from apps.pacientes.categorias import categorias_del_aviso

AVISO = "Aparece en varias categorías de la planilla (Artrosis, Otros neuros): confirmar la categoría."


class CategoriasDelAvisoTests(SimpleTestCase):
    def test_traduce_los_nombres_del_aviso(self):
        self.assertEqual(categorias_del_aviso(AVISO), (["OA_MENOS65", "OTROS_NEUROS"], []))

    def test_los_desconocidos_salen_aparte(self):
        texto = "Aparece en varias categorías de la planilla (Hombros, XYZ, SDT): confirmar."
        self.assertEqual(categorias_del_aviso(texto), (["HOMBROS", "SDT"], ["XYZ"]))

    def test_acepta_los_alias_antiguos_y_sin_repetir(self):
        texto = "Aparece en varias categorías de la planilla (OA menor 65, Artrosis, Neuro prioritarios): x"
        self.assertEqual(categorias_del_aviso(texto), (["OA_MENOS65", "NEURO_PRIORITARIOS"], []))

    def test_sin_aviso_o_vacio(self):
        for texto in ("", None, "Otra alerta cualquiera (Artrosis)", "Aparece en varias categorías sin lista"):
            self.assertEqual(categorias_del_aviso(texto), ([], []))


class RellenarCategoriasTests(TestCase):
    def setUp(self):
        DiagnosticoCatalogo.objects.create(diagnostico="LUMBAGO", categoria="LUMBAGOS")
        self.con_aviso = crear_paciente(rut="111111111", diagnostico="LUMBAGO", categoria="LUMBAGOS", alerta=AVISO)
        self.sin_filas = crear_paciente(rut="222222222", diagnostico="LUMBAGO", categoria="LUMBAGOS")
        self.sin_filas.categorias.all().delete()  # como estaban antes del relleno inicial

    def correr(self, *args):
        salida = StringIO()
        call_command("rellenar_categorias", *args, stdout=salida)
        return salida.getvalue()

    def test_simulacion_no_escribe_y_cuenta(self):
        antes = CategoriaPaciente.objects.count()
        salida = self.correr()
        self.assertEqual(CategoriaPaciente.objects.count(), antes)
        self.assertIn("Pacientes recorridos: 2", salida)
        self.assertIn("PLANILLA 2", salida)

    def test_aplicar_rellena_y_agrega_las_categorias_del_aviso(self):
        self.correr("--aplicar")
        filas = filas_de(self.con_aviso)
        self.assertEqual(set(filas), {"LUMBAGOS", "OA_MENOS65", "OTROS_NEUROS"})
        self.assertEqual(filas["LUMBAGOS"].origen, "DIAGNOSTICO")
        for categoria in ("OA_MENOS65", "OTROS_NEUROS"):
            self.assertEqual(filas[categoria].origen, "PLANILLA")
            self.assertTrue(filas[categoria].a_revisar)
            self.assertEqual(filas[categoria].motivo, "Aparece en varias hojas de la planilla")
        self.assertEqual(set(filas_de(self.sin_filas)), {"LUMBAGOS"})

    def test_segunda_ejecucion_no_cambia_nada(self):
        self.correr("--aplicar")
        antes = sorted(CategoriaPaciente.objects.values_list("id", "paciente_id", "categoria", "origen"))
        salida = self.correr("--aplicar")
        despues = sorted(CategoriaPaciente.objects.values_list("id", "paciente_id", "categoria", "origen"))
        self.assertEqual(antes, despues)
        self.assertIn("Filas nuevas: DIAGNOSTICO 0, PLANILLA 0", salida)

    def test_no_modifica_ni_la_categoria_ni_el_aviso(self):
        self.correr("--aplicar")
        self.con_aviso.refresh_from_db()
        self.assertEqual(self.con_aviso.categoria, "LUMBAGOS")
        self.assertEqual(self.con_aviso.alerta, AVISO)


from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

from apps.pacientes.categorias import categorias_ordenadas as _ordenar  # noqa: F401  (usado por el serializador)


class CategoriasEnLaApiTests(APITestCase):
    URL = "/api/pacientes/"

    def setUp(self):
        self.kine = crear_kine()
        self.client.force_authenticate(self.kine)

    def lista(self, **params):
        respuesta = self.client.get(self.URL, params)
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        datos = respuesta.data["results"] if isinstance(respuesta.data, dict) else respuesta.data
        return {fila["id"]: fila for fila in datos}

    def con_filas(self, *categorias, **extra):
        """Paciente sin las filas automáticas y con estas filas manuales."""
        paciente = paciente_sin_filas(**extra)
        for categoria in categorias:
            CategoriaPaciente.objects.create(paciente=paciente, categoria=categoria, origen="MANUAL")
        return paciente

    def test_la_lista_incluye_las_categorias_ordenadas(self):
        paciente = self.con_filas("SDT", "AATT")
        fila = self.lista()[paciente.id]
        self.assertEqual([c["categoria"] for c in fila["categorias"]], ["AATT", "SDT"])
        primera = fila["categorias"][0]
        self.assertEqual(set(primera), {"categoria", "categoria_label", "origen", "a_revisar"})
        self.assertEqual((primera["categoria_label"], primera["origen"], primera["a_revisar"]), ("AATT", "MANUAL", False))

    def test_filtra_por_cualquiera_de_sus_categorias(self):
        paciente = self.con_filas("LUMBAGOS", "OA_MENOS65", categoria="LUMBAGOS")
        self.assertIn(paciente.id, self.lista(categoria="OA_MENOS65"))
        self.assertIn(paciente.id, self.lista(categoria="LUMBAGOS"))
        self.assertNotIn(paciente.id, self.lista(categoria="SDT"))

    def test_acepta_varias_categorias_separadas_por_coma(self):
        paciente = self.con_filas("OA_MENOS65", categoria="LUMBAGOS")
        self.assertIn(paciente.id, self.lista(categoria="SDT,OA_MENOS65"))

    def test_un_paciente_sin_filas_aparece_por_su_categoria_principal(self):
        paciente = paciente_sin_filas(categoria="HOMBROS")
        self.assertIn(paciente.id, self.lista(categoria="HOMBROS"))
        fila = self.lista()[paciente.id]
        self.assertEqual(
            fila["categorias"],
            [{"categoria": "HOMBROS", "categoria_label": "Hombros", "origen": "DIAGNOSTICO", "a_revisar": False}],
        )

    def test_la_busqueda_por_etiqueta_encuentra_las_categorias_de_las_filas(self):
        paciente = self.con_filas("OA_MENOS65", categoria="LUMBAGOS", diagnostico="LUMBAGO")
        self.assertIn(paciente.id, self.lista(search="Artrosis"))

    def test_las_consultas_de_la_lista_no_crecen_con_los_pacientes(self):
        for rut in ("111111111", "222222222"):
            self.con_filas("SDT", rut=rut)
        with CaptureQueriesContext(connection) as con_dos:
            self.lista()
        for rut in ("333333333", "444444444", "555555555", "666666666"):
            self.con_filas("SDT", rut=rut)
        with CaptureQueriesContext(connection) as con_seis:
            self.lista()
        self.assertEqual(len(con_dos), len(con_seis))
