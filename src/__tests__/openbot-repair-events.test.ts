import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "../app/api/integrations/openbot/repair-events/route";

test("el historial de OpenBot exige una credencial dedicada y un cursor válido", async () => {
    const previous = process.env.OPENBOT_REPAIR_EVENTS_TOKEN;
    const url = "https://crm.example/api/integrations/openbot/repair-events";
    const headers = { authorization: "Bearer test-openbot" };
    try {
        delete process.env.OPENBOT_REPAIR_EVENTS_TOKEN;
        assert.equal((await GET(new Request(url, { headers }))).status, 503);
        process.env.OPENBOT_REPAIR_EVENTS_TOKEN = "test-openbot";
        assert.equal((await GET(new Request(url))).status, 401);
        assert.equal((await GET(new Request(url, { headers: { authorization: "Bearer other" } }))).status, 401);
        assert.equal((await GET(new Request(url, { headers }))).status, 400);
        assert.equal((await GET(new Request(url + "?since=2026-12-07T00:00:00.000Z&afterId=", { headers }))).status, 400);
    } finally {
        if (previous === undefined) delete process.env.OPENBOT_REPAIR_EVENTS_TOKEN;
        else process.env.OPENBOT_REPAIR_EVENTS_TOKEN = previous;
    }
});
