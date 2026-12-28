"use server";

import { getCurrentUser } from "@/actions/auth-actions";
import { trialModuleId } from "@/lib/repairs/module-supplier-check";
import { db } from "@/lib/db";

export async function getFinishRepairParts(repairId: string) {
    const actor = await getCurrentUser();
    if (!actor || actor.role !== "TECHNICIAN") throw new Error("No autorizado");
    const repair = await db.repair.findFirst({
        where: { id: repairId, assignedUserId: actor.id },
        select: {
            observations: { where: { id: trialModuleId(repairId) }, select: { id: true } },
            parts: { select: { id: true, sparePart: { select: { name: true } } } },
            externalPurchases: { select: { id: true, requestId: true, description: true, supplier: true } },
        },
    });
    if (!repair) throw new Error("No tenés asignada esta reparación");
    return { parts: repair.parts, externalPurchases: repair.externalPurchases, trialModule: repair.observations.length > 0 };
}
