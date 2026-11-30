// node web/js/ext/twofive/proj.test.mjs: the 2.5D camera lays the ground on the 2D map exactly.
import assert from "node:assert/strict";
import { obliqueMatrix, screenOf, localOf, mapOf, groundView, sunDir, azimuthAt, symbolScale, OBLIQUE, unitsPerM } from "./proj.js";
import { sunState } from "../daynight/sun.js";

// a scene fit like ext/world's (map units per metre ≈ 1/200, slightly rotated/sheared as the projection is)
const A = [0.00497, 0.00012, 0.00009, -0.00501, 4129.9, 1510.8];
const cam = { x: 4130.4, y: 1510.1, scale: 40, w: 1440, h: 900 };
const M = obliqueMatrix(cam, A);
const clip = (X, Y, Z) => { const v = [0, 1, 2, 3].map((r) => M[r] * X + M[4 + r] * Y + M[8 + r] * Z + M[12 + r]); return v.map((c) => c / v[3]); };
const toCss = (c) => [((c[0] + 1) / 2) * cam.w, ((1 - c[1]) / 2) * cam.h];
for (const [x, y, h] of [[0, 0, 0], [800, -350, 0], [-1200, 900, 0], [120, 40, 30]]) {
  const css = toCss(clip(x, h, -y)), want = screenOf(cam, A, x, y, h);
  assert.ok(Math.abs(css[0] - want[0]) < 1e-6 && Math.abs(css[1] - want[1]) < 1e-6, `point ${x},${y},${h}: ${css} vs ${want}`);
}
// ground (h 0) = the 2D camera's toScreen of the map point
{ const [mx, my] = mapOf(A, 300, 200), s = screenOf(cam, A, 300, 200); assert.ok(Math.abs(s[0] - ((mx - cam.x) * cam.scale + cam.w / 2)) < 1e-9 && Math.abs(s[1] - ((my - cam.y) * cam.scale + cam.h / 2)) < 1e-9); }
// height goes straight up the screen by OBLIQUE × the ground scale
{ const a = screenOf(cam, A, 10, 10, 0), b = screenOf(cam, A, 10, 10, 10); assert.equal(a[0], b[0]); assert.ok(Math.abs(a[1] - b[1] - OBLIQUE * unitsPerM(A) * cam.scale * 10) < 1e-9); }
// depth: higher = nearer (smaller clip z), and inside the clip range for the layer's heights
assert.ok(clip(0, 50, 0)[2] < clip(0, 0, 0)[2]);
for (const h of [-19, 0, 300, 599]) { const z = clip(0, h, 0)[2]; assert.ok(z > -1 && z < 1, `depth ${h}: ${z}`); }
// inverse fit
{ const [mx, my] = mapOf(A, -432, 977), [x, y] = localOf(A, mx, my); assert.ok(Math.abs(x + 432) < 1e-6 && Math.abs(y - 977) < 1e-6); }
// the ground view covers the screen corners and grows south (local −y) for tall things
{ const g0 = groundView(cam, A), g1 = groundView(cam, A, 200);
  for (const [sx, sy] of [[0, 0], [cam.w, 0], [0, cam.h], [cam.w, cam.h]]) {
    const [x, y] = localOf(A, cam.x + (sx - cam.w / 2) / cam.scale, cam.y + (sy - cam.h / 2) / cam.scale);
    assert.ok(x >= g0[0] - 1e-6 && x <= g0[2] + 1e-6 && y >= g0[1] - 1e-6 && y <= g0[3] + 1e-6);
  }
  assert.ok(g1[1] < g0[1] - 100); }
// sun: up at noon, from the east in the morning (Hà Nội, June)
{ const lat = 21.03, lon = 105.85, morning = sunState(Date.parse("2026-06-15T07:30:00+07:00")), az = azimuthAt(lat, lon, morning);
  assert.ok(az > 50 && az < 110, `morning azimuth ${az}`);
  const d = sunDir(40, 90); assert.ok(d[0] > 0.7 && d[1] > 0.6 && Math.abs(d[2]) < 1e-9);
  assert.ok(Math.abs(Math.hypot(...sunDir(-30, 200)) - 1) < 1e-9 && sunDir(-30, 200)[1] > 0); }
// symbol size: life size when big enough, capped exaggeration otherwise
assert.equal(symbolScale(4.5, 10), 1);
assert.equal(symbolScale(4.5, 0.01), 3);
console.log("twofive proj ok");
