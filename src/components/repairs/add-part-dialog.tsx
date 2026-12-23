"use client";

import { useState } from "react";
import { ExternalPurchaseEditor, hasPurchaseData, newPurchase, readPurchases } from "./external-purchase-editor";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Loader2, Box } from "lucide-react";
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

export function PartsForm({ repair, currentUserId, onClose, onSaved, initialModule, isLoading, setIsLoading }: PartsProps) {
    const router = useRouter();
    const [purchases, setPurchases] = useState(() => [newPurchase(initialModule)]);
    const [moduleRequestId] = useState(initialModule ? purchases[0].requestId : undefined);
    const [selectedParts, setSelectedParts] = useState<SparePartItem[]>([]);
    const count = selectedParts.length + purchases.filter(hasPurchaseData).length;

    const handleConfirm = async () => {
        if (isLoading || !count) return;
        const external = readPurchases(purchases);
        if (!external) return;
        setIsLoading(true);
        try {
            const result = await addPartToRepairAction(repair.id, currentUserId, selectedParts, external);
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

    return <div className="min-w-0 space-y-4">
        <fieldset disabled={isLoading} className="min-w-0">
            <SparePartSelector selectedParts={selectedParts} onPartsChange={setSelectedParts} hidePrice technicianLayout />
        </fieldset>
        <ExternalPurchaseEditor deviceModel={repair.deviceModel} purchases={purchases} onChange={setPurchases} disabled={isLoading} />
        <div className="sticky bottom-0 flex flex-wrap-reverse gap-2 border-t bg-background py-3 [&_button]:min-w-0 [&_button]:shrink [&_button]:h-auto [&_button]:min-h-12 [&_button]:whitespace-normal [&_button]:py-2 [&_button]:text-base">
            <Button type="button" variant="outline" onClick={onClose} disabled={isLoading} className="grow">Cancelar</Button>
            <Button type="button" onClick={handleConfirm} disabled={isLoading || !count} className="grow-[3] font-bold">
                {isLoading && <Loader2 className="animate-spin" />}
                Guardar repuestos{count > 0 && ` (${count})`}
            </Button>
        </div>
    </div>;
}

export function AddPartDialog({ repair, currentUserId, isOpen, onClose }: Pick<PartsProps, "repair" | "currentUserId" | "onClose"> & { isOpen: boolean }) {
    const [isLoading, setIsLoading] = useState(false);
    return (
        <Dialog open={isOpen} onOpenChange={open => !open && !isLoading && onClose()}>
            <DialogContent showCloseButton={!isLoading} className="grid-cols-1 gap-4 p-4 pb-0 sm:max-w-[560px] sm:px-6 sm:pt-6 max-h-[92dvh] overflow-y-auto">
                <DialogHeader className="gap-1 pr-10 text-left">
                    <DialogTitle className="flex items-center gap-2 text-xl">
                        <Box className="size-5 shrink-0 text-primary" />
                        Agregar repuestos
                    </DialogTitle>
                    <DialogDescription>#{repair.ticketNumber} · Del local, de otro proveedor o ambos.</DialogDescription>
                </DialogHeader>
                <PartsForm {...{ repair, currentUserId, onClose, isLoading, setIsLoading }} />
            </DialogContent>
        </Dialog>
    );
}
