import React from "react";
import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AdminRepairsList } from "@/components/repairs/components/AdminRepairsList";

Object.assign(globalThis, { React });
const noop = () => {};

for (const [label, isWarranty, warrantyRejected, color] of [
    ["rechazada", false, true, "text-red-600"],
    ["vigente", true, false, "text-yellow-600"],
    ["común", false, false, ""],
] as const) {
    test(`boleta de reparación ${label} en escritorio y móvil`, () => {
        const repair = {
            id: "test", branchId: "sucursal", ticketNumber: "TEST-1", createdAt: "2026-12-01",
            statusId: 1, status: { name: "Cerrada", color: "gray" }, customer: { name: "Prueba" },
            deviceBrand: "Marca", deviceModel: "Modelo", estimatedPrice: null,
            isWarranty, warrantyRejected, isWet: warrantyRejected,
        };
        const html = renderToStaticMarkup(<AdminRepairsList repairs={[repair]} isPending={false}
            loadingRepairAction={null} setViewRepair={noop} setImageRepair={noop}
            setLoadingRepairAction={noop} setDeleteId={noop} getRepairByIdAction={async () => null}
            currencyFormatter={new Intl.NumberFormat("es-AR")}
            router={{ push: noop, replace: noop, back: noop, forward: noop, refresh: noop, prefetch: noop }}
        />);
        const tickets = [...html.matchAll(/<[^>]+>(?:#)?TEST-1</g)].map(match => match[0]);
        assert.equal(tickets.length, 2);
        for (const ticket of tickets) {
            if (color) assert.ok(ticket.includes(color), ticket);
            else assert.doesNotMatch(ticket, /text-(red|yellow|amber)-/);
            assert.equal(ticket.includes("Garantía rechazada por el técnico"), warrantyRejected);
        }
    });
}
