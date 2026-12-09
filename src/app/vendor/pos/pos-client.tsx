"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Banknote } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { getShiftSummary } from "@/lib/actions/cash-register";

// Extracted Components
import { PosHeader } from "@/components/pos/PosHeader";
import { NaveTickets } from "@/components/pos/NaveTickets";
import { NaveDialog } from "@/components/pos/NaveDialog";
import { PosCart } from "@/components/pos/PosCart";
import { PosSearch } from "@/components/pos/PosSearch";
import { RegisterDialog } from "@/components/pos/RegisterDialog";
import { CheckoutDialog } from "@/components/pos/CheckoutDialog";
import { ExpenseDialog } from "@/components/pos/ExpenseDialog";
import { TransferDialog } from "@/components/pos/TransferDialog";
import { PriceOverrideDialog } from "@/components/pos/PriceOverrideDialog";
import { type PosBranchData, usePos } from "@/hooks/use-pos";

interface PosClientProps {
    naveEnabled: boolean;
    showNaveTickets: boolean;
    vendorId: string;
    vendorName: string;
    branchId: string;
    branchData: PosBranchData;
}

export function PosClient({ vendorId, vendorName, branchId, branchData, naveEnabled, showNaveTickets }: PosClientProps) {
    const {
        collectWithNave, confirmNaveAfterWarning, naveVersion, held, parkCart, resumeCart, resuming, lastSale, cart, setCart, cashShift, shiftSummary,
        isRegisterModalOpen, setIsRegisterModalOpen,
        modalAction, setModalAction, amountInput, setAmountInput,
        searchQuery, setSearchQuery, products, setProducts, isSearching,
        repairQuery, setRepairQuery, repairs, isSearchingRepairs,
        bestSellers, isExpenseModalOpen, setIsExpenseModalOpen, expenseAmount, setExpenseAmount,
        expenseDescription, setExpenseDescription, isSubmittingExpense,
        isTransferModalOpen, setIsTransferModalOpen, transferTab, setTransferTab,
        transferSearchQuery, setTransferSearchQuery, transferProducts, selectedTransferProduct, setSelectedTransferProduct,
        targetBranchId, setTargetBranchId, transferQty, setTransferQty, transferNotes, setTransferNotes,
        branches, pendingTransfers, isSearchingTransfer,
        isCheckoutModalOpen, setIsCheckoutModalOpen, isProcessingSale,
        editableTotal, setEditableTotal, paymentAmountInput, setPaymentAmountInput,
        partialPayments, setPartialPayments, isInvoiceModalOpen, setIsInvoiceModalOpen,
        invoiceData, setInvoiceData, showCashConfirm, setShowCashConfirm,
        isPriceOverrideModalOpen, setIsPriceOverrideModalOpen, selectedCartItem, setSelectedCartItem,
        overridePrice, setOverridePrice, overrideReason, setOverrideReason,
        billCounts, employeeCount, setEmployeeCount,
        addToCartProduct, addRepairToCart, handleCheckoutClick, handleAddPayment,
        confirmSplitSale, handleBillChange, confirmShiftAction, handleSubmitExpense,
        handleCreateTransfer, handleRespondTransfer, updateShiftSummary,
        cashWarningAccepted
    } = usePos(vendorId, branchId, branchData);

    const [compactPanel, setCompactPanel] = useState<"search" | "cart">("search");
    const cartTotal = cart.reduce((s, i) => s + (i.price * i.quantity), 0);

    return (
        <div className="relative grid h-full min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] gap-2 bg-black p-2 font-sans text-white lg:grid-cols-[minmax(0,1fr)_clamp(17rem,28vw,26rem)] lg:grid-rows-[minmax(0,1fr)] lg:gap-3 lg:p-3">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_14%_0%,rgba(34,211,238,0.14),transparent_28%),radial-gradient(circle_at_78%_6%,rgba(16,185,129,0.12),transparent_30%),radial-gradient(circle_at_88%_92%,rgba(251,191,36,0.10),transparent_24%),linear-gradient(rgba(255,255,255,0.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.035)_1px,transparent_1px)] bg-[auto,auto,auto,42px_42px,42px_42px]" />
            <AlertDialog open={showCashConfirm} onOpenChange={setShowCashConfirm}>
                <AlertDialogContent className="w-[95vw] sm:max-w-xl bg-zinc-950 border-zinc-800 border-2 p-8">
                    <AlertDialogHeader className="flex flex-col items-center justify-center space-y-4">
                        <div className="p-4 bg-yellow-500/10 rounded-full border border-yellow-500/20">
                            <Banknote className="w-12 h-12 text-yellow-500" />
                        </div>
                        <AlertDialogTitle className="text-2xl font-black text-center text-yellow-500 uppercase tracking-tight">¿FACTURAR EN EFECTIVO?</AlertDialogTitle>
                        <AlertDialogDescription className="text-center text-zinc-400 text-lg">Estás por registrar un pago en EFECTIVO. Se generará la factura correspondiente.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="flex flex-col sm:flex-row gap-3 mt-8">
                        <AlertDialogCancel className="w-full sm:w-auto sm:flex-1 h-14 bg-zinc-900">VOLVER</AlertDialogCancel>
                        <AlertDialogAction onClick={() => { cashWarningAccepted.current = true; if (confirmNaveAfterWarning.current) void collectWithNave(); else void confirmSplitSale(vendorName); }} className="w-full sm:w-auto sm:flex-1 h-14 bg-yellow-500 text-black font-black">SÍ, FACTURAR</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <div className="relative grid grid-cols-2 gap-2 lg:hidden">
                <button type="button" aria-pressed={compactPanel === "search"} onClick={() => setCompactPanel("search")} className="h-10 rounded-lg border border-cyan-300/30 bg-zinc-950 font-bold aria-pressed:bg-cyan-300 aria-pressed:text-black">Buscar</button>
                <button type="button" aria-pressed={compactPanel === "cart"} onClick={() => setCompactPanel("cart")} className="h-10 rounded-lg border border-emerald-300/30 bg-zinc-950 font-bold aria-pressed:bg-emerald-300 aria-pressed:text-black">Carrito ({cart.length})</button>
            </div>
            <div className={`relative z-10 min-h-0 min-w-0 flex-col gap-2 lg:flex ${compactPanel === "search" ? "flex" : "hidden"}`}>
                <PosHeader
                    cashShift={cashShift} shiftSummary={shiftSummary} pendingTransfers={pendingTransfers}
                    branchName={branchData.name}
                    onTransferClick={() => setIsTransferModalOpen(true)}
                    onExpenseClick={() => { if (!cashShift) return toast.error("Caja cerrada"); setExpenseAmount(""); setExpenseDescription(""); setIsExpenseModalOpen(true); }}
                    onRegisterClick={async () => {
                        if (cashShift) {
                            const res = await getShiftSummary(cashShift.id);
                            if (res.success && res.summary) {
                                updateShiftSummary(cashShift.id);
                                setModalAction("CLOSE");
                                setAmountInput("");
                                setIsRegisterModalOpen(true);
                            }
                        } else {
                            setModalAction("OPEN");
                            setAmountInput("");
                            setIsRegisterModalOpen(true);
                        }
                    }}
                />

                {cashShift && showNaveTickets && <NaveTickets key={cashShift.id} version={naveVersion} onPaid={() => updateShiftSummary(cashShift.id)} />}
                {cashShift && naveEnabled && <NaveDialog initialNumber={lastSale?.number} />}
                <PosSearch
                    searchQuery={searchQuery} setSearchQuery={setSearchQuery}
                    repairQuery={repairQuery} setRepairQuery={setRepairQuery}
                    isSearching={isSearching} isSearchingRepairs={isSearchingRepairs}
                    cashShift={cashShift} repairs={repairs} products={products} bestSellers={bestSellers}
                    onAddRepairToCart={addRepairToCart} onAddToCartProduct={addToCartProduct}
                    onClearProducts={() => setProducts([])}
                />
            </div>

            <div className={`relative z-10 min-h-0 min-w-0 flex-col gap-2 lg:flex ${compactPanel === "cart" ? "flex" : "hidden"}`}>
                {cashShift && (cart.length > 0 || held.length > 0 || lastSale) && <div className="flex max-h-[22%] shrink-0 flex-wrap items-center gap-1 overflow-y-auto break-words text-sm">
                    {!!cart.length && <button className="min-h-11 rounded border px-3" onClick={parkCart}>Dejar en espera</button>}
                    {held.map((items, index) => <button key={index} className="min-h-10 max-w-full truncate rounded border px-3 disabled:opacity-50"
                        disabled={!!cart.length || resuming} onClick={() => void resumeCart(index)}>
                        Retomar · {items[0]?.name} · {items.length} renglones
                    </button>)}
                    {lastSale && <details className="w-full rounded border p-2">
                        <summary>Última venta {lastSale.number} · ${lastSale.total.toLocaleString("es-AR")} · Ver comprobante</summary>
                        {lastSale.items.map(item => <p key={item.uniqueId}>{item.quantity} × {item.name} · ${(item.quantity * item.price).toLocaleString("es-AR")}</p>)}
                        <button className="min-h-11 underline" onClick={lastSale.print}>Reimprimir comprobante</button>
                    </details>}
                </div>}
                <PosCart
                    cart={cart} cashShift={cashShift}
                    onUpdateQuantity={(uid, delta) => {
                        if (delta > 0) {
                            const item = cart.find(i => i.uniqueId === uid && i.type === "PRODUCT");
                            if (item && item.maxStock !== undefined && item.quantity + delta > item.maxStock) {
                                toast.warning("Stock agotado — venta en negativo. Se notificará al administrador.");
                            }
                        }
                        setCart(prev => prev.map(i =>
                            i.uniqueId === uid && i.type === "PRODUCT"
                                ? { ...i, quantity: Math.max(1, i.quantity + delta) }
                                : i
                        ));
                    }}
                    onRemoveFromCart={(uid) => setCart(prev => prev.filter(i => i.uniqueId !== uid))}
                    onItemClick={(item) => { setSelectedCartItem(item); setOverridePrice(item.price.toString()); setOverrideReason(item.priceChangeReason || ""); setIsPriceOverrideModalOpen(true); }}
                    onCheckoutClick={handleCheckoutClick}
                    subtotal={cartTotal}
                    total={cartTotal}
                />
            </div>

            <RegisterDialog
                isOpen={isRegisterModalOpen} onClose={() => setIsRegisterModalOpen(false)}
                modalAction={modalAction} amountInput={amountInput} setAmountInput={setAmountInput}
                shiftSummary={shiftSummary} billCounts={billCounts} handleBillChange={handleBillChange}
                employeeCount={employeeCount} setEmployeeCount={setEmployeeCount}
                confirmRegisterAction={confirmShiftAction}
            />

            <CheckoutDialog
                isOpen={isCheckoutModalOpen} onClose={() => setIsCheckoutModalOpen(false)}
                total={cartTotal}
                subtotal={cartTotal}
                editableTotal={editableTotal} setEditableTotal={setEditableTotal}
                partialPayments={partialPayments} paymentAmountInput={paymentAmountInput} setPaymentAmountInput={setPaymentAmountInput}
                onAddPayment={handleAddPayment} onRemovePayment={(idx) => setPartialPayments(prev => prev.filter((_, i) => i !== idx))}
                collectWithNave={naveEnabled ? collectWithNave : undefined} isProcessingSale={isProcessingSale} onConfirm={() => confirmSplitSale(vendorName)}
                invoiceData={invoiceData} setInvoiceData={setInvoiceData}
                isInvoiceModalOpen={isInvoiceModalOpen} setIsInvoiceModalOpen={setIsInvoiceModalOpen}
                onInvoiceConfirm={(data) => {
                    if (!data.customerName?.trim()) return toast.error("Nombre del cliente requerido");
                    if (!data.salesPoint || data.salesPoint <= 0) return toast.error("Punto de venta inválido");
                    setInvoiceData(data);
                    setIsInvoiceModalOpen(false);
                    toast.success("Factura configurada");
                }}
            />

            <ExpenseDialog
                isOpen={isExpenseModalOpen} onClose={() => setIsExpenseModalOpen(false)}
                expenseAmount={expenseAmount} setExpenseAmount={setExpenseAmount}
                expenseDescription={expenseDescription} setExpenseDescription={setExpenseDescription}
                isSubmittingExpense={isSubmittingExpense}
                onSubmit={handleSubmitExpense}
            />

            <TransferDialog
                isOpen={isTransferModalOpen} onOpenChange={setIsTransferModalOpen}
                transferTab={transferTab} setTransferTab={setTransferTab}
                pendingTransfers={pendingTransfers} selectedTransferProduct={selectedTransferProduct} setSelectedTransferProduct={setSelectedTransferProduct}
                transferSearchQuery={transferSearchQuery} setTransferSearchQuery={setTransferSearchQuery}
                transferProducts={transferProducts} targetBranchId={targetBranchId} setTargetBranchId={setTargetBranchId}
                branches={branches} transferQty={transferQty} setTransferQty={setTransferQty}
                transferNotes={transferNotes} setTransferNotes={setTransferNotes}
                onCreateTransfer={handleCreateTransfer}
                onRespondTransfer={handleRespondTransfer}
            />

            <PriceOverrideDialog
                isOpen={isPriceOverrideModalOpen} onClose={() => setIsPriceOverrideModalOpen(false)}
                selectedItem={selectedCartItem} overridePrice={overridePrice} setOverridePrice={setOverridePrice}
                overrideReason={overrideReason} setOverrideReason={setOverrideReason}
                onConfirm={() => {
                    if (!selectedCartItem) return;
                    const price = parseFloat(overridePrice);
                    if (isNaN(price) || price < 0) return toast.error("Precio inválido");
                    if (price !== (selectedCartItem.originalPrice ?? selectedCartItem.price) && !overrideReason) return toast.error("Indique motivo");
                    setCart(prev => prev.map(i => i.uniqueId === selectedCartItem.uniqueId ? { ...i, price, originalPrice: i.originalPrice ?? i.price, priceChangeReason: overrideReason } : i));
                    setIsPriceOverrideModalOpen(false);
                }}
            />
        </div>
    );
}
