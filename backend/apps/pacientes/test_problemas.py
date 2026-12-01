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
        self.assertIn("problemas abiertos", r.data["detail"])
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
