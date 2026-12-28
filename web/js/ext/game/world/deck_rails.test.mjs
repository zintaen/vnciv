// node web/js/ext/game/world/deck_rails.test.mjs: a bridge's parapet stops who is on the deck, not who is under it or over it
import assert from "node:assert/strict";
import { detectOsmBridges, bridgeStructures, railWall } from "./bridges.js";

const row = [2, 0, 0, 200, 0], br = detectOsmBridges({ roads: [row], edges: new Map([[row, { flags: 8 }]]) }, () => 0, null, { wet: (x) => x > 20 && x < 180 }), S = bridgeStructures(br.bridges, () => 0, [row]), hit = railWall(S.rails), z = br.lift(100, 0) + 0.14, y = Math.abs(S.rails.find((q) => q[0] < 100 && q[3] > 100)[1]);
assert.ok(z > 2, `${z}`);
for (const s of [-1, 1]) {
  assert.ok(hit(100, s * (y - 0.3), 0.3, [100, 0, z]), "on the deck: stopped"); assert.ok(!hit(100, s * (y - 1), 0.3, [100, 0, z]), "free up to it");
  assert.ok(!hit(100, s * y, 0.3, [100, 0, z - 3]), "below: under it"); assert.ok(!hit(100, s * y, 0.3, [100, 0, z + 1.2]), "over it: flown or jumped");
  assert.ok(!hit(100, s * (y - 0.2), 0.3, [100, s * (y - 0.1), z]) && hit(100, s * y, 0.3, [100, s * (y - 0.1), z]), "in it already: out, not on through");
}
// a wide body at 40 km/h, 30 pictures a second, never gets past (the player on foot runs at half of it)
for (const a of [0.3, 0.6, 1.2]) { let x = 80, v = 0; for (let k = 0; k < 90; k++) { const X = x + (11.1 / 30) * Math.cos(a), Y = v + (11.1 / 30) * Math.sin(a); if (hit(X, Y, 0.9, [x, v, z])) break; x = X; v = Y; } assert.ok(v < y && v > y - 1.6, `${a}: ${v}`); }
console.log("ok deck rails");
