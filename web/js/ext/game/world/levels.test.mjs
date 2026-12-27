// node web/js/ext/game/world/levels.test.mjs
import assert from "node:assert/strict";
import { byLevel, figureLevels, thin } from "./levels.js";
import { BufferAttribute, BufferGeometry, SphereGeometry } from "../../../vendor/three/three.module.js";
const s = new SphereGeometry(0.85, 140, 90), n = s.index.count, open = (ix, p) => { const e = new Map(), at = (i) => [0, 1, 2].map((k) => Math.round(p.getComponent(i, k) * 1e4)).join(); for (let t = 0; t < ix.length; t += 3) for (let k = 0; k < 3; k++) { const a = at(ix[t + k]), b = at(ix[t + ((k + 1) % 3)]); if (a !== b) { const q = a < b ? a + "|" + b : b + "|" + a; e.set(q, (e.get(q) || 0) + 1); } } return [...e.values()].filter((v) => v === 1).length; };
const light = thin(s.attributes.position.array, s.index.array, 0.05);
assert.ok(light.length < n / 2 && light.length > 1000, `${light.length} of ${n}`);
assert.ok(open(light, s.attributes.position) < 12, "the seam of the sphere stays closed"); // (its two poles aside)
s.setAttribute("tint", new BufferAttribute(new Uint8Array(s.attributes.position.count), 1));
figureLevels(s);
const [a, b, c] = s.userData.levels;
assert.ok(a === n && b - a < a && c - b < b - a && s.index.count === c && s.drawRange.count === a);
const m = { geometry: s }, at = { seen: 1, cast: 2 }; byLevel(m, at);
m.onBeforeRender(0, 0, 0, s); assert.deepEqual([s.drawRange.start, s.drawRange.count], [a, b - a]);
m.onBeforeShadow(0, 0, 0, 0, s); assert.deepEqual([s.drawRange.start, s.drawRange.count], [b, c - b]);
m.onAfterShadow(); assert.deepEqual([s.drawRange.start, s.drawRange.count], [0, a]);
const small = new BufferGeometry(); small.setAttribute("position", new BufferAttribute(new Float32Array(9), 3)); figureLevels(small); assert.ok(!small.userData.levels);
console.log("ok levels", a / 3, (b - a) / 3, (c - b) / 3);
