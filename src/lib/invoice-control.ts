import { db } from "@/lib/db";

export const PAUSE_MESSAGE = "Facturación pausada por Administración en todas las sucursales.";

export async function isInvoicingPaused() {
    const control = await db.invoiceControl.findUniqueOrThrow({ where: { id: 1 } });
    return control.paused;
}

export async function assertInvoicingEnabled(read = isInvoicingPaused) {
    if (await read()) throw new Error(PAUSE_MESSAGE);
}
