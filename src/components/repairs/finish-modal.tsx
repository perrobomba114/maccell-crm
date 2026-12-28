"use client";

import { PreviousDiagnosis } from "./previous-diagnosis";

import { useEffect, useId, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
    Loader2,
    CheckCircle,
    CheckCircle2,
    X,
    Pause,
    Check,
    MessageCircleMore,
    Search,
    AlertTriangle,
    PackageSearch,
    Droplets,
    Camera,
    MessageSquare,
    Wrench,
    FileText,
    Sparkles,
    Smartphone,
    User
} from "lucide-react";
import { toast } from "sonner";
import { finishRepairAction } from "@/lib/actions/repairs";
import { Checkbox } from "@/components/ui/checkbox";
import { isValidImg, cn } from "@/lib/utils";
import { FinishRepairIntakeCheck } from "./finish-repair-intake-check";
import { FinishRepairEvidence } from "./finish-repair-evidence";
import type { RepairAccessType } from "@/lib/repairs/intake";

import { TrialModuleOption } from "./trial-module-option";
import { AddPartDialog } from "./add-part-dialog";
import { getFinishRepairParts } from "@/actions/repairs/finish-parts";

import { canIdentifyModule, isModulePurchase, isScreenRepair } from "@/lib/repairs/module-supplier";
import { finishPartsDecision } from "@/lib/repairs/finish-parts-policy";
import { REPAIR_STATUS } from "@/lib/repairs/status";
import { materializeRepairImageFiles } from "@/lib/repairs/client-image-files";

type FinishRepairPart = {
    id: string;
    sparePart?: {
        name?: string | null;
    } | null;
};

type FinishRepair = {
    id: string;
    ticketNumber: string;
    deviceBrand: string;
    deviceModel: string;
    diagnosis?: string | null;
    problemDescription?: string | null;
    customer?: {
        name?: string | null;
    } | null;
    isWarranty?: boolean;
    isWet?: boolean | null;
    accessType?: RepairAccessType | null;
    accessCredential?: string | null;
    hasSimCard?: boolean | null;
    hasMemoryCard?: boolean | null;
    deviceImages?: string[] | null;
    parts?: FinishRepairPart[] | null;
};

interface FinishRepairModalProps {
    repair: FinishRepair;
    currentUserId: string;
    isOpen: boolean;
    onClose: () => void;
}

const finishStatuses = [
    {
        id: REPAIR_STATUS.PAUSED, name: "Pausado", icon: Pause,
        bg: "bg-orange-500/15", border: "border-orange-500/40", text: "text-orange-300",
        selected: "bg-orange-300 border-orange-200", activeBg: "bg-orange-700",
        glow: "shadow-[0_0_15px_rgba(249,115,22,0.3)]"
    },
    {
        id: REPAIR_STATUS.OK, name: "Finalizado OK", icon: CheckCircle2,
        bg: "bg-emerald-500/15", border: "border-emerald-500/40", text: "text-emerald-300",
        selected: "bg-emerald-300 border-emerald-200", activeBg: "bg-emerald-700",
        glow: "shadow-[0_0_15px_rgba(16,185,129,0.3)]"
    },
    {
        id: REPAIR_STATUS.NO_REPAIR, name: "No reparado", icon: X,
        bg: "bg-red-500/15", border: "border-red-500/40", text: "text-red-300",
        selected: "bg-red-300 border-red-200", activeBg: "bg-red-700",
        glow: "shadow-[0_0_15px_rgba(239,68,68,0.3)]"
    },
    {
        id: REPAIR_STATUS.DIAGNOSED, name: "Diagnosticado", icon: Search,
        bg: "bg-blue-500/15", border: "border-blue-500/40", text: "text-blue-300",
        selected: "bg-blue-300 border-blue-200", activeBg: "bg-blue-700",
        glow: "shadow-[0_0_15px_rgba(59,130,246,0.3)]"
    },
    {
        id: REPAIR_STATUS.WAITING_CONFIRMATION, name: "Esperando confirmación", icon: MessageCircleMore,
        bg: "bg-amber-500/15", border: "border-amber-500/40", text: "text-amber-300",
        selected: "bg-amber-300 border-amber-200", activeBg: "bg-amber-700",
        glow: "shadow-[0_0_15px_rgba(245,158,11,0.3)]"
    },
    {
        id: REPAIR_STATUS.WAITING_PARTS, name: "Esperando repuestos", icon: PackageSearch,
        bg: "bg-violet-500/15", border: "border-violet-500/40", text: "text-violet-300",
        selected: "bg-violet-300 border-violet-200", activeBg: "bg-violet-700",
        glow: "shadow-[0_0_15px_rgba(139,92,246,0.3)]"
    },
];

export function FinishRepairModal({ isOpen, ...props }: FinishRepairModalProps) {
    // Cada apertura tiene un borrador propio, incluso si se vuelve al mismo ticket.
    return isOpen ? <FinishRepairForm key={props.repair.id} {...props} /> : null;
}

function FinishRepairForm({ repair, currentUserId, onClose }: Omit<FinishRepairModalProps, "isOpen">) {
    const [isLoading, setIsLoading] = useState(false);
    const [isEnhancing, setIsEnhancing] = useState(false);
    const [enhanceError, setEnhanceError] = useState<string | null>(null);
    const [statusId, setStatusId] = useState<string>("");
    const [diagnosis, setDiagnosis] = useState("");
    const warrantyInputId = useId();
    const [rejectWarranty, setRejectWarranty] = useState(false);
    const [warrantyReason, setWarrantyReason] = useState("");
    const canRejectWarranty = repair.isWarranty && Number(statusId) !== REPAIR_STATUS.PAUSED;
    const [isWet, setIsWet] = useState<boolean>(!!repair.isWet);
    const [hasSimCard, setHasSimCard] = useState<boolean>(!!repair.hasSimCard);
    const [hasMemoryCard, setHasMemoryCard] = useState<boolean>(!!repair.hasMemoryCard);
    const [preparingImages, setPreparingImages] = useState(false);
    const [newImages, setNewImages] = useState<File[]>([]);
    const [withoutParts, setWithoutParts] = useState(false);
    const [partsToReturn, setPartsToReturn] = useState<Set<string>>(new Set());
    const [aiReview, setAiReview] = useState<"original" | "applied">();
    const [showAiWarning, setShowAiWarning] = useState(false);

    const pendingPurchase = useRef<string | undefined>(undefined);
    const [suggestion, setSuggestion] = useState<string>();
    const [initialModule, setInitialModule] = useState<string>();
    const [showAddPart, setShowAddPart] = useState(false);
    const [boughtModule, setBoughtModule] = useState(false);
    const [moduleSource, setModuleSource] = useState("");
    const [partsRevision, setPartsRevision] = useState(0);
    const [partsState, setPartsState] = useState<Awaited<ReturnType<typeof getFinishRepairParts>> | null>(null);
    const [partsError, setPartsError] = useState(false);
    useEffect(() => {
        let active = true;
        setPartsState(null);
        setWithoutParts(false);
        setPartsError(false);
        const timer = window.setTimeout(() => {
            if (active) setPartsError(true);
        }, 15000);
        getFinishRepairParts(repair.id).then(result => {
            if (!active) return;
            setPartsError(false);
            setPartsState(result);
            const saved = pendingPurchase.current && result.externalPurchases.find(p => p.requestId === pendingPurchase.current);
            pendingPurchase.current = undefined;
            setModuleSource(previous => {
                if (saved && isModulePurchase(saved.description, repair.deviceModel, repair.deviceBrand)) return saved.id;
                return ["none", "customer", "local", "test"].includes(previous) ||
                    result.externalPurchases.some(p => p.id === previous && p.supplier.trim() &&
                        (isModulePurchase(p.description, repair.deviceModel, repair.deviceBrand) || canIdentifyModule(p.description))) ? previous : "";
            });
            setPartsToReturn(previous => new Set(result.parts.filter(part => previous.has(part.id)).map(part => part.id)));
        }).catch(() => { if (active) setPartsError(true); })
            .finally(() => window.clearTimeout(timer));
        return () => {
            active = false;
            window.clearTimeout(timer);
        };
    }, [repair.id, partsRevision, repair.deviceModel, repair.deviceBrand]);
    const assignedParts = partsState?.parts ?? repair.parts ?? [];

    const usesLocalPart = Number(statusId) !== REPAIR_STATUS.NO_REPAIR && assignedParts.some(part => !partsToReturn.has(part.id));
    const completed = Number(statusId) === REPAIR_STATUS.OK;
    const showSource = completed || boughtModule || moduleSource === "test";
    const candidates = partsState?.externalPurchases.filter(part => part.supplier.trim() &&
        (isModulePurchase(part.description, repair.deviceModel, repair.deviceBrand) || canIdentifyModule(part.description))) ?? [];
    const missingSource = completed && !moduleSource;
    const hasParts = (showSource && (moduleSource === "customer" || moduleSource === "test")) || usesLocalPart || (partsState?.externalPurchases.length ?? 0) > 0;

    const { checkParts, partsRequired, missingParts } = finishPartsDecision(Number(statusId), hasParts, withoutParts);

    const images = (repair.deviceImages || []).filter(isValidImg);

    const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const input = e.currentTarget;
        if (!input.files || input.files.length === 0) return;
        const selected = Array.from(input.files);
        setPreparingImages(true);
        const prepared = await materializeRepairImageFiles(selected, newImages.length);
        setPreparingImages(false);
        input.value = "";
        if (!prepared.ok) {
            toast.error(prepared.error);
            return;
        }
        setNewImages(prev => {
            if (prev.length + prepared.files.length > 3) {
                toast.error("Máximo 3 imágenes.");
                return prev;
            }
            return [...prev, ...prepared.files];
        });
    };

    const togglePartReturn = (partId: string) => {
        setWithoutParts(false);
        setPartsToReturn(prev => {
            const next = new Set(prev);
            if (next.has(partId)) next.delete(partId);
            else next.add(partId);
            return next;
        });
    };

    const enhanceDiagnosis = async () => {
        const trimmed = diagnosis.trim();
        if (!trimmed) return toast.error("Escribí el informe técnico antes de mejorarlo.");
        if (trimmed.length < 5) return toast.error("El informe es demasiado corto para mejorar.");

        setIsEnhancing(true);
        setEnhanceError(null);
        try {
            const res = await fetch("/api/cerebro/enhance-diagnosis", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ diagnosis: trimmed }),
            });
            const data = await res.json();
            if (!res.ok) {
                if (data.modelUnavailable) {
                    setEnhanceError(data.error);
                } else {
                    toast.error(data.error || "Error al mejorar el diagnóstico.");
                }
                return;
            }
            if (data.preservedOriginal || !data.improved?.trim() || data.improved.trim() === trimmed) {
                setAiReview("original");
                setEnhanceError(data.preservedOriginal
                    ? "La IA propuso información no respaldada por tu informe. Conservamos el original; podés precisar el texto e intentar nuevamente."
                    : "La IA no propuso cambios al informe. Se conservó el texto original.");
                return;
            }
            setSuggestion(data.improved);
            document.getElementById("diagnosis")?.scrollIntoView({ block: "center" });
        } catch {
            toast.error("Error de conexión al mejorar el diagnóstico.");
        } finally {
            setIsEnhancing(false);
        }
    };

    const submitRepair = async (forceNoAi: boolean = false) => {
        if (preparingImages || isLoading) return;
        if (!statusId) return toast.error("Selecciona un estado de cierre.");
        if (!diagnosis.trim()) return toast.error("El informe técnico es obligatorio.");

        if (canRejectWarranty && rejectWarranty && !warrantyReason.trim()) return toast.error("Indicá por qué la falla queda fuera de garantía.");
        if (!partsState) return toast.error("No se pudieron verificar los repuestos. Reintentá la carga.");
        if (missingSource) return toast.error("Indicá si reemplazaste el módulo.");
        if (missingParts) return toast.error("Asigná un repuesto o destildá «Requiere repuestos».");
        // 🧠 ADVERTENCIA: ¿Confirmar sin IA? (Se activa para cualquier estado excepto PAUSADO)
        if (!aiReview && !forceNoAi && diagnosis.length > 2 && [5, 6, 7, 8, 9].includes(parseInt(statusId))) {
            setShowAiWarning(true);
            return;
        }

        setIsLoading(true);
        try {
            const formData = new FormData();
            formData.append("repairId", repair.id);
            formData.append("technicianId", currentUserId);
            formData.append("statusId", statusId);
            formData.append("diagnosis", diagnosis);
            if (canRejectWarranty && rejectWarranty) {
                formData.set("rejectWarranty", "true");
                formData.set("warrantyReason", warrantyReason.trim());
            }
            formData.append("boughtModule", String(boughtModule));
            if (showSource && moduleSource) formData.set("moduleSource", moduleSource);
            formData.append("partsRequired", String(partsRequired));
            formData.append("isWet", isWet.toString());
            formData.append("hasSimCard", hasSimCard.toString());
            formData.append("hasMemoryCard", hasMemoryCard.toString());
            formData.append("returnPartIds", JSON.stringify(Array.from(partsToReturn)));
            newImages.forEach(f => formData.append("images", f));

            const result = await finishRepairAction(formData);
            if (result.success) {
                toast.success("Reparación finalizada con éxito.");
                onClose();
            } else {
                toast.error(result.error);
                if (result.refreshParts) {
                    setPartsState(null);
                    setPartsRevision(value => value + 1);
                }
                if (result.missingModuleSupplier && !candidates.length) {
                    setInitialModule(`Módulo ${repair.deviceModel}`);
                    setShowAddPart(true);
                }
            }
        } catch (error) {
            console.error("Error submitting finish repair:", error);
            toast.error("No se pudo enviar el cierre con las fotos. Verificá tu conexión o intentá con menos peso por foto.");
        } finally {
            setIsLoading(false);
        }
    };

    const activeStatus = finishStatuses.find(s => s.id.toString() === statusId);

    // Reutilizar la ventana de repuestos sin apilar diálogos ni perder el borrador del cierre.
    if (showAddPart) {
        return <AddPartDialog isOpen repair={repair} currentUserId={currentUserId} initialModule={initialModule}
            onClose={() => setShowAddPart(false)}
            onSaved={requestId => {
                pendingPurchase.current = requestId;
                setPartsState(null);
                setPartsRevision(value => value + 1);
            }} />;
    }

    return (
        <>
            <Dialog open onOpenChange={(open) => { if (!open && !preparingImages && !isLoading) onClose(); }}>
                <DialogContent translate="no" className="grid-cols-1 max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-0 border border-slate-800/90 bg-slate-950 shadow-2xl rounded-2xl sm:max-w-[min(1080px,calc(100vw-2rem))] custom-scrollbar">

                    {/* Header: Dark Glassmorphic with dynamic status glow */}
                    <DialogHeader className={cn(
                        "p-5 sm:p-6 border-b border-slate-800 relative overflow-hidden transition-all duration-300",
                        activeStatus
                            ? "bg-gradient-to-b from-slate-900 via-slate-900/90 to-slate-950"
                            : "bg-gradient-to-b from-slate-900/90 via-slate-900/60 to-slate-950"
                    )}>
                        <div className="absolute top-0 right-0 w-64 h-64 bg-white/[0.02] rounded-full blur-3xl pointer-events-none" />
                        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left">
                            <div className="flex items-center gap-3">
                                <div className={cn(
                                    "w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 transition-all",
                                    activeStatus
                                        ? `${activeStatus.bg} ${activeStatus.border} ${activeStatus.text} ${activeStatus.glow}`
                                        : "bg-slate-800 border-slate-700 text-slate-300"
                                )}>
                                    {activeStatus ? (
                                        <activeStatus.icon className="w-5 h-5" />
                                    ) : (
                                        <Wrench className="w-5 h-5" />
                                    )}
                                </div>
                                <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest bg-slate-800 text-slate-300 border border-slate-700">
                                            Cierre de Trabajo
                                        </span>
                                        {activeStatus && (
                                            <span className={cn(
                                                "inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider border animate-in fade-in",
                                                activeStatus.bg, activeStatus.border, activeStatus.text
                                            )}>
                                                {activeStatus.name}
                                            </span>
                                        )}
                                    </div>
                                    <DialogTitle className="text-xl sm:text-2xl font-black italic tracking-tight text-white uppercase mt-0.5">
                                        Ticket #{repair.ticketNumber}
                                    </DialogTitle>
                                    <DialogDescription className="sr-only">
                                        Formulario de finalización técnica y diagnóstico de reparación.
                                    </DialogDescription>
                                </div>
                            </div>

                            {/* Device & Client Pills in Header */}
                            <div className="flex items-center gap-2 flex-wrap sm:justify-end">
                                <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 px-3 py-1.5 rounded-xl text-xs">
                                    <Smartphone className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                    <span className="font-bold text-white uppercase italic truncate max-w-[160px]">
                                        {repair.deviceBrand} {repair.deviceModel}
                                    </span>
                                </div>
                                <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 px-3 py-1.5 rounded-xl text-xs">
                                    <User className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                    <span className="font-bold text-emerald-300 uppercase truncate max-w-[140px]">
                                        {repair.customer?.name || "Cliente S/N"}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </DialogHeader>

                    {/* Content Grid */}
                    <div className="p-4 sm:p-6 space-y-4">
                        
                        <fieldset className="@container/status min-w-0">
                            <legend className="mb-3 text-lg font-bold text-slate-100">Estado de la reparación</legend>
                            <div className="grid grid-cols-2 gap-2 @[52rem]/status:grid-cols-3 @[32rem]/status:gap-3">
                                {finishStatuses.map((s) => {
                                    const isSelected = statusId === s.id.toString();
                                    const Icon = s.icon;
                                    return (
                                        <button
                                            key={s.id}
                                            aria-pressed={isSelected}
                                            disabled={isLoading}
                                            type="button"
                                            onClick={() => {
                                                if (isSelected) return;
                                                if (statusId) setWithoutParts(false);
                                                setStatusId(String(s.id));
                                                setModuleSource("");
                                                setBoughtModule(false);
                                            }}
                                            className={cn(
                                                "relative flex min-h-20 min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl border px-1 py-2 text-center text-[15px] font-bold leading-tight transition-colors select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60",
                                                "@[19rem]/status:text-base @[32rem]/status:min-h-16 @[32rem]/status:flex-row @[32rem]/status:justify-start @[32rem]/status:gap-3 @[32rem]/status:px-3 @[32rem]/status:text-left @[61rem]/status:text-lg",
                                                isSelected ? `${s.selected} text-slate-950` : `${s.bg} ${s.border} ${s.text} enabled:hover:border-current`
                                            )}
                                        >
                                            <span className={cn("grid size-8 shrink-0 place-items-center rounded-xl @[32rem]/status:size-10",
                                                isSelected ? "bg-slate-950/10" : s.bg)}>
                                                <Icon className="size-5 @[32rem]/status:size-6" />
                                            </span>
                                            <span className="min-w-0 [overflow-wrap:anywhere]">{s.name}</span>
                                            <span className={cn("absolute top-2 right-2 grid size-4 shrink-0 place-items-center rounded-full border @[32rem]/status:static @[32rem]/status:ml-auto @[32rem]/status:size-5",
                                                isSelected ? "border-slate-950 bg-slate-950 text-white" : "border-current opacity-50")}>
                                                {isSelected && <Check className="size-3.5" strokeWidth={3} />}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </fieldset>

                        {repair.isWarranty && (
                            <div className="space-y-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-slate-100">
                                <label htmlFor={warrantyInputId} className="flex items-center gap-2 text-sm font-semibold">
                                    <input id={warrantyInputId} type="checkbox" disabled={!canRejectWarranty} checked={canRejectWarranty && rejectWarranty} onChange={event => setRejectWarranty(event.target.checked)} />
                                    Esto no es garantía
                                </label>
                                {!canRejectWarranty && <p className="text-xs text-slate-300">La garantía se evalúa al cerrar el trabajo.</p>}
                                {canRejectWarranty && rejectWarranty && (
                                    <label htmlFor={`${warrantyInputId}-reason`} className="block space-y-2 text-sm">
                                        <span>¿Por qué la falla queda fuera de la garantía del trabajo anterior?</span>
                                        <Textarea id={`${warrantyInputId}-reason`} required value={warrantyReason} onChange={event => setWarrantyReason(event.target.value)} />
                                    </label>
                                )}
                            </div>
                        )}

                        {/* 2. Dual Column Layout: Left (Intake + Seller Report) / Right (Technical Report + Controls) */}
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                            
                            {/* Left Column (5 cols): Intake Reception & Seller Diagnosis */}
                            <div className="lg:col-span-5 space-y-3">
                                
                                {/* Seller Diagnosis / Problem Description */}
                                <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3.5 space-y-1.5 shadow-inner">
                                    <div className="flex items-center gap-2 text-slate-400">
                                        <MessageSquare className="w-3.5 h-3.5 text-amber-400" />
                                        <span className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">
                                            Diagnóstico del Vendedor / Falla
                                        </span>
                                    </div>
                                    <p className="text-xs font-semibold text-slate-300 italic leading-relaxed pl-3 border-l-2 border-amber-500/40">
                                        {repair.problemDescription || "Sin descripción de falla registrada."}
                                    </p>
                                </div>

                                <PreviousDiagnosis diagnosis={repair.diagnosis} />

                                {/* Verified Reception (PIN, Pattern, SIM, Memory) */}
                                <FinishRepairIntakeCheck
                                    accessType={repair.accessType}
                                    accessCredential={repair.accessCredential}
                                    hasSimCard={hasSimCard}
                                    hasMemoryCard={hasMemoryCard}
                                    onSimCardChange={setHasSimCard}
                                    onMemoryCardChange={setHasMemoryCard}
                                />
                            </div>

                            {/* Right Column (7 cols): Technical Report & Final Controls */}
                            <div className="min-w-0 lg:col-span-7 space-y-3">
                                
                                {/* Technical Diagnosis Textarea */}
                                <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3.5 space-y-2 shadow-inner">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2 text-slate-300">
                                            <FileText className="w-3.5 h-3.5 text-emerald-400" />
                                            <Label htmlFor="diagnosis" className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-300">
                                                Informe Técnico / Trabajo Realizado
                                            </Label>
                                        </div>
                                        {aiReview === "applied" && (
                                            <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-violet-400 bg-violet-500/10 px-2 py-0.5 rounded-full border border-violet-500/30">
                                                <Sparkles className="w-2.5 h-2.5" /> IA Optimizada
                                            </span>
                                        )}
                                    </div>

                                    <Textarea
                                        id="diagnosis"
                                        value={diagnosis}
                                        disabled={isEnhancing || isLoading}
                                        onChange={(e) => {
                                            setDiagnosis(e.target.value);
                                            setSuggestion(undefined);
                                            setAiReview(undefined);
                                            setEnhanceError(null);
                                        }}
                                        placeholder="Detalla el trabajo realizado, cambios de componentes, pruebas de funcionamiento..."
                                        className="h-28 min-h-[110px] resize-none rounded-xl border border-slate-800 bg-slate-950 p-3 text-base font-medium text-white transition-all placeholder:text-slate-400 focus:border-emerald-500/80 focus:ring-1 focus:ring-emerald-500/30"
                                    />

                                    {suggestion && <div role="status" className="space-y-3 rounded-xl border border-violet-500/50 bg-violet-950/30 p-3">
                                        <p className="font-semibold text-violet-200">Corrección sugerida</p>
                                        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{suggestion}</p>
                                        <div className="flex flex-wrap gap-2">
                                            <Button type="button" onClick={() => { setDiagnosis(suggestion); setAiReview("applied"); setSuggestion(undefined); }}>Aplicar</Button>
                                            <Button type="button" variant="outline" onClick={() => { setSuggestion(undefined); setAiReview("original"); }}>Usar original</Button>
                                        </div>
                                    </div>}
                                    {enhanceError && (
                                        <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-950/40 border border-amber-700/50 text-amber-300 text-[10px] font-bold leading-relaxed">
                                            <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                                            <span>{enhanceError}</span>
                                        </div>
                                    )}
                                </div>

                                {/* Control Final: Humidity Check & Photo Evidence Row */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    
                                    {/* Water Damage Check */}
                                    <div
                                        className={cn(
                                            "flex min-h-12 cursor-pointer items-center justify-between rounded-xl border px-3 py-2 transition-all",
                                            isWet
                                                ? "border-blue-400 bg-blue-600/20 text-blue-100 shadow-[0_0_15px_rgba(37,99,235,0.2)]"
                                                : "border-slate-800 bg-slate-900/80 hover:border-slate-700 text-slate-300"
                                        )}
                                        onClick={() => setIsWet(!isWet)}
                                    >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <div className={cn(
                                                "w-7 h-7 rounded-lg flex items-center justify-center shrink-0",
                                                isWet ? "bg-blue-500 text-white" : "bg-slate-800 text-blue-400"
                                            )}>
                                                <Droplets size={14} />
                                            </div>
                                            <div className="min-w-0">
                                                <span className="text-[10px] font-black uppercase tracking-wider block">
                                                    Humedad
                                                </span>
                                                <span className="text-[9px] font-bold text-slate-500 block truncate">
                                                    Rastros de líquido
                                                </span>
                                            </div>
                                        </div>
                                        <Checkbox
                                            checked={isWet}
                                            onCheckedChange={(checked) => setIsWet(!!checked)}
                                            className={cn("h-4 w-4 rounded", isWet ? "border-blue-400 bg-blue-500" : "border-slate-700")}
                                        />
                                    </div>

                                    {/* Evidence Photos */}
                                    <div className="flex min-h-12 items-center justify-between gap-2 overflow-hidden rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2">
                                        <div className="flex items-center gap-2 shrink-0">
                                            <Camera size={14} className="text-cyan-400" />
                                            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                                                Evidencia
                                            </span>
                                        </div>
                                        <FinishRepairEvidence
                                            images={images}
                                            newImages={newImages}
                                            busy={preparingImages || isLoading}
                                            onImageChange={handleImageChange}
                                            onRemoveNewImage={(index) => setNewImages((current) => current.filter((_, imageIndex) => imageIndex !== index))}
                                        />
                                    </div>
                                </div>

                                <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-3 [overflow-wrap:anywhere]">
                                    {partsState && (completed || (boughtModule && candidates.length > 0)) && (
                                        <div className="space-y-1 text-sm text-slate-200">
                                            <fieldset disabled={isLoading || preparingImages || isEnhancing} className="min-w-0">
                                                <legend className="mb-2 text-lg font-bold">{completed ? "¿Reemplazaste el módulo?" : "Compra del módulo"}</legend>
                                                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-2">
                                                    {[
                                                        ...(completed ? [
                                                            ["none", "No lo reemplacé"], ["test", "Solo usé un módulo de prueba"], ["local", "Sí, del local"],
                                                            ["customer", "Lo trajo el cliente"], ["add-purchase", "Compra externa"],
                                                        ] : [["", "Verificar automáticamente"]]),
                                                        ...candidates.map(p => [p.id, p.description + " · " + p.supplier]),
                                                    ].map(([value, label]) => (
                                                        <button type="button" key={value} aria-pressed={value === moduleSource}
                                                            className={cn("flex min-h-14 min-w-0 items-center justify-center gap-2 rounded-xl border px-3 py-3 text-center text-base font-bold leading-snug [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-white",
                                                                value === moduleSource ? "border-emerald-400 bg-emerald-900 text-emerald-50" : "border-slate-600 bg-slate-950 hover:bg-slate-800")}
                                                            onClick={() => {
                                                                if (value === "add-purchase") {
                                                                    setInitialModule(`Módulo ${repair.deviceModel}`);
                                                                    setShowAddPart(true);
                                                                    return;
                                                                }
                                                                if (value !== "none") setWithoutParts(false);
                                                                setModuleSource(value);
                                                            }}>
                                                            {value === moduleSource && <CheckCircle2 className="size-5 shrink-0" />}
                                                            <span className="min-w-0">{label}</span>
                                                        </button>
                                                    ))}
                                                </div>
                                            </fieldset>
                                            {moduleSource === "none" && isScreenRepair(repair.problemDescription ?? "", diagnosis) &&
                                                <p className="text-xs text-amber-300">El texto menciona un cambio. Si solo era una recomendación, podés continuar sin reemplazo.</p>}
                                            {moduleSource === "test" && <p className="text-xs text-slate-300">Uso temporal sin SKU, proveedor ni descuento de stock.</p>}
                                            {moduleSource === "customer" && <p className="text-xs text-slate-400">Queda registrado sin compra ni consumo del local.</p>}
                                        </div>
                                    )}
                                    {partsState && statusId && checkParts && !completed && !boughtModule && (
                                        <TrialModuleOption checked={moduleSource === "test"} disabled={isLoading || preparingImages}
                                            onChange={checked => setModuleSource(checked ? "test" : "")} />
                                    )}
                                    {checkParts ? (
                                        <label className="flex items-center gap-2 text-sm font-bold text-slate-200">
                                            <Checkbox
                                                checked={partsRequired}
                                                disabled={!partsState || hasParts || isLoading || preparingImages}
                                                onCheckedChange={value => setWithoutParts(value === false)}
                                            />
                                            <span>Requiere repuestos</span>
                                        </label>
                                    ) : <p className="text-sm font-bold text-slate-200">Repuestos</p>}
                                    {partsState && missingParts && (
                                        <p className="text-xs text-amber-300">
                                            Asigná un repuesto. Si el trabajo no lleva repuestos, destildá la casilla para cerrar.
                                        </p>
                                    )}
                                    {(Number(statusId) === REPAIR_STATUS.DIAGNOSED || Number(statusId) === REPAIR_STATUS.NO_REPAIR) && <label className="flex items-center gap-2 text-sm">
                                        <Checkbox checked={boughtModule} onCheckedChange={value => { setBoughtModule(value === true); setModuleSource(""); }} disabled={isLoading} />
                                        <span>Compré un módulo aunque el equipo sigue fallando</span>
                                    </label>}
                                    {partsState ? <ul className="text-xs text-slate-300 space-y-1">
                                        {partsState.trialModule && <li>Módulo de prueba registrado · Uso temporal</li>}
                                        {assignedParts.map(part => <li key={part.id}>Local: {part.sparePart?.name}</li>)}
                                        {partsState.externalPurchases.map(part => <li key={part.id}>Externo: {part.description} · {part.supplier}
                                            {part.supplier.trim() && isModulePurchase(part.description, repair.deviceModel, repair.deviceBrand) && (
                                                <span className="ml-2 inline-flex items-center gap-1 text-emerald-300"><CheckCircle2 className="size-3" />Módulo registrado</span>
                                            )}
                                        </li>)}
                                        {assignedParts.length + partsState.externalPurchases.length === 0 && !partsState.trialModule && moduleSource !== "test" && <li>Sin repuestos asignados.</li>}
                                    </ul> : <p className="text-xs text-amber-300">{partsError ? "No se pudieron cargar los repuestos." : "Verificando repuestos…"}</p>}
                                    {partsError && <Button type="button" variant="outline" onClick={() => setPartsRevision(value => value + 1)}>Reintentar</Button>}
                                    <Button type="button" variant="outline" disabled={isLoading || isEnhancing || preparingImages} className="h-auto min-h-12 w-full whitespace-normal py-2 text-base" onClick={() => { setInitialModule(undefined); setShowAddPart(true); }}>Agregar repuestos</Button>
                                </div>

                                {/* Spare Parts Return Checklist (if parts are assigned) */}
                                {assignedParts.length > 0 && (
                                    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-1.5">
                                        <span className="text-[9px] font-black uppercase tracking-widest text-slate-500 block">
                                            Devolución de Repuestos
                                        </span>
                                        <div className="flex items-center gap-2 overflow-x-auto custom-scrollbar pb-1">
                                            {assignedParts.map((part) => {
                                                const isReturned = partsToReturn.has(part.id) || statusId === "6";
                                                return (
                                                    <label
                                                        key={part.id}
                                                        className={cn(
                                                            "flex shrink-0 cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors",
                                                            isReturned
                                                                ? "border-amber-500/50 bg-amber-500/10 text-amber-300"
                                                                : "border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700"
                                                        )}
                                                    >
                                                        <Checkbox
                                                            checked={isReturned}
                                                            onCheckedChange={() => togglePartReturn(part.id)}
                                                            disabled={statusId === "6"}
                                                            className="h-3.5 w-3.5"
                                                        />
                                                        <span className="max-w-36 truncate text-[10px] font-bold uppercase">
                                                            {part.sparePart?.name || "Repuesto"}
                                                        </span>
                                                    </label>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Footer */}
                    <DialogFooter className="p-4 sm:p-5 bg-slate-950 border-t border-slate-800/80 flex flex-col sm:flex-row gap-2.5">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={onClose}
                            disabled={isLoading || preparingImages}
                            className="h-11 border-2 border-slate-800 hover:bg-slate-900 text-slate-400 hover:text-white font-black uppercase tracking-wider rounded-xl text-xs transition-all"
                        >
                            Descartar
                        </Button>

                        <div className="flex flex-1 flex-col gap-2 sm:flex-row">
                            <Button
                                type="button"
                                onClick={enhanceDiagnosis}
                                disabled={isEnhancing || isLoading || !!suggestion || !diagnosis.trim()}
                                className="sm:flex-1 h-11 border border-violet-500/40 bg-violet-600/20 hover:bg-violet-600/30 text-violet-300 font-black uppercase tracking-wider rounded-xl text-xs transition-all disabled:opacity-40 flex items-center justify-center gap-2"
                            >
                                {isEnhancing ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                    <Sparkles className="h-4 w-4 text-violet-400" />
                                )}
                                <span>Mejorar con IA</span>
                            </Button>

                            <Button
                                type="button"
                                onClick={() => submitRepair()}
                                disabled={isLoading || preparingImages || isEnhancing || !!suggestion || !statusId || !partsState || missingParts || missingSource}
                                className={cn(
                                    "sm:flex-1 h-11 font-black uppercase tracking-wider rounded-xl text-xs transition-all active:scale-95 flex items-center justify-center gap-2",
                                    activeStatus
                                        ? `${activeStatus.activeBg} text-white hover:brightness-110 ${activeStatus.glow}`
                                        : "bg-slate-800 text-slate-500 cursor-not-allowed"
                                )}
                            >
                                {isLoading ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                    <>
                                        <CheckCircle className="h-4 w-4" />
                                        <span>{preparingImages ? "Preparando fotos…" : partsState && statusId && !partsRequired && checkParts ? "Cerrar sin repuestos" : "Confirmar cierre"}</span>
                                    </>
                                )}
                            </Button>
                        </div>
                    </DialogFooter>

                    <Dialog open={showAiWarning} onOpenChange={setShowAiWarning}>
                        <DialogContent translate="no" showCloseButton={false} className="max-h-[90dvh] overflow-y-auto sm:max-w-sm bg-slate-900 border-2 border-violet-500/50 rounded-2xl p-4 sm:p-6 flex flex-col items-center text-center">
                            <div className="p-3.5 rounded-full bg-violet-500/10 border border-violet-500/30">
                                <Sparkles size={28} className="text-violet-400" />
                            </div>
                            <div className="space-y-1.5">
                                <DialogTitle className="text-base font-black text-white uppercase tracking-tight italic">
                                    ¿Informe sin mejorar?
                                </DialogTitle>
                                <DialogDescription className="text-xs font-medium text-slate-400 leading-relaxed">
                                    ¿Estás seguro de que no querés mejorar el informe con IA antes de guardar?
                                </DialogDescription>
                            </div>
                            <div className="grid grid-cols-1 gap-2.5 w-full pt-1">
                                <Button
                                    type="button"
                                    onClick={() => {
                                        setShowAiWarning(false);
                                        enhanceDiagnosis();
                                    }}
                                    className="h-11 bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-500 hover:to-purple-500 text-white font-black uppercase tracking-wider rounded-xl text-xs shadow-lg transition-all"
                                >
                                    <Sparkles size={14} className="mr-1.5" /> Mejorar con Cerebro IA
                                </Button>
                                <div className="flex flex-wrap gap-2">
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        onClick={() => setShowAiWarning(false)}
                                        className="flex-1 h-10 text-slate-400 hover:text-white font-black uppercase tracking-wider rounded-xl text-[10px]"
                                    >
                                        Cancelar
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={() => {
                                            setShowAiWarning(false);
                                            submitRepair(true);
                                        }}
                                        className="flex-1 h-10 border border-slate-800 hover:border-slate-700 text-slate-400 hover:text-white font-black uppercase tracking-wider rounded-xl text-[10px]"
                                    >
                                        Confirmar igual
                                    </Button>
                                </div>
                            </div>
                        </DialogContent>
                    </Dialog>

                </DialogContent>
            </Dialog>

            <style jsx global>{`
                .custom-scrollbar::-webkit-scrollbar {
                    width: 6px;
                    height: 6px;
                }
                .custom-scrollbar::-webkit-scrollbar-track {
                    background: transparent;
                }
                .custom-scrollbar::-webkit-scrollbar-thumb {
                    background: rgba(255, 255, 255, 0.08);
                    border-radius: 10px;
                }
                .custom-scrollbar::-webkit-scrollbar-thumb:hover {
                    background: rgba(255, 255, 255, 0.15);
                }
            `}</style>
        </>
    );
}
