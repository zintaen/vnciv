// Role-play mode: plain-array geometry for the city diorama (positions, colours, indices), no WebGL, so node can test
// it (game.test.mjs). Coordinates in: local metres, x east, y north. Out: three.js space, x east, y up, z = -north.
import { ShapeUtils, Vector2 } from "../../vendor/three/three.core.js";
import { heightOf, ringArea, heightAt, obb, styleOf } from "./logic.js";

export const hex3 = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
// G1 "sa bàn tí hon": warm paints for nhà ống fronts (lime washes, pastel paints), plaster for sides, concrete and glass
// as buildings rise (an original palette, not taken from a photo or a game)
const P = (a) => a.map(hex3);
const PAINT = {
  tube: P(["#f3e3b6", "#f6d58e", "#efc3a0", "#dfe9d4", "#f7ecdc", "#cfe3e8", "#f4c9c0", "#e9d9ef", "#fbe7a1", "#d9e7c0", "#f0d2a6", "#ffffff"]),
  house: P(["#f2e6cc", "#efd9b0", "#e6d3bd", "#f5efe3", "#dde6dc", "#f1dcc4"]),
  hall: P(["#d9d3c6", "#cfd2cf", "#e0d6c2", "#c8cfd4"]),
  mid: P(["#e6e0d4", "#d6dbdd", "#ece2cf", "#d3dcd6", "#e9e4dc"]),
  tower: P(["#a9c3d6", "#93b0c6", "#b9ccd6", "#a2bcc0", "#c3d0dc"]),
  plain: P(["#ddd6c8"]),
};
const ROOF_FLAT = P(["#b9b2a6", "#aaa49a", "#c4bdb0", "#9f9a92"]);
const NGOI = P(["#b4502e", "#a8462a", "#c0613a", "#9c4a2c"]);
const TON = P(["#3f6f9a", "#a8432f", "#9aa0a3", "#4f7f5a", "#5f86a8"]);
const AWNING = P(["#c0392b", "#2e86c1", "#1e8449", "#e67e22", "#7d3c98", "#d4ac0d"]);
const SIGN = P(["#c0392b", "#f1c40f", "#2471a3", "#28b463", "#e74c3c", "#f39c12", "#1abc9c", "#8e44ad"]);
/** Material slots of the building mesh (world.js gives each a material). */
export const MAT = { SHOP: 0, PLAIN: 1, HOUSE: 2, APT: 3, GLASS: 4, ROOF: 5, PITCH: 6 };
const FACADE = { tube: MAT.HOUSE, house: MAT.HOUSE, hall: MAT.PLAIN, mid: MAT.APT, tower: MAT.GLASS, plain: MAT.PLAIN };
const BAY = { tube: 3.2, house: 3.4, hall: 6, mid: 3.4, tower: 3, plain: 5 }; // metres per window bay
const hsh = (k, s) => (Math.imul(k + 1, 2654435761) ^ Math.imul(s + 7, 40503)) >>> 0;

class Buf {
  constructor(uv = false) { this.p = []; this.c = []; this.i = []; this.uv = uv ? [] : null; }
  v(x, y, z, c, u = 0, w = 0) { this.p.push(x, y, z); this.c.push(c[0], c[1], c[2]); this.uv?.push(u, w); return this.p.length / 3 - 1; }
  out() {
    const o = { position: new Float32Array(this.p), color: new Float32Array(this.c), index: this.p.length / 3 > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i) };
    if (this.uv) o.uv = new Float32Array(this.uv);
    return o;
  }
}
const ring = (row, from) => { const a = []; for (let i = from; i + 1 < row.length; i += 2) a.push(new Vector2(row[i], row[i + 1])); return a; };

/** Nearest-road lookup over road rows [cls, x0, y0, …] (cell 25 m): dist(x, y) → metres to the nearest piece (≤ 60, else 60). */
export function roadIndex(roads, cell = 25) {
  const map = new Map(), key = (i, j) => i * 100003 + j;
  for (const r of roads || []) for (let i = 1; i + 3 < r.length; i += 2) {
    const ax = r[i], ay = r[i + 1], bx = r[i + 2], by = r[i + 3];
    for (let a = Math.floor(Math.min(ax, bx) / cell); a <= Math.floor(Math.max(ax, bx) / cell); a++)
      for (let b = Math.floor(Math.min(ay, by) / cell); b <= Math.floor(Math.max(ay, by) / cell); b++) {
        const k = key(a, b); (map.get(k) || map.set(k, []).get(k)).push(ax, ay, bx, by);
      }
  }
  return function dist(x, y) {
    let best = 3600;
    const i0 = Math.floor(x / cell), j0 = Math.floor(y / cell);
    for (let a = i0 - 1; a <= i0 + 1; a++) for (let b = j0 - 1; b <= j0 + 1; b++) {
      const s = map.get(key(a, b));
      if (!s) continue;
      for (let q = 0; q < s.length; q += 4) {
        const ax = s[q], ay = s[q + 1], dx = s[q + 2] - ax, dy = s[q + 3] - ay, L = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)), ex = ax + dx * t - x, ey = ay + dy * t - y;
        best = Math.min(best, ex * ex + ey * ey);
      }
    }
    return Math.sqrt(best);
  };
}

/**
 * Old fabric (tiled roofs likelier): 60 m cells where at least 12 footprints are small (< 160 m²) and low (≤ 12 m) and
 * they are most of the cell's buildings; or inside a data zone {kind: "old_quarter", ring: [x0, y0, …]} when a city
 * file names one (optional field "zones"). A styling rule, not a heritage map.
 */
export function oldFabric(rows, zones, cell = 60) {
  const n = new Map(), small = new Map(), key = (x, y) => Math.floor(x / cell) * 100003 + Math.floor(y / cell);
  for (const row of rows) {
    if (row.length < 8) continue;
    const k = key(row[2], row[3]);
    n.set(k, (n.get(k) || 0) + 1);
    if (Math.abs(ringArea(row, 2)) < 160 && heightOf(row) <= 12) small.set(k, (small.get(k) || 0) + 1);
  }
  const zs = (zones || []).filter((z) => z?.kind === "old_quarter" && Array.isArray(z.ring) && z.ring.length >= 6);
  return (x, y) => zs.some((z) => inside(z.ring, x, y)) || ((small.get(key(x, y)) || 0) >= 12 && small.get(key(x, y)) >= 0.7 * n.get(key(x, y)));
}

/**
 * The buildings of a city: rows [h_dm, src, x0, y0, …] → one indexed mesh with material groups (MAT): facades with
 * uv in window bays and storeys (an 8 × 8 tile atlas, world.js textures), flat or pitched roofs (gable tiles "ngói",
 * single-slope sheet "tôn", hipped), parapets, shop awnings and plain sign boards on nhà ống fronts facing a road.
 * opts: {roads (rows, to find a front) or roadD (a roadIndex), zones or old (an oldFabric), detail (false on phones: no
 * parapets, signs, awnings)}.
 * Returns {position, color, uv, index, groups [{start, count, mat}], n, tanks [x, y, z, …] (rooftop water tanks), styles}.
 */
export function buildings(rows, ground = () => 0, opts = {}) {
  const b = new Buf(true), idx = Array.from({ length: 7 }, () => []);
  const detail = opts.detail !== false;
  const roadD = opts.roadD || (opts.roads ? roadIndex(opts.roads) : () => 99);
  const old = opts.old || oldFabric(rows, opts.zones);
  const tanks = [], styles = {};
  let n = 0;
  const quad = (m, a, c, d, e) => idx[m].push(a, c, d, a, d, e);
  rows.forEach((row, k) => {
    let pts = ring(row, 2);
    if (pts.length < 3) return;
    const area = ringArea(row, 2);
    if (area < 0) pts = pts.reverse(); // counter-clockwise seen from above
    const flat = pts.flatMap((p) => [p.x, p.y]);
    const box = obb(flat), st = styleOf(row, box, Math.abs(area));
    styles[st] = (styles[st] || 0) + 1;
    const h = heightOf(row), m = pts.length;
    let cx = 0, cy = 0;
    for (const p of pts) { cx += p.x; cy += p.y; }
    cx /= m; cy /= m;
    const g = ground(cx, cy);
    const pal = PAINT[st], paint = pal[hsh(k, 1) % pal.length];
    const storeys = Math.max(1, Math.round(h / (st === "hall" ? 4.5 : 3.3))), fh = h / storeys;
    const col = hsh(k, 2) % 8;
    // which walls face a road (nhà ống: the short wall nearest a road is the shop front)
    let front = -1;
    if (st === "tube") {
      let bd = 26;
      for (let i = 0; i < m; i++) {
        const A = pts[i], B = pts[(i + 1) % m], dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy);
        if (L < 2 || Math.abs((dx * box.ux + dy * box.uy) / L) > 0.6) continue; // along the long side: a party wall
        const d = roadD((A.x + B.x) / 2 + (dy / L) * 3, (A.y + B.y) / 2 - (dx / L) * 3);
        if (d < bd) { bd = d; front = i; }
      }
    }
    const foot = [paint[0] * 0.66, paint[1] * 0.64, paint[2] * 0.62], top = paint;
    let run = 0;
    for (let i = 0; i < m; i++) {
      const A = pts[i], B = pts[(i + 1) % m], L = Math.hypot(B.x - A.x, B.y - A.y);
      let mat = FACADE[st], u0, u1;
      if (st === "tube" && i === front) { mat = MAT.SHOP; u0 = col / 8; u1 = (col + 1) / 8; }
      else if (st === "tube") { mat = MAT.PLAIN; u0 = run / BAY.plain / 8; u1 = (run + L) / BAY.plain / 8; }
      else { u0 = (col + run / BAY[st]) / 8; u1 = (col + (run + L) / BAY[st]) / 8; }
      run += L;
      const vt = storeys / 8;
      const a = b.v(A.x, g, -A.y, foot, u0, 0), c = b.v(B.x, g, -B.y, foot, u1, 0);
      const d = b.v(B.x, g + h, -B.y, top, u1, vt), e = b.v(A.x, g + h, -A.y, top, u0, vt);
      quad(mat, a, c, d, e); // outward for a counter-clockwise ring (x east, z = -north)
      if (st === "tube" && i === front && detail && h >= 5.5) { // an awning over the shop and a plain sign board (no text)
        const nx = (B.y - A.y) / L, ny = -(B.x - A.x) / L, inA = 0.08, aw = AWNING[hsh(k, 3) % AWNING.length], sg = SIGN[hsh(k, 4) % SIGN.length];
        const y0 = g + Math.min(3, fh * 0.92), out = 1.1;
        const p1 = b.v(A.x + nx * 0.05, y0, -(A.y + ny * 0.05), aw), p2 = b.v(B.x + nx * 0.05, y0, -(B.y + ny * 0.05), aw);
        const p3 = b.v(B.x + nx * out, y0 - 0.45, -(B.y + ny * out), aw), p4 = b.v(A.x + nx * out, y0 - 0.45, -(A.y + ny * out), aw);
        idx[MAT.ROOF].push(p1, p4, p3, p1, p3, p2, p1, p2, p3, p1, p3, p4); // both faces
        const s0 = y0 + 0.35, s1 = Math.min(g + h - 0.3, s0 + 0.8), fA = 0.1, fB = 0.9;
        const sx = (f) => A.x + (B.x - A.x) * f + nx * inA, sy = (f) => A.y + (B.y - A.y) * f + ny * inA;
        if (s1 > s0 + 0.3) quad(MAT.ROOF, b.v(sx(fA), s0, -sy(fA), sg), b.v(sx(fB), s0, -sy(fB), sg), b.v(sx(fB), s1, -sy(fB), sg), b.v(sx(fA), s1, -sy(fA), sg));
      }
    }
    // roof
    const rect = Math.abs(area) / Math.max(1, box.L * box.W);
    const r = hsh(k, 5) % 100, isOld = old(cx, cy);
    let roof = "flat";
    if (st === "tube") roof = isOld ? (r < 65 ? "ngoi" : r < 85 ? "ton" : "flat") : r < 18 ? "ngoi" : r < 42 ? "ton" : "flat";
    else if (st === "house") roof = isOld || r < 45 ? "hip" : "flat";
    else if (st === "hall") roof = r < 70 ? "tonlow" : "flat";
    if (roof !== "flat" && (rect < 0.78 || box.W < 2.5)) roof = "flat";
    const top0 = g + h;
    if (roof === "flat") {
      const rc0 = st === "tower" || st === "mid" ? [paint[0] * 0.8, paint[1] * 0.8, paint[2] * 0.8] : ROOF_FLAT[hsh(k, 6) % ROOF_FLAT.length];
      const base = b.p.length / 3;
      for (const p of pts) b.v(p.x, top0, -p.y, rc0);
      for (const [a, c, d] of ShapeUtils.triangulateShape(pts, [])) idx[MAT.ROOF].push(base + a, base + c, base + d);
      if (detail && (st === "mid" || st === "tower" || st === "tube" || st === "house")) { // a parapet: outer and inner faces
        const ph = st === "tube" || st === "house" ? 0.7 : 1.1, pc = [paint[0] * 0.93, paint[1] * 0.93, paint[2] * 0.93];
        for (let i = 0; i < m; i++) {
          const A = pts[i], B = pts[(i + 1) % m];
          const a = b.v(A.x, top0, -A.y, pc), c = b.v(B.x, top0, -B.y, pc), d = b.v(B.x, top0 + ph, -B.y, pc), e = b.v(A.x, top0 + ph, -A.y, pc);
          idx[MAT.ROOF].push(a, c, d, a, d, e, a, d, c, a, e, d);
        }
      }
      if ((st === "tube" || st === "house" || st === "mid") && hsh(k, 7) % 100 < (st === "mid" ? 70 : 45)) {
        const off = Math.min(box.L * 0.3, 2.5), sgn = hsh(k, 8) % 2 ? 1 : -1;
        tanks.push(box.cx + box.ux * off * sgn, top0, -(box.cy + box.uy * off * sgn));
      }
    } else {
      // pitched roof over the oriented box, eaves 0.3 m out
      const { cx: ox, cy: oy, ux, uy, L, W } = box, hl = L / 2 + 0.3, hw = W / 2 + 0.3;
      const P2 = (a, w, z) => [ox + ux * a - uy * w, oy + uy * a + ux * w, z];
      const rise = roof === "tonlow" ? Math.min(2.2, W * 0.12) : roof === "ton" ? Math.min(1.4, W * 0.25) : Math.min(3.2, W * 0.42);
      const rc = roof === "ngoi" || roof === "hip" ? NGOI[hsh(k, 9) % NGOI.length] : TON[hsh(k, 9) % TON.length];
      const tonU = roof === "ton" || roof === "tonlow"; // sheet ridges run down the slope; tile rows run across it
      const tri = (mat, pa, pb, pc, ua, ub, uc) => idx[mat].push(b.v(pa[0], pa[2], -pa[1], rc, ...ua), b.v(pb[0], pb[2], -pb[1], rc, ...ub), b.v(pc[0], pc[2], -pc[1], rc, ...uc));
      const slope = (pa, pb, pc, pd, len, run2) => { // a quad pa-pb (eave, along a) → pd-pc (ridge)
        const uv = (s, t) => (tonU ? [t * run2, s * len] : [s * len, t * run2]);
        const a = b.v(pa[0], pa[2], -pa[1], rc, ...uv(0, 0)), c = b.v(pb[0], pb[2], -pb[1], rc, ...uv(1, 0));
        const d = b.v(pc[0], pc[2], -pc[1], rc, ...uv(1, 1)), e = b.v(pd[0], pd[2], -pd[1], rc, ...uv(0, 1));
        idx[MAT.PITCH].push(a, c, d, a, d, e);
      };
      const run2 = Math.hypot(hw, rise);
      const wallC = [paint[0] * 0.95, paint[1] * 0.95, paint[2] * 0.95];
      if (roof === "ton") { // single slope: high on one long side
        const lo = top0 - 0.1, hi = top0 + rise;
        slope(P2(-hl, -hw, lo), P2(hl, -hw, lo), P2(hl, hw, hi), P2(-hl, hw, hi), 2 * hl, Math.hypot(2 * hw, rise));
        // the gaps under the high side (wall colour)
        const tw = (pa, pb, pc) => { const q = [pa, pb, pc].map((p) => b.v(p[0], p[2], -p[1], wallC)); idx[MAT.ROOF].push(q[0], q[1], q[2], q[0], q[2], q[1]); };
        tw(P2(-hl, -hw, lo), P2(-hl, hw, hi), P2(-hl, hw, lo)); tw(P2(hl, -hw, lo), P2(hl, hw, hi), P2(hl, hw, lo));
        const q = [P2(-hl, hw, lo), P2(hl, hw, lo), P2(hl, hw, hi), P2(-hl, hw, hi)].map((p) => b.v(p[0], p[2], -p[1], wallC));
        idx[MAT.ROOF].push(q[0], q[2], q[1], q[0], q[3], q[2], q[0], q[1], q[2], q[0], q[2], q[3]);
      } else if (roof === "hip") {
        const rl = Math.max(0, hl - hw), z1 = top0 + rise;
        slope(P2(-hl, -hw, top0), P2(hl, -hw, top0), P2(rl, 0, z1), P2(-rl, 0, z1), 2 * hl, run2);
        slope(P2(hl, hw, top0), P2(-hl, hw, top0), P2(-rl, 0, z1), P2(rl, 0, z1), 2 * hl, run2);
        tri(MAT.PITCH, P2(hl, -hw, top0), P2(hl, hw, top0), P2(rl, 0, z1), [0, 0], [2 * hw, 0], [hw, run2]);
        tri(MAT.PITCH, P2(-hl, hw, top0), P2(-hl, -hw, top0), P2(-rl, 0, z1), [0, 0], [2 * hw, 0], [hw, run2]);
      } else { // gable (ngói, tonlow): ridge along the long axis, end walls in the wall colour
        const z1 = top0 + rise;
        slope(P2(-hl, -hw, top0), P2(hl, -hw, top0), P2(hl, 0, z1), P2(-hl, 0, z1), 2 * hl, run2);
        slope(P2(hl, hw, top0), P2(-hl, hw, top0), P2(-hl, 0, z1), P2(hl, 0, z1), 2 * hl, run2);
        for (const s of [-1, 1]) {
          const q = [P2(s * (hl - 0.3), -hw + 0.3, top0), P2(s * (hl - 0.3), hw - 0.3, top0), P2(s * (hl - 0.3), 0, z1 - 0.15)].map((p) => b.v(p[0], p[2], -p[1], wallC));
          idx[MAT.ROOF].push(q[0], q[1], q[2], q[0], q[2], q[1]);
        }
      }
    }
    n++;
  });
  const out = b.out(), groups = [];
  const all = new (out.index.constructor)(idx.reduce((s, a) => s + a.length, 0));
  let at = 0;
  idx.forEach((list, mat) => { all.set(list, at); if (list.length) groups.push({ start: at, count: list.length, mat }); at += list.length; });
  return { ...out, index: all, groups, n, tanks, styles };
}

/** Flat polygons (water, parks): rows [x0, y0, …] lifted `lift` m above the ground, one colour. */
export function polygons(rows, colour, lift, ground = () => 0) {
  const b = new Buf(), c = hex3(colour);
  for (const row of rows) {
    let pts = ring(row, 0);
    if (pts.length < 3) continue;
    if (ringArea(row, 0) < 0) pts = pts.reverse();
    const base = b.p.length / 3;
    for (const p of pts) b.v(p.x, ground(p.x, p.y) + lift, -p.y, c);
    for (const [a, d, e] of ShapeUtils.triangulateShape(pts, [])) b.i.push(base + a, base + d, base + e);
  }
  return b.out();
}

/** Ribbons along lines: rows [cls, x0, y0, …]; style(cls) → {w (m), c ("#hex"), lift}. Quads per segment. */
export function ribbons(rows, style, ground = () => 0) {
  const b = new Buf();
  for (const row of rows) {
    const s = style(row[0]);
    if (!s) continue;
    const c = hex3(s.c), hw = s.w / 2;
    for (let i = 1; i + 3 < row.length; i += 2) {
      const x0 = row[i], y0 = row[i + 1], x1 = row[i + 2], y1 = row[i + 3];
      const L = Math.hypot(x1 - x0, y1 - y0);
      if (L < 0.01) continue;
      const nx = -(y1 - y0) / L * hw, ny = (x1 - x0) / L * hw, ex = (x1 - x0) / L * hw * 0.6, ey = (y1 - y0) / L * hw * 0.6; // ends overlap a little: no gaps at bends
      const g0 = ground(x0, y0) + s.lift, g1 = ground(x1, y1) + s.lift;
      const a = b.v(x0 - ex + nx, g0, -(y0 - ey + ny), c), d = b.v(x0 - ex - nx, g0, -(y0 - ey - ny), c);
      const e = b.v(x1 + ex - nx, g1, -(y1 + ey - ny), c), f = b.v(x1 + ex + nx, g1, -(y1 + ey + ny), c);
      b.i.push(a, d, e, a, e, f);
    }
  }
  return b.out();
}

/** Points inside polygons, about one per `area` m² (seeded, capped): trees in parks. */
export function scatter(rows, area, cap, r) {
  const out = [];
  for (const row of rows) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i + 1 < row.length; i += 2) { x0 = Math.min(x0, row[i]); x1 = Math.max(x1, row[i]); y0 = Math.min(y0, row[i + 1]); y1 = Math.max(y1, row[i + 1]); }
    const n = Math.min(400, Math.round(Math.abs(ringArea(row, 0)) / area));
    for (let k = 0, tries = 0; k < n && tries < n * 4 && out.length < cap; tries++) {
      const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0);
      if (inside(row, x, y)) { out.push([x, y]); k++; }
    }
  }
  return out;
}
export function inside(row, x, y) {
  let c = false;
  const n = row.length >> 1;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = row[i * 2], yi = row[i * 2 + 1], xj = row[j * 2], yj = row[j * 2 + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
export { heightAt };
