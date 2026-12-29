"use client";

import { useState } from "react";
import { Pause, Play } from "lucide-react";
import { toast } from "sonner";
import { setInvoicePause } from "@/actions/invoice-control";
import { Button } from "@/components/ui/button";
import type { InvoiceBranchOption } from "@/types/invoice-form";
import { CreateInvoiceModal } from "./create-invoice-modal";

export function InvoiceControls({ initialPaused, branches }: {
    initialPaused: boolean;
    branches: InvoiceBranchOption[];
}) {
    const [paused, setPaused] = useState(initialPaused);
    const [saving, setSaving] = useState(false);
    const action = paused ? "Reactivar" : "Pausar";

    async function toggle() {
        if (!window.confirm(`¿${action} la facturación en todas las sucursales y en Administración? Las solicitudes ya enviadas a ARCA pueden completarse.`)) return;
        setSaving(true);
        try {
            const saved = await setInvoicePause(!paused);
            setPaused(saved);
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
            <Button variant={paused ? "default" : "outline"} disabled={saving} onClick={toggle}>
                {paused ? <Play /> : <Pause />}
                {saving ? "Guardando…" : action + " facturación"}
            </Button>
            {!paused && <CreateInvoiceModal branches={branches} />}
        </div>
    );
}
