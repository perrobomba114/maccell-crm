"""Libro de búsquedas por ticket y envíos por movimiento/destinatario de la rutina."""
import json
import os
import sqlite3
import sys
import time
import uuid
from pathlib import Path

RECIPIENTS = {"brayan", "brian"}


def run(db, action, args, content=""):
    # Serializa únicamente la reserva/confirmación, nunca el acceso a proveedores o WhatsApp.
    db.execute("BEGIN IMMEDIATE")
    with db:
        db.execute("CREATE TABLE IF NOT EXISTS busquedas(ticket TEXT PRIMARY KEY, owner TEXT, vence INTEGER, mensaje TEXT)")
        db.execute("CREATE TABLE IF NOT EXISTS envios(mov TEXT, destinatario TEXT, ticket TEXT NOT NULL,"
                   "owner TEXT NOT NULL, comprobante TEXT, PRIMARY KEY(mov,destinatario))")
        if action == "preparar":
            ticket, = args
            row = db.execute("SELECT owner,vence,mensaje FROM busquedas WHERE ticket=?", (ticket,)).fetchone()
            if row and row[2]:
                return {"estado": "listo", "mensaje": row[2]}
            if row and row[1] > time.time():
                return {"estado": "en_preparacion"}
            owner = uuid.uuid4().hex
            db.execute("INSERT INTO busquedas VALUES(?,?,?,NULL) ON CONFLICT(ticket) DO UPDATE SET "
                       "owner=excluded.owner, vence=excluded.vence", (ticket, owner, int(time.time()) + 1800))
            return {"estado": "buscar", "reserva": owner}
        if action == "guardar":
            ticket, owner = args
            if not content.strip():
                raise ValueError("Falta el resumen")
            count = db.execute("UPDATE busquedas SET mensaje=?,owner=NULL,vence=NULL "
                               "WHERE ticket=? AND owner=?", (content.strip(), ticket, owner)).rowcount
            if count != 1:
                raise ValueError("Reserva de búsqueda vencida o ajena")
            return {"estado": "listo"}
        if action == "reservar":
            movement, recipient, ticket = args
            if recipient not in RECIPIENTS:
                raise ValueError("Destinatario inválido")
            row = db.execute("SELECT ticket,comprobante,owner FROM envios WHERE mov=? AND destinatario=?",
                             (movement, recipient)).fetchone()
            if row:
                if row[0] != ticket:
                    raise ValueError("El movimiento pertenece a otro ticket")
                return {"estado": "enviado" if row[1] else "conciliar", "comprobante": row[1], "reserva": row[2]}
            summary = db.execute("SELECT mensaje FROM busquedas WHERE ticket=?", (ticket,)).fetchone()
            if not summary or not summary[0]:
                raise ValueError("Resumen pendiente")
            owner = uuid.uuid4().hex
            db.execute("INSERT INTO envios VALUES(?,?,?,?,NULL)", (movement, recipient, ticket, owner))
            return {"estado": "enviar", "reserva": owner, "mensaje": summary[0]}
        if action in ("confirmar", "fallo_confirmado"):
            movement, recipient, owner = args
            if not content.strip():
                raise ValueError("Falta comprobante o evidencia del rechazo")
            if action == "confirmar":
                count = db.execute("UPDATE envios SET comprobante=? WHERE mov=? AND destinatario=? "
                                   "AND owner=? AND comprobante IS NULL",
                                   (content.strip(), movement, recipient, owner)).rowcount
            else:
                count = db.execute("DELETE FROM envios WHERE mov=? AND destinatario=? AND owner=? "
                                   "AND comprobante IS NULL", (movement, recipient, owner)).rowcount
            if count != 1:
                raise ValueError("Reserva de envío inexistente o ya confirmada")
            return {"estado": "enviado" if action == "confirmar" else "reintentable"}
        raise ValueError("Acción inválida")


if __name__ == "__main__":
    os.umask(0o077)
    db = sqlite3.connect(Path(__file__).with_name("avisos.sqlite3"), timeout=15)
    action, *args = sys.argv[1:]
    try:
        body = sys.stdin.read() if action in ("guardar", "confirmar", "fallo_confirmado") else ""
        print(json.dumps(run(db, action, args, body), ensure_ascii=False))
    finally:
        db.close()
