import test from "node:test";
import assert from "node:assert/strict";
import { assertInvoicingEnabled } from "@/lib/invoice-control";

test("una pausa global impide emitir y reactivar habilita el siguiente intento", async () => {
    let paused = true;
    const read = async () => paused;
    await assert.rejects(assertInvoicingEnabled(read), /pausada por Administración/);
    paused = false;
    await assertInvoicingEnabled(read);
    await assert.rejects(assertInvoicingEnabled(async () => { throw new Error("offline"); }));
});
