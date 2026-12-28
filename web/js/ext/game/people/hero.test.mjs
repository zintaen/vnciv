// The hero's costumes: what lies under a stiff piece stays under it: node web/js/ext/game/people/hero.test.mjs [-v]
// (walk, run and raised arms on all six bodies; the cloth is drawn 3 mm farther than the pieces: hero.js, so that much is not seen)
import assert from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { BODY, loadBody } from "./body.js";
import { kept, unbox } from "./keep.js";
import { loadMoves, Mover } from "./move.js";

const at = (n) => new URL(`../../../../assets/game/people/${n}`, import.meta.url), file = (n) => new Response(readFileSync(at(n))), MOST = 4; // mm; up to three points of about 170 at an edge may be farther out (the stout man at the shoulder, 7 mm)
if (!existsSync(at("pl-m0-hero.gz"))) { console.log("hero: (files not on this machine)"); process.exit(0); }
const D = await loadBody(BODY.map(file)), M = await loadMoves(file("moves.bin.gz")), bad = [];
for (const id of ["m0", "m1", "m2", "f0", "f1", "f2"]) {
  for (const [, n, g] of (await unbox(file(`pl-${id}-hero.gz`)))[1]) { const w = g.attributes.skinWeight.array; for (let i = 0; i < w.length; i += 4) assert.equal(w[i] + w[i + 1] + w[i + 2] + w[i + 3], 255, `${id} ${n}: the bones' shares of point ${i / 4}`); } // (1/255 too little pulls a point metres towards the middle of the world; kept() would mend it unseen)
  const { body, parts } = await kept(file(`pl-${id}-hero.gz`)), m = new Mover(D, M, body), take = (ps) => ps.map(([, n, x]) => ({ n, p: x.attributes.position.array, N: x.attributes.normal, ji: x.attributes.skinIndex.array, jw: x.attributes.skinWeight.array, fix: x.userData.fix || null }));
  const over = take(parts.filter(([k, n]) => k === "over" && n !== "hat")), under = take(parts.filter(([k]) => k !== "over")), cell = (x, y, z) => `${Math.floor(x / 0.008)},${Math.floor(y / 0.008)},${Math.floor(z / 0.008)}`, grid = new Map();
  over.forEach((o, k) => { for (let i = 0; i < o.p.length / 3; i++) { const c = cell(o.p[i * 3], o.p[i * 3 + 1], o.p[i * 3 + 2]); grid.get(c)?.push([k, i]) || grid.set(c, [[k, i]]); } });
  // each point of cloth or skin and the outer face it lies under: the one of the points within 8 mm that is farthest out from it
  const pairs = []; under.forEach((u, a) => { for (let i = 0; i < u.p.length / 3; i++) { const P = [0, 1, 2].map((j) => u.p[i * 3 + j]), n = [u.N.getX(i), u.N.getY(i), u.N.getZ(i)]; let best = null, d0 = -0.001; for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) for (const [k, v] of grid.get(cell(P[0] + x * 0.008, P[1] + y * 0.008, P[2] + z * 0.008)) || []) { const o = over[k], d = [0, 1, 2].map((j) => P[j] - o.p[v * 3 + j]), N = [o.N.getX(v), o.N.getY(v), o.N.getZ(v)], h = d[0] * N[0] + d[1] * N[1] + d[2] * N[2]; if (N[0] * n[0] + N[1] * n[1] + N[2] * n[2] > 0.7 && Math.hypot(...d) < 0.008 && h < d0) { d0 = h; best = [a, i, k, v, h]; } } if (best) pairs.push(best); } });
  // (in the bind pose the normals are known; in motion the piece's own bone turns them)
  const look = (name) => { const X = under.map((u) => m.skin(u.p, u.ji, u.jw, null, undefined, u.fix)), Y = over.map((o) => m.skin(o.p, o.ji, o.jw)), Z = over.map((o) => m.skin(o.p.map((x, i) => x + o.N.getComponent(Math.floor(i / 3), i % 3) * 0.01), o.ji, o.jw)); let most = 0, n = 0, where; for (const [a, i, k, v] of pairs) { let h = 0, l = 0, d = 0; for (let j = 0; j < 3; j++) { const N = Z[k][v * 3 + j] - Y[k][v * 3 + j], x = X[a][i * 3 + j] - Y[k][v * 3 + j]; h += x * N; l += N * N; d += x * x; } if (d - (h * h) / l > 0.01 ** 2) continue; /* (slid out past the edge, as a sleeve does at the armhole) */ h = (h / Math.sqrt(l)) * 1000; if (h > MOST) n++; if (h > most) { most = h; where = `${under[a].n} at ${[0, 1, 2].map((j) => under[a].p[i * 3 + j].toFixed(2))}`; } } if (process.argv.includes("-v")) console.log(id, name, most.toFixed(1), "mm", n, "of", pairs.length, where); if (n > 3) bad.push(`${id} ${name}: ${where} is ${most.toFixed(1)} mm outside, ${n} points`); };
  for (const [name, v] of [["stand", 0], ["walk", 1.4], ["run", 5]]) { for (let i = 0; i < 90; i++) m.update(1 / 60, v); for (let s = 0; s < 6; s++) { for (let i = 0; i < 9; i++) m.update(1 / 60, v); look(name); } }
  for (const [w, deg] of [["side", 90], ["fore", 90], ["fore", 150], ["side", 150]]) { m.raise(w, deg); look(`${w} ${deg}`); }
  assert(pairs.length > 100, `${id}: ${pairs.length} points under the pieces`);
}
assert.deepEqual(bad, []); console.log("hero: ok, nothing under the stiff pieces comes", MOST, "mm outside them but at most three points at an edge");
