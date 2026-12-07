import type { Prisma } from "@prisma/client";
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
