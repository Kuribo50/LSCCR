from datetime import date, datetime, timezone
from types import SimpleNamespace as NS

from django.test import SimpleTestCase

from apps.pacientes.ingresos import construir_ingresos
from apps.pacientes.models import Paciente

SEBA = NS(id=1, nombre="Sebastián")
MANE = NS(id=7, nombre="Mane")


def dt(anio, mes, dia):
    return datetime(anio, mes, dia, 12, 0, tzinfo=timezone.utc)


def mov(id, dia, anterior, nuevo, usuario=None):
    return NS(id=id, fecha=dt(dia.year, dia.month, dia.day), estado_anterior=anterior, estado_nuevo=nuevo, usuario=usuario)


def paciente(**extra):
    datos = dict(
        fecha_derivacion=date(2026, 2, 5),
        fecha_ingreso=None,
        fecha_egreso=None,
        creado_en=dt(2026, 1, 20),
        diagnostico="GONARTROSIS",
        categoria="OA_MENOS65",
        estado="PENDIENTE",
        kine_asignado=None,
    )
    datos.update(extra)
    return NS(**datos)


def problema(**extra):
    datos = dict(
        id=1,
        diagnostico="SD DOLOROSO NO TRAUMÁTICO",
        categoria="SDNT",
        fecha_derivacion=date(2026, 11, 10),
        fecha_toma=None,
        fecha_cierre=None,
        estado="POR_TOMAR",
        kine_asignado=None,
    )
    datos.update(extra)
    return NS(**datos)


class ConstruirIngresosTests(SimpleTestCase):
    def test_solo_ingreso_sin_movimientos(self):
        lineas = construir_ingresos(paciente(), [], [])
        self.assertEqual(len(lineas), 1)
        linea = lineas[0]
        self.assertEqual(linea["tipo"], "INGRESO")
        self.assertEqual(linea["fecha_derivacion"], date(2026, 2, 5))
        self.assertIsNone(linea["fecha_ingreso"])
        self.assertIsNone(linea["fecha_egreso"])
        self.assertTrue(linea["vigente"])
        self.assertEqual(linea["responsable"], "")
        self.assertIsNone(linea["responsable_id"])
        self.assertEqual(linea["diagnostico"], ["GONARTROSIS"])
        self.assertEqual(linea["categoria"], "OA_MENOS65")
        self.assertEqual(linea["categoria_label"], Paciente.Categoria.OA_MENOS65.label)
        self.assertEqual(linea["estado"], "PENDIENTE")
        self.assertIsNone(linea["problema_id"])

    def test_sin_movimientos_usa_las_fechas_del_paciente(self):
        p = paciente(estado="ALTA_MEDICA", fecha_ingreso=date(2026, 3, 1), fecha_egreso=date(2026, 6, 1))
        linea = construir_ingresos(p, [], [])[0]
        self.assertEqual(linea["fecha_ingreso"], date(2026, 3, 1))
        self.assertEqual(linea["fecha_egreso"], date(2026, 6, 1))
        self.assertFalse(linea["vigente"])

    def test_movimientos_de_agenda_no_abren_ciclos(self):
        movs = [
            mov(1, date(2026, 3, 1), "PENDIENTE", "PENDIENTE"),
            mov(2, date(2026, 3, 2), "INGRESADO", "INGRESADO"),
        ]
        self.assertEqual(construir_ingresos(paciente(), movs, []), construir_ingresos(paciente(), [], []))

    def test_ingreso_y_egreso(self):
        movs = [
            mov(1, date(2026, 3, 1), "PENDIENTE", "INGRESADO", SEBA),
            mov(2, date(2026, 6, 1), "INGRESADO", "ALTA_MEDICA"),
        ]
        lineas = construir_ingresos(paciente(estado="ALTA_MEDICA"), movs, [])
        self.assertEqual(len(lineas), 1)
        linea = lineas[0]
        self.assertEqual(linea["fecha_ingreso"], date(2026, 3, 1))
        self.assertEqual(linea["fecha_egreso"], date(2026, 6, 1))
        self.assertFalse(linea["vigente"])
        self.assertEqual(linea["estado"], "ALTA_MEDICA")
        self.assertEqual(linea["responsable"], "Sebastián")

    def test_un_reingreso_es_una_linea_nueva(self):
        movs = [
            mov(1, date(2026, 3, 1), "PENDIENTE", "INGRESADO", SEBA),
            mov(2, date(2026, 6, 1), "INGRESADO", "ALTA_MEDICA"),
            mov(3, date(2026, 9, 1), "ALTA_MEDICA", "PENDIENTE"),
        ]
        lineas = construir_ingresos(paciente(), movs, [])
        self.assertEqual([l["tipo"] for l in lineas], ["REINGRESO", "INGRESO"])
        reingreso, ingreso = lineas
        self.assertEqual(reingreso["fecha_derivacion"], date(2026, 9, 1))
        self.assertTrue(reingreso["vigente"])
        self.assertIsNone(reingreso["fecha_ingreso"])
        self.assertFalse(ingreso["vigente"])
        # Con reingresos, la derivación original ya no es confiable: se usa la fecha de alta en el sistema.
        self.assertEqual(ingreso["fecha_derivacion"], date(2026, 1, 20))

    def test_dos_reingresos_dan_una_linea_por_ciclo(self):
        movs = [
            mov(1, date(2026, 3, 1), "PENDIENTE", "INGRESADO", SEBA),
            mov(2, date(2026, 6, 1), "INGRESADO", "ALTA_MEDICA"),
            mov(3, date(2026, 9, 1), "ALTA_MEDICA", "PENDIENTE"),
            mov(4, date(2026, 9, 10), "PENDIENTE", "INGRESADO", MANE),
            mov(5, date(2026, 12, 1), "INGRESADO", "EGRESO_VOLUNTARIO"),
            mov(6, date(2027, 2, 1), "EGRESO_VOLUNTARIO", "PENDIENTE"),
        ]
        lineas = construir_ingresos(paciente(), movs, [])
        self.assertEqual([l["tipo"] for l in lineas], ["REINGRESO", "REINGRESO", "INGRESO"])
        self.assertEqual([l["vigente"] for l in lineas], [True, False, False])
        medio = lineas[1]
        self.assertEqual(medio["fecha_derivacion"], date(2026, 9, 1))
        self.assertEqual(medio["fecha_ingreso"], date(2026, 9, 10))
        self.assertEqual(medio["fecha_egreso"], date(2026, 12, 1))
        self.assertEqual(medio["estado"], "EGRESO_VOLUNTARIO")
        self.assertEqual(lineas[0]["fecha_derivacion"], date(2027, 2, 1))

    def test_reingreso_directo_a_ingresado(self):
        movs = [
            mov(1, date(2026, 3, 1), "PENDIENTE", "INGRESADO", SEBA),
            mov(2, date(2026, 6, 1), "INGRESADO", "ALTA_MEDICA"),
            mov(3, date(2026, 9, 1), "ALTA_MEDICA", "INGRESADO", SEBA),
        ]
        lineas = construir_ingresos(paciente(estado="INGRESADO", kine_asignado=SEBA), movs, [])
        reingreso = lineas[0]
        self.assertEqual(reingreso["tipo"], "REINGRESO")
        self.assertEqual(reingreso["fecha_derivacion"], date(2026, 9, 1))
        self.assertEqual(reingreso["fecha_ingreso"], date(2026, 9, 1))
        self.assertTrue(reingreso["vigente"])

    def test_responsable_vigente_es_el_kine_y_el_pasado_quien_ingreso(self):
        movs = [
            mov(1, date(2026, 3, 1), "PENDIENTE", "INGRESADO", SEBA),
            mov(2, date(2026, 6, 1), "INGRESADO", "ALTA_MEDICA"),
            mov(3, date(2026, 9, 1), "ALTA_MEDICA", "PENDIENTE"),
        ]
        lineas = construir_ingresos(paciente(kine_asignado=MANE), movs, [])
        vigente, pasada = lineas
        self.assertEqual((vigente["responsable"], vigente["responsable_id"]), ("Mane", 7))
        self.assertEqual((pasada["responsable"], pasada["responsable_id"]), ("Sebastián", 1))

    def test_diagnostico_de_varias_lineas_se_separa(self):
        p = paciente(diagnostico="GONARTROSIS\n\nSD DOLOROSO NO TRAUMÁTICO\n")
        linea = construir_ingresos(p, [], [])[0]
        self.assertEqual(linea["diagnostico"], ["GONARTROSIS", "SD DOLOROSO NO TRAUMÁTICO"])

    def test_cada_problema_es_otra_derivacion(self):
        sin_tomar = problema(id=1)
        tomado = problema(
            id=2, diagnostico="LUMBAGO", categoria="LUMBAGOS", estado="EN_ATENCION",
            fecha_toma=dt(2026, 11, 20), kine_asignado=MANE,
        )
        lineas = construir_ingresos(paciente(), [], [sin_tomar, tomado])
        por_id = {l["problema_id"]: l for l in lineas if l["problema_id"]}
        a = por_id[1]
        self.assertEqual(a["tipo"], "OTRA_DERIVACION")
        self.assertIsNone(a["fecha_ingreso"])
        self.assertTrue(a["vigente"])
        self.assertEqual((a["responsable"], a["responsable_id"]), ("", None))
        self.assertEqual(a["estado"], "POR_TOMAR")
        self.assertEqual(a["estado_label"], "Por tomar")
        self.assertEqual(a["diagnostico"], ["SD DOLOROSO NO TRAUMÁTICO"])
        self.assertEqual(a["categoria_label"], Paciente.Categoria.SDNT.label)
        b = por_id[2]
        self.assertEqual(b["fecha_ingreso"], date(2026, 11, 20))
        self.assertEqual((b["responsable"], b["responsable_id"]), ("Mane", 7))

    def test_problema_cerrado_trae_fecha_de_cierre(self):
        cerrado = problema(estado="CERRADO", fecha_cierre=dt(2026, 12, 5))
        linea = next(l for l in construir_ingresos(paciente(), [], [cerrado]) if l["problema_id"])
        self.assertEqual(linea["fecha_egreso"], date(2026, 12, 5))
        self.assertFalse(linea["vigente"])
        self.assertEqual(linea["estado"], "CERRADO")

    def test_orden_mas_reciente_primero_y_sin_fecha_al_final(self):
        a = problema(id=1, fecha_derivacion=date(2026, 11, 10))
        sin_fecha = problema(id=2, fecha_derivacion=None)
        lineas = construir_ingresos(paciente(), [], [sin_fecha, a])
        self.assertEqual([(l["tipo"], l["problema_id"]) for l in lineas],
                         [("OTRA_DERIVACION", 1), ("INGRESO", None), ("OTRA_DERIVACION", 2)])


from rest_framework.test import APITestCase

from apps.pacientes.test_problemas import crear_kine, crear_paciente, crear_problema
from apps.usuarios.models import Usuario


class DiagnosticosEndpointTests(APITestCase):
    def url(self, paciente_id):
        return f"/api/pacientes/{paciente_id}/diagnosticos/"

    def setUp(self):
        self.kine = crear_kine()
        self.client.force_authenticate(self.kine)
        self.paciente = crear_paciente()

    def test_devuelve_ingreso_y_otra_derivacion(self):
        problema = crear_problema(self.paciente, estado="POR_TOMAR")

        r = self.client.get(self.url(self.paciente.id))

        self.assertEqual(r.status_code, 200)
        self.assertEqual([l["tipo"] for l in r.data], ["OTRA_DERIVACION", "INGRESO"])
        self.assertEqual(r.data[0]["problema_id"], problema.id)
        self.assertEqual(r.data[1]["diagnostico"], ["Lumbago"])

    def test_un_reingreso_real_aparece_como_linea_nueva(self):
        for estado in (Paciente.Estado.INGRESADO, Paciente.Estado.ALTA_MEDICA, Paciente.Estado.PENDIENTE):
            self.paciente.estado = estado
            self.paciente.save()

        r = self.client.get(self.url(self.paciente.id))

        self.assertEqual([l["tipo"] for l in r.data], ["REINGRESO", "INGRESO"])
        self.assertTrue(r.data[0]["vigente"])
        self.assertFalse(r.data[1]["vigente"])
        self.assertIsNotNone(r.data[1]["fecha_egreso"])

    def test_fechas_en_iso(self):
        r = self.client.get(self.url(self.paciente.id))
        self.assertEqual(r.data[0]["fecha_derivacion"], "2025-07-02")

    def test_medico_recibe_403(self):
        medico = Usuario.objects.create_user(
            rut="66666666-6", password="testpass", nombre="Medico", rol=Usuario.Rol.MEDICO
        )
        self.client.force_authenticate(medico)
        self.assertEqual(self.client.get(self.url(self.paciente.id)).status_code, 403)

    def test_sin_sesion_no_accede(self):
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(self.url(self.paciente.id)).status_code, (401, 403))

    def test_paciente_inexistente_da_404(self):
        self.assertEqual(self.client.get(self.url(999999)).status_code, 404)
