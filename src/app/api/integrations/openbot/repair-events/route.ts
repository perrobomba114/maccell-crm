import { createHash, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { db } from "@/lib/db";
import { REPAIR_STATUS } from "@/lib/repairs/status";

export const dynamic = "force-dynamic";
const pageSize = 100;

function json(body: unknown, status = 200) {
    return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function digest(value: string) {
    return createHash("sha256").update(value).digest();
}

async function expectedDigest() {
    const token = process.env.OPENBOT_REPAIR_EVENTS_TOKEN;
    if (token) return digest(`Bearer ${token}`);
    try {
        const hex = (await readFile("/run/secrets/openbot-repair-verifier", "utf8")).trim();
        return /^[a-f0-9]{64}$/.test(hex) ? Buffer.from(hex, "hex") : null;
    } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
        throw error;
    }
}

export async function GET(request: Request) {
    const expected = await expectedDigest();
    if (!expected) return json({ error: "Integración deshabilitada" }, 503);
    if (!timingSafeEqual(digest(request.headers.get("authorization") ?? ""), expected)) {
        return json({ error: "Credencial inválida" }, 401);
    }

    const query = new URL(request.url).searchParams;
    const since = query.get("since") ?? "";
    const date = new Date(since);
    const afterId = query.get("afterId");
    if (!Number.isFinite(date.getTime()) || date.toISOString() !== since ||
        (afterId !== null && !/^[a-zA-Z0-9_-]{1,128}$/.test(afterId))) {
        return json({ error: "Fecha UTC o cursor inválido" }, 400);
    }

    const rows = await db.repairStatusHistory.findMany({
        where: {
            AND: [
                afterId ? { OR: [{ createdAt: { gt: date } }, { createdAt: date, id: { gt: afterId } }] }
                    : { createdAt: { gte: date } },
                { OR: [
                    { fromStatusId: null, toStatusId: REPAIR_STATUS.PENDING },
                    { fromStatusId: { not: REPAIR_STATUS.DELIVERED }, toStatusId: REPAIR_STATUS.DELIVERED },
                ] },
            ],
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: pageSize + 1,
        select: {
            id: true, createdAt: true, toStatusId: true,
            repair: { select: { ticketNumber: true, branchId: true, deviceModel: true } },
        },
    });
    const events = rows.slice(0, pageSize).map(row => ({
        id: row.id, occurredAt: row.createdAt.toISOString(),
        type: row.toStatusId === REPAIR_STATUS.PENDING ? "repair.created" : "repair.delivered",
        data: { ticketNumber: row.repair.ticketNumber, branchId: row.repair.branchId, model: row.repair.deviceModel },
    }));
    return json({ events, hasMore: rows.length > pageSize });
}
