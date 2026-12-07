export const supplierReminderPrefix = "supplier_";

export function isScreenPart(text: string) {
    return /\b(m[oó]dulos?|pantallas?|displays?|incell|amoled|oled|lcd|t[aá]ctil(?:es)?)\b/i.test(text);
}

export function needsModuleCheck(status: number, ok: number, screenJob: boolean, boughtModule: boolean) {
    return boughtModule || (status === ok && screenJob);
}

function words(value: string) {
    return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

export function modelMatches(model: string, brand: string, description: string) {
    const ignore = new Set([...words(brand), "galaxy", "moto", "motorola", "samsung"]);
    const tokens = words(model).filter(word => !ignore.has(word));
    if (!tokens.length) return false;
    const compact = tokens.join("");
    const parts = words(description);
    // Only join complete tokens: A5 must never match A51.
    return parts.some((_, start) => {
        let candidate = "";
        let next = start;
        while (next < parts.length && candidate.length < compact.length) {
            candidate += parts[next++];
        }
        return candidate === compact && !["pro", "plus", "ultra", "lite", "mini", "max", "fe"].includes(parts[next]);
    });
}
