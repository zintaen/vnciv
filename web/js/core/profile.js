// The height of a road on a slope where nobody has measured it: the ground under its own middle, averaged along the road (a road is graded, a hill is not),
// so that it lies half dug in and half banked, not at its uphill edge (core/space.js levelRoads without `own`: 16 m over the ground on a steep slope).
import { segGrid, widthOf } from "./space.js";

/** m to each side along the road that a class is averaged over: the wider the road, the gentler it climbs. */
const REACH = [60, 60, 45, 45];
const PARTS = 5; // places asked on each side

/** profile(rows, ground, H) → own(x, y) for levelRoads: at a point on the middle of one or more rows the mean of the ground along them (nearer places count more). Classes 0 to 3: the small ones lie on the hill, and so do those in `bored` (Map or Set of rows: tunnels, no trench is dug over them).
 *  Towards the edge of the square (|x| or |y| = H) the reach shrinks to nothing: both squares have the bare ground there, so the two halves of a road meet. */
export function profile(...a) { const g = profileSteps(...a); let r; do r = g.next(); while (!r.done); return r.value; }
/** The same in steps, for a page that draws meanwhile: → own when done. */
export function* profileSteps(rows, ground, H = Infinity, bored = null, told = null) {
  const mid = segGrid(rows, (r) => (r.length > 4 && r[0] <= 6 ? 0.5 : 0));
  // (the two one-way arms of one road, row.ln [ahead, back, one-way]: where they lie beside each other both are graded on the ground midway between them, so that they are level where they touch; fully up to a strip of 12 m, then less, none from 24 m on)
  const arms = rows.some((r) => r[0] <= 2 && r.soft && r.ln?.[2]) ? segGrid(rows, (r) => (r[0] <= 2 && r.soft && r.ln?.[2] && r.length > 4 ? 0.5 : 0)) : null;
  const over = (r, x, y, dx, dy) => {
    if (!arms || !r.soft || !r.ln?.[2] || r[0] > 2) return ground(x, y); const w = widthOf(r) + 1; let D = w + 24, X = 0, Y = 0;
    arms.visit(x, y, D, (s) => { const ex = s[2] - s[0], ey = s[3] - s[1], L = Math.hypot(ex, ey) || 1, u = ((x - s[0]) * ex + (y - s[1]) * ey) / (L * L); if (rows[s[5]][0] !== r[0] || u < 0 || u > 1 || ex * dx + ey * dy > -0.95 * L * Math.hypot(dx, dy)) return; const qx = s[0] + u * ex - x, qy = s[1] + u * ey - y, d = Math.hypot(qx, qy); if (d < D) { D = d; X = qx; Y = qy; } });
    const k = (Math.min(1, (w + 24 - D) / 12) * Math.min(1, Math.max(0, Math.min(H - Math.abs(x), H - Math.abs(y)) / 20))) / 2; /* (at the square's edge the bare ground, as the next square has it) */ return ground(x + X * k, y + Y * k);
  };
  // Where the data ends a row the road goes on in the next one: the ends that meet are paired, the straightest first, and the mean runs on over the joint. (It stopped there: of the ground
  // on one side alone the road jumped 2 m on a slope of 10 % at every such place.)
  const graded = (r) => r[0] <= 3 && r.length > 4 && !bored?.has(r), key = (x, y) => `${Math.round(x * 10)},${Math.round(y * 10)}`, at = new Map(), next = new Map(), chain = new Map();
  for (const r of rows) if (graded(r)) for (let i = 1; i + 1 < r.length; i += 2) { const k = key(r[i], r[i + 1]); (at.get(k) || at.set(k, []).get(k)).push([r, i]); }
  yield; const root = (r) => { while (chain.has(r)) r = chain.get(r); return r; }, out = (r, i) => { const j = i === 1 ? 3 : i - 2, L = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]) || 1; return [(r[j] - r[i]) / L, (r[j + 1] - r[i + 1]) / L]; };
  for (const q of at.values()) {
    const E = q.filter(([r, i]) => i === 1 || i === r.length - 2), P = []; if (E.length < 2) continue;
    for (let a = 0; a < E.length; a++) for (let b = a + 1; b < E.length; b++) { const u = out(...E[a]), v = out(...E[b]), c = u[0] * v[0] + u[1] * v[1]; if (c < -0.5) P.push([c + (E[a][0][0] === E[b][0][0] ? 0 : 1), E[a], E[b]]); }
    for (const [, a, b] of P.sort((a, b) => a[0] - b[0])) { if (a.done || b.done) continue; a.done = b.done = true; next.set(a[0], { ...next.get(a[0]), [a[1]]: b }); next.set(b[0], { ...next.get(b[0]), [b[1]]: a }); const x = root(a[0]), y = root(b[0]); if (x !== y) chain.set(y, x); }
  }
  /** walk(r, i, w, x, y, step, n, f): f(place, direction) at n places a step apart from (x, y) on, towards point i of r and over its joints; → metres there were (at most step x n). */
  const walk = (r, i, w, x, y, step, n, f) => {
    let px = x, py = y, left = step, k = 0, hops = 0;
    while (k < n) {
      if (i < 1 || i + 1 >= r.length) { const q = next.get(r)?.[i < 1 ? 1 : r.length - 2]; if (!q || ++hops > 40) return k * step + step - left; r = q[0]; w = q[1] === 1 ? 1 : -1; i = q[1] + 2 * w; continue; }
      const dx = r[i] - px, dy = r[i + 1] - py, L = Math.hypot(dx, dy);
      if (L < left) { left -= L; px = r[i]; py = r[i + 1]; i += 2 * w; continue; }
      px += (dx / L) * left; py += (dy / L) * left; left = step; f?.(r, px, py, dx * w, dy * w, ++k); if (!f) k++;
    }
    return n * step;
  };
  /** The mean along the one row of the piece s: as far to one side as to the other, so that a road that ends has the bare ground there. */
  const alone = (s, x, y) => {
    const r = rows[s[5]]; let R = Math.min(REACH[r[0]], H - Math.abs(x), H - Math.abs(y)); if (R >= 1) R = Math.min(R, walk(r, s[6] + 2, 1, x, y, R, 1), walk(r, s[6], -1, x, y, R, 1));
    if (R < 1) return ground(x, y); let sum = over(r, x, y, s[2] - s[0], s[3] - s[1]), W = 1;
    for (const w of [1, -1]) walk(r, w > 0 ? s[6] + 2 : s[6], w, x, y, R / PARTS, PARTS, (q, px, py, dx, dy, n) => { const k = 1 - n / (PARTS + 1); sum += k * over(q, px, py, dx, dy); W += k; });
    return sum / W;
  };
  const hits = (x, y, f) => mid.visit(x, y, 0, (s) => { const dx = s[2] - s[0], dy = s[3] - s[1], t = Math.min(1, Math.max(0, ((x - s[0]) * dx + (y - s[1]) * dy) / (dx * dx + dy * dy || 1))); if (Math.hypot(x - s[0] - t * dx, y - s[1] - t * dy) < 0.1) f(s, dx, dy); });
  /** The one that has its own height where several meet: the greatest road, of those the one that goes on. */
  const main = (on, x, y) => { let m = null, b = Infinity; for (const s of on) { const r = rows[s[5]], e = Math.hypot(x - r[1], y - r[2]) < 0.1 ? 1 : Math.hypot(x - r[r.length - 2], y - r[r.length - 1]) < 0.1 ? r.length - 2 : 0, c = r[0] + (e && !next.get(r)?.[e] ? 0.5 : 0); if (c < b) { b = c; m = s; } } return m; };
  // The others are brought to it, and go back to their own height 1 in 10.
  const ties = new Map(); { const seen = new Set(); const tie = (x, y) => { const k = key(x, y); if (seen.has(k)) return; seen.add(k); const on = []; hits(x, y, (s) => graded(rows[s[5]]) && on.push(s)); if (on.length < 2) return; const m = main(on, x, y), z = alone(m, x, y), done = new Set([root(rows[m[5]])]);
    for (const s of on) { const c = root(rows[s[5]]); if (done.has(c)) continue; done.add(c); (ties.get(c) || ties.set(c, []).get(c)).push([x, y, z - alone(s, x, y)]); } };
  let n = 0; for (const r of rows) if (graded(r)) { tie(r[1], r[2]); tie(r[r.length - 2], r[r.length - 1]); if (++n % 40 === 0) yield; } for (const q of at.values()) if (q.length > 1) { if (++n % 40 === 0) yield; tie(q[0][0][q[0][1]], q[0][0][q[0][1] + 1]); } }
  return (x, y) => {
    const z = told?.(x, y); if (z != null) return z;
    let on = null, top = -Infinity;
    hits(x, y, (s, dx, dy) => { const r = rows[s[5]]; if (graded(r)) (on ??= []).push(s); else { const L = Math.hypot(dx, dy) || 1, h = widthOf(r) / 2; for (const w of [-h, 0, h]) top = Math.max(top, ground(x - (dy / L) * w, y + (dx / L) * w)); } });
    if (!on) return top > -Infinity ? top : ground(x, y); // (a lane or a small street is not dug in: on the highest ground across it)
    const s = main(on, x, y); let k = 0, up = 0; for (const [ex, ey, dz] of ties.get(root(rows[s[5]])) || []) { const q = 1 - Math.hypot(x - ex, y - ey) / (10 * Math.abs(dz) + 0.1); if (q > k) { k = q; up = dz * q; } }
    return alone(s, x, y) + up;
  };
}

/** How high the greater roads and the bridges of a street tile lie, worked out over their whole length (pipeline/build/game_profiles.py): heights {number of the edge: [dm, each step less the one before]} over the tile's core edges, told less `base`
 *  (under "u" how far filled land rose since, dm at corners 100 m apart from 700 m west and north on, ext/game/filled.js: they all rise with it, so a bridge stays as high over the road below)
 *  (under "r" its railways: [number of the row of `rail`, heights likewise, [m from, m to, 1 bridge or 2 tunnel, …]])
 *  → {rails: those rows with their heights .z and .on: what lies between each two of their points (0 ground, 1 bridge, 2 tunnel); own(x, y): m at a point on the middle of such a road, null elsewhere; decks: its bridges as rows for detectOsmBridges [group, 3, osm, x, y, m, …]; off(ground): does any road leave the ground by over LEVEL_M}. */
export function toldHeights(heights, edges, base = 0, rail = [], parts = null) {
  // (parts: {edge: its pieces in order}, where core/graph.js cutNarrow cut it: the heights are the whole one's. The first piece alone bore them all, 388 m of road in 55 m: humps of 2 m, and the rest had none)
  if (parts) { edges = edges.slice(); for (const k in parts) { const P = parts[k].map((i) => edges[i]), pts = [...P[0].pts], cum = [...P[0].cum]; for (const e of P.slice(1)) { const L = cum[cum.length - 1]; pts.push(...e.pts.subarray(2)); for (let i = 1; i < e.cum.length; i++) cum.push(L + e.cum[i]); } edges[k] = { ...P[0], pts, cum, b: P[P.length - 1].b }; } }
  const U = heights.u, W = U && Math.sqrt(U.length), H = W && (W - 1) * 50, rise = (x, y) => { const a = Math.max(0, Math.min(W - 1.001, (x + H) / 100)), b = Math.max(0, Math.min(W - 1.001, (H - y) / 100)), i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, k = j * W + i; return ((U[k] * (1 - u) + U[k + 1] * u) * (1 - v) + (U[k + W] * (1 - u) + U[k + W + 1] * u) * v) / 10; };
  /** The line's points where a height is told, at its own bends and at the places `more` (m): [x, y, z, s] in order. */
  const lay = (pts, cum, d, more = []) => {
    const n = d.length - 1, len = cum[cum.length - 1], z = [d[0] / 10 - base], up = U ? (p) => { p[2] += rise(p[0], p[1]); return p; } : (p) => p; for (let i = 1; i <= n; i++) z.push(z[i - 1] + d[i] / 10);
    const S = Array.from({ length: n + 1 }, (_, i) => (len * i) / n), add = (s) => { const i = (s * n) / len; if (i - Math.floor(i) > 0.02 && i - Math.floor(i) < 0.98) S.push(s); }; for (let j = 1; j < cum.length - 1; j++) add(cum[j]); more.forEach((s) => s > 0 && s < len && S.push(s)); S.sort((a, b) => a - b); let j = 1;
    return S.map((s) => { while (j < cum.length - 1 && cum[j] < s) j++; const t = (s - cum[j - 1]) / (cum[j] - cum[j - 1] || 1), i = Math.min(n - 1, Math.floor((s * n) / len)); return up([pts[2 * j - 2] + (pts[2 * j] - pts[2 * j - 2]) * t, pts[2 * j - 1] + (pts[2 * j + 1] - pts[2 * j - 1]) * t, z[i] + (z[i + 1] - z[i]) * ((s * n) / len - i), s]); });
  };
  const R = [], G = new Map(), root = (k) => { while (G.has(k) && G.get(k) !== k) k = G.get(k); return k; };
  for (const k in heights) {
    const e = edges[k], d = heights[k], n = d.length - 1; if (!e || !n) continue; const r = /** @type {any} */ ([e.cls]), pts = lay(e.pts, e.cum, d); for (const p of pts) r.push(p[0], p[1]); r.z = pts.map((p) => p[2]); r.e = e; R.push(r);
    if (e.flags & 8) for (const v of [e.a, e.b]) { if (!G.has(v)) G.set(v, v); const p = root(e.a), q = root(v); if (p !== q) G.set(q, p); }
  }
  // (where the slope changes by over 8 % at once a car touched ground between its wheels: the road bends there in three steps over 5 m; the point itself keeps its height)
  const ends = new Map(), slope = (r, i) => { const L = Math.hypot(r[2 * i + 3] - r[2 * i + 1], r[2 * i + 4] - r[2 * i + 2]); return L > 0.05 ? [(r.z[i + 1] - r.z[i]) / L, L] : [NaN, 0]; };
  for (const r of R) for (const [v, k] of [[r.e.a, 0], [r.e.b, 1]]) (ends.get(v) || ends.set(v, []).get(v)).push([r, k]);
  const bent = R.map((r) => {
    const n = r.z.length, on = (v, k) => { const q = ends.get(v); if (q.length !== 2) return null; const [o, e] = q[0][0] === r && q[0][1] === k ? q[1] : q[0]; return -slope(o, e ? o.z.length - 2 : 0)[0] * (e ? -1 : 1) * (k ? -1 : 1); }; // (how the road goes on beyond the edge's end, along the edge's own way)
    const at = r.z.map((_, i) => { const a = i ? slope(r, i - 1)[0] : on(r.e.a, 0), b = i < n - 1 ? slope(r, i)[0] : on(r.e.b, 1); return a === null || b === null || !(Math.abs(a - b) >= 0.08) ? 0 : a - b; });
    if (!at.some(Boolean)) return null; const out = /** @type {any} */ ([r[0], r[1], r[2]]), z = [r.z[0]];
    for (let i = 0; i < n - 1; i++) { const [g, L] = slope(r, i), d = Math.min(2.5, L / 3), put = (s, h) => { out.push(r[2 * i + 1] + ((r[2 * i + 3] - r[2 * i + 1]) * s) / L, r[2 * i + 2] + ((r[2 * i + 4] - r[2 * i + 2]) * s) / L); z.push(r.z[i] + g * s + h); }; if (L > 1) { if (at[i]) put(d, (at[i] * d) / 4); if (at[i + 1]) put(L - d, (at[i + 1] * d) / 4); } out.push(r[2 * i + 3], r[2 * i + 4]); z.push(r.z[i + 1]); }
    return { out, z };
  });
  bent.forEach((q, i) => { if (q) { const r = R[i]; r.length = 0; for (const v of q.out) r.push(v); r.z = q.z; } });
  const rails = (heights.r || []).flatMap(([i, d, spans]) => {
    const q = rail[i], cum = [0]; if (!q || q.length < 5 || d.length < 2) return []; for (let k = 3; k + 1 < q.length; k += 2) cum.push(cum[cum.length - 1] + Math.hypot(q[k] - q[k - 2], q[k + 1] - q[k - 1]));
    const pts = lay(q.slice(1), cum, d, spans.filter((_, k) => k % 3 < 2)), r = /** @type {any} */ ([0]); for (const p of pts) r.push(p[0], p[1]); r.z = pts.map((p) => p[2]);
    r.on = pts.slice(1).map((p, k) => { const m = (p[3] + pts[k][3]) / 2; for (let j = 0; j < spans.length; j += 3) if (m > spans[j] && m < spans[j + 1]) return spans[j + 2]; return 0; }); return [r];
  });
  const grid = segGrid(R, () => 0.01), at = (x, y, keep) => { const q = grid.nearest(x, y, 1.5, keep); if (!q || q.d > 1.5) return null; const r = q.row, i = (q.i - 1) / 2; return r.z[i] + (r.z[i + 1] - r.z[i]) * q.t; };
  return {
    rails,
    own: (x, y) => at(x, y, (s) => !(R[s[5]].e.flags & 24)) ?? at(x, y, (s) => !(R[s[5]].e.flags & 16)), // (a bridge over it, or a tunnel under it, is another road)
    decks: R.filter((r) => r.e.flags & 8 && !(r.e.flags & 16)).map((r) => [root(r.e.a), 3, r.e.osm, ...r.z.flatMap((z, i) => [r[1 + 2 * i], r[2 + 2 * i], z])]),
    off: (ground) => R.some((r) => !(r.e.flags & 24) && r.z.some((z, i) => Math.abs(z - ground(r[1 + 2 * i], r[2 + 2 * i])) > LEVEL_M)) || rails.some((r) => r.z.some((z, i) => !r.on[i] && !r.on[i - 1] && Math.abs(z - ground(r[1 + 2 * i], r[2 + 2 * i])) > LEVEL_M)),
  };
}

/** Does no street rise across its own width by over LEVEL_M? Then nothing needs digging: levelRoads without `own`, held to LEVEL_UP over the ground (what it lifts from afar would stand over the next tile), and a flat city's
 *  tiles cost what they did. Asked of the tile's own rows and heights alone, so the same on every visit; beside a tile that is dug the two meet within 0.3 m, for at the edge that one has the bare ground. half(r): m from the middle out to where it ends. */
export const LEVEL_M = 0.3;
export const LEVEL_UP = 0.25; // … and so far may its streets stand over the ground: with the few cm by which a dug tile lies lower at the edge, the two meet within 0.3 m
export const isLevel = (rows, ground, half) => !rows.some((r) => {
  if (r[0] > 6) return false; const h = half(r);
  for (let i = 1; i + 3 < r.length; i += 2) {
    const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], L = Math.hypot(dx, dy) || 1, n = Math.ceil(L / 12), ux = (dx / L) * h, uy = (dy / L) * h;
    for (let k = 0; k <= n; k++) { const x = r[i] + (dx * k) / n, y = r[i + 1] + (dy * k) / n, z = ground(x, y) + LEVEL_M; if (ground(x - uy, y + ux) > z || ground(x + uy, y - ux) > z) return true; }
  }
  return false;
});

/** toldHeights' bridges where the scene's own square begins: there the square lays the other half of the same bridge at its own height, and a car fell 4.7 m from one to the other. ends: [x, y, m] on the square's edge.
 *  A bridge that lies there takes that height, and all its lines get their told ones back over 10 m for each metre, as a road does (pinned). */
export function tiedDecks(rows, ends) {
  const ties = []; let out = rows;
  for (const [x, y, z] of ends) rows.forEach((r, k) => { for (let i = 3; i + 5 < r.length; i += 3) {
    const dx = r[i + 3] - r[i], dy = r[i + 4] - r[i + 1], q = dx * dx + dy * dy; if (q < 1e-4) continue; const t = Math.max(0, Math.min(1, ((x - r[i]) * dx + (y - r[i + 1]) * dy) / q));
    if (Math.hypot(r[i] + dx * t - x, r[i + 1] + dy * t - y) < 1) { const h = r[i + 2] + (r[i + 5] - r[i + 2]) * t; if (Math.abs(z - h) > 0.02) ties.push([x, y, z - h, r[0], k, i, h]); return; } } });
  if (!ties.length) return out; out = rows.map((r) => r.slice());
  for (const [x, y, , , k, i, h] of ties.slice().sort((a, b) => b[5] - a[5])) if (Math.hypot(rows[k][i] - x, rows[k][i + 1] - y) > 0.3 && Math.hypot(rows[k][i + 3] - x, rows[k][i + 4] - y) > 0.3) out[k].splice(i + 3, 0, x, y, h);
  for (const r of out) for (let i = 3; i + 2 < r.length; i += 3) { let k = 0, up = 0; for (const [x, y, dz, g] of ties) if (g === r[0]) { const q = 1 - Math.hypot(r[i] - x, r[i + 1] - y) / (10 * Math.abs(dz)); if (q > k) { k = q; up = dz * q; } } r[i + 2] += up; }
  return out;
}

const key = (x, y) => `${Math.round(x * 10)},${Math.round(y * 10)}`;
/** → (x, y): how high the deck lies that has a mapped point there, or 0; deck as for pinned. A road joins a deck where the two have a point in common; one that only passes there runs under it. */
export const decks = (rows, deck) => { const D = new Map(); if (deck) for (const r of rows) if (r[0] <= 6 && r.length > 4) for (let i = 1; i + 1 < r.length; i += 2) { const on = +deck(r, r[i], r[i + 1]); if (on) { const k = key(r[i], r[i + 1]); D.set(k, Math.max(D.get(k) ?? -Infinity, on)); } } return Object.assign((x, y) => D.get(key(x, y)) || 0, { any: D.size > 0 }); };
/** own with the streets' ends that have a given height, pin(x, y) or null (a street that goes on in the scene's own square): there it is that one, and from it the road climbs or falls 1 in 5 beside its own slope.
 *  deck(r, x, y): m row r lies over the bare ground there on a bridge, 0 off it. Its height is the bridge's (levelRoads' `high`), and the road beside it comes to that. (The road's own height and the bridge's
 *  on top of it laid the carriageway over its parapets.) */
export function pinned(own, rows, pin, deck = null, ground = null) {
  const E = [], up1 = decks(rows, deck);
  for (const r of rows) if (r[0] <= 6 && r.length > 4) {
    for (const i of [1, r.length - 2]) { const z = pin(r[i], r[i + 1], r[0]); if (z != null) E.push([r[i], r[i + 1], z - own(r[i], r[i + 1])]); }
    // (where it leaves the deck: beside it in its own row, or where the data goes on in the next one)
    if (up1.any) { const n = (r.length - 1) >> 1, on = Array.from({ length: n }, (_, k) => deck(r, r[1 + 2 * k], r[2 + 2 * k])); for (let k = 0; k < n; k++) { const x = r[1 + 2 * k], y = r[2 + 2 * k]; if (!on[k] && (on[k - 1] || on[k + 1] || up1(x, y)) && pin(x, y, r[0]) == null) E.push([x, y, ground(x, y) + up1(x, y) - own(x, y)]); } }
  }
  return !E.length ? own : (x, y) => { let k = 0, up = 0; for (const [ex, ey, dz] of E) { const q = 1 - Math.hypot(x - ex, y - ey) / (5 * Math.abs(dz) + 0.1); if (q > k) { k = q; up = dz * q; } } return own(x, y) + up; };
}
