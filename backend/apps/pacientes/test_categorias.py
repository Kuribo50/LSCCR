from django.test import SimpleTestCase

from apps.pacientes.models import Paciente


class CategoriaEnumTests(SimpleTestCase):
    def test_neuro_prioritarios_existe(self):
        categoria = Paciente.Categoria.NEURO_PRIORITARIOS
        self.assertEqual(categoria.value, "NEURO_PRIORITARIOS")
        self.assertEqual(categoria.label, "Neuro prioritarios")
        self.assertLessEqual(len(categoria.value), 20)

    def test_oa_menos65_se_llama_artrosis(self):
        self.assertEqual(Paciente.Categoria.OA_MENOS65.label, "Artrosis")
        self.assertEqual(Paciente.Categoria.OA_MENOS65.value, "OA_MENOS65")

    def test_mas65_sigue_existiendo_para_datos_antiguos(self):
        self.assertIn("MAS65", Paciente.Categoria.values)
