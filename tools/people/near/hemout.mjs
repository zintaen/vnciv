// hemout.mjs ROOT: how far the silk trousers stand out through the panels while she walks (cm), by height
import { readFileSync } from "node:fs";
const root = process.argv[2], q = (n) => import(`${root}/web/js/ext/game/people/${n}.js`), file = (n) => new Response(readFileSync(`${root}/web/assets/game/people/${n}`));
const [{ loadBody, BODY }, { kept }, { Mover, loadMoves }, { Panels }] = await Promise.all([q("body"), q("keep"), q("move"), q("panels")]);
const D = await loadBody(BODY.map(file)), W = await loadMoves(file("moves.bin.gz")), made = await kept(file("near-tunic.gz")), geo = made.parts.find(([, n]) => n === "tunic")[2], low = (await kept(file("near-silk.gz"))).parts.find(([, n]) => n === "silk")[2];
if (process.argv[3]) delete made.body.hang;
const m = new Mover(D, W, made.body, { bones: null, phase: 0.3 }), p = new Panels(D, made.body, m, geo, low), A = low.attributes, N = 19, M = 20, tri = p.geo.index.array;
const FIX = A.fixj && [Int16Array.from({ length: A.position.count * 12 }, (_, k) => A[`fix${((k % 12) / 4) | 0}`].array[((k / 12) | 0) * 4 + (k % 4)]), Uint8Array.from({ length: A.position.count }, (_, i) => A.fixj.array[i * 4] | (A.fixj.array[i * 4 + 1] << 2)), Uint8Array.from({ length: A.position.count }, (_, i) => A.fixj.array[i * 4 + 2])];
const world = (p) => { const P = p.geo.attributes.position.array, X = new Float64Array(P.length), c = Math.cos(m.yaw), s = Math.sin(m.yaw); for (let i = 0; i < P.length; i += 3) { X[i] = c * P[i] + s * P[i + 2] + m.pos.x; X[i + 1] = P[i + 1] + m.pos.y; X[i + 2] = c * P[i + 2] - s * P[i] + m.pos.z; } return X; }; { let t = 0; const go = p.outside?.bind(p); if (go) p.outside = (P) => { const a = performance.now(); go(P); p.ms = (p.ms || 0) + performance.now() - a; p.n = (p.n || 0) + 1; }; }
for (const v of [0, 1.3, 3]) { let worst = [0, 0], bad = 0, all = 0, sum = 0, by = Array(16).fill(0);
  for (let i = 0; i < 240; i++) { m.update(1 / 60, v); p.step(1 / 60); if (i < 60 || i % 4) continue;
    const Y = m.skin(A.position.array, A.skinIndex.array, A.skinWeight.array, null, undefined, FIX), X = world(p), c = Math.cos(m.yaw), s = Math.sin(m.yaw), side = (x, z) => c * x - s * z, fore = (x, z) => s * x + c * z;
    all++; let w = 0;
    const lo = m.pos.y; let pts = 0; // (seen from straight ahead and from behind: a panel's piece that faces there has nothing of the trousers before it)
    for (let t = 0; t < tri.length; t += 3) { const back = tri[t] >= N * M ? -1 : 1, [a, b, d] = [0, 1, 2].map((k) => { const j = tri[t + k] * 3; return [side(X[j], X[j + 2]), X[j + 1], back * fore(X[j], X[j + 2])]; }), e = b.map((x, k) => x - a[k]), f = d.map((x, k) => x - a[k]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], det = n[2]; if (Math.abs(det) < 0.7 * Math.hypot(...n) || Math.min(a[1], b[1], d[1]) - lo > 0.75) continue;
      const x0 = Math.min(a[0], b[0], d[0]), x1 = Math.max(a[0], b[0], d[0]), y0 = Math.min(a[1], b[1], d[1]), y1 = Math.max(a[1], b[1], d[1]);
      for (let i = 0; i < Y.length; i += 3) { const y = Y[i + 1]; if (y < y0 || y > y1) continue; const x = side(Y[i], Y[i + 2]); if (x < x0 || x > x1) continue; const u = ((x - a[0]) * f[1] - f[0] * (y - a[1])) / det, o = (e[0] * (y - a[1]) - (x - a[0]) * e[1]) / det; if (u < 0 || o < 0 || u + o > 1) continue; const h = back * fore(Y[i], Y[i + 2]) - a[2] - u * e[2] - o * f[2]; if (h < 0.001) continue; if (h > 0.004) pts++; w = Math.max(w, h); const k = Math.min(15, ((y - lo) / 0.05) | 0); by[k] = Math.max(by[k], h); } }
    sum += pts;
    if (w > 0.002) bad++; if (w > worst[0]) worst = [w, i]; }
  console.log(v, "m/s: pictures with trousers out over 2 mm", bad, "of", all, "points a picture", (sum / all).toFixed(1), "worst cm", (worst[0] * 100).toFixed(1), "at step", worst[1], "| by 5 cm of height from the ground", by.map((x) => (x * 100).toFixed(1)).join(" ")); }
console.log("ms a picture for the push", (p.ms / p.n).toFixed(2));
console.log("points", A.position.count, "->", p.few?.[0].length / 3);
