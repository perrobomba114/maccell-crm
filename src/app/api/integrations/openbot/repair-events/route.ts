import { createHash, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { repairEvents } from "@/lib/openbot/repair-events";
import { openRepairStream } from "@/lib/openbot/repair-stream";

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
    if (query.get("live") === "1") return openRepairStream(request.signal);
    const since = query.get("since") ?? "";
    const date = new Date(since);
    const afterId = query.get("afterId");
    if (!Number.isFinite(date.getTime()) || date.toISOString() !== since ||
        (afterId !== null && !/^[a-zA-Z0-9_-]{1,128}$/.test(afterId))) {
        return json({ error: "Fecha UTC o cursor inválido" }, 400);
    }

    const rows = await repairEvents(afterId
        ? { OR: [{ createdAt: { gt: date } }, { createdAt: date, id: { gt: afterId } }] }
        : { createdAt: { gte: date } }, pageSize + 1);
    return json({ events: rows.slice(0, pageSize), hasMore: rows.length > pageSize });
}
