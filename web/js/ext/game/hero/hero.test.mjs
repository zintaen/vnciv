// node web/js/ext/game/hero/hero.test.mjs: a blow's measure, the landing pose's hips, the cape's star, width and distance from the body.
import assert from "node:assert/strict";
import { power } from "./blow.js";
import { POSES, drop } from "./pose.js";
import { star } from "../../../core/flag.js";
import { createCloth, WIDE, LONG } from "./cape.js";
import { raised } from "./fx.js";

{ const a = power("punch", 0), b = power("punch", 1), k = power("kick", 1); assert.ok(a.J < b.J && b.J < k.J && a.r < b.r); assert.ok(power("stamp", 0, 60).J > power("stamp", 0, 10).J); }
assert.ok(drop(POSES.land) > 0.25 && drop(POSES.land) < 0.5 && drop(POSES.hover) < 0.05);
{ const s = star(3); assert.ok(Math.abs(s[0][0]) < 1e-9 && Math.abs(s[0][1] + 0.6) < 1e-9, "one point straight up, a fifth of the width from the middle"); assert.ok(Math.abs(WIDE / LONG - 1.5) < 1e-9); }
{ // hanging, then 25 m/s from ahead: whole, wide, and clear of the body (a post of 0.13 m)
  const c = createCloth(), pins = Array.from({ length: c.C }, (_, i) => [(i / (c.C - 1) - 0.5) * 0.46, 1.45, -0.16]).flat(), out = (p) => { for (let i = c.C * 3; i < p.length; i += 3) { const d = Math.hypot(p[i], p[i + 2]); if (d < 0.13 && d > 1e-6) { p[i] *= 0.13 / d; p[i + 2] *= 0.13 / d; } } }; c.hold(Array.from({ length: c.C }, (_, i) => i));
  for (const v of [0, 25, 5]) {
    const end = (c.R - 1) * c.C * 3, wide = () => Math.hypot(...[0, 1, 2].map((q) => c.p[end + q] - c.p[end + (c.C - 1) * 3 + q])); let w = 0; for (let i = 0; i < 240; i++) { c.step(1 / 60, { pins, air: [0, 0, -v], out }); if (i >= 180) w += wide() / 60; } /* (it flutters: the last second's mean) */ let worst = 0; for (const [a, b, L, k] of c.links) if (k === 1) worst = Math.max(worst, Math.hypot(...[0, 1, 2].map((q) => c.p[a * 3 + q] - c.p[b * 3 + q])) / L - 1);
    assert.ok(worst < 0.3, `at ${v} m/s no thread stretches (${worst.toFixed(2)})`); assert.ok(w > WIDE * 0.5, /* (its sides hang in folds; that the star is wide: cape.test.mjs) */ `at ${v} m/s the hem is ${w.toFixed(2)} m wide`);
    for (let i = c.C * 3; i < c.p.length; i += 3) assert.ok(Math.hypot(c.p[i], c.p[i + 2]) > 0.125 && Number.isFinite(c.p[i + 1]));
    const drop = 1.45 - c.p[end + 21 + 1]; if (v === 25) assert.ok(drop < 0.4, `it streams behind (${drop.toFixed(2)})`); if (!v) assert.ok(drop > 0.75, `it hangs (${drop.toFixed(2)})`);
  }
}
assert.ok(raised("pave", 1).much < raised("pave").much && raised("pave", 1).drops && !raised("park").drops);
console.log("ok hero");
{ // what is kept: the Independence Palace and a temple are, the street beside and a market are not
  const { readFileSync } = await import("node:fs"), { keeper } = await import("../landmarks.js"), reg = JSON.parse(readFileSync(new URL("../../../../data/game/landmarks.json", import.meta.url))), k = keeper(reg, "hcm", null), at = (n) => reg.landmarks.find((r) => r.scene === "hcm" && r.name.startsWith(n));
  for (const n of ["Dinh Độc Lập", "Đền Sri Mariamman", "Trụ sở Ủy ban"]) assert.ok(k(at(n).x, at(n).y), n); assert.ok(!k(446.4, 90.9)); assert.ok(!k(at("Chợ Bến Thành").x, at("Chợ Bến Thành").y));
  // the scene's own list: rows as the archive numbers them (delta lists) and grounds; the neighbour's front half a metre on is not theirs, and past the square nothing is known
  const { keptRings } = await import("../cities.js"), sq = (x) => [9, 0, x, 0, x + 8, 0, x + 8, 8, x, 8], C = { half_m: 100, buildings: [sq(0), sq(9), sq(20), sq(40)], buildings_ms: [sq(60)], kept: { b: [1, 2], ms: [0], ground: [[-50, -50, -30, -50, -30, -30, -50, -30]] } }; C.kept.rings = keptRings(C); const q = keeper(null, "x", null, C);
  assert.deepEqual([[4, 4], [13, 4], [24, 4], [44, 4], [64, 4], [-40, -40], [8.2, 4]].map((p) => q(...p)), [false, true, false, true, true, true, false]); assert.ok(q.knows(99, 0) && !q.knows(101, 0)); console.log("ok kept");
}
