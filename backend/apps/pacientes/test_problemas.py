from datetime import date

from django.test import TestCase

from apps.pacientes.models import Paciente, ProblemaPaciente
from apps.pacientes.services import categorias_clinicas


def crear_paciente(**extra):
    datos = dict(
        id_ccr=f"P{Paciente.objects.count() + 1:05d}",
        fecha_derivacion=date(2025, 7, 2),
        nombre="PACIENTE PRUEBA",
        rut="111111111",
        edad=50,
        diagnostico="Lumbago",
        profesional="KINESIOLOGO",
        prioridad=Paciente.Prioridad.ALTA,
        categoria=Paciente.Categoria.LUMBAGOS,
    )
    datos.update(extra)
    return Paciente.objects.create(**datos)


class CategoriasClinicasTests(TestCase):
    def test_separa_lineas_y_conserva_orden(self):
        resultado = categorias_clinicas("LUMBAGO\nCOXARTROSIS\nPARALISIS DEL BELL")
        self.assertEqual(resultado[:2], ["LUMBAGOS", "OA_MENOS65"])

    def test_ignora_sin_clasificar_y_repetidos(self):
        self.assertEqual(categorias_clinicas("XYZ\nGonartrosis\nCoxartrosis"), ["OA_MENOS65"])

    def test_texto_vacio(self):
        self.assertEqual(categorias_clinicas(""), [])


class ProblemaPacienteModelTests(TestCase):
    def test_se_crea_por_confirmar_por_defecto(self):
        paciente = crear_paciente()
        problema = ProblemaPaciente.objects.create(
            paciente=paciente,
            diagnostico="Hombro doloroso",
            categoria=Paciente.Categoria.HOMBROS,
            fecha_derivacion=date(2025, 7, 9),
        )
        self.assertEqual(problema.estado, "POR_CONFIRMAR")
        self.assertEqual(paciente.problemas.count(), 1)


from rest_framework.exceptions import ValidationError

from apps.pacientes.models import MovimientoPaciente
from apps.pacientes import services
from apps.usuarios.models import Usuario


def crear_kine(rut="22222222-2", nombre="Kine Uno", **extra):
    return Usuario.objects.create_user(
        rut=rut, password="testpass", nombre=nombre, rol=Usuario.Rol.KINE, **extra
    )


def crear_problema(paciente=None, **extra):
    paciente = paciente or crear_paciente()
    datos = dict(
        paciente=paciente,
        diagnostico="Hombro doloroso",
        categoria=Paciente.Categoria.HOMBROS,
        fecha_derivacion=date(2025, 7, 9),
    )
    datos.update(extra)
    return ProblemaPaciente.objects.create(**datos)


class ServiciosProblemaTests(TestCase):
    def setUp(self):
        self.kine = crear_kine()
        self.otro = crear_kine(rut="33333333-3", nombre="Kine Dos")

    def test_confirmar_pasa_a_por_tomar_y_guarda_quien_y_cuando(self):
        problema = crear_problema()
        services.confirmar_problema(problema, self.kine)
        problema.refresh_from_db()
        self.assertEqual(problema.estado, "POR_TOMAR")
        self.assertEqual(problema.confirmado_por, self.kine)
        self.assertIsNotNone(problema.fecha_confirmacion)

    def test_confirmar_puede_corregir_categoria_y_diagnostico(self):
        problema = crear_problema()
        services.confirmar_problema(problema, self.kine, diagnostico="Manguito rotador", categoria="SDT")
        problema.refresh_from_db()
        self.assertEqual(problema.categoria, "SDT")
        self.assertEqual(problema.diagnostico, "Manguito rotador")

    def test_confirmar_desde_en_atencion_falla(self):
        problema = crear_problema(estado="EN_ATENCION")
        with self.assertRaises(ValidationError):
            services.confirmar_problema(problema, self.kine)

    def test_descartar_sin_notas_falla(self):
        problema = crear_problema()
        with self.assertRaises(ValidationError):
            services.descartar_problema(problema, self.kine, "  ")

    def test_descartar_con_notas_deja_cerrado(self):
        problema = crear_problema()
        services.descartar_problema(problema, self.kine, "No es un problema aparte")
        problema.refresh_from_db()
        self.assertEqual(problema.estado, "CERRADO")
        self.assertEqual(problema.notas_cierre, "No es un problema aparte")
        self.assertIsNotNone(problema.fecha_cierre)

    def test_tomar_asigna_y_pasa_a_en_atencion(self):
        problema = crear_problema(estado="POR_TOMAR")
        services.tomar_problema(problema, self.kine)
        problema.refresh_from_db()
        self.assertEqual(problema.estado, "EN_ATENCION")
        self.assertEqual(problema.kine_asignado, self.kine)

    def test_tomar_dos_veces_no_pisa_al_primero(self):
        problema = crear_problema(estado="POR_TOMAR")
        services.tomar_problema(problema, self.kine)
        repetido = ProblemaPaciente.objects.get(pk=problema.pk)
        repetido.estado = "POR_TOMAR"  # copia en memoria desactualizada
        repetido.kine_asignado = None
        with self.assertRaises(ValidationError):
            services.tomar_problema(repetido, self.otro)
        problema.refresh_from_db()
        self.assertEqual(problema.kine_asignado, self.kine)

    def test_tomar_desde_por_confirmar_falla(self):
        problema = crear_problema()
        with self.assertRaises(ValidationError):
            services.tomar_problema(problema, self.kine)

    def test_cerrar_sin_notas_falla_y_con_notas_cierra(self):
        problema = crear_problema(estado="EN_ATENCION", kine_asignado=self.kine)
        with self.assertRaises(ValidationError):
            services.cerrar_problema(problema, self.kine, "")
        services.cerrar_problema(problema, self.kine, "Alta del problema")
        problema.refresh_from_db()
        self.assertEqual(problema.estado, "CERRADO")
        self.assertEqual(problema.notas_cierre, "Alta del problema")

    def test_cada_accion_deja_un_movimiento(self):
        problema = crear_problema()
        services.confirmar_problema(problema, self.kine)
        services.tomar_problema(problema, self.kine)
        services.cerrar_problema(problema, self.kine, "Listo")
        self.assertEqual(MovimientoPaciente.objects.filter(paciente=problema.paciente).count(), 3)

    def test_problemas_abiertos_excluye_cerrados(self):
        paciente = crear_paciente()
        crear_problema(paciente)
        crear_problema(paciente, estado="CERRADO")
        self.assertEqual(services.problemas_abiertos(paciente).count(), 1)

    def test_el_estado_del_paciente_no_cambia(self):
        paciente = crear_paciente(estado=Paciente.Estado.INGRESADO)
        problema = crear_problema(paciente)
        services.confirmar_problema(problema, self.kine)
        services.tomar_problema(problema, self.kine)
        services.cerrar_problema(problema, self.kine, "Listo")
        paciente.refresh_from_db()
        self.assertEqual(paciente.estado, Paciente.Estado.INGRESADO)


from rest_framework.test import APITestCase


class ProblemasApiTests(APITestCase):
    URL = "/api/problemas-paciente/"

    def setUp(self):
        self.kine = crear_kine()
        self.otro = crear_kine(rut="33333333-3", nombre="Kine Dos")
        self.encargado = crear_kine(rut="44444444-4", nombre="Encargado", es_encargado=True)
        self.admin = Usuario.objects.create_user(
            rut="55555555-5", password="testpass", nombre="Admin", rol=Usuario.Rol.ADMIN
        )
        self.medico = Usuario.objects.create_user(
            rut="66666666-6", password="testpass", nombre="Medico", rol=Usuario.Rol.MEDICO
        )
        self.paciente = crear_paciente()

    def test_lista_filtra_por_estado_y_por_paciente(self):
        por_tomar = crear_problema(self.paciente, estado="POR_TOMAR")
        crear_problema(self.paciente)  # por confirmar
        otro_paciente = crear_paciente(rut="999999999", nombre="OTRO")
        crear_problema(otro_paciente, estado="POR_TOMAR")
        self.client.force_authenticate(self.kine)

        r = self.client.get(self.URL, {"estado": "POR_TOMAR", "paciente": self.paciente.id})

        self.assertEqual(r.status_code, 200)
        datos = r.data["results"] if isinstance(r.data, dict) else r.data
        self.assertEqual([d["id"] for d in datos], [por_tomar.id])
        self.assertEqual(datos[0]["paciente_nombre"], "PACIENTE PRUEBA")
        self.assertIn("dias_espera", datos[0])

    def test_medico_no_puede_listar(self):
        self.client.force_authenticate(self.medico)
        self.assertEqual(self.client.get(self.URL).status_code, 403)

    def test_kine_confirma_y_medico_no(self):
        problema = crear_problema(self.paciente)
        self.client.force_authenticate(self.medico)
        self.assertEqual(self.client.post(f"{self.URL}{problema.id}/confirmar/").status_code, 403)
        self.client.force_authenticate(self.kine)
        r = self.client.post(f"{self.URL}{problema.id}/confirmar/", {"categoria": "SDT"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["estado"], "POR_TOMAR")
        self.assertEqual(r.data["categoria"], "SDT")

    def test_tomar_solo_kine_y_no_dos_veces(self):
        problema = crear_problema(self.paciente, estado="POR_TOMAR")
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.post(f"{self.URL}{problema.id}/tomar/").status_code, 403)
        self.client.force_authenticate(self.kine)
        r = self.client.post(f"{self.URL}{problema.id}/tomar/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["kine_asignado"], self.kine.id)
        self.client.force_authenticate(self.otro)
        self.assertEqual(self.client.post(f"{self.URL}{problema.id}/tomar/").status_code, 400)
        problema.refresh_from_db()
        self.assertEqual(problema.kine_asignado, self.kine)

    def test_cerrar_lo_hace_el_responsable_el_encargado_o_admin(self):
        problema = crear_problema(self.paciente, estado="EN_ATENCION", kine_asignado=self.kine)
        cuerpo = {"notas": "Listo"}
        self.client.force_authenticate(self.otro)
        self.assertEqual(self.client.post(f"{self.URL}{problema.id}/cerrar/", cuerpo, format="json").status_code, 403)
        self.client.force_authenticate(self.kine)
        self.assertEqual(self.client.post(f"{self.URL}{problema.id}/cerrar/", cuerpo, format="json").status_code, 200)
        otro_problema = crear_problema(self.paciente, estado="EN_ATENCION", kine_asignado=self.kine)
        self.client.force_authenticate(self.encargado)
        self.assertEqual(
            self.client.post(f"{self.URL}{otro_problema.id}/cerrar/", cuerpo, format="json").status_code, 200
        )

    def test_descartar_sin_notas_da_400(self):
        problema = crear_problema(self.paciente)
        self.client.force_authenticate(self.kine)
        self.assertEqual(self.client.post(f"{self.URL}{problema.id}/descartar/", {}, format="json").status_code, 400)
        r = self.client.post(f"{self.URL}{problema.id}/descartar/", {"notas": "Repetido"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["estado"], "CERRADO")


class BloqueoEgresoTests(APITestCase):
    def setUp(self):
        self.kine = crear_kine()
        self.client.force_authenticate(self.kine)

    def _cambiar(self, paciente, estado, notas="Cierre del caso"):
        return self.client.post(
            f"/api/pacientes/{paciente.id}/cambiar-estado/", {"estado": estado, "notas": notas}, format="json"
        )

    def test_alta_con_problema_abierto_da_400(self):
        paciente = crear_paciente(estado=Paciente.Estado.INGRESADO, kine_asignado=self.kine)
        crear_problema(paciente, estado="POR_TOMAR")

        r = self._cambiar(paciente, "ALTA_MEDICA")

        self.assertEqual(r.status_code, 400)
        self.assertIn("diagnósticos abiertos", r.data["detail"])
        paciente.refresh_from_db()
        self.assertEqual(paciente.estado, Paciente.Estado.INGRESADO)

    def test_alta_con_problemas_solo_cerrados_funciona(self):
        paciente = crear_paciente(estado=Paciente.Estado.INGRESADO, kine_asignado=self.kine)
        crear_problema(paciente, estado="CERRADO")

        r = self._cambiar(paciente, "ALTA_MEDICA")

        self.assertEqual(r.status_code, 200)

    def test_cambio_a_estado_no_final_no_se_bloquea(self):
        paciente = crear_paciente(estado=Paciente.Estado.PENDIENTE, kine_asignado=self.kine)
        crear_problema(paciente, estado="POR_TOMAR")

        r = self._cambiar(paciente, "INGRESADO", notas="")

        self.assertEqual(r.status_code, 200)


import csv
import tempfile
from io import StringIO
from pathlib import Path

from django.core.management import call_command
from django.core.management.base import CommandError


class SepararLineasDiagnosticoTests(TestCase):
    def test_principal_es_la_linea_de_la_categoria_del_paciente(self):
        self.assertEqual(
            services.separar_lineas_diagnostico("COXARTROSIS\nLUMBAGO", "LUMBAGOS"),
            ("LUMBAGO", ["COXARTROSIS"]),
        )

    def test_mayor_65_el_principal_es_la_primera_linea(self):
        self.assertEqual(
            services.separar_lineas_diagnostico("LUMBAGO\nCOXARTROSIS", "MAS65"),
            ("LUMBAGO", ["COXARTROSIS"]),
        )

    def test_sin_linea_que_calce_el_principal_es_la_primera(self):
        self.assertEqual(
            services.separar_lineas_diagnostico("COXARTROSIS\nHOMBRO DOLOROSO", "LUMBAGOS"),
            ("COXARTROSIS", ["HOMBRO DOLOROSO"]),
        )

    def test_no_duplica_lineas_repetidas(self):
        self.assertEqual(services.separar_lineas_diagnostico("A\na\n\nB", "MAS65"), ("A", ["B"]))

    def test_una_sola_linea_no_tiene_otras(self):
        self.assertEqual(services.separar_lineas_diagnostico("LUMBAGO", "LUMBAGOS"), ("LUMBAGO", []))


class ComandoSepararProblemasTests(TestCase):
    ALERTA = "Aparece en varias categorías de la planilla (Lumbagos, Artrosis): confirmar la categoría."

    def setUp(self):
        self.carpeta = tempfile.mkdtemp()
        self.respaldo = str(Path(self.carpeta) / "respaldo.csv")
        self.multi = crear_paciente(
            diagnostico="LUMBAGO\nCOXARTROSIS\nOTROS NEUROMUSCULARES",
            categoria=Paciente.Categoria.LUMBAGOS,
            alerta=self.ALERTA,
        )
        self.una_linea = crear_paciente(rut="222222222", nombre="UNA LINEA", diagnostico="LUMBAGO")
        self.sin_alerta = crear_paciente(
            rut="333333333", nombre="SIN ALERTA", diagnostico="LUMBAGO\nCOXARTROSIS"
        )

    def correr(self, *args):
        salida = StringIO()
        call_command("separar_problemas_existentes", *args, stdout=salida)
        return salida.getvalue()

    def test_sin_aplicar_solo_simula(self):
        salida = self.correr()
        self.assertEqual(ProblemaPaciente.objects.count(), 0)
        self.multi.refresh_from_db()
        self.assertIn("COXARTROSIS", self.multi.diagnostico)
        self.assertIn("111111111", salida)
        self.assertNotIn("333333333", salida)  # sin la alerta, solo con --todos

    def test_aplicar_sin_respaldo_falla_sin_escribir(self):
        with self.assertRaises(CommandError):
            self.correr("--aplicar")
        self.assertEqual(ProblemaPaciente.objects.count(), 0)

    def test_respaldo_dentro_del_repositorio_se_rechaza(self):
        dentro = str(Path(__file__).resolve().parent / "respaldo_no.csv")
        with self.assertRaises(CommandError):
            self.correr("--aplicar", "--respaldo", dentro)
        self.assertFalse(Path(dentro).exists())

    def test_aplicar_crea_problemas_respalda_y_limpia_la_alerta(self):
        self.correr("--aplicar", "--respaldo", self.respaldo)

        self.multi.refresh_from_db()
        self.assertEqual(self.multi.diagnostico, "LUMBAGO")
        self.assertEqual(self.multi.categoria, Paciente.Categoria.LUMBAGOS)
        self.assertEqual(self.multi.alerta, "")
        problemas = list(self.multi.problemas.order_by("id"))
        self.assertEqual([p.diagnostico for p in problemas], ["COXARTROSIS", "OTROS NEUROMUSCULARES"])
        self.assertEqual([p.categoria for p in problemas], ["OA_MENOS65", "OTROS_NEUROS"])
        self.assertTrue(all(p.estado == "POR_CONFIRMAR" for p in problemas))
        self.assertTrue(all(p.fecha_derivacion == self.multi.fecha_derivacion for p in problemas))
        self.assertTrue(MovimientoPaciente.objects.filter(paciente=self.multi, notas__contains="Problemas separados").exists())
        with open(self.respaldo, encoding="utf-8", newline="") as f:
            filas = list(csv.DictReader(f))
        self.assertEqual(filas[0]["diagnostico_previo"], "LUMBAGO\nCOXARTROSIS\nOTROS NEUROMUSCULARES")
        self.assertEqual(filas[0]["alerta_previa"], self.ALERTA)

    def test_no_toca_pacientes_de_una_linea_ni_sin_alerta(self):
        self.correr("--aplicar", "--respaldo", self.respaldo)
        self.una_linea.refresh_from_db()
        self.sin_alerta.refresh_from_db()
        self.assertEqual(self.una_linea.diagnostico, "LUMBAGO")
        self.assertEqual(self.sin_alerta.diagnostico, "LUMBAGO\nCOXARTROSIS")

    def test_todos_incluye_pacientes_sin_alerta(self):
        self.correr("--aplicar", "--todos", "--respaldo", self.respaldo)
        self.sin_alerta.refresh_from_db()
        self.assertEqual(self.sin_alerta.diagnostico, "LUMBAGO")
        self.assertEqual(self.sin_alerta.problemas.count(), 1)

    def test_segunda_ejecucion_no_duplica(self):
        self.correr("--aplicar", "--respaldo", self.respaldo)
        cantidad = ProblemaPaciente.objects.count()
        self.correr("--aplicar", "--respaldo", str(Path(self.carpeta) / "respaldo2.csv"))
        self.assertEqual(ProblemaPaciente.objects.count(), cantidad)

    def test_respaldo_existente_no_se_sobrescribe(self):
        self.correr("--aplicar", "--respaldo", self.respaldo)
        contenido = Path(self.respaldo).read_text(encoding="utf-8")
        with self.assertRaises(CommandError):
            self.correr("--aplicar", "--todos", "--respaldo", self.respaldo)
        self.assertEqual(Path(self.respaldo).read_text(encoding="utf-8"), contenido)
        self.sin_alerta.refresh_from_db()
        self.assertEqual(self.sin_alerta.diagnostico, "LUMBAGO\nCOXARTROSIS")

    def test_no_toca_pacientes_egresados(self):
        egresado = crear_paciente(
            rut="444444444",
            nombre="EGRESADO",
            diagnostico="LUMBAGO\nCOXARTROSIS",
            estado=Paciente.Estado.ALTA_MEDICA,
            alerta=self.ALERTA,
        )
        salida = self.correr("--aplicar", "--todos", "--respaldo", self.respaldo)
        egresado.refresh_from_db()
        self.assertEqual(egresado.diagnostico, "LUMBAGO\nCOXARTROSIS")
        self.assertEqual(egresado.problemas.count(), 0)
        self.assertNotIn("444444444", salida)


class EgresoPorLlamadoTests(APITestCase):
    """El bloqueo de egreso también vale cuando un llamado deja al paciente egresado."""

    def setUp(self):
        self.kine = crear_kine()
        self.client.force_authenticate(self.kine)

    def llamar(self, paciente, **datos):
        return self.client.post(f"/api/pacientes/{paciente.id}/registrar-llamado/", datos, format="json")

    def test_llamado_que_egresa_con_problema_abierto_da_400(self):
        paciente = crear_paciente(estado=Paciente.Estado.PENDIENTE, kine_asignado=self.kine)
        crear_problema(paciente, estado="POR_TOMAR")

        r = self.llamar(paciente, resultado="RECHAZA_ATENCION", notas="Se atiende en otro centro")

        self.assertEqual(r.status_code, 400)
        paciente.refresh_from_db()
        self.assertEqual(paciente.estado, Paciente.Estado.PENDIENTE)
        self.assertEqual(paciente.llamados.count(), 0)

    def test_llamado_que_egresa_sin_problemas_abiertos_funciona(self):
        paciente = crear_paciente(estado=Paciente.Estado.PENDIENTE, kine_asignado=self.kine)
        crear_problema(paciente, estado="CERRADO")

        r = self.llamar(paciente, resultado="RECHAZA_ATENCION", notas="Se atiende en otro centro")

        self.assertEqual(r.status_code, 201 if r.status_code == 201 else 200)
        paciente.refresh_from_db()
        self.assertEqual(paciente.estado, Paciente.Estado.EGRESO_VOLUNTARIO)


from django.utils import timezone


class ProblemaFechaTomaTests(APITestCase):
    def setUp(self):
        self.kine = crear_kine()

    def test_tomar_guarda_la_fecha_de_toma(self):
        problema = crear_problema(estado="POR_TOMAR")
        antes = timezone.now()
        services.tomar_problema(problema, self.kine)
        problema.refresh_from_db()
        self.assertIsNotNone(problema.fecha_toma)
        self.assertGreaterEqual(problema.fecha_toma, antes)
        self.assertLessEqual(problema.fecha_toma, timezone.now())

    def test_un_problema_sin_tomar_no_tiene_fecha_de_toma(self):
        problema = crear_problema(estado="POR_TOMAR")
        self.assertIsNone(problema.fecha_toma)

    def test_la_api_incluye_fecha_toma(self):
        problema = crear_problema(estado="POR_TOMAR")
        self.client.force_authenticate(self.kine)
        r = self.client.get("/api/problemas-paciente/", {"paciente": problema.paciente_id})
        datos = r.data["results"] if isinstance(r.data, dict) else r.data
        self.assertIn("fecha_toma", datos[0])
        self.assertIsNone(datos[0]["fecha_toma"])
