"""Despacha a GERENTE un recordatorio por reparación desde la bandeja SSE local."""
import json
import re
import subprocess
from pathlib import Path
from contextlib import closing
import sqlite3

CLI = ["/data/.local/share/node-v24.23.0/bin/node", "/opt/OpenBot/app/resources/cli/openbot-cli.mjs"]
CONTACTS_FILE = Path(__file__).with_name("proveedor-contactos.json")


def dispatch(event_id, ticket, actor):
    if not re.fullmatch(r"[\w-]+", ticket) or not re.fullmatch(r"supplier_[a-z0-9]+", event_id):
        raise ValueError("Identificador de ticket o evento inválido")
    contact = json.loads(CONTACTS_FILE.read_text()).get(actor)
    if not contact:
        raise ValueError("Falta vincular el contacto del técnico responsable")
    message = f"Reparación #{ticket}: no cargaste dónde compraste el módulo. Agregá el proveedor antes de finalizar."
    task = (f"Usá WhatsApp para enviar exclusivamente a {contact} este recordatorio interno: {message}\n"
            "Comprobá antes el chat individual por el texto y número de reparación. Si ya figura enviado, "
            "devolvé ese comprobante sin repetirlo. Si el destinatario es ambiguo o el envío queda incierto, "
            "pedí revisión. Al terminar devolvé únicamente el ID real del mensaje.")
    cmd = subprocess.run([*CLI, "run", "GERENTE", "-", "--id", event_id, "--json"], input=task,
                         capture_output=True, text=True, check=True, timeout=12)
    return json.loads(cmd.stdout)["deliveryId"]


def process(source_uri, queue_path, send=dispatch):
    with closing(sqlite3.connect(source_uri, uri=True)) as src, closing(sqlite3.connect(queue_path)) as db:
        with db:
            db.execute("CREATE TABLE IF NOT EXISTS cursor_proveedor(pos INTEGER NOT NULL)")
            db.execute("INSERT INTO cursor_proveedor SELECT 0 WHERE NOT EXISTS(SELECT 1 FROM cursor_proveedor)")
            db.execute("CREATE TABLE IF NOT EXISTS avisos_proveedor(id TEXT PRIMARY KEY, ticket TEXT, actor TEXT, delivery TEXT)")
            pos, = db.execute("SELECT pos FROM cursor_proveedor").fetchone()
            end, = src.execute("SELECT COALESCE(MAX(rowid),0) FROM events").fetchone()
            if end < pos:
                raise RuntimeError("La bandeja de reparaciones fue reemplazada")
            for ident, raw in src.execute("SELECT id,data FROM events WHERE rowid>? AND rowid<=? "
                                          "AND type='repair.module_supplier_missing'", (pos, end)):
                data = json.loads(raw)
                db.execute("INSERT OR IGNORE INTO avisos_proveedor VALUES(?,?,?,NULL)",
                           (ident, data["ticketNumber"], (data.get("technician") or {}).get("id")))
            db.execute("UPDATE cursor_proveedor SET pos=?", (end,))
        for ident, ticket, actor in db.execute("SELECT id,ticket,actor FROM avisos_proveedor WHERE delivery IS NULL"):
            try:
                delivery = send(ident, ticket, actor)
                if not delivery:
                    raise ValueError("Falta el comprobante de recepción de GERENTE")
            except (KeyError, ValueError, OSError, subprocess.SubprocessError) as error:
                print("Recordatorio pendiente", ident, str(error) if isinstance(error, ValueError) else type(error).__name__, flush=True)
                continue
            with db:
                db.execute("UPDATE avisos_proveedor SET delivery=? WHERE id=?", (delivery, ident))
