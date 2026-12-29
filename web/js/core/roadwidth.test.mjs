// node web/js/core/roadwidth.test.mjs — a main road outside a town is as wide as its tags say, else two lanes; the drawing's rows and the traffic's ways get one width
import assert from "node:assert/strict";
import { decodeRoads } from "./roads.js";
import { edgeWidth } from "./space.js";
import { outWidth, trueWidths } from "./roadwidth.js";
const e = (o) => ({ cls: 0, flags: 0, width: 0, oneway: 0, lanesF: 0, lanesB: 0, ...o });
assert.equal(outWidth(e({})), 9); assert.equal(outWidth(e({ cls: 1 })), 8); assert.equal(outWidth(e({ lanesF: 2, lanesB: 2 })), 16); assert.equal(outWidth(e({ width: 7.5, lanesF: 2 })), 7.5);
assert.equal(outWidth(e({ oneway: 1 })), 0); assert.equal(outWidth(e({ oneway: -1, lanesB: 2 })), 9); assert.equal(outWidth(e({ oneway: 1, lanesF: 2, flags: 512 })), 11);
const way = (osm, cls, fl, lanes, w = 0) => [osm, cls, fl, lanes, 0, 0, 0, 0, 0, w, 0, -1, -1, -1];
const nodes = [], edges = [], ways = [way(1, 0, 0, 0), way(2, 0, 1, 0), way(3, 0, 0, 2), way(4, 1, 0, 4), way(5, 0, 0, 2)], roads = [];
ways.forEach((w, i) => { nodes.push(-300, i * 50, 300, i * 50); edges.push([2 * i, 2 * i + 1, i]); roads.push([w[1], -300, i * 50, 300, i * 50]); }); roads.push([0, -300, 420, 300, 420]);
const core = { strings: [], nodes, edges, ways, restrictions: [], signs: [], plates: [], ctrl: [] }, T = { half_m: 400, roads, core, way: [1, 1, 1, 1, 0, 1] };
trueWidths(T); trueWidths(T); const w = decodeRoads(T.core).edges;
assert.deepEqual(T.way.map((v) => v >> 3), [90, 0, 90, 150, 0, 90]); assert.ok(T.way.slice(0, 4).every((v) => v & 1)); // (a one-way arm without a tag, the town's street: the class's; the road in the margin: two lanes)
assert.deepEqual(w.map(edgeWidth), [9, 9.5, 9, 15, 6.5]); assert.deepEqual([w[0].lanesF, w[0].lanesB], [1, 1]); assert.equal(ways[0][9], 0); // (the archive's own rows stay)
// where it goes on in a wider one it narrows evenly from that one's width, on its own side; at a fork it does not
import { fitRoads } from "../ext/game/world/streets.js";
const A = [0, -200, 0, 0, 0], B = [0, 0, 0, 200, 0], how = (w) => ({ soft: true, top: 0, w, once: true }), fit = (rows) => fitRoads(rows, [], null, [], new Map(rows.map((r) => [r, how(r === A ? undefined : 9)]))).roads;
const at = (R, x) => R.find((r) => r[1] <= x && r.at(-2) >= x).w, two = fit([A, B]); let drop = 0; for (let x = 0; x < 199; x += 0.5) drop = Math.max(drop, at(two, x) - at(two, x + 0.75));
assert.equal(at(two, -1), 16); assert.ok(at(two, 0.1) > 15.4, "it starts as wide as the other"); assert.equal(at(two, 60), 9); assert.ok(drop < 0.31, `no step (${drop})`);
assert.equal(at(fit([A, B, [0, 0, 0, 0, 200]]), 1), 9, "a fork: the change stands");
// two arms nearer each other than their width end in the middle between them; the same way round (a slip road) they do not
const C = [0, 0, 0, 200, 0], D = [0, 200, 10, 0, 10], S = [0, 0, 10, 200, 10], arm = (Q) => fitRoads([C, Q], [], null, [], new Map([C, Q].map((r) => [r, { ...how(11), arm: 2 }]))).roads.map((r) => r.w);
assert.deepEqual(arm(D), [10, 10]); assert.deepEqual(arm(S), [11, 11]); assert.deepEqual(arm([0, 200, 5, 0, 5]), [6.5, 6.5], "never narrower than its lanes");
console.log("roadwidth tests passed");
