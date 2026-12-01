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


import csv

from apps.pacientes.models import MovimientoPaciente
from apps.pacientes.test_problemas import crear_paciente


class RecalcularCategoriasTests(TestCase):
    def setUp(self):
        for diagnostico, categoria in (
            ("LUMBAGO", "LUMBAGOS"), ("ACV", "NEURO_PRIORITARIOS"), ("HOMBRO DOLOROSO", "HOMBROS"),
        ):
            DiagnosticoCatalogo.objects.create(diagnostico=diagnostico, categoria=categoria)
        self.carpeta = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.carpeta, ignore_errors=True)
        self.respaldo = str(Path(self.carpeta) / "respaldo.csv")
        self.mayor = crear_paciente(rut="111111111", edad=70, categoria="MAS65", diagnostico="LUMBAGO")
        self.acv = crear_paciente(rut="222222222", categoria="OTROS_NEUROS", diagnostico="ACV")
        self.ok = crear_paciente(rut="333333333", categoria="LUMBAGOS", diagnostico="LUMBAGO")
        self.incoherente = crear_paciente(rut="444444444", categoria="LUMBAGOS", diagnostico="HOMBRO DOLOROSO")
        self.desconocido = crear_paciente(rut="555555555", edad=70, categoria="MAS65", diagnostico="ZZZ RARO")
        self.vacio = crear_paciente(rut="666666666", edad=70, categoria="MAS65", diagnostico="")

    def correr(self, *args):
        salida = StringIO()
        call_command("recalcular_categorias", *args, stdout=salida)
        return salida.getvalue()

    def categoria(self, paciente):
        paciente.refresh_from_db()
        return paciente.categoria

    def test_mayor_65_pasa_a_su_categoria_clinica(self):
        self.correr("--aplicar", "--respaldo", self.respaldo)
        self.assertEqual(self.categoria(self.mayor), "LUMBAGOS")

    def test_acv_pasa_de_otros_neuros_a_neuro_prioritarios(self):
        self.correr("--aplicar", "--respaldo", self.respaldo)
        self.assertEqual(self.categoria(self.acv), "NEURO_PRIORITARIOS")

    def test_no_cambia_una_categoria_clinica_coherente(self):
        self.correr("--aplicar", "--respaldo", self.respaldo)
        self.assertEqual(self.categoria(self.ok), "LUMBAGOS")

    def test_incoherente_solo_se_lista(self):
        salida = self.correr()
        self.assertEqual(self.categoria(self.incoherente), "LUMBAGOS")
        linea = next(l for l in salida.splitlines() if "no coincide con su diagnóstico" in l)
        self.assertIn(str(self.incoherente.id), linea)
        self.assertNotIn(str(self.ok.id) + ",", linea)

    def test_diagnostico_desconocido_va_a_otros_neuros_y_se_lista(self):
        salida = self.correr()
        self.assertIn("ZZZ RARO", salida)
        self.correr("--aplicar", "--respaldo", self.respaldo)
        self.assertEqual(self.categoria(self.desconocido), "OTROS_NEUROS")

    def test_sin_diagnostico_queda_no_categorizado(self):
        self.correr("--aplicar", "--respaldo", self.respaldo)
        self.assertEqual(self.categoria(self.vacio), "BORRADOR")

    def test_simulacion_no_escribe(self):
        salida = self.correr()
        self.assertEqual(self.categoria(self.mayor), "MAS65")
        self.assertEqual(self.categoria(self.acv), "OTROS_NEUROS")
        self.assertEqual(MovimientoPaciente.objects.count(), 0)
        self.assertIn("Pacientes que cambian: 4", salida)

    def test_aplicar_sin_respaldo_falla_sin_escribir(self):
        with self.assertRaises(CommandError):
            self.correr("--aplicar")
        self.assertEqual(self.categoria(self.mayor), "MAS65")

    def test_respaldo_dentro_del_repositorio_se_rechaza(self):
        dentro = str(Path(__file__).resolve().parent / "respaldo_no.csv")
        with self.assertRaises(CommandError):
            self.correr("--aplicar", "--respaldo", dentro)
        self.assertFalse(Path(dentro).exists())
        self.assertEqual(self.categoria(self.mayor), "MAS65")

    def test_respaldo_existente_no_se_sobrescribe(self):
        Path(self.respaldo).write_text("no tocar", encoding="utf-8")
        with self.assertRaises(CommandError):
            self.correr("--aplicar", "--respaldo", self.respaldo)
        self.assertEqual(Path(self.respaldo).read_text(encoding="utf-8"), "no tocar")
        self.assertEqual(self.categoria(self.mayor), "MAS65")

    def test_aplicar_cambia_respalda_y_deja_movimiento(self):
        self.correr("--aplicar", "--respaldo", self.respaldo)
        with open(self.respaldo, encoding="utf-8", newline="") as f:
            filas = list(csv.DictReader(f))
        previa = {fila["id"]: fila["categoria_previa"] for fila in filas}
        self.assertEqual(previa[str(self.mayor.id)], "MAS65")
        self.assertNotIn(str(self.ok.id), previa)
        movimiento = MovimientoPaciente.objects.get(paciente=self.mayor)
        self.assertIn("Categoría recalculada: MAS65 → LUMBAGOS", movimiento.notas)
        self.assertEqual(movimiento.estado_anterior, movimiento.estado_nuevo)

    def test_segunda_ejecucion_no_cambia_nada(self):
        self.correr("--aplicar", "--respaldo", self.respaldo)
        movimientos = MovimientoPaciente.objects.count()
        salida = self.correr("--aplicar", "--respaldo", str(Path(self.carpeta) / "respaldo2.csv"))
        self.assertIn("Pacientes que cambian: 0", salida)
        self.assertEqual(MovimientoPaciente.objects.count(), movimientos)

    def test_revisar_escribe_las_lineas_a_revisar(self):
        revisar = str(Path(self.carpeta) / "revisar.csv")
        self.correr("--revisar", revisar)
        with open(revisar, encoding="utf-8", newline="") as f:
            filas = list(csv.DictReader(f))
        lineas = {fila["diagnostico_linea"]: (fila["categoria_propuesta"], fila["fuente"]) for fila in filas}
        self.assertEqual(lineas["ZZZ RARO"], ("OTROS_NEUROS", "POR_DEFECTO"))
        self.assertNotIn("LUMBAGO", lineas)


class RecalcularPrimeraLineaReconocidaTests(TestCase):
    """La categoría principal es la de la primera línea reconocida, no la primera sin más."""

    def test_la_primera_linea_reconocida_decide_la_categoria(self):
        DiagnosticoCatalogo.objects.create(diagnostico="LUMBAGO", categoria="LUMBAGOS")
        paciente = crear_paciente(rut="777777777", edad=70, categoria="MAS65", diagnostico="ZZZ RARO\nLUMBAGO")
        carpeta = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, carpeta, ignore_errors=True)
        salida = StringIO()
        call_command("recalcular_categorias", "--aplicar", "--respaldo", str(Path(carpeta) / "r.csv"), stdout=salida)
        paciente.refresh_from_db()
        self.assertEqual(paciente.categoria, "LUMBAGOS")


class CatalogoIgnoraCategoriasDeEdadTests(TestCase):
    def test_una_fila_con_mayor_65_o_sin_categoria_no_se_usa(self):
        DiagnosticoCatalogo.objects.create(diagnostico="ARTROSIS DE CADERA", categoria="MAS65")
        DiagnosticoCatalogo.objects.create(diagnostico="RARO", categoria="BORRADOR")
        self.assertEqual(cargar_catalogo(), {})
        clasificacion = clasificar_linea("Artrosis de cadera")
        self.assertEqual((clasificacion.categoria, clasificacion.fuente), ("OA_MENOS65", "REGLAS"))


class CategoriasClinicasConCatalogoTests(TestCase):
    def test_acepta_un_catalogo_y_no_consulta_la_base(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        with CaptureQueriesContext(connection) as consultas:
            for _ in range(3):
                self.assertEqual(
                    services.categorias_clinicas("CERVICALGIA", catalogo={"CERVICALGIA": "OTROS_NEUROS"}),
                    ["OTROS_NEUROS"],
                )
        self.assertEqual(len(consultas), 0)
