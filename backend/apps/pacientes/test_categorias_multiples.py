from django.db import IntegrityError, transaction
from django.test import TestCase

from apps.pacientes.models import CategoriaPaciente, Paciente
from apps.pacientes.test_problemas import crear_paciente


class CategoriaPacienteModeloTests(TestCase):
    def test_se_crea_con_origen_diagnostico_y_sin_revisar_por_defecto(self):
        paciente = crear_paciente()
        fila = CategoriaPaciente.objects.create(paciente=paciente, categoria="LUMBAGOS")
        self.assertEqual(fila.origen, CategoriaPaciente.Origen.DIAGNOSTICO)
        self.assertFalse(fila.a_revisar)
        self.assertEqual(fila.motivo, "")
        self.assertEqual(paciente.categorias.count(), 1)

    def test_no_admite_la_misma_categoria_dos_veces_para_un_paciente(self):
        paciente = crear_paciente()
        CategoriaPaciente.objects.create(paciente=paciente, categoria="LUMBAGOS")
        with self.assertRaises(IntegrityError), transaction.atomic():
            CategoriaPaciente.objects.create(paciente=paciente, categoria="LUMBAGOS")

    def test_dos_pacientes_pueden_tener_la_misma_categoria(self):
        a = crear_paciente(rut="111111111")
        b = crear_paciente(rut="222222222")
        CategoriaPaciente.objects.create(paciente=a, categoria="LUMBAGOS")
        CategoriaPaciente.objects.create(paciente=b, categoria="LUMBAGOS")
        self.assertEqual(CategoriaPaciente.objects.filter(categoria="LUMBAGOS").count(), 2)

    def test_se_borra_con_el_paciente(self):
        paciente = crear_paciente()
        CategoriaPaciente.objects.create(paciente=paciente, categoria="LUMBAGOS")
        Paciente.objects.filter(pk=paciente.pk).delete()
        self.assertEqual(CategoriaPaciente.objects.count(), 0)
