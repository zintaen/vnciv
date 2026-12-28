// node web/js/ext/game/drive/lanewalls.test.mjs: walls in a lane are gone round, nobody is ever in one or stops for good
import assert from "node:assert/strict";
import { laneWalls } from "./lanewalls.js";
import { buildGraph } from "../../../core/graph.js";
import { createTraffic } from "../../../core/traffic.js";
import { bodyDiscs } from "../world/place.js";
import { VEH } from "../../street/mix.js";
const road = (o) => ({ id: 1, pts: [0, 0, 100, 0], cum: [0, 100], len: 100, lanes: 2, ...o }), G = (e) => ({ edges: [e] });
const box = (x0, x1, y0, y1) => (x, y, r) => { const u = Math.max(x0 - x, 0, x - x1), v = Math.max(y0 - y, 0, y - y1); return Math.hypot(u, v) < r; };
const one = road({ lanesF: 2, lanesB: 1, oneway: 1 }), corner = laneWalls(G(one), 50, 0, 90, box(40, 50, -8, 0.4)); // a corner over one of two lanes (y < 0: to the right of the way)
assert(corner.length >= 4 && corner.length <= 8 && corner.left === 0, `${corner.length}`);
for (const o of corner) { assert(o.x > 37 && o.x < 53 && o.pass); assert(Math.abs(o.y + o.r - 0.4) < 0.5 && o.y + o.r < 0.4, `its edge just behind the wall's: ${o.y + o.r}`); }
assert.deepEqual(one.shut[1], [1], "the lane with the corner is shut");
assert.equal(laneWalls(G(one), 50, 0, 90, box(40, 50, -8, -3.4)).length, 0, "a wall beside the road is none of theirs");
const shut = laneWalls(G(road({ lanesF: 1, lanesB: 1 })), 50, 0, 90, box(40, 50, -8, 2)); assert(shut.length === 0 && shut.left === 1, "no way round: nobody is made to wait for ever");
const two = G(road({ lanesF: 1, lanesB: 1 })), end = laneWalls(two, 50, 0, 90, (x, y, r) => box(40, 50, -8, -0.4)(x, y, r) || box(90, 100, -8, -0.4)(x, y, r)); assert(end.length === 0 && end.left === 1 && !two.edges[0].shut, "nor before a wall at the junction, or half of them would stand between two");
assert.equal(laneWalls(G(one), 900, 0, 90, () => true).length, 0, "far off nothing is asked");
// driven: bicycle to bus past a corner over the whole of their lane, with one coming the other way
{ const g = buildGraph([[2, -200, 0, 200, 0]]), e = g.edges[0], built = box(-5, 5, -9, -0.4), W = laneWalls(g, 0, 0, 90, built), id = (k) => VEH.findIndex((q) => q.id === k); assert(W.length >= 4);
  for (const kind of ["bicycle", "scooter", "sedan", "boxtruck", "bus"]) { const sim = createTraffic(g, { seed: 3, max: 0, radius: Infinity }), a = sim.add({ e, dir: 1, s: 120, kind: id(kind), v: 8, lane: 0 }), b = sim.add({ e, dir: -1, s: 150, kind: id("sedan"), v: 8, lane: 0 }); let k = 0, was = 0;
    for (; k < 20 * 60 && a.s < 260 && a.e === e; k++) { sim.step(0.05, k * 0.05, { x: 0, y: 0 }, W); for (const q of [a, b]) assert(!bodyDiscs(q.x, q.y, q.h, q.w, q.len, true).some(([x, y, r]) => built(x, y, r)), `${kind}: in the wall at ${q.x.toFixed(1)}, ${q.y.toFixed(1)}`); }
    assert(k < 20 * 60, `${kind}: stands at ${a.x.toFixed(1)}`); } }
// a wall up to the junction on a one-way road of two lanes (building 4027 in Huynh Thuc Khang): the free lane is taken in time, through the junction, by all; one that stood in the wall when it was found gets out of it
{ const g = buildGraph([[2, 0, 0, 100, 0], [2, 100, 0, 200, 0]]), id = (k) => VEH.findIndex((q) => q.id === k); for (const e of g.edges) { e.oneway = 1; e.lanesF = e.lanes = 2; delete e.lanesB; } const e = g.edges.find((q) => q.pts[0] === 0), built = box(70, 97, 0.4, 9), W = laneWalls(g, 80, 0, 300, built); assert.deepEqual(e.shut[1], [0]); assert(W.length > 8);
  for (const kind of ["bicycle", "scooter", "sedan", "bus"]) for (const s of [10, 80]) { const sim = createTraffic(g, { seed: 3, max: 0, radius: Infinity }), a = sim.add({ e, dir: 1, s, kind: id(kind), v: s > 50 ? 0 : 8, lane: 0 }); let k = 0, out = s < 50; const inside = () => bodyDiscs(a.x, a.y, a.h, a.w, a.len, true).some(([x, y, r]) => built(x, y, r));
    for (; k < 20 * 40 && a.e === e && a.state !== "out"; k++) { sim.step(0.05, k * 0.05, { x: 0, y: 0 }, W); if (!inside()) out = true; else assert(!out, `${kind}: in the wall at ${a.x.toFixed(1)}, ${a.y.toFixed(1)}`); } assert(k < 20 * 40, `${kind} from ${s} m: stands at ${a.x.toFixed(1)}, ${a.y.toFixed(1)}`); } }
console.log("lanewalls: ok");
