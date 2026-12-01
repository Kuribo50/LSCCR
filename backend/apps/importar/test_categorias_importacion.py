import shutil
import tempfile
from datetime import date
from io import BytesIO

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from openpyxl import Workbook
from rest_framework import status
from rest_framework.test import APITestCase

from apps.pacientes.models import DiagnosticoCatalogo, Paciente
from apps.usuarios.models import Usuario

EXCEL_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
ENCABEZADO = [
    "FECHA", "NOMBRE", "RUT", "EDAD", "DESDE", "DIAGNÓSTICO", "PROFESIONAL", "PRIORIDAD", "OBSERVACIONES", "CATEGORIA",
]


def excel(filas):
    libro = Workbook()
    hoja = libro.active
    hoja.title = "JULIO"
    hoja.append(ENCABEZADO)
    for fila in filas:
        hoja.append(fila)
    salida = BytesIO()
    libro.save(salida)
    return salida.getvalue()


def fila(diagnostico, *, edad=50, categoria="", rut="11111111-1"):
    return [date(2025, 7, 9), "Paciente Prueba", rut, edad, "CESFAM", diagnostico, "KINESIOLOGO", "ALTA", "", categoria]


class CategoriaPorDiagnosticoEnImportacionTests(APITestCase):
    def setUp(self):
        self.media_root = tempfile.mkdtemp()
        self.override = override_settings(MEDIA_ROOT=self.media_root)
        self.override.enable()
        self.admin = Usuario.objects.create_user(
            rut="44444444-4", password="testpass", nombre="Admin Importaciones", rol=Usuario.Rol.ADMIN
        )
        self.client.force_authenticate(self.admin)

    def tearDown(self):
        self.override.disable()
        shutil.rmtree(self.media_root, ignore_errors=True)
        super().tearDown()

    def importar(self, *filas):
        archivo = SimpleUploadedFile("derivaciones.xlsx", excel(filas), content_type=EXCEL_CONTENT_TYPE)
        respuesta = self.client.post(
            "/api/importar/derivaciones/", {"archivo": archivo, "mes": 7, "anio": 2025}, format="multipart"
        )
        self.assertEqual(respuesta.status_code, status.HTTP_201_CREATED, respuesta.data)
        return Paciente.objects.get(rut="111111111")

    def test_mayor_de_65_no_queda_como_mayor_65(self):
        paciente = self.importar(fila("LUMBAGO", edad=70))
        self.assertEqual(paciente.categoria, Paciente.Categoria.LUMBAGOS)

    def test_la_columna_mayor_o_igual_65_no_se_toma_como_categoria(self):
        paciente = self.importar(fila("HOMBRO DOLOROSO", edad=70, categoria="Mayor o igual 65"))
        self.assertEqual(paciente.categoria, Paciente.Categoria.HOMBROS)
        self.assertNotIn("inválida", paciente.observaciones)

    def test_el_catalogo_manda_en_la_importacion(self):
        DiagnosticoCatalogo.objects.create(diagnostico="CERVICALGIA", categoria="OTROS_NEUROS")
        paciente = self.importar(fila("Cervicalgia"))
        self.assertEqual(paciente.categoria, Paciente.Categoria.OTROS_NEUROS)

    def test_acepta_la_categoria_neuro_prioritarios_de_la_planilla(self):
        paciente = self.importar(fila("ACV", categoria="NEURO PRIORITARIOS"))
        self.assertEqual(paciente.categoria, Paciente.Categoria.NEURO_PRIORITARIOS)

    def test_acepta_los_nombres_de_hoja_de_la_planilla_como_categoria(self):
        paciente = self.importar(fila("HOMBRO DOLOROSO", categoria="HOMBRO DOLOROSO"))
        self.assertEqual(paciente.categoria, Paciente.Categoria.HOMBROS)

    def test_diagnostico_desconocido_sigue_sin_categoria_en_esta_fase(self):
        paciente = self.importar(fila("ZZZ RARO"))
        self.assertEqual(paciente.categoria, Paciente.Categoria.BORRADOR)
