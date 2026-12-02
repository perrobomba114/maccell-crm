const maxBodyBytes = 16 * 1024;

type Environment = "sandbox" | "produccion";
type SaveReceipt = (environment: Environment, paymentId: string, externalPaymentId: string | null) => Promise<void>;

export async function receiveNaveNotification(request: Request, environment: string, save: SaveReceipt) {
    if (environment !== "sandbox" && environment !== "produccion") {
        return new Response(null, { status: 404 });
    }
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
        return new Response(null, { status: 415 });
    }
    const reader = request.body?.getReader();
    if (!reader) return new Response(null, { status: 400 });
    let payload: unknown;
    try {
        let size = 0;
        const chunks: Uint8Array[] = [];
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maxBodyBytes) {
                await reader.cancel();
                return new Response(null, { status: 413 });
            }
            chunks.push(value);
        }
        payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
        return new Response(null, { status: 400 });
    } finally {
        reader.releaseLock();
    }

    if (!payload || typeof payload !== "object" || !("payment_id" in payload)) {
        return new Response(null, { status: 400 });
    }
    const id = payload.payment_id;
    const external = "external_payment_id" in payload ? payload.external_payment_id : null;
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
        (external !== null && (typeof external !== "string" || external.length > 36 || external.includes("\u0000")))) {
        return new Response(null, { status: 400 });
    }
    try {
        await save(environment, id, external);
    } catch {
        console.error("No se pudo guardar la notificación de Nave.");
        return new Response(null, { status: 503 });
    }
    return new Response(null, { status: 200 });
}
