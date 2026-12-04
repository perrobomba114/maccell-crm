import type { Prisma } from "@prisma/client";
import { buildAdminRepairSearchFilters, getAdminRepairSearchTerms } from "@/lib/admin-repairs-search";
import { getRepairDateFilterRange } from "@/lib/repair-date-filter";
import type { AdminRepairsQuery } from "@/types/admin-repairs";

export const WARRANTY_REJECTION_PREFIX = "Garantía rechazada por el técnico. Motivo: ";

export function buildWarrantyRejectionWhere(params: AdminRepairsQuery): Prisma.RepairObservationWhereInput {
    const range = getRepairDateFilterRange(params.date);
    return {
        content: { startsWith: WARRANTY_REJECTION_PREFIX },
        repair: {
            ...(params.branchId && params.branchId !== "ALL" && { branchId: params.branchId }),
            ...(params.statusId && { statusId: params.statusId }),
        },
        ...(params.technicianId ? { userId: params.technicianId } : params.technician && { user: { name: params.technician } }),
        ...(range && { createdAt: { gte: range.start, lte: range.end } }),
        AND: getAdminRepairSearchTerms(params.query).map(term => {
            const contains = { contains: term, mode: "insensitive" as const };
            return { OR: [
                { content: contains },
                { user: { name: contains } },
                { repair: { AND: buildAdminRepairSearchFilters(term) } },
            ] };
        }),
    };
}
