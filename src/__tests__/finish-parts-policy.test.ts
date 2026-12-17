import assert from "node:assert/strict";
import test from "node:test";
import { finishPartsDecision, validateFinishParts } from "../lib/repairs/finish-parts-policy";
import { REPAIR_STATUS } from "../lib/repairs/status";

test("closing requires an explicit parts decision and a real assignment", () => {
    for (const status of [REPAIR_STATUS.OK, REPAIR_STATUS.NO_REPAIR, REPAIR_STATUS.DIAGNOSED, REPAIR_STATUS.WAITING_PARTS]) {
        assert.ok(validateFinishParts(status, null, 2));
        assert.ok(validateFinishParts(status, "true", 0));
        assert.equal(validateFinishParts(status, "true", 1), null);
        assert.equal(validateFinishParts(status, "false", 0), null);
        assert.ok(validateFinishParts(status, "false", 1));
        assert.ok(validateFinishParts(status, "", 0));
    }
});

test("pausing does not require a parts decision", () => {
    assert.equal(validateFinishParts(REPAIR_STATUS.PAUSED, null, 0), null);
});

test("el formulario exige destildar para cerrar sin piezas y respeta las asignaciones", () => {
    const S = REPAIR_STATUS;
    for (const status of [S.OK, S.NO_REPAIR, S.DIAGNOSED, S.WAITING_CONFIRMATION, S.WAITING_PARTS]) {
        const initial = finishPartsDecision(status, false, false);
        assert.equal(initial.partsRequired, true);
        assert.equal(initial.missingParts, true);
        for (const hasParts of [true, false]) {
            const decision = finishPartsDecision(status, hasParts, true);
            assert.equal(decision.missingParts, false);
            assert.equal(decision.partsRequired, hasParts);
            assert.equal(validateFinishParts(status, String(decision.partsRequired), Number(hasParts)), null);
        }
    }
    assert.equal(finishPartsDecision(S.PAUSED, false, false).missingParts, false);
});
