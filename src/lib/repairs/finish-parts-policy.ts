import { REPAIR_STATUS } from "./status";

export function validateFinishParts(statusId: number, requirement: unknown, assignedCount: number): string | null {
    if (statusId === REPAIR_STATUS.PAUSED) return null;
    if (requirement !== "true" && requirement !== "false") return "Confirmá si la reparación requiere repuestos.";
    if ((requirement === "true") !== (assignedCount > 0)) {
        return "La lista de repuestos cambió. Revisá la lista actualizada y confirmá el cierre.";
    }
    return null;
}

export function finishPartsDecision(statusId: number, hasParts: boolean, withoutParts: boolean) {
    const checkParts = statusId !== REPAIR_STATUS.PAUSED;
    const partsRequired = hasParts || (checkParts && !withoutParts);
    return { checkParts, partsRequired, missingParts: checkParts && partsRequired && !hasParts };
}
