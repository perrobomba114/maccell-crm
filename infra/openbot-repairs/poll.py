"""Sincroniza una vez el historial del CRM a la bandeja local de OpenBot."""
import json
import os
import sqlite3
from contextlib import closing
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def iso(date):
    return date.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def sync(db, fetch, now):
    db.execute("CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, occurred_at TEXT NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL)")
    db.execute("CREATE TABLE IF NOT EXISTS progress (id INTEGER PRIMARY KEY CHECK(id=1), started TEXT NOT NULL, last_poll TEXT NOT NULL, reconciled TEXT NOT NULL)")
    with db:
        db.execute("INSERT OR IGNORE INTO progress VALUES (1, ?, ?, ?)", (iso(now),) * 3)
    started, last_poll, reconciled = db.execute("SELECT started, last_poll, reconciled FROM progress").fetchone()
    # Releer desde la activación diariamente recupera transacciones confirmadas tarde.
    full = now - datetime.fromisoformat(reconciled.replace("Z", "+00:00")) >= timedelta(days=1)
    since = started if full else max(started, iso(datetime.fromisoformat(last_poll.replace("Z", "+00:00")) - timedelta(minutes=5)))
    params = {"since": since}
    while True:
        page = fetch(params)
        with db:
            for event in page["events"]:
                db.execute("INSERT INTO events VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
                           (event["id"], event["occurredAt"], event["type"], json.dumps(event["data"], ensure_ascii=False)))
        if not page["hasMore"]:
            break
        last = page["events"][-1]
        params = {"since": last["occurredAt"], "afterId": last["id"]}
    with db:
        db.execute("UPDATE progress SET last_poll=max(last_poll, ?), reconciled=max(reconciled, ?) WHERE id=1",
                   (iso(now), iso(now) if full else reconciled))


if __name__ == "__main__":
    url = os.environ["OPENBOT_REPAIR_EVENTS_URL"]
    if urlsplit(url).scheme != "https":
        raise ValueError("La URL de MACCELL debe usar HTTPS")
    token = os.environ["OPENBOT_REPAIR_EVENTS_TOKEN"]
    opener = build_opener(NoRedirect)

    def fetch(params):
        request = Request(url + "?" + urlencode(params), headers={"Authorization": "Bearer " + token})
        with opener.open(request, timeout=20) as response:
            return json.load(response)

    os.umask(0o077)
    with closing(sqlite3.connect(os.environ["OPENBOT_REPAIR_INBOX"])) as inbox:
        sync(inbox, fetch, datetime.now(timezone.utc))
