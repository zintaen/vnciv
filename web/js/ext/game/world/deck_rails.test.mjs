// node web/js/ext/game/world/deck_rails.test.mjs: a bridge's parapet stops who is on the deck, not who is under it or over it
import assert from "node:assert/strict";
import { G, V_JUMP } from "../air.js";
import { deckRim, detectOsmBridges, bridgeStructures, overHead, railWall, underDeck } from "./bridges.js";

const row = [2, 0, 0, 200, 0], br = detectOsmBridges({ roads: [row], edges: new Map([[row, { flags: 8 }]]) }, () => 0, null, { wet: (x) => x > 20 && x < 180 }), S = bridgeStructures(br.bridges, () => 0, [row]), hit = railWall(S.rails), z = br.lift(100, 0) + 0.14, y = Math.abs(S.rails.find((q) => q[0] < 100 && q[3] > 100)[1]);
assert.ok(z > 2, `${z}`);
for (const s of [-1, 1]) {
  assert.ok(hit(100, s * (y - 0.3), 0.3, [100, 0, z]), "on the deck: stopped"); assert.ok(!hit(100, s * (y - 1), 0.3, [100, 0, z]), "free up to it");
  assert.ok(!hit(100, s * y, 0.3, [100, 0, z - 3]), "below: under it"); assert.ok(hit(100, s * y, 0.3, [100, 0, z + (V_JUMP * V_JUMP) / (2 * G) + 0.2]), "a jump does not clear it, a kerb under the feet neither"); assert.ok(!hit(100, s * y, 0.3, [100, 0, z + 2]), "over it: flown");
  assert.ok(!hit(100, s * (y - 0.2), 0.3, [100, s * (y - 0.1), z]) && hit(100, s * y, 0.3, [100, s * (y - 0.1), z]), "in it already: out, not on through");
}
// a wide body at 40 km/h, 30 pictures a second, never gets past (the player on foot runs at half of it)
for (const a of [0.3, 0.6, 1.2]) { let x = 80, v = 0; for (let k = 0; k < 90; k++) { const X = x + (11.1 / 30) * Math.cos(a), Y = v + (11.1 / 30) * Math.sin(a); if (hit(X, Y, 0.9, [x, v, z])) break; x = X; v = Y; } assert.ok(v < y && v > y - 1.6, `${a}: ${v}`); }
const rim = [100, 101, 102].map((x) => [0, 3, 5, 7, 9, 10, 12].map((v) => +deckRim(br.lift, x, v)).join("")); assert.ok(rim.every((q) => /^1+0+$/.test(q)), `the rim ends beside the deck: ${rim}`);
for (const [z, base, up, top, is, what] of [[10, 8.56, 2.66, 10, false, "on a deck over raised ground"], [2.2, 2.2, 4.2, 6.4, true, "under a deck"], [6.4, 2.2, 4.2, 6.4, false, "on it"], [2.2, 2.2, 4.2, 2.3, true, "where the lift goes past the deck"], [7.3, 7.15, 0.09, 11.7, true, "under its rim"], [11.7, 7.15, 0.09, 11.7, false, "on its rim"], [3.2, 2, 1.2, 3.2, false, "on the way up to it"]]) assert.equal(underDeck(z, base, up, top), is, what);
for (const [s, z, d, is, what] of [[-167.57, -170.42, 1.35, true, "the deck before the front wheels, 2.9 m up"], [-161.27, -166.12, 1.35, true, "one 4.9 m up"], [2, 0, 5, false, "a slope of 40 %"], [0.4, 0, 0.3, false, "a kerb and a step"], [0, 3, 1, false, "who is on the deck"]]) assert.equal(overHead(s, z, d), is, what);
console.log("ok deck rails");
