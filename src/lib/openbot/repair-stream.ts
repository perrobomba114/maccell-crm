import pg from "pg";
import { supplierReminderPrefix } from "@/lib/repairs/module-supplier";
import { supplierEvents, repairEvents, takenEvents, takenSuffix } from "./repair-events";

export async function openRepairStream(signal: AbortSignal) {
    const client = new pg.Client({
        connectionString: process.env.DATABASE_URL, application_name: "openbot-repair-stream",
        keepAlive: true, connectionTimeoutMillis: 10000,
    });
    let closed = false;
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    const encoder = new TextEncoder();
    function close() {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        signal.removeEventListener("abort", close);
        controller?.close();
        void client.end().catch(() => {});
    }
    function send(frame: string) {
        if (closed || !controller) return;
        if ((controller.desiredSize ?? 0) <= 0) return close();
        controller.enqueue(encoder.encode(frame));
    }
    const stream = new ReadableStream<Uint8Array>({
        start(c) { controller = c; },
        cancel() { controller = undefined; close(); },
    }, { highWaterMark: 256 });
    client.on("error", close);
    client.on("end", close);
    let pending = 0;
    let delivery = Promise.resolve();
    client.on("notification", ({ payload }) => {
        if (!payload || closed) return;
        if (++pending > 256) return close(); // Reconnect and replay from durable history.
        delivery = delivery.then(async () => {
            if (closed) return;
            const [event] = payload.endsWith(takenSuffix)
                ? await takenEvents({ id: payload.slice(0, -takenSuffix.length) }, 1)
                : payload.startsWith(supplierReminderPrefix) ? await supplierEvents({ id: payload }, 1)
                : await repairEvents({ id: payload }, 1);
            if (event) send(`data: ${JSON.stringify(event)}\n\n`);
        }).catch(close).finally(() => { pending--; });
    });
    try {
        await client.connect();
        await client.query("LISTEN maccell_openbot_repairs");
        signal.addEventListener("abort", close, { once: true });
        if (signal.aborted || closed) throw new Error("Stream disconnected");
        send("event: ready\ndata: {}\n\n");
        heartbeat = setInterval(() => send(": keepalive\n\n"), 20000);
        return new Response(stream, { headers: {
            "Content-Type": "text/event-stream", "Cache-Control": "private, no-store, no-transform",
            "X-Accel-Buffering": "no",
        } });
    } catch (error) {
        close();
        throw error;
    }
}
