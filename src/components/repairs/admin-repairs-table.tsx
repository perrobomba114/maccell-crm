"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useSearchParams, usePathname, useRouter } from "next/navigation";
import { deleteRepairAction, getRepairByIdAction } from "@/lib/actions/repairs";
import { checkLatestRepairUpdate } from "@/actions/repair-check-actions";
import { toast } from "sonner";
import { RepairDetailsDialog } from "./repair-details-dialog";
import { RepairImagesDialog } from "./repair-images-dialog";

// New modular components
import { AdminRepairsFilters } from "./components/AdminRepairsFilters";
import { AdminRepairsList } from "./components/AdminRepairsList";
import { AdminRepairsPagination } from "./components/AdminRepairsPagination";
import { AdminRepairsDeleteDialog } from "./components/AdminRepairsDeleteDialog";
import type { AdminRepairBranch, AdminRepairStatus, AdminRepairsResult } from "@/types/admin-repairs";
import type { RepairDetails } from "./repair-details-dialog";
import type { LoadingRepairAction } from "./components/AdminRepairRowActions";
import { shouldPauseAdminRepairsAutoRefresh } from "@/lib/admin-repairs-refresh";
import { formatArgentinaDate } from "@/lib/date-utils";
import { usePolling } from "@/hooks/use-polling";
import { buildAdminRepairSearchParamUpdates } from "@/lib/admin-repairs-filter-updates";
import { removeRepairDetailsParam } from "@/lib/repair-chat/navigation";

export function AdminRepairsTable({ repairsData, branches, statuses }: { repairsData: AdminRepairsResult, branches: AdminRepairBranch[], statuses: AdminRepairStatus[] }) {
    const searchParams = useSearchParams();
    const pathname = usePathname();
    const router = useRouter();

    const searchTerm = searchParams.get('q') || '';
    const selectedBranchId = searchParams.get('branch') || 'ALL';
    const currentPage = repairsData.page;
    const showOnlyWarranty = searchParams.get('warranty') === '1';
    const rejected = searchParams.get("warranty") === "rejected";
    const requestedRepairId = searchParams.get("repairId");

    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [viewRepair, setViewRepair] = useState<RepairDetails | null>(null);
    const [imageRepair, setImageRepair] = useState<RepairDetails | null>(null);
    const [loadingRepairAction, setLoadingRepairAction] = useState<LoadingRepairAction>(null);

    const [isPending, startTransition] = useTransition();

    const [localSearchTerm, setLocalSearchTerm] = useState(searchTerm);
    const pendingSearchTermRef = useRef<string | null>(null);
    const openedRepairIdRef = useRef<string | null>(null);

    const serialized = searchParams.toString();
    const draftQuery = useRef(serialized);
    useEffect(() => { draftQuery.current = serialized; }, [serialized]);

    const updateParams = useCallback((updates: Record<string, string | null>) => {
        const params = new URLSearchParams(draftQuery.current);
        Object.entries(updates).forEach(([key, value]) => {
            if (value === null || value === "ALL" || value === "") {
                params.delete(key);
            } else {
                params.set(key, value);
            }
        });
        if (!updates.page) params.delete("page");

        const queryString = params.toString();
        if (queryString === draftQuery.current) return;
        draftQuery.current = queryString;

        startTransition(() => {
            router.replace(queryString ? `${pathname}?${queryString}` : pathname, { scroll: false });
        });
    }, [pathname, router]);

    useEffect(() => {
        const normalizedSearchTerm = searchTerm.trim();
        if (pendingSearchTermRef.current === normalizedSearchTerm) {
            pendingSearchTermRef.current = null;
            return;
        }

        pendingSearchTermRef.current = null;
        setLocalSearchTerm(searchTerm);
    }, [searchTerm]);

    useEffect(() => {
        const nextSearchTerm = localSearchTerm.trim();
        if (nextSearchTerm !== searchTerm.trim()) {
            const timer = window.setTimeout(() => {
                pendingSearchTermRef.current = nextSearchTerm;
                updateParams(rejected ? { q: nextSearchTerm || null } : buildAdminRepairSearchParamUpdates(nextSearchTerm));
            }, 350);

            return () => window.clearTimeout(timer);
        }
    }, [localSearchTerm, searchTerm, updateParams, rejected]);

    const totalPages = Math.ceil(repairsData.total / repairsData.pageSize);
    const startIndex = (currentPage - 1) * repairsData.pageSize;

    const handleDelete = async () => {
        if (!deleteId) return;
        const result = await deleteRepairAction(deleteId);
        if (result.success) {
            toast.success("Reparación eliminada correctamente");
        } else {
            toast.error(result.error || "Error al eliminar la reparación");
        }
        setDeleteId(null);
        router.refresh();
    };

    const handleOpenRepairDetails = useCallback(async (repairId: string) => {
        setLoadingRepairAction({ id: repairId, kind: "details" });
        try {
            const full = await getRepairByIdAction(repairId);
            if (!full) {
                toast.error("No se pudo cargar la reparación.");
                return;
            }

            setViewRepair(full);
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : "No se pudo cargar la reparación.";
            toast.error(message);
        } finally {
            setLoadingRepairAction(null);
        }
    }, []);

    useEffect(() => {
        if (!requestedRepairId || openedRepairIdRef.current === requestedRepairId) return;
        openedRepairIdRef.current = requestedRepairId;
        void handleOpenRepairDetails(requestedRepairId);
    }, [handleOpenRepairDetails, requestedRepairId]);

    const closeRepairDetails = useCallback(() => {
        setViewRepair(null);
        openedRepairIdRef.current = null;
        router.replace(removeRepairDetailsParam(pathname, searchParams), { scroll: false });
    }, [pathname, router, searchParams]);

    const currencyFormatter = useMemo(() => new Intl.NumberFormat("es-AR", {
        style: "currency",
        currency: "ARS",
        maximumFractionDigits: 0
    }), []);

    const lastRefreshedRef = useRef<Date>(new Date());
    const loadingRepairId = loadingRepairAction?.id ?? null;
    const shouldPauseRefresh = shouldPauseAdminRepairsAutoRefresh({
        localSearchTerm,
        searchTerm,
        isPending,
        loadingRepairId,
        hasOpenDetail: viewRepair !== null || imageRepair !== null,
    });

    usePolling(async () => {
        try {
            const latestUpdate = await checkLatestRepairUpdate();
            if (latestUpdate && new Date(latestUpdate) > lastRefreshedRef.current) {
                router.refresh();
                lastRefreshedRef.current = new Date();
            }
        } catch (error) {
            console.error("Polling error:", error);
        }
    }, 15000, !shouldPauseRefresh);

    return (
        <div className="space-y-6">
            <AdminRepairsFilters
                localSearchTerm={localSearchTerm}
                setLocalSearchTerm={setLocalSearchTerm}
                selectedBranchId={selectedBranchId}
                branches={branches}
                statuses={statuses}
                showOnlyWarranty={showOnlyWarranty}
                setShowOnlyWarranty={(show) => updateParams({ warranty: show ? "1" : null })}
                updateParams={updateParams}
                searchParams={searchParams}
            />

            {repairsData.rejections ? (
                <section aria-label="Resultados de garantías rechazadas" aria-busy={isPending}>
                    {repairsData.rejections.length === 0 ? (
                        <p className="py-8 text-center text-muted-foreground">No hay garantías rechazadas con estos filtros.</p>
                    ) : (
                        <ul className="divide-y rounded-lg border">
                            {repairsData.rejections.map(row => (
                                <li key={row.id} className="grid gap-2 p-4 md:grid-cols-[1fr_1fr_1fr_2fr]">
                                    <div><span className="block text-xs text-muted-foreground">Ticket</span>
                                        <button className="font-semibold underline" onClick={() => void handleOpenRepairDetails(row.repairId)}>{row.ticket}</button>
                                    </div>
                                    <div><span className="block text-xs text-muted-foreground">Técnico</span>{row.technician ?? "Sin registro"}</div>
                                    <div><span className="block text-xs text-muted-foreground">Fecha del rechazo</span>
                                        <time dateTime={row.date.toISOString()}>{formatArgentinaDate(row.date, "dd/MM/yyyy HH:mm")}</time>
                                    </div>
                                    <div className="min-w-0"><span className="block text-xs text-muted-foreground">Motivo</span>
                                        <p className="whitespace-pre-wrap break-words">{row.reason}</p>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            ) : <AdminRepairsList
                repairs={repairsData.repairs}
                isPending={isPending}
                loadingRepairAction={loadingRepairAction}
                setViewRepair={setViewRepair}
                setImageRepair={setImageRepair}
                setLoadingRepairAction={setLoadingRepairAction}
                setDeleteId={setDeleteId}
                getRepairByIdAction={getRepairByIdAction}
                currencyFormatter={currencyFormatter}
                router={router}
            />}

            <AdminRepairsPagination
                currentPage={currentPage}
                totalPages={totalPages}
                startIndex={startIndex}
                itemsPerPage={repairsData.pageSize}
                totalFiltered={repairsData.total}
                updateParams={updateParams}
            />

            <RepairDetailsDialog
                isOpen={!!viewRepair}
                onClose={closeRepairDetails}
                repair={viewRepair}
                onOpenRepair={(repairId) => void handleOpenRepairDetails(repairId)}
            />

            <RepairImagesDialog
                isOpen={!!imageRepair}
                onClose={() => setImageRepair(null)}
                repair={imageRepair}
            />

            <AdminRepairsDeleteDialog
                isOpen={!!deleteId}
                onClose={() => setDeleteId(null)}
                onConfirm={handleDelete}
            />
        </div>
    );
}
