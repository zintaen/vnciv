// node web/js/core/kerbs.test.mjs — a dropped kerb: level with the carriageway but for its lip in the middle, the pavement's height beside and behind it, and cut into triangles that carry
// exactly the height a foot is given.
import assert from "node:assert/strict";
import { addRamps, cutAtRamps, dropped, trackDrops } from "./kerbs.js";
import { PAVE } from "./space.js";
import { LAP, planLift, streetPlan, T } from "./streetplan.js";

const rows = [Object.assign([3, 0, 8, 160, 8], { w: 8 })], g = streetPlan(rows, { walk: () => 6 }); let q; do q = g.next(); while (!q.done); const plan = q.value; plan.ground = () => 0;
{ // (a carriageway without a pavement: a foot stands on the asphalt as far as it is drawn, LAP m past its edge, and no farther)
  const h = streetPlan(rows, { walk: () => 0 }); let r; do r = h.next(); while (!r.done); const p = r.value, up = (d) => { for (const t of p.tiles.values()) if (t.i === 5) return planLift(p, t, 85, 12 + d); }; assert.equal(up(-0.01), PAVE.road(3)); assert.equal(up(LAP - 0.01), PAVE.road(3)); assert.equal(up(LAP + 0.01), null);
}
const z = { x: 80, y: 8, ux: 1, uy: 0, w: 8 }; assert.equal(addRamps(plan, [z]), 2); assert.equal(addRamps(plan, [{ ...z, uy: 1, ux: 0 }]), 0, "along the street there is no kerb to drop");
const at = (x, y) => planLift(plan, plan.shared(x, y), x, y), road = PAVE.road(3), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ${b}`);
near(at(80, 11.9), road); assert.ok(at(80, 12.26) - road < 0.045, `a wheel rolls up: ${at(80, 12.26) - road}`); near(at(80, 13.6), PAVE.walk); near(at(83, 12.3), PAVE.walk); assert.ok(at(81.6, 12.3) < PAVE.walk && at(81.6, 12.3) > at(81, 12.3));
const t = plan.shared(80, 12.5), tri = [[78, 12.25], [84, 12.25], [79, 14.5]]; let area = 0;
for (const p of cutAtRamps(t.ramps, tri)) for (let k = 1; k + 1 < p.length; k++) { const c = [p[0], p[k], p[k + 1]], h = c.map((v) => dropped(t.ramps, v[0], v[1], PAVE.walk, road)), m = [0, 1].map((n) => (c[0][n] + c[1][n] + c[2][n]) / 3); area += Math.abs((c[1][0] - c[0][0]) * (c[2][1] - c[0][1]) - (c[1][1] - c[0][1]) * (c[2][0] - c[0][0])) / 2; const d = dropped(t.ramps, ...m, PAVE.walk, road) - (h[0] + h[1] + h[2]) / 3; assert.ok(Math.abs(d) < 0.008, `${m} ${d}`); }
near(area, 6.75);
{ // a track square across the street: the pavement comes down over its whole depth, and not beside it
  const h = streetPlan(rows, { walk: () => 6 }); let r; do r = h.next(); while (!r.done); const p = r.value; p.ground = () => 0;
  const d = trackDrops([[0, 60, -20, 60, 40]], rows, () => true); assert.equal(d.length, 1); near(d[0].x, 60); near(d[0].y, 8); assert.equal(trackDrops([[0, 60, -20, 60, 40]], rows, () => false).length, 0, "a bridge");
  const up = (x, y) => planLift(p, p.tiles.get(Math.floor(x / T) * 100003 + Math.floor(y / T)), x, y), was = up(60, 13); assert.equal(addRamps(p, d), 2); near(was, PAVE.walk); for (const y of [12.4, 13.6, 14.5]) near(up(60, y), road + 0.015); near(up(64, 13), PAVE.walk);
}
console.log("dropped kerbs ok");
