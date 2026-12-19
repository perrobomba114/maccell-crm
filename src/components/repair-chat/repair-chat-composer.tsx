"use client";

import { attachmentError, attachmentLabel, CHAT_ACCEPT } from "@/lib/repair-chat/attachments";

import { Paperclip, Send, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useState, type KeyboardEvent } from "react";
import { useRepairChat } from "./repair-chat-provider";
import type { RepairChatMessage } from "./repair-chat-types";

function Preview({ file }: { file: File }) {
    const [url, setUrl] = useState("");
    useEffect(() => {
        const src = URL.createObjectURL(file);
        setUrl(src);
        return () => URL.revokeObjectURL(src);
    }, [file]);
    if (!url) return null;
    return file.type.startsWith("video/")
        ? <video src={url} muted playsInline preload="metadata" className="h-12 w-full rounded object-cover" />
        : <Image unoptimized src={url} alt={file.name} width={80} height={48} className="h-12 w-full rounded object-cover" />;
}

export function RepairChatComposer({ reply, onCancelReply }: { reply: RepairChatMessage | null; onCancelReply: () => void }) {
    const { send } = useRepairChat();
    const [text, setText] = useState("");
    const [files, setFiles] = useState<File[]>([]);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const addFiles = (added: File[]) => {
        if (!added.length || sending) return;
        const next = [...files, ...added];
        const reason = attachmentError(next);
        setError(reason);
        if (!reason) setFiles(next);
    };
    const submit = async () => {
        if (sending || (!text.trim() && files.length === 0)) return;
        setSending(true);
        const sent = await send(text.trim(), files, reply?.id);
        if (sent) { setText(""); setFiles([]); setError(null); onCancelReply(); }
        setSending(false);
    };
    const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            void submit();
        }
    };
    return (
        <div className="border-t bg-background p-3">
            {reply ? <div className="mb-2 flex items-center justify-between rounded-lg border-l-4 border-sky-500 bg-muted p-2 text-xs"><span>Responder a {reply.sender.name}: {reply.content || attachmentLabel(reply.imageUrls)}</span><button type="button" onClick={onCancelReply}><X className="h-4 w-4" /></button></div> : null}
            {files.length > 0 && (
                <div className="mb-2 grid grid-cols-4 gap-2">
                    {files.map((file, index) => (
                        <div key={index} className="relative min-w-0">
                            <Preview file={file} />
                            <span className="block truncate text-xs" title={file.name}>{file.type.startsWith("video/") ? "Video" : "Foto"} · {(file.size / 1024 ** 2).toFixed(1)} MB</span>
                            <button type="button" disabled={sending} aria-label={`Quitar ${file.name}`} className="absolute right-0 top-0 rounded-full bg-black/75 p-1.5 text-white"
                                onClick={() => { setFiles(files.filter((_, i) => i !== index)); setError(null); }}>
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                    ))}
                </div>
            )}
            {error && <p role="alert" className="mb-1 text-xs text-destructive">{error}</p>}
            <div className="flex items-end gap-2">
                <label title="Adjuntar fotos y videos" className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-xl border hover:bg-muted focus-within:ring-2">
                    <Paperclip className="h-5 w-5" />
                    <input aria-label="Adjuntar fotos y videos" disabled={sending} className="sr-only" type="file" multiple accept={CHAT_ACCEPT}
                        onChange={(event) => { addFiles(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
                </label>
                <textarea disabled={sending} onPaste={(event) => {
                    if (event.clipboardData.files.length) { event.preventDefault(); addFiles(Array.from(event.clipboardData.files)); }
                }} value={text} onChange={(event) => setText(event.target.value)} onKeyDown={handleKeyDown} maxLength={2000} rows={1} placeholder="Mensaje interno…" className="max-h-28 min-h-10 min-w-0 flex-1 resize-none rounded-xl border bg-muted/30 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-sky-500" />
                <button type="button" aria-label="Enviar mensaje" disabled={sending || (!text.trim() && files.length === 0)} onClick={() => void submit()} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sky-600 text-white transition-colors hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-40"><Send className="h-4 w-4" /></button>
            </div>
            <p role="status" className="mt-1 text-xs text-muted-foreground">
                {sending ? "Enviando…" : "Hasta 4 fotos o videos · 8 MB por foto · 50 MB en total"}
            </p>
        </div>
    );
}
