// The ground of a measured street (frame.js street): crowned asphalt, kerb stones with a bevel and joints, dropped
// where people cross and where side streets come in, stone slabs, tree pits and verges, and what lies on them: paint,
// gratings, covers, patches, stains. All of it follows st.height, which the player, the traffic and the props stand on.
import { Mesh3, col, mul } from "./mesh.js";
import { SIDES, sgn, lin, smooth } from "./frame.js";
import { cell } from "./art.js";
import { rng } from "../logic.js";
import { SURF } from "../lmdraw.js";

const C = { asphalt: "#6f6a63", slab: "#a09789", kerb: "#b0aaa0", soil: "#5d4a38", stone: "#96928a", white: "#c4c2b9", yellow: "#c9964a" };
/** A colour read from a photo, whose camera balanced the sun to white; the game's sun is warm, so what it lights is cooled. */
const white = (h) => col(h).map((v, i) => v * [0.94, 1.0, 1.17][i]);
const STEP = 1.2; // m between two columns of the mesh

/** → {road, foot, stone, decal, shade (the ground's colour times it: along walls and kerbs)}: Mesh3 each. base(x, y): the scene's ground. */
export function groundMeshes(...a) { const g = groundSteps(...a); for (;;) { const q = g.next(); if (q.done) return q.value; } }
/** The same in slices. */
export function* groundSteps(st, base, day = 0) {
  const { f, a0, a1, kerb, edge, doc, sec, KW } = st, r = rng(Math.round(f.length * 100)), M = { road: new Mesh3(), foot: new Mesh3(), stone: new Mesh3(), earth: new Mesh3(), decal: new Mesh3(), shade: new Mesh3() };
  /** The world point at (a, o), lift m over the ground; foot: st.height's. */
  const P = (a, o, lift = 0, foot = null) => { const [x, y] = f.at(a, o); return [x, y, base(x, y) + st.height(a, o, foot) + lift]; };
  const N = (a, o, foot) => { const e = 0.15, [ux, uy] = f.dir(a), da = (st.height(a + e, o, foot) - st.height(a - e, o, foot)) / (2 * e), dn = (st.height(a, o + e, foot) - st.height(a, o - e, foot)) / (2 * e), L = Math.hypot(da, dn, 1); return [(-da * ux + dn * uy) / L, (-da * uy - dn * ux) / L, 1 / L]; };
  // columns: every break of a kerb or an edge, and every STEP m
  const cuts = new Set([a0, a1]);
  for (const side of SIDES) { for (const [a] of kerb[side].concat(edge[side])) if (a > a0 && a < a1) cuts.add(+a.toFixed(4)); for (const [p, q] of st.drops[side]) for (const a of [p - 0.8, p, q, q + 0.8]) if (a > a0 && a < a1) cuts.add(a); }
  const A = [...cuts].sort((p, q) => p - q), cols = [];
  for (let i = 0; i + 1 < A.length; i++) { if (A[i + 1] - A[i] < 1e-3) continue; const n = Math.ceil((A[i + 1] - A[i]) / STEP); for (let k = 0; k < n; k++) cols.push([A[i] + ((A[i + 1] - A[i]) * k) / n, A[i] + ((A[i + 1] - A[i]) * (k + 1)) / n]); }
  /** Where rain water stands on the carriageway, 0..1: along the kerb, most on the lower side, and in a sag of the measured height (2 cm under what lies 12 m off). */
  const sags = new Map(), drains = (a, o) => {
    const l = lin(st.base.left, a), q = lin(st.base.right, a), left = l - o < o - q, hs = [l - 0.1, q + 0.1].map((e) => st.height(a, e)), low = hs[left ? 0 : 1] <= hs[left ? 1 : 0] + 0.002 ? 1 : 0.6;
    if (!sags.has(a)) sags.set(a, Math.min(1, Math.max(0, ((st.height(a - 12, (l + q) / 2) + st.height(a + 12, (l + q) / 2)) / 2 - st.height(a, (l + q) / 2)) / 0.02)));
    return Math.min(1, low * Math.max(0, 1 - Math.max(0, Math.min(l - o, o - q)) / 0.8) + 0.5 * sags.get(a));
  };
  /** A sheet between lines lo(a, hi) < hi(a, hi) over all columns, at the shares T of its width. */
  const sheet = (m, lo, hi, T, foot, paint, uv, gut) => {
    for (const [p, q] of cols) {
      const l0 = lo(p, true), l1 = lo(q, false), h0 = hi(p, true), h1 = hi(q, false);
      if (h0 - l0 < 0.02 && h1 - l1 < 0.02) continue;
      let prev = null;
      for (const t of T) {
        const o0 = l0 + (h0 - l0) * t, o1 = l1 + (h1 - l1) * t, k = foot == null ? null : foot;
        const row = [[p, o0], [q, o1]].map(([a, o]) => m.v(P(a, o, 0, k), N(a, o, k), paint(a, o), gut ? gut(a, o) : 0, uv && uv(a, o)));
        if (prev) { m.tri(prev[0], prev[1], row[1]); m.tri(prev[0], row[1], row[0]); }
        prev = row;
      }
    }
  };
  const L = (p) => (a, hi) => lin(p, a, hi);
  // the carriageway: tyres polish two bands of each lane, dirt lies along the kerbs
  const asphalt = mul(white(sec.road_col || C.asphalt), 0.92), setts = (doc.paving || []).filter((p) => p.o0 != null).map((p) => ({ ...p, c: col(p.col) })), n1 = noise(r), n2 = noise(r), walks = (doc.paving || []).filter((p) => p.side && p.src === "read" && p.col).map((p) => ({ ...p, c: col(p.col) }));
  sheet(M.road, (a, h) => Math.max(lin(kerb.right, a, h), lin(edge.right, a, h)), (a, h) => Math.min(lin(kerb.left, a, h), lin(edge.left, a, h)), [0, 0.03, 0.08, 0.16, 0.24, 0.33, 0.42, 0.5, 0.58, 0.67, 0.76, 0.84, 0.92, 0.97, 1], false, (a, o) => {
    const l = lin(st.base.left, a), q = lin(st.base.right, a), d = Math.min(l - o, o - q), t = Math.abs((2 * o - l - q) / (l - q));
    return mul(setts.find((p) => a > p.a0 && a < p.a1 && o > p.o0 && o < p.o1)?.c || asphalt, (0.93 + 0.14 * n1(a * 0.11, o * 0.3)) * (0.95 + 0.1 * n2(a * 0.6, o * 0.8)) * (d < 0.7 && d > -0.5 ? 0.72 + 0.4 * Math.max(0, d) : 1) * (1 + 0.07 * Math.max(0, 1 - Math.abs(t - 0.5) / 0.18)));
  }, null, drains); // (surf: where rain water stands)
  yield;
  // the footpaths, from the back of the kerb stone
  const slab = mul(white(sec.foot_col || C.slab), 1.5); // (its picture and the shade of the crowns take a third)
  for (const side of SIDES) {
    const s = sgn(side), K0 = L(kerb[side]), K = (a, h) => K0(a, h) + s * KW * 0.85, E = L(edge[side]), out = (a, h) => (s > 0 ? Math.max(K(a, h), E(a, h)) : Math.min(K(a, h), E(a, h)));
    sheet(M.foot, s > 0 ? K : out, s > 0 ? out : K, s > 0 ? [0, 0.04, 0.12, 0.22, 0.36, 0.6, 0.85, 1] : [0, 0.15, 0.4, 0.64, 0.78, 0.88, 0.96, 1], true,
      (a, o) => mul(walks.find((p) => p.side === side && a >= p.a0 && a < p.a1 && !(o < p.o0 || o > p.o1))?.c || slab, (0.9 + 0.2 * n1(a * 0.17 + 40, o * 0.4)) * (0.94 + 0.12 * n2(a * 0.7, o)) * (Math.abs(o - E(a)) < 0.5 ? 0.82 : 1)), (a, o) => [a, o]);
    // its outer rim, down to the bare ground
    for (const [p, q] of cols) { const A0 = P(p, out(p, true), 0, true), B0 = P(q, out(q, false), 0, true), d = (v) => [v[0], v[1], v[2] - 0.7]; s > 0 ? M.stone.quad(d(B0), d(A0), A0, B0, slab, SURF.slab) : M.stone.quad(d(A0), d(B0), B0, A0, slab, SURF.slab); }
    yield; kerbs(side); yield;
  }
  // little light reaches the foot of a wall and of a kerb
  for (const side of SIDES) { const s = sgn(side); for (const [p, q] of cols) for (const [line, d, w, k, foot] of [[edge[side], 0.02, 0.9, 0.26, true], [kerb[side], 0, 0.24, 0.32, false]]) {
    const A = lin(line, p, true) - s * d, B = lin(line, q, false) - s * d; if (Math.abs(A - B) > (q - p) * 1.5 || !st.contains((p + q) / 2, (A + B) / 2 - s * 0.05)) continue;
    const e = [P(p, A, 0.004, foot), P(q, B, 0.004, foot), P(q, B - s * w, 0.004, foot), P(p, A - s * w, 0.004, foot)], c = [[k, k, k], [k, k, k], [1, 1, 1], [1, 1, 1]]; s > 0 ? M.shade.quad(e[3], e[2], e[1], e[0], [c[3], c[2], c[1], c[0]], 0, null, [0, 0, 1]) : M.shade.quad(...e, c, 0, null, [0, 0, 1]);
  } }
  /** A kerb painted red and white at a: the length of a bar, or nothing. */
  function barred(side, a) { return (doc.kerb_form || []).find((k) => k.side === side && k.bar && a > k.a0 && a < k.a1)?.bar; }
  /** The kerb stones: a bevelled profile swept along the kerb's face, one tint for each stone of about 1 m. */
  function kerbs(side) {
    const s = sgn(side), far = kerb[side], stone = mul(white(sec.kerb_col || C.kerb), 0.8);
    let run = [];
    const flush = () => { if (run.length > 1) sweep(run); run = []; };
    for (let i = 0; i < far.length; i++) {
      const [a, o] = far[i], q = far[i + 1];
      run.push(f.at(a, o));
      if (!q) break;
      if (Math.abs(o - q[1]) < 1e-9 && st.mouth[side].some((m) => Math.abs(a - m.a0 - m.r) < 1e-6 && Math.abs(q[0] - m.a1 + m.r) < 1e-6)) { flush(); continue; } // (straight over a mouth: no kerb)
      const len = Math.hypot(q[0] - a, q[1] - o), n = Math.ceil(len / (barred(side, (a + q[0]) / 2) || 1)); for (let k = 1; k < n; k++) run.push(f.at(a + ((q[0] - a) * k) / n, o + ((q[1] - o) * k) / n));
    }
    flush();
    function sweep(p) {
      const nor = p.map((v, i) => { const u = p[Math.max(0, i - 1)], w = p[Math.min(p.length - 1, i + 1)], dx = w[0] - u[0], dy = w[1] - u[1], l = Math.hypot(dx, dy) || 1; return [(-dy / l) * s, (dx / l) * s]; });
      const ring = p.map(([x, y], i) => {
        const bevel = (doc.kerb_form || []).some((k) => k.side === side && k.t === "bevel" && f.inv(x, y)[0] > k.a0 && f.inv(x, y)[0] < k.a1), [nx, ny] = nor[i], [a, o] = f.inv(x + nx * KW, y + ny * KW), [fa, fo] = f.inv(x - nx * 0.02, y - ny * 0.02), b = base(x, y), top = b + st.height(a, o, true) + 0.008, low = b + st.height(fa, fo, false) - 0.05, c = Math.min(0.03, Math.max(0.004, (top - low) / 4));
        return (bevel ? [[0, low], [0, low + (top - low) * 0.55], [KW * 0.6, top - 0.006], [KW, top + 0.001], [KW, top - 0.04]] : [[0, low], [0, top - c], [c, top], [KW, top + 0.001], [KW, top - 0.04]]).map(([d, h]) => [x + nx * d, y + ny * d, h]);
      });
      for (let i = 0; i + 1 < p.length; i++) {
        const bar = barred(side, f.inv(...p[i])[0]), c = mul(bar ? col(i & 1 ? "#a8322c" : "#dedbd2") : stone, 0.62 + r() * 0.24), R = ring[i], Q = ring[i + 1], dark = mul(c, 0.55), joint = mul(stone, 0.28), e = 0.01 / (Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) || 1);
        for (let k = 0; k < 4; k++) {
          const tint = k ? c : [dark, dark, c, c], q = s > 0 ? [R[k], Q[k], Q[k + 1], R[k + 1]] : [Q[k], R[k], R[k + 1], Q[k + 1]];
          M.stone.quad(...q, tint, 5);
          if (k < 3) { const [ox, oy] = k === 2 ? [0, 0] : nor[i], J = (v, w) => [v[0] + (w[0] - v[0]) * e - ox * 0.002, v[1] + (w[1] - v[1]) * e - oy * 0.002, v[2] + (k ? 0.002 : 0)], O = (v) => [v[0] - ox * 0.002, v[1] - oy * 0.002, v[2] + (k ? 0.002 : 0)]; const g = [O(R[k]), J(R[k], Q[k]), J(R[k + 1], Q[k + 1]), O(R[k + 1])]; M.stone.quad(...(s > 0 ? g : [g[1], g[0], g[3], g[2]]), joint, 0); }
        }
      }
    }
  }
  yield;
  /** A bed of soil (a0–a1 × o0–o1) in a stone frame w m wide, h m high. */
  const bed = (p, q, o0, o1, w, h, soil = C.soil) => {
    const F = (a, o, d) => P(a, o, d, true), t = col(C.stone), box = (b0, b1, c0, c1) => { const T = [F(b0, c0, h), F(b1, c0, h), F(b1, c1, h), F(b0, c1, h)], B = T.map((v) => [v[0], v[1], v[2] - h - 0.03]), c = mul(t, 0.85 + r() * 0.25); M.stone.quad(...T, c, 5); for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; M.stone.quad(B[k], B[j], T[j], T[k], c, 5); } };
    box(p, q, o0, o0 + w); box(p, q, o1 - w, o1); box(p, p + w, o0 + w, o1 - w); box(q - w, q, o0 + w, o1 - w);
    const n = Math.max(1, Math.round((q - p) / 1.2)); for (let k = 0; k < n; k++) { const u = p + w + ((q - p - 2 * w) * k) / n, v = p + w + ((q - p - 2 * w) * (k + 1)) / n; M.stone.quad(F(u, o0 + w, h * 0.5), F(v, o0 + w, h * 0.5), F(v, o1 - w, h * 0.5), F(u, o1 - w, h * 0.5), mul(col(soil), 0.85 + r() * 0.3), SURF.soil); }
  };
  const pits = doc.pits ? doc.pits.map((p) => [p.a, p.o, p.l, p.w, p]) : [...(doc.tree_pits || [])]; for (const t of doc.trees || []) if (!t.pot && !pits.some((p) => Math.hypot(p[0] - t.a, p[1] - t.o) < 1.6) && (t.o - lin(kerb[t.o > st.mid(t.a) ? "left" : "right"], t.a)) * (t.o > st.mid(t.a) ? 1 : -1) > KW + 0.3) pits.push([t.a, t.o, 1.2]); // (a tree on the slabs stands in a bed)
  for (const [a, o, z, w, p] of pits) {
    const e = (z || 1.4) / 2, d = (w || z || 1.4) / 2; bed(a - e, a + e, o - d, o + d, 0.09, p?.t === "planted" ? 0.12 : 0.035, p?.t === "moss" ? "#4c5a34" : C.soil);
    if (p?.fence > 0) for (const [u0, v0, u1, v1] of [[-e, -d, e, -d], [e, -d, e, d], [e, d, -e, d], [-e, d, -e, -d]]) for (const [y0, y1, n] of [[p.fence - 0.03, p.fence, 0], [0, p.fence, 5]]) for (let i = 0; i <= n; i++) { const g = n ? 0.012 / Math.hypot(u1 - u0, v1 - v0) : 0.5, t = n ? Math.min(1 - g, Math.max(g, i / n)) : 0.5, Q = (k, h) => P(a + u0 + (u1 - u0) * k, o + v0 + (v1 - v0) * k, h, true), q = [Q(t - g, y0), Q(t + g, y0), Q(t + g, y1), Q(t - g, y1)]; M.stone.quad(...q, col("#2c2f2e"), 9); M.stone.quad(q[1], q[0], q[3], q[2], col("#2c2f2e"), 9); }
  }
  for (const p of doc.earth || []) { const n = Math.ceil(p.a1 - p.a0), g = col(p.col || C.soil), kind = g[1] > g[0] ? SURF.grass : SURF.soil; for (let i = 0; i < n; i++) { const a = p.a0 + i, b = Math.min(p.a1, a + 1); M.earth.quad(P(a, p.o0, 0.008, true), P(b, p.o0, 0.008, true), P(b, p.o1, 0.008, true), P(a, p.o1, 0.008, true), mul(g, 0.85 + r() * 0.25), kind); } }
  for (const v of doc.verges || []) { const s = sgn(v.side), m = (v.a0 + v.a1) / 2, k = lin(kerb[v.side], m) + s * (KW + 0.02), e = v.o1 ?? k + s * (v.width || 1.1); bed(v.a0, v.a1, Math.min(v.o0 ?? k, e), Math.max(v.o0 ?? k, e), 0.1, 0.12); }

  yield;
  // --- what lies on it --------------------------------------------------------------------------------------------------
  /** A decal over (p–q along a, o0–o1), in pieces of about 1 m so it follows the ground; turn: its picture along o. */
  const lay = (k, p, q, o0, o1, c, { piece = 1, whole = false, foot = null, lift = 0.005, turn = false } = {}) => {
    const [u0, v0, u1, v1] = cell(k), nx = Math.max(1, Math.round((q - p) / piece)), ny = Math.max(1, Math.round((o1 - o0) / piece));
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const a = [p + ((q - p) * i) / nx, p + ((q - p) * (i + 1)) / nx], o = [o0 + ((o1 - o0) * j) / ny, o0 + ((o1 - o0) * (j + 1)) / ny];
      let U = [i / nx, (i + 1) / nx], V = [j / ny, (j + 1) / ny];
      if (!whole) { const w = Math.min(1, (a[1] - a[0]) / 1.6), h = Math.min(1, (o[1] - o[0]) / 1.6), x = r() * (1 - w), y = r() * (1 - h); U = [x, x + w]; V = [y, y + h]; }
      const T = (u, v) => (turn ? [u0 + (u1 - u0) * v, v0 + (v1 - v0) * u] : [u0 + (u1 - u0) * u, v0 + (v1 - v0) * v]);
      M.decal.quad(P(a[0], o[0], lift, foot), P(a[1], o[0], lift, foot), P(a[1], o[1], lift, foot), P(a[0], o[1], lift, foot), c, 0, [T(U[0], V[0]), T(U[1], V[0]), T(U[1], V[1]), T(U[0], V[1])], [0, 0, 1]);
    }
  };
  const paint = (n) => col(/^#/.test(n || "") ? n : C[n] || C.white), one = [1, 1, 1];
  /** One bar of paint, worn. */
  const stripe = (p, q, o0, o1, c) => lay(r() < 0.6 ? "bar" : "worn", p, q, o0, o1, c, { whole: true, piece: 1.7, turn: o1 - o0 > q - p });
  /** A mark given by its four corners [a, o], in two pieces along its longer way. */
  const quad4 = (q, c) => { const [u0, v0, u1, v1] = cell(r() < 0.6 ? "bar" : "worn"), long = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) > Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1]), [A, B, D, E] = long ? q : [q[1], q[2], q[3], q[0]], m = (p, w, t) => P(p[0] + (w[0] - p[0]) * t, p[1] + (w[1] - p[1]) * t, 0.006); const area = (B[0] - A[0]) * (D[1] - A[1]) - (B[1] - A[1]) * (D[0] - A[0]); for (const [s, t] of [[0, 0.5], [0.5, 1]]) { const Q = [m(A, B, s), m(A, B, t), m(E, D, t), m(E, D, s)], U = [u0 + (u1 - u0) * s, u0 + (u1 - u0) * t], uv = [[U[0], v0], [U[1], v0], [U[1], v1], [U[0], v1]]; area > 0 ? M.decal.quad(...Q, c, 0, uv, [0, 0, 1]) : M.decal.quad(Q[1], Q[0], Q[3], Q[2], c, 0, [uv[1], uv[0], uv[3], uv[2]], [0, 0, 1]); } };
  for (const p of doc.patches || []) lay("patch", p.a0, p.a1, p.o0, p.o1, one, { whole: true, piece: 3 });
  // wear nobody measured: a few stains, cracks, leaves and dirt along the kerbs, always the same ones
  for (let a = a0 + 4; a < a1 - 4; a += 3 + r() * 6) {
    const l = lin(st.base.left, a), q = lin(st.base.right, a), e = 0.4 + r() * 0.7, k = r(), o = q + (l - q) * (0.15 + 0.7 * r());
    if (k < 0.45) lay("stain", a - e, a + e, o - e, o + e, one, { whole: true, piece: 2, lift: 0.003 }); else if (k < 0.7) lay("crack", a - 1.5, a + 1.5, o - 0.8, o + 0.8, one, { whole: true, piece: 3, lift: 0.003 }); else if (k < 0.8 && !doc.patches) lay("patch", a - 0.6 - e, a + 0.6 + e, o - 0.4 - e * 0.6, o + 0.4 + e * 0.6, one, { whole: true, piece: 2, lift: 0.003 });
    for (const side of SIDES) { const s = sgn(side), c = lin(kerb[side], a); if (Math.abs(c - lin(st.base[side], a)) > 0.1) continue; const w = 0.35 + r() * 0.4, b = c - s * (w * 0.7); lay(r() < 0.5 ? "leaves" : "dirt", a - 1.2 * w - 0.4, a + 1.2 * w + 0.4, b - w, b + w, one, { whole: true, piece: 4, foot: false, lift: 0.004 }); }
    { const s = r() < 0.5 ? 1 : -1, side = s > 0 ? "left" : "right", c = lin(kerb[side], a) + s * (1 + r() * 3); if (st.contains(a, c, -0.8) && Math.abs(lin(kerb[side], a)) < Math.abs(c)) lay(r() < 0.6 ? "stain" : "leaves", a - e, a + e, c - e, c + e, one, { whole: true, piece: 2, foot: true }); }
  }
  yield;
  // litter in the gutters and under the trees, wet and dark stains along the kerbs
  const SCRAP = ["#e8e6df", "#e8e6df", "#d8d2c2", "#c94f3a", "#4a7fb5", "#d9b23a", "#8a6a45"];
  { const r = rng(6000 + day); for (const side of SIDES) for (let a = a0 + 3; a < a1 - 3; a += 0.5 + r() * 1.6) {
    const s = sgn(side), c = lin(kerb[side], a), near = r() < 0.65, o = near ? c - s * (0.06 + r() * r() * 1.1) : c + s * (KW + 0.2 + r() * 3.2); if (!st.contains(a, o, -0.3) || Math.abs(c - lin(st.base[side], a)) > 0.1) continue;
    const w = 0.03 + r() * 0.05, t = r() * 3.14, Q = (i, j) => [a + Math.cos(t) * w * i - Math.sin(t) * w * j * 0.7, o + Math.sin(t) * w * i + Math.cos(t) * w * j * 0.7], [u0, v0] = cell("paint"), e = 0.05, U = [u0 + e, v0 + e], leaf = r() < 0.5, k = leaf ? mul(col("#8a7a3a"), 0.5 + r() * 0.7) : mul(col(SCRAP[(r() * SCRAP.length) | 0]), 0.8);
    M.decal.quad(...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => P(...Q(i, j), 0.007 + r() * 0.012, !near)), k, 0, [U, [U[0] + 0.02, U[1]], [U[0] + 0.02, U[1] + 0.02], [U[0], U[1] + 0.02]], [0, 0, 1]);
    if (r() < 0.16) { const l = 0.7 + r() * 1.8, w2 = 0.18 + r() * 0.3, b = c - s * w2; lay("stain", a - l, a + l, b - w2, b + w2, mul(one, 0.35), { whole: true, piece: 4, foot: false, lift: 0.0045 }); if (r() < 0.4) lay("stain", a - 0.5, a + 0.6, c + s * (KW + 0.1), c + s * (KW + 1.2 + r()), mul(one, 0.35), { whole: true, piece: 4, foot: true, lift: 0.004 }); }
  } } // (another day, other litter)
  for (let a = a0 + 6; a < a1 - 6; a += 2) { if (r() < 0.3 || SIDES.some((s) => st.mouth[s].some((m) => a > m.a0 - 6 && a < m.a1 + 4)) || (doc.zebra || []).some((z) => a > z.a0 - 3 && a < z.a1 + 1)) continue; const o = st.mid(a + 1) - 0.9; lay("seam", a, a + 2, o - 0.25, o + 0.25, one, { whole: true, piece: 2, lift: 0.002 }); } // (the joint of two courses of asphalt, where it still shows; none in a junction)
  yield;
  // the centre line, or one bent round every measured point
  const cl = doc.centre;
  if (cl?.dashes) for (const [a, o] of cl.dashes) { const w = (cl.width || 0.12) / 2, d = (cl.dash || 1) / 2, k = (lin(cl.dashes, a + 1) - lin(cl.dashes, a - 1)) * d * 0.5; quad4([[a - d, o - w - k], [a + d, o - w + k], [a + d, o + w + k], [a - d, o + w - k]], paint(cl.colour)); }
  else if (cl?.o?.length) {
    const w = (cl.width || 0.12) / 2, d = cl.dash || 1, g = cl.dash === 0 ? 0 : cl.gap ?? 2, z = doc.zebra || [];
    for (let a = Math.max(a0, cl.a0 ?? cl.o[0][0]); a < Math.min(a1, cl.a1 ?? cl.o[cl.o.length - 1][0]) - d; a += d + g) if (!z.some((q) => a + d > q.a0 - 0.4 && a < q.a1 + 0.4 && q.o1 - q.o0 > 4)) { const o = lin(cl.o, a + d / 2); stripe(a, a + d, o - w, o + w, paint(cl.colour)); }
  }
  // zebras: bars along the traffic; one over a side street has them the other way
  for (const q of doc.zebra || []) {
    if (q.bars) { for (const b of q.bars) quad4(b, paint(q.colour)); continue; }
    const over = q.over ?? (q.a1 - q.a0 > q.o1 - q.o0 && (q.a1 - q.a0 > 4.5)), bar = q.bar || 0.45, n = q.n || Math.max(2, Math.round(((over ? q.a1 - q.a0 : q.o1 - q.o0) + (q.gap || 0.45)) / (bar + (q.gap || 0.45))));
    for (let i = 0; i < n; i++) { const t = ((over ? q.a1 - q.a0 : q.o1 - q.o0) - bar) * (i / (n - 1)); over ? stripe(q.a0 + t, q.a0 + t + bar, q.o0, q.o1, paint(q.colour)) : stripe(q.a0, q.a1, q.o0 + t, q.o0 + t + bar, paint(q.colour)); }
  }
  /** A lane arrow from its tail to its tip, dir: the way it points (1: a grows); to: straight, left, right of who drives by it, or several. */
  const arrow = (m) => {
    const d = m.dir || 1, L = m.a1 - m.a0, tip = d > 0 ? m.a1 : m.a0, w = (m.w || 0.16) / 2, c = paint(m.col), Q = (...v) => quad4(v.map(([l, s]) => [tip - d * l, m.o0 + d * s]), c), to = m.to || "straight", st = /straight/.test(to);
    Q([st ? 1 : L * 0.45, -w], [L, -w], [L, w], [st ? 1 : L * 0.45, w]); if (st) Q([0, 0], [1.1, -0.27], [1.1, 0], [1.1, 0.27]);
    for (const [k, s] of [["left", 1], ["right", -1]]) if (to.includes(k)) { const b = st ? L * 0.8 : L * 0.45 + 0.1; Q([b, 0], [b - 0.3, s * 0.4], [b - 0.1, s * 0.5], [b + 0.2, 0]); Q([b - 0.75, s * 0.75], [b - 0.45, s * 0.2], [b - 0.2, s * 0.45], [b + 0.05, s * 0.75]); }
  };
  for (const m of doc.marks || []) if (m.t === "arrow") arrow(m); else if (m.line) { // (from point to point, in pieces that follow the ground)
    const w = (m.w || (m.t === "stop" ? 0.3 : 0.12)) / 2; for (let i = 0; i + 1 < m.line.length; i++) { const [A, B] = [m.line[i], m.line[i + 1]], L = Math.hypot(B[0] - A[0], B[1] - A[1]), n = Math.max(1, Math.round(L / 1.6)), x = (-(B[1] - A[1]) / L) * w, y = ((B[0] - A[0]) / L) * w, Q = (t, k) => [A[0] + (B[0] - A[0]) * t + x * k, A[1] + (B[1] - A[1]) * t + y * k]; for (let j = 0; j < n; j++) quad4([Q(j / n, -1), Q((j + 1) / n, -1), Q((j + 1) / n, 1), Q(j / n, 1)], paint(m.col)); }
  } else if (m.a1 != null && m.o0 != null) { const w = (m.w || 0.12) / 2, o1 = m.o1 ?? m.o0; Math.abs(o1 - m.o0) < 0.05 ? stripe(m.a0, m.a1, m.o0 - w, m.o0 + w, paint(m.col)) : m.a1 - m.a0 < 0.05 ? lay("paint", m.a0 - w, m.a0 + w, Math.min(m.o0, o1), Math.max(m.o0, o1), paint(m.col)) : lay("paint", m.a0, m.a1, Math.min(m.o0, o1), Math.max(m.o0, o1), paint(m.col)); }
  yield;
  const inPit = (a, o, m = 0.75) => pits.some((t) => Math.abs(t[0] - a) < (t[2] || 1.4) / 2 + m && Math.abs(t[1] - o) < (t[3] || t[2] || 1.4) / 2 + 0.3);
  const open = (side, a, o) => { const s = sgn(side); return (o - lin(kerb[side], a)) * s > KW + 0.1 && (lin(edge[side], a) - o) * s > 0.1 && !inPit(a, o) && !(doc.verges || []).some((v) => v.side === side && a > v.a0 - 0.5 && a < v.a1 + 0.5 && (o - lin(kerb[side], a)) * s < (v.width || 1.1) + KW); }, gap = (side, a) => (fl.gaps?.[side] || []).some(([p, q]) => a > p - 0.8 && a < q);
  // the yellow line of tactile tiles, and the gratings, round the tree pits
  const fl = doc.footpath_line;
  if (fl) for (const side of SIDES) if (fl[side] != null) { const w = (fl.width || 0.1) / 2, O = (a) => (Array.isArray(fl[side]) ? lin(fl[side], a) : fl[side]), [p, q] = Array.isArray(fl[side]) ? [fl[side][0][0], fl[side][fl[side].length - 1][0]] : [a0 + 6, a1 - 6]; for (let a = Math.max(a0, p); a < Math.min(a1, q) - 0.8; a += 0.8) if (!gap(side, a) && open(side, a, O(a)) && open(side, a + 0.8, O(a + 0.8))) lay("paint", a, a + 0.8, O(a) - w, O(a) + w, paint(fl.colour), { foot: true }); }
  for (const d of doc.drains || []) {
    const w = (d.width || 0.5) / 2, n = d.len || 0.5, O = (a) => (Array.isArray(d.o) ? lin(d.o, a) : d.o);
    for (let a = d.a0; a + n <= d.a1 + 1e-6; a += n) { let o = O(a + n / 2); if (inPit(a + n / 2, o, 0.2)) o += sgn(d.side) * 0.5; if (open(d.side, a + n / 2, o - sgn(d.side) * w)) lay("grate", a, a + n, o - w, o + w, one, { whole: true, foot: true }); }
  }
  // tactile paving for the blind: a strip w wide along a line, its ribs along it
  for (const t of doc.tactile || []) for (let i = 0; i + 1 < t.line.length; i++) {
    const [p, q] = [t.line[i], t.line[i + 1]], L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round(L)), [ux, uy] = [(q[0] - p[0]) / L, (q[1] - p[1]) / L], w = t.w || 0.5;
    for (let j = 0; j < n; j++) {
      const m = (j + 0.5) / n, a = p[0] + (q[0] - p[0]) * m, o = p[1] + (q[1] - p[1]) * m; if (a < a0 + 1 || a > a1 - 1 || (t.hidden || []).some(([u, v]) => a > u && a < v) || inPit(a, o, 0.1)) continue;
      const Q = (s, d) => [p[0] + (q[0] - p[0]) * s - uy * d, p[1] + (q[1] - p[1]) * s + ux * d], s0 = j / n, s1 = (j + 1) / n - 0.01 / L, c = mul(slab, 0.86 + r() * 0.1), up = (d0, d1, h, k) => M.stone.quad(P(...Q(s0, d0), h, true), P(...Q(s1, d0), h, true), P(...Q(s1, d1), h, true), P(...Q(s0, d1), h, true), k, 0, null, [0, 0, 1]);
      up(-w / 2, w / 2, 0.006, c); for (let k = 0; k < 7; k++) { const d = -w / 2 + ((k + 0.5) * w) / 7; up(d - 0.018, d + 0.018, 0.011, mul(c, 1.28)); }
    }
  }
  if (doc.covers) for (const c of doc.covers) { if (st.contains(c.a, c.o)) lay({ grate: "grate", inlet: "grate", round: "round", slab: "patch" }[c.t] || "cover", c.a - c.l / 2, c.a + c.l / 2, c.o - c.w / 2, c.o + c.w / 2, c.col && c.t === "valve" ? col(c.col) : one, { whole: true, piece: 4, foot: !!c.foot, lift: 0.006 }); }
  else for (const [a, o, z = 1, kind] of doc.manholes || []) { const foot = (o - lin(kerb.left, a)) > 0 || (lin(kerb.right, a) - o) > 0; lay(kind === "round" ? "round" : "cover", a - z / 2, a + z / 2, o - z / 2, o + z / 2, one, { whole: true, piece: 3, foot, lift: 0.006 }); }
  return M;
}
/** Smooth noise 0–1. */
function noise(r) { const T = Float32Array.from({ length: 1024 }, r), h = (i, j) => T[(((i * 73) ^ (j * 151)) & 1023)]; return (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = smooth(x - i), v = smooth(y - j); return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v; }; }
