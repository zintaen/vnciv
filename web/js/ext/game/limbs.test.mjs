// node web/js/ext/game/limbs.test.mjs — every tree model at every level as the game draws it (after clearStem): each limb is a
// closed tube, nowhere thinner than its two ends allow, over the clear height, and joined to the stem, straight or through other limbs, by more than a point.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import * as A from "./assets.js";

const WEB = new URL("../../../", import.meta.url), read = (u) => readFileSync(new URL(u));
A.configure({ base: WEB.href, fetch: async (u) => { try { const b = read(u); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; } catch { return { ok: false, status: 404 }; } } });
const L = JSON.parse(read(new URL("assets/game/lod.json", WEB))).assets, TREE = /^(tree_|palm_|blossom_tree|cay_|banyan|rubber_tree)/;
await A.lodTable();
const names = Object.keys(L).filter((n) => TREE.test(n)), V = (P, i) => [P.getX(i), P.getY(i), P.getZ(i)];
for (const p of new Set(names.map((n) => L[n].pack))) await A.loadPack(p);
for (const n of names) for (const l of L[n].lods) A.needLevel(n, l.level);
await A.levelsIdle();
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], X = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The wood of a model as pieces: {tris: [[a, b, c]...] of points, lo, hi (box)}; corners at one place are one. */
export function limbs(g) {
  const P = g.attributes.position, w = g.attributes.wind, ix = g.index.array, wood = (i) => !w || w.getY(i) < 0.01, par = new Map(), key = (i) => V(P, i).map((v) => v.toFixed(3)).join();
  const of = (k) => { while (par.get(k) !== k) k = par.get(k); return k; };
  const tris = []; for (let i = 0; i < ix.length; i += 3) if (wood(ix[i]) && wood(ix[i + 1]) && wood(ix[i + 2])) { const t = [ix[i], ix[i + 1], ix[i + 2]], k = t.map(key); if (new Set(k).size < 3) continue; for (const q of k) if (!par.has(q)) par.set(q, q); par.set(of(k[1]), of(k[0])); par.set(of(k[2]), of(k[0])); tris.push([k, t.map((j) => V(P, j))]); }
  const out = new Map();
  for (const [k, t] of tris) { const r = of(k[0]), e = out.get(r) || out.set(r, { tris: [], edges: new Map(), lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9] }).get(r); e.tris.push(t); for (let i = 0; i < 3; i++) { const q = [k[i], k[(i + 1) % 3]].sort().join("|"); e.edges.set(q, (e.edges.get(q) || 0) + 1); for (let a = 0; a < 3; a++) { e.lo[a] = Math.min(e.lo[a], t[i][a]); e.hi[a] = Math.max(e.hi[a], t[i][a]); } } }
  return [...out.values()];
}
/** The area cut by the plane through o with normal d (a closed piece). */
function section(tris, o, d) {
  const s = [0, 0, 0];
  for (const t of tris) {
    const h = t.map((p) => dot(sub(p, o), d)), q = [];
    for (let i = 0; i < 3; i++) { const j = (i + 1) % 3; if ((h[i] > 0) !== (h[j] > 0)) { const u = h[i] / (h[i] - h[j]), p = sub(t[i], o), r = sub(t[j], o); q.push([p.map((v, a) => v + (r[a] - v) * u), h[i] > 0]); } }
    if (q.length === 2) { const [a, b] = q[0][1] ? [q[0][0], q[1][0]] : [q[1][0], q[0][0]], c = X(a, b); for (let k = 0; k < 3; k++) s[k] += c[k] / 2; }
  }
  return Math.hypot(...s);
}
/** Does an edge of one piece pass through a face of the other? */
function cross(a, b) {
  const near = (t, e) => [0, 1, 2].every((k) => Math.min(t[0][k], t[1][k], t[2][k]) <= e.hi[k] && Math.max(t[0][k], t[1][k], t[2][k]) >= e.lo[k]);
  const Q = b.tris.filter((t) => near(t, a));
  for (const t of a.tris) if (near(t, b)) for (let i = 0; i < 3; i++) {
    const p = t[i], d = sub(t[(i + 1) % 3], p);
    for (const [q0, q1, q2] of Q) { const u = sub(q1, q0), v = sub(q2, q0), h = X(d, v), k = dot(u, h); if (Math.abs(k) < 1e-12) continue; const s = sub(p, q0), y = dot(s, h) / k, r = X(s, u), z = dot(d, r) / k, m = dot(v, r) / k; if (y >= -0.01 && z >= -0.01 && y + z <= 1.01 && m >= -0.01 && m <= 1.01) return true; }
  }
  return false;
}
const touch = (a, b) => [0, 1, 2].every((k) => a.lo[k] <= b.hi[k] + 0.01 && b.lo[k] <= a.hi[k] + 0.01) && (cross(a, b) || cross(b, a));

/** What is wrong with a model's wood: a list of words. */
export function faults(g) {
  const all = limbs(g), bad = [], say = (e, t) => bad.push(`${t} at ${e.lo.map((v, k) => ((v + e.hi[k]) / 2).toFixed(1)).join(", ")}`);
  const stand = all.filter((e) => Math.hypot(...sub(e.hi, e.lo)) > 0.25 && e.tris.length > 3); // (petals and chips are not limbs)
  for (const e of stand) {
    const open = [...e.edges.values()].filter((n) => n === 1).length;
    if (open) { say(e, `an open end (${open} edges)`); continue; }
    const p = e.tris.flat(); let a = p[0], b = p[0]; const far = (o) => p.reduce((m, q) => (Math.hypot(...sub(q, o)) > Math.hypot(...sub(m, o)) ? q : m));
    a = far(a); b = far(a); const d = sub(b, a), len = Math.hypot(...d), u = d.map((v) => v / len), r = (f) => section(e.tris, a.map((v, k) => v + d[k] * f), u);
    const ends = Math.min(r(0.06), r(0.94)); for (let f = 0.1; f < 0.95; f += 0.05) if (r(f) < 0.5 * ends) { say(e, `a limb of ${len.toFixed(1)} m as thin as ${(100 * r(f) / ends).toFixed(0)} % of its ends`); break; }
  }
  const at = new Set(stand.filter((e) => e.lo[1] < 0.3)), todo = [...at];
  while (todo.length) { const e = todo.pop(); for (const q of stand) if (!at.has(q) && touch(e, q)) { at.add(q); todo.push(q); } }
  for (const e of stand) if (!at.has(e)) say(e, "a limb in the air");
  return bad;
}
let seen = 0; const wrong = [];
for (const n of names) for (const { level } of L[n].lods) {
  if (level > 2) continue; // (a tree's is a picture; a potted plant's is seen under 4 % of the screen's height)
  const g = A.getAsset(level ? `${n}@${level}` : n)?.geometry; assert.ok(g, `${n} level ${level} loaded`);
  const f = faults(g); seen++;
  if (/^tree_/.test(n)) { // the space people and a truck pass through stays clear (4.5 m at the smallest copy, 0.85; of a small tree half its height)
    const P = g.attributes.position, clear = Math.min(4.5 / 0.85 - 0.02, 0.5 * g.boundingBox.max.y); let low = 99; for (const i of g.index.array) { const y = P.getY(i); if (y > 1.5 && Math.hypot(P.getX(i), P.getZ(i)) > Math.max(1.2, 0.6 + 0.2 * y)) low = Math.min(low, y); }
    if (low < clear) f.push(`hangs to ${low.toFixed(2)} m, not ${clear.toFixed(2)}`);
  }
  if (f.length) wrong.push(`${n} level ${level}: ${f.length}: ${f.slice(0, 3).join("; ")}`);
}
{ // the check sees the fault: a limb with one ring of faces gone
  const g = A.getAsset("tree_su").geometry.clone(), P = g.attributes.position, X = [...g.index.array], out = []; for (let i = 0; i < X.length; i += 3) if (![0, 1, 2].some((k) => { const j = X[i + k], y = P.getY(j), r = Math.hypot(P.getX(j), P.getZ(j)); return y > 1.6 && y < 2.4 && r > 0.6; })) out.push(X[i], X[i + 1], X[i + 2]);
  g.setIndex(out); assert.ok(out.length < X.length && faults(g).some((t) => /open end/.test(t)), "a broken limb goes unseen");
}
assert.ok(seen > 100, `${seen} models`);
assert.deepEqual(wrong, [], wrong.join("\n"));
console.log(`limbs: ${seen} tree models (${names.length} kinds), every limb whole and joined to its stem`);
// a crown keeps within what treeform.js crownAt says of it (kit.json reach): by that a tree stands clear of the wires (systems/flora.js fit)
{ const F = await import("./world/treeform.js"), out = [];
  for (const n of names) {
    const P = A.getAsset(n).geometry.attributes.position; let most = 0;
    for (let q = 0; q < 24; q++) { const f = F.treeForm(q * 7.3 + 1, q * 3.1 - 50); for (let i = 0; i < P.count; i += 2) { const v = F.shapeOf(f, V(P, i)); most = Math.max(most, Math.hypot(v[0], v[2]) - F.crownAt(f, A.kitInfo(n), Math.atan2(v[2], v[0]))); } }
    if (most > 0.3) out.push(`${n}: ${most.toFixed(2)} m`);
  }
  assert.deepEqual(out, [], "crowns that reach farther than crownAt says"); }
