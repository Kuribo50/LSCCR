from rest_framework.test import APITestCase

from apps.pacientes.categorias import ORDEN_CATEGORIAS
from apps.pacientes.models import CategoriaPaciente
from apps.pacientes.test_problemas import crear_kine, crear_paciente


def paciente_con(*categorias, **extra):
    """Paciente con exactamente estas filas de categoría (se borran las que crean las señales)."""
    paciente = crear_paciente(**extra)
    paciente.categorias.all().delete()
    for categoria in categorias:
        CategoriaPaciente.objects.create(paciente=paciente, categoria=categoria, origen="MANUAL")
    return paciente


class ReportePorCategoriaTests(APITestCase):
    def setUp(self):
        self.client.force_authenticate(crear_kine())

    def resumen(self):
        respuesta = self.client.get("/api/reportes/resumen/?mes=7&anio=2025")
        self.assertEqual(respuesta.status_code, 200, respuesta.data)
        return respuesta.data

    def totales(self):
        return {fila["categoria"]: fila["total"] for fila in self.resumen()["por_categoria"]}

    def test_un_paciente_con_dos_categorias_suma_a_cada_una(self):
        paciente_con("LUMBAGOS", "OA_MENOS65", categoria="LUMBAGOS")
        totales = self.totales()
        self.assertEqual((totales["LUMBAGOS"], totales["OA_MENOS65"]), (1, 1))

    def test_un_paciente_sin_filas_cuenta_por_su_categoria_principal(self):
        paciente_con(categoria="HOMBROS", rut="222222222")
        self.assertEqual(self.totales()["HOMBROS"], 1)

    def test_con_filas_no_suma_ademas_a_su_principal_si_no_esta_entre_ellas(self):
        paciente_con("SDT", categoria="LUMBAGOS", rut="333333333")
        totales = self.totales()
        self.assertEqual((totales["SDT"], totales["LUMBAGOS"]), (1, 0))

    def test_la_suma_puede_superar_el_total_de_pacientes(self):
        paciente_con("LUMBAGOS", "OA_MENOS65", categoria="LUMBAGOS", rut="444444444")
        resumen = self.resumen()
        suma = sum(fila["total"] for fila in resumen["por_categoria"])
        self.assertEqual(resumen["por_categoria_total_pacientes"], 1)
        self.assertEqual(suma, 2)

    def test_el_orden_es_el_de_la_planilla_y_mayor_65_solo_aparece_si_tiene_pacientes(self):
        resumen = self.resumen()
        self.assertEqual([fila["categoria"] for fila in resumen["por_categoria"]], ORDEN_CATEGORIAS)
        self.assertEqual(resumen["por_categoria"][1]["label"], "Artrosis")
        paciente_con(categoria="MAS65", rut="555555555")
        con_mayor_65 = [fila["categoria"] for fila in self.resumen()["por_categoria"]]
        self.assertEqual(con_mayor_65, ORDEN_CATEGORIAS + ["MAS65"])
