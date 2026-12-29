// The level crossings of a scene, planned from OpenStreetMap's (web/data/game/crossings.json): where the barriers, the two
// red lamps with the bell and the signs stand, by Circular 34/2025/TT-BXD (merged text 72/2026): barriers at least 4 m from
// the outer rail (Article 27.1), 1 to 1.2 m high when closed, red and white by 300 mm; two red lamps side by side. Pure.
import { mPerDeg } from "../../../core/util.js";
import { marks } from "../../../core/markings.js";
import { inJunctions } from "./mouths.js";
import { segGrid } from "../../../core/space.js";

export const LAMP_S = 75, ARM_S = 68, SHUT_S = 62; // s before the train: the lamps start; the arms start (7 s later, Article 28.3); closed (60 s at the least, Article 27.4)
const RAIL = 0.72, KEEP = 4, TIGHT = 2.6; // m: half the gauge and a rail; the barrier from the outer rail; where the ground is too short (the trains' own clearance)
const JOIN = 15; // m between two tracks of one crossing

/** rows [lon, lat, barrier, lamps, bell]; origin {lon, lat}, half (m); road.nearest(x, y, look) → {row, i, t, d, hw}; rails
 *  [[kind, x0, y0, …]] → [{id, x, y, ux, uy (along the road), hw, arms: "full" | "half" | null, lamps, bell, guess, sides:
 *  [{x, y, h (the way in), posts: [[x, y, arm's length, its heading, left?]], mast: [x, y] | null}]}]. A post or mast that finds no ground beside the road is left out. */
export function planCrossings(rows, origin, half, road, rails) {
  const [kx, ky] = mPerDeg(origin), at = [];
  for (const [lon, lat, b, l, bell] of rows) {
    const x = (lon - origin.lon) * kx, y = (lat - origin.lat) * ky;
    if (Math.abs(x) > half - 20 || Math.abs(y) > half - 20) continue;
    const n = road.nearest(x, y, 6); if (!n || n.d > 3) continue;
    const r = n.row, L = Math.hypot(r[n.i + 2] - r[n.i], r[n.i + 3] - r[n.i + 1]) || 1, ux = (r[n.i + 2] - r[n.i]) / L, uy = (r[n.i + 3] - r[n.i + 1]) / L;
    let best = 12, sin = 1; // (the track there: how squarely it meets the road)
    for (const q of rails) if (q[0] === 0) for (let i = 1; i + 3 < q.length; i += 2) {
      const dx = q[i + 2] - q[i], dy = q[i + 3] - q[i + 1], l2 = dx * dx + dy * dy; if (l2 < 0.01) continue;
      const t = Math.max(0, Math.min(1, ((x - q[i]) * dx + (y - q[i + 1]) * dy) / l2)), d = Math.hypot(q[i] + dx * t - x, q[i + 1] + dy * t - y);
      if (d < best) { best = d; sin = Math.abs(ux * dy - uy * dx) / Math.sqrt(l2); }
    }
    if (best >= 12) continue; // (no track drawn there)
    const c = at.find((c) => { const dx = x - c.x, dy = y - c.y, f = dx * c.ux + dy * c.uy; return f > c.lo - JOIN && f < c.hi + JOIN && Math.abs(dx * c.uy - dy * c.ux) < 3; });
    if (c) { const f = (x - c.x) * c.ux + (y - c.y) * c.uy; c.lo = Math.min(c.lo, f); c.hi = Math.max(c.hi, f); c.b = Math.max(c.b, b); c.l = Math.max(c.l, l); c.bell = Math.max(c.bell, bell); c.sin = Math.min(c.sin, sin); }
    else at.push({ x, y, ux, uy, hw: n.hw, cls: n.row[0], lo: 0, hi: 0, b, l, bell, sin, id: `lx${Math.round(lon * 1e5)},${Math.round(lat * 1e5)}` });
  }
  const railD = (x, y) => { let d = 99; for (const q of rails) if (q[0] === 0) for (let i = 1; i + 3 < q.length; i += 2) { const dx = q[i + 2] - q[i], dy = q[i + 3] - q[i + 1], t = Math.max(0, Math.min(1, ((x - q[i]) * dx + (y - q[i + 1]) * dy) / (dx * dx + dy * dy || 1))); d = Math.min(d, Math.hypot(q[i] + dx * t - x, q[i + 1] + dy * t - y)); } return d; };
  return at.map((c) => {
    const guess = c.b === 0, wide = c.cls <= 3 && c.hw >= 2.5; // (not mapped: a street that cars use has barriers, a lane has none)
    const arms = c.b >= 3 || (guess && wide) ? "full" : c.b === 2 ? "half" : null, lamps = c.l === 2 || (c.l === 0 && !!arms), sides = [];
    for (const s of [1, -1]) {
      const s0 = s > 0 ? -c.lo : c.hi, skew = c.hw * Math.sqrt(1 / Math.max(0.3, c.sin) ** 2 - 1);
      /** The point (px, py) and r m round it are off every road's carriageway, and off the trains' way. */
      const off = (px, py, r) => { const q = road.nearest(px, py, 12); return (!q || q.d - q.hw > r) && railD(px, py) > RAIL + TIGHT - 0.4; };
      /** How far (m) the arm [x, y, len, h] of a barrier across a road running at `way` goes before it reaches into another street's carriageway (one that joins there) or over a track; null: it does not. */
      const strays = ([px, py, len, a], way) => {
        const other = (g) => { const L = Math.hypot(g[2] - g[0], g[3] - g[1]) || 1; return Math.abs(((g[2] - g[0]) * Math.cos(way) + (g[3] - g[1]) * Math.sin(way)) / L) < 0.8; };
        for (let r = 0.5; r < len; r += 0.5) { if (railD(px + Math.cos(a) * r, py + Math.sin(a) * r) < RAIL + 1) return r - 0.5; const q = road.nearest(px + Math.cos(a) * r, py + Math.sin(a) * r, 2, other); if (q && q.d < q.hw - 0.1 && other(q.row.slice(q.i, q.i + 4))) return r - 0.5; } return null;
      };
      let P = null;
      for (const keep of [KEEP, 3.3, TIGHT, 5, 6, 7, 8.5, 10, 12, 14]) { // (as far off as the road allows before it meets another; the posts beside the carriageway, in no other street's either)
        const D = s0 + (RAIL + keep) / Math.max(0.3, c.sin) + skew, n = road.nearest(c.x - s * c.ux * D, c.y - s * c.uy * D, 4); if (!n || n.d > 1.5) continue;
        const r = n.row, L = Math.hypot(r[n.i + 2] - r[n.i], r[n.i + 3] - r[n.i + 1]) || 1, ax = (r[n.i + 2] - r[n.i]) / L, ay = (r[n.i + 3] - r[n.i + 1]) / L, d = ax * c.ux + ay * c.uy;
        if (Math.abs(d) < 0.85) continue;
        const x = r[n.i] + ax * L * n.t, y = r[n.i + 1] + ay * L * n.t, h = Math.atan2(s * Math.sign(d) * ay, s * Math.sign(d) * ax), rx = Math.sin(h), ry = -Math.cos(h); // (square to the road as it runs there, a bend too)
        const put = (k, len) => { for (let o = n.hw + 0.4; o < n.hw + 1.7; o += 0.15) if (off(x + rx * o * k, y + ry * o * k, 0.3)) return [x + rx * o * k, y + ry * o * k, len(o), Math.atan2(-ry * k, -rx * k), k < 0]; return null; };
        const one = (k) => put(k, (o) => o + n.hw + 0.3), want = !arms ? [] : arms === "half" ? [put(1, (o) => o - 0.1)] : n.hw <= 4 ? [[one(1), one(-1)].filter(Boolean).sort((p, q) => (strays(p, h) != null) - (strays(q, h) != null))[0]] : [put(1, (o) => o - 0.05), put(-1, (o) => o - 0.05)], posts = want.filter(Boolean);
        let mast = null; for (let m = n.hw + 0.95; m < n.hw + 2.6 && !mast; m += 0.15) for (const k of [1, -1]) { const q = [x + rx * m * k - Math.cos(h) * 0.6, y + ry * m * k - Math.sin(h) * 0.6]; if (!mast && off(...q, 0.15)) mast = q; } // (behind the barrier's post, seen by who comes; at the right first)
        const q = { x, y, h, hw: n.hw, posts, mast, track: D + (s > 0 ? c.hi : -c.lo) /* (from here to the farthest track) */ }, miss = 2 * (want.length - posts.length) + (mast ? 0 : 1) + 1.5 * posts.filter((p) => strays(p, h) != null).length; if (!P || miss < P.miss) P = { ...q, miss }; if (!miss) break;
      }
      if (!P) continue;
      P.posts = P.posts.flatMap((p) => { const m = strays(p, P.h); return m == null ? [p] : m >= 2 ? [[p[0], p[1], m, p[3], p[4]]] : []; }); // (no clear place at all: the arm ends where the other street begins, or there are the lamps alone)
      delete P.miss; sides.push(P);
    }
    return { ...c, arms, lamps, bell: c.bell === 2 || (c.bell === 0 && lamps), guess, sides };
  }).filter((c) => c.sides.length);
}

/** The paint before a crossing with no barrier (QCVN 41:2024, 7.7: only where nobody guards it): the stop line of 40 cm where they halt, and, 15 m before it, the cross with its
 *  two Rs between two broken lines, over the half that comes; where the road is straight and free of junctions that far. one(row): ±1 one-way; rails: the tracks. → geom.js markPaint()'s items. */
export function railMarks(list, road, plan = null, one = () => 0, rails = []) {
  const out = [], tracks = segGrid(rails, () => 2.5), dry = (x, y) => tracks.clear(x, y, 4) > 0; // (nothing painted under a track bed, where the road runs along it)
  for (const c of list) if (!c.arms && c.hw >= 2.5) for (const s of c.sides) {
    const ux = Math.cos(s.h), uy = Math.sin(s.h), n = road.nearest(s.x, s.y, 3); if (!n) continue;
    const way = one(n.row), along = (n.row[n.i + 2] - n.row[n.i]) * ux + (n.row[n.i + 3] - n.row[n.i + 1]) * uy; if (way && way * along < 0) continue;
    const W = (way ? 2 * s.hw : s.hw) - 0.4, off = way ? 0 : s.hw / 2, put = (code, back, o) => { const x = s.x - ux * back + uy * off, y = s.y - uy * back - ux * off; out.push({ P: marks(code, { width: W, ...o }), code, axis: [[x, y], [x + ux, y + uy]] }); };
    const beside = (b) => [-W / 2, W / 2].every((o) => dry(s.x - ux * b + uy * (off + o), s.y - uy * b - ux * (off + o)));
    if (beside(0.2)) put("7.1", 0.2, { speed: 100 });
    const DEEP = 15.8, FAR = 15 + DEEP, on = [8, 16, 24, FAR + 1].every((b) => { const q = road.nearest(s.x - ux * b, s.y - uy * b, 2); return q && q.d < 0.6 && Math.abs(q.hw - s.hw) < 0.6; }); if (!on || ![16, 24, FAR].every(beside)) continue;
    if (plan && inJunctions(plan, [c.cls, s.x - ux * (FAR + 1), s.y - uy * (FAR + 1), s.x, s.y]).some(([a, b]) => b > 0 && a < DEEP + 2)) continue;
    put("7.7", FAR, {});
  }
  return out;
}

/** Is one of these vehicles {kind, x, y, h, len, w, v} under arm a (x, y, len, h, its side s: h the way in), or on the track or past it on the way out here?
 *  VEH: the kinds' sizes (street/mix.js). */
export function leaves(a, cars, VEH = {}) {
  const c = Math.cos(a.s.h), n = Math.sin(a.s.h), u = Math.cos(a.h), v = Math.sin(a.h);
  return cars.some((q) => {
    const L = (q.len || VEH[q.kind]?.lenM || 4.5) / 2, W = (q.w || VEH[q.kind]?.wM || 1.8) / 2, dx = q.x - a.x, dy = q.y - a.y, f = dx * c + dy * n, l = dx * u + dy * v, out = Math.cos(q.h - a.s.h);
    return l > -W && l < a.len + W && (Math.abs(f) < L + 0.15 || (out < -0.5 && f > 0 && f - L < a.s.track));
  });
}

/** An arm of crossing c is down, or not yet up far enough to pass under. */
export const armLow = (c) => c.sides.some((s) => (s.low || []).some((a) => a.a < 1));

/** What the traffic meets at crossing c: a line across its half of the road at each barrier, for those who come toward the
 *  track (until its arms are up again: the train is past before they are), and for those on the way off it under an arm that is down (it is lifted for them, systems/crossings.js: s.low its arms now). shut: lamps or barrier say stop; a crossing with neither: everybody halts, looks, then goes (Law 36/2024/QH15 art. 24(2)). */
export function crossingStops(c, shut, out = []) {
  shut ||= c.sides.some((s) => s.low?.some((b) => b.a < 1.2)); // (the train is by, the arms not up yet: a car that waited drove off into one, Huế)
  for (const s of c.sides) for (const a of s.low || []) if (a.a < 1) for (let r = 0.5; r < a.len; r += 1.5) out.push({ x: a.x + Math.cos(a.h) * r, y: a.y + Math.sin(a.h) * r, v: 0, r: 0.2, h: s.h + Math.PI });
  if (!shut && (c.lamps || c.arms) && !armLow(c)) return out; shut ||= armLow(c);
  for (const s of c.sides) for (let o = -s.hw + 0.5; o < s.hw; o += 1.5) out.push({ x: s.x + Math.sin(s.h) * o, y: s.y - Math.cos(s.h) * o, v: 0, r: 0.4, h: s.h, ...(!shut && { halt: c.id }) });
  return out;
}
