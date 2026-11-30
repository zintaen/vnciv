// node web/js/core/util.test.mjs — golden values: the old per-module copies gave exactly these (seeds must not drift,
// or every scene's generated people, trees and traffic change).
import assert from "node:assert/strict";
import * as u from "./util.js";

assert.equal(u.hash01(12345, 7), 0.17411391553469002);
assert.equal(u.hash2(3, -4), 0.5958463731221855);
assert.equal(u.hashStr("Hà Nội"), 604754677);
assert.equal(u.rng(42)(), 0.6011037519201636);
assert.equal(u.rngStr("hn")(), 0.46445232746191323);
const [x, y] = u.lonLatToMap(105.85, 21.03);
assert.ok(Math.abs(x - 4128.6354) < 1e-3 && Math.abs(y - 1510.2702) < 1e-3);
const [lo, la] = u.mapToLonLat(x, y);
assert.ok(Math.abs(lo - 105.85) < 1e-9 && Math.abs(la - 21.03) < 1e-9, "projection round trip");
assert.ok(Math.abs(u.haversineKm(0, 0, 1, 0) - 111.195) < 1e-3);
const r = u.rng(7), seen = new Set();
for (let i = 0; i < 1000; i++) { const v = r(); assert.ok(v >= 0 && v < 1); seen.add(v); }
assert.equal(seen.size, 1000);

// motion helpers
assert.ok(Math.abs(u.angDiff(0.1, -0.1) + 0.2) < 1e-12 && Math.abs(u.angDiff(3, -3) - (2 * Math.PI - 6)) < 1e-12);
assert.equal(u.turnTo(0, 1, 0.25), 0.25);
assert.equal(u.turnTo(0, 0.1, 0.25), 0.1);
assert.ok(Math.abs(u.turnTo(3.1, -3.1, 0.05) - 3.15) < 1e-12, "turns the short way round");
assert.equal(u.gaitT(u.WALK_V), 1);
for (let t = 0; t < 64; t += 0.25) { // the stroll never goes back, and moves exactly while strolling
  const d = u.stroll(t + 0.25) - u.stroll(t);
  assert.ok(d >= 0 && d <= 0.25 + 1e-12);
  if (d > 1e-9) assert.ok(u.strolling(t + 0.125));
}
assert.equal(u.stroll(16), 4);
for (let th = -7; th < 7; th += 0.01) { // a sway's distance grows by |d sin θ|
  const d = u.swayDist(th + 0.01) - u.swayDist(th), e = Math.abs(Math.sin(th + 0.01) - Math.sin(th));
  assert.ok(Math.abs(d - e) < 1e-4, `swayDist at ${th}`);
}
console.log("core/util ok");
