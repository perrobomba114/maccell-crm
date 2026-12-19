import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { attachmentError, attachmentLabel } from "../lib/repair-chat/attachments";
import {
    chatMediaResponse, isSafeRepairChatImageName, repairChatImageDirectory,
    saveChatAttachment, validChatAttachments, videoExtension,
} from "../lib/repair-chat/media";

test("accepts generated image names and rejects traversal", () => {
    assert.equal(isSafeRepairChatImageName("550e8400-e29b-41d4-a716-446655440000.jpg"), true);
    assert.equal(isSafeRepairChatImageName("../secret.jpg"), false);
    assert.equal(isSafeRepairChatImageName("file.svg"), false);
});

test("generic upload route blocks private chat media", () => {
    const source = readFileSync(new URL("../app/api/uploads/[...path]/route.ts", import.meta.url), "utf8");
    assert.match(source, /filePathArray\[0\] === "repair-chat"/);
});

test("chat uploads reject excess files and clean partial batches", () => {
    const uploadRoute = readFileSync(new URL("../app/api/repair-chats/[repairId]/images/route.ts", import.meta.url), "utf8");
    assert.match(uploadRoute, /attachmentError\(files\)/);
    assert.match(uploadRoute, /deleteRepairChatImages/);
    const messageRoute = readFileSync(new URL("../app/api/repair-chats/[repairId]/messages/route.ts", import.meta.url), "utf8");
    assert.match(messageRoute, /cleanupUnreferencedRepairChatImages/);
});


test("mixed attachments have file and batch limits", () => {
    const photo = { type: "image/jpeg", size: 8 * 1024 ** 2 };
    const video = { type: "video/mp4", size: 42 * 1024 ** 2 };
    assert.equal(attachmentError([photo, video]), null);
    assert.match(attachmentError([video, video])!, /50 MB/);
    assert.match(attachmentError([{ ...photo, size: photo.size + 1 }])!, /8 MB/);
    assert.match(attachmentError(Array(5).fill(photo))!, /4/);
    assert.equal(attachmentLabel(["a.jpg", "b.mov"]), "Fotos y videos");
    assert.equal(attachmentLabel(["a.webm"]), "Video");
});

test("rejects fake videos and distinguishes QuickTime from MP4", () => {
    assert.equal(videoExtension(Buffer.from("fake video")), null);
    assert.equal(videoExtension(Buffer.from("0000ftypheic0000vide")), null);
    for (const [brand, ext] of [["isom", ".mp4"], ["qt  ", ".mov"]]) {
        const header = Buffer.from("\x00\x00\x00\x10ftyp" + brand + "0000moovhdlr00000000vide");
        assert.equal(videoExtension(header), ext);
    }
});

test("private media supports seeking, suffixes and invalid ranges", async () => {
    const blob = new Blob(["abcdef"], { type: "video/mp4" });
    const partial = chatMediaResponse(blob, "bytes=1-3");
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get("Content-Range"), "bytes 1-3/6");
    assert.equal(partial.headers.get("Content-Type"), "video/mp4");
    assert.equal(await partial.text(), "bcd");
    assert.equal(await chatMediaResponse(blob, "bytes=-2").text(), "ef");
    assert.equal(chatMediaResponse(blob, "bytes=6-").status, 416);
    assert.equal(await chatMediaResponse(blob, null).text(), "abcdef");
});

test("messages can reference only existing files from their own repair", async (t) => {
    const repairId = randomUUID();
    t.after(() => rm(repairChatImageDirectory(repairId), { recursive: true, force: true }));
    const video = new File(["\x00\x00\x00\x10ftypisom0000moovhdlr00000000vide"], "clip.mp4", { type: "video/mp4" });
    const url = await saveChatAttachment(repairId, video);
    assert.equal(await validChatAttachments(repairId, [url]), true);
    assert.equal(await validChatAttachments("other", [url]), false);
    assert.equal(await validChatAttachments(repairId, [url, url]), false);
    assert.equal(await validChatAttachments(repairId, [url.replace(".mp4", ".webm")]), false);
    assert.equal(await validChatAttachments(repairId, ["https://example.test/clip.mp4"]), false);
});
