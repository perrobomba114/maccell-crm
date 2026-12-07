import sqlite3
import tempfile
import unittest
from pathlib import Path
from avisos import run
from incremental import initialize, process


class AvisosTest(unittest.TestCase):
    def test_shared_search_and_partial_delivery(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "queue"
            db = sqlite3.connect(path)
            owner = run(db, "preparar", ["T"])["reserva"]
            other = sqlite3.connect(path)
            self.assertEqual(run(other, "preparar", ["T"])["estado"], "en_preparacion")
            run(db, "guardar", ["T", owner], "Pantalla y batería")
            self.assertEqual(run(other, "preparar", ["T"])["estado"], "listo")
            a = run(db, "reservar", ["M", "brayan", "T"])
            b = run(other, "reservar", ["M", "brian", "T"])
            self.assertEqual(a["mensaje"], b["mensaje"])
            run(db, "confirmar", ["M", "brayan", a["reserva"]], "wa-1")
            self.assertEqual(run(other, "reservar", ["M", "brayan", "T"])["estado"], "enviado")
            self.assertEqual(run(db, "reservar", ["M", "brian", "T"])["estado"], "conciliar")
            run(db, "fallo_confirmado", ["M", "brian", b["reserva"]], "rechazado antes de enviar")
            b = run(other, "reservar", ["M", "brian", "T"])
            run(db, "confirmar", ["M", "brian", b["reserva"]], "wa-2")
            self.assertEqual(run(other, "reservar", ["M", "brian", "T"])["comprobante"], "wa-2")
            db.close()
            other.close()

    def test_incremental_restart_and_error(self):
        with tempfile.TemporaryDirectory() as folder:
            inbox, queue = [Path(folder)/n for n in ("in", "out")]
            with sqlite3.connect(inbox) as db:
                db.execute("CREATE TABLE events(id TEXT PRIMARY KEY,occurred_at,type,data)")
                db.executemany("INSERT INTO events VALUES(?,?,?,?)", [
                    ("old","today","repair.taken","{}"), ("new","yesterday","repair.taken","{}"),
                    ("skip","today","repair.delivered","{}")])
            with sqlite3.connect(queue) as db:
                db.execute("CREATE TABLE detecciones(id TEXT PRIMARY KEY,estado,datos)")
                initialize(db, 1)
            def fail(event):
                raise ValueError("CRM temporalmente inaccesible")
            with self.assertRaises(ValueError):
                process(inbox.as_uri()+"?mode=ro", queue, fail, [])
            calls = []
            def classify(event):
                calls.append(event[0])
                return "pendiente", {}
            for _ in range(2):
                process(inbox.as_uri()+"?mode=ro", queue, classify, [])
            self.assertEqual(calls, ["new"])
            with sqlite3.connect(queue) as db:
                self.assertEqual(db.execute("SELECT pos FROM cursor_tomas").fetchone()[0],3)

if __name__ == "__main__":
    unittest.main()
