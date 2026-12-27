import assert from "node:assert/strict";
import fs from "node:fs";
import { clock, playback, rhythm, track } from "./rewind.js";
const turn = (a) => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)], ang = (q) => 2 * Math.atan2(q[0], q[3]), H = 1 / 60;
// ten things fall one after the other, lie, and the third is moved again a minute later
const falls = Array.from({ length: 10 }, (_, i) => (t) => Math.min(1, Math.max(0, (t - i * 0.3) / 0.5)) ** 2 * 1.4), T = falls.map(() => track(0, [0, 0, 0], turn(0), 12, 120));
let end = 0; for (let t = H; t < 60; t += H) { T.forEach((w, i) => w.add(t, [i, 0, 0].map((v) => v * 0), turn(falls[i](t)))); end = t; } T.forEach((w, i) => w.add(end + H, [0, 0, 0], turn(1.4), true));
for (let t = 60.1; t < 61; t += H) T[2].add(t, [(t - 60.1) * 2, 0, 0], turn(1.4));
assert(T.every((w) => w.n < 40), "nothing is kept while it lies"); const C = clock(T); assert(C.length > 3 && C.length < 5.2, `the clock skips the minute: ${C.length}`);
// back: the last one first, smoothly, home exactly, whoever stands there waited for
const D = JSON.parse(fs.readFileSync(new URL("../../../../data/game/physics.json", import.meta.url))).rewind, R = Object.fromEntries(Object.entries(D).map(([k, v]) => [k, v.v]));
const P = playback(T, R, "vehicle"), p = [0, 0, 0], q = [0, 0, 0, 1], up = []; let s = 0, was = T.map(() => 1.4), jump = 0, ate = false;
for (let t; (t = P.step(H, s > 0.8 && s < 1.8)) != null; s += H) { assert(s < 30); T.forEach((w, i) => { w.at(t, p, q); const a = ang(q); jump = Math.max(jump, Math.abs(a - was[i])); was[i] = a; if (a < 0.1 && !up.includes(i)) up.push(i); }); if (s > 1 && s < 1.8) { assert(P.rate === 0, "it waits"); ate = true; } }
assert.deepEqual(up, [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]); assert(ate && jump < 0.4 && s > 2.2 && s < 3.6, `${jump} ${s}`); T.forEach((w) => { w.at(0, p, q); assert(Math.hypot(...p) === 0 && ang(q) === 0); });
// the rhythm (owner's order): still, slow, fast in the middle, the last 0.3 s at the event's own speed; three times as fast (owner, 2026-12-26), never longer than the size allows; all of it, whatever the length
for (const [size, T1] of [["small", 1], ["vehicle", 2], ["building", 3.5]]) for (const L of [0.3, 1.5, 4, 9, 40]) {
  const F = rhythm(L, R.speed, R[`${size}_longest`], R), T = F.T - R.freeze, v = (t) => (F.D(t + 1e-4) - F.D(t - 1e-4)) / 2e-4;
  assert(F.D(R.freeze) === 0 && Math.abs(F.D(F.T) - L) < 1e-6, `${size} ${L}: ${F.D(F.T)}`); assert(T <= T1 + 1e-9 && Math.abs(T - Math.min(T1, Math.max(R.shortest, L / 3))) < 1e-9);
  for (let t = 0.001; t < F.T; t += 0.01) assert(v(t) >= 0 && v(t) <= F.top + 1e-6); if (F.top > 1.01) assert(Math.abs(v(F.T - 0.15) - 1) < 1e-3 && Math.abs(v(R.freeze + 2e-4) - 0.5) < 0.01 * F.top + 0.02);
}
{ const F = rhythm(6, 3, 2, R); assert(F.top > 4 && F.top < 6, `the middle of a six second event: ${F.top}`); }
// the wobble at the end of a fall takes little of it: from its start on something is seen to move
{ const W = Array.from({ length: 12 }, () => track(0, [0, 0, 0], turn(0), 15, 180)); for (let t = H; t < 5; t += H) W.forEach((w, i) => w.add(t, [0, 0, 0], turn(t < 1.2 ? 1.4 * Math.min(1, Math.max(0, (t - i * 0.05) / 0.6)) : 1.4 + 0.03 * Math.sin(t * 9 + i))));
  const B = playback(W, R, "vehicle"); let s = 0, seen = null; for (let t; (t = B.step(H)) != null; s += H) { W.at(-1).at(t, p, q); if (seen == null && ang(q) < 1.3) seen = s; } assert(s > 1.6 && s < 2.3, `back in ${s}`); assert(seen < 0.55 * s, `first seen at ${seen} of ${s}`); }
// a long way: the memory stays small, the start is kept, places hold within a few cm
const L = track(0, [0, 0, 0], turn(0), 12, 120); for (let t = H; t < 300; t += H) L.add(t, [Math.sin(t / 9) * 5, 0, t * 0.1], turn(t * 0.2 % 3)); assert(L.n <= 120 && L.from === 0 && L.bytes <= 8192); L.at(150, p, q); assert(Math.hypot(p[0] - Math.sin(150 / 9) * 5, p[2] - 15) < 0.15);
L.cut(100); assert(L.to <= 100); L.at(1e9, p, q); assert(Math.abs(p[2] - 10) < 0.4);
console.log(`rewind: ok (heap of ten: ${C.length.toFixed(1)} s back in ${(s - 1).toFixed(1)} s, ${T[0].bytes} B a thing)`);
