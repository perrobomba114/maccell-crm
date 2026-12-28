import type { Prisma } from "@prisma/client";
import { canIdentifyModule, isModulePurchase, isScreenPart, modelMatches, supplierReminderPrefix } from "./module-supplier";

export class ModuleCatalogUnavailableError extends Error {}

export async function checkModuleSupplier(tx: Prisma.TransactionClient, repair: {
    id: string; ticketNumber: string; deviceModel: string; deviceBrand: string;
}, technicianId: string, returned: string[], boughtModule: boolean) {
    const purchases = await tx.repairExternalPurchase.findMany({ where: { repairId: repair.id },
        select: { description: true, supplier: true } });
    if (purchases.some(p => p.supplier.trim() && isModulePurchase(p.description, repair.deviceModel, repair.deviceBrand))) return null;
    const canSelect = purchases.some(p => p.supplier.trim() && canIdentifyModule(p.description));
    const message = canSelect
        ? "Si el módulo ya está cargado con otro código, elegí la compra en Origen del módulo. Si falta, agregala."
        : `Reparación #${repair.ticketNumber}: no cargaste dónde compraste el módulo. Agregá el proveedor antes de finalizar.`;
    const externalOnly = boughtModule ? message : null;
    const assigned = await tx.repairPart.findMany({ where: { repairId: repair.id, id: { notIn: returned } },
        select: { sparePart: { select: { name: true, category: { select: { name: true } } } } } });
    if (assigned.some(p => isScreenPart(p.sparePart.name) || isScreenPart(p.sparePart.category?.name ?? ""))) return externalOnly;

    const matches = (name: string) => modelMatches(repair.deviceModel, repair.deviceBrand, name);
    const local = await tx.$queryRaw<{ name: string }[]>`
        SELECT s.name FROM spare_parts s LEFT JOIN categories c ON c.id = s."categoryId"
        WHERE s."deletedAt" IS NULL AND (s."stockLocal" > 0 OR s."stockDepot" > 0)
          AND (coalesce(c.name, '') || ' ' || s.name) ~* '(^|[^a-z])(m[oó]dulos?|pantallas?|displays?|incell|amoled|oled|lcd)([^a-z]|$)'`;
    if (local.some(p => matches(p.name))) return externalOnly;

    const testParts = await tx.$queryRaw<{ descripcion: string; nota: string; fresh: boolean }[]>`
        SELECT descripcion, coalesce(original->>'observaciones','') AS nota, actualizado >= now() - interval '36 hours' AS fresh
        FROM catalogo_proveedores.ofertas WHERE proveedor='Módulo de prueba' AND categoria='modulos'`;
    if (testParts.some(p => p.fresh && matches(p.descripcion) && !/no (?:da imagen|funciona|imagen|se reconoce el modelo)|sin imagen|flex cortado|quemado/i.test(p.nota))) return externalOnly;
    if (!testParts.length || testParts.some(row => !row.fresh) || !repair.deviceModel.trim()) {
        if (boughtModule) return message;
        throw new ModuleCatalogUnavailableError("No se pudo verificar el catálogo de módulos de prueba. Reintentá cuando esté actualizado.");
    }

    if (canSelect) return message;
    const id = supplierReminderPrefix + repair.id;
    const inserted = await tx.repairObservation.createMany({ skipDuplicates: true,
        data: [{ id, repairId: repair.id, userId: technicianId, content: message }] });
    if (inserted.count) await tx.$queryRaw`SELECT pg_notify('maccell_openbot_repairs', ${id})::text`;
    return message;
}

export function trialModuleId(repairId: string) {
    return "trial_module_" + repairId;
}

export async function recordTrialModule(tx: Prisma.TransactionClient, repairId: string, userId: string) {
    await tx.repairObservation.createMany({
        skipDuplicates: true,
        data: [{
            id: trialModuleId(repairId), repairId, userId,
            content: "Módulo de prueba registrado para uso temporal, sin compra ni consumo de stock.",
        }],
    });
}
