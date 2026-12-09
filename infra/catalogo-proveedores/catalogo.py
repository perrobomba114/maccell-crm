"""Catálogo privado de pantallas y baterías. Una transacción independiente por proveedor."""
import io
import json
import re
import sys
import unicodedata
from pathlib import Path
from urllib.request import urlopen

import openpyxl
import pg8000.dbapi

BASE = Path(__file__).resolve().parent
VG = 'https://docs.google.com/spreadsheets/d/1H6CaDQiPpHYD9ZSDNmbtSy5PA9eaINJM-V1YQuhfclo/export?format=xlsx'
MOBILE = 'https://mobilerep-5a2ae-default-rtdb.firebaseio.com/'
AGOTADOS = 'https://mobile-rep-backend.vercel.app/api/publico/agotados'


def download(url):
    with urlopen(url, timeout=60) as response:
        data = response.read(16_000_001)
    if len(data) > 16_000_000:
        raise ValueError('Lista demasiado grande')
    return data


def mobile_row(category, values, missing, descriptions=None):
    name, quality, _, brand = values[:4]
    price = values[4] if len(values) > 4 and values[4] is not None else values[2]
    price = int(price or 0)
    key = re.sub(r'\s*C\s*/\s*M\s*', ' C/M', re.sub(r'\s*/\s*', '/', ' '.join(name.upper().split())))
    stock = 'agotado' if price <= 0 or key in missing else 'disponible'
    return ('Mobile Rep', category, name, brand or '', quality or '', '', [price] if price > 0 else [], stock,
            json.dumps({'fila': values, 'descripcion_calidad': (descriptions or {}).get((category, quality))}, ensure_ascii=False))


def mobile():
    info = json.loads(download(AGOTADOS))
    if not info['ok'] or not isinstance(info['agotados'], list):
        raise ValueError('Falta la lista de agotados')
    missing = set(info['agotados'])
    descriptions = {}
    section = ''
    for item in json.loads(download(MOBILE + 'calidades.json')):
        if item['type'] == 'header':
            section = unicodedata.normalize('NFKD', item['text']).encode('ascii', 'ignore').decode().lower().strip()
        elif item['type'] == 'item':
            descriptions[(section, item['code'])] = item.get('desc')

    for category in ('modulos', 'baterias'):
        values = json.loads(download(MOBILE + category + '.json'))
        for row in values.values() if isinstance(values, dict) else values:
            if not row:
                continue
            if not row[1] and row[0].strip().upper() in ('CADETERIA','CUENTA CORRIENTE','ENCOMIENDA','ENVIO','ENVIOS','FLETE','PLACA DE CARGA','PIN DE CARGA','MODELO','MODELOS'):
                continue
            yield mobile_row(category, row, missing, descriptions)


def red(cell):
    if not cell.fill or not cell.font:
        return False
    colors = (cell.fill.fgColor if cell.fill.patternType == 'solid' else None, cell.font.color)
    return any(c and c.type == 'rgb' and c.rgb[-6:].upper() == 'FF0000' for c in colors)


def vg_module_description(brand, description):
    # La primera parte conserva la fila que reconoce el técnico en la lista de VG.
    family = str(brand or '').strip().lower()
    reference = description.strip().upper()
    if family == 'samsung' and re.fullmatch(r'J6\s*PLUS\s*/\s*J4\s*PLUS\s*-\s*CORE', reference):
        models = ['J6 Plus', 'J4 Plus', 'J4 Core']
    else:
        prefixes = {'motorola': 'G|E|EDGE', 'samsung': 'A|J|M', 'lg': 'K|Q'}.get(family)
        if not prefixes:
            return description
        number = r'[0-9]+(?:S|I|E|C)?(?:\s*(?:PLUS|PRO|LITE|PLAY))?'
        # Cada número abreviado hereda el último prefijo explícito en la referencia.
        items = re.split(r'\s*[-/]\s*', reference)
        if len(items) < 2:
            return description
        prefix = None
        abbreviated = False
        models = []
        for item in items:
            match = re.fullmatch(rf'({prefixes})?\s*({number})', item)
            if not match:
                return description
            explicit, suffix = match.groups()
            if explicit:
                prefix = explicit
            elif prefix:
                abbreviated = True
            else:
                return description
            suffix = re.sub(r'\s*(PLUS|PRO|LITE|PLAY)$', lambda m: ' ' + m[1].title(), suffix)
            models.append(prefix + (' ' if prefix == 'EDGE' else '') + suffix)
        if not abbreviated:
            return description
    return description.rstrip() + ' (' + ', '.join(models) + ')'


def vg():
    book = openpyxl.load_workbook(io.BytesIO(download(VG)), data_only=True, read_only=True)
    for category in ('modulos', 'baterias'):
        sheet = book[category.upper()]
        rows = iter(sheet.rows)
        next(rows)
        headers = [str(c.value).strip().lower() for c in next(rows)]
        starts = [i for i, h in enumerate(headers) if h == 'marca']
        if not starts:
            raise ValueError('Encabezados VG desconocidos')
        for row in rows:
            for start, end in zip(starts, starts[1:] + [len(headers)]):
                cells = row[start:end]
                values = [c.value for c in cells]
                if len(values) < 3 or not values[1]:
                    continue
                fields = headers[start:end]
                if fields[1] != 'modelo':
                    raise ValueError('Cambió el formato de VG')
                code = values[fields.index('codigo')] if 'codigo' in fields else ''
                prices = [v for v in values[2:] if isinstance(v, (float, int)) and v > 0]
                stock = 'agotado' if any(red(c) for c in cells if c.value is not None) else 'consultar'
                description = str(values[1])
                if category == 'modulos':
                    description = vg_module_description(values[0], description)
                yield ('VG', category, description, str(values[0] or ''), '', str(code or ''),
                       prices, stock, json.dumps(values, default=str))
    book.close()


def refresh(provider, source, config, categories=('modulos', 'baterias')):
    rows = list(source())
    conn = pg8000.dbapi.connect(**config, timeout=20)
    try:
        cur = conn.cursor()
        cur.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", ('catalogo:' + provider,))
        for category in categories:
            cur.execute('SELECT count(*) FROM catalogo_proveedores.ofertas WHERE proveedor=%s AND categoria=%s', (provider, category))
            previous = cur.fetchone()[0]
            if sum(r[1] == category for r in rows) < max(1, previous * 0.6):
                raise ValueError('Lista vacía o incompleta: ' + category)
        cur.execute('DELETE FROM catalogo_proveedores.ofertas WHERE proveedor=%s', (provider,))
        cur.executemany('INSERT INTO catalogo_proveedores.ofertas (proveedor,categoria,descripcion,marca,calidad,codigo,precios_ars,disponibilidad,original) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)', rows)
        conn.commit()
        print(provider, len(rows), flush=True)
    finally:
        conn.close()


if __name__ == '__main__':
    config = json.loads((BASE / 'conexion.json').read_text())
    failed = False
    for provider, source in [('Mobile Rep', mobile), ('VG', vg)]:
        try:
            refresh(provider, source, config)
        except Exception as error:
            failed = True
            print(provider, type(error).__name__, str(error)[:220], file=sys.stderr)
    sys.exit(int(failed))
