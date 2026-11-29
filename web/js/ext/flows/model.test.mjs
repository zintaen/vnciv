// node web/js/ext/flows/model.test.mjs: checks the flows helpers.
import assert from "node:assert/strict";
import { vnHour, rhythm, tierOf, fishPhase, chaikin } from "./model.js";
import { FAR, farAmount, phase } from "./pulse.js";

assert.equal(vnHour(Date.parse("2026-11-29T00:00:00Z")), 7);
assert.equal(vnHour(Date.parse("2026-11-29T20:30:00Z")), 3.5);
// rush hours beat midday, midday beats the small hours, all within 0.3..1
assert.ok(rhythm(7.25) > 0.95 && rhythm(17.5) > 0.95);
assert.ok(rhythm(12) < rhythm(7.25) && rhythm(12) > rhythm(3));
for (let h = 0; h < 24; h += 0.25) assert.ok(rhythm(h) >= 0.35 && rhythm(h) <= 1); // never empty, even at 3:00
// the evening (18–21 h) busier than midday, thinning after midnight
assert.ok(rhythm(19.5) > rhythm(12) && rhythm(20.5) > rhythm(12) && rhythm(23) > rhythm(3) && rhythm(1) < rhythm(21));
assert.deepEqual([tierOf(0), tierOf(0.5), tierOf(0.8)], [0, 1, 2]);
// fishing: in port by day, out on the ground at night, under way at dusk and dawn; lamps only once the sun is down
const at = (e, r) => ({ ...fishPhase(e, r, 0) });
assert.deepEqual(at(40, false), { u: 0, lamp: 0, drift: 0 });
assert.deepEqual(at(40, true), { u: 0, lamp: 0, drift: 0 });
// the drift round the ground starts from nothing where the boat arrives (no jump off the path's end)
assert.equal(at(-6, false).drift, 0); assert.equal(at(-10, true).drift, 0); assert.equal(at(-30, false).drift, 1);
assert.equal(at(-30, false).u, 1); assert.equal(at(-30, true).u, 1); assert.equal(at(-30, true).lamp, 1);
assert.ok(at(1, false).u > 0 && at(1, false).u < 1 && at(1, false).lamp === 0);
assert.ok(at(-3, true).u > 0 && at(-3, true).u < 1 && at(-3, true).lamp > 0);
// the evening run is monotonic as the sun sinks; the morning run as it climbs
let last = -1;
for (let e = 12; e >= -12; e -= 0.5) { const u = at(e, false).u; assert.ok(u >= last); last = u; }
last = 2;
for (let e = -14; e <= 10; e += 0.5) { const u = at(e, true).u; assert.ok(u <= last); last = u; }
const c = chaikin([0, 0, 10, 0, 10, 10], 1);
assert.deepEqual(c.slice(0, 2), [0, 0]); assert.deepEqual(c.slice(-2), [10, 10]); assert.equal(c.length, 12);
// far-zoom pulses: full below FAR[0], none from FAR[1], falling in between; phases stay in 0..1
assert.equal(farAmount(1), 1); assert.equal(farAmount(FAR[0]), 1); assert.equal(farAmount(FAR[1]), 0); assert.equal(farAmount(40), 0);
assert.ok(farAmount((FAR[0] + FAR[1]) / 2) > 0.4 && farAmount((FAR[0] + FAR[1]) / 2) < 0.6);
for (const tm of [0, 1.3, 99.9, 1e5]) { const p = phase(tm, 4.2, 0.7); assert.ok(p >= 0 && p < 1); }
console.log("flows model ok");
