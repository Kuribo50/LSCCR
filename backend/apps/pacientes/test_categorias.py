from django.test import SimpleTestCase

from apps.pacientes.models import Paciente


class CategoriaEnumTests(SimpleTestCase):
    def test_neuro_prioritarios_existe(self):
        categoria = Paciente.Categoria.NEURO_PRIORITARIOS
        self.assertEqual(categoria.value, "NEURO_PRIORITARIOS")
        self.assertEqual(categoria.label, "Neuro prioritarios")
        self.assertLessEqual(len(categoria.value), 20)

    def test_oa_menos65_se_llama_artrosis(self):
        self.assertEqual(Paciente.Categoria.OA_MENOS65.label, "Artrosis")
        self.assertEqual(Paciente.Categoria.OA_MENOS65.value, "OA_MENOS65")

    def test_mas65_sigue_existiendo_para_datos_antiguos(self):
        self.assertIn("MAS65", Paciente.Categoria.values)


from django.test import TestCase

from apps.pacientes import services
from apps.pacientes.categorias import (
    HOJA_A_CATEGORIA,
    ORDEN_CATEGORIAS,
    a_revisar,
    categorias_reconocidas,
    cargar_catalogo,
    clasificar_diagnostico,
    clasificar_linea,
    normalizar_diagnostico,
)
from apps.pacientes.models import DiagnosticoCatalogo
from apps.pacientes.services import categoria_por_diagnostico


class NormalizarTests(SimpleTestCase):
    def test_normaliza_tildes_mayusculas_y_espacios(self):
        self.assertEqual(normalizar_diagnostico("Síndrome  Doloroso Traumático "), "SINDROME DOLOROSO TRAUMATICO")

    def test_vacio_o_none(self):
        self.assertEqual(normalizar_diagnostico(""), "")
        self.assertEqual(normalizar_diagnostico(None), "")


class ConstantesTests(SimpleTestCase):
    def test_orden_de_categorias_es_el_de_la_planilla(self):
        self.assertEqual(
            ORDEN_CATEGORIAS,
            ["AATT", "OA_MENOS65", "HOMBROS", "LUMBAGOS", "SDNT", "OTROS_NEUROS", "SDT",
             "NEURO_PRIORITARIOS", "DUPLA", "BORRADOR"],
        )
        self.assertNotIn("MAS65", ORDEN_CATEGORIAS)

    def test_hojas_de_la_planilla(self):
        self.assertEqual(HOJA_A_CATEGORIA["HOMBRO DOLOROSO"], "HOMBROS")
        self.assertEqual(HOJA_A_CATEGORIA["OTROS NEUROMUSCULARES"], "OTROS_NEUROS")
        self.assertEqual(HOJA_A_CATEGORIA["NEURO PRIORITARIOS"], "NEURO_PRIORITARIOS")
        self.assertEqual(HOJA_A_CATEGORIA["ARTROSIS"], "OA_MENOS65")
        self.assertEqual(len(HOJA_A_CATEGORIA), 8)


class ReglasSinEdadTests(SimpleTestCase):
    def test_la_edad_no_decide_la_categoria(self):
        self.assertEqual(categoria_por_diagnostico("LUMBAGO", 70), "LUMBAGOS")
        self.assertEqual(categoria_por_diagnostico("LUMBAGO"), "LUMBAGOS")
        self.assertEqual(categoria_por_diagnostico("SD DOLOROSO NO TRAUMÁTICO", 70), "SDNT")


class ClasificacionTests(TestCase):
    def test_el_catalogo_manda_sobre_las_reglas(self):
        sin_catalogo = clasificar_linea("Cervicalgia")
        self.assertEqual((sin_catalogo.categoria, sin_catalogo.fuente), ("LUMBAGOS", "REGLAS"))
        DiagnosticoCatalogo.objects.create(diagnostico="CERVICALGIA", categoria="OTROS_NEUROS")
        con_catalogo = clasificar_linea("Cervicalgia")
        self.assertEqual((con_catalogo.categoria, con_catalogo.fuente), ("OTROS_NEUROS", "CATALOGO"))

    def test_coincide_con_otras_tildes_mayusculas_y_espacios(self):
        DiagnosticoCatalogo.objects.create(diagnostico="SINDROME DOLOROSO TRAUMATICO", categoria="SDT")
        c = clasificar_linea("Síndrome  doloroso traumático")
        self.assertEqual((c.categoria, c.fuente), ("SDT", "CATALOGO"))

    def test_desconocido_va_a_otros_neuros_por_defecto_y_se_revisa(self):
        c = clasificar_linea("ZZZ RARO")
        self.assertEqual((c.categoria, c.fuente), ("OTROS_NEUROS", "POR_DEFECTO"))
        self.assertTrue(a_revisar(c))

    def test_vacio_queda_no_categorizado_sin_revisar(self):
        c = clasificar_linea("")
        self.assertEqual((c.categoria, c.fuente), ("BORRADOR", "VACIO"))
        self.assertFalse(a_revisar(c))

    def test_solo_catalogo_no_se_revisa_y_reglas_si(self):
        DiagnosticoCatalogo.objects.create(diagnostico="ACV", categoria="NEURO_PRIORITARIOS")
        self.assertFalse(a_revisar(clasificar_linea("ACV")))
        self.assertTrue(a_revisar(clasificar_linea("Cervicalgia")))

    def test_varias_lineas_sin_repetir_categoria(self):
        categorias = [c.categoria for c in clasificar_diagnostico("LUMBAGO\nCOXARTROSIS\nlumbago")]
        self.assertEqual(categorias, ["LUMBAGOS", "OA_MENOS65"])

    def test_reconocidas_no_cuenta_la_de_por_defecto(self):
        self.assertEqual(categorias_reconocidas("ZZZ RARO\nLUMBAGO"), ["LUMBAGOS"])

    def test_categorias_clinicas_del_servicio_respeta_el_catalogo(self):
        self.assertEqual(services.categorias_clinicas("CERVICALGIA"), ["LUMBAGOS"])
        DiagnosticoCatalogo.objects.create(diagnostico="CERVICALGIA", categoria="OTROS_NEUROS")
        self.assertEqual(services.categorias_clinicas("CERVICALGIA"), ["OTROS_NEUROS"])

    def test_cargar_catalogo_normaliza_las_claves(self):
        DiagnosticoCatalogo.objects.create(diagnostico="Síndrome doloroso", categoria="SDNT")
        self.assertEqual(cargar_catalogo(), {"SINDROME DOLOROSO": "SDNT"})


import shutil
import tempfile
from io import StringIO
from pathlib import Path

from django.core.management import call_command
from django.core.management.base import CommandError
from openpyxl import Workbook

from apps.pacientes.categorias import leer_tabla_categorias

FILAS_TABLA = [
    ("CERVICALGIA", "OTROS NEUROMUSCULARES"),
    ("ACV", "NEURO PRIORITARIOS"),
    ("Lumbago", "LUMBAGOS"),
]


def crear_planilla(directorio, filas, titulo="CATEGORÍAS"):
    libro = Workbook()
    libro.active.title = "LE ACTUAL"
    libro.active.append(["ID"])
    hoja = libro.create_sheet(titulo)
    hoja.append(["DIAGNÓSTICO", "HOJA DESTINO", "", "NOTAS"])
    for diagnostico, destino in filas:
        hoja.append([diagnostico, destino])
    ruta = Path(directorio) / "planilla.xlsx"
    libro.save(ruta)
    return str(ruta)


class SembrarCatalogoTests(TestCase):
    def setUp(self):
        self.carpeta = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.carpeta, ignore_errors=True)
        self.planilla = crear_planilla(self.carpeta, FILAS_TABLA)

    def correr(self, *args):
        salida = StringIO()
        call_command("sembrar_catalogo_categorias", self.planilla, *args, stdout=salida)
        return salida.getvalue()

    def test_leer_tabla(self):
        self.assertEqual(
            leer_tabla_categorias(self.planilla),
            {"CERVICALGIA": "OTROS_NEUROS", "ACV": "NEURO_PRIORITARIOS", "LUMBAGO": "LUMBAGOS"},
        )

    def test_simulacion_no_escribe(self):
        salida = self.correr()
        self.assertEqual(DiagnosticoCatalogo.objects.count(), 0)
        self.assertIn("crearía 3", salida)

    def test_aplicar_crea_y_es_idempotente(self):
        self.correr("--aplicar")
        self.assertEqual(
            set(DiagnosticoCatalogo.objects.values_list("diagnostico", "categoria")),
            {("CERVICALGIA", "OTROS_NEUROS"), ("ACV", "NEURO_PRIORITARIOS"), ("LUMBAGO", "LUMBAGOS")},
        )
        salida = self.correr("--aplicar")
        self.assertEqual(DiagnosticoCatalogo.objects.count(), 3)
        self.assertIn("crearía 0", salida)

    def test_aplicar_actualiza_una_fila_existente(self):
        DiagnosticoCatalogo.objects.create(diagnostico="Acv", categoria="OTROS_NEUROS")
        self.correr("--aplicar")
        self.assertEqual(DiagnosticoCatalogo.objects.count(), 3)
        self.assertEqual(DiagnosticoCatalogo.objects.get(diagnostico="ACV").categoria, "NEURO_PRIORITARIOS")

    def test_filas_fuera_de_la_tabla_solo_se_borran_con_reemplazar_demo(self):
        DiagnosticoCatalogo.objects.create(diagnostico="PARKINSON", categoria="SDT")
        self.correr("--aplicar")
        self.assertEqual(DiagnosticoCatalogo.objects.count(), 4)
        self.correr("--aplicar", "--reemplazar-demo")
        self.assertEqual(DiagnosticoCatalogo.objects.count(), 3)
        self.assertFalse(DiagnosticoCatalogo.objects.filter(diagnostico="PARKINSON").exists())

    def test_hoja_destino_desconocida_falla_sin_escribir(self):
        self.planilla = crear_planilla(self.carpeta, FILAS_TABLA + [("RARO", "HOJA INVENTADA")])
        with self.assertRaises(CommandError):
            self.correr("--aplicar")
        self.assertEqual(DiagnosticoCatalogo.objects.count(), 0)

    def test_sin_hoja_categorias_falla(self):
        self.planilla = crear_planilla(self.carpeta, FILAS_TABLA, titulo="OTRA")
        with self.assertRaises(CommandError):
            self.correr()
