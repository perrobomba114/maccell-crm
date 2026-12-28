import { createHash } from "node:crypto";
import { openAsBlob } from "node:fs";
import { appendFile, mkdir, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getCurrentUser } from "@/actions/auth-actions";
import { finishRepairAction } from "@/actions/repairs/finish";
import { db } from "@/lib/db";
import { REPAIR_STATUS } from "@/lib/repairs/status";

const root = path.join(tmpdir(), "maccell-finish");
const failure = (error: string, status: number) => Response.json({ success: false, error }, { status });

async function authorize(request: Request) {
    const batch = request.headers.get("X-Repair-Batch");
    if (!batch || !/^[a-f0-9-]{36}$/i.test(batch) || request.headers.get("sec-fetch-site") === "cross-site") return null;
    const actor = await getCurrentUser();
    if (actor?.role !== "TECHNICIAN") return null;
    return { actor, directory: (repair: string) => path.join(root,
        createHash("sha256").update(JSON.stringify([actor.id, repair, batch])).digest("hex")) };
}

async function pruneAbandoned() {
    for (const entry of await readdir(root)) {
        if (!/^[a-f0-9]{64}$/.test(entry)) continue;
        const folder = path.join(root, entry);
        const info = await stat(folder).catch(() => null);
        if (info && Date.now() - info.mtimeMs > 86400000) await rm(folder, { recursive: true, force: true });
    }
}

export async function PUT(request: Request) {
    const session = await authorize(request);
    if (!session) return failure("No autorizado", 401);
    const query = new URL(request.url).searchParams;
    const repair = query.get("repair");
    const index = query.get("index");
    const offset = Number(query.get("offset"));
    if (!repair || !index || !/^\d{1,15}$/.test(index) || !Number.isSafeInteger(offset) || offset < 0)
        return failure("Carga inválida", 400);
    const assigned = await db.repair.findFirst({
        where: { id: repair, assignedUserId: session.actor.id, statusId: REPAIR_STATUS.IN_PROGRESS },
        select: { id: true },
    });
    if (!assigned) return failure("Revisá la asignación y el estado.", 409);
    const chunk = Buffer.from(await request.arrayBuffer());
    if (!chunk.length || chunk.length > 4 * 1024 ** 2) return failure("Fragmento inválido", 400);
    const folder = session.directory(repair);
    const file = path.join(folder, index);
    if (offset === 0) {
        await mkdir(folder, { recursive: true, mode: 0o700 });
        if (index === "0") await pruneAbandoned().catch(() => console.warn("No se pudieron limpiar cargas de cierre vencidas"));
    } else if ((await stat(file)).size !== offset) {
        return failure("Carga incompleta", 400);
    }
    await appendFile(file, chunk, { flag: offset ? "a" : "wx", mode: 0o600 });
    return new Response(null, { status: 204 });
}

export async function POST(request: Request) {
    const session = await authorize(request);
    if (!session) return failure("No autorizado", 401);
    const form = await request.formData();
    const repair = form.get("repairId");
    if (!repair || typeof repair !== "string" || form.has("images")) return failure("Cierre inválido", 400);
    form.set("technicianId", session.actor.id);
    const folder = session.directory(repair);
    try {
        try {
            const photos: unknown = JSON.parse(String(form.get("evidence")));
            if (!Array.isArray(photos)) return failure("Carga inválida", 400);
            for (const [index, photo] of photos.entries()) {
                const blob = await openAsBlob(path.join(folder, String(index)));
                if (!blob.size || blob.size !== photo?.size || typeof photo.name !== "string" || !photo.name.trim())
                    return failure("Foto incompleta. Reintentá la carga.", 400);
                form.append("images", blob, photo.name);
            }
        } catch {
            return failure("No se recuperaron todas las fotos. Reintentá la carga.", 400);
        }
        return Response.json(await finishRepairAction(form));
    } finally {
        await rm(folder, { recursive: true, force: true }).catch(() => console.warn("No se pudo limpiar una carga de cierre"));
    }
}
