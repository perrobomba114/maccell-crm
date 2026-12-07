from decimal import Decimal
import json
import unittest
from imponik import offer


class TestImponik(unittest.TestCase):
    def test_ficha_guarda_precio_final_stock_y_descripcion(self):
        row = offer('modulos', {'id': 1, 'slug': 'g42', 'sku': '9559', 'stock': '7.0000',
                                'precio': 55280, 'precio_promo': 52516},
                    {'nombre': 'G42', 'precios': ['$ 52.516', '$ 55.280'], 'sesion_requerida': False,
                     'descripcion': 'Módulo con táctil', 'ficha': {'Tipo de panel': 'OLED'}})
        raw = json.loads(row[-1])
        self.assertEqual(row[2], 'G42\nMódulo con táctil')
        self.assertEqual(row[6:8], ([Decimal('52516'), Decimal('55280')], 'disponible'))
        self.assertEqual(Decimal(raw['cantidad']), 7)
        self.assertEqual(raw['ficha']['Tipo de panel'], 'OLED')
