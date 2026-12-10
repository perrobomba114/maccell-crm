import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { build } from "esbuild";
import { REPAIR_STATUS as S } from "../../src/lib/repairs/status";

const url = process.env.REPAIR_CLOSE_TEST_DATABASE_URL;

// Only the authenticated session, notification delivery and Next cache need a request context.
// Prisma, transactions, file conversion and the finish action run unchanged.
async function loadFinish(db: PrismaClient, technicianId: string) {
    const boundaries: Record<string, string> = {
        "@/lib/db": "export const db = database",
        "@/actions/auth-actions": "export const getCurrentUser = async () => ({id: technicianId, role: 'TECHNICIAN'})",
        "@/lib/actions/notifications": "export async function createNotificationAction() {}",
        "next/cache": "export function revalidatePath() {}",
    };
    const bundle = await build({
        entryPoints: [new URL("../../src/actions/repairs/finish.ts", import.meta.url).pathname],
        bundle: true, platform: "node", format: "cjs", write: false, packages: "external",
        plugins: [{ name: "request-context", setup(builder) {
            builder.onResolve({ filter: /.*/ }, args => args.path in boundaries ? { path: args.path, namespace: "request" } : undefined);
            builder.onLoad({ filter: /.*/, namespace: "request" }, args => ({ contents: boundaries[args.path] }));
        } }],
    });
    const mod = { exports: {} as typeof import("../../src/actions/repairs/finish") };
    new Function("module", "exports", "require", "database", "technicianId", bundle.outputFiles[0].text)(
        mod, mod.exports, createRequire(import.meta.url), db, technicianId,
    );
    return mod.exports.finishRepairAction;
}

test("el cierre técnico persiste fotos, decisión y devoluciones una sola vez", { skip: !url }, async () => {
    const target = new URL(url!);
    assert.ok(["127.0.0.1", "localhost"].includes(target.hostname) && target.pathname.endsWith("_test"));
    const db = new PrismaClient({ datasources: { db: { url } } });
    const key = randomUUID();
    const previous = process.cwd();
    const root = await mkdtemp(path.join(os.tmpdir(), "crm-close-"));
    try {
        const branch = await db.branch.create({ data: { code: key, name: "Prueba cierre" } });
        const tech = await db.user.create({ data: { email: key + "@example.test", password: "unused", name: "Técnico", role: "TECHNICIAN", branchId: branch.id } });
        const customer = await db.customer.create({ data: { name: "Prueba", phone: key, branchId: branch.id, userId: tech.id } });
        const part = await db.sparePart.create({ data: { sku: key, name: "Conector", brand: "Prueba" } });
        const finish = await loadFinish(db, tech.id);
        const photo = await readFile(new URL("../../src/__tests__/fixtures/repair-images/example.heic", import.meta.url));
        const statuses = [S.PAUSED, S.OK, S.NO_REPAIR, S.DIAGNOSED, S.WAITING_CONFIRMATION, S.WAITING_PARTS];
        for (const id of [S.IN_PROGRESS, ...statuses]) {
            await db.repairStatus.upsert({ where: { id }, update: {}, create: { id, name: String(id) } });
        }
        process.chdir(root);
        for (const status of statuses) {
            const repair = await db.repair.create({ data: {
                ticketNumber: key + status, branchId: branch.id, userId: tech.id, assignedUserId: tech.id, customerId: customer.id,
                statusId: S.IN_PROGRESS, deviceBrand: "Moto", deviceModel: "E20", problemDescription: "No carga / pantalla dañada",
                promisedAt: new Date(), deviceImages: [], ...(status === S.NO_REPAIR && { parts: { create: { sparePartId: part.id } } }),
            } });
            const form = new FormData();
            for (const [field, value] of Object.entries({ repairId: repair.id, technicianId: tech.id, statusId: String(status),
                diagnosis: "Revisión de placa de carga. Pantalla dañada al ingreso.", partsRequired: "false" })) form.set(field, value);
            form.append("images", new File([photo], "evidencia.heic", { type: "image/heic" }));
            const results = await Promise.all([finish(form), finish(form)]);
            assert.equal(results.filter(result => result.success).length, 1);
            const saved = await db.repair.findUniqueOrThrow({ where: { id: repair.id }, include: { statusHistory: true, returnRequests: true } });
            assert.equal(saved.statusId, status);
            assert.equal(saved.statusHistory.length, 1);
            assert.equal(saved.statusHistory[0].userId, tech.id);
            assert.equal(saved.returnRequests.length, Number(status === S.NO_REPAIR));
            assert.equal(saved.deviceImages.length, 1);
            const bytes = await readFile(path.join(root, "upload/repairs/images", path.basename(saved.deviceImages[0])));
            assert.equal(bytes.readUInt16BE(0), 0xffd8);
        }
        assert.equal((await readdir(path.join(root, "upload/repairs/images"))).length, statuses.length);
    } finally {
        process.chdir(previous);
        try {
            const where = { repair: { ticketNumber: { startsWith: key } } };
            await db.$transaction([
                db.returnRequest.deleteMany({ where }), db.repairStatusHistory.deleteMany({ where }),
                db.repair.deleteMany({ where: { ticketNumber: { startsWith: key } } }),
                db.customer.deleteMany({ where: { phone: key } }), db.user.deleteMany({ where: { email: key + "@example.test" } }),
                db.branch.deleteMany({ where: { code: key } }), db.sparePart.deleteMany({ where: { sku: key } }),
            ]);
        } finally {
            await db.$disconnect();
            await rm(root, { recursive: true, force: true });
        }
    }
});
