import shutil
import tempfile
from datetime import date
from io import BytesIO

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from openpyxl import Workbook
from rest_framework import status
from rest_framework.test import APITestCase

from apps.importar.models import ImportacionMensual
from apps.pacientes.models import DiagnosticoCatalogo, Paciente
from apps.usuarios.models import Usuario

EXCEL_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
ENCABEZADO = ["FECHA", "NOMBRE", "RUT", "EDAD", "DESDE", "DIAGNÓSTICO", "PROFESIONAL", "PRIORIDAD", "OBSERVACIONES"]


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


def fila(diagnostico, *, rut="11111111-1", dia=9):
    return [date(2025, 7, dia), "Paciente Prueba", rut, 50, "CESFAM", diagnostico, "KINESIOLOGO", "ALTA", ""]


def categorias_de(rut):
    paciente = Paciente.objects.get(rut=rut)
    return set(paciente.categorias.values_list("categoria", flat=True))


class CategoriasEnLaImportacionTests(APITestCase):
    def setUp(self):
        self.media_root = tempfile.mkdtemp()
        self.override = override_settings(MEDIA_ROOT=self.media_root)
        self.override.enable()
        self.admin = Usuario.objects.create_user(
            rut="44444444-4", password="testpass", nombre="Admin Importaciones", rol=Usuario.Rol.ADMIN
        )
        self.client.force_authenticate(self.admin)
        DiagnosticoCatalogo.objects.create(diagnostico="LUMBAGO", categoria="LUMBAGOS")
        DiagnosticoCatalogo.objects.create(diagnostico="HOMBRO DOLOROSO", categoria="HOMBROS")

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
        return respuesta

    def existente(self):
        return Paciente.objects.create(
            id_ccr="EXISTENTE-1", fecha_derivacion=date(2025, 7, 2), percapita_desde="CESFAM",
            nombre="PACIENTE EXISTENTE", rut="111111111", edad=50, diagnostico="LUMBAGO", profesional="KINESIOLOGO",
            prioridad=Paciente.Prioridad.ALTA, categoria=Paciente.Categoria.LUMBAGOS,
        )

    def test_un_paciente_nuevo_queda_con_la_fila_de_su_categoria(self):
        self.importar(fila("LUMBAGO"))
        self.assertEqual(categorias_de("111111111"), {"LUMBAGOS"})

    def test_un_problema_nuevo_de_un_rut_existente_suma_su_categoria(self):
        self.existente()
        self.importar(fila("HOMBRO DOLOROSO"))
        self.assertEqual(categorias_de("111111111"), {"LUMBAGOS", "HOMBROS"})

    def test_revertir_la_carga_quita_la_categoria_del_problema(self):
        self.existente()
        self.importar(fila("HOMBRO DOLOROSO"))
        corte = ImportacionMensual.objects.get()
        respuesta = self.client.delete(f"/api/importar/historial/corte/{corte.id}/")
        self.assertEqual(respuesta.status_code, status.HTTP_200_OK, respuesta.data)
        self.assertEqual(categorias_de("111111111"), {"LUMBAGOS"})
