// The outlines of the shared street squares (core/streetplan.js) as flat triangles, off the page's own thread: geom.js planMesh lays the ground's height under them.
// The same file is the worker and, where there is none (node, an old browser), the code the page runs itself.
import { ShapeUtils, Vector2 } from "../../vendor/three/three.core.js";
import { inRing, KERB_M, PAVE } from "../../core/space.js";
import { MAKE } from "./detail/spawn.js";
import { cutAtRamps, dropped } from "../../core/kerbs.js";
import { kerbLift, LAP, readPlan, ringsOf, T, thin } from "../../core/streetplan.js";

export const KINDS = ["walk", "verge", "kerb", "road"], BLOCK = 64; // (m: triangles are saved within a block of squares)
const area = (r) => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return a; };

/** What of a convex polygon [[x, y, …more numbers]] lies where f ≥ 0. */
const clip = (P, f) => { const out = []; for (let n = 0; n < P.length; n++) { const p = P[n], q = P[(n + 1) % P.length], d = f(p), e = f(q); if (d >= 0) out.push(p); if ((d > 0 && e < 0) || (d < 0 && e > 0)) { const t = d / (d - e); out.push(p.map((v, k) => v + (q[k] - v) * t)); } } return out; };
/** Triangles over points P with their diagonals turned until none could be shorter across (Delaunay): in the narrow kerb each then goes from its foot to its top, none lies along one edge. */
export function flips(P, tris) {
  const at = new Map(), key = (a, b) => a * 1e6 + b, put = (n) => { const t = tris[n]; for (let k = 0; k < 3; k++) at.set(key(t[k], t[(k + 1) % 3]), n); }; tris.forEach((_, n) => put(n)); let todo = [...at.keys()], left = 40 * tris.length;
  const turn = (a, b, c) => (P[b][0] - P[a][0]) * (P[c][1] - P[a][1]) - (P[b][1] - P[a][1]) * (P[c][0] - P[a][0]), cos = (o, a, b) => { const ax = P[a][0] - P[o][0], ay = P[a][1] - P[o][1], bx = P[b][0] - P[o][0], by = P[b][1] - P[o][1]; return (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1); };
  while (todo.length && left-- > 0) {
    const e = todo.pop(), a = Math.floor(e / 1e6), b = e % 1e6, m = at.get(e), n = at.get(key(b, a)); if (m === undefined || n === undefined) continue;
    const c = tris[m].find((v) => v !== a && v !== b), d = tris[n].find((v) => v !== a && v !== b); if (c === undefined || d === undefined || c === d) continue;
    const x = cos(c, a, b), y = cos(d, a, b); if (x * Math.sqrt(Math.max(0, 1 - y * y)) + y * Math.sqrt(Math.max(0, 1 - x * x)) > -1e-6 || turn(a, d, c) <= 1e-9 || turn(d, b, c) <= 1e-9) continue;
    at.delete(e); at.delete(key(b, a)); tris[m] = [a, d, c]; tris[n] = [d, b, c]; put(m); put(n); todo.push(key(a, d), key(d, b), key(b, c), key(c, a));
  }
  return tris;
}
/** Which dropped kerbs lie by a triangle; null: none. */
const near = (ramps, a, b, c) => { if (!ramps) return null; const x0 = Math.min(a.x, b.x, c.x) - 2.7, x1 = Math.max(a.x, b.x, c.x) + 2.7, y0 = Math.min(a.y, b.y, c.y) - 2.7, y1 = Math.max(a.y, b.y, c.y) + 2.7, l = ramps.filter((r) => r.x > x0 && r.x < x1 && r.y > y0 && r.y < y1); return l.length ? l : null; };
/** A convex polygon [[x, y, lift]], anticlockwise, into a block's layer. */
const fan = (A, P, r) => { const o = P.map(([x, y, l]) => A.put(x, y, l, r)); for (let n = 1; n + 1 < P.length; n++) A.tri3(o[0], o[n], o[n + 1]); };

/** Triangles tri over the points p [x, y…] of heights h with the points left out that lie within NEAR of what the others span, and none of the outline moved by more than
 *  reach(v). tag: the class whose colour a point wears: only among its like. side(x, y): bits of the area's borders it is on: a point there goes only between two others of that border. */
const FREE = 1e9, NEAR = 0.015, NEXT = [[0, 0], [1e-6, 0], [0, 1e-6], [1e-6, 1e-6]]; // m (NEXT: a point on a square's side is the last one's too)
function fewer(p, tri, h, tag, reach, side, ground) {
  const n = h.length, star = Array.from({ length: n }, () => new Set()), live = new Set(), X = (i) => p[i * 2], Y = (i) => p[i * 2 + 1]; for (const t of tri) { live.add(t); for (const v of t) star[v].add(t); }
  const turn = (a, b, c) => (X(b) - X(a)) * (Y(c) - Y(a)) - (Y(b) - Y(a)) * (X(c) - X(a)), under = Array.from({ length: n }, () => []); // (under: the points left out that a triangle of this one covers; asked again when it goes)
  const line = Array.from({ length: n }, () => []); // (the outline's points left out between this one and the next)
  for (let round = 0; round < 3; round++) {
    let gone = 0;
    for (let v = 0; v < n; v++) {
      const S = star[v]; if (!S.size) continue;
      const next = new Map(); let ok = true; for (const t of S) { const i = t.indexOf(v), a = t[(i + 1) % 3]; if (next.has(a)) ok = false; next.set(a, t[(i + 2) % 3]); } if (!ok) continue;
      const ends = new Set(next.values()); let from = -1; for (const a of next.keys()) if (!ends.has(a)) { if (from >= 0) ok = false; from = a; } if (!ok) continue;
      const ring = [from >= 0 ? from : next.keys().next().value]; for (let a = next.get(ring[0]); a !== undefined && a !== ring[0] && ring.length <= S.size + 1; a = next.get(a)) ring.push(a); if (ring.some((i) => tag[i] !== tag[v])) continue;
      if (ring.length !== S.size + (from >= 0 ? 1 : 0) || ring.length < 3) { if (!(from >= 0 && ring.length === 2)) continue; }
      if (from >= 0) { // on the outline
        const a = ring[0], b = ring.at(-1), L = Math.hypot(X(b) - X(a), Y(b) - Y(a)); if (L < 1e-6 || [v, ...line[a], ...line[v]].some((q) => Math.abs(turn(a, b, q)) / L > reach(v))) continue; const s = side(X(v), Y(v)); if (s && (s & side(X(a), Y(a)) & side(X(b), Y(b))) !== s) continue; if (s ? Math.abs(turn(a, b, v)) / L > 1e-6 : ring.length === 2) continue; if (ring.length === 2) continue; if ([X, Y].some((c) => c(v) % T === 0 && (c(a) === c(v)) !== (c(b) === c(v)))) continue; // (where the drawing ends on a square's side a ribbon goes on: the corner stays)
        const t = ((X(v) - X(a)) * (X(b) - X(a)) + (Y(v) - Y(a)) * (Y(b) - Y(a))) / (L * L); if (t < 0 || t > 1 || Math.abs(h[a] + (h[b] - h[a]) * t - h[v]) > NEAR) continue;
      }
      const cut = ShapeUtils.triangulateShape(ring.map((i) => new Vector2(X(i), Y(i))), []).map((t) => t.map((i) => ring[i])); if (cut.length !== ring.length - 2) continue;
      const ask = [v]; for (const i of ring) for (const q of under[i]) ask.push(q); for (const q of under[v]) ask.push(q);
      if (cut.some((t) => turn(...t) < 1e-4) || !ask.every((q) => { for (const [a, b, c] of cut) { const D = turn(a, b, c), u = turn(b, c, q) / D, w = turn(c, a, q) / D, m = 1 - u - w; if (u >= -0.01 && w >= -0.01 && m >= -0.01) return Math.abs(u * h[a] + w * h[b] + m * h[c] - h[q]) <= NEAR; } return q !== v || from >= 0; })) continue;
      const g = ring.map((i) => ground(X(i), Y(i))), bent = (a, b) => { // (a new edge over a brow or a dip that no point of its own shows)
        const i = ring[a], j = ring[b], m = Math.ceil(Math.hypot(X(j) - X(i), Y(j) - Y(i)) * 2); for (let k = 1; k < m; k++) { const u = k / m, q = ground(X(i) + (X(j) - X(i)) * u, Y(i) + (Y(j) - Y(i)) * u); if (!(Math.abs(g[a] + (g[b] - g[a]) * u - q) <= NEAR)) return true; } return false; };
      if (cut.some((t) => t.some((i, k) => { const a = ring.indexOf(i), b = ring.indexOf(t[(k + 1) % 3]); return (b - a + ring.length) % ring.length !== 1 && bent(a, b); })) || (from >= 0 && bent(0, ring.length - 1))) continue;
      for (const t of [...S]) { live.delete(t); for (const i of t) star[i].delete(t); } for (const t of cut) { live.add(t); for (const i of t) star[i].add(t); }
      for (const q of new Set([v, ...under[v]])) for (const i of ring) under[i].push(q); under[v] = []; if (from >= 0) { line[from].push(v, ...line[v]); line[v] = []; } gone++;
    }
    if (!gone) break;
  }
  return [...live];
}

/** squares: [{t, parts: [[u, v, side in m]], z: the ground every metre, or at the four corners where one part does}], cls: each row's class → {kind: {p: [x, y…], l: the lift, r: the row whose colour it wears, i: triangles, s: [x0, y0, x1, y1…] the outer edges that go down to the ground}}. */
export function planShapes(squares, cls) {
  const B = {}; for (const k of KINDS) B[k] = { p: [], l: [], r: [], i: [], s: [] };
  const M = 4 * T + 1, V = [0, 1, 2, 3, 4].map(() => new Float64Array(M * M)), F = new Float64Array(M * M), row = new Int32Array(M * M), f = new Float64Array(M * M), o = [0, 0, 0, 0, 0, 0], cr = (r) => cls[r] ?? 4;
  const layer = (X0, Y0) => { // (a block's layer: each point once, its triangles)
    const A = { p: [], l: [], r: [], h: [], near0: [], tri: [], edge: false, z: null, t: null }, known = new Map();
    A.put = (x, y, up, r) => { const q = (Math.round((x - X0) * 4096) * 524288 + Math.round((y - Y0) * 4096)) * 1024 + Math.round((up + 1) * 200); let n = known.get(q); if (n === undefined) { n = A.l.length; known.set(q, n); A.p.push(x, y); A.l.push(up); A.r.push(r); A.h.push(A.z(x, y)); A.near0.push(readPlan(A.t, x, y, o)[0] < 0.6); } return n; };
    A.tri3 = (a, b, c) => { if (a !== b && b !== c && c !== a) A.tri.push([a, b, c]); }; return A;
  };
  const done = (kind, q, at, zs, X0, Y0) => { // a block's layer
    const b = B[kind], { p, l, r, h, near0, edge } = q, n = l.length, on = (v, o) => (v - o) % BLOCK === 0; if (!q.tri.length) return;
    const reach = kind === "kerb" ? () => 0.015 : kind === "road" ? () => 0.04 : kind === "walk" ? (v) => (near0[v] ? 0.015 : 0.05) : () => 0.05; // (the pavement reaches 3 cm over its kerb, the road 6 under it)
    const tri = fewer(p, q.tri, h.map((v, i) => v + l[i]), r.map((v) => (kind === "road" ? cr(v) : 0)), reach, (x, y) => (on(x, X0) ? (x === X0 ? 1 : 2) : 0) + (on(y, Y0) ? (y === Y0 ? 4 : 8) : 0), (x, y) => { for (const [a, b] of NEXT) { const z = zs.get(Math.floor((x - a) / T) * 100003 + Math.floor((y - b) / T)); if (z) return z(x, y); } });
    const to = new Int32Array(n).fill(-1); for (const t of tri) for (const v of t) { if (to[v] < 0) { to[v] = b.l.length; b.p.push(p[v * 2], p[v * 2 + 1]); b.l.push(l[v]); b.r.push(r[v]); } b.i.push(to[v]); }
    if (!edge) return; const once = new Set(); for (const t of tri) for (let i = 0; i < 3; i++) { const a = t[i], d = t[(i + 1) % 3]; if (!once.delete(d * n + a)) once.add(a * n + d); }
    // (two parts meet on a whole metre's line, one with a long side against two short ones: no edge of the pavement, an inner line; else the ground beside the street rises along it, over the pavement)
    const line = new Map(), on1 = (e) => { const a = Math.floor(e / n), d = e % n; for (const m of [0, 1]) if (p[a * 2 + m] === p[d * 2 + m] && p[a * 2 + m] % 1 === 0) return [`${m} ${p[a * 2 + m]}`, p[a * 2 + 1 - m], p[d * 2 + 1 - m]]; return null; };
    for (const e of once) { const q = on1(e); if (q) (line.get(q[0]) || line.set(q[0], []).get(q[0])).push(q); }
    const inner = (e) => { const q = on1(e); return !!q && line.get(q[0]).some((r) => (r[2] - r[1]) * (q[2] - q[1]) < 0 && Math.min(Math.max(r[1], r[2]), Math.max(q[1], q[2])) - Math.max(Math.min(r[1], r[2]), Math.min(q[1], q[2])) > 0.01); };
    for (const e of once) { // (the outer edge of a pavement, or of a carriageway, a lane or a track that has none beside it: upright, down to the ground)
      if (inner(e)) continue;
      const a = Math.floor(e / n), d = e % n, ax = p[a * 2], ay = p[a * 2 + 1], dx = p[d * 2], dy = p[d * 2 + 1], x = (ax + dx) / 2, y = (ay + dy) / 2; if ((ax === dx && ax % T === 0) || (ay === dy && ay % T === 0)) continue;
      const t = at.get(Math.floor(x / T) * 100003 + Math.floor(y / T)); if (!t) continue;
      const q = readPlan(t, x, y, o), vg = kind === "verge"; if (!vg && Math.abs(q[kind === "walk" ? 2 : 3]) < 0.35 && Math.min(q[0], q[1], q[5], kind === "walk" ? FREE : q[2]) > 0.2) { B.road.s.push(ax, ay, dx, dy); continue; } /* (a walkers' lane's, a track's: as low as a carriageway. Without it the ground beside them near a junction lay a step of 0.2 m lower) */ if (kind === "road" ? Math.abs(q[0]) > 0.35 || q[1] < -0.2 || q[5] < -0.1 : Math.abs(q[vg ? 5 : 1]) > 0.35 || q[0] < 0.2 || (vg && q[1] < 0.1)) continue; b.s.push(ax, ay, dx, dy);
    }
  };
  const flat = new Map(), one = (s) => { let q = flat.get(s); if (!q) flat.set(s, (q = { x: s.x, y: s.y, tx: s.tx, ty: s.ty, L: s.L, hw: s.hw, wk: s.wk, sf: s.sf, c: s.c, r: s.r, open0: s.open0, open1: s.open1, in0: s.in0 || null, in1: s.in1 || null })); return q; }; // (all of one make: asked some million times, pieces of several shapes took twice as long)
  squares = squares.map((q) => ({ ...q, t: { ...q.t, segs: q.t.segs.map(one) } }));
  const blocks = new Map(); for (const q of squares) { const k = Math.floor((q.t.i * T) / BLOCK) * 100003 + Math.floor((q.t.j * T) / BLOCK); (blocks.get(k) || blocks.set(k, []).get(k)).push(q); }
  for (const block of blocks.values()) {
  const X0 = Math.floor((block[0].t.i * T) / BLOCK) * BLOCK, Y0 = Math.floor((block[0].t.j * T) / BLOCK) * BLOCK, at = new Map(), zs = new Map(), acc = {}; for (const k of KINDS) acc[k] = layer(X0, Y0);
  for (const { t, parts, z } of block) {
    at.set(t.i * 100003 + t.j, t);
    const X = t.i * T, Y = t.j * T, [C, W, L, K, E] = V, least = [Infinity, Infinity, Infinity, Infinity, Infinity]; let s, N;
    const ask = (i, j) => { readPlan(t, X + i / s, Y + j / s, o); const k = j * N + i, c = o[0], w = o[1], l = o[2], r = o[3], e = o[5]; row[k] = o[4]; C[k] = c; W[k] = w; L[k] = l; K[k] = r; E[k] = e; if (c < least[0]) least[0] = c; if (w < least[1]) least[1] = w; if (l < least[2]) least[2] = l; if (r < least[3]) least[3] = r; if (e < least[4]) least[4] = e; };
    const read = (m) => { s = m; N = T * s + 1; for (let j = 0; j < N; j += s) for (let i = 0; i < N; i += s) ask(i, j);
    if (s > 1) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (i % s || j % s) { // (between the metres only where an edge can be: a distance changes by a metre a metre at most)
      const n = (j - (j % s)) * N + i - (i % s), k = j * N + i; const c = C[n], w = W[n], l = L[n], r = K[n], e = E[n], far = (c > 1.7 || c < -1.45) && (w > 1.45 || w < -1.45) && (l > 1.45 || l < -1.45) && (r > 1.45 || r < -1.45) && (e > 1.45 || e < -1.45); /* (0.7 m to the place, 0.7 to the one beside it, and a kerb's width. 1.1 m was too near: a place between took the metre's own value, and beside it the edge between the two was drawn up to a hand's breadth off, a saw along kerb and paving) */ if (far) { row[k] = row[n]; C[k] = c; W[k] = w; L[k] = l; K[k] = r; E[k] = e; } else ask(i, j);
    }
    };
    // (the tip of a wedge of asphalt between two pavements falls between half metres and came out 10 to 15 cm short, its end under the pavement: there a quarter)
    const short = (i, j, c) => Math.abs(c) < 0.3 && c > -0.04 && c - readPlan(t, X + i / s, Y + j / s, o)[0] > 0.09 && o[0] < 0.05; // (between grid points the edge is drawn straight: here it goes further)
    const blunt = () => { for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, a = C[k], b = i + 1 < N, d = j + 1 < N; if (a > 1) continue; if ((b && short(i + 0.5, j, (a + C[k + 1]) / 2)) || (d && short(i, j + 0.5, (a + C[k + N]) / 2)) || (b && d && short(i + 0.5, j + 0.5, (a + C[k + 1] + C[k + N] + C[k + N + 1]) / 4))) return true; } return false; };
    read(t.fine ? 2 : 1); if (t.fine && least[0] < 0 && blunt()) read(4);
    const zAt = z.length < 5 ? (x, y) => { const p = (x - X) / T, q = (y - Y) / T; return (z[0] * (1 - p) + z[1] * p) * (1 - q) + (z[2] * (1 - p) + z[3] * p) * q; }
      : (x, y) => { const u = x - X, v = y - Y, a = Math.min(T - 1, Math.floor(u)), b = Math.min(T - 1, Math.floor(v)), p = u - a, q = v - b, k = b * (T + 1) + a; return (z[k] * (1 - p) + z[k + 1] * p) * (1 - q) + (z[k + T + 1] * (1 - p) + z[k + T + 2] * p) * q; };
    zs.set(t.i * 100003 + t.j, zAt);
    for (const k of KINDS) { acc[k].z = zAt; acc[k].t = t; }
    const at0 = (x, y) => Math.min(N - 1, Math.max(0, Math.round((y - Y) * s))) * N + Math.min(N - 1, Math.max(0, Math.round((x - X) * s)));
    // the kerb: a face sloping up from the carriageway's edge to the pavement: what lies between in each cell, between the same crossings of the grid as the outlines on both its
    // sides, joined to one outline for each part of the ground
    const band = () => {
      for (const [u, v, n] of parts) {
        const E = new Map(), id = (p) => `${Math.round(p[0] * 2e3)},${Math.round(p[1] * 2e3)}`;
        for (let j = v * s; j < (v + n) * s; j++) for (let i = u * s; i < (u + n) * s; i++) {
          const k = j * N + i, a = C[k], b = C[k + 1], c = C[k + N + 1], d = C[k + N]; if ((a >= KERB_M && b >= KERB_M && c >= KERB_M && d >= KERB_M) || (a <= 0 && b <= 0 && c <= 0 && d <= 0) || (W[k] >= 0 && W[k + 1] >= 0 && W[k + N + 1] >= 0 && W[k + N] >= 0)) continue; const q = [k, k + 1, k + N + 1, k + N];
          let p = q.map((n, m) => [X + (i + (m === 1 || m === 2 ? 1 : 0)) / s, Y + (j + (m > 1 ? 1 : 0)) / s, C[n], W[n], k]);
          for (const f of [(a) => a[2], (a) => KERB_M - a[2], (a) => -a[3]]) p = clip(p, f);
          p = p.filter((a, m) => id(a) !== id(p[(m + 1) % p.length])); if (p.length < 3) continue;
          for (let m = 0; m < p.length; m++) { const a = id(p[m]), b = id(p[(m + 1) % p.length]), back = `${b} ${a}`; if (E.has(back)) E.delete(back); else E.set(`${a} ${b}`, [a, b, p[m]]); }
        }
        const from = new Map(); for (const [k, [a]] of E) (from.get(a) || from.set(a, []).get(a)).push(k);
        const R = []; for (const k0 of E.keys()) { const ring = []; let k = k0; while (k && E.has(k)) { const [, b, p] = E.get(k); E.delete(k); ring.push(p); k = from.get(b)?.find((q) => E.has(q)); } const r = thin(ring, (p, q) => (p[0] === q[0] && p[0] % T === 0) || (p[1] === q[1] && p[1] % T === 0)); if (r.length > 2) R.push(r); }
        const A = R.map((r) => area(r.flatMap((p) => [p[0], p[1]]))), V2 = (r) => r.map((p) => new Vector2(p[0], p[1]));
        R.forEach((r, m) => {
          if (A[m] <= 0) return; const flat = r.flatMap((p) => [p[0], p[1]]), h = R.filter((q, l) => A[l] < 0 && inRing(flat, q[0][0], q[0][1])), all = [r, ...h].flat();
          for (const t3 of flips(all, ShapeUtils.triangulateShape(V2(r), h.map(V2)))) {
            const p = t3.map((l) => all[l]), k = p[0][4], road = PAVE.road(cr(row[k])), ramps = near(t.ramps, ...p.map((a) => ({ x: a[0], y: a[1] })));
            for (const c of ramps ? cutAtRamps(ramps, p) : [p]) fan(acc.kerb, c.map((a) => { const l = kerbLift(a[2], road); return [a[0], a[1], ramps ? dropped(ramps, a[0], a[1], l, road) : l]; }), row[k]);
          }
        });
      }
    };
    const lay = (kind, on, lift, edge) => {
      const b = acc[kind]; if (edge) b.edge = true; for (let k = 0; k < N * N; k++) F[k] = on(k);
      for (const [u, v, n] of parts) {
        let g = F; if (n < T) { g = f; const m = n * s; for (let j = 0; j <= m; j++) for (let i = 0; i <= m; i++) f[j * (m + 1) + i] = F[(v * s + j) * N + u * s + i]; }
        const R = ringsOf(g, n * s, X + u, Y + v, 1 / s), outer = R.filter((r) => area(r) > 0), holes = R.filter((r) => area(r) < 0);
        for (const r of outer) {
          const h = outer.length > 1 ? holes.filter((q) => inRing(r, q[0], q[1])) : holes, at = [], pts = (r) => { const p = []; for (let i = 0; i < r.length; i += 2) p.push(new Vector2(r[i], r[i + 1])); return p; }, P = pts(r), Q = h.map(pts);
          for (const p of [P, ...Q].flat()) { const k = Math.round((p.y - Y) * s) * N + Math.round((p.x - X) * s); at.push(b.put(p.x, p.y, typeof lift === "function" ? lift(cr(row[k]), k) : lift, row[k])); }
          const all = [P, ...Q].flat(); for (const [a, d, e] of ShapeUtils.triangulateShape(P, Q)) {
            const ramps = edge && kind === "walk" ? near(t.ramps, all[a], all[d], all[e]) : null; if (!ramps) { b.tri3(at[a], at[d], at[e]); continue; }
            for (const c of cutAtRamps(ramps, [all[a], all[d], all[e]].map((p) => [p.x, p.y]))) fan(b, c.map((p) => [p[0], p[1], dropped(ramps, p[0], p[1], PAVE.walk, PAVE.road(cr(row[at0(p[0], p[1])])))]), row[at0(all[a].x, all[a].y)]);
          }
        }
      }
    };
    if (least[0] < 0) lay("road", (k) => C[k] - LAP, (c) => PAVE.road(c), true); // (a little under the kerb: a metre's step cuts corners)
    if (least[2] < 0) lay("walk", (k) => Math.max(L[k], 0.1 - C[k]), PAVE.road(5)), (acc.walk.edge = true);
    if (least[3] < 0) lay("road", (k) => Math.max(K[k], 0.1 - C[k], 0.1 - L[k]), () => PAVE.road(7), true);
    if (least[1] < 0) { band(); lay("walk", (k) => Math.max(W[k], KERB_M - 0.03 - C[k]), PAVE.walk, true); }
    if (least[4] < 0) lay("verge", (k) => Math.max(E[k], -1 - C[k], 0.05 - W[k], 0.05 - L[k]), PAVE.verge, true); // (from a metre under the carriageway: 0.7 m wide it fell between the points a metre apart, and a bend's edge was a row of teeth over the bank)
  }
  for (const k of KINDS) done(k, acc[k], at, zs, X0, Y0);
  }
  const out = {}; for (const k of KINDS) { const b = B[k]; out[k] = b.l.length || b.s.length ? { p: Float32Array.from(b.p), l: Float32Array.from(b.l), r: Int32Array.from(b.r), i: Uint32Array.from(b.i), s: Float32Array.from(b.s) } : null; } return out;
}

let crew = [], no = 0; const asked = new Map(), LATE_MS = 20000;
// (one of them kept a town's loading waiting for seconds; the page's own thread and the traffic's keep a processor each)
const crewOf = (spare) => Math.max(1, Math.min(4, (globalThis.navigator?.hardwareConcurrency || 2) - spare)), CREW = crewOf(2), LOADING = crewOf(1);
/** One batch → {done(), take()}. A worker that fails or does not answer: the page does it itself. first: while a scene is built there is no traffic yet, its processor works here too (of four processors, two workers kept the page waiting for 13 s). */
export function shapesJob(squares, cls, first = false) {
  let got = null; const own = () => (got ??= planShapes(squares, cls));
  const most = first ? LOADING : CREW; if (MAKE.plan && crew.length < most) try {
    const w = MAKE.plan(); w.onmessage = ({ data }) => { asked.get(data.id)?.(data.out); asked.delete(data.id); };
    w.onerror = (e) => { console.warn("street outlines: on the page's own thread", e.message); MAKE.plan = null; crew = []; for (const f of asked.values()) f(null); asked.clear(); }; crew.push(w);
  } catch { MAKE.plan = null; crew = []; for (const f of asked.values()) f(null); asked.clear(); }
  if (!crew.length) return { done: () => true, take: own };
  const id = ++no; let back = false, t0 = 0; /* (from when somebody waits for it) */ asked.set(id, (out) => { back = true; got = out; }); crew[id % Math.min(most, crew.length)].postMessage({ plan: { id, squares, cls } });
  return { done: () => back || performance.now() - (t0 ||= performance.now()) > LATE_MS, take: () => { asked.delete(id); return own(); } };
}

if (globalThis.WorkerGlobalScope && globalThis instanceof globalThis.WorkerGlobalScope) self.onmessage = ({ data }) => {
  const q = data.plan; if (!q) return; let out = null; try { out = planShapes(q.squares, q.cls); } catch (e) { console.warn(e); }
  self.postMessage({ id: q.id, out }, out ? Object.values(out).filter(Boolean).flatMap((b) => [b.p.buffer, b.l.buffer, b.r.buffer, b.i.buffer, b.s.buffer]) : []);
};
