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
console.log("core/util ok");
