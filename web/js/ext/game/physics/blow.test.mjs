// node web/js/ext/game/physics/blow.test.mjs: a buffalo goes by the strength of the blow; the hero throws it, what is behind him and what is kept stays
import assert from "node:assert/strict";
import { createBlow } from "./blow.js";
import { power } from "../hero/blow.js";
const hits = [], beast = (id, x, y) => ({ id, x, y, h: 0, L: 2.4, W: 0.8, z0: 0, z1: 1.5, kg: 450, hit: (vx, vy, vz) => { hits.push({ id, v: Math.hypot(vx, vy), vz }); return 4; } });
const W = { surface: () => 0, kept: null, beasts: () => [beast("ahead", 2, 0), beast("behind", -2, 0)] }, blow = createBlow({}, W, {}, { bikes: new Map(), near: () => [], meetPost: () => null, touch() {}, now: () => 0 });
const go = (c, by = "hero") => { hits.length = 0; const out = blow({ p: [0, 0, 1], dir: [1, 0, 0], ...power("punch", c), r: 3, by }); assert.deepEqual(hits.map((h) => h.id), ["ahead"]); return { ...hits[0], out }; };
const light = go(0), full = go(1); assert(light.v > 2 && light.v < 7 && full.v > 2 * light.v, `${light.v} ${full.v}`); assert(full.vz > 5 && light.vz < 2); assert.equal(full.out[0].kind, "animal");
W.kept = () => true; hits.length = 0; assert.equal(blow({ p: [0, 0, 1], dir: [1, 0, 0], ...power("punch", 1) }), null); assert.equal(hits.length, 0);
console.log("blow: ok");
