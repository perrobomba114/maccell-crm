import json
import unittest

from modulos_prueba import leer_ubicaciones


class ModulosPruebaTest(unittest.TestCase):
    def test_conserva_ubicaciones_y_notas_sin_mezclar_baterias(self):
        rows = [['CAJA 4'], ['28', 'A51 C/M', ''], ['29', 'A51 C/M', 'líneas'],
                ['CAJA 11'], ['93', 'BATERIA A51', '']]
        ofertas = list(leer_ubicaciones(rows))
        self.assertEqual([(o[2], json.loads(o[8])) for o in ofertas], [
            ('A51 C/M', {'caja': 4, 'ubicacion': 28, 'observaciones': ''}),
            ('A51 C/M', {'caja': 4, 'ubicacion': 29, 'observaciones': 'líneas'})])
        self.assertTrue(all(o[6] == [] for o in ofertas))
