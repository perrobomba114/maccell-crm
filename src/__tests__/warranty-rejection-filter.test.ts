import assert from "node:assert/strict";
import test from "node:test";
import { buildWarrantyRejectionWhere, WARRANTY_REJECTION_PREFIX } from "../lib/repairs/warranty-rejection";

test("busca decisiones históricas por el autor y la fecha del rechazo", () => {
    const where = buildWarrantyRejectionWhere({ branchId: "a", technicianId: "tecnico", date: "2026-12-02" });
    assert.deepEqual(where.content, { startsWith: "Garantía rechazada por el técnico. Motivo: " });
    assert.equal(where.userId, "tecnico");
    assert.deepEqual(where.repair, { branchId: "a" });
    assert.deepEqual(where.createdAt, { gte: new Date("2026-12-02T03:00:00Z"), lte: new Date("2026-12-03T02:59:59.999Z") });
});

test("incluye rechazos de cualquier fecha por defecto y conserva el formato histórico", () => {
    assert.equal(buildWarrantyRejectionWhere({}).createdAt, undefined);
    assert.equal(WARRANTY_REJECTION_PREFIX + "Golpe posterior", "Garantía rechazada por el técnico. Motivo: Golpe posterior");
});
