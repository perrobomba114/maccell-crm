"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { checkNaveSaleLine, getNaveSaleLines } from "@/actions/pos/nave";

function NaveForm({ initialNumber }: { initialNumber?: string }) {
    const [number, setNumber] = useState(initialNumber || "");
    const [lines, setLines] = useState<{ id: string; amount: number; naveLink: { paymentId: string } | null }[]>([]);
    const [line, setLine] = useState("");
    const [id, setId] = useState("");
    const [checked, setChecked] = useState(false);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    async function submit() {
        setBusy(true);
        try {
            if (!lines.length) {
                const result = await getNaveSaleLines(number);
                if (!result.ok) { setMessage(result.error); return; }
                setLines(result.lines);
                setLine(result.lines.find(item => !item.naveLink)?.id || "");
                setMessage("");
            } else {
                const result = await checkNaveSaleLine(line, id.trim(), checked);
                if (!result.ok) { setChecked(false); setMessage(result.error); return; }
                if (checked) {
                    setLines(lines.map(item => item.id === line ? { ...item, naveLink: { paymentId: id.trim() } } : item));
                    setLine(""); setChecked(false);
                    setMessage("Pago asociado a " + result.saleNumber + ".");
                } else {
                    setChecked(true);
                    setMessage("Pago aprobado · $" + result.amount.toLocaleString("es-AR") + " · POS " + result.posId);
                }
            }
        } catch { setMessage("Se interrumpió la consulta. Volvé a buscar la venta."); setChecked(false); }
        finally { setBusy(false); }
    }
    return <form onSubmit={e => { e.preventDefault(); void submit(); }}>
        <fieldset disabled={busy} className="grid gap-3">
            <label>Número de venta<Input value={number} required maxLength={128} onChange={e => {
                setNumber(e.target.value); setLines([]); setId(""); setChecked(false); setMessage("");
            }} /></label>
            {lines.length > 0 && <>
                {lines.filter(item => item.naveLink).map(item => <p key={item.id} className="break-all text-sm">
                    Pago asociado · ${item.amount.toLocaleString("es-AR")} · {item.naveLink?.paymentId}
                </p>)}
                <label>Pago MP/QR de la venta<select className="block w-full rounded border bg-background p-2" value={line} onChange={e => {
                    setLine(e.target.value); setChecked(false); setMessage("");
                }}><option value="">Seleccioná un pago</option>{lines.map((item, i) =>
                    <option key={item.id} value={item.id} disabled={!!item.naveLink}>#{i + 1} · ${item.amount.toLocaleString("es-AR")}{item.naveLink && " · Asociado a " + item.naveLink.paymentId}</option>)}</select></label>
                {line && <label>ID del pago de Nave<Input value={id} required maxLength={128} onChange={e => {
                    setId(e.target.value); setChecked(false); setMessage("");
                }} /></label>}
            </>}
            <p role="status" className="break-words text-sm">{message}</p>
            <Button disabled={busy || (!!lines.length && !line)}>{busy ? "Consultando…" : !lines.length ? "Buscar venta" : checked ? "Confirmar asociación" : "Verificar en Nave"}</Button>
        </fieldset>
    </form>;
}

export function NaveDialog({ initialNumber }: { initialNumber?: string }) {
    return <Dialog><DialogTrigger asChild><Button variant="outline">Conciliar pago Nave</Button></DialogTrigger>
        <DialogContent><DialogHeader><DialogTitle>Conciliar QR fijo</DialogTitle>
            <DialogDescription>Buscá la venta de esta sucursal y verificá el pago antes de asociarlo.</DialogDescription>
        </DialogHeader><NaveForm initialNumber={initialNumber} /></DialogContent></Dialog>;
}
