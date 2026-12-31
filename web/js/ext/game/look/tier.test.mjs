// node web/js/ext/game/look/tier.test.mjs — device tiers and the adaptive quality ladder (look/tier.js).
import assert from "node:assert/strict";
import { classify, fromProbe, readPref, median, Adapt, due, isSoftwareGpu } from "./tier.js";
import { lodLevel, lodBands, lodFade } from "./lod.js";
import { initialTier, wear, sync, track } from "./shade.js";
import { plantMat } from "../assets.js";
import { BufferAttribute, BufferGeometry, DoubleSide, MeshLambertMaterial, MeshStandardMaterial, Texture } from "../../../vendor/three/three.module.js";
import { readFileSync } from "node:fs";

// the stored choice: default is "auto", old values map onto the three options
assert.equal(readPref(null), "auto"); assert.equal(readPref("fx"), "real"); assert.equal(readPref("plain"), "clean");
assert.equal(readPref("real"), "real"); assert.equal(readPref("auto"), "auto"); assert.equal(readPref("bogus"), "auto");

// first guess (desktop only)
assert.equal(classify({ gpu: "Google SwiftShader" }).tier, "clean");
assert.equal(classify({ gpu: "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)", memory: 8, cores: 8 }).tier, "real");
assert.deepEqual((({ probe, sure }) => [probe, sure])(classify({ gpu: "ANGLE (Apple, ANGLE Metal Renderer: Apple M2)", memory: 8, cores: 8 })), [false, true]);
assert.equal(classify({ gpu: "", memory: 2, cores: 8 }).tier, "clean");
assert.equal(classify({ gpu: "Intel(R) HD Graphics 520" }).tier, "clean");
for (const gpu of ["ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)", "ANGLE (Intel, Intel(R) UHD Graphics 620)", "Mesa Intel(R) Xe Graphics (TGL GT2)", "Intel(R) HD Graphics 400, or similar", "ANGLE (AMD, AMD Radeon(TM) Graphics)", "AMD Radeon(TM) Vega 8 Graphics"])
  assert.deepEqual([classify({ gpu, memory: 8, cores: 8 }).tier, classify({ gpu, memory: 8, cores: 8 }).probe], ["clean", false], gpu);
for (const gpu of ["ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics)", "ANGLE (AMD, AMD Radeon RX 6600)", "ANGLE (NVIDIA, NVIDIA GeForce GTX 1650)", "Apple GPU"]) assert.equal(classify({ gpu, memory: 8, cores: 8 }).tier, "real", gpu);
assert.equal(classify().tier, "real"); // nothing known: the probe decides
assert.equal(isSoftwareGpu("Google SwiftShader"), true);
assert.equal(isSoftwareGpu("ANGLE (Apple, ANGLE Metal Renderer: Apple M2)"), false);
const mkR = (gpu) => ({ getContext: () => ({ getExtension: () => null, getParameter: () => gpu }) });
assert.equal(initialTier(mkR("ANGLE (Apple, ANGLE Metal Renderer: Apple M2)"), { pref: "real", explicit: false }), "real");
assert.equal(initialTier(mkR("Google SwiftShader"), { pref: "real", explicit: false }), "clean");
assert.equal(initialTier(mkR("Google SwiftShader"), { pref: "real", explicit: true }), "real");
assert.equal(initialTier(mkR("ANGLE (Apple, ANGLE Metal Renderer: Apple M2)"), { pref: "clean", explicit: true }), "clean");

assert.equal(median([5, 1, 3]), 3); assert.equal(median([4, 1, 3, 2]), 2.5);
assert.equal(fromProbe(9), "real"); assert.equal(fromProbe(15), "clean");

// "auto" on real names: a strong machine sees what it saw when "real" was the default (no probe, an old verdict not heeded), a processor's own graphics start light
const asks = (gpu, astc) => ({ getContext: () => ({ getExtension: (n) => (/astc/.test(n) ? astc || null : null), getParameter: () => gpu }) }), slow = (gpu) => ({ getItem: () => JSON.stringify({ sig: `${gpu}|1`, tier: "clean", ms: 40 }) });
for (const [gpu, tier, astc] of [["ANGLE (Apple, ANGLE Metal Renderer: Apple M5, Unspecified Version)", "real"], ["Apple M1, or similar", "real"], ["Apple GPU", "real", {}],
  ["ANGLE (AMD, AMD Radeon RX 6600 (0x000073FF) Direct3D11 vs_5_0 ps_5_0, D3D11)", "real"], ["ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 Laptop GPU (0x000025A2) Direct3D11 vs_5_0 ps_5_0, D3D11)", "real"], ["AMD Radeon Pro 5500M", "real"], ["ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics (0x000056A0) Direct3D11 vs_5_0 ps_5_0, D3D11)", "real"],
  ["ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)", "clean"], ["AMD Radeon Graphics (radeonsi, renoir)", "clean"], ["ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6) Direct3D11 vs_5_0 ps_5_0, D3D11)", "clean"]]) {
  assert.equal(initialTier(asks(gpu, astc), { pref: "auto", store: tier === "real" ? slow(gpu) : null }), tier, gpu);
}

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
// clean never goes back up to real while playing: no flip-flop between the looks, whatever the frames do
a = new Adapt({ tier: "real" });
{ let falls = 0, was = "real"; for (let k = 0; k < 60; k++) { run(a, 12, k % 2 ? 16.7 : 50, k % 2 ? 2 : 30); if (a.tier !== was) { falls++; was = a.tier; } } assert.deepEqual([falls, was], [1, "clean"]); }
// the owner's three (2026-12-27): "Tự động" unless the visitor chose; a choice stands on any machine; a strong machine gets the realistic level by itself; the level changes once at most (above)
{ const gl = (gpu) => ({ getContext: () => ({ RENDERER: 1, getExtension: () => null, getParameter: () => gpu }) }), xe = gl("ANGLE (Intel, Intel(R) Iris(R) Xe Graphics)"), rtx = gl("ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 Laptop GPU)");
  assert.equal(readPref(null), "auto");
  assert.deepEqual([xe, rtx].map((r) => initialTier(r, { pref: readPref(null), explicit: false })), ["clean", "real"]);
  assert.deepEqual([xe, rtx].map((r) => initialTier(r, { pref: "real" })), ["real", "real"]); assert.deepEqual([xe, rtx].map((r) => initialTier(r, { pref: "clean" })), ["clean", "clean"]); }
// just under 30 frames a second is let be, 27 is not
a = new Adapt({ tier: "clean" }); assert.equal(run(a, 20, 35, 20), null); assert.equal(run(a, 6, 38.5, 20)?.scale, 0.85);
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
}
// plantMat sets alphaTest, side and KIT_IMP before tracking so real-tier Standard twins never turn into opaque cards
{
  const gFol = new BufferGeometry();
  gFol.setAttribute("position", new BufferAttribute(new Float32Array(9), 3));
  gFol.setAttribute("wind", new BufferAttribute(new Float32Array(6), 2));
  gFol.setAttribute("uv", new BufferAttribute(new Float32Array(6), 2));
  const mFol = plantMat(gFol, new MeshLambertMaterial({ vertexColors: true }));
  const stdFol = wear(mFol, true);
  assert.equal(stdFol.alphaTest, 0.45);
  assert.equal(stdFol.side, DoubleSide);

  const gImp = gFol.clone();
  gImp.userData = { impostor: "imp_test" };
  const mImp = plantMat(gImp, new MeshLambertMaterial({ vertexColors: true }));
  const stdImp = wear(mImp, true);
  assert.equal(stdImp.alphaTest, 0.45);
  assert.equal(stdImp.side, DoubleSide);
  assert.equal(stdImp.defines?.KIT_IMP, "");

  // sync() propagates late changes to alphaTest, side, map and custom defines onto existing twins without leaking STANDARD
  const orig = new MeshLambertMaterial({ vertexColors: true });
  const tw = wear(orig, true);
  const stdOrig = new MeshStandardMaterial({ vertexColors: true });
  const lamTw = wear(stdOrig, false);
  orig.alphaTest = 0.45; orig.side = DoubleSide; orig.map = new Texture(); orig.defines = { KIT_IMP: "" };
  stdOrig.defines = { ...stdOrig.defines, KIT_IMP: "" };
  sync();
  assert.equal(tw.alphaTest, 0.45);
  assert.equal(tw.side, DoubleSide);
  assert.equal(tw.map, orig.map);
  assert.equal(tw.defines?.KIT_IMP, "");
  assert.equal(lamTw.defines?.KIT_IMP, "");
  assert.equal("STANDARD" in (lamTw.defines || {}), false);
}
// no common screen, by its own rate alone, makes a computer that has nothing to do look slow (75 and 100 Hz did: 40 ms a frame)
for (const hz of [60, 75, 90, 100, 120, 144, 165, 180, 240]) {
  const a = new Adapt({ tier: "real" }); let last = 0, n = 0;
  for (let k = 1; k < 60 * hz; k++) { const ts = (k * 1000) / hz; if (ts - last < due(1000 / 30)) continue; assert.equal(a.frame(ts - last, 5), null, `${hz} Hz`); last = ts; n++; }
  assert.ok(n / 60 > 28 && n / 60 < 39, `${hz} Hz: ${n / 60} frames a second`);
}
{ // a material that nobody disposed of is let go, and what its shader hook holds with it (one face mask left in the register kept its whole city)
  const [v8, vm] = [await import("node:v8"), await import("node:vm")]; v8.setFlagsFromString("--expose-gc"); const gc = vm.runInNewContext("gc");
  const left = [1, 2, 3].map(() => { const city = { m: 1 }, m = new MeshStandardMaterial(); m.customProgramCacheKey = () => `${city.m}`; track(m); return new WeakRef(city); });
  await new Promise((ok) => setTimeout(ok, 0)); gc();
  assert.equal(left.filter((r) => r.deref()).length, 0, "cities held by materials seen");
}
console.log("tier.test.mjs ok");
