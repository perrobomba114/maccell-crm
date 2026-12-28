import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const bundled = build({
    stdin: {
        contents: ["finish", "tech-parts", "finish-parts"].map(name => `export * from "./${name}";`).join("\n"),
        resolveDir: new URL("../actions/repairs/", import.meta.url).pathname,
    },
    bundle: true, write: false, platform: "node", format: "cjs", packages: "external",
    plugins: [{ name: "finish-boundaries", setup(builder) {
        const stubs: Record<string, string> = {
            "@/lib/db": "export const db = __finishTestDeps.db;",
            "@/actions/auth-actions": "export const getCurrentUser = async () => __finishTestDeps.actor;",
            "@/lib/actions/upload": "export const saveRepairImages = async () => { if (__finishTestDeps.uploadError) throw new Error('Invalid photo'); return __finishTestDeps.uploadedImages; }; export const deleteRepairImageFile = async (url) => { __finishTestDeps.deletedImages.push(url); };",
            "@/lib/actions/notifications": "export const createNotificationAction = async (data) => { __finishTestDeps.notifications.push(data); };",
            "next/cache": "export const revalidatePath = () => {};",
        };
        builder.onResolve({ filter: /.*/ }, args => args.path in stubs ? { path: args.path, namespace: "finish-test" } : undefined);
        builder.onLoad({ filter: /.*/, namespace: "finish-test" }, args => ({ contents: stubs[args.path], loader: "js" }));
    } }],
});

async function harness(options: { previousDiagnosis?: string; statusId?: number; failReturn?: boolean; isWarranty?: boolean; role?: string; local?: number; localName?: string; external?: number; description?: string; lock?: number; uploadError?: boolean; uploadedImages?: string[] } = {}) {
    const notifications: { userId: string; title: string; message: string; link: string }[] = [];
    const writes: string[] = [];
    const deletedImages: string[] = [];
    const observations: { content: string; userId: string }[] = [];
    const updates: { isWarranty?: boolean; diagnosis?: string }[] = [];
    const lockConditions: unknown[] = [];
    const trials = new Map<string, { id: string; content: string; userId: string }>();
    const db = {
        repair: {
            findFirst: async ({ select }: { select: { observations: { where: { id: string } } } }) => ({
                parts: [], externalPurchases: [], observations: [...trials.values()].filter(row => row.id === select.observations.where.id),
            }),
            findUnique: async () => ({
                diagnosis: options.previousDiagnosis ?? null,
                statusHistory: options.previousDiagnosis ? [{ userId: "original-tech" }] : [],
                deviceModel: "G15", deviceBrand: "Motorola", id: "repair", assignedUserId: "tech", statusId: options.statusId ?? 3, isWarranty: options.isWarranty ?? false, parts: [], deviceImages: [], ticketNumber: "TEST", userId: "vendor" }),
            updateMany: async (query: { where: unknown }) => { lockConditions.push(query.where); return { count: options.lock ?? 1 }; },
            update: async ({ data }: { data: { isWarranty?: boolean } }) => { updates.push(data); writes.push("repair"); },
        },
        repairPart: {
            count: async () => options.local ?? 0,
            findMany: async () => options.local ? [{ id: "p", sparePartId: "s", quantity: 1, sparePart: { name: options.localName ?? "Conector", sku: "S" } }] : [],
        },
        returnRequest: { create: async () => {
            if (options.failReturn) throw new Error("Return unavailable");
            writes.push("return");
        } },
        repairExternalPurchase: {
            findMany: async () => options.external ? [{ id: "purchase", description: options.description ?? "XT2521", supplier: "VG" }] : [],
            count: async () => options.external ?? 0 },
        repairObservation: {
            createMany: async ({ data, skipDuplicates }: { data: { id: string; content: string; userId: string }[]; skipDuplicates: boolean }) => {
                for (const row of data) {
                    if (skipDuplicates && trials.has(row.id)) continue;
                    trials.set(row.id, row);
                    observations.push(row);
                }
            },
            create: async ({ data }: { data: { content: string; userId: string } }) => { observations.push(data); writes.push("decision"); } },
        notification: { create: async ({ data }: { data: typeof notifications[number] }) => { notifications.push(data); } },
        user: { findUnique: async () => ({ name: "Técnico" }), findMany: async () => [] },
        repairStatus: { findUnique: async () => ({ name: "Reparado" }) },
        $transaction: async (run: (tx: unknown) => Promise<void>) => run(db),
    };
    const testModule = { exports: {} as {
        addPartToRepairAction: typeof import("../actions/repairs/tech-parts").addPartToRepairAction;
        getFinishRepairParts: typeof import("../actions/repairs/finish-parts").getFinishRepairParts;
        finishRepairAction: (data: FormData) => Promise<{ success: boolean; error?: string }> } };
    new Function("require", "module", "exports", "__finishTestDeps", (await bundled).outputFiles[0].text)(require, testModule, testModule.exports, {
        db, notifications, actor: { id: "tech", role: options.role ?? "TECHNICIAN" },
        uploadError: options.uploadError, uploadedImages: options.uploadedImages ?? [], deletedImages,
    });
    const submit = async (partsRequired?: string, fields: Record<string, string> = {}) => {
        const form = new FormData();
        for (const [key, value] of Object.entries({ repairId: "repair", technicianId: "tech", statusId: "5", diagnosis: "Informe de prueba", ...((fields.statusId ?? "5") === "5" ? { moduleSource: "none" } : {}), ...fields })) form.set(key, value);
        if (partsRequired !== undefined) form.set("partsRequired", partsRequired);
        return testModule.exports.finishRepairAction(form);
    };
    return { submit, ...testModule.exports, notifications, observations, updates, writes, deletedImages, lockConditions };
}

test("finish rejects a forged technician role before changing the repair", async () => {
    const h = await harness({ role: "VENDOR", local: 1 });
    assert.equal((await h.submit("true")).success, false);
    assert.deepEqual(h.writes, []);
});

test("finish blocks missing decision and missing parts on the server", async () => {
    const h = await harness();
    assert.equal((await h.submit()).success, false);
    assert.equal((await h.submit("true")).success, false);
    assert.deepEqual(h.writes, []);
});

test("finish accepts local or external assignment and records the decision", async () => {
    for (const options of [{ local: 1 }, { external: 1 }]) {
        const h = await harness(options);
        assert.equal((await h.submit("true")).success, true);
        assert.deepEqual(h.writes, ["repair", "decision"]);
    }
});

test("finish accepts the explicit no-parts choice", async () => {
    const h = await harness();
    assert.equal((await h.submit("false")).success, true);
    assert.deepEqual(h.writes, ["repair", "decision"]);
});

test("finish rejects concurrent ownership or status changes", async () => {
    const h = await harness({ local: 1, lock: 0 });
    assert.equal((await h.submit("true")).success, false);
    assert.deepEqual(h.writes, []);
});

test("finish rejects failed evidence before updating any state or history", async () => {
    const h = await harness({ local: 1, uploadError: true });
    assert.equal((await h.submit("true")).success, false);
    assert.deepEqual(h.writes, []);
    assert.deepEqual(h.lockConditions, []);
});

test("finish cleans uploaded evidence if the repair changed before commit", async () => {
    const uploadedImages = ["/api/uploads/repairs/images/TEST_0.jpg"];
    const h = await harness({ local: 1, lock: 0, uploadedImages });
    assert.equal((await h.submit("true")).success, false);
    assert.deepEqual(h.writes, []);
    assert.deepEqual(h.deletedImages, uploadedImages);
    assert.deepEqual(h.lockConditions[0], {
        id: "repair", assignedUserId: "tech", statusId: 3, deviceImages: { equals: [] }, diagnosis: null,
    });
});

test("finish keeps uploaded evidence after a successful commit", async () => {
    const h = await harness({ uploadedImages: ["/api/uploads/repairs/images/TEST_0.jpg"] });
    assert.equal((await h.submit("false")).success, true);
    assert.deepEqual(h.deletedImages, []);
});

test("el técnico puede rechazar la cobertura y dejar el motivo en el historial", async () => {
    const h = await harness({ isWarranty: true });
    const result = await h.submit("false", { rejectWarranty: "true", warrantyReason: "Golpe posterior en el conector" });
    assert.equal(result.success, true);
    assert.equal(h.updates[0].isWarranty, false);
    assert.ok(h.observations.some(note => note.userId === "tech" && note.content.includes("Golpe posterior en el conector")));
});

test("el rechazo exige garantía vigente, motivo y cierre sin pausa", async () => {
    for (const [isWarranty, reason, status] of [[false, "Golpe", "5"], [true, "  ", "5"], [true, "Golpe", "4"]] as const) {
        const h = await harness({ isWarranty });
        assert.equal((await h.submit("false", { rejectWarranty: "true", warrantyReason: reason, statusId: status })).success, false);
        assert.deepEqual(h.writes, []);
        assert.deepEqual(h.notifications, []);
    }
});

test("el vendedor que ingresó la boleta recibe un único aviso con el motivo del rechazo", async () => {
    const h = await harness({ isWarranty: true });
    assert.equal((await h.submit("false", { rejectWarranty: "true", warrantyReason: "  Daño por líquido  " })).success, true);
    assert.deepEqual(h.notifications, [{
        userId: "vendor",
        title: "Garantía rechazada · TEST",
        message: "El técnico indicó que la reparación no está cubierta por la garantía. Motivo: Daño por líquido",
        link: "/vendor/repairs/history?warranty=rejected&q=TEST",
    }]);
});

test("los seis destinos del formulario admiten cierre del trabajo en proceso", async () => {
    for (const statusId of ["4", "5", "6", "7", "8", "9"]) {
        const h = await harness();
        assert.equal((await h.submit("false", { statusId })).success, true);
    }
    for (const statusId of [4, 5, 6, 7, 8, 9, 10]) {
        const h = await harness({ statusId });
        assert.equal((await h.submit("false")).success, false);
        assert.deepEqual(h.writes, []);
    }
});

test("si falla la devolución de un no reparado se descartan las fotos nuevas y el cierre", async () => {
    const uploadedImages = ["/api/uploads/repairs/images/nueva.jpg"];
    const h = await harness({ local: 1, failReturn: true, uploadedImages });
    assert.equal((await h.submit("false", { statusId: "6" })).success, false);
    assert.deepEqual(h.writes, []);
    assert.deepEqual(h.deletedImages, uploadedImages);
});

test("el módulo aportado por el cliente queda en el historial sin compra ni consumo", async () => {
    const h = await harness();
    assert.ok((await h.submit("true", { diagnosis: "Cambio de pantalla", moduleSource: "customer" })).success);
    assert.deepEqual(h.writes, ["repair", "decision"]);
    assert.match(h.observations[0].content, /cliente/);
    assert.equal((await h.submit("true", { diagnosis: "Cambio de pantalla", moduleSource: "customer", boughtModule: "true" })).success, false);
});

test("el técnico puede identificar una compra del ticket por ID pero no una batería ni una compra ajena", async () => {
    const fields = { diagnosis: "Cambio de pantalla", moduleSource: "purchase" };
    const h = await harness({ external: 1 });
    assert.ok((await h.submit("true", fields)).success);
    assert.match(h.observations[0].content, /XT2521/);
    assert.equal((await h.submit("true", { ...fields, moduleSource: "otro" })).success, false);
    const battery = await harness({ external: 1, description: "Batería G15" });
    assert.equal((await battery.submit("true", fields)).success, false);
    assert.deepEqual(battery.writes, []);
});

test("un módulo local retenido impide declarar el mismo módulo como aportado por el cliente", async () => {
    const h = await harness({ local: 1, localName: "Módulo G15" });
    const result = await h.submit("true", { diagnosis: "Cambio de pantalla", moduleSource: "customer" });
    assert.equal(result.success, false);
    assert.match(result.error ?? "", /local asignado/);
    assert.deepEqual(h.writes, []);
});

test("al cerrar una reparación reactivada conserva el diagnóstico original separado del trabajo nuevo", async () => {
    const previousDiagnosis = "Falla intermitente.\nSe requiere autorización.";
    const h = await harness({ previousDiagnosis });
    const diagnosis = "Se reparó el conector y se verificó la carga.";
    assert.ok((await h.submit("false", { diagnosis })).success);
    assert.equal(h.updates[0].diagnosis, diagnosis);
    assert.deepEqual(h.observations.filter(note => note.content.includes(previousDiagnosis)), [{
        repairId: "repair", userId: "original-tech", content: "Diagnóstico técnico anterior\n" + previousDiagnosis,
    }]);
});

test("no repite el diagnóstico si el informe no cambió ni lo archiva en un cierre rechazado", async () => {
    const previousDiagnosis = "Sin cambios";
    const h = await harness({ previousDiagnosis });
    assert.ok((await h.submit("false", { diagnosis: previousDiagnosis })).success);
    assert.equal(h.observations.length, 1);
    const stale = await harness({ previousDiagnosis, lock: 0 });
    assert.equal((await stale.submit("false")).success, false);
    assert.deepEqual(stale.observations, []);
});

test("MAC1 1903 permite jumper sin compra aunque el informe recomiende cambiar la pantalla", async () => {
    const h = await harness();
    const diagnosis = "Se hizo jumper. Se recomienda cambio de módulo por vidrio trizado.";
    assert.equal((await h.submit("false", { diagnosis, moduleSource: "none" })).success, true);
    assert.match(h.observations[0].content, /no (se )?reemplazó el módulo/i);
    assert.match(h.observations[0].content, /no requiere repuestos/);
});

test("OK exige decisión, stock retenido o compra identificada según el origen", async () => {
    const h = await harness();
    for (const moduleSource of ["", "local", "ajeno"]) {
        assert.equal((await h.submit("false", { moduleSource })).success, false);
    }
    assert.deepEqual(h.writes, []);
    const local = await harness({ local: 1, localName: "Módulo A05" });
    assert.ok((await local.submit("true", { moduleSource: "local" })).success);
    const external = await harness({ external: 1, description: "Módulo A05" });
    assert.ok((await external.submit("true", { moduleSource: "purchase" })).success);
});

test("permite probar un módulo sin SKU ni proveedor y conserva el control de compras", async () => {
    const h = await harness();
    assert.ok((await h.submit("true", { moduleSource: "test" })).success);
    assert.match(h.observations[0].content, /módulo de prueba/i);
    assert.equal((await h.submit("true", { moduleSource: "test", boughtModule: "true" })).success, false);
    const bought = await harness({ external: 1, description: "Módulo G15" });
    assert.equal((await bought.submit("true", { moduleSource: "test" })).success, false);
});

test("agregar un módulo de prueba se conserva al reabrir sin duplicar, gastar ni mover stock", async () => {
    const h = await harness();
    assert.equal((await h.getFinishRepairParts("repair")).trialModule, false);
    assert.equal((await h.addPartToRepairAction("repair", "tech", [], [])).success, false);
    assert.equal((await h.addPartToRepairAction("repair", "otro", [], [], true)).success, false);
    for (let attempt = 0; attempt < 2; attempt++) {
        assert.ok((await h.addPartToRepairAction("repair", "tech", [], [], true)).success);
    }
    assert.deepEqual(await h.getFinishRepairParts("repair"), { parts: [], externalPurchases: [], trialModule: true });
    assert.equal(h.observations.length, 1);
    assert.equal(h.observations[0].userId, "tech");
    assert.match(h.observations[0].content, /módulo de prueba/i);
});

test("la prueba sirve para diagnóstico y no sustituye un módulo local instalado", async () => {
    const h = await harness();
    assert.ok((await h.submit("true", { statusId: "7", moduleSource: "test" })).success);
    const local = await harness({ local: 1, localName: "Módulo G15" });
    assert.equal((await local.submit("true", { moduleSource: "test" })).success, false);
});
