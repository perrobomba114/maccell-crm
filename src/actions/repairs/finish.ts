"use server";

import { getCurrentUser } from "@/actions/auth-actions";
import { canIdentifyModule, isModulePurchase, isScreenPart } from "@/lib/repairs/module-supplier";
import { checkModuleSupplier, ModuleCatalogUnavailableError } from "@/lib/repairs/module-supplier-check";
import { validateFinishParts } from "@/lib/repairs/finish-parts-policy";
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
class PartsChangedError extends FinishValidationError {}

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

        const statusId = Number(statusIdRaw);
        if (!Number.isInteger(statusId)) {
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
                diagnosis: true,
                statusHistory: {
                    where: {
                        fromStatusId: REPAIR_STATUS.IN_PROGRESS,
                        toStatusId: { in: [REPAIR_STATUS.PAUSED, ...VENDOR_REACTIVATABLE_STATUS_IDS] },
                        user: { role: "TECHNICIAN" },
                    },
                    orderBy: { createdAt: "desc" },
                    take: 1,
                    select: { userId: true },
                },
                deviceImages: true,
                startedAt: true,
                finishedAt: true,
                estimatedTime: true,
            }
        });

        if (!repair) return { success: false, error: "Reparación no encontrada" };

        if (repair.assignedUserId !== technicianId) {
            return { success: false, error: "No tienes asignada esta reparación" };
        }

        if (repair.statusId !== REPAIR_STATUS.IN_PROGRESS) {
            return { success: false, error: "La reparación ya no está en proceso. Actualizá la pantalla." };
        }

        const allowedFinalStatuses = [
            REPAIR_STATUS.PAUSED,
            REPAIR_STATUS.OK,
            REPAIR_STATUS.NO_REPAIR,
            ...VENDOR_REACTIVATABLE_STATUS_IDS,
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
        newImages = await saveRepairImages(formData, repair.ticketNumber, currentImages.length, "finish");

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

        let returnCount = 0;
        const reminder = await db.$transaction(async tx => {
            const locked = await tx.repair.updateMany({
                where: { id: repairId, assignedUserId: actor.id, statusId: REPAIR_STATUS.IN_PROGRESS, deviceImages: { equals: currentImages }, diagnosis: repair.diagnosis,
                    ...(rejectWarranty && { isWarranty: true }),
                },
                data: { updatedAt: new Date() },
            });
            if (locked.count !== 1) throw new FinishValidationError("La reparación cambió o ya fue cerrada. Actualizá la pantalla.");
            const boughtModule = formData.get("boughtModule") === "true";
            const source = formData.get("moduleSource");
            const completed = statusId === REPAIR_STATUS.OK;
            if (completed && (!source || boughtModule)) {
                throw new FinishValidationError("Indicá si reemplazaste el módulo. Si no ves la opción, actualizá la pantalla.");
            }
            let moduleNote = "";
            const trial = source === "test" && !boughtModule && statusId !== REPAIR_STATUS.PAUSED;
            const trialNote = "Se usó un módulo de prueba temporalmente, sin compra ni consumo de stock por la prueba.";
            if (source) {
                if (typeof source !== "string" || (!completed && !boughtModule && !trial)) {
                    throw new FinishValidationError("Revisá el origen del módulo.");
                }
                if (trial && !completed) {
                    moduleNote = trialNote;
                } else if (source === "none" && completed) {
                    moduleNote = "El técnico confirmó que no reemplazó el módulo. " +
                        (formData.get("partsRequired") === "false" ? "El trabajo no requiere repuestos." : "Repuestos asignados verificados.");
                } else if (completed && (source === "local" || source === "customer" || trial)) {
                    const localParts = await tx.repairPart.findMany({
                        where: { repairId, id: { notIn: [...excludedParts] } },
                        select: { sparePart: { select: { name: true, category: { select: { name: true } } } } },
                    });
                    const hasLocal = localParts.some(p => isScreenPart(p.sparePart.name) || isScreenPart(p.sparePart.category?.name ?? ""));
                    if (source === "local") {
                        if (!hasLocal) throw new PartsChangedError("Asigná el módulo del local y verificá que no esté marcado para devolución.");
                        moduleNote = "Se reemplazó el módulo con un repuesto del local.";
                    } else {
                        if (hasLocal) throw new FinishValidationError("Hay un módulo del local asignado. Revisá si corresponde devolverlo antes de confirmar el origen.");
                        const purchases = await tx.repairExternalPurchase.findMany({
                            where: { repairId }, select: { description: true, supplier: true },
                        });
                        if (purchases.some(p => p.supplier.trim() && isModulePurchase(p.description, repair.deviceModel, repair.deviceBrand))) {
                            throw new PartsChangedError("Ya hay un módulo comprado. Revisá la lista actualizada.");
                        }
                        moduleNote = trial
                            ? trialNote
                            : "El cliente aportó el módulo. Sin compra ni consumo de stock por ese módulo.";
                    }
                } else {
                    const purchases = await tx.repairExternalPurchase.findMany({
                        where: { repairId }, select: { id: true, description: true, supplier: true },
                    });
                    const purchase = purchases.find(p => p.id === source && p.supplier.trim() &&
                        (isModulePurchase(p.description, repair.deviceModel, repair.deviceBrand) || canIdentifyModule(p.description)));
                    if (!purchase) throw new PartsChangedError("Seleccioná una compra válida de esta reparación.");
                    moduleNote = `El técnico identificó como módulo la compra ${purchase.description} (ID ${purchase.id}).`;
                }
            } else if (boughtModule) {
                const message = await checkModuleSupplier(tx, repair, technicianId, [...excludedParts], boughtModule);
                if (message) return message;
            }
            const [localCount, externalCount] = await Promise.all([
                tx.repairPart.count({ where: { repairId, id: { notIn: [...excludedParts] } } }),
                tx.repairExternalPurchase.count({ where: { repairId } }),
            ]);
            const partsError = validateFinishParts(statusId, formData.get("partsRequired"), (statusId === REPAIR_STATUS.NO_REPAIR ? 0 : localCount) + externalCount + Number(source === "customer" || trial));
            if (partsError) throw new PartsChangedError(partsError);
            if (statusId === REPAIR_STATUS.NO_REPAIR || excludedParts.size > 0) {
                const returned = await tx.repairPart.findMany({
                    where: { repairId, ...(statusId !== REPAIR_STATUS.NO_REPAIR && { id: { in: [...excludedParts] } }) },
                    select: { id: true, sparePartId: true, quantity: true, sparePart: { select: { name: true, sku: true } } },
                });
                if (statusId !== REPAIR_STATUS.NO_REPAIR && returned.length !== excludedParts.size) {
                    throw new PartsChangedError("Los repuestos a devolver cambiaron. Revisá la lista actualizada.");
                }
                if (returned.length) {
                    await tx.returnRequest.create({ data: {
                        repairId, technicianId, technicianNote: `${diagnosis} (Devolución parcial de repuestos)`, status: "PENDING",
                        partsSnapshot: returned.map(({ id, sparePartId, quantity, sparePart }) => ({
                            id, sparePartId, quantity, name: sparePart.name, sku: sparePart.sku,
                        })),
                    } });
                    returnCount = returned.length;
                }
            }
            // Mantener el informe público actual separado del historial interno.
            if (repair.diagnosis?.trim() && repair.diagnosis.trim() !== diagnosis.trim()) {
                await tx.repairObservation.create({ data: {
                    repairId,
                    userId: repair.statusHistory[0]?.userId ?? null,
                    content: `Diagnóstico técnico anterior\n${repair.diagnosis}`,
                } });
            }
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
                    content: moduleNote ? "Control de cierre: " + moduleNote : formData.get("partsRequired") === "false"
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

        if (returnCount) {
            try {
                const admins = await db.user.findMany({
                    where: { role: "ADMIN" },
                    select: { id: true }
                });

                const techName = (await db.user.findUnique({ where: { id: technicianId }, select: { name: true } }))?.name || "Técnico";

                await Promise.all(admins.map((admin) =>
                    createNotificationAction({
                        userId: admin.id,
                        title: "Nueva Devolución de Repuestos",
                        message: `${techName} ha solicitado devolver ${returnCount} repuestos de la reparación #${repair.ticketNumber}.`,
                        type: "ACTION_REQUEST",
                        link: "/admin/returns"
                    })
                ));
            } catch (error) {
                console.error("Error notifying admins of committed return:", error);
            }
        }

        revalidatePath("/technician/repairs");
        revalidatePath("/admin/repairs");
        revalidatePath("/technician/dashboard");

        return { success: true };

    } catch (error) {
        if (evidenceCommitted) {
            console.error("Error refreshing the committed repair closure:", error);
            return { success: true };
        }
        await Promise.all(newImages.map(deleteRepairImageFile));
        if (error instanceof PartsChangedError) return { success: false, error: error.message, refreshParts: true };
        if (error instanceof ModuleCatalogUnavailableError) return { success: false, error: error.message };
        console.error("Error finishing repair (CRITICAL):", error);
        return { success: false, error: error instanceof FinishValidationError || error instanceof RepairImageValidationError ? error.message : "Error al finalizar reparación" };
    }
}
