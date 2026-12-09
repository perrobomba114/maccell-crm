import unittest
from catalogo import mobile_row, vg_module_description

class TestCatalogo(unittest.TestCase):
    def test_agotado_con_precio_de_lista(self):
        row = mobile_row('modulos', ['MOTO G42', 'ORIG', 0, 'MOTOROLA', 55600], {'MOTO G42'})
        self.assertEqual((row[6], row[7]), ([55600], 'agotado'))

    def test_referencias_vg_con_prefijo_compartido(self):
        for brand, reference, aliases in [
            ('Motorola', 'G 60S-51-81', 'G60S, G51, G81'),
            ('Motorola', 'G10/30', 'G10, G30'),
            ('Motorola', 'edge 30 pro/20 pro/20', 'EDGE 30 Pro, EDGE 20 Pro, EDGE 20'),
            ('Lg', 'K42-52-62-62plus', 'K42, K52, K62, K62 Plus'),
            ('Samsung', 'A02S/03/03S/a04e', 'A02S, A03, A03S, A04E'),
            ('Samsung', 'j6plus/J4plus-core', 'J6 Plus, J4 Plus, J4 Core'),
        ]:
            with self.subTest(reference=reference):
                self.assertEqual(vg_module_description(brand, reference), f'{reference} ({aliases})')

    def test_no_infiere_modelos_a_partir_de_marco_otra_marca_o_red(self):
        for brand, ref in [('LG', 'K51 C/M'), ('MotoROLA', 'G51/5G'), ('ZTE', 'G 60S-51-81'),
                           ('Motorola', 'G60S-51-81 PRO MAX'), ('Motorola', 'E32/g22')]:
            self.assertEqual(vg_module_description(brand, ref), ref)
