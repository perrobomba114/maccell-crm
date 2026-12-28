"use server";

import { db } from "@/lib/db";
import { businessHoursService } from "@/lib/services/business-hours";
import { revalidatePath } from "next/cache";
import { formatInTimeZone } from "date-fns-tz";
import { TIMEZONE } from "@/lib/date-utils";
import { es } from "date-fns/locale";
import { createNotificationAction } from "@/lib/actions/notifications";
import { getCurrentUser } from "@/actions/auth-actions";
import { REPAIR_STATUS } from "@/lib/repairs/status";
import { recordTrialModule } from "@/lib/repairs/module-supplier-check";
import { consumeRepairParts } from "@/lib/repairs/consume-repair-parts";

import { recordExternalPurchases } from "@/lib/repairs/record-external-purchases";
import { canAccessExternalPurchases, externalPurchasesSchema, type ExternalPurchaseInput } from "@/lib/repairs/external-purchases";

export async function takeRepairAction(
    repairId: string,
    userId: string,
    parts: { id: string, name: string }[],
    extendMinutes?: number,
    externalPurchases: ExternalPurchaseInput[] = [], trialModule = false,
) {
    if (!repairId || !userId) return { success: false, error: "Datos incompletos" };

    try {
        let newPromisedAt: Date | null = null;
        let creatorUserId: string | null = null;
        let ticketNumberValue: string = "";
        let consumedPartNames: string[] = [];

        const repair = await db.repair.findUnique({
            where: { id: repairId },
            select: { userId: true, ticketNumber: true, promisedAt: true, branchId: true }
        });

        if (!repair) return { success: false, error: "Reparación no encontrada" };
        creatorUserId = repair.userId;
        ticketNumberValue = repair.ticketNumber;

        const currentUser = await getCurrentUser();
        const isOwnTechnicianAction = currentUser?.role === "TECHNICIAN" && currentUser.id === userId;
        if (!currentUser || (currentUser.role !== "ADMIN" && !isOwnTechnicianAction)) {
            return { success: false, error: "No autorizado" };
        }
        const parsed = externalPurchasesSchema.safeParse(externalPurchases);
        if (!parsed.success) return { success: false, error: parsed.error.issues[0].message };
        if (parsed.data.length && !canAccessExternalPurchases(currentUser, { ...repair, assignedUserId: null })) {
            return { success: false, error: "No tenés acceso a las compras de esta sucursal." };
        }
        const actorUserId = currentUser.id;

        await db.$transaction(async (tx) => {
            let promisedAtUpdate: Date | undefined;

            if (extendMinutes && extendMinutes > 0) {
                const now = new Date();
                const calculatedDate = businessHoursService.addBusinessMinutes(now, extendMinutes);
                promisedAtUpdate = calculatedDate;
                newPromisedAt = calculatedDate;
            }

            const withdrawn = await tx.repair.updateMany({
                where: {
                    id: repairId,
                    statusId: REPAIR_STATUS.PENDING,
                    assignedUserId: null,
                },
                data: {
                    statusId: REPAIR_STATUS.CLAIMED,
                    assignedUserId: null,
                    ...(promisedAtUpdate ? { promisedAt: promisedAtUpdate } : {}),
                }
            });
            if (withdrawn.count !== 1) {
                throw new Error("La reparación ya fue retirada o asignada.");
            }

            await tx.repairStatusHistory.create({
                data: {
                    repairId,
                    fromStatusId: REPAIR_STATUS.PENDING,
                    toStatusId: REPAIR_STATUS.CLAIMED,
                    userId: actorUserId,
                }
            });

            consumedPartNames = await consumeRepairParts(tx, {
                repairId,
                ticketNumber: ticketNumberValue,
                actorUserId,
                branchId: repair.branchId,
                parts,
                reason: "Retiro técnico",
            });

            await recordExternalPurchases(tx, repairId, actorUserId, parsed.data);
            if (trialModule === true) await recordTrialModule(tx, repairId, actorUserId);

            let obsContent = `Reparación retirada por técnico. Pendiente de asignación.`;
            if (extendMinutes && newPromisedAt) {
                obsContent += ` Fecha prometida actualizada a ${formatInTimeZone(newPromisedAt, TIMEZONE, "dd/MM HH:mm", { locale: es })}.`;
            }
            if (consumedPartNames.length > 0) {
                obsContent += ` Repuestos: ${consumedPartNames.join(", ")}`;
            }

            await tx.repairObservation.create({
                data: {
                    repairId,
                    userId: actorUserId,
                    content: obsContent
                }
            });
        });

        if (newPromisedAt && creatorUserId) {
            const formattedDate = formatInTimeZone(newPromisedAt, TIMEZONE, "dd/MM HH:mm", { locale: es });
            await createNotificationAction({
                userId: creatorUserId,
                title: `Cambio en Ticket #${ticketNumberValue}`,
                message: `El técnico ha actualizado la fecha prometida a ${formattedDate} (Reparación extendida).`,
                type: "INFO",
                link: `/vendor/repairs/active` 
            });
        }

        revalidatePath("/admin/repuestos/compras-externas");
        revalidatePath("/technician/tickets");
        revalidatePath("/technician/repairs");
        revalidatePath("/technician/dashboard");
        revalidatePath("/admin/repairs"); 
        return { success: true };
    } catch (error) {
        console.error("Take Repair Error:", error);
        return { success: false, error: error instanceof Error ? error.message : "Error al retirar reparación." };
    }
}
