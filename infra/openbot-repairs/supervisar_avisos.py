"""Supervisión local del detector y de los comprobantes de la rutina de WhatsApp."""
import fcntl
import json
import os
import sqlite3
import subprocess
import sys
import time
from contextlib import closing
from pathlib import Path

BASE = Path(__file__).resolve().parent
LEDGER = Path("/data/OpenBot/Shared/Data/maccell-avisos-tecnicos/avisos.sqlite3")
GRACE = 12 * 60


def ensure_detector(base):
    # El propio detector mantiene este bloqueo durante toda su ejecución.
    with (base / "seguimiento_pantallas.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return False
    with (base / "seguimiento_pantallas.log").open("ab") as log:
        worker = subprocess.Popen([sys.executable, "-Bu", str(base / "seguimiento_pantallas.py")],
                                  cwd=base, stdin=subprocess.DEVNULL, stdout=log,
                                  stderr=log, start_new_session=True)
    time.sleep(0.5)
    if worker.poll() is not None:
        raise RuntimeError("El detector no pudo iniciar")
    return True


def still_current(data):
    sql = '''SELECT r."statusId" NOT IN (1, 10) AND h.id = (
                 SELECT last.id FROM repair_status_history last WHERE last."repairId"=r.id
                   AND last."toStatusId"=2 AND last."fromStatusId" IS DISTINCT FROM 2
                 ORDER BY last."createdAt" DESC,last.id DESC LIMIT 1
             ) AS vigente
             FROM repairs r JOIN repair_status_history h ON r.id=h."repairId"
             WHERE h.id=$1 AND r."ticketNumber"=$2'''
    cmd = subprocess.run([sys.executable, "-B", str(BASE / "crm_read.py")], timeout=20, check=True,
                         capture_output=True, text=True, input=json.dumps({
                             "sql": sql, "params": [data["history_id"], data["ticket"]]}))
    rows = json.loads(cmd.stdout)["rows"]
    return bool(rows and rows[0]["vigente"])


def review(queue, ledger, now, current=still_current):
    totals = {"confirmados": 0, "reactivados": 0, "cerrados": 0}
    rows = queue.execute("SELECT id,datos FROM detecciones WHERE estado='enviado'").fetchall()
    for ident, raw in rows:
        data = json.loads(raw)
        history, ticket = data["history_id"], data["ticket"]
        receipts = dict(ledger.execute("SELECT destinatario,comprobante FROM envios WHERE mov=? AND ticket=?",
                                       (history, ticket)))
        state = "enviado"
        if all(receipts.get(name) for name in ("brayan", "brian")):
            state = "confirmado"
            totals["confirmados"] += 1
        elif "revisar_desde" not in data:
            data["revisar_desde"] = now + GRACE
        elif now < data["revisar_desde"]:
            continue
        else:
            search = ledger.execute("SELECT vence FROM busquedas WHERE ticket=? AND mensaje IS NULL",
                                    (ticket,)).fetchone()
            if search and search[0] and search[0] > now:
                continue
            if current(data):
                attempt = data.get("recuperaciones", 0) + 1
                data.update(recuperaciones=attempt, delivery_id=f"{ident}-r{attempt}",
                            revisar_desde=now + min(GRACE * 2 ** min(attempt, 5), 6 * 3600))
                state = "pendiente"
                totals["reactivados"] += 1
            else:
                state = "cerrado"
                totals["cerrados"] += 1
        with queue:
            queue.execute("UPDATE detecciones SET datos=?,estado=? WHERE id=? AND estado='enviado' AND datos=?",
                          (json.dumps(data, ensure_ascii=False), state, ident, raw))
    return totals


def main():
    os.umask(0o077)
    # Dos invocaciones simultáneas no pueden iniciar dos recuperaciones.
    with (BASE / "supervisar_avisos.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        started = ensure_detector(BASE)
        with closing(sqlite3.connect((BASE / "seguimiento_pantallas.sqlite3").as_uri() + "?mode=rw",
                                     uri=True)) as queue, closing(sqlite3.connect(
                                         LEDGER.as_uri() + "?mode=ro", uri=True)) as ledger:
            print(json.dumps(dict(detector_reiniciado=started, **review(queue, ledger, int(time.time())))))


if __name__ == "__main__":
    main()
