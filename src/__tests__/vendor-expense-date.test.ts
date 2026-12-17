import assert from "node:assert/strict";
import test from "node:test";
import { vendorExpenseDate } from "../lib/vendor-expense-date";

test("Mis Gastos cambia de día a medianoche argentina incluso a fin de año", () => {
    for (const time of ["20:59:59", "21:00:00", "23:00:00", "23:59:59.999"]) {
        assert.equal(vendorExpenseDate({}, new Date(`2026-12-31T${time}-03:00`)), "2026-12-31", time);
    }
    assert.equal(vendorExpenseDate({}, new Date("2027-01-01T00:00:00-03:00")), "2027-01-01");
});

test("Mis Gastos conserva la fecha elegida y la vista completa", () => {
    const now = new Date("2026-12-17T22:00:00-03:00");
    assert.equal(vendorExpenseDate({ date: "2026-12-10" }, now), "2026-12-10");
    assert.equal(vendorExpenseDate({ view: "all" }, now), undefined);
});
