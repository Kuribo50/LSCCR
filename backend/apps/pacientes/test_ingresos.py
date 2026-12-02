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
        notas_cierre="",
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
        self.assertEqual([d["texto"] for d in linea["diagnostico"]], ["GONARTROSIS"])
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
        # Un reingreso por cambiar de estado no toca la derivación: la primera línea la conserva.
        self.assertEqual(ingreso["fecha_derivacion"], date(2026, 2, 5))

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
        self.assertEqual([d["texto"] for d in linea["diagnostico"]], ["GONARTROSIS", "SD DOLOROSO NO TRAUMÁTICO"])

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
        self.assertEqual([d["texto"] for d in a["diagnostico"]], ["SD DOLOROSO NO TRAUMÁTICO"])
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
        self.assertEqual([d["texto"] for d in r.data[1]["diagnostico"]], ["Lumbago"])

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


class ConstruirIngresosCorreccionesTests(SimpleTestCase):
    """Correcciones de la revisión final: fechas que no se inventan y datos que faltaban."""

    CICLO = [
        mov(1, date(2026, 3, 1), "PENDIENTE", "INGRESADO", SEBA),
        mov(2, date(2026, 6, 1), "INGRESADO", "ALTA_MEDICA"),
        mov(3, date(2026, 9, 1), "ALTA_MEDICA", "PENDIENTE"),
    ]

    def test_la_fecha_de_ingreso_del_paciente_no_se_atribuye_a_un_ciclo_sin_ingreso(self):
        movs = [
            mov(1, date(2026, 6, 1), "PENDIENTE", "EGRESO_ADMINISTRATIVO"),
            mov(2, date(2026, 9, 1), "EGRESO_ADMINISTRATIVO", "PENDIENTE"),
            mov(3, date(2026, 9, 10), "PENDIENTE", "INGRESADO", SEBA),
        ]
        p = paciente(estado="INGRESADO", fecha_ingreso=date(2026, 9, 10), kine_asignado=SEBA)
        reingreso, ingreso = construir_ingresos(p, movs, [])
        self.assertEqual(reingreso["fecha_ingreso"], date(2026, 9, 10))
        self.assertTrue(reingreso["ingreso"])
        self.assertIsNone(ingreso["fecha_ingreso"])
        self.assertFalse(ingreso["ingreso"])
        self.assertEqual(ingreso["fecha_egreso"], date(2026, 6, 1))

    def test_reingreso_por_cambiar_estado_conserva_la_derivacion_original(self):
        reingreso, ingreso = construir_ingresos(paciente(), self.CICLO, [])
        self.assertEqual(ingreso["fecha_derivacion"], date(2026, 2, 5))
        self.assertEqual(reingreso["fecha_derivacion"], date(2026, 9, 1))

    def test_volver_a_lista_deja_la_nueva_derivacion_en_el_reingreso(self):
        # "Volver a lista" sobrescribe la derivación del paciente con la de la nueva derivación.
        reingreso, ingreso = construir_ingresos(paciente(fecha_derivacion=date(2026, 8, 20)), self.CICLO, [])
        self.assertEqual(reingreso["fecha_derivacion"], date(2026, 8, 20))
        # La derivación original ya no se conoce: la primera línea cae a la fecha de alta en el sistema.
        self.assertEqual(ingreso["fecha_derivacion"], date(2026, 1, 20))

    def test_indicador_de_ingreso_en_los_ciclos(self):
        con = construir_ingresos(paciente(estado="ALTA_MEDICA"), self.CICLO[:2], [])[0]
        self.assertTrue(con["ingreso"])
        sin = construir_ingresos(
            paciente(estado="EGRESO_ADMINISTRATIVO"), [mov(1, date(2026, 6, 1), "PENDIENTE", "EGRESO_ADMINISTRATIVO")], []
        )[0]
        self.assertFalse(sin["ingreso"])
        legado = construir_ingresos(paciente(estado="INGRESADO"), [], [])[0]
        self.assertTrue(legado["ingreso"])
        self.assertIsNone(legado["fecha_ingreso"])
        self.assertFalse(construir_ingresos(paciente(), [], [])[0]["ingreso"])

    def test_indicador_de_ingreso_en_los_problemas(self):
        def linea(**extra):
            return next(l for l in construir_ingresos(paciente(), [], [problema(**extra)]) if l["problema_id"])

        self.assertFalse(linea(estado="POR_TOMAR")["ingreso"])
        self.assertTrue(linea(estado="EN_ATENCION", kine_asignado=MANE)["ingreso"])
        self.assertFalse(linea(estado="CERRADO")["ingreso"])  # descartado sin tomar
        self.assertTrue(linea(estado="CERRADO", kine_asignado=MANE)["ingreso"])

    def test_la_nota_de_cierre_viaja_en_las_otras_derivaciones(self):
        cerrado = problema(estado="CERRADO", fecha_cierre=dt(2026, 12, 5), notas_cierre="Se atiende en otro centro")
        lineas = construir_ingresos(paciente(), [], [cerrado])
        self.assertEqual(next(l for l in lineas if l["problema_id"])["notas_cierre"], "Se atiende en otro centro")
        self.assertEqual(next(l for l in lineas if l["tipo"] == "INGRESO")["notas_cierre"], "")


class CategoriaPorLineaDeDiagnosticoTests(SimpleTestCase):
    def test_cada_linea_de_diagnostico_trae_su_categoria(self):
        p = paciente(diagnostico="GONARTROSIS\nLUMBAGO")
        linea = construir_ingresos(p, [], [])[0]
        self.assertEqual(
            [(d["texto"], d["categoria"], d["categoria_label"]) for d in linea["diagnostico"]],
            [("GONARTROSIS", "OA_MENOS65", "Artrosis"), ("LUMBAGO", "LUMBAGOS", "Lumbagos")],
        )

    def test_el_catalogo_decide_la_categoria_de_la_linea(self):
        p = paciente(diagnostico="Cervicalgia")
        con_catalogo = construir_ingresos(p, [], [], catalogo={"CERVICALGIA": "OTROS_NEUROS"})[0]["diagnostico"][0]
        self.assertEqual((con_catalogo["categoria"], con_catalogo["a_revisar"]), ("OTROS_NEUROS", False))
        sin_catalogo = construir_ingresos(p, [], [])[0]["diagnostico"][0]
        self.assertEqual((sin_catalogo["categoria"], sin_catalogo["a_revisar"]), ("LUMBAGOS", True))

    def test_la_otra_derivacion_trae_la_categoria_del_problema(self):
        lineas = construir_ingresos(paciente(), [], [problema(diagnostico="SD DOLOROSO NO TRAUMÁTICO", categoria="SDNT")])
        otra = next(l for l in lineas if l["problema_id"])
        self.assertEqual(
            otra["diagnostico"],
            [{"texto": "SD DOLOROSO NO TRAUMÁTICO", "categoria": "SDNT", "categoria_label": "SDNT", "a_revisar": False}],
        )

    def test_cada_linea_del_resultado_tiene_su_propia_lista(self):
        movs = [
            mov(1, date(2026, 6, 1), "PENDIENTE", "ALTA_MEDICA"),
            mov(2, date(2026, 9, 1), "ALTA_MEDICA", "PENDIENTE"),
        ]
        reingreso, ingreso = construir_ingresos(paciente(), movs, [])
        self.assertIsNot(reingreso["diagnostico"], ingreso["diagnostico"])
        self.assertIsNot(reingreso["diagnostico"][0], ingreso["diagnostico"][0])


class CategoriaPorLineaEnElEndpointTests(APITestCase):
    def test_el_endpoint_usa_el_catalogo_de_la_base(self):
        from apps.pacientes.models import DiagnosticoCatalogo

        DiagnosticoCatalogo.objects.create(diagnostico="LUMBAGO", categoria="LUMBAGOS")
        kine = crear_kine()
        self.client.force_authenticate(kine)
        paciente_real = crear_paciente(diagnostico="Lumbago", categoria="LUMBAGOS")
        r = self.client.get(f"/api/pacientes/{paciente_real.id}/diagnosticos/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(
            r.data[0]["diagnostico"],
            [{"texto": "Lumbago", "categoria": "LUMBAGOS", "categoria_label": "Lumbagos", "a_revisar": False}],
        )
