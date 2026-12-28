"use client";

import { TrialModuleOption } from "./trial-module-option";
import { useState } from "react";
import { ExternalPurchaseEditor, hasPurchaseData, newPurchase, readPurchases } from "./external-purchase-editor";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Loader2, Box, Package, Store } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { addPartToRepairAction } from "@/lib/actions/repairs";
import { SparePartSelector, SparePartItem } from "./spare-part-selector";

interface PartsProps {
    repair: { id: string; ticketNumber: string; deviceModel?: string };
    currentUserId: string;
    onClose: () => void;
    initialModule?: string;
    onSaved?: (requestId?: string) => void;
    isLoading: boolean;
    setIsLoading: (busy: boolean) => void;
}

function PartsForm({ repair, currentUserId, onClose, onSaved, initialModule, isLoading, setIsLoading }: PartsProps) {
    const router = useRouter();
    const [purchases, setPurchases] = useState(() => [newPurchase(initialModule)]);
    const [moduleRequestId] = useState(initialModule ? purchases[0].requestId : undefined);
    const [trialModule, setTrialModule] = useState(false);
    const [selectedParts, setSelectedParts] = useState<SparePartItem[]>([]);
    const [externalTab, setExternalTab] = useState(Boolean(initialModule));
    const [page, setPage] = useState(0);
    const externalCount = purchases.filter(hasPurchaseData).length;
    const count = selectedParts.length + externalCount + Number(trialModule);

    const handleConfirm = async () => {
        if (isLoading || !count) return;
        const external = readPurchases(purchases, index => {
            setExternalTab(true);
            setPage(index);
        });
        if (!external) return;
        setIsLoading(true);
        try {
            const result = await addPartToRepairAction(repair.id, currentUserId, selectedParts, external, trialModule);
            if (result.success) {
                toast.success("Repuestos agregados correctamente.");
                onSaved?.(external.find(p => p.requestId === moduleRequestId)?.requestId);
                onClose();
                router.refresh();
            } else {
                toast.error(result.error);
            }
        } catch {
            toast.error("No se pudo confirmar la carga. Revisá la conexión y reintentá.");
        } finally {
            setIsLoading(false);
        }
    };

    return <div className="grid min-w-0 grid-cols-1 items-start gap-2 md:gap-4 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        {!initialModule && <TrialModuleOption checked={trialModule} disabled={isLoading} onChange={setTrialModule} />}
        <div className="grid grid-cols-2 gap-2 md:hidden">
            <button type="button" aria-pressed={!externalTab} onClick={() => setExternalTab(false)}
                className="flex min-h-11 items-center justify-center gap-1 rounded-xl border border-slate-700 text-sm font-bold aria-pressed:border-emerald-400 aria-pressed:bg-emerald-400/15 aria-pressed:text-emerald-200">
                <Package className="size-4" />Local ({selectedParts.length})
            </button>
            <button type="button" aria-pressed={externalTab} onClick={() => setExternalTab(true)}
                className="flex min-h-11 items-center justify-center gap-1 rounded-xl border border-slate-700 text-sm font-bold aria-pressed:border-blue-400 aria-pressed:bg-blue-400/15 aria-pressed:text-blue-200">
                <Store className="size-4" />Externa ({externalCount})
            </button>
        </div>
        <fieldset disabled={isLoading} className={`min-w-0 md:rounded-2xl md:border md:border-emerald-500/25 md:bg-emerald-500/5 md:p-4 ${externalTab ? "max-md:hidden" : ""}`}>
            <SparePartSelector selectedParts={selectedParts} onPartsChange={setSelectedParts} hidePrice technicianLayout />
        </fieldset>
        <div className={externalTab ? "min-w-0" : "min-w-0 max-md:hidden"}>
            <ExternalPurchaseEditor deviceModel={repair.deviceModel} purchases={purchases} disabled={isLoading}
                page={page} onPageChange={setPage}
                onChange={rows => {
                    setPurchases(rows);
                    if (rows.length > purchases.length) setPage(rows.length - 1);
                    if (rows.length < purchases.length) setPage(Math.max(0, Math.min(page, rows.length - 1)));
                }} />
        </div>
        <div className="sticky bottom-0 col-span-full grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2 border-t bg-slate-950 py-1 sm:py-2 sm:flex sm:justify-end [&_button]:min-w-0 [&_button]:shrink [&_button]:h-auto [&_button]:min-h-12 [&_button]:whitespace-normal [&_button]:py-2 [&_button]:text-base">
            <Button type="button" variant="outline" onClick={onClose} disabled={isLoading} className="px-1 sm:px-6">Cancelar</Button>
            <Button type="button" onClick={handleConfirm} disabled={isLoading || !count} className="px-1 font-bold sm:px-8">
                {isLoading && <Loader2 className="animate-spin" />}
                <span>{count > 0 ? `Guardar repuestos (${count})` : "Guardar repuestos"}</span>
            </Button>
        </div>
    </div>;
}

export function AddPartDialog({ repair, currentUserId, isOpen, onClose, initialModule, onSaved }: Omit<PartsProps, "isLoading" | "setIsLoading"> & { isOpen: boolean }) {
    const [isLoading, setIsLoading] = useState(false);
    return (
        <Dialog open={isOpen} onOpenChange={open => !open && !isLoading && onClose()}>
            <DialogContent translate="no" showCloseButton={!isLoading} className="grid-cols-1 gap-2 p-2 pb-0 max-sm:max-w-[calc(100%-0.75rem)] sm:gap-3 sm:max-w-[min(1080px,calc(100vw-2rem))] sm:px-5 sm:pt-4 max-h-[96dvh] bg-slate-950 text-slate-100 overflow-y-auto">
                <DialogHeader className="gap-0 pr-10 text-left sm:gap-1">
                    <DialogTitle className="flex items-center gap-2 text-lg sm:text-xl">
                        <Box className="size-5 shrink-0 text-primary" />
                        Agregar repuestos
                    </DialogTitle>
                    <DialogDescription className="text-slate-300">#{repair.ticketNumber} · {repair.deviceModel}</DialogDescription>
                </DialogHeader>
                <PartsForm {...{ repair, currentUserId, onClose, isLoading, setIsLoading, initialModule, onSaved }} />
            </DialogContent>
        </Dialog>
    );
}
