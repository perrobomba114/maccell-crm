"use client";

import { useState } from "react";
import { Pause, Play } from "lucide-react";
import { toast } from "sonner";
import { setInvoicePause } from "@/actions/invoice-control";
import {
    AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
    AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { InvoiceBranchOption } from "@/types/invoice-form";
import { CreateInvoiceModal } from "./create-invoice-modal";

export function InvoiceControls({ initialPaused, branches }: {
    initialPaused: boolean;
    branches: InvoiceBranchOption[];
}) {
    const [paused, setPaused] = useState(initialPaused);
    const [open, setOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const action = paused ? "Reactivar" : "Pausar";

    async function toggle() {
        if (saving) return;
        setSaving(true);
        try {
            const saved = await setInvoicePause(!paused);
            setPaused(saved);
            setOpen(false);
            toast.success(saved ? "Facturación pausada en todas las sucursales" : "Facturación reactivada");
        } catch {
            toast.error("No se pudo confirmar el cambio. Recargá para verificar el estado.");
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="flex flex-wrap items-center gap-3">
            <span role="status" className={paused ? "text-sm font-semibold text-amber-700 dark:text-amber-400" : "text-sm text-muted-foreground"}>
                {paused ? "Pausada" : "Activa"} · Todas las sucursales
            </span>
            <AlertDialog open={open} onOpenChange={(next) => { if (!saving) setOpen(next); }}>
                <AlertDialogTrigger asChild>
                    <Button variant={paused ? "default" : "outline"}>
                        {paused ? <Play /> : <Pause />}
                        {action} facturación
                    </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>¿{action} la facturación?</AlertDialogTitle>
                        <AlertDialogDescription>
                            {paused
                                ? "Todas las sucursales y Administración podrán volver a emitir facturas."
                                : "Se bloqueará la emisión de facturas en todas las sucursales y en Administración. Las solicitudes ya enviadas a ARCA pueden completarse."}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={saving}>Cancelar</AlertDialogCancel>
                        <Button variant={paused ? "default" : "destructive"} disabled={saving} onClick={toggle}>
                            {saving ? "Guardando…" : action + " facturación"}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
            {!paused && <CreateInvoiceModal branches={branches} />}
        </div>
    );
}
