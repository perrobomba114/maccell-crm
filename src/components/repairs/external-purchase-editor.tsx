"use client";

import { useId } from "react";
import { Plus, Minus, Trash2, Store, CalendarDays, ChevronDown, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { externalPurchaseSchema, externalPurchasesSchema, type ExternalPurchaseInput } from "@/lib/repairs/external-purchases";
import { formatInTimeZone } from "date-fns-tz";
import { TIMEZONE } from "@/lib/date-utils";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const suppliers = [
    {
        name: "Mobil Rep",
        idle: "border-sky-500/50 bg-sky-500/15 text-sky-900 dark:text-sky-200",
        selected: "border-sky-500 bg-sky-300 text-slate-950",
    },
    {
        name: "VG",
        idle: "border-teal-500/50 bg-teal-500/15 text-teal-900 dark:text-teal-200",
        selected: "border-teal-500 bg-teal-300 text-slate-950",
    },
    {
        name: "Imponik",
        idle: "border-violet-500/50 bg-violet-500/15 text-violet-900 dark:text-violet-200",
        selected: "border-violet-500 bg-violet-300 text-slate-950",
    },
    {
        name: "OTROS",
        idle: "border-amber-500/50 bg-amber-500/15 text-amber-900 dark:text-amber-200",
        selected: "border-amber-500 bg-amber-300 text-slate-950",
    },
];
export type PurchaseDraft = Omit<ExternalPurchaseInput, "quantity"> & { quantity: string; otherSupplier: string };

export function newPurchase(description = ""): PurchaseDraft {
    return {
        requestId: crypto.randomUUID(), description, supplier: "", otherSupplier: "",
        quantity: "1", unitCost: "", receipt: "",
        purchasedAt: formatInTimeZone(new Date(), TIMEZONE, "yyyy-MM-dd"),
    };
}

export function hasPurchaseData(row: PurchaseDraft) {
    return Boolean(row.description.trim() || row.supplier || row.unitCost || row.receipt || row.quantity !== "1");
}

export function readPurchases(rows: PurchaseDraft[], onInvalid?: (index: number) => void) {
    const filled = rows.filter(hasPurchaseData);
    const parsed = externalPurchasesSchema.safeParse(filled.map(row => ({
        ...row, quantity: Number(row.quantity),
        supplier: row.supplier === "OTROS" ? row.otherSupplier : row.supplier,
    })));
    if (parsed.success) return parsed.data;
    const issue = parsed.error.issues[0];
    const message = issue.path[1] === "quantity" ? "Ingresá una cantidad entera entre 1 y 1000." : issue.message;
    const index = Math.max(0, rows.indexOf(filled[Number(issue.path[0])]));
    onInvalid?.(index);
    toast.error(`Compra ${index + 1} · ${message}`);
    return null;
}

const ars = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });
const amountFields = externalPurchaseSchema.pick({ quantity: true, unitCost: true });

function purchaseAmount(row: PurchaseDraft) {
    const result = amountFields.safeParse({ quantity: Number(row.quantity), unitCost: row.unitCost });
    if (!result.success) return null;
    const cents = Math.round(Number(result.data.unitCost) * 100);
    return ars.format(cents * result.data.quantity / 100);
}

export function ExternalPurchaseEditor({ purchases, onChange, disabled, deviceModel, page, onPageChange }: {
    page?: number;
    onPageChange?: (page: number) => void;
    purchases: PurchaseDraft[];
    onChange: (purchases: PurchaseDraft[]) => void;
    disabled: boolean;
    deviceModel?: string;
}) {
    const id = useId();
    const canAdd = purchases.length < 20 && !purchases.some(row => !hasPurchaseData(row));
    const addRow = () => onChange([...purchases, newPurchase()]);
    const moduleName = deviceModel?.trim() && `Módulo ${deviceModel.trim()}`;
    return <fieldset disabled={disabled} className="min-w-0 space-y-3">
        {purchases.map((row, index) => {
            if (page !== undefined && page !== index) return null;
            const prefix = `${id}-${index}`;
            const total = purchaseAmount(row);
            const quickModule = !row.description && moduleName && moduleName.length <= 200 ? moduleName : undefined;
            const quantity = Number(row.quantity);
            function update(patch: Partial<PurchaseDraft>) {
                onChange(purchases.map(item => item === row ? { ...row, ...patch } : item));
            }
            return <section key={row.requestId} className="@container/buy min-w-0 space-y-2 sm:space-y-3 rounded-2xl border border-blue-500/30 bg-blue-50 p-2 sm:p-4 dark:bg-slate-900/80 [&_input]:h-11 [&_input]:min-w-0 [&_input]:rounded-xl [&_input]:border-slate-500/40 [&_input]:bg-background [&_input]:text-base dark:[&_input]:bg-slate-950 [&_label]:mb-1.5 [&_label]:font-semibold [&_label]:leading-snug">
                <header className="flex items-center justify-between gap-2">
                    <h3 className={cn("flex min-w-0 items-center gap-1.5 text-base font-bold leading-tight sm:text-lg",
                        quickModule && purchases.length === 1 && page !== undefined && "max-md:sr-only")}>
                        <Store className="hidden size-5 shrink-0 text-blue-500 dark:text-blue-400 @[25rem]/buy:block" />
                        {page !== undefined && purchases.length > 1 ? (
                            <select aria-label="Compra para editar" className="min-h-10 w-full min-w-0 rounded-lg bg-background px-1 text-sm text-foreground" value={page} onChange={e => onPageChange?.(Number(e.target.value))}>
                                {purchases.map((p, i) => <option key={p.requestId} value={i}>Compra {i + 1} de {purchases.length}</option>)}
                            </select>
                        ) : <>Compra externa {purchases.length > 1 && index + 1}</>}
                    </h3>
                    {quickModule && !canAdd && <Button type="button" variant="ghost"
                        className="h-auto min-h-10 min-w-0 shrink whitespace-normal rounded-lg px-1 text-sm text-blue-700 dark:text-blue-300"
                        onClick={() => update({ description: quickModule })}>
                        <Plus /><span className="min-w-0 [overflow-wrap:anywhere]">{quickModule}</span>
                    </Button>}
                    {page !== undefined && canAdd && <Button type="button" variant="outline" aria-label="Otra compra" onClick={addRow}
                        className="ml-auto h-10 shrink-0 gap-1 rounded-lg border-blue-400/40 bg-blue-400/10 text-blue-700 dark:text-blue-200">
                        <Plus /><span className="hidden @[18rem]/buy:inline">Otra compra</span><span className="@[18rem]/buy:hidden">Otra</span>
                    </Button>}
                    <Button type="button" variant="ghost" className="h-10 shrink-0 rounded-lg text-slate-600 hover:text-red-500 dark:text-slate-300 dark:hover:text-red-300"
                        aria-label={`Quitar compra ${index + 1}`} onClick={() => onChange(purchases.filter(item => item !== row))}>
                        <Trash2 /><span className="hidden @[26rem]/buy:inline">Quitar</span>
                    </Button>
                </header>
                <div>
                    <Label htmlFor={prefix} className="sr-only">Repuesto comprado {purchases.length > 1 && index + 1}</Label>
                    <Input id={prefix} value={row.description} onChange={e => update({ description: e.target.value })} maxLength={200} placeholder="Nombre del repuesto" />
                </div>
                <fieldset className="min-w-0">
                    <legend className="mb-1.5 text-sm font-semibold">Proveedor</legend>
                    <div className="grid grid-cols-2 gap-2 @[25rem]/buy:grid-cols-4">
                        {suppliers.map(({ name, idle, selected: active }) => {
                            const selected = row.supplier === name;
                            return <button key={name} type="button" aria-pressed={selected}
                                className={cn(
                                    "relative flex min-h-11 sm:min-h-13 min-w-0 items-center justify-center rounded-xl border px-1 py-2 text-base font-bold leading-tight transition-colors [overflow-wrap:anywhere] hover:border-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 @[28rem]/buy:text-lg",
                                    selected ? active : idle
                                )}
                                onClick={() => update({ supplier: name })}>
                                {selected && <span className="absolute -top-1.5 right-0 grid size-5 place-items-center rounded-full border border-current bg-slate-950 text-white">
                                    <Check className="size-3" strokeWidth={3} />
                                </span>}
                                <span>{name === "OTROS" ? "Otro" : name}</span>
                            </button>;
                        })}
                    </div>
                </fieldset>
                {row.supplier === "OTROS" && <div>
                    <Label htmlFor={prefix + "-other"}>Nombre del proveedor</Label>
                    <Input id={prefix + "-other"} value={row.otherSupplier} onChange={e => update({ otherSupplier: e.target.value })} maxLength={160} />
                </div>}
                <div className="grid grid-cols-1 items-end gap-1.5 sm:gap-3 @[16rem]/buy:grid-cols-[8.5rem_minmax(0,1fr)] @[28rem]/buy:grid-cols-[8.75rem_minmax(0,1fr)_minmax(0,1fr)]">
                    <div>
                        <Label htmlFor={prefix + "-qty"}>Cantidad</Label>
                        <div className="flex items-center rounded-xl border border-slate-500/40 bg-background dark:bg-slate-950">
                            <button type="button" className="grid size-11 shrink-0 place-items-center rounded-xl hover:bg-blue-500/15 disabled:opacity-35"
                                aria-label="Restar unidad" disabled={quantity <= 1} onClick={() => update({ quantity: String(Math.max(1, quantity - 1)) })}><Minus size={18} /></button>
                            <Input id={prefix + "-qty"} type="number" min="1" max="1000" step="1" inputMode="numeric"
                                className="appearance-none border-0 px-0 text-center font-bold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                value={row.quantity} onChange={e => update({ quantity: e.target.value })} />
                            <button type="button" className="grid size-11 shrink-0 place-items-center rounded-xl hover:bg-blue-500/15 disabled:opacity-35"
                                aria-label="Sumar unidad" disabled={quantity >= 1000} onClick={() => update({ quantity: String(Math.min(1000, quantity + 1)) })}><Plus size={18} /></button>
                        </div>
                    </div>
                    <div>
                        <Label htmlFor={prefix + "-cost"}>Costo unitario<span className="sr-only"> (ARS)</span></Label>
                        <Input id={prefix + "-cost"} inputMode="decimal" value={row.unitCost} aria-invalid={!!row.unitCost && !externalPurchaseSchema.shape.unitCost.safeParse(row.unitCost).success}
                            onChange={e => update({ unitCost: e.target.value })} placeholder="0,00" />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1 @[16rem]/buy:col-span-2 @[28rem]/buy:col-span-1 @[28rem]/buy:block @[28rem]/buy:text-right">
                        <span className="text-sm font-semibold">Total (ARS)</span>
                        <output className="flex min-h-7 sm:min-h-11 items-center text-xl font-bold tabular-nums text-emerald-700 [overflow-wrap:anywhere] dark:text-emerald-300 @[28rem]/buy:justify-end">{total ?? "—"}</output>
                    </div>
                </div>
                <details className="group border-t border-slate-500/30 pt-1">
                    <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300 [&::-webkit-details-marker]:hidden">
                        <CalendarDays className="size-4 shrink-0" />
                        <span>{row.purchasedAt.split("-").reverse().join("/") || "Elegir fecha"} · {row.receipt ? "Comprobante cargado" : "Comprobante opcional"}</span>
                        <ChevronDown className="ml-auto size-4 shrink-0 group-open:rotate-180" />
                    </summary>
                    <div className="mt-2 grid grid-cols-1 gap-3 @[25rem]/buy:grid-cols-[11rem_minmax(0,1fr)]">
                        <div className="min-w-0"><Label htmlFor={prefix + "-date"}>Fecha de compra</Label>
                            <Input id={prefix + "-date"} type="date" value={row.purchasedAt} onChange={e => update({ purchasedAt: e.target.value })} /></div>
                        <div><Label htmlFor={prefix + "-receipt"}>Comprobante / referencia</Label>
                            <Input id={prefix + "-receipt"} value={row.receipt} maxLength={160} onChange={e => update({ receipt: e.target.value })} /></div>
                    </div>
                </details>
            </section>;
        })}
        {canAdd && (page === undefined || purchases.length === 0) && <Button type="button" variant="outline"
            className="h-auto min-h-11 w-full whitespace-normal rounded-xl border-blue-500/30 bg-blue-500/5 py-2 text-base font-semibold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
            onClick={addRow}><Plus />{purchases.length ? "Otra compra" : "Agregar compra externa"}</Button>}
    </fieldset>;
}
