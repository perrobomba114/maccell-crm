import type { Prisma } from "@prisma/client";
import { isScreenPart, modelMatches, supplierReminderPrefix } from "./module-supplier";

export async function checkModuleSupplier(tx: Prisma.TransactionClient, repair: {
    id: string; ticketNumber: string; deviceModel: string; deviceBrand: string;
}, technicianId: string, returned: string[], boughtModule: boolean) {
    const purchases = await tx.repairExternalPurchase.findMany({ where: { repairId: repair.id },
        select: { description: true, supplier: true } });
    if (purchases.some(p => p.supplier.trim() && (isScreenPart(p.description) ||
        p.description.trim().toLowerCase() === repair.deviceModel.trim().toLowerCase()))) return null;
    const message = `Reparación #${repair.ticketNumber}: no cargaste dónde compraste el módulo. Agregá el proveedor antes de finalizar.`;
    const externalOnly = boughtModule ? message : null;
    const assigned = await tx.repairPart.findMany({ where: { repairId: repair.id, id: { notIn: returned } },
        select: { sparePart: { select: { name: true, category: { select: { name: true } } } } } });
    if (assigned.some(p => isScreenPart(p.sparePart.category?.name || p.sparePart.name))) return externalOnly;

    const testParts = await tx.$queryRaw<{ descripcion: string; nota: string; fresh: boolean }[]>`
        SELECT descripcion, coalesce(original->>'observaciones','') AS nota, actualizado >= now() - interval '36 hours' AS fresh
        FROM catalogo_proveedores.ofertas WHERE proveedor='Módulo de prueba' AND categoria='modulos'`;
    if (!testParts.length || testParts.some(row => !row.fresh) || !repair.deviceModel.trim()) {
        throw new Error("No se pudo verificar el catálogo de módulos de prueba.");
    }
    const matches = (name: string) => modelMatches(repair.deviceModel, repair.deviceBrand, name);
    if (testParts.some(p => matches(p.descripcion) && !/no (?:da imagen|funciona|imagen|se reconoce el modelo)|sin imagen|flex cortado|quemado/i.test(p.nota))) return externalOnly;
    const local = await tx.$queryRaw<{ name: string }[]>`
        SELECT s.name FROM spare_parts s LEFT JOIN categories c ON c.id = s."categoryId"
        WHERE s."deletedAt" IS NULL AND (s."stockLocal" > 0 OR s."stockDepot" > 0)
          AND (coalesce(c.name, '') || ' ' || s.name) ~* '(^|[^a-z])(m[oó]dulos?|pantallas?|displays?|incell|amoled|oled|lcd)([^a-z]|$)'`;
    if (local.some(p => matches(p.name))) return externalOnly;

    const id = supplierReminderPrefix + repair.id;
    const inserted = await tx.repairObservation.createMany({ skipDuplicates: true,
        data: [{ id, repairId: repair.id, userId: technicianId, content: message }] });
    if (inserted.count) await tx.$queryRaw`SELECT pg_notify('maccell_openbot_repairs', ${id})::text`;
    return message;
}
