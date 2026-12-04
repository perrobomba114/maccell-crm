import { dashboardReturnHref } from "@/lib/dashboard-navigation";
import { db } from "@/lib/db";
import { normalizeAdminRepairStatusId } from "@/lib/admin-repairs-status-filter";
import { getUserData } from "@/actions/get-user";
import { getAllRepairsForAdminAction } from "@/lib/actions/repairs";
import { getWarrantyRejectionsForAdmin } from "@/actions/repairs/admin-list";
import { getAllBranches } from "@/actions/get-branches";
import { AdminRepairsTable } from "@/components/repairs/admin-repairs-table";
import { TechnicianStatsCards } from "@/components/repairs/technician-stats-cards";
import { getTechnicianPerformance } from "@/actions/repair-actions-extra";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import Link from "next/link";
import { Metadata } from "next";
import {
    resolveAdminRepairDateFilterForSearch,
    resolveAdminRepairDateSelection,
} from "@/lib/admin-repairs-date-filter";

export const metadata: Metadata = {
    title: "Gestión de Reparaciones | MACCELL",
    description: "Panel de administración para la gestión centralizada de reparaciones técnicas.",
};

export const dynamic = "force-dynamic";

export default async function AdminRepairsPage(
    props: { searchParams?: Promise<{ [key: string]: string | string[] | undefined }> }
) {
    const searchParams = await props.searchParams;
    const back = dashboardReturnHref(typeof searchParams?.fromMonth === "string" ? searchParams.fromMonth : null, typeof searchParams?.fromBranch === "string" ? searchParams.fromBranch : null);
    const query = typeof searchParams?.q === 'string' ? searchParams.q : "";
    const branchId = typeof searchParams?.branch === "string" ? searchParams.branch : "ALL";
    const technician = typeof searchParams?.tech === "string" ? searchParams.tech : "";
    const technicianId = typeof searchParams?.techId === "string" ? searchParams.techId : "";
    const rawDate = typeof searchParams?.date === "string" ? searchParams.date : undefined;
    const repairsDate = resolveAdminRepairDateFilterForSearch(rawDate, query);
    const statsDate = repairsDate;
    const selectedDate = resolveAdminRepairDateSelection(rawDate);
    const page = typeof searchParams?.page === "string" ? Number(searchParams.page) : 1;
    const statusId = normalizeAdminRepairStatusId(searchParams?.status);
    const warrantyOnly = searchParams?.warranty === "1";

    const rejected = searchParams?.warranty === "rejected";
    const user = await getUserData();
    if (!user || user.role !== "ADMIN") redirect("/");

    const [repairsData, branches, statsRes, statuses] = await Promise.all([
        rejected
            ? getWarrantyRejectionsForAdmin({ query, branchId, technician, technicianId, date: rawDate, page, statusId })
            : getAllRepairsForAdminAction({ receivedOnly: searchParams?.ingresos === "1", query, branchId, technician, technicianId, date: repairsDate, page, warrantyOnly, statusId }),
        getAllBranches(),
        rejected ? null : getTechnicianPerformance({ branchId, date: statsDate, warrantyOnly, query, statusId }),
        db.repairStatus.findMany({ select: { id: true, name: true, color: true }, orderBy: { id: "asc" } })
    ]);

    const initialStats = statsRes?.success && statsRes.data ? [...statsRes.data].sort((a, b) => b.seenCount - a.seenCount) : [];

    return (
        <div className="space-y-6">
            {back && <Link href={back} className="inline-flex min-h-11 items-center text-sm font-medium underline">Volver al Dashboard</Link>}
            <div className="flex flex-wrap justify-between items-center gap-3">
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Gestión de Reparaciones</h2>
                <Link href="/admin/repairs/create">
                    <Button>
                        <Plus className="mr-2 h-4 w-4" />
                        Nueva Reparación
                    </Button>
                </Link>
            </div>

            {/* Performance Cards */}
            {!rejected && <TechnicianStatsCards
                selectedDate={selectedDate}
                initialData={initialStats}
                statusName={statuses.find(status => status.id === statusId)?.name}
            />}

            <Card>
                <CardHeader>
                    <CardTitle>{rejected ? "Garantías rechazadas" : "Todas las Reparaciones"}</CardTitle>
                </CardHeader>
                <CardContent>
                    <AdminRepairsTable repairsData={repairsData} branches={branches} statuses={statuses} />
                </CardContent>
            </Card>
        </div>
    );
}
