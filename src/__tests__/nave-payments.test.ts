import { test } from "node:test";
import assert from "node:assert/strict";
import { isNaveConfiguredForBranch, naveConfig, verifyNavePayment } from "../lib/nave-payments";

const pos = "40ec9c1c-4dfa-44a2-913b-b5680dbf9924";
const env = { NODE_ENV: "test" as const, NAVE_ENVIRONMENT: "sandbox", NAVE_SANDBOX_CLIENT_ID: "test",
    NAVE_SANDBOX_CLIENT_SECRET: "test", NAVE_SANDBOX_BRANCH_POS: JSON.stringify({ local: pos }) };
const config = naveConfig("local", env);
const body = { id: "payment-1", payment_type: "static_qr", status: { name: "APPROVED" },
    seller: { pos_id: pos }, transactions: [{ transaction_type: "PURCHASE", amount: { value: "123.45", currency: "ARS" } }] };

function simulate(response: unknown): typeof fetch {
    return async (url, options) => {
        if (options?.method === "POST") {
            assert.equal(url, "https://homoservices.apinaranja.com/security-ms/api/security/auth0/b2b/m2msPrivate");
            assert.equal(JSON.parse(options.body as string).grant_type, "client_credentials");
            return Response.json({ access_token: "fixture" });
        }
        assert.equal(url, "https://api-sandbox.ranty.io/integrations/payments/payment-1");
        assert.equal(new Headers(options?.headers).get("Authorization"), "Bearer fixture");
        return Response.json(response);
    };
}

test("Nave verifica una compra por QR fijo en centavos", async () => {
    assert.equal(await verifyNavePayment(config, body.id, 123.45, simulate(body)), BigInt(12345));
});

for (const [reason, change] of Object.entries({
    pendiente: { status: { name: "PENDING" } }, identidad: { id: "otro" }, pos: { seller: { pos_id: "651315ad-562c-4d76-a6d5-6c41fe2d589f" } },
    canal: { payment_type: "online" }, incompleto: { seller: null }, ambiguo: { transactions: [...body.transactions, ...body.transactions] },
    moneda: { transactions: [{ transaction_type: "PURCHASE", amount: { value: "123.45", currency: "USD" } }] },
    importe: { transactions: [{ transaction_type: "PURCHASE", amount: { value: "123.44", currency: "ARS" } }] },
})) {
    test("Nave rechaza " + reason, async () => {
        await assert.rejects(verifyNavePayment(config, body.id, 123.45, simulate({ ...body, ...change })));
    });
}

test("La asociación exige un POS exclusivo de la sucursal y separa los ambientes", () => {
    assert.throws(() => naveConfig("otra", env));
    assert.throws(() => naveConfig("local", { ...env, NODE_ENV: "production" }));
    assert.throws(() => naveConfig("local", { ...env, NAVE_SANDBOX_BRANCH_POS: JSON.stringify({ local: pos, otra: pos }) }));
});

test("la caja ofrece Nave únicamente a una sucursal con configuración válida", () => {
    assert.equal(isNaveConfiguredForBranch("local", env), true);
    assert.equal(isNaveConfiguredForBranch("otra", env), false);
    assert.equal(isNaveConfiguredForBranch("local", { ...env, NAVE_SANDBOX_CLIENT_SECRET: "" }), false);
    assert.equal(isNaveConfiguredForBranch("local", { ...env, NODE_ENV: "production" }), false);
});
