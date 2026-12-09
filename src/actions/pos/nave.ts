"use server";

import { getCurrentUser } from "@/actions/auth-actions";
import { recoverNaveIntent, refreshNaveCheckout, startNaveCheckout, type NaveCart } from "@/lib/nave-checkout";
import { db } from "@/lib/db";
import { checkCashier, reconcileNave } from "@/lib/nave-cash";
import { NaveError, paymentIdFormat } from "@/lib/nave-payments";

async function cashier() {
    const user = await getCurrentUser();
    if (!user?.branch?.id || (user.role !== "VENDOR" && user.role !== "ADMIN")) throw new NaveError("No autorizado.");
    return { id: user.id, branchId: user.branch.id };
}

function message(e: unknown) {
    if (e instanceof NaveError) return e.message;
    if (e && typeof e === "object" && "code" in e && e.code === "P2002") return "El pago ya fue asociado. Volvé a consultar la venta.";
    return "No se pudo verificar la operación. Volvé a consultar.";
}

export async function getNaveSaleLines(number: string) {
    try {
        const user = await cashier();
        await checkCashier(db, user);
        if (typeof number !== "string" || !number.trim() || number.length > 128) throw new NaveError("Ingresá el número de venta.");
        const lines = await db.salePayment.findMany({ where: { sale: { branchId: user.branchId, saleNumber: number.trim() }, method: "MERCADOPAGO" },
            select: { id: true, amount: true, naveLink: { select: { paymentId: true } } }, orderBy: { id: "asc" } });
        if (!lines.length) throw new NaveError("No hay pagos MP/QR para esa venta en esta sucursal.");
        return { ok: true as const, lines };
    } catch (e) { return { ok: false as const, error: message(e) }; }
}

export async function checkNaveSaleLine(line: string, id: string, confirm: boolean) {
    try {
        const user = await cashier();
        if (typeof line !== "string" || typeof id !== "string" || !paymentIdFormat.test(id) || typeof confirm !== "boolean")
            throw new NaveError("Datos de consulta inválidos.");
        const result = await reconcileNave(db, user, line, id, confirm);
        return { ok: true as const, ...result };
    } catch (e) { return { ok: false as const, error: message(e) }; }
}

export async function openNaveTicket(id: string, cart: NaveCart) {
    try {
        const user = await cashier();
        return { ok: true as const, id: await startNaveCheckout(user, id, cart) };
    } catch (e) {
        if (e && typeof e === "object" && "code" in e && e.code === "P2002")
            return { ok: false as const, error: "Este QR ya tiene un ticket pendiente. Esperá su confirmación o vencimiento." };
        return { ok: false as const, error: message(e) };
    }
}

export async function getNaveTickets() {
    const user = await cashier();
    const shift = await db.cashShift.findFirst({ where: { userId: user.id, branchId: user.branchId, status: "OPEN" } });
    if (!shift) return [];
    return db.naveCheckout.findMany({ where: { shiftId: shift.id }, orderBy: { createdAt: "desc" }, take: 5,
        select: { id: true, status: true, saleNumber: true, fiscalState: true, amountCents: true } }).then(rows =>
        rows.map(({ amountCents, ...row }) => ({ ...row, amount: Number(amountCents) / 100 })));
}

export async function refreshNaveTicket(id: string) {
    try {
        const user = await cashier();
        const ticket = await db.naveCheckout.findFirstOrThrow({ where: { id, branchId: user.branchId } });
        await refreshNaveCheckout(ticket);
        return { ok: true as const };
    } catch (e) { return { ok: false as const, error: message(e) }; }
}

export async function recoverNaveTicket(id: string, intentId: string) {
    try {
        const user = await cashier();
        const ticket = await db.naveCheckout.findFirstOrThrow({ where: { id, vendorId: user.id, branchId: user.branchId } });
        await recoverNaveIntent(ticket, intentId.trim());
        return { ok: true as const };
    } catch (e) { return { ok: false as const, error: message(e) }; }
}
