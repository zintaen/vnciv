// node panels_near.test.mjs: a near person's panels hang from her bodice's edge (needs near-tunic.gz here; else it says so). The first row lies within 5 mm of that edge, nothing flies off.
import { existsSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { BODY, loadBody } from "./body.js";
import { kept } from "./keep.js";
import { loadMoves, Mover } from "./move.js";
import { Panels } from "./panels.js";
const A = new URL("../../../../assets/game/people/", import.meta.url), file = (n) => new Response(readFileSync(new URL(n, A)));
if (!existsSync(new URL("near-tunic.gz", A))) { console.log("panels_near: no near-tunic.gz here, not checked"); process.exit(0); }
const D = await loadBody(BODY.map(file)), W = await loadMoves(file("moves.bin.gz")), made = await kept(file("near-tunic.gz")), geo = made.parts.find(([, n]) => n === "tunic")[2], low = (await kept(file("near-silk.gz"))).parts.find(([, n]) => n === "silk")[2], m = new Mover(D, W, made.body, { bones: null, phase: 0.3 });
const p = new Panels(D, made.body, m, geo, low); for (let i = 0; i < 120; i++) { m.update(1 / 60, 1.3); p.step(1 / 60); } p.draw();
const P = p.geo.attributes.position.array, N = 19, far = Math.max(...P.map(Math.abs)); assert(far < 3, `a point ${far.toFixed(1)} m off`);
let worst = 0; for (let i = 0; i < N * 3; i += 3) worst = Math.max(worst, Math.hypot(P[i] - P[i + N * 3], P[i + 1] - P[i + N * 3 + 1], P[i + 2] - P[i + N * 3 + 2])); assert(worst < p.dy * 1.5, `first row ${worst}`);
for (const [n] of p.edge) assert(Math.abs(n.length() - 1) < 1e-6); console.log("panels_near ok, first row", (worst * 1000).toFixed(1), "mm of", (p.dy * 1000).toFixed(1));
for (const speed of [1.3, 3, 5]) { // walking and running, the trousers as drawn do not stand out through either panel (seen from straight ahead and behind; 7.1 cm before the push)
  const A2 = low.attributes, n = A2.position.count, FIX = [Int16Array.from({ length: n * 12 }, (_, k) => A2[`fix${((k % 12) / 4) | 0}`].array[((k / 12) | 0) * 4 + (k % 4)]), Uint8Array.from({ length: n }, (_, i) => A2.fixj.array[i * 4] | (A2.fixj.array[i * 4 + 1] << 2)), Uint8Array.from({ length: n }, (_, i) => A2.fixj.array[i * 4 + 2])], tri = p.geo.index.array; let out = 0, bad = 0;
  for (let i = 0; i < 180; i++) { m.update(1 / 60, speed); p.step(1 / 60); if (i % 6) continue; const c = Math.cos(m.yaw), s = Math.sin(m.yaw), Y = m.skin(A2.position.array, A2.skinIndex.array, A2.skinWeight.array, null, undefined, FIX); let w = 0;
    for (let k = 0; k < Y.length; k += 3) { const x = Y[k] - m.pos.x, z = Y[k + 2] - m.pos.z; Y[k] = c * x - s * z; Y[k + 1] -= m.pos.y; Y[k + 2] = s * x + c * z; }
    for (let t = 0; t < tri.length; t += 3) { const back = tri[t] >= 380 ? -1 : 1, [a, b, d] = [0, 1, 2].map((k) => P.subarray(tri[t + k] * 3, tri[t + k] * 3 + 3)), e = b.map((x, k) => x - a[k]), f = d.map((x, k) => x - a[k]), det = e[0] * f[1] - e[1] * f[0]; if (Math.min(a[1], b[1], d[1]) > 0.75 || Math.abs(det) < 0.7 * Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], det)) continue;
      for (let k = 0; k < Y.length; k += 3) { const x = Y[k] - a[0], y = Y[k + 1] - a[1], u = (x * f[1] - f[0] * y) / det, o = (e[0] * y - x * e[1]) / det; if (u < 0 || o < 0 || u + o > 1) continue; w = Math.max(w, back * (Y[k + 2] - a[2] - u * e[2] - o * f[2])); } }
    out = Math.max(out, w); if (w > 0.005) bad++; }
  console.log(speed, "m/s: trousers out through a panel at most", (out * 100).toFixed(1), "cm, over 5 mm in", bad, "of 30 pictures"); assert(out < 0.002, "trousers through the panel"); }
