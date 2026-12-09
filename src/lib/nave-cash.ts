import type { PrismaClient } from "@prisma/client";
import { naveConfig, NaveError, readApprovedPayment } from "./nave-payments";

export type Cashier = { id: string; branchId: string };
export async function checkCashier(db: PrismaClient, cashier: Cashier) {
    const shift = await db.cashShift.findFirst({ where: { userId: cashier.id, branchId: cashier.branchId, status: "OPEN" }, select: { id: true } });
    if (!shift) throw new NaveError("Abrí tu caja para conciliar pagos.");
}

export async function reconcileNave(db: PrismaClient, cashier: Cashier, lineId: string, id: string, confirm: boolean, request = fetch) {
    await checkCashier(db, cashier);
    const line = await db.salePayment.findFirst({
        where: { id: lineId, method: "MERCADOPAGO", sale: { branchId: cashier.branchId } },
        select: { amount: true, sale: { select: { saleNumber: true } } },
    });
    if (!line) throw new NaveError("No se encontró ese pago QR en tu sucursal.");
    const config = naveConfig(cashier.branchId);
    const { amountCents, external, intent } = await readApprovedPayment(config, id, line.amount, request);
    if ((external || intent) && await db.naveCheckout.count({ where: { environment: config.environment,
        OR: [...(external ? [{ id: external }] : []), ...(intent ? [{ intentId: intent }] : [])],
    } })) {
        throw new NaveError("Este pago corresponde a un ticket automático de Nave.");
    }
    const { environment, posId } = config;
    await db.$transaction(async tx => {
        const rows = await tx.$queryRaw<{ id: string }[]>`
            SELECT p.id FROM sale_payments p JOIN sales s ON s.id = p."saleId"
            JOIN cash_shifts c ON c."branchId" = s."branchId"
            WHERE p.id = ${lineId} AND p.method = 'MERCADOPAGO' AND p.amount = ${line.amount}
              AND s."branchId" = ${cashier.branchId} AND c."userId" = ${cashier.id} AND c.status = 'OPEN'
            FOR SHARE OF p,s,c`;
        if (!rows.length) throw new NaveError("Cambió la venta o se cerró la caja.");
        const existing = await tx.navePaymentLink.findFirst({ where: { OR: [{ environment, paymentId: id }, { salePaymentId: lineId }] } });
        if (existing) {
            if (existing.environment === environment && existing.paymentId === id && existing.salePaymentId === lineId) return;
            throw new NaveError("El pago de Nave o el renglón de la venta ya está asociado.");
        }
        if (confirm) await tx.navePaymentLink.create({ data: {
            environment, posId, amountCents, paymentId: id, salePaymentId: lineId, linkedBy: cashier.id,
        } });
    });
    return { saleNumber: line.sale.saleNumber, amount: line.amount, posId };
}
