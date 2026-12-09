"use server";

import { db } from "@/lib/db";
import { getCurrentUser } from "@/actions/auth-actions";
import type { AdminRepairsQuery, AdminRepairsResult } from "@/types/admin-repairs";

import { normalizeAdminRepairsQuery, buildAdminRepairsWhere } from "@/lib/admin-repairs-query";
import { FINAL_REPAIR_STATUS_IDS as FINISHED_HISTORY_STATUS_IDS } from "@/lib/repair-time-metrics";

import { buildWarrantyRejectionWhere, WARRANTY_REJECTION_PREFIX } from "@/lib/repairs/warranty-rejection";

export async function getWarrantyRejectionsForAdmin(input: AdminRepairsQuery): Promise<AdminRepairsResult> {
    const caller = await getCurrentUser();
    if (caller?.role !== "ADMIN") throw new Error("No autorizado");
    return listWarrantyRejections(input);
}

export async function getWarrantyRejectionsForVendor(query: string, page: number) {
    const caller = await getCurrentUser();
    if (caller?.role !== "VENDOR" || !caller.branch?.id) throw new Error("No autorizado");
    return listWarrantyRejections({ query, page, branchId: caller.branch.id });
}

async function listWarrantyRejections(input: AdminRepairsQuery) {
    const { page, pageSize, statusId } = normalizeAdminRepairsQuery(input);
    const where = buildWarrantyRejectionWhere({ ...input, statusId });
    const [notes, total] = await db.$transaction([
        db.repairObservation.findMany({
            where, skip: (page - 1) * pageSize, take: pageSize,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            select: {
                id: true, repairId: true, content: true, createdAt: true,
                user: { select: { name: true } }, repair: { select: { ticketNumber: true } },
            },
        }),
        db.repairObservation.count({ where }),
    ]);
    return {
        repairs: [], page, pageSize, total,
        rejections: notes.map(note => ({
            id: note.id, repairId: note.repairId, ticket: note.repair.ticketNumber,
            technician: note.user?.name ?? null, date: note.createdAt,
            reason: note.content.slice(WARRANTY_REJECTION_PREFIX.length),
        })),
    };
}

export async function getAllRepairsForAdminAction(input: string | AdminRepairsQuery = ""): Promise<AdminRepairsResult> {
    const caller = await getCurrentUser();
    const params = normalizeAdminRepairsQuery(input);
    if (!caller || caller.role !== "ADMIN") {
        return { repairs: [], total: 0, page: params.page, pageSize: params.pageSize };
    }

    try {
        const whereClause = buildAdminRepairsWhere(params);
        const skip = (params.page - 1) * params.pageSize;

        const [repairs, total] = await db.$transaction([
            db.repair.findMany({
                where: whereClause,
                skip,
                take: params.pageSize,
                include: {
                    observations: {
                        where: { content: { startsWith: WARRANTY_REJECTION_PREFIX } },
                        take: 1,
                        select: { id: true },
                    },
                    customer: { select: { id: true, name: true, phone: true } },
                    status: { select: { id: true, name: true, color: true } },
                    assignedTo: { select: { id: true, name: true } },
                    branch: { select: { id: true, name: true } },
                    originalRepair: { select: { id: true, ticketNumber: true, problemDescription: true } },
                    statusHistory: {
                        orderBy: { createdAt: 'desc' },
                        take: 1,
                        include: {
                            fromStatus: { select: { id: true, name: true } },
                            toStatus: { select: { id: true, name: true } },
                            user: { select: { id: true, name: true, role: true } },
                        }
                    }
                },
                orderBy: {
                    createdAt: 'desc'
                }
            }),
            db.repair.count({ where: whereClause }),
        ]);

        return {
            repairs: repairs.map(({ observations, ...repair }) => ({
                ...repair,
                warrantyRejected: !repair.isWarranty && observations.length > 0,
            })),
            total, page: params.page, pageSize: params.pageSize,
        };
    } catch (error) {
        console.error("Error fetching all repairs for admin:", error);
        return { repairs: [], total: 0, page: params.page, pageSize: params.pageSize };
    }
}

export async function getRepairByIdAction(repairId: string) {
    const caller = await getCurrentUser();
    if (!caller || (caller.role === "VENDOR" && !caller.branch?.id)) return null;

    try {
        const repair = await db.repair.findUnique({
            where: { id: repairId, ...(caller.role === "VENDOR" && { branchId: caller.branch?.id }) },
            include: {
                customer: true,
                branch: true,
                status: true,
                originalRepair: {
                    select: {
                        id: true,
                        ticketNumber: true,
                        problemDescription: true,
                        assignedTo: { select: { name: true } },
                        statusHistory: {
                            where: {
                                toStatusId: { in: [...FINISHED_HISTORY_STATUS_IDS] },
                                fromStatusId: { notIn: [...FINISHED_HISTORY_STATUS_IDS] },
                            },
                            orderBy: { createdAt: "desc" },
                            take: 1,
                            select: {
                                user: { select: { name: true, role: true } },
                            },
                        },
                    },
                },
                warrantyRepairs: {
                    orderBy: { createdAt: "desc" },
                    select: {
                        isWarranty: true,
                        id: true,
                        ticketNumber: true,
                        problemDescription: true,
                    },
                },
                parts: {
                    include: { sparePart: true }
                },
                observations: {
                    orderBy: { createdAt: 'desc' },
                    include: { user: true }
                },
                statusHistory: {
                    orderBy: { createdAt: 'desc' },
                    include: { fromStatus: true, toStatus: true, user: true }
                }
            }
        });
        return repair;
    } catch (error) {
        console.error("Error fetching repair by id:", error);
        return null;
    }
}
