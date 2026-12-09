export type AdminRepairBranch = {
    id: string;
    name: string;
};

export type AdminRepairStatus = { id: number; name: string; color: string | null };

export type AdminRepairsQuery = {
    receivedOnly?: boolean;
    query?: string;
    branchId?: string;
    warrantyOnly?: boolean;
    statusId?: number;
    technician?: string;
    technicianId?: string;
    date?: string;
    page?: number;
    pageSize?: number;
};

export type AdminRepair = {
    id: string;
    ticketNumber: string;
    branchId: string;
    createdAt: Date | string;
    startedAt?: Date | string | null;
    finishedAt?: Date | string | null;
    customer: {
        name: string;
        phone?: string | null;
    };
    deviceBrand: string;
    deviceModel: string;
    accessType?: "CODE" | "PATTERN" | "NONE" | null;
    accessCredential?: string | null;
    deviceImages?: string[];
    branch?: { name: string } | null;
    assignedTo?: { name: string } | null;
    status: {
        name: string;
        color: string | null;
    };
    statusId: number;
    statusHistory?: {
        toStatusId: number;
        createdAt: Date | string;
        user?: { name: string } | null;
        fromStatus?: { name: string } | null;
    }[];
    warrantyRejected: boolean;
    isWarranty?: boolean;
    isWet?: boolean;
    estimatedPrice: number | null;
};

export type AdminRepairsResult = {
    repairs: AdminRepair[];
    rejections?: {
        id: string;
        repairId: string;
        ticket: string;
        technician: string | null;
        date: Date;
        reason: string;
    }[];
    total: number;
    page: number;
    pageSize: number;
};
