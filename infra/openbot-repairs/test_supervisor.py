import json
import sqlite3
import unittest

from supervisar_avisos import GRACE, review


class SupervisorTest(unittest.TestCase):
    def test_incomplete_or_ambiguous_delivery_preserves_business_id(self):
        q, ledger = sqlite3.connect(":memory:"), sqlite3.connect(":memory:")
        self.addCleanup(q.close)
        self.addCleanup(ledger.close)
        q.execute("CREATE TABLE detecciones(id PRIMARY KEY, estado, datos)")
        ledger.execute("CREATE TABLE envios(mov,ticket,destinatario,comprobante)")
        ledger.execute("CREATE TABLE busquedas(ticket,vence,mensaje)")
        data = json.dumps({"history_id": "h", "ticket": "t"})
        q.execute("INSERT INTO detecciones VALUES('h_taken','enviado',?)", (data,))
        ledger.execute("INSERT INTO envios VALUES('h','t','brayan','wa1')")
        ledger.execute("INSERT INTO envios VALUES('h','t','brian',NULL)")
        current = lambda _: True
        review(q, ledger, 100, current)
        self.assertEqual(review(q, ledger, 101, current)["reactivados"], 0)
        ledger.execute("INSERT INTO busquedas VALUES('t',9999,NULL)")
        self.assertEqual(review(q, ledger, 101 + GRACE, current)["reactivados"], 0)
        ledger.execute("UPDATE busquedas SET mensaje='resumen',vence=NULL")
        self.assertEqual(review(q, ledger, 102 + GRACE, current)["reactivados"], 1)
        state, raw = q.execute("SELECT estado,datos FROM detecciones").fetchone()
        self.assertEqual(state, "pendiente")
        d = json.loads(raw)
        self.assertEqual((d["history_id"], d["delivery_id"]), ("h", "h_taken-r1"))
        q.execute("UPDATE detecciones SET estado='enviado'")
        ledger.execute("UPDATE envios SET comprobante='wa2' WHERE destinatario='brian'")
        self.assertEqual(review(q, ledger, 103 + GRACE, current)["confirmados"], 1)
        self.assertEqual(review(q, ledger, 99999, current)["reactivados"], 0)
