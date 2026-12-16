import assert from "node:assert/strict";
import test from "node:test";
import type { Prisma } from "@prisma/client";
import { isScreenRepair, isModulePurchase, isScreenPart, modelMatches, needsModuleCheck } from "../lib/repairs/module-supplier";
import { checkModuleSupplier } from "../lib/repairs/module-supplier-check";
import { REPAIR_STATUS as S } from "../lib/repairs/status";

test("el cierre OK de pantalla se controla; un diagnóstico o no reparado requiere compra declarada", () => {
    assert.ok(needsModuleCheck(S.OK, S.OK, isScreenPart("Cambio de módulo OLED"), false));
    for (const status of [S.DIAGNOSED, S.NO_REPAIR]) {
        assert.equal(needsModuleCheck(status, S.OK, true, false), false);
        assert.ok(needsModuleCheck(status, S.OK, false, true));
    }
    assert.equal(needsModuleCheck(S.OK, S.OK, isScreenPart("Cambio de batería"), false), false);
    assert.ok(modelMatches("Galaxy A51", "Samsung", "A51 C/M"));
    assert.equal(modelMatches("Edge 30", "Motorola", "Moto EDGE 30 PRO"), false);
    assert.equal(modelMatches("A5", "Samsung", "A51"), false);
});

test("solo avisa una vez, al responsable; una batería externa no acredita la compra del módulo", async () => {
    const receipts = new Set<string>();
    const purchases = [{ description: "Batería", supplier: "VG" }];
    const tests = [{ descripcion: "A51", nota: "", fresh: true }];
    const stock: {name: string; category: {name: string}}[] = [];
    let signals = 0;
    const tx = {
        repairExternalPurchase: { findMany: async () => purchases },
        repairPart: { findMany: async () => [] },
        $queryRaw: async (sql: TemplateStringsArray) => {
            if (sql[0].includes("pg_notify")) { signals++; return []; }
            return sql[0].includes("FROM spare_parts") ? stock : tests;
        },
        repairObservation: { createMany: async ({data: [row]}: {data: {id: string; userId: string}[]}) => {
            assert.equal(row.userId, "responsable");
            const count = Number(!receipts.has(row.id)); receipts.add(row.id); return { count };
        } },
    } as unknown as Prisma.TransactionClient;
    const check = (bought = false) => checkModuleSupplier(tx, {id: "abc", ticketNumber: "MAC3-TEST", deviceModel: "A51", deviceBrand: "Samsung"}, "responsable", [], bought);
    assert.equal(await check(), null);
    tests.push({ descripcion: "Otro modelo", nota: "", fresh: false });
    assert.equal(await check(), null);
    tests.pop();
    tests[0].nota = "no da imagen";
    stock.push({name: "SAMSUNG A51", category: {name: "Modulos"}});
    assert.equal(await check(), null);
    assert.match(await check(true) ?? "", /MAC3-TEST/);
    assert.equal(signals, 0);
    tests[0].fresh = false;
    assert.equal(await check(), null);
    tests[0].fresh = true;
    stock.pop();
    assert.match(await check() ?? "", /MAC3-TEST/);
    assert.match(await check() ?? "", /MAC3-TEST/);
    assert.equal(signals, 1);
    purchases.push({description: "Módulo OLED A51", supplier: "VG"});
    assert.equal(await check(), null);
    assert.equal(signals, 1);
});

test("reconoce la carga original del Note 13 sin confundir otra pieza o variante", () => {
    assert.ok(isModulePurchase("xiaomi note 13 4g", "NOTE 13", "Redmi"));
    for (const other of ["Batería Xiaomi Note 13 4G", "Flex Note 13", "Note 13 Pro 4G", "Note 13S", "Note 130"]) {
        assert.equal(isModulePurchase(other, "NOTE 13", "Redmi"), false);
    }
    assert.equal(isModulePurchase("Xiaomi Note 13 5G", "Note 13 4G", "Redmi"), false);
});

test("reconoce el módulo G42 original sin confundir la batería ni otra variante", () => {
    assert.ok(isModulePurchase("g42 original", "G42", "Motorola"));
    for (const other of ["bateria g42", "bateria g42 original", "G42 Pro original"]) {
        assert.equal(isModulePurchase(other, "G42", "Motorola"), false);
    }
});

test("la compra VG identificada por el código J400 acredita el módulo del Galaxy J4", () => {
    assert.ok(isModulePurchase("j400", "J4", "Samsung "));
    assert.ok(isModulePurchase("SM-J400", "Galaxy J4", "Samsung"));
    for (const description of ["Batería J400", "flex J400", "j410", "J4000"]) {
        assert.equal(isModulePurchase(description, "J4", "Samsung"), false);
    }
    assert.equal(isModulePurchase("j400", "J4 Plus", "Samsung"), false);
    assert.equal(isModulePurchase("j400", "J4", "Otra marca"), false);
});

test("G85 con pantalla trizada excluida del trabajo de botón y carga", () => {
    const ingreso = "Boton power,carga inusual.pantalla trizada(no cambiar modulo)";
    assert.equal(isScreenRepair(ingreso, "Se reparó el botón power"), false);
    assert.equal(isScreenRepair(ingreso, "Se cambió el módulo"), true);
    assert.equal(isScreenRepair("Cambio de pantalla", "Trabajo realizado"), true);
});

test("el daño observado al ingreso no acredita un cambio de pantalla", () => {
    const ingreso = "Revisar placa de carga / enciende, pero no carga / pantalla dañada, marco doblado";
    assert.equal(isScreenRepair(ingreso, "Se reparó la placa de carga"), false);
    assert.equal(isScreenRepair(ingreso, "Se instaló un módulo nuevo"), true);
    assert.equal(isScreenRepair("Reemplazar el display", "Trabajo realizado"), true);
});

test("describir el daño de pantalla en el informe de una reparación de carga no pide proveedor", () => {
    const ingreso = "No carga / pantalla dañada, marco doblado";
    assert.equal(isScreenRepair(ingreso, "Se reparó la placa de carga. Pantalla dañada al ingreso."), false);
    assert.equal(isScreenRepair(ingreso, "Se cambió el display"), true);
});

test("el G15 reconoce el módulo G05 de Mobil Rep sin volver a cargar la compra", async () => {
    const tx = {
        repairExternalPurchase: { findMany: async () => [{ description: "g05", supplier: "Mobil Rep" }] },
    } as unknown as Prisma.TransactionClient;
    assert.equal(await checkModuleSupplier(tx, {
        id: "test", ticketNumber: "MAC1-TEST", deviceModel: "G15", deviceBrand: "Motorola ",
    }, "tecnico", [], false), null);
    assert.ok(isModulePurchase("Moto E15 original", "Moto G15", "Motorola"));
    for (const other of ["Batería G05", "flex de pantalla G05", "flex G05", "G05 Pro", "G5", "G050"]) {
        assert.equal(isModulePurchase(other, "G15", "Motorola"), false);
    }
    assert.equal(isModulePurchase("g05", "G15 Power", "Motorola"), false);
    assert.equal(isModulePurchase("g05", "G15", "Otra marca"), false);
});

test("acepta códigos compartidos del catálogo solo dentro de su familia", () => {
    assert.ok(isModulePurchase("g04", "G24", "Motorola"));
    assert.ok(isModulePurchase("poco x3", "POCO X3 PRO", "Xiaomi"));
    assert.ok(isModulePurchase("redmi a5", "C71", "Poco "));
    assert.equal(isModulePurchase("Batería g04", "G24", "Motorola"), false);
    assert.equal(isModulePurchase("g04", "G15", "Motorola"), false);
    assert.equal(isModulePurchase("redmi a5", "C71", "Realme"), false);
    assert.equal(isModulePurchase("poco x3", "POCO X3 GT", "Xiaomi"), false);
});

test("Motorola E7 y E7i Power reconocen la misma compra de módulo", () => {
    assert.ok(isModulePurchase("E7", "E7I POWER ", "Motorola "));
    assert.ok(isModulePurchase("Moto E7i Power original", "E7", "Moto"));
    for (const other of ["E7 Plus", "E7 Power", "Batería E7", "E70"]) {
        assert.equal(isModulePurchase(other, "E7i Power", "Motorola"), false);
    }
    assert.equal(isModulePurchase("E7", "E7i Power", "Otra marca"), false);
});
