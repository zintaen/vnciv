// node web/js/ext/game/world/decks.test.mjs — a house on water stands on a deck, one with a foot ashore has none; the deck's faces look outwards.
import assert from "node:assert/strict";
import { decksGeo, decksOf } from "./decks.js";
const box = (x, y, l = 10, w = 6) => [1, 3, x, y, x + l, y, x + l, y + w, x, y + w], wet = (x) => x > 0, D = decksOf([box(5, 0), box(-4, 30), box(-40, 0)], wet, () => 2);
assert.equal(D.length, 1); assert.deepEqual([D[0].x, D[0].y, D[0].l, D[0].w], [10, 3, 6, 4]); assert.ok(D[0].z > 2);
const g = decksGeo(D), p = g.attributes.position, n = g.attributes.normal, I = g.index.array;
for (let t = 0; t < I.length; t += 3) { const v = [0, 1, 2].map((k) => [p.getX(I[t + k]), p.getY(I[t + k]), p.getZ(I[t + k])]), a = v[1].map((q, i) => q - v[0][i]), b = v[2].map((q, i) => q - v[0][i]), c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; assert.ok(c[0] * n.getX(I[t]) + c[1] * n.getY(I[t]) + c[2] * n.getZ(I[t]) > 0, `triangle ${t / 3} looks in`); }
console.log("decks ok");
