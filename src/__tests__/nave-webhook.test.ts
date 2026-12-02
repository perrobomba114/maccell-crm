import assert from "node:assert/strict";
import test from "node:test";
import { receiveNaveNotification } from "../lib/nave-webhook";

const post = (payload: unknown) => new Request("https://crm.test", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
});

test("accepts the same payment ID independently in both environments after storage", async () => {
    const calls: unknown[] = [];
    const save = async (...args: unknown[]) => { calls.push(args); };
    for (const environment of ["sandbox", "produccion", "sandbox"]) {
        const response = await receiveNaveNotification(post({
            payment_id: "abc123", external_payment_id: "order-1", payment_check_url: "https://example.invalid/",
        }), environment, save);
        assert.equal(response.status, 200);
    }
    assert.deepEqual(calls, [["sandbox", "abc123", "order-1"], ["produccion", "abc123", "order-1"], ["sandbox", "abc123", "order-1"]]);
});

test("invalid paths, malformed or oversized input never reach storage", async () => {
    const save = async () => { assert.fail("unexpected storage call"); };
    assert.equal((await receiveNaveNotification(post({}), "other", save)).status, 404);
    assert.equal((await receiveNaveNotification(post({}), "sandbox", save)).status, 400);
    assert.equal((await receiveNaveNotification(post({ payment_id: "a".repeat(20000) }), "sandbox", save)).status, 413);
});

test("a storage outage asks Nave to retry", async () => {
    assert.equal((await receiveNaveNotification(post({payment_id: "abc123"}), "produccion", async () => {
        throw new Error("unavailable");
    })).status, 503);
});
