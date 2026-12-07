import type { Prisma } from "@prisma/client";
import { supplierReminderPrefix } from "@/lib/repairs/module-supplier";
import { db } from "@/lib/db";
import { REPAIR_STATUS } from "@/lib/repairs/status";

const relevant: Prisma.RepairStatusHistoryWhereInput = { OR: [
    { selfAssigned: true },
    { fromStatusId: null, toStatusId: REPAIR_STATUS.PENDING },
    { fromStatusId: { not: REPAIR_STATUS.DELIVERED }, toStatusId: REPAIR_STATUS.DELIVERED },
] };

export async function repairEvents(where: Prisma.RepairStatusHistoryWhereInput, take: number) {
    const rows = await db.repairStatusHistory.findMany({
        where: { AND: [where, relevant] },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }], take,
        select: {
            id: true, createdAt: true, selfAssigned: true, toStatusId: true,
            user: { select: { id: true, name: true } },
            repair: { select: { ticketNumber: true, branchId: true, deviceModel: true } },
        },
    });
    return rows.map(row => ({
        id: row.id, occurredAt: row.createdAt.toISOString(),
        type: row.selfAssigned ? "repair.assigned" :
            row.toStatusId === REPAIR_STATUS.PENDING ? "repair.created" : "repair.delivered",
        data: {
            ticketNumber: row.repair.ticketNumber, branchId: row.repair.branchId, model: row.repair.deviceModel,
            ...(row.selfAssigned ? { technician: row.user } : {}),
        },
    }));
}

// A history row can emit both the existing self-assignment and a transition.
// The suffix keeps their inbox keys distinct and preserves the legacy cursor.
export const takenSuffix = "_taken";

export async function takenEvents(where: Prisma.RepairStatusHistoryWhereInput, take: number) {
    const rows = await db.repairStatusHistory.findMany({
        where: { AND: [where, { openbotTaken: true }] },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }], take,
        select: {
            id: true, createdAt: true, userId: true,
            repair: { select: { ticketNumber: true, branchId: true, deviceModel: true } },
        },
    });
    return rows.map(row => ({
        id: row.id + takenSuffix, occurredAt: row.createdAt.toISOString(), type: "repair.taken",
        data: {
            historyId: row.id, actorId: row.userId,
            ticketNumber: row.repair.ticketNumber, branchId: row.repair.branchId, model: row.repair.deviceModel,
        },
    }));
}

export async function supplierEvents(where: Prisma.RepairObservationWhereInput, take: number) {
    const rows = await db.repairObservation.findMany({
        where: { AND: [where, { id: { startsWith: supplierReminderPrefix } }] },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }], take,
        select: { id: true, createdAt: true, user: { select: { id: true, name: true } },
            repair: { select: { ticketNumber: true } } },
    });
    return rows.map(row => ({
        id: row.id, occurredAt: row.createdAt.toISOString(), type: "repair.module_supplier_missing",
        data: { ticketNumber: row.repair.ticketNumber, technician: row.user },
    }));
}

export async function eventPage(date: Date, afterId: string | null, take: number) {
    // History IDs are fixed-width Prisma CUIDs. An unsuffixed cursor must
    // include its sibling transition; a suffixed cursor has consumed both.
    const consumedTaken = afterId?.endsWith(takenSuffix);
    const historyId = consumedTaken ? afterId!.slice(0, -takenSuffix.length) : afterId;
    const later = { createdAt: { gt: date } };
    const from = { createdAt: { gte: date } };
    const [legacy, taken, supplier] = await Promise.all([
        repairEvents(historyId ? { OR: [later, { createdAt: date, id: { gt: historyId } }] } : from, take),
        takenEvents(historyId ? { OR: [later, {
            createdAt: date, id: consumedTaken ? { gt: historyId } : { gte: historyId },
        }] } : from, take),
        supplierEvents(afterId ? { OR: [later, { createdAt: date, id: { gt: afterId } }] } : from, take),
    ]);
    return [...legacy, ...taken, ...supplier].sort((a, b) =>
        a.occurredAt.localeCompare(b.occurredAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    ).slice(0, take);
}
