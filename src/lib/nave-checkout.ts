import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { db } from "./db";
import { ACTIVE_ISSUER } from "./afip-utils";
import { isPosDeliveryBlockedStatus } from "./repairs/status";
import { validatePosAmounts } from "./pos-payment-validation";
import { naveConfig, naveEnvironmentConfig, naveRequest, NaveAuthError, NaveError, readApprovedPayment } from "./nave-payments";
import { writeSale } from "@/actions/pos/checkout-db";
import { isInvoicingPaused, PAUSE_MESSAGE } from "@/lib/invoice-control";
import { generateAfipInvoiceForSale } from "@/actions/pos/checkout-afip";
import { sendPostSaleNotifications } from "@/actions/pos/checkout-notifications";
import type { Cashier } from "./nave-cash";
import type { NaveCheckout } from "@prisma/client";

const line = z.object({
    id: z.string().min(1), type: z.enum(["PRODUCT", "REPAIR"]), quantity: z.number().int().positive(),
    price: z.number(), name: z.string().min(1), originalPrice: z.number().optional(), priceChangeReason: z.string().optional(),
});
const cartSchema = z.object({
    items: z.array(line).min(1), total: z.number(), otherPayments: z.array(z.object({ method: z.enum(["CASH", "CARD"]), amount: z.number() })),
    invoiceData: z.object({
        invoiceType: z.enum(["A", "B"]), docType: z.enum(["CUIT", "DNI", "FINAL"]), docNumber: z.string(),
        customerName: z.string().trim().min(1), customerAddress: z.string().optional(),
        concept: z.number().optional(), serviceDateFrom: z.string().optional(), serviceDateTo: z.string().optional(),
        paymentDueDate: z.string().optional(), ivaCondition: z.string().optional(),
    }).optional(),
});
export type NaveCart = z.input<typeof cartSchema>;

function saleData(cart: NaveCart) {
    const remainder = Math.round(cart.total * 100) - cart.otherPayments.reduce((sum, payment) => sum + Math.round(payment.amount * 100), 0);
    const qr = { method: "MERCADOPAGO" as const, amount: remainder / 100 };
    const data = { ...cart, payments: [...cart.otherPayments, qr], paymentMethod: cart.otherPayments.length ? "SPLIT" as const : qr.method };
    const error = validatePosAmounts(data);
    if (error || remainder <= 0) throw new NaveError(error || "Falta el importe a cobrar por Nave.");
    return { data, qr };
}

export async function startNaveCheckout(user: Cashier, id: string, input: NaveCart, request = fetch) {
    if (!z.uuid().safeParse(id).success) throw new NaveError("Identificador de ticket inválido.");
    const cart = cartSchema.parse(input);
    const { qr } = saleData(cart);
    const config = naveConfig(user.branchId);
    const existing = await db.naveCheckout.findUnique({ where: { id } });
    if (existing) {
        if (existing.vendorId !== user.id || existing.branchId !== user.branchId) throw new NaveError("Ticket ajeno.");
        if (!isDeepStrictEqual(existing.cart, JSON.parse(JSON.stringify(cart)))) throw new NaveError("El ticket ya corresponde a otro carrito.");
        if (existing.status === "FAILED" || existing.status === "EXPIRED") throw new NaveError("La intención anterior terminó sin pago.");
        return id;
    }
    if (cart.invoiceData && await isInvoicingPaused()) throw new NaveError(PAUSE_MESSAGE);
    const active = await db.naveCheckout.findUnique({ where: { activeSlot: config.environment + "/" + config.posId } });
    if (active) {
        await refreshNaveCheckout(active, request);
        if (await db.naveCheckout.count({ where: { id: active.id, activeSlot: { not: null } } }))
            throw new NaveError("El QR de esta sucursal ya tiene un ticket pendiente.");
    }
    await db.$transaction(async tx => {
        const shift = await tx.cashShift.findFirst({ where: { userId: user.id, branchId: user.branchId, status: "OPEN" } });
        if (!shift || !(await tx.cashShift.updateMany({ where: { id: shift.id, status: "OPEN" }, data: { updatedAt: new Date() } })).count)
            throw new NaveError("Abrí la caja antes de cobrar.");
        const repairs = cart.items.filter(i => i.type === "REPAIR");
        const allowed = await tx.repair.findMany({ where: { id: { in: repairs.map(i => i.id) }, branchId: user.branchId }, select: { statusId: true } });
        if (allowed.length !== repairs.length || allowed.some(i => i.statusId === 10 || isPosDeliveryBlockedStatus(i.statusId)))
            throw new NaveError("Revisá la sucursal y el estado de las reparaciones.");
        const productIds = [...new Set(cart.items.filter(i => i.type === "PRODUCT").map(i => i.id))];
        if (await tx.product.count({ where: { id: { in: productIds } } }) !== productIds.length)
            throw new NaveError("Un producto ya no está disponible.");
        await tx.naveCheckout.create({ data: { id, shiftId: shift.id, vendorId: user.id, branchId: user.branchId,
            environment: config.environment, posId: config.posId, activeSlot: config.environment + "/" + config.posId,
            amountCents: BigInt(Math.round(qr.amount * 100)), cart } });
    });
    // Reserve before contacting Nave. An ambiguous network result must never start a second intent.
    try {
        const amount = { currency: "ARS", value: qr.amount.toFixed(2) };
        const response = await naveRequest(config, "/integrations/payment_requests/static_qr", {
            external_payment_id: id, seller: { pos_id: config.posId }, duration_time: 600,
            transactions: [{ qr_amount: "close", amount, products: [{ name: "Cobro MACCELL", quantity: 1, unit_price: amount }] }],
        }, request);
        if (!response.ok) {
            if ([400, 401, 403, 422].includes(response.status)) {
                await db.naveCheckout.updateMany({ where: { id, status: "CREATING" }, data: { status: "FAILED", activeSlot: null } });
                throw new NaveError("Nave rechazó la creación del cobro.");
            }
            throw new Error("Respuesta incierta");
        }
        const intent = z.object({ id: z.uuid(), external_payment_id: z.literal(id) }).parse(await response.json());
        await db.naveCheckout.updateMany({ where: { id, status: "CREATING" }, data: { status: "PENDING", intentId: intent.id } });
    } catch (e) {
        if (e instanceof NaveAuthError) {
            await db.naveCheckout.updateMany({ where: { id, status: "CREATING" }, data: { status: "FAILED", activeSlot: null } });
            throw e;
        }
        if (await db.naveCheckout.count({ where: { id, status: "FAILED" } })) throw e;
        await db.naveCheckout.updateMany({ where: { id, status: "CREATING" }, data: { status: "REVIEW" } });
    }
    return id;
}

async function issueInvoice(ticket: NaveCheckout, saleId: string) {
    const cart = cartSchema.parse(ticket.cart);
    const invoice = cart.invoiceData;
    if (!invoice || ticket.environment !== "produccion") return;
    // A process crash after this claim requires fiscal reconciliation before reissuing.
    const claim = await db.naveCheckout.updateMany({ where: { id: ticket.id, fiscalState: "REQUESTED" }, data: { fiscalState: "REVIEW" } });
    if (!claim.count) return;
    try {
        const result = await generateAfipInvoiceForSale({ ...cart, invoiceData: { ...invoice, salesPoint: ACTIVE_ISSUER.salesPoint } }, ticket.branchId, ACTIVE_ISSUER.billingEntity);
        await db.$transaction([
            db.saleInvoice.create({ data: { saleId, invoiceType: invoice.invoiceType, customerName: invoice.customerName,
                customerDocType: invoice.docType, customerDoc: invoice.docNumber, customerAddress: invoice.customerAddress,
                invoiceNumber: result.voucherNumber, cae: result.cae, caeExpiresAt: result.caeExpiresAt || new Date(),
                netAmount: result.totalNet, vatAmount: result.totalVat, totalAmount: cart.total, billingEntity: ACTIVE_ISSUER.billingEntity } }),
            db.naveCheckout.update({ where: { id: ticket.id }, data: { fiscalState: "ISSUED" } }),
        ]);
    } catch { console.error("Factura de venta Nave pendiente de revisión", ticket.id); }
}

export async function finishNaveCheckout(environment: string, external: string | null, paymentId: string, request = fetch) {
    if (!external) {
        // Some notifications carry only the payment ID. Resolve its reference from Nave itself.
        const active = await db.naveCheckout.findFirst({ where: { environment, activeSlot: { not: null } } });
        if (!active) return;
        const config = naveEnvironmentConfig();
        if (environment !== config.environment) throw new NaveError("Ambiente de Nave incompatible.");
        const response = await naveRequest(config, "/integrations/payments/" + encodeURIComponent(paymentId), undefined, request);
        if (!response.ok) throw new NaveError("No se pudo consultar la referencia del pago.");
        const details = z.object({ id: z.literal(paymentId), external_payment_id: z.string().nullish() }).parse(await response.json());
        external = details.external_payment_id ?? null;
        if (!external) return;
    }
    const ticket = await db.naveCheckout.findFirst({ where: { id: external, environment } });
    if (!ticket) return;
    if (ticket.saleNumber) {
        if (ticket.fiscalState === "REQUESTED" && ticket.environment === "produccion") {
            const sale = await db.sale.findUniqueOrThrow({ where: { saleNumber: ticket.saleNumber }, select: { id: true } });
            await issueInvoice(ticket, sale.id);
        }
        return;
    }
    const config = naveConfig(ticket.branchId);
    if (config.environment !== environment || config.posId !== ticket.posId) throw new NaveError("Cambió la configuración del POS.");
    const verified = await readApprovedPayment(config, paymentId, Number(ticket.amountCents) / 100, request);
    if (verified.external !== ticket.id || !verified.intent || (ticket.intentId && verified.intent !== ticket.intentId))
        throw new NaveError("El pago pertenece a otra intención.");
    const { data } = saleData(cartSchema.parse(ticket.cart));
    const result = await db.$transaction(async tx => {
        const locked = await tx.naveCheckout.updateMany({ where: { id: ticket.id, saleNumber: null, OR: [{ intentId: verified.intent }, { intentId: null }] },
            data: { intentId: verified.intent, status: "PAID" } });
        if (!locked.count) return;
        const shift = await tx.cashShift.updateMany({ where: { id: ticket.shiftId, status: "OPEN" }, data: { updatedAt: new Date() } });
        if (!shift.count) throw new NaveError("La caja del ticket está cerrada. Revisá el pago.");
        const result = await writeSale(tx, data, ticket.vendorId, ticket.branchId, null, 0, 0);
        const payment = await tx.salePayment.findFirstOrThrow({ where: { saleId: result.transactionResult.saleId, method: "MERCADOPAGO" } });
        await tx.navePaymentLink.create({ data: { environment, paymentId, salePaymentId: payment.id, amountCents: verified.amountCents, posId: ticket.posId, linkedBy: ticket.vendorId } });
        await tx.naveCheckout.update({ where: { id: ticket.id }, data: { saleNumber: result.transactionResult.saleNumber, activeSlot: null,
            fiscalState: data.invoiceData ? "REQUESTED" : null } });
        return result;
    }).catch(async (error: unknown) => {
        await db.naveCheckout.updateMany({ where: { id: ticket.id, saleNumber: null }, data: { status: "PAID_REVIEW" } });
        throw error;
    });
    if (result) {
        await issueInvoice(ticket, result.transactionResult.saleId);
        await sendPostSaleNotifications(result.transactionResult, ticket.vendorId, ticket.branchId, result.negativeStockItems);
    }
}

export async function refreshNaveCheckout(ticket: NaveCheckout, request = fetch) {
    if (!ticket.activeSlot || !ticket.intentId) return;
    const config = naveConfig(ticket.branchId);
    if (config.environment !== ticket.environment || config.posId !== ticket.posId) throw new NaveError("Configuración de POS incompatible.");
    const response = await naveRequest(config, "/integrations/payment_requests/" + ticket.intentId, undefined, request);
    if (!response.ok) throw new NaveError("Nave no respondió a la consulta.");
    const intent = z.object({ id: z.literal(ticket.intentId), external_payment_id: z.literal(ticket.id), status: z.object({ name: z.string() }),
        payment_attempts: z.object({ payments: z.array(z.object({ payment_id: z.string(), status: z.string() })).nullish() }).nullish(),
    }).parse(await response.json());
    const approved = intent.payment_attempts?.payments?.find(p => p.status === "APPROVED");
    if (approved) await finishNaveCheckout(ticket.environment, ticket.id, approved.payment_id, request);
    else if (["EXPIRED", "CANCELLED", "CANCELED"].includes(intent.status.name))
        await db.naveCheckout.updateMany({ where: { id: ticket.id, saleNumber: null }, data: { status: "EXPIRED", activeSlot: null } });
}

export async function recoverNaveIntent(ticket: NaveCheckout, intentId: string, request = fetch) {
    if (!["CREATING", "REVIEW"].includes(ticket.status) || !z.uuid().safeParse(intentId).success)
        throw new NaveError("Revisá el ID de la intención pendiente.");
    const config = naveConfig(ticket.branchId);
    if (config.environment !== ticket.environment || config.posId !== ticket.posId) throw new NaveError("Configuración de POS incompatible.");
    const response = await naveRequest(config, "/integrations/payment_requests/" + intentId, undefined, request);
    if (!response.ok) throw new NaveError("Nave no encontró la intención.");
    const intent = z.object({ id: z.literal(intentId), external_payment_id: z.literal(ticket.id),
        seller: z.object({ pos_id: z.uuid() }) }).safeParse(await response.json());
    if (!intent.success || intent.data.seller.pos_id.toLowerCase() !== ticket.posId)
        throw new NaveError("La intención pertenece a otro ticket o sucursal.");
    await db.naveCheckout.updateMany({ where: { id: ticket.id, saleNumber: null, intentId: null },
        data: { intentId, status: "PENDING" } });
    await refreshNaveCheckout(await db.naveCheckout.findUniqueOrThrow({ where: { id: ticket.id } }), request);
}
