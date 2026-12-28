// A toll station's roof over a ramp: no house on the lanes, a roof of its own size on pillars beside them. Run: node web/js/ext/game/detail/tolls.test.mjs
import assert from "node:assert/strict";
import { plan, packPlan, unpackPlan } from "./tiles.js";
import { canopies, TOLL_CLEAR } from "../geom.js";
import { createSpace } from "../../../core/space.js";
const roof = (w) => [72, 5, -10, -w, 10, -w, 10, w, -10, w], core = { strings: [], nodes: [-300, 0, 300, 0], ways: [[1, 0, 577, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1, -1, -1, -1, -1, -1]], edges: [[0, 1, 0]], ctrl: [], restrictions: [], signs: [], plates: [] };
for (const w of [16, 11]) {
  const p = plan({ x: 5, y: 5, z: 12, half_m: 400, roads: [[0, -300, 0, 300, 0]], buildings: [roof(w)], water: [], core }, { clsAt: () => 4 }), q = unpackPlan(packPlan(p));
  assert.equal(q.buildings.length, 0); assert.equal(q.tolls.length, 1); assert.ok(q.tolls[0].posts.length >= 2, `${w}: ${q.tolls[0].posts.length}`);
  const s = createSpace({}, { roads: q.roads }); for (const [x, y] of q.tolls[0].posts) assert.ok(s.clear(x, y) > 0.35);
  const o = canopies(q.tolls, () => 2); let lo = Infinity, hi = -Infinity; for (let i = 1; i < o.position.length; i += 3) { hi = Math.max(hi, o.position[i]); lo = Math.min(lo, o.position[i]); } assert.ok(hi > 2 + TOLL_CLEAR && lo < 2);
}
console.log("tolls ok");
