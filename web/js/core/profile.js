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
export function* profileSteps(rows, ground, H = Infinity, bored = null) {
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
    let on = null, top = -Infinity;
    hits(x, y, (s, dx, dy) => { const r = rows[s[5]]; if (graded(r)) (on ??= []).push(s); else { const L = Math.hypot(dx, dy) || 1, h = widthOf(r) / 2; for (const w of [-h, 0, h]) top = Math.max(top, ground(x - (dy / L) * w, y + (dx / L) * w)); } });
    if (!on) return top > -Infinity ? top : ground(x, y); // (a lane or a small street is not dug in: on the highest ground across it)
    const s = main(on, x, y); let k = 0, up = 0; for (const [ex, ey, dz] of ties.get(root(rows[s[5]])) || []) { const q = 1 - Math.hypot(x - ex, y - ey) / (10 * Math.abs(dz) + 0.1); if (q > k) { k = q; up = dz * q; } }
    return alone(s, x, y) + up;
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

const key = (x, y) => `${Math.round(x * 10)},${Math.round(y * 10)}`;
/** → (x, y): how high the deck lies that has a mapped point there, or 0; deck as for pinned. A road joins a deck where the two have a point in common; one that only passes there runs under it. */
export const decks = (rows, deck) => { const D = new Map(); if (deck) for (const r of rows) if (r[0] <= 6 && r.length > 4) for (let i = 1; i + 1 < r.length; i += 2) { const on = +deck(r, r[i], r[i + 1]); if (on) { const k = key(r[i], r[i + 1]); D.set(k, Math.max(D.get(k) || 0, on)); } } return Object.assign((x, y) => D.get(key(x, y)) || 0, { any: D.size > 0 }); };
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
