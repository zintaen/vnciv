import assert from "node:assert/strict";
import { TIERS, tierOf, stepScale, scaleBar } from "./tiers.js";

// the owner's bounds (2026-12-06): Quốc gia < 0.4 ≤ Vùng < 1.5 ≤ Tỉnh < 6 ≤ Thành phố < 30 ≤ Phố
assert.deepEqual([0.39, 0.4, 1.49, 1.5, 5.9, 6, 29.9, 30, 160].map(tierOf), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
for (const [i, t] of TIERS.entries()) assert.equal(tierOf(t.rep), i, t.id); // each tier's landing scale is in it

const cam = (scale, extra = {}) => ({ scale, fitScale: 0.25, clampScale: (s) => Math.min(40, Math.max(0.15, s)), ...extra });
assert.equal(stepScale(cam(1), 1), 3); // Vùng → Tỉnh
assert.equal(stepScale(cam(1), -1), 0.25); // Vùng → Quốc gia: the home view
assert.equal(stepScale(cam(40), 1), null); // Phố: nothing further in
assert.equal(stepScale(cam(0.25), -1), null);
assert.equal(stepScale(cam(1, { zoomTarget: { scale: 3 } }), 1), 13); // counted from the easing zoom's target
assert.equal(stepScale(cam(35), 1), null); // Phố, past its rep at the 2D limit (40): clamped, no move
assert.equal(stepScale(cam(35, { clampScale: (s) => Math.min(160, s) }), -1), 13);

const b = scaleBar(40); // 5 m a css px
assert.equal(b.label, "200 m"); assert.ok(b.px <= 96 && b.px > 30);
assert.equal(scaleBar(0.2).label, "50 km");
console.log("tiers: ok");
