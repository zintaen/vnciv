// node web/js/ext/atlas25d/run.test.mjs: the 2.5D atlas's band and camera. Flat up to the old max (the 2D map as it
// was), the tilt eased in over the band with no step, and the plan-oblique view lays the ground at the base exactly on
// the 2D map with height straight up the screen by the tilt (what the labels and figures assume).
import assert from "node:assert/strict";
import { bandOf, tiltOf, alphaOf, lookNext, SWEEP, viewMatrix, OLD_MAX, MAX_25, BAND } from "./run.js";
import { OBLIQUE } from "../twofive/proj.js";

assert.equal(tiltOf(OLD_MAX), 0); assert.equal(alphaOf(OLD_MAX), 0); assert.equal(tiltOf(20), 0);
assert.equal(tiltOf(BAND[1]), OBLIQUE); assert.equal(tiltOf(MAX_25), OBLIQUE); assert.equal(alphaOf(BAND[1]), 1);
let prev = 0;
for (let s = OLD_MAX; s <= MAX_25; s *= 1.01) {
  const q = tiltOf(s);
  assert.ok(q >= prev && q - prev < 0.02, `tilt steps at ${s}: ${prev} → ${q}`); // (no pop: ≤ 0.02 per 1 % of zoom)
  prev = q;
}
assert.ok(bandOf(OLD_MAX * 0.99) === 0 && bandOf(MAX_25) === 1);

// a wheel through the whole band in one picture: the look follows in its own time, never past the zoom
let look = OLD_MAX, n = 0; while (look < MAX_25) { const l = lookNext(look, MAX_25, 0.3); assert.ok(l > look && tiltOf(l) - tiltOf(look) < 0.1); look = l; n++; }
assert.ok(look === MAX_25 && n >= SWEEP / 0.15 - 1 && lookNext(look, 50, 0.1) === 50);

// the camera: map point → css px; ground (h = 0) on the map, height h m up by q · h / 200 map units
const M = 200, f = { x: 20657, y: 7555 }, A = [1 / M, 0, 0, -1 / M, f.x, f.y];
const cam = { x: f.x + 3.2, y: f.y - 1.7, scale: 120, w: 1440, h: 900 };
for (const q of [0, 0.3, OBLIQUE]) {
  const P = viewMatrix(cam, A, q);
  const css = (mx, my, h) => {
    const X = (mx - f.x) * M, Z = (my - f.y) * M, v = [0, 1, 2, 3].map((r) => P[r] * X + P[4 + r] * h + P[8 + r] * Z + P[12 + r]);
    return [((v[0] / v[3] + 1) / 2) * cam.w, ((1 - v[1] / v[3]) / 2) * cam.h, v[2] / v[3]];
  };
  for (const [mx, my, h] of [[cam.x, cam.y, 0], [cam.x + 2, cam.y + 1, 0], [cam.x - 1, cam.y + 2, 350], [cam.x, cam.y, -900]]) {
    const [sx, sy, z] = css(mx, my, h);
    assert.ok(Math.abs(sx - ((mx - cam.x) * cam.scale + cam.w / 2)) < 1e-6, `x at q ${q}`);
    assert.ok(Math.abs(sy - ((my - (q * h) / M - cam.y) * cam.scale + cam.h / 2)) < 1e-6, `y at q ${q}, h ${h}`);
    assert.ok(Math.abs(z) <= 1, `depth in range at h ${h}`);
  }
  assert.ok(css(cam.x, cam.y, 100)[2] < css(cam.x, cam.y, 0)[2], "the higher point is the nearer");
}
console.log("atlas25d: ok");
