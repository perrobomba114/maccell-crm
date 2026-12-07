import unittest
from catalogo import mobile_row

class TestCatalogo(unittest.TestCase):
    def test_agotado_con_precio_de_lista(self):
        row = mobile_row('modulos', ['MOTO G42', 'ORIG', 0, 'MOTOROLA', 55600], {'MOTO G42'})
        self.assertEqual((row[6], row[7]), ([55600], 'agotado'))
