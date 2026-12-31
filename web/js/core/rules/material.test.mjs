// node web/js/core/rules/material.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fail, meets, passes, through, WAYS, skirt } from "./material.js";
import { between, CLASSES } from "./solid.js";
const D = JSON.parse(readFileSync(new URL("../../../data/game/physics.json", import.meta.url))), M = Object.fromEntries(Object.entries(D.materials).map(([k, m]) => [k, Object.fromEntries(Object.entries(m).map(([f, o]) => [f, o.v ?? o]))]));
const S = ["solid", "soft", "granular", "liquid", "gas"];
for (const [k, m] of Object.entries(M)) {
  assert(S.includes(m.state) && WAYS.includes(m.fails) && m.thick > 0 && m.density > 0, k); assert(m.through == null || m.through > (m.holds || 0), k);
  let last = 0; for (let J = 0; J < 1e6; J = J * 2 + 1) { const { degree, stays } = fail(m, J, 1); assert(degree >= last && degree <= 1 && stays <= degree, `${k} at ${J} J`); last = degree; assert(degree >= fail(m, J, 1, m.thick * 2).degree && degree >= fail(m, J, 2).degree, `${k}: thicker or wider is marked no more`); }
  assert.equal(last, k === "flesh" ? 0 : 1, k);
}
for (const k of Object.values(D.kinds)) assert(M[k.material]?.state === "solid", k.name);
assert(Math.abs(through(M.brick, 0.11) - 20000) < 1e-6 && Math.abs(through(M.brick, 0.22) - 60000) < 1e-6);
assert(fail(M.glass, 30, 0.1).stays > 0.5 && fail(M.steel, 30, 0.1).stays < 0.01, "what breaks a pane hardly marks a sheet");
assert.deepEqual([fail(M.plastic, 500, 0.1).stays, fail(M.plastic, 5000, 0.1).stays], [0, 1], "it springs back until it is through"); assert(fail(M.plastic, 500, 0.1).degree > 0);
assert.equal(fail(M.water, 1e5, 1).stays, 0); assert.equal(fail(M.flesh, 1e9, 0.01).degree, 0, "nobody is wounded");
assert.deepEqual(S.map((s) => passes("solid", s)), ["blocks", "bends", "sinks", "drags", "swirls"]); assert.equal(passes("solid", undefined), "blocks");
for (const a in CLASSES) for (const b in CLASSES) for (const s of S) for (const t of S) { const w = between(a, b); assert.equal(meets(a, b, s, t), meets(b, a, t, s)); if (w === "blocks" || w === "pushes") assert.equal(meets(a, b, s, t), w, `${a} ${b}: nothing that is stopped may pass`); }
assert.equal(meets("person", "fluid", "soft", "liquid"), "drags"); assert.equal(meets("vehicle", "plant", "solid", "soft"), "bends");
{ const wall = (x, y) => y > 1 && !(x > 4 && x < 5); // a wall y = 1 with an opening
  assert.deepEqual([skirt(0, 0.9, 0.1, 0.2, wall), skirt(4.5, 0.9, 0.1, 0.2, wall), skirt(0, 2, 0.1, 0.2, wall), skirt(0, 0, 0.1, 0.2, wall)], [[0.1, 0], [0.1, 0.2], [0.1, 0.2], [0.1, 0.2]]); }
console.log("material: ok");
