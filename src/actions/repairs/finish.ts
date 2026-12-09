"use server";

import { getCurrentUser } from "@/actions/auth-actions";
import { isScreenPart, needsModuleCheck } from "@/lib/repairs/module-supplier";
import { checkModuleSupplier } from "@/lib/repairs/module-supplier-check";
import { validateFinishParts } from "@/lib/repairs/finish-parts-policy";
import { EXTERNAL_PURCHASE_EDITABLE_STATUSES } from "@/lib/repairs/external-purchases";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { createNotificationAction } from "@/lib/actions/notifications";
import { revalidatePath } from "next/cache";
import { saveRepairImages, deleteRepairImageFile } from "@/lib/actions/upload";
import { RepairImageValidationError } from "@/lib/repair-image-conversion";
import { isReactivatableRepair } from "@/lib/repairs/reactivation-policy";
import { REPAIR_STATUS } from "@/lib/repairs/status";
import { VENDOR_REACTIVATABLE_STATUS_IDS } from "@/lib/repairs/status-sets";

import { WARRANTY_REJECTION_PREFIX } from "@/lib/repairs/warranty-rejection";

class FinishValidationError extends Error {}

export async function finishRepairAction(formData: FormData) {
    let newImages: string[] = [];
    let evidenceCommitted = false;
    try {
        const repairId = formData.get("repairId") as string;
        const technicianId = formData.get("technicianId") as string;
        const statusIdRaw = formData.get("statusId");
        const diagnosis = formData.get("diagnosis") as string;
        const actor = await getCurrentUser();
        if (!actor || actor.role !== "TECHNICIAN" || actor.id !== technicianId) return { success: false, error: "No autorizado" };
        if (!diagnosis?.trim()) return { success: false, error: "El informe técnico es obligatorio" };
        const rawReturns: unknown = JSON.parse(String(formData.get("returnPartIds") || "[]"));
        if (!Array.isArray(rawReturns) || !rawReturns.every(id => typeof id === "string")) return { success: false, error: "Devoluciones inválidas" };
        const excludedParts = new Set<string>(rawReturns);
        const isWet = formData.get("isWet") === "true";
        const hasSimCard = formData.get("hasSimCard") === "true";
        const hasMemoryCard = formData.get("hasMemoryCard") === "true";

        if (!repairId || !technicianId || !statusIdRaw) {
            return { success: false, error: "Faltan datos requeridos" };
        }

        const statusId = parseInt(statusIdRaw as string);
        if (isNaN(statusId)) {
            return { success: false, error: "ID de estado inválido" };
        }

        const repair = await db.repair.findUnique({
            where: { id: repairId },
            select: {
                id: true,
                ticketNumber: true, deviceModel: true, deviceBrand: true, problemDescription: true,
                isWarranty: true,
                assignedUserId: true,
                userId: true,
                statusId: true,
                deviceImages: true,
                startedAt: true,
                finishedAt: true,
                estimatedTime: true,
                parts: {
                    include: { sparePart: true }
                }
            }
        });

        if (!repair) return { success: false, error: "Reparación no encontrada" };

        if (repair.assignedUserId !== technicianId) {
            return { success: false, error: "No tienes asignada esta reparación" };
        }

        const allowedFinalStatuses = [
            REPAIR_STATUS.PAUSED,
            REPAIR_STATUS.OK,
            REPAIR_STATUS.NO_REPAIR,
            ...VENDOR_REACTIVATABLE_STATUS_IDS,
            REPAIR_STATUS.DELIVERED,
        ];
        if (!allowedFinalStatuses.includes(statusId as (typeof allowedFinalStatuses)[number])) {
            return { success: false, error: "Estado final inválido" };
        }

        const rejectWarranty = formData.get("rejectWarranty") === "true";
        const reason = formData.get("warrantyReason");
        const warrantyReason = typeof reason === "string" ? reason.trim() : "";
        if (rejectWarranty && (!repair.isWarranty || statusId === REPAIR_STATUS.PAUSED || !warrantyReason)) {
            return { success: false, error: "Para rechazar la garantía, cerrá un ticket en garantía e indicá el motivo." };
        }

        const currentImages = repair.deviceImages || [];
        newImages = await saveRepairImages(formData, repair.ticketNumber, currentImages.length);

        const oldRepairStatusId = repair.statusId;
        const dataToUpdate: Prisma.RepairUpdateInput = {
            status: { connect: { id: statusId } },
            diagnosis: diagnosis,
            ...(rejectWarranty && { isWarranty: false }),
            deviceImages: [...currentImages, ...newImages].filter(img => img && img.length > 5 && img.includes('/') && !img.includes('undefined') && !img.includes('null')),
            statusHistory: {
                create: {
                    fromStatusId: oldRepairStatusId,
                    toStatusId: statusId,
                    userId: technicianId
                }
            }
        };

        if (statusId === REPAIR_STATUS.PAUSED) {
            let remainingMinutes = repair.estimatedTime || 0;
            if (repair.startedAt) {
                const elapsedMs = new Date().getTime() - new Date(repair.startedAt).getTime();
                const elapsedMinutes = Math.floor(elapsedMs / (1000 * 60));
                remainingMinutes = Math.max(0, (repair.estimatedTime || 0) - elapsedMinutes);
            }
            dataToUpdate.estimatedTime = remainingMinutes;
            dataToUpdate.startedAt = null;
        } else {
            if (!repair.finishedAt) {
                dataToUpdate.finishedAt = new Date();
            }
        }

        dataToUpdate.isWet = isWet;
        dataToUpdate.hasSimCard = hasSimCard;
        dataToUpdate.hasMemoryCard = hasMemoryCard;

        const reminder = await db.$transaction(async tx => {
            const locked = await tx.repair.updateMany({
                where: { id: repairId, assignedUserId: actor.id, statusId: repair.statusId, deviceImages: { equals: currentImages },
                    ...(rejectWarranty && { isWarranty: true }),
                    AND: { statusId: { in: EXTERNAL_PURCHASE_EDITABLE_STATUSES } } },
                data: { updatedAt: new Date() },
            });
            if (locked.count !== 1) throw new FinishValidationError("La reparación cambió o ya fue cerrada. Actualizá la pantalla.");
            const boughtModule = formData.get("boughtModule") === "true";
            if (needsModuleCheck(statusId, REPAIR_STATUS.OK, isScreenPart([repair.problemDescription, diagnosis].join(" ")), boughtModule)) {
                const message = await checkModuleSupplier(tx, repair, technicianId, [...excludedParts], boughtModule);
                if (message) return message;
            }
            const [localCount, externalCount] = await Promise.all([
                tx.repairPart.count({ where: { repairId, id: { notIn: [...excludedParts] } } }),
                tx.repairExternalPurchase.count({ where: { repairId } }),
            ]);
            const partsError = validateFinishParts(statusId, formData.get("partsRequired"), (statusId === REPAIR_STATUS.NO_REPAIR ? 0 : localCount) + externalCount);
            if (partsError) throw new FinishValidationError(partsError);
            await tx.repair.update({ where: { id: repairId }, data: dataToUpdate });
            if (rejectWarranty) {
                await tx.repairObservation.create({ data: {
                    repairId, userId: actor.id, content: WARRANTY_REJECTION_PREFIX + warrantyReason,
                } });
                await tx.notification.create({ data: {
                    userId: repair.userId,
                    title: `Garantía rechazada · ${repair.ticketNumber}`,
                    message: `El técnico indicó que la reparación no está cubierta por la garantía. Motivo: ${warrantyReason}`,
                    link: `/vendor/repairs/history?warranty=rejected&q=${encodeURIComponent(repair.ticketNumber)}`,
                } });
            }
            if (statusId !== REPAIR_STATUS.PAUSED) {
                await tx.repairObservation.create({ data: {
                    repairId, userId: actor.id,
                    content: formData.get("partsRequired") === "false"
                        ? "Control de cierre: el técnico confirmó que este cierre no requiere repuestos."
                        : "Control de cierre: repuestos asignados verificados.",
                } });
            }
        });

        if (reminder) {
            await Promise.all(newImages.map(deleteRepairImageFile));
            return { success: false, error: reminder, missingModuleSupplier: true };
        }
        evidenceCommitted = true;
        if (!rejectWarranty) {
            try {
                const [technician, newStatus] = await Promise.all([
                    db.user.findUnique({ where: { id: technicianId } }),
                    db.repairStatus.findUnique({ where: { id: statusId } })
                ]);

                if (technician && newStatus && repair.userId) {
                    const isVendorFollowUpStatus = isReactivatableRepair(statusId);
                    await createNotificationAction({
                        userId: repair.userId,
                        title: isVendorFollowUpStatus ? "Reparación requiere gestión" : "Actualización de Reparación",
                        message: `El técnico ${technician.name} ha cambiado el estado del ticket #${repair.ticketNumber} a "${newStatus.name}".`,
                        type: "INFO",
                        link: isVendorFollowUpStatus ? `/vendor/repairs/history` : `/vendor/repairs/active`
                    });
                }
            } catch (notifError) {
                console.error("Error sending notification:", notifError);
            }
        }

        const returnPartIdsStr = formData.get("returnPartIds") as string;
        let returnPartIds: string[] = [];
        try {
            if (returnPartIdsStr) {
                returnPartIds = JSON.parse(returnPartIdsStr);
            }
        } catch (e) {
            console.error("Error parsing returnPartIds", e);
        }

        if (statusId === REPAIR_STATUS.NO_REPAIR && repair.parts && repair.parts.length > 0) {
            const allPartIds = repair.parts.map((part) => part.id);
            returnPartIds = Array.from(new Set([...returnPartIds, ...allPartIds]));
        }

        if (returnPartIds.length > 0) {
            let partsSnapshot: Array<{
                id: string;
                sparePartId: string;
                quantity: number;
                name: string;
                sku: string;
            }> = [];

            if (repair.parts && Array.isArray(repair.parts)) {
                try {
                    partsSnapshot = repair.parts
                        .filter((part) => returnPartIds.includes(part.id))
                        .map((part) => {
                            return {
                                id: part.id,
                                sparePartId: part.sparePartId,
                                quantity: part.quantity,
                                name: part.sparePart.name,
                                sku: part.sparePart.sku
                            };
                        });
                } catch (snapError) {
                    console.error("Error creating parts snapshot:", snapError);
                }
            }

            if (partsSnapshot.length > 0) {
                await db.returnRequest.create({
                    data: {
                        repairId,
                        technicianId,
                        technicianNote: `${diagnosis} (Devolución parcial de repuestos)`,
                        status: "PENDING",
                        partsSnapshot: partsSnapshot
                    } satisfies Prisma.ReturnRequestUncheckedCreateInput
                });

                const admins = await db.user.findMany({
                    where: { role: "ADMIN" },
                    select: { id: true }
                });

                const techName = (await db.user.findUnique({ where: { id: technicianId }, select: { name: true } }))?.name || "Técnico";

                await Promise.all(admins.map((admin) =>
                    createNotificationAction({
                        userId: admin.id,
                        title: "Nueva Devolución de Repuestos",
                        message: `${techName} ha solicitado devolver ${partsSnapshot.length} repuestos de la reparación #${repair.ticketNumber}.`,
                        type: "ACTION_REQUEST",
                        link: "/admin/returns"
                    })
                ));
            }
        }

        revalidatePath("/technician/repairs");
        revalidatePath("/admin/repairs");
        revalidatePath("/technician/dashboard");

        return { success: true };

    } catch (error) {
        if (!evidenceCommitted) await Promise.all(newImages.map(deleteRepairImageFile));
        console.error("Error finishing repair (CRITICAL):", error);
        return { success: false, error: error instanceof FinishValidationError || error instanceof RepairImageValidationError ? error.message : "Error al finalizar reparación" };
    }
}
