"""Cursor de la bandeja append-only; un solo detector posee el bloqueo de ejecución."""
import json
from contextlib import closing
import sqlite3


def initialize(db, watermark):
    with db:
        db.execute("CREATE TABLE IF NOT EXISTS cursor_tomas (id INTEGER PRIMARY KEY CHECK(id=1), pos INTEGER NOT NULL)")
        db.execute("INSERT OR IGNORE INTO cursor_tomas VALUES(1,?)", (watermark,))


def process(source_uri, queue_path, classify, recipients):
    with closing(sqlite3.connect(source_uri, uri=True)) as source, closing(sqlite3.connect(queue_path)) as queue:
        pos = queue.execute("SELECT pos FROM cursor_tomas WHERE id=1").fetchone()[0]
        end = source.execute("SELECT coalesce(max(rowid),0) FROM events").fetchone()[0]
        if end < pos:
            raise RuntimeError("La bandeja fue reemplazada; revisar el cursor")
        while pos < end:
            rows = source.execute("SELECT rowid,id,occurred_at,type,data FROM events "
                                  "WHERE rowid>? AND rowid<=? AND type='repair.taken' "
                                  "ORDER BY rowid LIMIT 64", (pos, end)).fetchall()
            if not rows:
                with queue:
                    queue.execute("UPDATE cursor_tomas SET pos=? WHERE id=1", (end,))
                break
            for offset, *event in rows:
                known = queue.execute("SELECT 1 FROM detecciones WHERE id=?", (event[0],)).fetchone()
                if not known:
                    status, data = classify(event)
                    if status == "pendiente":
                        data["destinatarios"] = list(recipients)
                with queue:
                    if not known:
                        queue.execute("INSERT INTO detecciones(id,estado,datos) VALUES(?,?,?)",
                                      (event[0], status, json.dumps(data or {}, ensure_ascii=False)))
                    queue.execute("UPDATE cursor_tomas SET pos=? WHERE id=1", (offset,))
                pos = offset
