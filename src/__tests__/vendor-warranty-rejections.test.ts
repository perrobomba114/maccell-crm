import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
async function run(role: string, branchId?: string) {
    const filters: { repair: { branchId: string } }[] = [];
    const bundle = await build({
        entryPoints: ["src/actions/repairs/admin-list.ts"], bundle: true, platform: "node", format: "cjs", packages: "external", write: false,
        plugins: [{ name: "session-and-store", setup(b) {
            const mocks: Record<string, string> = {
                "@/actions/auth-actions": "export const getCurrentUser = async () => actor",
                "@/lib/db": "export const db = store",
            };
            b.onResolve({ filter: /.*/ }, a => a.path in mocks ? { path: a.path, namespace: "qa" } : undefined);
            b.onLoad({ filter: /.*/, namespace: "qa" }, a => ({ contents: mocks[a.path] }));
        } }],
    });
    const store = {
        repairObservation: {
            findMany: ({ where }: { where: typeof filters[number] }) => { filters.push(where); return []; },
            count: ({ where }: { where: typeof filters[number] }) => { filters.push(where); return 0; },
        },
        $transaction: (queries: unknown[]) => Promise.all(queries),
    };
    const mod = { exports: {} as { getWarrantyRejectionsForVendor: (q: string, page: number) => Promise<unknown> } };
    new Function("require", "module", "exports", "actor", "store", bundle.outputFiles[0].text)(
        require, mod, mod.exports, { role, branch: branchId ? { id: branchId } : null }, store);
    return { filters, query: () => mod.exports.getWarrantyRejectionsForVendor("ticket", 2) };
}

test("vendedor limita tanto filas como total a la sucursal de la sesión", async () => {
    const h = await run("VENDOR", "local-a");
    await h.query();
    assert.deepEqual(h.filters.map(x => x.repair.branchId), ["local-a", "local-a"]);
});

test("historial de rechazos exige vendedor y sucursal antes de consultar", async () => {
    for (const [role, branch] of [["TECHNICIAN", "local-a"], ["VENDOR", undefined]] as const) {
        const h = await run(role, branch);
        await assert.rejects(h.query, /No autorizado/);
        assert.equal(h.filters.length, 0);
    }
});
