// Run against an isolated PostgreSQL database named nave_test with the CRM migrations applied.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { finishNaveCheckout, recoverNaveIntent, refreshNaveCheckout, startNaveCheckout } from "../../src/lib/nave-checkout";
import { POST } from "../../src/app/api/webhooks/nave/[environment]/route";

async function run() {
    const url = new URL(process.env.DATABASE_URL || "");
    assert.ok(["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname === "/nave_test");
    const store = randomUUID();
    const mappings: Record<string, string> = {};
    const saleCases = [];
    const payments = new Map<string, object>();
    const intents = new Map<string, { id: string; external_payment_id: string; status: { name: string }; payment_attempts: { payments: { payment_id: string; status: string }[] } }>();
    const fake: typeof fetch = async (url, init) => {
        const path = new URL(String(url)).pathname;
        if (path.endsWith("/m2msPrivate")) return Response.json({ access_token: "local" });
        assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer local");
        if (path.endsWith("/static_qr")) {
            const body = JSON.parse(String(init?.body));
            assert.equal(body.transactions[0].amount.value, "165.00");
            assert.equal(body.transactions[0].qr_amount, "close");
            const id = randomUUID();
            const intent = { id, seller: body.seller, external_payment_id: body.external_payment_id, status: { name: "PENDING" }, payment_attempts: { payments: [] } };
            intents.set(id, intent);
            return Response.json(intent);
        }
        const id = path.split("/").pop() || "";
        return Response.json(payments.get(id) || intents.get(id) || {}, { status: payments.has(id) || intents.has(id) ? 200 : 404 });
    };
    globalThis.fetch = fake;
    process.env.NAVE_ENVIRONMENT = "sandbox";
    process.env.NAVE_SANDBOX_CLIENT_ID = "fixture";
    process.env.NAVE_SANDBOX_CLIENT_SECRET = "fixture";
    const product = await db.product.create({ data: { name: "QA Nave", sku: store, price: 175 } });
    for (const name of ["MACCELL 1", "MACCELL 2", "MACCELL 3", "8 Bit"]) {
        const branch = await db.branch.create({ data: { name, code: randomUUID() } });
        const vendor = await db.user.create({ data: { name: "Vendedor QA", email: randomUUID()+"@example.test", password: "fixture", branchId: branch.id } });
        const shift = await db.cashShift.create({ data: { branchId: branch.id, userId: vendor.id } });
        await db.productStock.create({ data: { branchId: branch.id, productId: product.id, quantity: 10 } });
        const cashier = { id: vendor.id, branchId: branch.id };
        const pos = randomUUID();
        mappings[branch.id] = pos;
        process.env.NAVE_SANDBOX_BRANCH_POS = JSON.stringify(mappings);
        const cart = { total: 175, invoiceData: name === "8 Bit" ? { invoiceType: "B" as const, docType: "FINAL" as const,
            docNumber: "0", customerName: "Consumidor Final" } : undefined, otherPayments: [{ method: "CASH" as const, amount: 10 }],
            items: [{ type: "PRODUCT" as const, id: product.id, quantity: 1, price: 175, name: product.name }] };
        const id = randomUUID();
        await startNaveCheckout(cashier, id, cart);
        await startNaveCheckout(cashier, id, cart);
        await assert.rejects(startNaveCheckout(cashier, randomUUID(), cart), /pendiente/);
        assert.equal(await db.sale.count({where:{branchId:branch.id}}),0);
        const ticket = await db.naveCheckout.findUniqueOrThrow({ where: { id } });
        const paymentId = randomUUID();
        const valid = { id: paymentId, payment_request_id: ticket.intentId, external_payment_id: id, payment_type: "static_qr", status: { name: "APPROVED" }, seller: { pos_id: pos },
            transactions: [{ transaction_type: "PURCHASE", amount: { value: "165.00", currency: "ARS" } }] };
        saleCases.push({ name, cashier, shift, ticket, paymentId, valid, cart });
    }
    assert.equal(intents.size,4);
    for (const { name, cashier, ticket, paymentId, valid, cart } of saleCases) {
        const notify = () => POST(new Request("http://localhost/webhook", { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ payment_id: paymentId, ...(name === "8 Bit" ? {} : { external_payment_id: ticket.id }) }) }), { params: Promise.resolve({ environment: "sandbox" }) });
        for (const change of [{ external_payment_id: randomUUID() }, { payment_request_id: randomUUID() }, { seller: { pos_id: randomUUID() } },
            { status: { name: "PENDING" } }, { transactions: [{ transaction_type: "PURCHASE", amount: { value: "175.00", currency: "ARS" } }] }]) {
            payments.set(paymentId, { ...valid, ...change });
            await assert.rejects(finishNaveCheckout("sandbox", ticket.id, paymentId));
        }
        assert.equal(await db.sale.count({where:{branchId:cashier.branchId}}),0);
        payments.set(paymentId, valid);
        const intent = intents.get(ticket.intentId!)!;
        intent.payment_attempts.payments.push({ payment_id: paymentId, status: "APPROVED" });
        await Promise.all([refreshNaveCheckout(ticket), ...Array.from({length:4}, async () => assert.equal((await notify()).status, 200))]);
        const sales = await db.sale.findMany({where:{branchId:cashier.branchId},include:{payments:{include:{naveLink:true}},items:true}});
        assert.equal(sales.length,1);
        assert.equal(sales[0].vendorId,cashier.id);
        assert.deepEqual(sales[0].payments.map(p=>p.amount).sort((a,b)=>a-b),[10,165]);
        assert.equal(sales[0].payments.find(p=>p.naveLink)?.naveLink?.paymentId,paymentId);
        assert.equal((await db.productStock.findFirstOrThrow({where:{branchId:cashier.branchId}})).quantity,9);
        assert.equal((await db.naveCheckout.findUniqueOrThrow({where:{id:ticket.id}})).saleNumber,sales[0].saleNumber);
        if (name === "8 Bit") {
            assert.equal((await db.naveCheckout.findUniqueOrThrow({where:{id:ticket.id}})).fiscalState,"REQUESTED");
            assert.equal(await db.saleInvoice.count({where:{saleId:sales[0].id}}),0);
        }
        const next = await startNaveCheckout(cashier,randomUUID(),cart, async (url, init) => {
            const response = await fake(url, init);
            if (String(url).endsWith("static_qr")) throw new Error("Respuesta perdida");
            return response;
        });
        const unpaid = await db.naveCheckout.findUniqueOrThrow({where:{id:next}});
        assert.equal(unpaid.status,"REVIEW");
        const remote = [...intents.values()].find(i => i.external_payment_id === unpaid.id)!;
        await assert.rejects(recoverNaveIntent(unpaid,ticket.intentId!));
        remote.status.name="EXPIRED";
        await recoverNaveIntent(unpaid,remote.id);
        assert.equal((await db.naveCheckout.findUniqueOrThrow({where:{id:next}})).activeSlot,null);
        console.log(name, "OK: ticket, aislamiento, cierre único, reapertura y vencimiento");
    }
}
run().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect());
