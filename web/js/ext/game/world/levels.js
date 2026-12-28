/** Lighter levels of a figure from its own vertices: the points in one cell of a grid become one of them, triangles that close up go.
 *  Only the index grows (no download, no second copy of the body); clothes, colours, joints and stretch are those of the full figure. */
export function thin(pos, index, cell, part = null) { // (pos: [x, y, z, …] in metres; part[i]: what may not be merged, a paint or a cloth) → index
  const n = pos.length / 3, isle = Int32Array.from({ length: n }, (_, i) => i), root = (i) => { while (isle[i] !== i) i = isle[i] = isle[isle[i]]; return i; };
  for (let t = 0; t < index.length; t += 3) { const a = root(index[t]), b = root(index[t + 1]), c = root(index[t + 2]); isle[b] = a; isle[root(c)] = a; }
  // a point that two pieces share lies on a seam: each piece keeps that point, so no gap opens there
  const at = new Map(), seam = new Uint8Array(n), key = (i, s) => { const x = Math.round(pos[3 * i] / s) + 2048, y = Math.round(pos[3 * i + 1] / s) + 2048, z = Math.round(pos[3 * i + 2] / s) + 2048; return (x * 16384 + y) * 16384 + z; };
  const same = (i) => key(i, 5e-4);
  for (let i = 0; i < n; i++) { const k = same(i), j = at.get(k); if (j === undefined) at.set(k, i); else if (root(j) !== root(i)) seam[i] = seam[j] = 1; }
  const aim = new Map(), pick = new Map(), to = new Uint32Array(n), D = new Float32Array(n), K = new Array(n);
  for (let i = 0; i < n; i++) { const k = key(i, cell), j = aim.get(k); if (j === undefined || (seam[i] && !seam[j])) aim.set(k, i); }
  for (let i = 0; i < n; i++) {
    const c = key(i, cell), j = aim.get(c), k = K[i] = `${c}|${root(i)}|${part ? part[i] : 0}`;
    D[i] = (pos[3 * i] - pos[3 * j]) ** 2 + (pos[3 * i + 1] - pos[3 * j + 1]) ** 2 + (pos[3 * i + 2] - pos[3 * j + 2]) ** 2;
    const p = pick.get(k); if (p === undefined || D[i] < D[p]) pick.set(k, i);
  }
  for (let i = 0; i < n; i++) to[i] = pick.get(K[i]);
  const out = [], seen = new Set();
  for (let t = 0; t < index.length; t += 3) {
    const a = to[index[t]], b = to[index[t + 1]], c = to[index[t + 2]];
    if (a === b || b === c || a === c) continue;
    const m = Math.min(a, b, c), k = m === a ? (a * n + b) * n + c : m === b ? (b * n + c) * n + a : (c * n + a) * n + b;
    if (seen.has(k)) continue;
    seen.add(k); out.push(a, b, c);
  }
  return out;
}

const MID = 0.018 / 1.7, LOW = 0.05 / 1.7; // (shares of the figure's length: about 8,000 and 2,000 of 30,000 triangles)
/** The three levels in one index, one after the other: userData.levels [end of the full one, of the middle one, of the light one]. */
export function figureLevels(g) {
  const p = g.attributes.position, t = g.attributes.tint, f = g.attributes.mat, n = p.count, pos = new Float32Array(3 * n), full = g.index?.array;
  if (!full || full.length < 30000 || g.userData.levels) return;
  const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const v = pos[3 * i + k] = p.getComponent(i, k); lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); }
  const size = Math.max(...hi.map((v, k) => v - lo[k])); // (whichever way the file has up)
  if (!(size > 0)) return;
  for (let i = 0; i < pos.length; i++) pos[i] /= size;
  const part = Uint16Array.from({ length: n }, (_, i) => (t ? t.getX(i) : 0) * 64 + (f ? f.getX(i) : 0)), mid = thin(pos, full, MID, part), low = thin(pos, full, LOW, part);
  const all = new full.constructor(full.length + mid.length + low.length); all.set(full); all.set(mid, full.length); all.set(low, full.length + mid.length);
  g.index = new g.index.constructor(all, 1); g.userData.levels = [full.length, full.length + mid.length, all.length]; g.setDrawRange(0, full.length);
}
/** The mesh draws the level `at.seen`, its shadow `at.cast` (0 full, 1 middle, 2 light); the shared geometry is whole again after each draw. */
export function byLevel(mesh, at) {
  const set = (g, k) => { const v = g.userData.levels; if (v) g.setDrawRange(k ? v[k - 1] : 0, v[k] - (k ? v[k - 1] : 0)); };
  mesh.onBeforeRender = (r, s, c, g) => set(g, at.seen); mesh.onBeforeShadow = (r, o, c, sc, g) => set(g, at.cast); mesh.onAfterRender = mesh.onAfterShadow = () => set(mesh.geometry, 0);
}
