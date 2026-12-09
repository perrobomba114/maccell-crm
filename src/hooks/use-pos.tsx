"use client";

import { ACTIVE_ISSUER } from "@/lib/afip-utils";
import React, { useState, useEffect, useRef } from "react";
import { openNaveTicket } from "@/actions/pos/nave";
import { getCartAvailability } from "@/actions/pos/search";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2 } from "lucide-react";
import { searchProductsForPos, searchRepairsForPos, processPosSale, type PosProduct, type PosRepair } from "@/lib/actions/pos";
import { getOpenShift, openRegister, closeRegister, getShiftSummary, registerExpense, type CashShiftResult, type ShiftSummary } from "@/lib/actions/cash-register";
import { getAllBranches } from "@/actions/branch-actions";
import { createStockTransfer, getPendingTransfers, respondToTransfer } from "@/actions/transfer-actions";
import { getBestSellingProducts } from "@/actions/analytics-actions";
import { printSaleTicket, printCashShiftClosureTicket, printInvoiceTicket, printWarrantyTicket, printWetReport } from "@/lib/print-utils";
import { type InvoiceData } from "@/components/pos/invoice-modal";

export type CartItem = {
    uniqueId: string;
    type: "PRODUCT" | "REPAIR";
    id: string;
    name: string;
    details?: string;
    price: number;
    quantity: number;
    maxStock?: number;
    originalPrice?: number;
    priceChangeReason?: string;
    isWet?: boolean;
};

export type PosBranchData = {
    id: string;
    name: string;
    address?: string | null;
    phone?: string | null;
    ticketPrefix?: string;
};

type PendingTransfer = {
    id: string;
    quantity: number;
    notes?: string | null;
    product: { name: string };
    sourceBranch?: { name: string } | null;
    createdBy?: { name: string } | null;
};

type PosSaleResult = Awaited<ReturnType<typeof processPosSale>>;

export function usePos(vendorId: string, branchId: string, branchData: PosBranchData) {
    const [cart, setCart] = useState<CartItem[]>([]);
    const [cashShift, setCashShift] = useState<CashShiftResult | null>(null);
    const [isLoadingShift, setIsLoadingShift] = useState(true);
    const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
    const [modalAction, setModalAction] = useState<"OPEN" | "CLOSE">("OPEN");
    const [amountInput, setAmountInput] = useState("");
    const [shiftSummary, setShiftSummary] = useState<ShiftSummary | null>(null);

    // Search States
    const [searchQuery, setSearchQuery] = useState("");
    const [products, setProducts] = useState<PosProduct[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [repairQuery, setRepairQuery] = useState("");
    const [repairs, setRepairs] = useState<PosRepair[]>([]);
    const [isSearchingRepairs, setIsSearchingRepairs] = useState(false);
    const [bestSellers, setBestSellers] = useState<PosProduct[]>([]);

    // Modals & Forms
    const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
    const [expenseAmount, setExpenseAmount] = useState("");
    const [expenseDescription, setExpenseDescription] = useState("");
    const [isSubmittingExpense, setIsSubmittingExpense] = useState(false);

    const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
    const [transferTab, setTransferTab] = useState<"NEW" | "INCOMING">("NEW");
    const [transferSearchQuery, setTransferSearchQuery] = useState("");
    const [transferProducts, setTransferProducts] = useState<PosProduct[]>([]);
    const [selectedTransferProduct, setSelectedTransferProduct] = useState<PosProduct | null>(null);
    const [targetBranchId, setTargetBranchId] = useState("");
    const [transferQty, setTransferQty] = useState("");
    const [transferNotes, setTransferNotes] = useState("");
    const [branches, setBranches] = useState<PosBranchData[]>([]);
    const [pendingTransfers, setPendingTransfers] = useState<PendingTransfer[]>([]);
    const [isSearchingTransfer, setIsSearchingTransfer] = useState(false);

    const [isCheckoutModalOpen, setIsCheckoutModalOpen] = useState(false);
    const [isProcessingSale, setIsProcessingSale] = useState(false);
    const [editableTotal, setEditableTotal] = useState("");
    const [paymentAmountInput, setPaymentAmountInput] = useState("");
    const [partialPayments, setPartialPayments] = useState<{ method: "CASH" | "CARD" | "MERCADOPAGO", amount: number }[]>([]);
    const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
    const [invoiceData, setInvoiceData] = useState<InvoiceData | undefined>(undefined);
    const [showCashConfirm, setShowCashConfirm] = useState(false);

    const [isPriceOverrideModalOpen, setIsPriceOverrideModalOpen] = useState(false);
    const [selectedCartItem, setSelectedCartItem] = useState<CartItem | null>(null);
    const [overridePrice, setOverridePrice] = useState("");
    const [overrideReason, setOverrideReason] = useState("");

    const [billCounts, setBillCounts] = useState<Record<number, number>>({});
    const [employeeCount, setEmployeeCount] = useState(1);

    const [held, setHeld] = useState<CartItem[][]>([]);
    const [loadedKey, setLoadedKey] = useState("");
    const [resuming, setResuming] = useState(false);
    const [lastSale, setLastSale] = useState<{ number: string; total: number; items: CartItem[]; print: () => void } | null>(null);
    const draftKey = cashShift ? `pos:${vendorId}:${branchId}:${cashShift.id}` : "";
    useEffect(() => {
        setCart([]);
        setHeld([]);
        setLastSale(null);
        if (draftKey) {
            try {
                const raw = sessionStorage.getItem(draftKey);
                if (raw) {
                    const saved: { active: CartItem[]; held: CartItem[][] } = JSON.parse(raw);
                    setHeld(saved.active.length ? [saved.active, ...saved.held] : saved.held);
                }
            } catch { toast.warning("No se pudo recuperar el carrito."); }
        }
        setLoadedKey(draftKey);
    }, [draftKey]);
    useEffect(() => {
        if (!draftKey || loadedKey !== draftKey) return;
        try { sessionStorage.setItem(draftKey, JSON.stringify({ active: cart, held })); }
        catch { toast.warning("No se pudo guardar el carrito.", { id: "pos-storage" }); }
    }, [cart, held, draftKey, loadedKey]);

    const parkCart = () => {
        if (!cart.length) return;
        setHeld(previous => [...previous, cart]);
        setCart([]);
        setInvoiceData(undefined);
    };
    const resumeCart = async (index: number) => {
        if (resuming || cart.length || !held[index]) return;
        setResuming(true);
        const saved = held[index];
        try {
            const available = await getCartAvailability(saved.filter(i => i.type === "PRODUCT").map(i => i.id),
                saved.filter(i => i.type === "REPAIR").map(i => i.id));
            const changes: string[] = [];
            const restored = saved.flatMap(item => {
                const live = available.find(row => row.type === item.type && row.id === item.id);
                if (!live) { changes.push(`${item.name}: ya no está disponible`); return []; }
                const priceChanged = live.price !== (item.originalPrice ?? item.price);
                if (priceChanged) changes.push(`${item.name}: precio vigente $${live.price}`);
                if (item.type === "PRODUCT" && live.stock !== item.maxStock) changes.push(`${item.name}: stock ${live.stock}`);
                return [{ ...item, maxStock: live.stock, ...(priceChanged ? { price: live.price, originalPrice: undefined, priceChangeReason: undefined } : {}) }];
            });
            setCart(restored);
            setHeld(previous => previous.filter((_, i) => i !== index));
            if (changes.length) toast.warning(changes.join(" · "), { duration: 15000 });
        } catch { toast.error("No se pudo verificar la venta. Sigue en espera."); }
        finally { setResuming(false); }
    };

    const processingRef = useRef(false);
    const cashWarningAccepted = useRef(false);
    const router = useRouter();

    useEffect(() => {
        if (branchId) {
            getBestSellingProducts(branchId).then(setBestSellers);
            loadInitialData();
        }
    }, [branchId, vendorId]);

    const loadInitialData = async () => {
        setIsLoadingShift(true);
        const shift = await getOpenShift(vendorId);
        setCashShift(shift);
        if (shift) {
            await updateShiftSummary(shift.id);
        } else {
            setShiftSummary(null);
        }
        setIsLoadingShift(false);
    };

    const updateShiftSummary = async (shiftId: string) => {
        const result = await getShiftSummary(shiftId);
        if (result.success && result.summary) setShiftSummary(result.summary);
    };

    const addToCartProduct = (product: PosProduct) => {
        if (resuming) return toast.info("Esperá a que se recupere la venta.");
        if (!cashShift) return toast.error("Debe abrir la caja para operar.");
        const existing = cart.find(item => item.id === product.id && item.type === "PRODUCT");
        if (existing) {
            if (existing.quantity >= product.stock) {
                toast.warning("Stock agotado — venta en negativo. Se notificará al administrador.");
            } else {
                toast.success("Producto agregado");
            }
            setCart(prev => prev.map(item => item.uniqueId === existing.uniqueId ? { ...item, quantity: item.quantity + 1 } : item));
        } else {
            setCart(prev => [...prev, {
                uniqueId: `prod-${product.id}`, type: "PRODUCT", id: product.id, name: product.name,
                details: product.sku, price: product.price, quantity: 1, maxStock: product.stock
            }]);
            if (product.stock <= 0) {
                toast.warning("Sin stock — venta en negativo. Se notificará al administrador.");
            } else {
                toast.success("Producto agregado");
            }
        }
    };

    const addRepairToCart = (repair: PosRepair) => {
        if (resuming) return toast.info("Esperá a que se recupere la venta.");
        if (!cashShift) return toast.error("Debe abrir la caja para operar.");
        if (cart.some(item => item.id === repair.id && item.type === "REPAIR")) return toast.error("La reparación ya está en el carrito");
        setCart(prev => [...prev, {
            uniqueId: `rep-${repair.id}`, type: "REPAIR", id: repair.id, name: `Ticket #${repair.ticketNumber}`,
            details: `${repair.device} - ${repair.customerName}`, price: repair.price, quantity: 1, isWet: repair.isWet
        }]);
        setRepairQuery("");
        toast.success("Reparación agregada");
    };

    const handleCheckoutClick = () => {
        if (!cashShift) return toast.error("Caja cerrada.");
        if (cart.length === 0) return;
        const currentTotal = cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);
        setEditableTotal(currentTotal.toString());
        setPaymentAmountInput(currentTotal.toString());
        setPartialPayments([]);
        cashWarningAccepted.current = false;
        setIsCheckoutModalOpen(true);
    };

    const handleAddPayment = (method: "CASH" | "CARD" | "MERCADOPAGO") => {
        const totalToPay = parseFloat(editableTotal);
        const amountToPay = parseFloat(paymentAmountInput);
        if (isNaN(totalToPay) || isNaN(amountToPay) || amountToPay <= 0) return toast.error("Monto inválido");
        const paidSoFar = partialPayments.reduce((acc, p) => acc + p.amount, 0);
        const remaining = totalToPay - paidSoFar;
        if (amountToPay > remaining + 0.01) return toast.error("Monto excede el restante");
        const newPayments = [...partialPayments, { method, amount: amountToPay }];
        setPartialPayments(newPayments);
        const nextRemaining = totalToPay - (paidSoFar + amountToPay);
        setPaymentAmountInput(nextRemaining > 0 ? nextRemaining.toString() : "0");
    };

    const confirmNaveAfterWarning = useRef(false);
    const naveRequestId = useRef<string | null>(null);
    const [naveVersion, setNaveVersion] = useState(0);
    async function collectWithNave() {
        if (processingRef.current) return;
        if (invoiceData && partialPayments.some(p => p.method === "CASH") && !cashWarningAccepted.current) {
            confirmNaveAfterWarning.current = true;
            setShowCashConfirm(true);
            return;
        }
        const otherPayments: { method: "CASH" | "CARD"; amount: number }[] = [];
        for (const payment of partialPayments) {
            if (payment.method === "MERCADOPAGO") return toast.error("Quitá el renglón MP/QR para cobrar el saldo con Nave.");
            otherPayments.push({ method: payment.method, amount: payment.amount });
        }
        processingRef.current = true;
        setIsProcessingSale(true);
        try {
            naveRequestId.current ??= crypto.randomUUID();
            const result = await openNaveTicket(naveRequestId.current, {
                total: Number(editableTotal), items: cart, otherPayments, invoiceData,
            });
            if (!result.ok) {
                naveRequestId.current = null;
                toast.error(result.error);
                return;
            }
            setCart([]);
            setIsCheckoutModalOpen(false);
            setInvoiceData(undefined);
            setPartialPayments([]);
            setNaveVersion(v => v + 1);
            naveRequestId.current = null;
        } catch {
            toast.error("Se interrumpió la consulta. Revisá los tickets Nave antes de volver a cobrar.");
        } finally {
            processingRef.current = false;
            setIsProcessingSale(false);
        }
    }

    const confirmSplitSale = async (vendorName: string) => {
        if (processingRef.current) return;
        confirmNaveAfterWarning.current = false;
        if (invoiceData && partialPayments.some(p => p.method === "CASH") && !cashWarningAccepted.current) {
            setShowCashConfirm(true);
            return;
        }
        processingRef.current = true;
        setIsProcessingSale(true);
        try {
            const totalToPay = parseFloat(editableTotal);
            const effectiveMethod = partialPayments.length === 1 
                ? (partialPayments[0].method as "CASH" | "CARD" | "MERCADOPAGO") 
                : "SPLIT";

            const result = await processPosSale({
                vendorId, 
                branchId, 
                payments: partialPayments as { method: "CASH" | "CARD" | "MERCADOPAGO", amount: number }[], 
                total: totalToPay, 
                paymentMethod: effectiveMethod,
                invoiceData, 
                items: cart.map(i => ({ id: i.id, type: i.type, quantity: i.quantity, price: i.price, name: i.name, originalPrice: i.originalPrice, priceChangeReason: i.priceChangeReason }))
            });
            if (result.success) {
                toast.success("¡Venta completada!", { icon: <CheckCircle2 className="h-4 w-4 text-green-500" /> });
                if (cashShift) updateShiftSummary(cashShift.id);

                const soldItems = [...cart];
                setCart([]);
                setIsCheckoutModalOpen(false);
                setInvoiceData(undefined);

                const soldAt = new Date();
                const print = () => handlePrinting(result, totalToPay, soldItems, vendorName, soldAt);
                setLastSale({ number: result.saleNumber ?? result.saleId ?? "", total: totalToPay, items: soldItems, print });
                setTimeout(print, 150);
                setTimeout(() => handleAutomaticAttachments(soldItems), 2500);
            } else throw new Error(result.error);
        } catch (error: unknown) {
            toast.error(error instanceof Error ? error.message : "Error al procesar venta");
        } finally {
            processingRef.current = false;
            setIsProcessingSale(false);
        }
    };

    const handlePrinting = (result: PosSaleResult, totalToPay: number, soldItems: CartItem[], vendorName: string, soldAt: Date) => {
        if (!result.success) return;
        if (result.invoice) {
            printInvoiceTicket({
                branch: branchData, items: soldItems, total: totalToPay, paymentMethod: partialPayments.length === 1 ? partialPayments[0].method : "SPLIT",
                invoice: { type: invoiceData?.invoiceType || "B", number: result.invoice.number, cae: result.invoice.cae, caeExpiresAt: result.invoice.caeExpiresAt ? new Date(result.invoice.caeExpiresAt) : new Date(), customerName: invoiceData?.customerName || "Consumidor Final", customerDocType: invoiceData?.docType || "FINAL", customerDoc: invoiceData?.docNumber || "0", customerAddress: invoiceData?.customerAddress || "", salesPoint: ACTIVE_ISSUER.salesPoint },
                vendorName, date: soldAt, billingEntity: ACTIVE_ISSUER.billingEntity, customerIvaCondition: invoiceData?.ivaCondition
            });
        } else {
            printSaleTicket({ branch: branchData, items: soldItems, total: totalToPay, method: partialPayments.length === 1 ? partialPayments[0].method : "SPLIT", date: soldAt, saleId: result.saleNumber ?? result.saleId, vendorName });
        }
    };

    const handleAutomaticAttachments = (oldCart: CartItem[]) => {
        oldCart.filter(i => i.type === "REPAIR").forEach((item, idx) => {
            setTimeout(() => {
                const parts = item.details?.split(" - ") || [];
                const repairStub = { ticketNumber: item.name.replace("Ticket #", ""), deviceBrand: parts[0] || "Eq", deviceModel: "", customer: { name: parts[1] || "Cl" }, isWet: item.isWet, branch: branchData };
                printWarrantyTicket(repairStub);
                if (item.isWet) setTimeout(() => printWetReport(repairStub), 1200);
            }, idx * 2500);
        });
    };

    const handleBillChange = (denom: number, count: number) => {
        setBillCounts(prev => {
            const next = { ...prev, [denom]: count };
            const total = Object.entries(next).reduce((acc, [d, c]) => acc + (Number(d) * Number(c)), 0);
            setAmountInput(total.toString());
            return next;
        });
    };

    const confirmShiftAction = async () => {
        const val = parseFloat(amountInput.replace(/\./g, "").replace(",", ".")) || 0;
        if (modalAction === "OPEN") {
            const res = await openRegister(vendorId, branchId, val);
            if (res.success) {
                toast.success("Caja abierta");
                await loadInitialData();
                setIsRegisterModalOpen(false);
            } else {
                toast.error(res.error || "Error al abrir caja");
            }
        } else {
            if (!cashShift || !shiftSummary) return;
            const res = await closeRegister(cashShift.id, val, employeeCount);
            if (res.success) {
                printCashShiftClosureTicket({ branch: branchData, user: { name: "Cajero" }, shift: { startAmount: cashShift.startAmount, startTime: cashShift.startTime }, summary: res.summary, billCounts, finalCount: val, employeeCount, closedAt: res.closedAt });
                try { sessionStorage.removeItem(draftKey); } catch { toast.warning("No se pudo limpiar el borrador del turno."); }
                setCashShift(null);
                setShiftSummary(null);
                setBillCounts({});
                setModalAction("OPEN");
                setAmountInput("");
                setIsRegisterModalOpen(false);
                toast.success("Caja cerrada");
                await loadInitialData();
            } else {
                toast.error(res.error || "Error al cerrar caja");
            }
        }
    };

    const handleSubmitExpense = async () => {
        if (!cashShift) {
            toast.error("Caja cerrada");
            return;
        }

        const amount = parseFloat(expenseAmount.replace(/\./g, "").replace(",", "."));
        const description = expenseDescription.trim();

        if (!Number.isFinite(amount) || amount <= 0) {
            toast.error("Monto de gasto inválido");
            return;
        }

        if (!description) {
            toast.error("Ingrese una descripción del gasto");
            return;
        }

        setIsSubmittingExpense(true);
        try {
            const res = await registerExpense(branchId, vendorId, amount, description);
            if (!res.success) {
                toast.error(res.error || "Error al registrar gasto");
                return;
            }

            toast.success("Gasto registrado");
            setExpenseAmount("");
            setExpenseDescription("");
            setIsExpenseModalOpen(false);
            await updateShiftSummary(cashShift.id);
        } catch (error: unknown) {
            toast.error(error instanceof Error ? error.message : "Error inesperado al registrar gasto");
        } finally {
            setIsSubmittingExpense(false);
        }
    };

    // Search Effects
    useEffect(() => {
        const timer = setTimeout(async () => {
            if (searchQuery.trim().length < 2) return setProducts([]);
            setIsSearching(true);
            try {
                const raw = await searchProductsForPos(searchQuery, branchId);
                const results = raw.filter(p => p.id && p.name && typeof p.price === 'number' && p.price >= 0 && typeof p.stock === 'number');
                setProducts(results);
                const exactMatch = results.find(p => p.sku.toLowerCase() === searchQuery.trim().toLowerCase()) || (results.length === 1 ? results[0] : null);
                if (exactMatch && cashShift) { addToCartProduct(exactMatch); setSearchQuery(""); setProducts([]); }
            } catch { toast.error("Error al buscar productos."); } finally { setIsSearching(false); }
        }, 300);
        return () => clearTimeout(timer);
    }, [searchQuery, branchId, cashShift]);

    useEffect(() => {
        const timer = setTimeout(async () => {
            if (repairQuery.trim().length < 2) return setRepairs([]);
            setIsSearchingRepairs(true);
            try { setRepairs(await searchRepairsForPos(repairQuery, branchId)); }
            catch { toast.error("Error al buscar reparaciones."); } finally { setIsSearchingRepairs(false); }
        }, 300);
        return () => clearTimeout(timer);
    }, [repairQuery, branchId]);

    // Transfer Logic
    useEffect(() => {
        if (isTransferModalOpen) {
            getAllBranches().then(res => {
                if (res.success && res.branches) {
                    setBranches(res.branches.filter((b) => b.id !== branchId));
                }
            });
            getPendingTransfers(branchId).then(res => {
                if (res.success && res.transfers) {
                    setPendingTransfers(res.transfers);
                }
            });
        }
    }, [isTransferModalOpen, branchId]);

    useEffect(() => {
        if (!isTransferModalOpen || transferSearchQuery.trim().length < 2) {
            setTransferProducts([]);
            setIsSearchingTransfer(false);
            return;
        }
        let active = true;
        const timer = setTimeout(async () => {
            setIsSearchingTransfer(true);
            try {
                const results = await searchProductsForPos(transferSearchQuery, branchId);
                if (active) setTransferProducts(results);
            } catch {
                if (active) toast.error("Error al buscar productos para transferir.");
            } finally {
                if (active) setIsSearchingTransfer(false);
            }
        }, 300);
        return () => { active = false; clearTimeout(timer); };
    }, [transferSearchQuery, branchId, isTransferModalOpen]);

    const handleCreateTransfer = async () => {
        try {
            const qty = parseInt(transferQty);
            if (!selectedTransferProduct || !targetBranchId || isNaN(qty) || qty <= 0) return toast.error("Datos incompletos");
            const res = await createStockTransfer({ sourceBranchId: branchId, targetBranchId, productId: selectedTransferProduct.id, quantity: qty, notes: transferNotes, userId: vendorId });
            if (res.success) {
                setSelectedTransferProduct(null);
                setTargetBranchId("");
                setTransferQty("");
                setTransferNotes("");
                setTransferSearchQuery("");
                setTransferProducts([]);
                setTransferTab("NEW");
                toast.success("Transferencia enviada");
                setIsTransferModalOpen(false);
            } else {
                toast.error(res.error || "Error al crear la transferencia");
            }
        } catch (error) {
            toast.error("Error inesperado al crear transferencia");
        }
    };

    const handleRespondTransfer = async (id: string, action: "ACCEPT" | "REJECT") => {
        try {
            const res = await respondToTransfer(id, action, vendorId);
            if (res.success) {
                toast.success(action === "ACCEPT" ? "Transferencia aceptada — stock actualizado" : "Transferencia rechazada");
                // Remove from pending list immediately
                setPendingTransfers(prev => prev.filter(t => t.id !== id));
                if (action === "ACCEPT") {
                    // Refresh the page so Next.js re-fetches server data and the
                    // vendor sees the updated stock without a manual reload.
                    router.refresh();
                    // Also re-fetch best sellers so quick-add tiles show correct stock.
                    getBestSellingProducts(branchId).then(setBestSellers);
                }
            } else {
                toast.error(res.error || "Error al procesar la respuesta a la transferencia");
            }
        } catch {
            toast.error("Error inesperado al responder transferencia");
        }
    };

    return {
        held, parkCart, resumeCart, resuming, lastSale, cart, setCart, cashShift, isLoadingShift, isRegisterModalOpen, setIsRegisterModalOpen,
        modalAction, setModalAction, amountInput, setAmountInput, shiftSummary,
        searchQuery, setSearchQuery, products, setProducts, isSearching,
        repairQuery, setRepairQuery, repairs, setRepairs, isSearchingRepairs,
        bestSellers, isExpenseModalOpen, setIsExpenseModalOpen, expenseAmount, setExpenseAmount,
        expenseDescription, setExpenseDescription, isSubmittingExpense,
        isTransferModalOpen, setIsTransferModalOpen, transferTab: transferTab as "NEW" | "INCOMING", setTransferTab,
        transferSearchQuery, setTransferSearchQuery, transferProducts, selectedTransferProduct, setSelectedTransferProduct,
        targetBranchId, setTargetBranchId, transferQty, setTransferQty, transferNotes, setTransferNotes,
        branches, pendingTransfers, isSearchingTransfer,
        isCheckoutModalOpen, setIsCheckoutModalOpen, isProcessingSale,
        editableTotal, setEditableTotal, paymentAmountInput, setPaymentAmountInput,
        collectWithNave, confirmNaveAfterWarning, naveVersion, partialPayments, setPartialPayments, isInvoiceModalOpen, setIsInvoiceModalOpen,
        invoiceData, setInvoiceData, showCashConfirm, setShowCashConfirm,
        isPriceOverrideModalOpen, setIsPriceOverrideModalOpen, selectedCartItem, setSelectedCartItem,
        overridePrice, setOverridePrice, overrideReason, setOverrideReason,
        billCounts, employeeCount, setEmployeeCount,
        addToCartProduct, addRepairToCart, handleCheckoutClick, handleAddPayment,
        confirmSplitSale, handleBillChange, confirmShiftAction, handleSubmitExpense,
        handleCreateTransfer, handleRespondTransfer, updateShiftSummary, loadInitialData,
        cashWarningAccepted
    };
}
