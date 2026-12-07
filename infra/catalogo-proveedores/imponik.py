"""Importación privada de los artículos publicados de Imponik con la sesión mayorista."""
import fcntl
import json
import logging
import re
import sys
import time
from contextlib import contextmanager
from decimal import Decimal
from pathlib import Path
from urllib.parse import quote, urlencode, urlparse
from urllib.request import Request, urlopen

from catalogo import refresh

BASE = Path(__file__).resolve().parent
DRIVER = 'http://navegador:4444'
ORIGIN = 'https://www.imponik.com.ar'
ELEMENT = 'element-6066-11e4-a52e-4f735466cecf'


def driver(path, data=None, method=None):
    request = Request(DRIVER + path, method=method,
                      data=None if data is None else json.dumps(data).encode(),
                      headers={'Content-Type': 'application/json'})
    with urlopen(request, timeout=55) as response:
        return json.load(response)['value']


@contextmanager
def session():
    info = driver('/session', {'capabilities': {'alwaysMatch': {'browserName': 'chrome', 'pageLoadStrategy': 'eager'}}})
    sid = '/session/' + info['sessionId']
    try:
        driver(sid + '/url', {'url': ORIGIN + '/cuenta/login'})
        if urlparse(driver(sid + '/url')).netloc != 'www.imponik.com.ar':
            raise ValueError('Destino del login inesperado')
        credentials = json.loads((BASE / 'imponik.json').read_text())
        driver(sid + '/timeouts', {'implicit': 10000, 'script': 40000})
        for field, selector in [('email', 'input[type=email]'), ('password', 'input[type=password]')]:
            el = driver(sid + '/element', {'using': 'css selector', 'value': selector})[ELEMENT]
            driver(sid + '/element/' + el + '/value', {'text': credentials[field]})
        submit = driver(sid + '/element', {'using': 'css selector', 'value': 'form button[type=submit]'})[ELEMENT]
        driver(sid + '/element/' + submit + '/click', {})
        for _ in range(20):
            if driver(sid + '/url').rstrip('/') == ORIGIN + '/cuenta':
                break
            time.sleep(0.5)
        else:
            raise ValueError('No se confirmó el acceso a la cuenta mayorista')
        yield sid
    finally:
        driver(sid, method='DELETE')


# Solo solicitudes GET del catálogo en el mismo origen. El precio preferente es el que muestra la ficha.
READ = """
const [path,detail,done]=arguments;
(async()=>{
  const r=await fetch(path,{signal:AbortSignal.timeout(30000)});
  if(!r.ok || new URL(r.url).origin!==location.origin) throw Error('Respuesta '+r.status);
  if(!detail) return r.json();
  const doc=new DOMParser().parseFromString(await r.text(),'text/html');
  const title=doc.querySelector('h1');
  const section=title?.closest('section');
  if(!section) throw Error('Falta la ficha');
  const box=section.querySelector('.items-baseline');
  const prices=[...(box?.querySelectorAll('span')||[])].map(n=>n.textContent.trim()).filter(x=>/^\u005c$/.test(x));
  return {nombre:title.textContent.trim(), precios:prices,
          descripcion:[...section.querySelectorAll('.whitespace-pre-line')].map(n=>n.textContent.trim()).join('\u005cn'),
          ficha:Object.fromEntries([...section.querySelectorAll('dl dt')].map(n=>[n.textContent.trim(),n.nextElementSibling?.textContent.trim()])),
          sesion_requerida:!!box?.querySelector('a[href="/cuenta/login"]')};
})().then(data=>done({data})).catch(e=>done({error:String(e)}));
"""


def read(sid, path, detail=False):
    result = driver(sid + '/execute/async', {'script': READ, 'args': [path, detail]})
    if 'error' in result:
        raise ValueError(result['error'])
    return result['data']


def pesos(display):
    if not re.fullmatch(r'\$\s*\d[\d.]*(?:,\d{1,2})?', display):
        raise ValueError('Precio de ficha desconocido')
    return Decimal(re.sub(r'[$\s.]', '', display).replace(',', '.'))


def offer(category, product, detail):
    if product.get('precio_oculto') or detail['sesion_requerida']:
        raise ValueError('Precio mayorista oculto')
    prices = list(dict.fromkeys(pesos(v) for v in detail['precios']))
    if not prices and product.get('precio'):
        raise ValueError('Falta el precio visible en ' + str(product['id']))
    stock = product.get('stock')
    status = 'consultar' if stock is None else ('disponible' if Decimal(str(stock)) > 0 else 'agotado')
    raw = dict(detail, id=product['id'], slug=product['slug'], cantidad=stock,
               precio_lista=product.get('precio'), precio_promo=product.get('precio_promo'),
               compatibles=product.get('compatibles'))
    description = '\n'.join(x for x in (detail['nombre'], detail['descripcion']) if x)
    return ('Imponik', category, description, product.get('marca_nombre') or '', '',
            str(product.get('sku') or ''), prices, status, json.dumps(raw, ensure_ascii=False))


def inventory(sid, cat_id):
    products = {}
    page = 1
    expected = None
    while True:
        params = urlencode({'limit': 30, 'page': page, 'id_categoria': cat_id})
        data = read(sid, '/api/productos.php?' + params)
        if expected is None:
            expected = int(data['total'])
        if int(data['total']) != expected or int(data['page']) != page:
            raise ValueError('La paginación del catálogo cambió durante la lectura')
        for product in data['productos']:
            products[product['id']] = product
        if page >= int(data['pages']):
            break
        page += 1
    if len(products) != expected:
        raise ValueError('Conteo incompleto de productos en la categoría')
    return products


def imponik():
    with session() as sid:
        categories = read(sid, '/api/filtros.php')['categorias']
        selected = {'modulos': {}, 'baterias': {}}
        for cat in categories:
            slug = cat['slug']
            if slug == 'modulos':
                key = 'modulos'
            elif re.fullmatch(r'baterias?(?:-\d+|-tablet)?', slug):
                key = 'baterias'
            else:
                continue
            selected[key].update(inventory(sid, cat['id']))
        for category, products in selected.items():
            if not products:
                raise ValueError('Falta la categoría ' + category)
            logging.warning('%s: %d productos visibles', category, len(products))
            for product in products.values():
                path = '/producto/' + quote(product['slug'], safe='')
                detail = read(sid, path, detail=True)
                yield offer(category, product, detail)
                time.sleep(0.15)


if __name__ == '__main__':
    logging.basicConfig(format='%(message)s')
    with (BASE / 'imponik.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            sys.exit('Ya hay una importación activa')
        refresh('Imponik', imponik, json.loads((BASE / 'conexion.json').read_text()))
