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
from apps.pacientes.models import MovimientoPaciente, Paciente, ProblemaPaciente
from apps.usuarios.models import Usuario

EXCEL_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
ENCABEZADO = ["FECHA", "NOMBRE", "RUT", "EDAD", "DESDE", "DIAGNÓSTICO", "PROFESIONAL", "PRIORIDAD", "OBSERVACIONES"]


def excel_derivaciones(rows, sheet_name="JULIO"):
    wb = Workbook()
    ws = wb.active
    ws.title = sheet_name
    ws.append(ENCABEZADO)
    for row in rows:
        ws.append(row)
    salida = BytesIO()
    wb.save(salida)
    return salida.getvalue()


def fila(diagnostico, *, rut="11111111-1", nombre="Paciente Existente", edad=50, dia=9):
    return [date(2025, 7, dia), nombre, rut, edad, "CESFAM", diagnostico, "KINESIOLOGO", "ALTA", ""]


class ProblemasRecurrentesTests(APITestCase):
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

    def existente(self, *, diagnostico="Lumbago", categoria=Paciente.Categoria.LUMBAGOS, edad=50):
        return Paciente.objects.create(
            id_ccr="EXISTENTE-1",
            fecha_derivacion=date(2025, 7, 2),
            percapita_desde="CESFAM",
            nombre="PACIENTE EXISTENTE",
            rut="111111111",
            edad=edad,
            diagnostico=diagnostico,
            profesional="KINESIOLOGO",
            prioridad=Paciente.Prioridad.ALTA,
            categoria=categoria,
        )

    def importar(self, filas):
        archivo = SimpleUploadedFile("derivaciones.xlsx", excel_derivaciones(filas), content_type=EXCEL_CONTENT_TYPE)
        respuesta = self.client.post(
            "/api/importar/derivaciones/", {"archivo": archivo, "mes": 7, "anio": 2025}, format="multipart"
        )
        self.assertEqual(respuesta.status_code, status.HTTP_201_CREATED, respuesta.data)
        return respuesta

    def test_rut_existente_con_otro_problema_crea_problema_por_confirmar(self):
        paciente = self.existente()

        respuesta = self.importar([fila("Hombro doloroso")])

        self.assertEqual(respuesta.data["recurrentes"], 1)
        self.assertEqual(Paciente.objects.count(), 1)
        problema = ProblemaPaciente.objects.get()
        self.assertEqual(problema.categoria, Paciente.Categoria.HOMBROS)
        self.assertEqual(problema.estado, ProblemaPaciente.Estado.POR_CONFIRMAR)
        self.assertEqual(problema.fecha_derivacion, date(2025, 7, 9))
        self.assertEqual(problema.paciente, paciente)
        paciente.refresh_from_db()
        self.assertEqual(paciente.diagnostico, "Lumbago")
        nota = MovimientoPaciente.objects.filter(paciente=paciente).values_list("notas", flat=True)
        self.assertTrue(any("Problema nuevo por confirmar" in n and "09/07/2025" in n for n in nota))

    def test_mismo_problema_con_otro_texto_es_recurrente(self):
        self.existente()
        self.importar([fila("Lumbago crónico")])
        self.assertEqual(ProblemaPaciente.objects.count(), 0)

    def test_dos_filas_del_archivo_mismo_rut_dos_problemas(self):
        self.importar([
            fila("Gonartrosis", rut="22222222-2", nombre="Paciente Doble"),
            fila("Otros neuromusculares", rut="22222222-2", nombre="Paciente Doble"),
            fila("Otros neuromusculares", rut="22222222-2", nombre="Paciente Doble"),
        ])
        self.assertEqual(Paciente.objects.count(), 1)
        self.assertEqual(Paciente.objects.get().diagnostico, "Gonartrosis")
        problema = ProblemaPaciente.objects.get()
        self.assertEqual(problema.categoria, Paciente.Categoria.OTROS_NEUROS)

    def test_mayor_65_misma_categoria_clinica_no_crea_problema(self):
        self.existente(diagnostico="Gonartrosis", categoria=Paciente.Categoria.MAS65, edad=70)
        self.importar([fila("Coxartrosis", edad=70)])
        self.assertEqual(ProblemaPaciente.objects.count(), 0)

    def test_mayor_65_otro_problema_lleva_categoria_clinica(self):
        paciente = self.existente(diagnostico="Gonartrosis", categoria=Paciente.Categoria.MAS65, edad=70)
        self.importar([fila("Otros neuromusculares", edad=70)])
        self.assertEqual(ProblemaPaciente.objects.get().categoria, Paciente.Categoria.OTROS_NEUROS)
        paciente.refresh_from_db()
        self.assertEqual(paciente.categoria, Paciente.Categoria.MAS65)

    def test_diagnostico_sin_clasificar_ya_incluido_no_crea_problema(self):
        self.existente(diagnostico="Lumbago\nZZZ raro")
        self.importar([fila("zzz raro")])
        self.assertEqual(ProblemaPaciente.objects.count(), 0)

    def test_diagnostico_sin_clasificar_distinto_crea_problema_borrador(self):
        self.existente(diagnostico="Lumbago\nZZZ raro")
        self.importar([fila("qqq distinto")])
        self.assertEqual(ProblemaPaciente.objects.get().categoria, Paciente.Categoria.BORRADOR)

    def test_importacion_origen_queda_guardada(self):
        self.existente()
        self.importar([fila("Hombro doloroso")])
        self.assertEqual(ProblemaPaciente.objects.get().importacion_origen, ImportacionMensual.objects.get())

    def test_n_meses_espera_sigue_sumando(self):
        paciente = self.existente()
        self.importar([fila("Hombro doloroso")])
        paciente.refresh_from_db()
        self.assertEqual(paciente.n_meses_espera, 2)
