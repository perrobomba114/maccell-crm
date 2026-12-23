"use client";

import { useState } from "react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Loader2, Trash2, Search, Package } from "lucide-react";
import { searchSparePartsAction } from "@/lib/actions/repairs";
import { cn } from "@/lib/utils";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { BarcodeScanner } from "@/components/ui/barcode-scanner";
import { toast } from "sonner";
import { Barcode } from "lucide-react";
import {
    keepScannerOpenOnImplicitDialogChange,
} from "@/lib/repairs/repair-part-scanner";

export interface SparePartItem {
    id: string;
    name: string;
    sku: string;
    price: number;
    stock: number;
}

interface SparePartSelectorProps {
    selectedParts: SparePartItem[];
    onPartsChange: (parts: SparePartItem[]) => void;
    maxParts?: number;
    hidePrice?: boolean;
    technicianLayout?: boolean;
}

type SparePartSearchResult = SparePartItem & {
    pricePos?: number;
};

function normalizeScannedCode(value: string) {
    return value.trim().toUpperCase();
}

function findExactScannedPart(parts: SparePartSearchResult[], code: string) {
    const normalizedCode = normalizeScannedCode(code);
    return parts.find((part) => {
        const normalizedSku = normalizeScannedCode(part.sku);
        return normalizedSku === normalizedCode || normalizedSku.endsWith(normalizedCode);
    });
}

export function SparePartSelector({ selectedParts, onPartsChange, maxParts = 3, hidePrice = false, technicianLayout = false }: SparePartSelectorProps) {
    const [open, setOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [results, setResults] = useState<SparePartSearchResult[]>([]);
    const [showScanner, setShowScanner] = useState(false);

    const handleSearch = async (term: string) => {
        if (term.length < 2) return;
        setLoading(true);
        try {
            const data = await searchSparePartsAction(term);
            setResults(data);
        } catch (e) {
            console.error(e);
            toast.error("Error al buscar repuestos.");
        } finally {
            setLoading(false);
        }
    };

    const handleSelect = (part: SparePartSearchResult) => {
        if (selectedParts.length >= maxParts) {
            toast.error("Ya alcanzaste el máximo de repuestos para esta reparación.");
            return false;
        }
        if (selectedParts.some(p => p.id === part.id)) {
            toast.info(`"${part.name}" ya está asignado a esta reparación.`);
            return false;
        }

        onPartsChange([...selectedParts, {
            id: part.id,
            name: part.name,
            sku: part.sku,
            price: part.price,
            stock: part.stock
        }]);
        setOpen(false);
        return true;
    };

    const handleRemove = (id: string) => {
        onPartsChange(selectedParts.filter(p => p.id !== id));
    };

    const handleScannedPart = (part: SparePartSearchResult): "retry" | "next" | "close" => {
        const added = handleSelect(part);
        if (!added) return "retry";
        toast.success(`Agregado: ${part.name}`);
        return technicianLayout && selectedParts.length + 1 < maxParts ? "next" : "close";
    };

    return (
        <div className={technicianLayout ? "@container/stock space-y-2" : "space-y-3"}>
            {technicianLayout ? <div className="flex items-center gap-2">
                <Package className="size-5 shrink-0 text-emerald-500" />
                <h3 className="text-lg font-bold">Stock del local</h3>
                <span className="ml-auto shrink-0 rounded-lg bg-emerald-500/10 px-2 py-1 text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                    {selectedParts.length} / {maxParts}
                </span>
            </div> : <div className="flex items-center justify-between">
                <Label className="text-sm font-semibold">Repuestos ({selectedParts.length}/{maxParts})</Label>
                {selectedParts.length > 0 && <span className="text-xs text-muted-foreground">{selectedParts.length} seleccionados</span>}
            </div>}

            <div className="flex gap-2">
                <Popover open={open} onOpenChange={setOpen}>
                    <PopoverTrigger asChild>
                        <Button
                            variant="outline"
                            role="combobox"
                            className={cn("min-w-0 flex-1 justify-between h-auto min-h-12 whitespace-normal px-2 py-2 text-base border-input bg-background",
                                technicianLayout && "justify-start rounded-xl border-slate-500/40 px-3 text-left dark:bg-slate-900/70")}
                            disabled={selectedParts.length >= maxParts}
                        >
                            {technicianLayout && <Search className="size-5 shrink-0 text-emerald-500" />}
                            {selectedParts.length >= maxParts ? "Máximo alcanzado" : technicianLayout ? <span>Buscar<span className="hidden @[24rem]/stock:inline"> por nombre o código</span></span> : "Buscar repuesto..."}
                            {!technicianLayout && <Search className="ml-2 h-4 w-4 shrink-0 opacity-50" />}
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-[calc(100vw-3rem)] sm:w-[500px] p-0" align="start">
                        <Command shouldFilter={false}>
                            <Label htmlFor="spare-part-search" className="sr-only">Buscar repuesto</Label>
                            <CommandInput
                                id="spare-part-search"
                                name="spare-part-search"
                                aria-label="Buscar por nombre o SKU"
                                placeholder="Buscar por nombre o SKU..."
                                onValueChange={handleSearch}
                            />
                            <CommandList>
                                <CommandGroup>
                                    {loading && <div className="p-4 text-center text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin inline mr-2" /> Buscando...</div>}
                                    {!loading && results.length === 0 && <CommandEmpty>No se encontraron repuestos.</CommandEmpty>}
                                    {results.map((part) => (
                                        <CommandItem
                                            key={part.id}
                                            value={part.id}
                                            onSelect={() => handleSelect(part)}
                                            className={cn(selectedParts.some(p => p.id === part.id) && "opacity-50")}
                                        >
                                            <div className="flex flex-col w-full gap-1">
                                                <div className="flex justify-between font-medium items-center">
                                                    <span>{part.name}</span>
                                                    {!hidePrice && <span className="text-green-600 font-bold">${part.price.toLocaleString()}</span>}
                                                </div>
                                                <div className="flex justify-between text-xs items-center">
                                                    <span className="font-mono text-muted-foreground">{part.sku}</span>
                                                    <span className={cn(
                                                        "font-bold px-2 py-0.5 rounded text-[10px] uppercase",
                                                        part.stock > 0 ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" : "bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400"
                                                    )}>
                                                        {part.stock > 0 ? "Disponible" : "Sin Stock"}
                                                    </span>
                                                </div>
                                            </div>
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            </CommandList>
                        </Command>
                    </PopoverContent>
                </Popover>

                <Button
                    variant="outline"
                    size="icon"
                    onClick={() => setShowScanner(true)}
                    className={cn("size-12 shrink-0", technicianLayout && "rounded-xl border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300 w-auto px-3")}
                    disabled={technicianLayout && selectedParts.length >= maxParts}
                    title="Escanear código de barras"
                >
                    <Barcode className="size-5" />
                    {technicianLayout && <span className="text-base font-semibold">Escanear</span>}
                </Button>
            </div>

            <Dialog
                open={showScanner}
                onOpenChange={(requestedOpen) => {
                    setShowScanner((currentOpen) => (
                        keepScannerOpenOnImplicitDialogChange(currentOpen, requestedOpen)
                    ));
                }}
            >
                <DialogContent showCloseButton={false} className="sm:max-w-md p-0 max-h-[95dvh] overflow-y-auto">
                    <DialogTitle className="sr-only">Escanear repuesto</DialogTitle>
                    <DialogDescription className="sr-only">Apuntá la cámara al código de barras del repuesto.</DialogDescription>
                    <BarcodeScanner
                        progress={technicianLayout ? { count: selectedParts.length, limit: maxParts, lastPart: selectedParts.at(-1)?.name } : undefined}
                        onResult={async (code, signal) => {
                            try {
                                const data = await searchSparePartsAction(code);
                                if (signal.aborted) return "close";
                                setResults(data);

                                if (data.length === 0) {
                                    toast.error(`No se encontró repuesto con código: ${code}`);
                                    return "retry";
                                } else if (data.length === 1) {
                                    return handleScannedPart(data[0]);
                                } else {
                                    const exactMatch = findExactScannedPart(data, code);
                                    if (exactMatch) {
                                        return handleScannedPart(exactMatch);
                                    } else {
                                        setOpen(true);
                                        toast.info("Múltiples coincidencias, seleccione una.");
                                        return "close";
                                    }
                                }
                            } catch {
                                if (!signal.aborted) toast.error("Error al buscar el repuesto");
                                return "retry";
                            }
                        }}
                        onClose={() => setShowScanner(false)}
                    />
                </DialogContent>
            </Dialog>

            <div className="space-y-2 empty:hidden">
                {selectedParts.map((part) => (
                    <div key={part.id} className="flex items-center justify-between p-2 rounded-md bg-secondary/50 border border-secondary">
                        <div className="flex-1 min-w-0 mr-2">
                            <div className="flex items-center gap-2">
                                <p className="font-medium text-sm truncate">{part.name}</p>
                                <span className={cn(
                                    "text-[10px] font-bold px-1.5 py-0.5 rounded uppercase",
                                    (part.stock && part.stock > 0) ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" : "bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400"
                                )}>
                                    {(part.stock && part.stock > 0) ? "Disp." : "Sin Stock"}
                                </span>
                            </div>
                            <p className="text-xs text-muted-foreground font-mono mt-0.5">
                                {part.sku}
                                {!hidePrice && <> • <span className="text-green-600 font-semibold">${part.price.toLocaleString()}</span></>}
                            </p>
                        </div>
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleRemove(part.id)}
                            className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                        >
                            <Trash2 className="h-4 w-4" />
                        </Button>
                    </div>
                ))}
            </div>
        </div>
    );
}
