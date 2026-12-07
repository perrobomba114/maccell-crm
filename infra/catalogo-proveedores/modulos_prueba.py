"""Ubicaciones y observaciones de las pantallas de prueba del taller."""
import csv
import io
import json
import re

from catalogo import BASE, download, refresh

PROVEEDOR = 'Módulo de prueba'


def leer_ubicaciones(rows):
    cajas = {}
    vistas = set()
    for row in rows:
        for col in range(0, len(row), 4):
            ubicacion, modelo, nota = (row[col:col + 3] + ['', '', ''])[:3]
            ubicacion = ubicacion.strip()
            header = re.fullmatch(r'CAJA\s+(\d+)', ubicacion, re.I)
            if header:
                cajas[col] = int(header[1])
                continue
            if not any(v.strip() for v in (ubicacion, modelo, nota)):
                continue
            if col not in cajas or not ubicacion.isdecimal() or not modelo.strip():
                raise ValueError('Ubicación sin caja, número o modelo')
            if re.match(r'\s*(?:BATER[IÍ]A|PLACA)\b', modelo, re.I):
                continue
            caja = cajas[col]
            lugar = (caja, int(ubicacion))
            if lugar in vistas:
                raise ValueError('Ubicación repetida en la caja')
            vistas.add(lugar)
            datos = {'caja': caja, 'ubicacion': int(ubicacion), 'observaciones': nota.strip()}
            yield (PROVEEDOR, 'modulos', modelo.strip(), '', '', f'C{caja}-{ubicacion}', [],
                   'consultar', json.dumps(datos, ensure_ascii=False))


def modulos():
    url = (BASE / 'modulos-prueba.url').read_text().strip()
    data = download(url).decode('utf-8-sig')
    return leer_ubicaciones(csv.reader(io.StringIO(data)))


if __name__ == '__main__':
    refresh(PROVEEDOR, modulos, json.loads((BASE / 'conexion.json').read_text()), categories=('modulos',))
