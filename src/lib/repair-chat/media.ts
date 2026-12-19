import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { convertRepairImageForStorage } from "@/lib/repair-image-conversion";
import { db } from "@/lib/db";
import { attachmentError } from "./attachments";

const SAFE_IMAGE_NAME = /^[0-9a-f-]{36}\.(?:jpg|png|webp|mp4|mov|webm)$/i;

export function isSafeRepairChatImageName(fileName: string): boolean {
    return SAFE_IMAGE_NAME.test(fileName);
}

export function repairChatImageDirectory(repairId: string): string {
    return path.join(process.cwd(), "upload", "repair-chat", repairId.replace(/[^a-zA-Z0-9_-]/g, "_"));
}

export function repairChatImagePath(repairId: string, fileName: string): string | null {
    if (!isSafeRepairChatImageName(fileName)) return null;
    return path.join(repairChatImageDirectory(repairId), fileName);
}

export async function saveChatAttachment(repairId: string, file: File): Promise<string> {
    const error = attachmentError([file]);
    if (error) throw new Error(error);
    const buffer = Buffer.from(await file.arrayBuffer());
    const video = file.type.startsWith("video/");
    const converted = video ? { buffer, extension: videoExtension(buffer) }
        : await convertRepairImageForStorage({ buffer, fileName: file.name, contentType: file.type });
    if (!converted.extension) throw new Error("Video inválido. Usá MP4, MOV o WebM.");
    const directory = repairChatImageDirectory(repairId);
    await fs.mkdir(directory, { recursive: true });
    const fileName = `${randomUUID()}${converted.extension}`;
    await fs.writeFile(path.join(directory, fileName), converted.buffer);
    return `/api/repair-chats/${encodeURIComponent(repairId)}/images/${fileName}`;
}

export async function deleteRepairChatImages(repairId: string, imageUrls: string[]): Promise<void> {
    await Promise.all(imageUrls.map(async (imageUrl) => {
        const fileName = imageUrl.split("/").at(-1) ?? "";
        const filePath = repairChatImagePath(repairId, fileName);
        if (filePath) await fs.rm(filePath, { force: true });
    }));
}

export async function cleanupUnreferencedRepairChatImages(repairId: string, imageUrls: string[]): Promise<void> {
    if (imageUrls.length === 0) return;
    const referencedMessages = await db.repairChatMessage.findMany({
        where: { chat: { repairId }, imageUrls: { hasSome: imageUrls } },
        select: { imageUrls: true },
    });
    const referenced = new Set(referencedMessages.flatMap((message) => message.imageUrls));
    await deleteRepairChatImages(repairId, imageUrls.filter((imageUrl) => !referenced.has(imageUrl)));
}

export function videoExtension(buffer: Buffer) {
    const header = buffer.subarray(0, 128);
    if (header.length < 16) return null;
    if (header.readUInt32BE(0) === 0x1a45dfa3 && header.includes("webm") &&
        (buffer.includes("V_VP8") || buffer.includes("V_VP9") || buffer.includes("V_AV1"))) return ".webm";
    if (header.toString("latin1", 4, 8) !== "ftyp" || header.readUInt32BE(0) < 16 ||
        header.readUInt32BE(0) > buffer.length || !buffer.includes("moov") || !buffer.includes("vide")) return null;
    const brand = header.toString("latin1", 8, 12);
    if (brand === "qt  ") return ".mov";
    return /^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash)$/i.test(brand) ? ".mp4" : null;
}

export function chatMediaResponse(blob: Blob, range: string | null) {
    const headers = new Headers({
        "Content-Type": blob.type, "Accept-Ranges": "bytes", "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff", "Content-Length": String(blob.size),
    });
    if (!range) return new Response(blob, { headers });
    const parts = /^bytes=(\d*)-(\d*)$/.exec(range);
    const start = parts?.[1] ? Number(parts[1]) : Math.max(0, blob.size - Number(parts?.[2]));
    const end = parts?.[1] && parts[2] ? Math.min(Number(parts[2]), blob.size - 1) : blob.size - 1;
    if (!parts || start > end || start >= blob.size) {
        return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${blob.size}` } });
    }
    headers.set("Content-Range", `bytes ${start}-${end}/${blob.size}`);
    headers.set("Content-Length", String(end - start + 1));
    return new Response(blob.slice(start, end + 1), { status: 206, headers });
}

export async function validChatAttachments(repairId: string, urls: string[]) {
    const prefix = `/api/repair-chats/${encodeURIComponent(repairId)}/images/`;
    if (new Set(urls).size !== urls.length) return false;

    for (const url of urls) {
        if (!url.startsWith(prefix)) return false;
        const filePath = repairChatImagePath(repairId, url.slice(prefix.length));
        if (!filePath) return false;
        const info = await fs.stat(filePath).catch((error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") return null;
            throw error;
        });
        if (!info?.isFile()) return false;
    }
    return true;
}
