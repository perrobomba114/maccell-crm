import assert from "node:assert/strict";
import test from "node:test";
import { sendRepairFinish } from "../lib/repairs/send-finish";

test("un cierre sin fotos no culpa a las fotos si se pierde la respuesta y no se reenvía solo", async (t) => {
    const form = new FormData();
    form.set("diagnosis", "Prueba");
    const send = t.mock.method(globalThis, "fetch", async () => { throw new TypeError("Failed to fetch"); });
    const result = await sendRepairFinish(form);
    assert.equal(result.success, false);
    assert.doesNotMatch(result.error ?? "", /foto/i);
    assert.match(result.error ?? "", /verificá.*estado/i);
    assert.equal(send.mock.callCount(), 1);
    assert.equal(form.get("diagnosis"), "Prueba");
});

test("envía cuatro fotos, una mayor a 30 MB, en partes y confirma una sola vez", async (t) => {
    const form = new FormData();
    form.set("repairId", "test");
    const sizes = [31 * 1024 ** 2, 1, 2, 3];
    for (const size of sizes) form.append("images", new File([new Uint8Array(size)], "a.jpg"));
    let uploaded = 0;
    let confirmed = 0;
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        if (init.body instanceof Blob) {
            assert.ok(init.body.size <= 4 * 1024 ** 2);
            uploaded += init.body.size;
        } else {
            assert.ok(init.body instanceof FormData);
            assert.equal(init.body.has("images"), false);
            assert.equal(uploaded, sizes[0] + 6);
            confirmed++;
        }
        return Response.json({ success: true });
    });
    assert.equal((await sendRepairFinish(form)).success, true);
    assert.equal(confirmed, 1);
});
