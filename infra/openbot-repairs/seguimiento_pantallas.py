"""Detector local de transiciones repair.taken para avisos de módulos."""
import ctypes
from datetime import datetime, timezone
import hashlib
import hmac
import json
import os
import sqlite3
import struct
import subprocess
import sys
import time
from contextlib import closing
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from eventos_taller import BANDEJA, SUCURSALES, instante, local

BASE = Path(__file__).resolve().parent
DIRECTORIO = b"/data/maccell-repairs"
DESTINATARIOS = ("BRAYAN OJEDA TECNICO", "BRIAN DAVID TECNICO")
WEBHOOK_URL = os.environ.get("OPENBOT_REPAIR_WEBHOOK_URL") or (BASE / ".firma-repuestos" / "url").read_text().strip()
# Quitar solo la observación estética permite detectar un pedido adicional en el mismo ticket.
SQL = r"""
SELECT st.name AS estado,
       regexp_replace(concat_ws(' / ', r."problemDescription", r.diagnosis),
           '\mdetalles?\s+(?:(?:en|de)\s+(?:la\s+)?)?pantallas?\M', ' ', 'gi') ~*
       '\m(pantallas?|m[oó]dulos?|t[aá]ctil(es)?|displays?|lcd|oled|amoled)\M' AS pantalla
FROM repair_status_history h JOIN repairs r ON r.id=h."repairId"
JOIN repair_statuses st ON st.id=h."toStatusId"
WHERE h.id=$1 AND h."toStatusId"=(SELECT id FROM repair_statuses WHERE name='Tomado por Técnico')
  AND r."ticketNumber"=$2 AND r."branchId"=$3
"""


def clasificar(fila):
    ident, fecha, tipo, raw = fila
    d = json.loads(raw)
    if tipo != "repair.taken":
        return "otro evento", None
    history_id = d.get("historyId")
    if not history_id or ident != history_id + "_taken" or d.get("branchId") not in SUCURSALES:
        return "fuera de alcance", None
    req = dict(sql=SQL, params=[history_id, d["ticketNumber"], d["branchId"]])
    proc = subprocess.run([sys.executable, "-B", str(BASE / "crm_read.py")],
                          input=json.dumps(req), capture_output=True, text=True, check=True)
    rows = json.loads(proc.stdout)["rows"]
    if not rows:
        raise ValueError("falta historial")
    h = rows[0]
    if h["estado"] != "Tomado por Técnico" or not h["pantalla"]:
        return "descartado", None
    return "pendiente", dict(id=ident, history_id=history_id, ticket=d["ticketNumber"],
                             modelo=d["model"], sucursal=SUCURSALES[d["branchId"]],
                             hora=local(instante(fecha)), occurred_at_utc=fecha)


def procesar():
    from proveedor_faltante import process as process_suppliers
    from incremental import process
    try:
        process(BANDEJA, BASE / "seguimiento_pantallas.sqlite3", clasificar, DESTINATARIOS)
        process_suppliers(BANDEJA, BASE / "seguimiento_pantallas.sqlite3")
    except (ValueError, subprocess.SubprocessError, sqlite3.OperationalError) as exc:
        print("Lectura pendiente:", type(exc).__name__, file=sys.stderr, flush=True)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def publicar_pendientes():
    secret_path = os.environ.get("OPENBOT_REPAIR_WEBHOOK_SECRET_FILE", str(BASE / ".firma-repuestos" / "firma"))
    if not secret_path:
        return
    try:
        secret = Path(secret_path).read_bytes().strip()
    except OSError:
        return
    opener = build_opener(NoRedirect)
    with closing(sqlite3.connect(BASE / "seguimiento_pantallas.sqlite3")) as cola:
        rows = cola.execute("SELECT id,datos FROM detecciones WHERE estado='pendiente' ORDER BY id").fetchall()
        for ident, raw in rows:
            data = json.loads(raw)
            payload = json.dumps({"type": "repair.taken", "occurredAt": data["occurred_at_utc"],
                                  "data": {"historyId": data["history_id"], "ticketNumber": data["ticket"],
                                           "branchId": next(k for k, v in SUCURSALES.items() if v == data["sucursal"]),
                                           "model": data["modelo"], "destinatarios": data["destinatarios"]}},
                                 ensure_ascii=False, separators=(",", ":"))
            delivery_id = data.get("delivery_id", ident)
            timestamp = str(int(time.time()))
            signature = hmac.new(secret, ".".join((timestamp, delivery_id, payload)).encode(), hashlib.sha256).hexdigest()
            request = Request(WEBHOOK_URL, data=payload.encode(), headers={
                "content-type": "application/json", "x-openbot-delivery-id": delivery_id,
                "x-openbot-timestamp": timestamp, "x-openbot-signature": "sha256=" + signature,
            }, method="POST")
            try:
                with opener.open(request, timeout=10) as response:
                    if response.status not in (200, 202):
                        continue
                    response.read()
            except (HTTPError, URLError, TimeoutError, OSError):
                continue
            with cola:
                cola.execute("UPDATE detecciones SET estado='enviado', datos=? WHERE id=? AND estado='pendiente'",
                             (json.dumps(dict(data, enviado_a_rutina=True), ensure_ascii=False), ident))


def escuchar():
    libc = ctypes.CDLL(None, use_errno=True)
    fd = libc.inotify_init1(os.O_CLOEXEC)
    if fd < 0 or libc.inotify_add_watch(fd, DIRECTORIO, 0x8 | 0x80 | 0x200) < 0:
        raise OSError(ctypes.get_errno(), "inotify")
    procesar()
    publicar_pendientes()
    while True:
        import select
        ready, _, _ = select.select([fd], [], [], 15)
        if not ready:
            procesar()  # Recupera notificaciones perdidas usando el cursor local.
            publicar_pendientes()
            continue
        buf = os.read(fd, 65536)
        cambiado = False
        while buf:
            _, mask, _, size = struct.unpack_from("iIII", buf)
            nombre = buf[16:16+size].rstrip(b"\0")
            cambiado |= bool(mask & 0x4000) or nombre in {b"events.sqlite3", b"events.sqlite3-wal", b"events.sqlite3-journal"}
            buf = buf[16+size:]
        if cambiado:
            procesar()
        publicar_pendientes()


if __name__ == "__main__":
    os.umask(0o077)
    import fcntl
    with (BASE / "seguimiento_pantallas.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        escuchar()
