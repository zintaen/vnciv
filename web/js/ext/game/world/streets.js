// The ground plan the 3D draws and places things on (no three.js; the validator runs it in node:
// tools/validate_world.mjs). fitScene(C) → {roads, buildings, buildings_ms}, applied once when a scene is built:
// - roads: a scene row's drawn width is its world-core edge's (core/space.js edgeWidth: the OSM width tag, else its
//   lanes × LANE_W, else the class width, a one-way street's narrower; when the core file is there) or the class width
//   (core/space.js ROAD_W, illustrative), narrowed, piece by piece,
//   to what the mapped (OSM) buildings beside it leave: half-width ≤ the distance from the centre line to the nearest
//   building − GAP. Rows are cut into pieces of ≤ STEP m, each piece carrying its own
//   width `w` (m); where not even MIN_W fits (the line runs under or against a mapped building: a passage, or the
//   data's error) no piece is drawn;
// - buildings: two mapped footprints overlapping by up to SNAP m (the pipeline simplifies outlines to 1 m, so shared
//   walls of a row of nhà ống cross a little) — the smaller one's vertices inside the larger move onto its wall;
// - buildings_ms: the ML footprints (Microsoft, Google: machine-detected, misses and false detections exist; a block of
//   joined houses is often one shape) are cut where they reach more than TOL into a fitted carriageway with its footpath,
//   an alley, a track bed, a mapped building or an earlier kept ML footprint: the parts beside it stay when a house still
//   fits them (PIECE_M2, PIECE_W). In water, nothing. The mapped data wins.
import { ROAD_W, LANE_W, segGrid, SIDEWALK, sideOf, createSpace, polyGrid, segPoly, inRing, ringDist, rowEdges, edgeWidth } from "../../../core/space.js";
import { surfaceRail } from "./place.js";
import { isFront } from "../measured/frame.js";
import { obb } from "../logic/collide.js";

export const GAP = 0.4, TOL = 0.3, STEP = 10;
export const FLUSH = 0.03; // m: what two walls, or a wall and a road's edge, may still share
/** The narrowest piece drawn (m): a hẻm between houses; where even that does not fit, the piece is not drawn. */
export const MIN_W = 1;
const REACH = 12; // m (the neighbour knows the houses 20 m past its edge: pipeline CTX_M)

const LEAN = 0.1, BIT = 0.5, NEAR = 3, CAR = 2.4; // the kerb draws in 1 m over 10 m of road, in pieces of 0.5 m that differ by 5 cm (as measured/frame.js joinRoads); within 3 m of a junction a step lies in the crossing carriageway; CAR: a piece a car fits stays one (core/graph.js CAR_ROOM closes a whole street by its narrowest place), the rest of the way to a narrower neighbour stays a step
/** The pieces of one row with no step in their kerbs: a wider piece draws in towards the narrower one it meets, never the other
 *  way, so no edge comes nearer a house. Not past a junction (cross: is (x, y) one?): there a street may change its width, the crossing
 *  carriageway takes the step up, and what lies beyond is no narrower for it. Everyone reads the pieces: the drawing, the pavement, the walkers, collision, lane_room. */
function eased(P, cross) {
  const at = [0], X = []; // m along the row at each piece's ends; its junctions
  for (const p of P) { let l = at.at(-1); if (cross(p[1], p[2])) X.push(l); for (let i = 1; i + 3 < p.length; i += 2) { l += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); if (cross(p[i + 2], p[i + 3])) X.push(l); } at.push(l); }
  const meets = P.map((p, k) => k > 0 && P[k - 1].at(-2) === p[1] && P[k - 1].at(-1) === p[2]); // (a gap: a house stands there)
  return P.flatMap((p, k) => {
    const L = []; // [from, to, m, width there]: what draws this piece in
    for (let j = k; meets[j]; j--) L.push([at[j], X.reduce((m, x) => (x >= at[j] - NEAR && x < m ? x : m), Infinity), at[j], P[j - 1].w]);
    for (let j = k + 1; meets[j]; j++) L.push([X.reduce((m, x) => (x <= at[j] + NEAR && x > m ? x : m), -Infinity), at[j], at[j], P[j].w]);
    const lim = L.filter(([a, b, t, v]) => a < at[k + 1] && b > at[k] && v + 2 * LEAN * Math.max(at[k] - t, t - at[k + 1], 0) < p.w); if (!lim.length) return [p];
    const wide = (s, e) => Math.max(Math.min(p.w, CAR), lim.reduce((m, [a, b, t, v]) => ((s + e) / 2 < a || (s + e) / 2 > b ? m : Math.min(m, v + 2 * LEAN * Math.min(Math.abs(s - t), Math.abs(e - t)))), p.w)), out = []; let s = at[k], q = null;
    const go = (x0, y0, x1, y1, w) => { if (!q || q.w !== w) { q = [p[0], x0, y0]; q.w = w; q.room = p.room + (p.w - w) / 2; q.walk = p.walk + (p.w - w) / 2; q.src = p.src; q.cut = p; if (p.soft) q.soft = true; if (p.top) q.top = p.top; out.push(q); } q.push(x1, y1); };
    for (let i = 1; i + 3 < p.length; i += 2) {
      const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]), n = Math.max(1, Math.ceil(l / BIT)), on = (j, o) => (j === n ? p[i + 2 + o] : p[i + o] + ((p[i + 2 + o] - p[i + o]) * j) / n), W = (m) => wide(s + (l * m) / n, s + (l * (m + 1)) / n);
      for (let j = 0; j < n;) { const w = W(j); let m = j + 1; if (w === p.w) while (m < n && W(m) === w) m++; go(on(j, 0), on(j, 1), on(m, 0), on(m, 1), w); j = m; } // (what keeps its full width stays one piece)
      s += l;
    }
    return out;
  });
}

const bbox = (r, from) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = from; i + 1 < r.length; i += 2) { if (r[i] < x0) x0 = r[i]; if (r[i] > x1) x1 = r[i]; if (r[i + 1] < y0) y0 = r[i + 1]; if (r[i + 1] > y1) y1 = r[i + 1]; } return [x0, y0, x1, y1]; };

/** Rows [cls, x0, y0, …] → {roads: the same lines cut into pieces of constant fitted width (row.w, m) with the room
 *  (m) left between kerb and houses (row.room), classes 5 and 7 untouched (6, the street tiles' service roads, fitted
 *  as 0–4); narrow: Map(scene row → its narrowest piece, 0 where
 *  a piece is not drawn)}. */
export function fitRoads(rows, buildings, widths = null, seen = [], side = null) {
  const bg = polyGrid(buildings, 2), sg = polyGrid(seen, 2), out = [], seg = [0, 0, 0, 0], narrow = new Map();
  const met = new Map(), spot = (x, y) => `${Math.round(x * 10)},${Math.round(y * 10)}`, cross = (x, y) => met.get(spot(x, y)) > 1; // (a point two rows share)
  for (const r of rows) if (r[0] <= 6) for (const k of new Set(Array.from({ length: (r.length - 1) >> 1 }, (_, i) => spot(r[1 + 2 * i], r[2 + 2 * i])))) met.set(k, (met.get(k) || 0) + 1);
  // (a main road that goes on in another, wider one keeps that one's width so far that eased() draws it in evenly, 1 m each side in 10 m of road, at most half its length: on the narrower way, so that no lane of the wider one leaves the
  // asphalt. Only where just the two meet: at a fork or a junction the change stands. In the street tiles, where a way's width is its own: core/roadwidth.js)
  const ends = new Map(), wide = (r) => widths?.get(r) ?? side?.get(r)?.w ?? ROAD_W[r[0]];
  for (const r of rows) if (r[0] <= 2 && r.length > 4 && side?.get(r)?.once) for (const i of [1, r.length - 2]) { const k = spot(r[i], r[i + 1]); (ends.get(k) || ends.set(k, []).get(k)).push(r); }
  const onIn = (r, i) => { const l = ends.get(spot(r[i], r[i + 1])); return l?.length === 2 && l[0] !== l[1] && l.includes(r) ? wide(l[0] === r ? l[1] : l[0]) / 2 : 0; };
  // (the two arms of a road out of town whose axes lie nearer each other than their width: each ends in the middle between them, as far as its lanes fit)
  const arms = rows.filter((r) => side?.get(r)?.arm), ag = arms.length > 1 ? segGrid(arms, () => 0.01) : null;
  const apart = (row, half) => {
    let v = Infinity; const x = (seg[0] + seg[2]) / 2, y = (seg[1] + seg[3]) / 2, dx = seg[2] - seg[0], dy = seg[3] - seg[1], l = Math.hypot(dx, dy) || 1;
    ag.visit(x, y, 2 * half, (s) => { const X = s[2] - s[0], Y = s[3] - s[1], L = Math.hypot(X, Y) || 1, u = ((x - s[0]) * X + (y - s[1]) * Y) / L; if (arms[s[5]] !== row && u >= 0 && u <= L && X * dx + Y * dy < -0.95 * L * l) v = Math.min(v, Math.abs((x - s[0]) * Y - (y - s[1]) * X) / L); });
    return Math.max(v / 2, (side.get(row).arm * LANE_W) / 2);
  };
  for (const row of rows) {
    const c = row[0];
    if (!(c <= 4 || c === 6)) { const w = widths?.get(row); if (w != null && w !== ROAD_W[c]) { const q = row.slice(); q.w = w; q.src = row; out.push(q); } else out.push(row); continue; } // (pedestrian streets, footways: their OSM width, not fitted)
    const how = side?.get(row), hwMax = (widths?.get(row) ?? how?.w ?? ROAD_W[c]) / 2;
    const from = hwMax && c <= 2 ? onIn(row, 1) : 0, to = hwMax && c <= 2 ? onIn(row, row.length - 2) : 0;
    // m to the nearest house seen from above, step by step
    const steps = [], along = [], lane = how?.once ? Infinity : c === 6 ? 2 : c === 4 ? 3 : Infinity; // (a hẻm is as narrow as those houses leave it, down to what a motorbike, or a car, needs)
    for (let i = 1; i + 3 < row.length; i += 2) for (let k = 0, n = Math.max(1, Math.ceil(Math.hypot(row[i + 2] - row[i], row[i + 3] - row[i + 1]) / STEP)); k < n; k++) {
      let m1 = Infinity;
      if (seen.length) {
        const [ax, ay, bx, by] = [row[i], row[i + 1], row[i + 2], row[i + 3]], e0 = hwMax + GAP + 2.5; let e = e0;
        seg[0] = ax + ((bx - ax) * k) / n; seg[1] = ay + ((by - ay) * k) / n; seg[2] = ax + ((bx - ax) * (k + 1)) / n; seg[3] = ay + ((by - ay) * (k + 1)) / n;
        // (a large outline that lies across the line says nothing: a block of joined houses)
        sg.each(Math.min(seg[0], seg[2]) - e, Math.min(seg[1], seg[3]) - e, Math.max(seg[0], seg[2]) + e, Math.max(seg[1], seg[3]) + e, (b) => { if (seen[b].gone) return; const m = segPoly(seg, seen[b], 2); if (m > TOL || Math.abs(ringArea(seen[b])) < 250) e = Math.min(e, m); });
        if (e < e0) m1 = e;
      }
      along.push((along.at(-1) ?? 0) + Math.hypot(row[i + 2] - row[i], row[i + 3] - row[i + 1]) / n); steps.push(m1);
    }
    // (one width for the whole way, what a quarter of it is narrower than: their outlines are 1-2 m out, and an edge that follows each of them is a saw)
    // (a street tile holds a part of the way: there what REACH m either side leave, which the next tile knows as well, so the two draw one width)
    const quarter = (l) => Math.max(lane, Math.floor((l.sort((p, q) => p - q)[l.length >> 2] - GAP) * 4) / 2), one = lane < Infinity && steps.length ? quarter(steps.slice()) : Infinity;
    let piece = null, at = 0; const first = out.length;
    for (let i = 1; i + 3 < row.length; i += 2) {
      const ax = row[i], ay = row[i + 1], bx = row[i + 2], by = row[i + 3], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / STEP));
      for (let k = 0; k < n; k++) {
        const m1 = steps[at], l0 = at ? along[at - 1] : 0, l1 = along.at(-1) - along[at], half = along.at(-1) / 2, hw = Math.max(hwMax, l0 < Math.min(half, (from - hwMax) / LEAN) ? from : 0, l1 < Math.min(half, (to - hwMax) / LEAN) ? to : 0), tight = side && lane < Infinity ? quarter(steps.filter((_, j) => Math.abs(along[j] - along[at]) <= REACH)) : one; at++;
        seg[0] = ax + ((bx - ax) * k) / n; seg[1] = ay + ((by - ay) * k) / n; seg[2] = ax + ((bx - ax) * (k + 1)) / n; seg[3] = ay + ((by - ay) * (k + 1)) / n;
        let d = hw + GAP + 2.5; // (2.5: enough to tell a sidewalk's room)
        bg.each(Math.min(seg[0], seg[2]) - d, Math.min(seg[1], seg[3]) - d, Math.max(seg[0], seg[2]) + d, Math.max(seg[1], seg[3]) + d, (b) => { d = Math.min(d, segPoly(seg, buildings[b], 2)); });
        const w = Math.min(ag && how?.arm ? Math.floor(apart(row, hw) * 4) / 2 : Infinity, Math.min(hw, Math.floor((d - GAP) * 4) / 4) * 2, tight); // (0.25 m steps)
        if (w < MIN_W) { if (piece) out.push(piece); piece = null; narrow.set(row, 0); continue; } // (under or against a mapped building: a passage, or the data's)
        narrow.set(row, Math.min(narrow.get(row) ?? Infinity, w));
        if (!piece || piece.w !== w) {
          if (piece) out.push(piece);
          piece = [c, seg[0], seg[1]]; piece.w = w; piece.room = Infinity; piece.src = row; if (how?.soft) piece.soft = true; if (how?.top) piece.top = how.top;
        }
        piece.room = Math.min(piece.room, d - w / 2); // (m between the kerb and the nearest house)
        piece.walk = Math.min(piece.walk ?? Infinity, Math.max(0, m1 - w / 2)); // (the same to the nearest house seen from above: the assumed pavement gives way to it)
        piece.push(seg[2], seg[3]);
      }
    }
    if (piece) out.push(piece);
    if (out.length > first + 1) out.push(...eased(out.splice(first), cross));
  }
  return { roads: out, narrow };
}

/** Do ring rows r and B reach more than TOL into each other (at a corner or the middle of a wall, both ways)? */
function into(r, B) {
  const deep = (Q, x, y) => inRing(Q, x, y, 2) && ringDist(Q, x, y, 2) > TOL;
  for (const [P, Q] of [[r, B], [B, r]]) for (let i = 2, j = P.length - 2; i + 1 < P.length; j = i, i += 2) if (deep(Q, P[i], P[i + 1]) || deep(Q, (P[i] + P[j]) / 2, (P[i + 1] + P[j + 1]) / 2)) return true;
  return false;
}

/** Mapped footprints with the shallow overlaps of simplification removed (see the head); deeper ones (data) stay. */
export const SNAP = 1.5;
export function snapBuildings(B) {
  const g = polyGrid(B, 2), out = B.slice(), area = B.map((r) => { const [x0, y0, x1, y1] = bbox(r, 2); return (x1 - x0) * (y1 - y0); });
  B.forEach((A, a) => {
    const [x0, y0, x1, y1] = g.box[a];
    g.each(x0, y0, x1, y1, (b) => {
      if (b <= a || isFront(A) || isFront(B[b])) return; // (measured fronts stand where they were measured)
      const [s, l] = area[a] <= area[b] ? [a, b] : [b, a];
      for (const [p, q] of [[s, l], [l, s]]) { // (the smaller's corners onto the larger's wall, then the other way)
        const P = out[p], Q = out[q];
        let n = 0, deep = 0;
        for (let i = 2; i + 1 < P.length; i += 2) if (inRing(Q, P[i], P[i + 1], 2)) { n++; deep = Math.max(deep, ringDist(Q, P[i], P[i + 1], 2)); }
        if (!n || deep <= TOL || deep > SNAP || n * 2 === P.length - 2) continue; // (none, within tolerance, data, or inside it)
        const R = P.slice();
        for (let i = 2; i + 1 < R.length; i += 2) if (inRing(Q, R[i], R[i + 1], 2)) { const m = nearestOn(Q, R[i], R[i + 1]); R[i] = m[0]; R[i + 1] = m[1]; }
        out[p] = R;
      }
    });
  });
  B.forEach((_, a) => { // (what still stands a little in another gives way to the larger one; one wholly in another, a tower on its base, stays)
    if (isFront(B[a])) return;
    g.each(...g.box[a], (b) => {
      if (b === a || area[a] > area[b] || (area[a] === area[b] && a < b) || isFront(B[b]) || depth(out[a], out[b]) <= FLUSH) return;
      const q = flush(out[a], out[b]); if (q && Math.abs(ringArea(q)) > 0.7 * Math.abs(ringArea(out[a]))) { delete q.src; out[a] = q; }
    });
  });
  return out;
}
/** The nearest point on ring r's boundary (from index 2) to (x, y). */
function nearestOn(r, x, y) {
  let best = Infinity, bx = x, by = y;
  const n = (r.length - 2) >> 1;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = r[2 + j * 2], ay = r[3 + j * 2], cx = r[2 + i * 2], cy = r[3 + i * 2], dx = cx - ax, dy = cy - ay, L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)), px = ax + dx * t, py = ay + dy * t, d = Math.hypot(px - x, py - y);
    if (d < best) { best = d; bx = px; by = py; }
  }
  return [bx, by];
}

/** Smallest piece of a cut ML footprint that is still drawn: area (m²) and width (m). */
export const PIECE_M2 = 6, PIECE_W = 2;
const ringArea = (r) => { let a = 0; for (let i = 2, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return a / 2; };
/** The parts of ring row r ([h, src, x0, y0, …]) where nx·x + ny·y ≥ c: any simple ring, each part a ring of its own (cut
 *  points paired along the line, so no part hangs on another by a seam). */
function halfPlane(r, nx, ny, c) {
  const n = (r.length - 2) >> 1, D = [];
  let out = 0;
  for (let i = 0; i < n; i++) { let d = nx * r[2 + 2 * i] + ny * r[3 + 2 * i] - c; if (Math.abs(d) < 1e-6) d = 1e-6; D.push(d); if (d < 0) out++; }
  if (!out) return [r];
  if (out === n) return [];
  const chains = [], cuts = []; // chain: the kept vertices between two cuts; cut: {t (along the line), ch, end}
  const first = D.findIndex((d, i) => d > 0 && D[(i + n - 1) % n] < 0);
  let cur = null;
  const cross = (i, j) => { const f = D[i] / (D[i] - D[j]); return [r[2 + 2 * i] + (r[2 + 2 * j] - r[2 + 2 * i]) * f, r[3 + 2 * i] + (r[3 + 2 * j] - r[3 + 2 * i]) * f]; };
  for (let k = 0; k <= n; k++) {
    const i = (first + k) % n, h = (i + n - 1) % n;
    if (D[h] > 0 !== D[i] > 0) {
      const p = cross(h, i), cut = { t: p[1] * nx - p[0] * ny, ch: null, end: !!cur };
      if (cur) { cur.push(...p); cut.ch = cur; cur = null; } else { if (k === n) break; cur = [...p]; cut.ch = cur; chains.push(cur); }
      cuts.push(cut);
    }
    if (D[i] > 0 && k < n) cur.push(r[2 + 2 * i], r[3 + 2 * i]);
  }
  cuts.sort((p, q) => p.t - q.t);
  const next = new Map();
  for (let i = 0; i + 1 < cuts.length; i += 2) { const [p, q] = [cuts[i], cuts[i + 1]]; if (p.end === q.end) return []; next.set((p.end ? p : q).ch, (p.end ? q : p).ch); } // (a ring that crosses itself: no part of it)
  const parts = [], done = new Set();
  for (const c0 of chains) { if (done.has(c0)) continue; const o = [r[0], r[1]]; for (let c1 = c0; c1 && !done.has(c1); c1 = next.get(c1)) { done.add(c1); for (const v of c1) o.push(v); } parts.push(o); }
  return parts;
}
/** Ring row r less the rectangle q = [cx, cy, ux, uy (its long axis), half length, half width]: the parts beyond each side;
 *  r itself when it reaches no more than tol into it. */
export function lessRect(r, [cx, cy, ux, uy, L, W, tol = TOL]) {
  const sides = [[-uy, ux, W], [uy, -ux, W], [ux, uy, L], [-ux, -uy, L]], out = []; // (beside it first: the long parts whole)
  let rest = [r];
  for (const [nx, ny, h] of sides) { rest = rest.flatMap((p) => halfPlane(p, -nx, -ny, -(nx * cx + ny * cy + h - tol))); if (!rest.length) return [r]; }
  rest = [r];
  for (const [nx, ny, h] of sides) {
    const c = nx * cx + ny * cy + h, inner = [];
    for (const p of rest) { out.push(...halfPlane(p, nx, ny, c)); inner.push(...halfPlane(p, -nx, -ny, -c)); }
    rest = inner;
  }
  return out;
}
/** How deep (m) ring rows P and Q stand in each other: their walls looked at every metre. */
function depth(P, Q) {
  let d = 0;
  for (const [A, B] of [[P, Q], [Q, P]]) for (let i = 2, j = A.length - 2; i + 1 < A.length; j = i, i += 2) {
    const n = Math.max(1, Math.ceil(Math.hypot(A[i] - A[j], A[i + 1] - A[j + 1])));
    for (let k = 0; k < n; k++) { const x = A[j] + ((A[i] - A[j]) * k) / n, y = A[j + 1] + ((A[i + 1] - A[j + 1]) * k) / n; if (inRing(B, x, y, 2)) d = Math.max(d, ringDist(B, x, y, 2)); }
  }
  return d;
}
/** Ring row p cut back to the wall of the block K it stands in, a wall of K at a time, the one that costs least first; null when no
 *  house is left of it. */
function flush(p, K) {
  const s = Math.sign(ringArea(K)), a0 = Math.abs(ringArea(p));
  for (let left = 6; depth(p, K) > FLUSH; left--) {
    if (!left) return null;
    let best = null, most = 0;
    for (let i = 2, j = K.length - 2; i + 1 < K.length; j = i, i += 2) {
      const dx = K[i] - K[j], dy = K[i + 1] - K[j + 1], L = Math.hypot(dx, dy); if (L < 0.2) continue;
      const nx = (s * dy) / L, ny = (-s * dx) / L, c = nx * K[j] + ny * K[j + 1];
      if (segPoly([K[j], K[j + 1], K[i], K[i + 1]], p, 2) > 0) continue; // (a wall he does not reach)
      for (const q of halfPlane(p, nx, ny, c)) { const a = Math.abs(ringArea(q)); if (a > most && q !== p) { most = a; best = q; } }
    }
    if (!best || most < Math.max(PIECE_M2, 0.3 * a0)) return null;
    best.src = p.src ?? p; p = best;
  }
  return p;
}
/** Ring row r drawn together towards its middle until bad(r) is false; null when it is no house any more. */
function shrunk(r, bad) {
  const { cx, cy } = obb(r.slice(2));
  for (let f = 1; f > 0.3; f -= 0.1) { const q = r.map((v, i) => (i < 2 ? v : i & 1 ? cy + (v - cy) * f : cx + (v - cx) * f)); if (Math.abs(ringArea(q)) < PIECE_M2) return null; if (!bad(q)) { q.src = r.src ?? r; return q; } }
  return null;
}
/** Is a cut row still a house? */
export const whole = (p) => { if (Math.abs(ringArea(p)) < PIECE_M2) return false; const o = obb(p.slice(2)); return Math.min(o.L, o.W) >= PIECE_W; };
/** The rectangle round ring row B by its longest edge, for lessRect. */
const rectOf = (B) => { const o = obb(B.slice(2)); return [o.cx, o.cy, o.ux, o.uy, o.L / 2, o.W / 2]; };

/** The ML footprints kept (see the head): sp is a core/space createSpace over the fitted roads. A part cut off a row has the
 *  row it came from as `src`. */
export function* keepMs(C, sp) {
  const osm = polyGrid(C.buildings || [], 2), kept = [], keptG = { rings: kept, each: null };
  const grid = new Map(), cell = 20, key = (a, b) => a * 100003 + b;
  let seen = new Uint32Array((C.buildings_ms || []).length * 2 + 16), stamp = 0; // (no Set per query: a scene asks once per part)
  keptG.each = (x0, y0, x1, y1, f) => { stamp++; for (let a = Math.floor(x0 / cell); a <= Math.floor(x1 / cell); a++) for (let b = Math.floor(y0 / cell); b <= Math.floor(y1 / cell); b++) { const l = grid.get(key(a, b)); if (l) for (const k of l) if (seen[k] !== stamp) { seen[k] = stamp; f(k); } } };
  const walk = (row) => (row[0] <= 4 ? Math.min(sideOf(row) / 2, Math.max(0, row.room ?? Infinity), row.walk ?? Infinity) : 0); // (the footpath beside the carriageway, as wide as the mapped houses leave it)
  // cut each part by what `rects` finds in its way until nothing is; what is left of a cut row must be a house still
  // (a cut makes new corners, which can lie in the next thing: asked again of the parts; what never comes free is dropped)
  const cut = (parts, rects, left = 4) => parts.flatMap((p) => {
    const ws = rects(p); if (!ws.length) return [p]; if (!left) return [];
    let q = [p]; for (const w of ws) q = q.flatMap((r) => lessRect(r, w));
    return cut(q.filter(whole), rects, left - 1);
  });
  const ways = (kerb) => (r) => {
    const [x0, y0, x1, y1] = bbox(r, 2), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rad = Math.hypot(x1 - x0, y1 - y0) / 2, out = [];
    for (const g of [sp.road, sp.walkway, sp.railGrid]) g.visit(cx, cy, rad + g.reach + 3.5, (s) => {
      const row = g === sp.road ? sp.inputs.roads[s[5]] : null, h = s[4] + (row && !kerb ? walk(row) : 0);
      if (h - segPoly(s, r, 2) <= FLUSH) return;
      const dx = s[2] - s[0], dy = s[3] - s[1], L = Math.hypot(dx, dy); if (L < 1e-6) return;
      const e = out[out.length - 1];
      if (e && e.row === s[5] && e.g === g && e.i + 2 === s[6] && Math.abs(h - e[5]) < 1e-6 && e[2] * dx + e[3] * dy > 0.9999999 * L) { e[0] += dx / 2; e[1] += dy / 2; e[4] += L / 2; e.i = s[6]; return; } // (a straight road's next step: one cut)
      out.push(Object.assign([(s[0] + s[2]) / 2, (s[1] + s[3]) / 2, dx / L, dy / L, L / 2 + s[4], h, FLUSH], { row: s[5], g, i: s[6] }));
    });
    return out;
  };
  const houses = (g) => (r) => { const out = [], b = bbox(r, 2); g.each(...b, (k) => { if (into(r, g.rings[k])) out.push(rectOf(g.rings[k])); }); return out; };
  // an outline a machine saw that Google's raster of 2023 does not show (row.gone), on the pavement of a through street: a
  // canopy, a stall, a parked bus, not a house
  const kerbside = (r) => { const [x0, y0, x1, y1] = bbox(r, 2), g = sp.road; let q = false; g.visit((x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0) / 2 + g.reach + 7, (s) => { const c = sp.inputs.roads[s[5]][0]; q ||= c <= 3 && segPoly(s, r, 2) < s[4] + SIDEWALK(c) - 1; }); return q; };
  const within = (g, x, y) => { let q = false; g.each(x, y, x, y, (k) => { q ||= inRing(g.rings[k], x, y, 2); }); return q; };
  const near = (q) => { const l = []; for (const g of [osm, keptG]) g.each(...bbox(q, 2), (k) => l.push(g.rings[k])); return l; };
  let n = 0;
  for (const r of C.buildings_ms || []) {
    if (++n % 1000 === 0) yield;
    if (r.gone && kerbside(r)) continue;
    let parts = cut(cut(cut([r], ways(false)), houses(osm)), houses(keptG));
    if (!parts.length) parts = cut(cut(cut([r], ways(true)), houses(osm)), houses(keptG)); // (a house stands there: better its corner on the footpath than an empty plot)
    if (!parts.length) parts = cut([r], ways(true)).filter((p) => { const o = obb(p.slice(2)); return !within(osm, o.cx, o.cy) && !within(keptG, o.cx, o.cy); }).map((p) => shrunk(p, (q) => houses(osm)(q).length || houses(keptG)(q).length)).filter(Boolean); // (squeezed between two crooked ones: drawn smaller, round its middle, till it stands in neither)
    for (const p0 of parts) {
      let p = p0;
      for (const g of [osm, keptG]) { const b = bbox(p, 2), l = []; g.each(...b, (k) => l.push(k)); for (const k of l) { p = p && flush(p, g.rings[k]); } if (!p) break; }
      if (!p) { p = shrunk(p0, (q) => near(q).some((K) => depth(q, K) > FLUSH)); if (!p) continue; }
      let bad = false; // (a house over water stays, whole: the builders say which stand on posts and which were never there, pipeline/build/shore_houses.py)
      for (let i = 2, j = p.length - 2; i + 1 < p.length && !bad; j = i, i += 2) bad = !!C.measured && (C.measured.inside(p[i], p[i + 1]) || C.measured.inside((p[i] + p[j]) / 2, (p[i + 1] + p[j + 1]) / 2)); // (a measured street has its own fronts)
      if (bad) continue;
      if (p !== r) { p.src = r; if (r.posts) p.posts = true; if (r.film) p.film = true; }
      const [x0, y0, x1, y1] = bbox(p, 2), k = kept.push(p) - 1;
      if (k >= seen.length) { const s = new Uint32Array(seen.length * 2); s.set(seen); seen = s; }
      for (let a = Math.floor(x0 / cell); a <= Math.floor(x1 / cell); a++) for (let b = Math.floor(y0 / cell); b <= Math.floor(y1 / cell); b++) (grid.get(key(a, b)) || grid.set(key(a, b), []).get(key(a, b))).push(k);
    }
  }
  return kept;
}

const _clip = [0, 0, 0, 0, 0, 0];
function clipSegBox(x0, y0, x1, y1, H) {
  const dx = x1 - x0, dy = y1 - y0;
  let t0 = 0, t1 = 1;
  for (let k = 0; k < 4; k++) {
    const p = k === 0 ? -dx : k === 1 ? dx : k === 2 ? -dy : dy;
    const q = k === 0 ? x0 + H : k === 1 ? H - x0 : k === 2 ? y0 + H : H - y0;
    if (p === 0) { if (q < 0) return false; }
    else {
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
      else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
  }
  _clip[0] = x0 + dx * t0; _clip[1] = y0 + dy * t0;
  _clip[2] = x0 + dx * t1; _clip[3] = y0 + dy * t1;
  _clip[4] = t0; _clip[5] = t1;
  return true;
}

function coreRowsClipped(coreEdges, H, clsMin = 6, clsMax = 6) {
  const rows = [], edges = new Map();
  for (const e of coreEdges) {
    if ((e.flags & 16) || e.cls < clsMin || e.cls > clsMax || !e.pts || e.pts.length < 4 || (e.len != null && e.len < 6)) continue;
    let cur = null;
    for (let i = 0; i + 3 < e.pts.length; i += 2) {
      if (!clipSegBox(e.pts[i], e.pts[i + 1], e.pts[i + 2], e.pts[i + 3], H)) { if (cur) { rows.push(cur); edges.set(cur, e); cur = null; } continue; }
      if (!cur) cur = [e.cls, _clip[0], _clip[1], _clip[2], _clip[3]];
      else cur.push(_clip[2], _clip[3]);
      if (_clip[5] < 1) { rows.push(cur); edges.set(cur, e); cur = null; }
    }
    if (cur && cur.length >= 5) { rows.push(cur); edges.set(cur, e); }
  }
  return { rows, edges };
}

/** The scene's fitted ground plan: {roads, buildings, buildings_ms, drive, narrow, lines (the scene rows)} (see the
 *  head; narrow: fitRoads'; edges: Map(scene row → its world-core edge) or null; each piece's `src` is its scene row); drive: the scene rows wide
 *  enough all along for the illustrative f(t) vehicles (logic.js planVehicles: lanes 3.2 m out on classes ≤ 1, 1.8 m
 *  on the others, plus half a car). */
/** The land of C without the strips laid under a street (pipeline/build/game_city.py banks) that OpenStreetMap puts on a level over the ground without calling it a bridge: over water that is one
 *  (Huế's Trường Tiền, layer 2: its street lay on a bank in the river, under the water). Any other street on such a strip is a causeway. The islands stay. */
export function noStripsUnder(C) {
  const E = C.isles && C.land?.length > C.isles.length && (C.coreRoads?.edges || []).filter((e) => e.layer > 0 && !(e.flags & 16)); if (!E?.length) return C.land;
  const G = polyGrid(C.land), over = (e) => { const m = new Map(); for (let i = 0; i + 3 < e.pts.length; i += 2) { const dx = e.pts[i + 2] - e.pts[i], dy = e.pts[i + 3] - e.pts[i + 1], L = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(L / 4)); for (let k = 0; k < n; k++) { const at = G.inside(e.pts[i] + (dx * (k + 0.5)) / n, e.pts[i + 1] + (dy * (k + 0.5)) / n); if (at >= 0) m.set(at, (m.get(at) || 0) + L / n); } } return m; };
  const off = new Set(); for (const e of E) for (const [k, m] of over(e)) if (m >= 12 && !C.isles.includes(C.land[k])) off.add(k); if (!off.size) return C.land;
  for (const e of C.coreRoads.edges) if (!(e.layer > 0) && !(e.flags & 16)) for (const [k, m] of over(e)) if (m >= 12) off.delete(k);
  return C.land.filter((_, k) => !off.has(k));
}
export function fitScene(C) { const g = fitSlices(C); let r; do r = g.next(); while (!r.done); return r.value; }
/** The same in slices: a generator that yields between its parts (world.js buildWorld pauses there). */
export function* fitSlices(C) {
  const land = noStripsUnder(C); if (land !== C.land) C = { ...C, land };
  const baseRows = [...(C.roads || [])];
  const edges = C.coreRoads ? rowEdges(baseRows, C.coreRoads.edges) : null; // (C.coreRoads: core/roads.js decodeRoads of the scene's file)
  if (C.coreRoads?.edges?.length && C.coreRoads.edges[0]?.pts) {
    const extra = coreRowsClipped(C.coreRoads.edges, C.half_m || 1500, 6, 6);
    for (const r of extra.rows) { baseRows.push(r); edges?.set(r, extra.edges.get(r)); }
  }
  let widths = null;
  if (edges) { widths = new Map(); for (const [r, e] of edges) widths.set(r, edgeWidth(e)); }
  const buildings = snapBuildings(C.buildings || []), { roads, narrow } = fitRoads(baseRows, buildings, widths, (!C.measured && C.buildings_ms) || [], C.side); // (a square with a measured street keeps its side streets' widths: their mouths were measured)
  let rail = C.rail;
  if ((C.rail || []).some((r) => r[0] === 1)) {
    const bg = polyGrid(buildings, 2);
    rail = surfaceRail(C.rail, (x, y) => bg.touch(x, y, 0.2));
  }
  yield;
  const sp = createSpace({ ...C, buildings, buildings_ms: [], rail }, { roads });
  yield;
  const drive = (C.roads || []).filter((r) => r[0] > 4 || (narrow.get(r) ?? Infinity) >= (r[0] <= 1 ? 8.2 : 5.4));
  const out = { roads, buildings, buildings_ms: yield* keepMs({ ...C, buildings }, sp), drive, narrow, lines: baseRows, space: sp, edges };
  if (C.rail) out.rail = rail; if (C.land) out.land = C.land;
  return out;
}
