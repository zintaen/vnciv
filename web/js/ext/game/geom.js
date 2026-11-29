// Role-play mode: plain-array geometry for the city diorama (positions, colours, indices), no WebGL, so node can test
// it (game.test.mjs). Coordinates in: local metres, x east, y north. Out: three.js space, x east, y up, z = -north.
import { ShapeUtils, Vector2 } from "../../vendor/three/three.core.js";
import { heightOf, ringArea, heightAt } from "./logic.js";

const hex3 = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
// facades: warm plaster and paint for low houses, concrete and glass as they rise (original palette)
const LOW = ["#efe2c4", "#f2d49b", "#e8c8a8", "#dfe6d8", "#f4e9dc", "#e9d3b5", "#d9e4ea", "#f0c9a0"].map(hex3);
const MID = ["#d8d2c6", "#c9cfd2", "#e2d6c2", "#cdd6d0"].map(hex3);
const TALL = ["#9fb4c4", "#8aa3b5", "#b7c4cc", "#a7b6ad"].map(hex3);
const UNKNOWN = hex3("#d6d0c4");
const ROOF = ["#b5532f", "#a8462a", "#c0683e", "#8f7f72", "#9a5b3c"].map(hex3);

class Buf {
  constructor() { this.p = []; this.c = []; this.i = []; }
  v(x, y, z, c) { this.p.push(x, y, z); this.c.push(c[0], c[1], c[2]); return this.p.length / 3 - 1; }
  out() { return { position: new Float32Array(this.p), color: new Float32Array(this.c), index: this.p.length / 3 > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i) }; }
}
const ring = (row, from) => { const a = []; for (let i = from; i + 1 < row.length; i += 2) a.push(new Vector2(row[i], row[i + 1])); return a; };

/** Extruded footprints: rows [h_dm, src, x0, y0, …]. ground(x, y) → base height. Returns {position, color, index, n}. */
export function buildings(rows, ground = () => 0) {
  const b = new Buf();
  let n = 0;
  rows.forEach((row, k) => {
    let pts = ring(row, 2);
    if (pts.length < 3) return;
    if (ringArea(row, 2) < 0) pts = pts.reverse(); // counter-clockwise seen from above
    const h = heightOf(row);
    let cx = 0, cy = 0;
    for (const p of pts) { cx += p.x; cy += p.y; }
    cx /= pts.length; cy /= pts.length;
    const g = ground(cx, cy);
    const pal = row[0] <= 0 ? [UNKNOWN] : h >= 40 ? TALL : h >= 15 ? MID : LOW;
    const top = pal[(k * 2654435761 >>> 0) % pal.length];
    const foot = [top[0] * 0.78, top[1] * 0.78, top[2] * 0.8];
    const base = b.p.length / 3, m = pts.length;
    for (const p of pts) b.v(p.x, g, -p.y, foot);
    for (const p of pts) b.v(p.x, g + h, -p.y, top);
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m, bi = base + i, bj = base + j, ti = base + m + i, tj = base + m + j;
      b.i.push(bi, bj, tj, bi, tj, ti); // outward for a counter-clockwise ring (x east, z = -north)
    }
    const roof = b.p.length / 3, rc = ROOF[(k * 40503 >>> 0) % ROOF.length];
    const rcol = h < 15 && row[0] > 0 ? rc : [top[0] * 0.92, top[1] * 0.92, top[2] * 0.94]; // tiled roofs on low houses, flat concrete above
    for (const p of pts) b.v(p.x, g + h, -p.y, rcol);
    for (const f of ShapeUtils.triangulateShape(pts, [])) {
      const [a, c, d] = f, A = pts[a], C = pts[c], D = pts[d];
      const ccw = (C.x - A.x) * (D.y - A.y) - (D.x - A.x) * (C.y - A.y) > 0;
      if (ccw) b.i.push(roof + a, roof + c, roof + d); else b.i.push(roof + a, roof + d, roof + c);
    }
    n++;
  });
  return { ...b.out(), n };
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
