import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from proveedor_faltante import process


class SupplierReminderTest(unittest.TestCase):
    def test_replay_restart_and_single_recipient(self):
        with tempfile.TemporaryDirectory() as tmp:
            inbox, queue = (Path(tmp)/name for name in ("inbox", "queue"))
            data = json.dumps({"ticketNumber": "MAC2-TEST", "technician": {"id": "responsable"}})
            with sqlite3.connect(inbox) as db:
                db.execute("CREATE TABLE events(id,type,data)")
                db.executemany("INSERT INTO events VALUES(?,?,?)",
                               [("old", "repair.taken", data), ("supplier_abc", "repair.module_supplier_missing", data)] * 2)
            calls = []
            def send(*args):
                calls.append(args)
                return "delivery-test"
            for _ in range(2):
                process(inbox.as_uri()+"?mode=ro", queue, send)
            self.assertEqual(calls, [("supplier_abc", "MAC2-TEST", "responsable")])
