// The bare ground beside a street: level with its outer edge there, and from it gently down to the open ground within REACH m, as plots lie behind a pavement; between
// two streets close together it meets in the middle. It was an upright edge a hand high all along every pavement, with the plots below it (owner: streets true to life).
// It takes the place of those upright edges (geom.js ribbons `sides`, planMesh `side`). A street is level across, and the heights have a point every 30 m: on a slope its low edge stands high over them.
// There the ground comes up to it all the same, 1 in 4 and up to FAR m out (it was a wall from HIGH m on: 8,600 such steps round the starts of ten towns); only right at the water, or where the ground falls steeper than 45°, a wall stays. Node-tested: asked in every square by junctions.test.mjs.
import { BufferAttribute, BufferGeometry } from "../../../vendor/three/three.core.js";
import { joints, ribbonCorners } from "../../../core/space.js";
import { T } from "../../../core/streetplan.js";

export const REACH = 4, FAR = 8, HIGH = 0.6, BETWEEN = 8.5; const STEP = 4, IN = 0.03; // m (BETWEEN: as far from one pavement to the next the ground goes straight across; STEP: along the edge where another street is near; IN: how far the outer end goes into the open ground)

/** The upright edges in a drawn buffer ({position, index}, three.js space, each 4 corners: bottom, bottom, top, top): → [[x0, y0, h0, x1, y1, h1]], the outside on the right, .at: its first corner. */
export function edgesOf({ position: p, index: I }) {
  const out = [], same = (a, b) => Math.abs(p[3 * a] - p[3 * b]) + Math.abs(p[3 * a + 2] - p[3 * b + 2]) < 1e-3;
  for (let t = 0; t + 5 < I.length; t += 3) { const a = I[t]; if (I[t + 1] === a + 1 && I[t + 2] === a + 2 && I[t + 3] === a && I[t + 4] === a + 2 && I[t + 5] === a + 3 && same(a, a + 3) && same(a + 1, a + 2) && p[3 * a + 10] - p[3 * a + 1] > 0.1) { out.push(Object.assign([p[3 * a + 9], -p[3 * a + 11], p[3 * a + 10], p[3 * a + 6], -p[3 * a + 8], p[3 * a + 7]], { at: a })); t += 3; } }
  return out;
}
/** The buffer without those of its upright edges the ground covers from end to end (apron marked them .whole). */
export function strip(buf, edges) {
  const gone = new Set(edges.filter((e) => e.whole).map((e) => e.at)), I = buf.index; let n = 0; if (!gone.size) return buf;
  for (let t = 0; t < I.length; t += 3) if (gone.has(I[t]) && I[t + 1] === I[t] + 1) t += 3; else { I[n++] = I[t]; I[n++] = I[t + 1]; I[n++] = I[t + 2]; }
  buf.index = I.slice(0, n); return buf;
}
/** The outer edges of streets without a pavement (walkers' lanes, alleys, tracks): as edgesOf's. half(row), lift(cls), ground(row); skip(x, y, row, x0, y0, x1, y1): drawn elsewhere, or a bridge.
 *  Asked for each piece between the lines of the plan's squares, as the paving is cut (asked at its middle a whole lane had none where that lay in a junction's square). */
export function bareEdges(rows, half, lift, ground, skip) {
  const J = joints(rows), out = [];
  rows.forEach((r, n) => { if (r[0] < 5) return; for (let i = 1; i + 3 < r.length; i += 2) {
    if (Math.hypot(r[i + 2] - r[i], r[i + 3] - r[i + 1]) < 0.01) continue; const q = ribbonCorners(r[i], r[i + 1], r[i + 2], r[i + 3], half(r), ground(r), J[n], (i - 1) / 2), z = lift(r[0]);
    const j = J[n], e = 3 * ((i - 1) >> 1), open = (k) => j[k] !== j[k]; // (an end that no other piece goes on from: its square front too)
    for (const [a, b] of [[3, 6], [9, 0], ...(open(e) ? [[0, 3]] : []), ...(open(e + 3) ? [[6, 9]] : [])]) {
      const d = [0, 1, 2].map((k) => q[b + k] - q[a + k]), at = [0, 1], p = (t) => [q[a] + d[0] * t, q[a + 1] + d[1] * t, q[a + 2] + d[2] * t + z]; for (const k of [0, 1]) if (Math.abs(d[k]) > 1e-6) for (let m = Math.ceil(Math.min(q[a + k], q[b + k]) / T); m * T < Math.max(q[a + k], q[b + k]); m++) at.push((m * T - q[a + k]) / d[k]);
      at.sort((e, f) => e - f); let from = null; for (let k = 1; k < at.length; k++) { const [x, y] = p((at[k - 1] + at[k]) / 2), no = at[k] - at[k - 1] < 1e-6 ? null : !!skip(x, y, r, r[i], r[i + 1], r[i + 2], r[i + 3]); if (no === false) from ??= at[k - 1]; if (from != null && (no || k === at.length - 1)) { out.push([...p(from), ...p(no ? at[k - 1] : 1)]); from = null; } }
    } } });
  return out;
}
/** Is an edge (edgesOf's) at the front, or past it, of a street that the drawing cuts there and that goes on in the next square? cut(x, y): is that such a place; half(row): with its pavement. The front stands up to that half past the end (core/streetplan.js edge).
 *  The ground came up to it, a pale wedge across the asphalt on every street that leaves a city scene. */
export function goesOn(rows, half, cut) {
  const E = rows.flatMap((r) => [[1, 3], [r.length - 2, r.length - 4]].filter(([i]) => cut(r[i], r[i + 1])).map(([i, j]) => { const x = r[i], y = r[i + 1], dx = x - r[j], dy = y - r[j + 1], l = Math.hypot(dx, dy) || 1; return [x, y, dx / l, dy / l, half(r) + 0.3]; }));
  return (e) => E.some(([x, y, u, v, w]) => Math.abs(e[0] - x) < 2 * w && Math.abs(e[1] - y) < 2 * w && [0, 3].every((k) => { const X = e[k] - x, Y = e[k + 1] - y, a = X * u + Y * v; return a > -0.1 && a < w && Math.abs(X * v - Y * u) < w; }));
}
/** edges → {position, index, size}: the ground from them down to floor(x, y), size m the square plane whose texture it goes on with. street(x, y): on a street or its pavement; wet(x, y). A generator. */
export function* apron(edges, floor, street, wet = () => false, top = null) {
  const key = (x, y) => `${Math.round(x * 20)},${Math.round(y * 20)}`, way = new Map(), P = [], I = []; let did = 0;
  for (const e of edges) { const L = Math.hypot(e[3] - e[0], e[4] - e[1]) || 1, u = (e[4] - e[1]) / L, v = (e[0] - e[3]) / L; for (const k of [key(e[0], e[1]), key(e[3], e[4])]) { const w = way.get(k); if (w) { w[0] += u; w[1] += v; } else way.set(k, [u, v]); } if (++did % 4000 === 0) yield; }
  const out = (x, y, h, u, v) => { // (its outer end: [x, y, height, m out], or null: no drop, a wall or water)
    const h0 = h - floor(x, y); if (h0 < IN) return null; const far = Math.min(FAR, Math.max(REACH, h0 * 4)); let r = far, hit = false, open = 0, d = 0.2; let bare = 0; for (let q = 0.1; q <= (top ? BETWEEN : far); q += d = q < 1 ? 0.2 : 0.4) if (q < bare) open = q; else if (street.free && (bare = q + street.free(x + u * q, y + v * q)) > q) open = q; else if (!street(x + u * q, y + v * q)) open = q; else if (open || q > 0.4) { let a = open, b = q; /* (the edge is drawn straight from one half metre to the next: at first it may lie a hand inside the street) */ for (let k = 0; k < 7; k++) { const m = (a + b) / 2; if (street(x + u * m, y + v * m)) b = m; else a = m; } r = a / 2; hit = true; break; }
    if (hit && r < 0.02 && top) return [x, y, h, 0]; // (an inner corner: to a point)
    if (hit && top) { const R = 2 * r + 0.1, X = x + u * R, Y = y + v * R, t = top(X, Y); if (t != null && Math.abs(h - t) < Math.max(IN, 1.4 * r)) return wet(x + u * r, y + v * r) ? null : Object.assign([X, Y, t - 0.01, 2 * r], { over: true }); } /* (a strip between two pavements: straight from one to the other, whatever the ground does under it, and a little way in under the other; it lay in a trough there) */
    if (h0 > HIGH || wet(x + u * r, y + v * r)) for (let q = 0.25; q < r + 0.25; q += 0.25) if (wet(x + u * Math.min(q, r), y + v * Math.min(q, r))) { r = q - 0.25; hit = false; if (r < HIGH) return null; break; } /* (down to the water's edge; right at it a quay stands) */ if (hit && r > far / 2) { r = far; hit = false; } if (!hit) for (let q = 0.2; q <= r; q += 0.4) if (floor(x + u * q, y + v * q) > h) { r = q - 0.2; if (r < 0.1) return null; break; } if (hit && r < 0.02) return null; // (a hill behind the edge: only as far as the ground is lower. Over its bank the pieces stood out in pale corners)
    // (a corner between two pavements: down to a point, nothing left out; a lane right beside it: the edge stays upright)
    const X = x + u * r, Y = y + v * r, z = floor(X, Y); return h - z > Math.max(HIGH, r) || wet(X, Y) ? null : [X, Y, hit ? Math.max(z - IN, h - (h0 * r) / far) : z - IN, r];
  };
  const known = new Map(), end = (x, y, h, [u, v]) => { const k = key(x, y), l = known.get(k) || []; let o = l.find((q) => q[0] === x && q[1] === y && q[2] === h && q[3] === u && q[4] === v); if (!o) { l.push((o = [x, y, h, u, v, out(x, y, h, u, v)])); known.set(k, l); } return o[5]; }; // (one edge begins where another ended)
  const piece = (...Q) => { const o = P.length / 3; for (const q of Q) P.push(q[0], q[2], -q[1]); I.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  // (where the slope ends and a wall goes on its side is closed, seen from both sides: the sky showed under the street there)
  const cheek = (a) => { const o = a[3], f = floor(a[0], a[1]) - 0.1; if (o[3] < 0.1 || a[2] - f < 0.3) return; const z = [a[0], a[1], f]; piece(o, z, z, a); piece(z, o, a, a); };
  const onStreet = (a, b) => { const c = [a, b, ...[a, b].filter((q) => q[3][3] > 0).map((q) => q[3])]; return c.length < 3 || street(c.reduce((n, q) => n + q[0], 0) / c.length, c.reduce((n, q) => n + q[1], 0) / c.length); }; // (a corner turned over a carriageway, where a bridge meets its road: a wedge of lawn on the asphalt at Hạ Long)
  for (const e of edges) {
    const [x0, y0, h0, x1, y1, h1] = e, L = Math.hypot(x1 - x0, y1 - y0); if (L < 0.02) continue; const u = (y1 - y0) / L, v = (x0 - x1) / L, dir = (x, y) => { const w = way.get(key(x, y)), n = Math.hypot(w[0], w[1]); return n > 0.7 ? [w[0] / n, w[1] / n] : [u, v]; };
    const n = Math.max(1, Math.ceil(L / STEP)), at = (t) => { const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, h = h0 + (h1 - h0) * t, o = !t ? end(x, y, h, dir(x0, y0)) : t === 1 ? end(x, y, h, dir(x1, y1)) : out(x, y, h, u, v); return Object.assign([x, y, h, o?.[3] || (t && t < 1) ? o : end(x, y, h, [u, v])], { t, lone: !o?.[3] }); };
    const row = [at(0)], add = (b) => { const a = row.at(-1), m = (a.t + b.t) / 2; if (!a[3]?.over !== !b[3]?.over && (b.t - a.t) * L > 0.6) { add(at(m)); add(b); } else row.push(b); }; for (let i = 1; i <= n; i++) add(at(i / n)); // (closer together where the street across the ground begins)
    e.whole = row.every((q) => q[3]?.[3] > 0); const a0 = row[0][3], a1 = row.at(-1)[3], flat = e.whole && row.every((q, i) => q[3][3] === a0[3] && Math.abs(q[3][2] - a0[2] - (a1[2] - a0[2]) * row[i].t) < 0.02), l = flat ? [row[0], row.at(-1)] : row;
    for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i]; if (a[3] && b[3]) { if (!onStreet(a, b)) piece(a[3], b[3], b, a); } else if (a[3] || b[3]) cheek(a[3] ? a : b); }
    for (const q of row) if (q.lone && q[3]) cheek(q); // (its neighbour round the corner has none)
    if ((did += row.length) > 600) { did = 0; yield; }
  }
  return { position: new Float32Array(P), index: new Uint32Array(I) };
}
/** What a foot reads of them: apron's own buffers and a level lip LIP m wide from their inner ends in under the street (its drawn outline is simplified by up to 5 cm: between it and the plan's a foot found neither and fell to the ground below). */
const LIP = 0.08, SIDES = [[9, 0], [6, 3]];
export function underfoot({ position: p, index }) {
  const n = Math.floor(p.length / 12), P = new Float32Array(12 * n), I = new Uint32Array(6 * n); // (each piece: outer, outer, inner, inner; its two sides are 3 → 0 and 2 → 1)
  for (let k = 0; k < n; k++) {
    const i = 12 * k, o = 6 * k; let u = 12 * k;
    for (const [a, b] of SIDES) { const X = p[i + a], Z = p[i + a + 2], x = X - p[i + b], z = Z - p[i + b + 2], l = Math.hypot(x, z) || 1; P[u++] = X; P[u++] = p[i + a + 1]; P[u++] = Z; P[u++] = X + (x / l) * LIP; P[u++] = p[i + a + 1]; P[u++] = Z + (z / l) * LIP; }
    const v = 4 * k; I[o] = I[o + 3] = v; I[o + 1] = v + 1; I[o + 2] = I[o + 4] = v + 3; I[o + 5] = v + 2;
  }
  return [{ position: p, index }, { position: P, index: I }];
}
/** apron's buffers as a geometry, seen from above; the uv those of a square plane of `size` m round the origin, whose texture repeats every `rep` m. */
export function apronGeo({ position: p, index }, size, rep = size) {
  const n = p.length / 3, uv = new Float32Array(2 * n), nor = new Int8Array(3 * n), g = new BufferGeometry(); for (let i = 0; i < n; i++) { uv[2 * i] = (p[3 * i] + size / 2) / rep; uv[2 * i + 1] = (size / 2 - p[3 * i + 2]) / rep; nor[3 * i + 1] = 127; }
  g.setAttribute("position", new BufferAttribute(p, 3)); g.setAttribute("uv", new BufferAttribute(uv, 2)); g.setAttribute("normal", new BufferAttribute(nor, 3, true)); g.setAttribute("raised", new BufferAttribute(new Uint8Array(n).fill(1), 1)); g.setIndex(new BufferAttribute(index, 1)); return g;
}
/** Those of apron's pieces that lie on the square of half side H, their points moved by to(x, y) → [x, y] into it. */
export function apronIn({ position: p, index: I }, H, to) {
  const P = [], J = []; for (let i = 0; i + 11 < p.length; i += 12) { const q = [0, 3, 6, 9].map((k) => to(p[i + k], -p[i + k + 2])), x = (q[0][0] + q[2][0]) / 2, y = (q[0][1] + q[2][1]) / 2; if (Math.max(Math.abs(x), Math.abs(y)) > H) continue; const o = P.length / 3; q.forEach((v, k) => P.push(v[0], p[i + 3 * k + 1], -v[1])); J.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  return { position: new Float32Array(P), index: new Uint32Array(J) };
}
