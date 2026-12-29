"use server";

import { getCurrentUser } from "@/actions/auth-actions";
import { db } from "@/lib/db";
import { isInvoicingPaused } from "@/lib/invoice-control";

export async function readInvoicePause() {
    const caller = await getCurrentUser();
    if (!caller || !["ADMIN", "VENDOR"].includes(caller.role)) throw new Error("No autorizado.");
    return isInvoicingPaused();
}

export async function setInvoicePause(paused: boolean) {
    const caller = await getCurrentUser();
    if (caller?.role !== "ADMIN" || typeof paused !== "boolean") throw new Error("No autorizado.");
    const result = await db.invoiceControl.update({
        where: { id: 1 },
        data: { paused, updatedById: caller.id },
    });
    return result.paused;
}
