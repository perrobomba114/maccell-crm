"""Recibe avisos confirmados del CRM sobre una conexión SSE persistente."""
import json
import os
import sqlite3
import time
from contextlib import closing
from datetime import datetime, timezone
from http.client import HTTPException
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def save(db, event):
    return db.execute("INSERT INTO events (id, occurred_at, type, data) VALUES (?, ?, ?, ?) "
                      "ON CONFLICT(id) DO NOTHING",
                      (event["id"], event["occurredAt"], event["type"],
                       json.dumps(event["data"], ensure_ascii=False))).rowcount


def receive(db, request):
    with request({"live": "1"}) as stream:
        if stream.headers.get_content_type() != "text/event-stream":
            raise ValueError("Respuesta SSE inválida")
        ready = False
        kind = "message"
        for raw in stream:
            line = raw.decode().rstrip("\r\n")
            if line.startswith("event: "):
                kind = line[7:]
            elif line.startswith("data: "):
                if kind == "ready":
                    # LISTEN ya está activo. Los commits concurrentes llegan por el stream.
                    started = db.execute("SELECT started FROM progress WHERE id=1").fetchone()[0]
                    params = {"since": started}
                    while True:
                        with request(params) as response:
                            page = json.load(response)
                        with db:
                            for event in page["events"]:
                                save(db, event)
                        if not page["hasMore"]:
                            break
                        last = page["events"][-1]
                        params = {"since": last["occurredAt"], "afterId": last["id"]}
                    ready = True
                    with db:
                        db.execute("UPDATE progress SET reconciled=?, last_poll=? WHERE id=1", (now(), now()))
                    print("Escuchando avisos de MACCELL", flush=True)
                elif ready:
                    event = json.loads(line[6:])
                    if event["occurredAt"] < started:
                        continue
                    with db:
                        inserted = save(db, event)
                        db.execute("UPDATE progress SET last_poll=? WHERE id=1", (now(),))
                    if inserted:
                        print("Recibido", event["type"], flush=True)
                kind = "message"
            elif ready and line.startswith(":"):
                with db:
                    db.execute("UPDATE progress SET last_poll=? WHERE id=1", (now(),))
    raise ConnectionError("Stream cerrado")


def main():
    state = Path(os.environ.get("OPENBOT_REPAIR_DIR", "/data/maccell-repairs"))
    url = os.environ["OPENBOT_REPAIR_EVENTS_URL"]
    if urlsplit(url).scheme != "https":
        raise ValueError("Se requiere HTTPS")
    opener = build_opener(NoRedirect)
    def request(params):
        token = (state / "api-token").read_text().strip()
        return opener.open(Request(url + "?" + urlencode(params),
                                   headers={"Authorization": "Bearer " + token}), timeout=75)

    # La bandeja ya existe. mode=rw evita crear una base vacía en otro volumen.
    with closing(sqlite3.connect((state / "events.sqlite3").as_uri() + "?mode=rw", uri=True)) as db:
        while True:
            try:
                receive(db, request)
            except (OSError, HTTPException, ValueError, sqlite3.Error) as error:
                print("Reconectando a MACCELL:", type(error).__name__, flush=True)
                time.sleep(5)


if __name__ == "__main__":
    main()
