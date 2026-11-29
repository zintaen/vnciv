// node web/js/ext/game/look/tier.test.mjs — device tiers and the adaptive quality ladder (look/tier.js).
import assert from "node:assert/strict";
import { classify, fromProbe, readPref, median, Adapt } from "./tier.js";
import { lodLevel, lodBands, lodFade } from "./lod.js";
import { readFileSync } from "node:fs";

// the stored choice: old values map onto the three options
assert.equal(readPref(null), "auto"); assert.equal(readPref("fx"), "auto"); assert.equal(readPref("plain"), "clean");
assert.equal(readPref("real"), "real"); assert.equal(readPref("bogus"), "auto");

// first guess
assert.equal(classify({ gpu: "Google SwiftShader" }).tier, "clean");
assert.equal(classify({ gpu: "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)", memory: 8, cores: 8 }).tier, "real");
assert.equal(classify({ gpu: "ANGLE (Apple, ANGLE Metal Renderer: Apple M2)", memory: 8, cores: 8 }).probe, true);
assert.equal(classify({ gpu: "Mali-G52 MC2", memory: 4, cores: 8, phone: true }).tier, "clean");
assert.equal(classify({ gpu: "Adreno (TM) 506", phone: true }).tier, "clean");
assert.equal(classify({ gpu: "Adreno (TM) 740", memory: 8, cores: 8, phone: true }).tier, "real");
assert.equal(classify({ gpu: "Apple GPU", memory: 4, cores: 6, phone: true }).tier, "clean"); // (iOS reports no memory: undefined → not this rule)
assert.equal(classify({ gpu: "Apple GPU", cores: 6, phone: true }).tier, "real");
assert.equal(classify({ gpu: "", memory: 2, cores: 8 }).tier, "clean");
assert.equal(classify({ gpu: "Intel(R) HD Graphics 520" }).tier, "clean");
assert.equal(classify({ gpu: "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics)", memory: 8, cores: 8 }).tier, "real");
assert.equal(classify().tier, "real"); // nothing known: the probe decides

assert.equal(median([5, 1, 3]), 3); assert.equal(median([4, 1, 3, 2]), 2.5);
assert.equal(fromProbe(9), "real"); assert.equal(fromProbe(15), "clean"); assert.equal(fromProbe(15, true), "real");

// adaptive: steady 30 fps keeps the state
const run = (a, s, interval, work = 5) => { let last = null; for (let t = 0; t < s * 1000; t += interval) { const r = a.frame(interval, work); if (r) last = r; } return last; };
let a = new Adapt({ tier: "real" });
assert.equal(run(a, 20, 33.3, 4), null);
assert.deepEqual(a.state, { tier: "real", scale: 1, ao: true, level: 0 });
// sustained 20 fps: resolution first, then AO, then the clean tier
a = new Adapt({ tier: "real" });
const seen = [];
for (let t = 0; t < 40000; t += 50) { const r = a.frame(50, 30); if (r) seen.push(`${r.tier}:${r.scale}:${r.ao ?? "-"}`); }
assert.deepEqual(seen.slice(0, 5), ["real:0.85:true", "real:0.72:true", "real:0.72:false", "clean:0.85:-", "clean:0.72:-"]);
// locked by the player's choice: never leaves its tier
a = new Adapt({ tier: "real", locked: true });
for (let t = 0; t < 60000; t += 50) a.frame(50, 30);
assert.equal(a.tier, "real"); assert.equal(a.state.level, 3);
// recovery with hysteresis: after a drop, the next step up waits longer than the first hold
a = new Adapt({ tier: "real" });
run(a, 3, 50, 30); assert.equal(a.state.scale, 0.85);
assert.equal(run(a, Adapt.UP_S + Adapt.COOL_S, 33.3, 3), null, "no step up within the doubled hold");
assert.equal(run(a, Adapt.UP_S * 2 + 1, 33.3, 3)?.scale, 1);
// clean that started clean never goes up to real; a clean that came from real may come back
a = new Adapt({ tier: "clean" });
assert.equal(run(a, 200, 33.3, 2), null);
// hidden tab / scene load gaps are skipped
a = new Adapt({ tier: "real" });
for (let k = 0; k < 50; k++) assert.equal(a.frame(900, 2), null);
// LOD level by projected size (look/lod.js over lod.json)
const man = JSON.parse(readFileSync(new URL("../../../../assets/game/lod.json", import.meta.url)));
const E = { radius: 10, lods: man.budgets.lod.map((l) => ({ level: l.level, screen: l.screen })) }, fov = Math.PI / 3;
const at = (dist, viewH = 1080, tier) => lodLevel(E, { dist, fovY: fov, viewH, tier }).level;
assert.equal(at(20), 0); // 20 m diameter at 20 m: fills the view
assert.equal(at(100), 1); // ~17 %
assert.equal(at(300), 2); // ~6 %
assert.equal(at(2000), 3);
assert.equal(at(20, 1080, "clean"), 1); // one coarser
assert.equal(at(2000, 1080, "clean"), 3); // (never past the last)
assert.ok(at(60, 540) <= at(60, 1080)); // smaller views switch sooner (finer per fraction)
// bands agree with lodLevel at every distance, both tiers; fades meet at the edges
for (const tier of ["real", "clean"]) {
  const B = lodBands(E, { fovY: fov, viewH: 1080, tier });
  for (let d = 1; d < 3000; d *= 1.07) assert.equal(B.find((b) => d >= b.from && d < b.to).level, at(d, 1080, tier), `${tier} ${d}`);
  for (let i = 1; i < B.length; i++) { const a = lodFade(B[i - 1]), b = lodFade(B[i]); assert.deepEqual([a[2], a[3]], [b[0], b[1]]); }
}
assert.deepEqual(lodFade({ from: 0, to: Infinity }), [0, 0, 0, 0]);
assert.ok(lodBands(E, { fovY: fov, viewH: 1080, minD: 30 }).every((b, i) => !i || b.from >= 30), "minD: no edge nearer");
for (const [n, e] of Object.entries(man.assets)) {
  assert.ok(e.lods[0].level === 0 && e.lods.every((l, i) => !i || l.tris < e.lods[i - 1].tris), `${n}: levels get coarser`);
  assert.ok(e.lods[0].tris <= man.budgets.classes[e.class].tris, `${n}: LOD0 within its class cap`);
}
console.log("tier.test.mjs ok");
