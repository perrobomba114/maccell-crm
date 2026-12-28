import type { finishRepairAction } from "@/actions/repairs/finish";

type Result = Awaited<ReturnType<typeof finishRepairAction>>;
const endpoint = "/api/technician/finish";
const chunkSize = 4 * 1024 ** 2;

export async function sendRepairFinish(form: FormData, progress?: (message: string) => void): Promise<Result> {
    const files = form.getAll("images").filter((item): item is File => item instanceof File);
    const batch = crypto.randomUUID();
    const headers = { "X-Repair-Batch": batch };
    let confirming = false;
    try {
        for (const [index, file] of files.entries()) {
            progress?.(`Subiendo foto ${index + 1} de ${files.length}…`);
            for (let offset = 0; offset < file.size; offset += chunkSize) {
                const query = new URLSearchParams({ repair: String(form.get("repairId")), index: String(index), offset: String(offset) });
                const response = await fetch(endpoint + "?" + query, {
                    method: "PUT", headers, body: file.slice(offset, offset + chunkSize), redirect: "error",
                });
                if (response.status === 401) return { success: false, error: "Iniciá sesión como técnico en otra pestaña y reintentá." };
                if (response.status === 409) return { success: false, error: "Revisá el estado y la asignación de la reparación." };
                if (!response.ok) throw new Error("Carga incompleta");
            }
        }
        form.delete("images");
        form.set("evidence", JSON.stringify(files.map(({ name, size }) => ({ name, size }))));
        progress?.("Guardando cierre…");
        confirming = true;
        const response = await fetch(endpoint, { method: "POST", headers, body: form, redirect: "error" });
        if (response.status === 401) return { success: false, error: "Iniciá sesión como técnico en otra pestaña y reintentá." };
        const result = await response.json();
        if (typeof result?.success !== "boolean") throw new Error("Respuesta inválida");
        return result;
    } catch {
        return { success: false, error: confirming
            ? "No se pudo confirmar el cierre. Verificá el estado del ticket en otra pestaña antes de reintentar."
            : "Se interrumpió la carga. Conservamos las fotos y el informe. Volvé a confirmar el cierre." };
    }
}
