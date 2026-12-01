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
