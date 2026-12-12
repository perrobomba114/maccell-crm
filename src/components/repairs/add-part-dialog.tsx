"use client";

import { useState } from "react";
import { ExternalPurchaseEditor } from "./external-purchase-editor";
import type { ExternalPurchaseInput } from "@/lib/repairs/external-purchases";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Loader2, Box } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { addPartToRepairAction } from "@/lib/actions/repairs";
import { SparePartSelector, SparePartItem } from "./spare-part-selector";

interface AddPartDialogProps {
    repair: { id: string; ticketNumber: string } | null;
    currentUserId: string;
    isOpen: boolean;
    onClose: () => void;
    initialModule?: string;
    onSaved?: () => void;
}

export function AddPartDialog({ repair, currentUserId, isOpen, onClose, onSaved, initialModule }: AddPartDialogProps) {
    const router = useRouter();
    const [isLoading, setIsLoading] = useState(false);
    const [editingPurchase, setEditingPurchase] = useState(Boolean(initialModule));
    const [externalPurchases, setExternalPurchases] = useState<ExternalPurchaseInput[]>([]);
    const [selectedParts, setSelectedParts] = useState<SparePartItem[]>([]);

    if (!repair) return null;

    const handleConfirm = async (purchases = externalPurchases) => {
        if (selectedParts.length === 0 && purchases.length === 0) {
            toast.error("Seleccione al menos un repuesto.");
            return;
        }

        setIsLoading(true);
        try {
            const result = await addPartToRepairAction(repair.id, currentUserId, selectedParts, purchases);

            if (result.success) {
                toast.success("Repuestos agregados correctamente.");
                onSaved?.();
                router.refresh();
                onClose();
                setSelectedParts([]);
                setExternalPurchases([]);
            } else {
                toast.error(result.error);
            }
        } catch {
            toast.error("Error inesperado.");
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && !isLoading && onClose()}>
            <DialogContent showCloseButton={!isLoading} className="sm:max-w-[500px] max-h-[90dvh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="text-lg flex items-center gap-2">
                        <Box className="w-5 h-5 text-primary" />
                        Agregar Repuestos
                    </DialogTitle>
                    <DialogDescription>
                        Agregue repuestos adicionales a la reparación #{repair.ticketNumber}.
                    </DialogDescription>
                </DialogHeader>

                <div className="py-4 space-y-4">
                    <SparePartSelector
                        selectedParts={selectedParts}
                        onPartsChange={setSelectedParts}
                        hidePrice={true}
                    />
                    <ExternalPurchaseEditor onSave={handleConfirm} initialModule={initialModule} purchases={externalPurchases} onChange={setExternalPurchases} onEditingChange={setEditingPurchase} disabled={isLoading} />
                </div>

                <DialogFooter className="flex flex-row gap-2">
                    <Button variant="outline" onClick={onClose} disabled={isLoading} className="flex-1">
                        Cancelar
                    </Button>
                    {!editingPurchase && <Button
                        onClick={() => handleConfirm()}
                        disabled={isLoading || (selectedParts.length === 0 && externalPurchases.length === 0)}
                        className="flex-1 font-bold"
                    >
                        {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Guardar repuestos
                    </Button>}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
