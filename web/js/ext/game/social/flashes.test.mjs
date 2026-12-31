// Nothing the game makes flashes more than three times a second (WCAG 2.3.1), as far as its own numbers say it. What the
// picture itself shows is measured on a graphics chip before a release (tools/regress/checks/299_safety.py).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Group, PerspectiveCamera } from "../../../vendor/three/three.module.js";
import { createLivingFx3d, nearScale } from "./fx3d.js";

globalThis.document ??= { createElement: () => ({ getContext: () => null }) };
const src = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
/** Steps f(i) sixty times a second for secs; → the most rises of lit() in any one second. */
function flashes(secs, f, lit) {
  const at = []; let was = lit();
  for (let i = 0; i < secs * 60; i++) { f(i); const l = lit(); if (l > was) at.push(i); was = l; }
  return Math.max(0, ...at.map((a) => at.filter((b) => b >= a && b < a + 60).length));
}

test("blasts within 0.8 s give one flare", () => {
  const scene = new Group(), fx = createLivingFx3d(scene), root = scene.children[0]; let flares = 0;
  const add = root.add.bind(root); root.add = (...o) => { if (o.length > 1 && o[1].isMesh && o[1].visible) flares++; return add(...o); }; // (a blast's ring shows with its flare, else neither)
  const run = (secs) => flashes(secs, (i) => { if (i % 9 === 0) fx.spawnExplosion(0, 0, 0); fx.update(1 / 60, i * 1000 / 60); }, () => flares);
  run(0.75); assert.equal(flares, 1, "five blasts in 0.6 s");
  const most = run(3); assert.ok(flares > 2 && most <= 3, `${most} flares in one second`);
});

test("more smoke and flames than there are sprites for: none stays hanging when they are over", () => {
  const scene = new Group(), fx = createLivingFx3d(scene);
  for (let i = 0; i < 180; i++) { for (let v = 0; v < 40; v++) fx.updateVehicleFx(v, v, 0, 0, 3, 1 / 60, 2); fx.update(1 / 60, i * 1000 / 60); }
  for (let i = 0; i < 180; i++) fx.update(1 / 60, 3000 + i * 1000 / 60); let left = 0; scene.traverse((o) => { if (o.isSprite && o.visible) left++; }); assert.equal(left, 0);
});

test("smoke stays before a wall and goes in where it is open", () => {
  for (const open of [false, true]) {
    const scene = new Group(), fx = createLivingFx3d(scene, (x, y, z) => !open && x > 0.6); let far = -9;
    for (let i = 0; i < 240; i++) { if (i < 60) fx.spawnExplosion(0, 0, 0); fx.update(1 / 60, i * 1000 / 60); scene.traverse((o) => { if (o.isSprite && o.visible) far = Math.max(far, o.position.x); }); }
    assert.equal(far > 0.6, open, `${open}: ${far}`);
  }
});

test("the police lamps change there and back less than three times a second", () => {
  const scene = new Group(), fx = createLivingFx3d(scene); fx.setOfficerBeacon("a", 0, 0, 0, true);
  const lamps = []; scene.traverse((o) => { if (o.children.length > 1 && o !== scene.children[0] && o !== scene) lamps.push(o); });
  assert.equal(lamps.length, 1);
  const most = flashes(3, (i) => fx.update(1 / 60, i * 1000 / 60), () => +lamps[0].children[0].visible);
  assert.ok(most > 0 && most <= 3, `an officer's lamp: ${most}`);
  const rate = /Math\.sin\(beaconTime \* ([\d.]+)\)/.exec(src("../chars.js")); assert.ok(rate, "chars.js: how fast a vehicle's beacon turns");
  assert.ok(+rate[1] / (2 * Math.PI) < 3, `a vehicle's beacon: ${rate[1]} rad/s`);
});

test("blow upon blow jolts the picture once a second", () => {
  const m = /^ {2}shake\(mag[\s\S]*?\n {2}\}/m.exec(src("../mode.js")); assert.ok(m, "mode.js: shake()");
  let now = 5000; const G = new Function("reducedMotion", "performance", `return ({${m[0]}})`)({ matches: false }, { now: () => now });
  const most = flashes(3, (i) => { now += 1000 / 60; G.shakeT = Math.max(0, (G.shakeT || 0) - 1 / 60); if (i % 6 === 0) G.shake(0.45, 200); }, () => G.shakeAt || 0);
  assert.ok(most > 0 && most <= 3, `${most} jolts in one second`);
});

test("within one jolt the picture goes up and down three times at most", () => {
  const f = src("../mode.js"), rate = /shakePhase \+= rawDt \* ([\d.]+)/.exec(f), axes = [...f.matchAll(/shakePhase \* ([\d.]+)/g)].map((m) => +m[1]), longest = /Math\.min\(([\d.]+), \(\+durMs/.exec(f);
  assert.ok(rate && axes.length === 2 && longest, "mode.js: the shake");
  assert.ok((+rate[1] * Math.max(...axes) * +longest[1]) / (2 * Math.PI) <= 3);
});

test("a speech bubble's letters grow no larger than 20 px of a picture 720 high, however near", () => {
  const focal = 1 / Math.tan(Math.PI / 6), px = (d) => 14 * 0.0062 * nearScale(d, focal) * focal * 720 / 2 / d;
  for (const d of [0.3, 1, 2]) assert.ok(px(d) > 19.9 && px(d) < 20.1, `${px(d)} px at ${d} m`);
  for (const d of [3, 4, 8]) assert.equal(nearScale(d, focal), 1, "further off nothing changes");
});

test("a speech bubble near the camera fades while it crosses the picture fast, and comes back when it is still", () => {
  const doc = globalThis.document, now = performance.now, ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === "measureText" ? (t) => ({ width: t.length * 14 }) : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  let t = 1000; globalThis.document = { createElement: () => ({ getContext: () => ctx }) }; performance.now = () => t;
  try {
    const scene = new Group(), fx = createLivingFx3d(scene), cam = new PerspectiveCamera(60, 16 / 9); cam.position.set(0, 1.7, 0); cam.updateMatrixWorld();
    const run = (secs, v, z, from = 0) => { for (let i = 1; i <= secs * 60; i++) { t += 1000 / 60; fx.trackActor("a", from + (v * i) / 60, 0, z); fx.update(1 / 60, t); scene.updateMatrixWorld(); spr.onBeforeRender(null, null, cam); } return spr.material.opacity; };
    let spr; fx.spawnChatter("a", 0, 0, -2.5, "Chuyện xóm mình", 900); scene.traverse((o) => { if (o.isSprite && o.renderOrder === 10) spr = o; });
    assert.equal(run(0.5, 0, -2.5), 1, "standing: read"); assert.equal(run(0.6, 1.4, -2.5), 0, "crossing 2.5 m off: gone");
    assert.equal(run(2.2, 0, -2.5, 0.84), 1, "standing again: back"); assert.equal(run(0.6, 1.4, -9), 1, "9 m off it is small and stays");
    // at just the speed where it fades, over it for a moment every so often: never two changes within a second
    let changes = 0;
    for (const every of [20, 60, 100, 109, 112, 116, 125, 150]) { let x = 0, was = 1; const at = []; run(2.2, 0, -2.5);
      for (let i = 1; i < 1200; i++) { x += (i % every < 3 ? 0.6 : 0.25) / 60; const o = run(1 / 60, 0, -2.5, x), dir = Math.sign(o - was); if (dir && dir !== at.at(-1)?.[1]) at.push([i, dir]); was = o; }
      changes += at.length; for (let i = 1; i < at.length; i++) assert.ok(at[i][0] - at[i - 1][0] >= 60, `every ${every}: changes at ${at[i - 1][0]} and ${at[i][0]}, 60 a second`); }
    assert.ok(changes > 30, `the case is met (${changes} changes)`);
  } finally { performance.now = now; globalThis.document = doc; }
});
