import { attachmentError, MAX_BATCH_BYTES } from "@/lib/repair-chat/attachments";
import { isRepairChatReadOnly } from "@/lib/repair-chat/policy";
import { getCurrentUser } from "@/actions/auth-actions";
import { deleteRepairChatImages, saveChatAttachment } from "@/lib/repair-chat/media";
import { getAuthorizedRepair } from "@/lib/repair-chat/repository";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ repairId: string }> }): Promise<Response> {
    try {
        const currentUser = await getCurrentUser();
        if (!currentUser) return Response.json({ error: "No autorizado" }, { status: 401 });
        const { repairId } = await params;
        const user = { id: currentUser.id, role: currentUser.role, branchId: currentUser.branch?.id ?? null };
        const repair = await getAuthorizedRepair(user, repairId);
        if (!repair || isRepairChatReadOnly(repair.statusId)) return Response.json({ error: "Sin acceso" }, { status: 403 });
        if (Number(request.headers.get("content-length")) > MAX_BATCH_BYTES + 65536) {
            return Response.json({ error: "Máximo 50 MB por mensaje" }, { status: 413 });
        }
        const formData = await request.formData();
        const files = formData.getAll("images").filter((value): value is File => value instanceof File);
        const error = attachmentError(files);
        if (error) return Response.json({ error }, { status: 400 });
        const imageUrls: string[] = [];
        try {
            for (const file of files) imageUrls.push(await saveChatAttachment(repairId, file));
        } catch (error: unknown) {
            await deleteRepairChatImages(repairId, imageUrls);
            throw error;
        }
        return Response.json({ imageUrls }, { status: 201 });
    } catch (error: unknown) {
        console.error("[repair-chats/images] POST failed:", error instanceof Error ? error.message : "unknown error");
        return Response.json({ error: error instanceof Error ? error.message : "No se pudo guardar el archivo" }, { status: 400 });
    }
}
