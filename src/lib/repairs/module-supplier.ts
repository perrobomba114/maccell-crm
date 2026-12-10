export const supplierReminderPrefix = "supplier_";

export function isScreenPart(text: string) {
    return /\b(m[oó]dulos?|pantallas?|displays?|incell|amoled|oled|lcd|t[aá]ctil(?:es)?)\b/i.test(text);
}

export function isScreenRepair(problem: string, diagnosis: string) {
    const excludesScreenChange = /\b(?:no\s+(?:se\s+)?(?:cambiar|reemplazar|cambi[oó]|reemplaz[oó])|sin\s+(?:cambiar|reemplazar|cambio\s+de))\s+(?:(?:el|la)\s+)?(?:m[oó]dulo|pantalla|display)\b/i;
    if (excludesScreenChange.test(diagnosis)) return false;
    // El ingreso puede enumerar daños preexistentes junto al trabajo solicitado.
    const screenChange = /\b(?:cambi[oó]|cambiar|cambiamos|reemplaz[oó]|reemplazar|reemplazamos|instal[oó]|instalar|instalamos|instalaci[oó]n|sustituy[oó]|sustituir|sustituci[oó]n|coloc[oó]|colocar|colocaci[oó]n)\s+(?:de\s+)?(?:(?:el|la|un|una)\s+)?(?:m[oó]dulo|pantalla|display|incell|amoled|oled|lcd|t[aá]ctil)\b/i;
    const installedScreen = /\b(?:m[oó]dulo|display|pantalla|t[aá]ctil)\s+(?:nuev[oa]|reemplazad[oa]|cambiad[oa]|instalad[oa]|colocad[oa])\b/i;
    return screenChange.test(diagnosis) || installedScreen.test(diagnosis) || (screenChange.test(problem) && !excludesScreenChange.test(problem));
}

export function needsModuleCheck(status: number, ok: number, screenJob: boolean, boughtModule: boolean) {
    return boughtModule || (status === ok && screenJob);
}

function words(value: string): string[] {
    return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

// En compras externas el técnico también puede describir el módulo solo por su modelo.
export function isModulePurchase(description: string, model: string, brand: string) {
    if (isScreenPart(description)) return true;
    const prefixes = new Set(words(brand));
    if (prefixes.has("redmi") || prefixes.has("xiaomi") || prefixes.has("poco")) {
        prefixes.add("xiaomi");
    }
    function modelName(value: string) {
        const tokens = words(value);
        while (tokens.length > 1 && prefixes.has(tokens[0])) tokens.shift();
        return tokens.join("");
    }
    const expected = modelName(model);
    const actual = modelName(description.replace(/\boriginal\s*$/i, ""));
    if (!expected) return false;
    if (prefixes.has("samsung") && /^(?:galaxy)?j4$/.test(expected) && /^(?:sm)?j400$/.test(actual)) return true;
    return actual === expected || (!/[45]g$/.test(expected) && actual.replace(/[45]g$/, "") === expected);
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
