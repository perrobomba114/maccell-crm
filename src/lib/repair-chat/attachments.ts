export const MAX_ATTACHMENTS = 4;
export const MAX_BATCH_BYTES = 50 * 1024 ** 2;
export const CHAT_ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif,video/mp4,video/quicktime,video/webm";

export function attachmentError(files: Pick<File, "type" | "size">[]) {
    if (!files.length) return "Seleccioná una foto o un video";
    if (files.length > MAX_ATTACHMENTS) return "Podés adjuntar hasta 4 archivos";
    for (const file of files) {
        if (!file.size) return "El archivo está vacío";
        if (!CHAT_ACCEPT.split(",").includes(file.type)) return "Usá fotos JPG, PNG, WebP, HEIC, HEIF o AVIF y videos MP4, MOV o WebM";
        if (file.type.startsWith("image/") && file.size > 8 * 1024 ** 2) return "Cada foto puede pesar hasta 8 MB";
    }
    return files.reduce((sum, file) => sum + file.size, 0) > MAX_BATCH_BYTES ? "Máximo 50 MB por mensaje" : null;
}

export function isChatVideo(url: string) {
    return /\.(mp4|mov|webm)$/i.test(url);
}

export function attachmentLabel(urls: string[]) {
    const videos = urls.filter(isChatVideo).length;
    if (videos && videos < urls.length) return "Fotos y videos";
    if (videos) return videos === 1 ? "Video" : "Videos";
    return urls.length === 1 ? "Foto" : "Fotos";
}
