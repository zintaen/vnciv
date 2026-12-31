// node web/js/ext/game/social/quay_ladders.test.mjs: a quay too high to climb has a ladder a cell, whoever swims there gets out by it, one after the other; a low quay, a beach and an open sea have none.
import assert from "node:assert/strict";
import { CELL, ladderIn, Ladders } from "./quay_ladders.js";
import { bankFrom, stepSwim } from "./swim.js";
const quay = (up, slope = 0) => ({ ground: (x, y) => { const e = 0.3 * y; return x < e ? (slope ? Math.max(-3, (x - e) * slope) : -3) : up; }, swim: { water: (x, y) => (x < 0.3 * y && (!slope || (x - 0.3 * y) * slope < 0) ? 0 : null), solid: () => false } });
const cells = (env) => { const out = []; for (let i = -3; i < 4; i++) for (let j = -3; j < 4; j++) { const l = ladderIn(i, j, env); if (l) out.push(l); } return out; };
{ const L = cells(quay(2)); assert.ok(L.length >= 6, `${L.length} ladders on 250 m of quay`); for (const l of L) { assert.ok(Math.abs(l.x - 0.3 * l.y) < 0.02 && Math.abs(l.z - 2) < 1e-6 && Math.abs(l.yaw - Math.PI / 2 + Math.atan(0.3)) < 0.02, `on the edge, square to it: ${l.x} ${l.y} ${l.yaw}`); assert.ok(l.assumed); } }
assert.equal(cells(quay(0.3)).length, 0, "a low quay needs none"); assert.equal(cells(quay(0.1, 0.4)).length, 0, "a beach has none"); assert.equal(cells({ ground: () => -9, swim: { water: () => 0, solid: () => false } }).length, 0);
{
  const env = quay(2), all = cells(env); env.swim.ladders = (x, y, r) => all.filter((l) => Math.hypot(l.x - x, l.y - y) < r); assert.equal(bankFrom(-20, 0, quay(2)), null, "no way out without them");
  const N = [0, 1].map((k) => ({ x: -20 - 3 * k, y: 0, yaw: 0, vitals: { state: "ok" }, swims: { f: -1.25, wl: 0, bank: null, look: 0 } })); let t = 0, both = false; const out = [];
  for (; t < 90 && out.length < 2; t += 0.05) { for (const n of N) if (n.swims) { stepSwim(n, 0.05, env); if (!n.swims) out.push([n, t]); } else if (n.vitals.state === "getup" && t - out.find((o) => o[0] === n)[1] > 3) n.vitals.state = "ok"; both ||= N.every((n) => n.swims?.climb); }
  assert.equal(out.length, 2, "both are out"); assert.ok(!both, "never two on one ladder"); for (const n of N) assert.ok(n.x > 0.3 * n.y, "on the quay");
}
{ const added = [], L = new Ladders({ add: (m) => added.push(m) }), env = quay(2); for (let i = 0; i < 400; i++) L.step(0, 0, env, 0.1); assert.equal(added.length, 1); assert.ok(added[0].count > 40 && L.near(0, 0, CELL).length > 0); L.dispose(); }
console.log("quay ladders: ok");
