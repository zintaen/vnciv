// node web/js/ext/game/world/heights.test.mjs — a drawn street lies where its height file says (heights.js, core/space.js levelRoads, cutOf, surfaceOf), its own
// file made up here: a road of even grade through a ridge and over a hollow, one that meets it, a bridge row left out.
import assert from "node:assert/strict";
import { cutOf, levelRoads, PAVE, surfaceOf } from "../../../core/space.js";
import { heightAt, terrainOf } from "../logic.js";
import { fitStreets, reliefOf, streetHeights } from "./heights.js";

const run = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } };
const H = 300, n = 21, step = (2 * H) / (n - 1), hill = (x, y) => 50 + 12 * Math.sin(x / 40) + 0.08 * y, road = (x) => 50 + 0.02 * x;
const rows = [[3, -200, 0, 10, 0, 200, 0], [4, 10, 0, 10, 100], [3, -200, -150, 200, -150]], z = [];
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) z.push(Math.round(10 * hill(i * step - H, j * step - H)));
const along = (r, f) => { const o = []; for (let i = 1; i + 3 < r.length; i += 2) { const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], m = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 15)); for (let q = 0; q < m; q++) o.push(Math.round(10 * f(r[i] + (dx * q) / m, r[i + 1] + (dy * q) / m))); } o.push(Math.round(10 * f(r.at(-2), r.at(-1)))); return o; };
const doc = { n, step_m: step, unit: 0.1, z, roads_of: [3, 7], streets: [along(rows[0], (x) => road(x)), along(rows[1], (x, y) => road(10) + 0.08 * Math.max(0, y - 10)), along(rows[2], () => 60)], bridges: [2] };
const relief = reliefOf(doc), T = terrainOf({}, relief), uncut = (x, y) => heightAt(T.ter, H, x, y) - T.base, own = streetHeights(rows, doc);
assert.ok(T.hasRelief && Math.abs(own(-95, 0) - road(-95)) < 0.06 && own(-95, 5) === null && own(0, -150) === null, "by place on the line, not beside it, no bridge");
assert.equal(streetHeights(rows.slice(1), doc), null, "a file for other rows is not used");
{ const moved = [[3, -200, 3, 0, 3.2, 10, 3, 200, 0], ...rows.slice(1)], at = streetHeights(moved, doc, rows); assert.ok(streetHeights(moved, doc) === null && Math.abs(at(10, 60) - own(10, 60)) < 1e-9 && at.bridges.has(moved[2]), "one street moved by its measure: the others keep their heights"); }
const half = () => 7, V = run(levelRoads(rows, uncut, half, (r) => r === rows[2], (x, y) => { const h = own(x, y); return h == null ? null : h - T.base; })), K = run(cutOf(V.segs, uncut, H)), ground = (x, y) => Math.min(uncut(x, y), K.at(x, y));
const top = surfaceOf(V.rows, () => -1e9, { width: () => 9.5, groundFor: () => V.ground, walkOf: () => 4.5 }); let most = 0, over = -Infinity, cut = 0;
for (let x = -190; x <= 190; x += 3) if (Math.abs(x - 10) > 25) for (const y of [-4, 0, 4]) { most = Math.max(most, Math.abs(top(x, y) - (road(x) - T.base) - PAVE.road(3))); over = Math.max(over, ground(x, y) - top(x, y)); cut = Math.max(cut, uncut(x, y) - ground(x, y)); }
assert.ok(most < 0.12, `the street as drawn against its file: ${most.toFixed(2)} m`); assert.ok(over < 0, "no ground over it"); assert.ok(cut > 6, "the ridge is cut");
for (const y of [9, 12, 15]) { const g = ground(60, y) - (road(60) - T.base); assert.ok(g >= -0.1 && g <= 2.5 * (y - 7) + 0.3 || g <= uncut(60, y), `a bank beside it, no hole: ${g}`); }
console.log("ok heights: street within", most.toFixed(2), "m of its file, ridge cut", cut.toFixed(1), "m");

// a street on a dam: the ground beside it comes up to it, far from it nothing moves
{ const d = { ...doc, z: z.map(() => 500), roads_of: [1, 2], streets: [along(rows[0].slice(0, 5), () => 51.2)], bridges: [] }, R = [rows[0].slice(0, 5)], f = run(fitStreets(reliefOf(d), R)); const at = (x, y) => heightAt(f, H, x, y);
  assert.ok(Math.abs(at(-100, 8) - 51.2) < 0.25, `beside it: ${at(-100, 8)}`); assert.equal(at(-100, 120), 50); assert.equal(run(fitStreets(null, R)), null); }

// an island's scene stands on the sea, not on a stray cell far under it
{ const { terrainOf } = await import("../logic.js"), T = terrainOf({ base: "sea", half_m: 45 }, { n: 4, step_m: 30, z: Float32Array.from([0, -281.8, 0, 0, 0, 2.9, 4.1, 0, 0, 1, 3, 0, 0, 0, 0, -21.8]) }); assert.equal(T.base, 0); assert.ok(T.hasRelief && T.relief < 5); }
