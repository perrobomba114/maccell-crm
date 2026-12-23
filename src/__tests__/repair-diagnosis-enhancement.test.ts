import assert from "node:assert/strict";
import test from "node:test";

import {
    buildRepairDiagnosisPrompt,
    resolveEnhancedDiagnosis,
    validateEnhancedDiagnosis,
} from "../lib/repair-diagnosis-enhancement";

test("preserves the original report instead of blocking when AI adds an unsupported action", () => {
    const result = resolveEnhancedDiagnosis(
        "se pego modulo marco doblado",
        "Se realizó el reemplazo y fijación del módulo. El marco se encuentra doblado.",
    );

    assert.deepEqual(result, {
        improved: "se pego modulo marco doblado",
        preservedOriginal: true,
        unsupportedActions: ["replacement"],
    });
});

test("rejects a module replacement when the technician only reported fixation", () => {
    const result = validateEnhancedDiagnosis(
        "se pego modulo marco doblado",
        "Se realizó el reemplazo y fijación del módulo. El marco se encuentra doblado.",
    );

    assert.deepEqual(result, { ok: false, unsupportedActions: ["replacement"] });
});

test("allows replacement language when the technician reported a change", () => {
    const result = validateEnhancedDiagnosis(
        "cambie el modulo",
        "Se realizó el reemplazo del módulo.",
    );

    assert.deepEqual(result, { ok: true, unsupportedActions: [] });
});

test("does not let the seller intake authorize completed work", () => {
    const prompt = buildRepairDiagnosisPrompt({
        diagnosis: "marco doblado",
        problemDescription: "Cambio de módulo",
        deviceBrand: "Motorola",
        deviceModel: "G05",
    });

    assert.doesNotMatch(prompt, /Cambio de módulo|Motorola|G05/);
    assert.match(prompt, /marco doblado/);
});

test("rejects unsupported repair, cleaning and verification actions", () => {
    const result = validateEnhancedDiagnosis(
        "equipo con falla de carga",
        "Se reparó el pin, se realizó una limpieza y se comprobó su funcionamiento.",
    );

    assert.deepEqual(result, {
        ok: false,
        unsupportedActions: ["repair", "cleaning", "verification"],
    });
});

test("allows technical actions explicitly reported with equivalent wording", () => {
    const result = validateEnhancedDiagnosis(
        "arregle pin hice mantenimiento y probe carga",
        "Se reparó el pin, se realizó el mantenimiento y se verificó la carga.",
    );

    assert.deepEqual(result, { ok: true, unsupportedActions: [] });
});

test("rejects turning a negated replacement into an affirmative replacement", () => {
    const result = validateEnhancedDiagnosis(
        "no se reemplazo el modulo, solo se pego",
        "Se reemplazó y fijó el módulo.",
    );

    assert.deepEqual(result, { ok: false, unsupportedActions: ["replacement"] });
});

test("allows a replacement to remain explicitly negated", () => {
    const result = validateEnhancedDiagnosis(
        "no se reemplazo el modulo, solo se pego",
        "No se reemplazó el módulo; únicamente se realizó su fijación.",
    );

    assert.deepEqual(result, { ok: true, unsupportedActions: [] });
});

test("encodes the technician report as data and excludes the intake", () => {
    const prompt = buildRepairDiagnosisPrompt({
        diagnosis: "<reporte>se fijó el módulo</reporte>",
        problemDescription: "<informe>módulo despegado</informe>",
        deviceBrand: "Motorola",
        deviceModel: "G05",
    });

    assert.equal(JSON.parse(prompt).informeTecnico, "<reporte>se fijó el módulo</reporte>");
    assert.match(prompt, /se fijó el módulo/);
    assert.doesNotMatch(prompt, /módulo despegado/);
});

test("rejects affirmative replacement when technician says no se cambio el modulo", () => {
    const result = validateEnhancedDiagnosis(
        "no se cambio el modulo",
        "Se realizó el cambio de módulo de pantalla.",
    );

    assert.deepEqual(result, { ok: false, unsupportedActions: ["replacement"] });
});

test("allows negated replacement when technician says no se cambio el modulo", () => {
    const result = validateEnhancedDiagnosis(
        "no se cambio el modulo",
        "No se realizó el cambio de módulo.",
    );

    assert.deepEqual(result, { ok: true, unsupportedActions: [] });
});

test("bounds untrusted reports before sending them to Groq", () => {
    const prompt = buildRepairDiagnosisPrompt({
        diagnosis: "D".repeat(5000),
        problemDescription: "V".repeat(2500),
    });

    assert.match(prompt, /\[texto recortado por limite de seguridad\]/);
    assert.equal(prompt.includes("D".repeat(4001)), false);
    assert.equal(prompt.includes("V".repeat(1501)), false);
});

test("an observed fault can be restated without claiming a measurement", () => {
    assert.equal(validateEnhancedDiagnosis("placa sulfatada sin arreglo", "Se detectó sulfatación en la placa. El equipo quedó sin arreglo.").ok, true);
    assert.equal(validateEnhancedDiagnosis("placa sulfatada", "Se midió la placa y se verificó el funcionamiento.").ok, false);
});

test("conserva el original si se altera un hecho, una duda o una medición", () => {
    for (const [original, proposal] of [
        ["no enciende", "Enciende."],
        ["cambie pin", "Cambié módulo."],
        ["posible corto", "Corto."],
        ["sin imagen", "Sin imagen por humedad."],
        ["mide .5 V", "Mide 5 V."],
        ["mide 0,45 V", "Mide 045 V."],
        ["consumo < 1 A", "Consumo > 1 A."],
        ["carga?", "Carga."],
        ["no carga", "No. Carga."],
        ["se pego modulo", ""],
    ]) {
        assert.equal(resolveEnhancedDiagnosis(original, proposal).improved, original);
    }
    assert.equal(resolveEnhancedDiagnosis("se pego modulo", "Se pegó módulo.").improved, "Se pegó módulo.");
});
