// What the drains leave on the road surface of ordinary streets: manhole covers and kerb inlets. Pure (no DOM, no three.js).
// Real ones first: positions Mapillary found in its photos (web/data/game/road-surface/, positions only). Where nothing is
// known they are worked out from the street, and say so (src 1):
// - manholes: at junctions and along the sewer at the spacing of TCVN 7957:2023, 6.3.1 and table 16 (pipe 300 mm: 20 to 30 m,
//   400 to 600: 40 m, 700 to 1000: 60 m). Which pipe lies under which class is an assumption (SEWER). They lie 1.4 m in from
//   the kerb: the middle value of the real ones measured in the game's towns (tools/surface_measure.mjs). One kind of cover
//   along a street (the same standard, 6.3.5 note 2).
// - inlets: at most 30 m apart on a street under 30 m wide (TCVN 13592:2022, 16.5.3; the measured middle value is 26 m). At low
//   points, before a junction on the side the water comes from, and between those.
// - a covered channel: concrete slabs over the drain along one side of a paved lane (class 4), broken off where another way opens.
// Nothing is random: a street gives the same places on every visit. None on earth, on bridges and the ramps to them (deckOf), in tunnels, or where there is no kerb.
import { FLAGS } from "../../../core/roads.js";
import { KERB_M, segGrid } from "../../../core/space.js";
import { hashStr } from "../../../core/util.js";

const SEWER = [60, 60, 40, 40, 30], INLET = 30, IN = 1.4, APART = 12; // m by road class; m; m in from the kerb; no guess this near a real one of its kind
/** Length along the street and width of each kind, m. */
export const SIZE = { round: [0.72, 0.72], cover: [0.86, 0.86], slab: [0.7, 0.7], inlet: [0.9, 0.42], ditch: [1, 0.71] };
const DITCH = 3; // one lane in so many has a covered channel along one side, m by m (assumed: no map or photo tells which; src 1)
/** The model of q (pack "streetiron") and its frame: {n, m: 16 numbers}, from its corners at q.at (right front, right back, left back, left front of the street's way; [x, height, -y] each); null where it is not drawn. */
export function modelAt(q) {
  const P = q.at, d = (i, j) => [0, 1, 2].map((k) => P[3 * i + k] - P[3 * j + k]), f = d(0, 3), r = d(0, 1), L = Math.hypot(...f), R = Math.hypot(...r); if (L < 0.1 || R < 0.1) return null;
  const s = q.s > 0 ? -1 : 1, x = f.map((v) => (s * v) / L), z = r.map((v) => (s * v) / R), y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]]; // (a model's +z looks to the kerb)
  const o = [0, 1, 2].map((k) => (P[k] + P[3 + k] + P[6 + k] + P[9 + k]) / 4 - (q.k === "ditch" ? x[k] / 2 : 0)), n = q.k !== "ditch" ? `mh_${q.k}` : q.v === 0 ? "mh_ditch_grate" : q.v < 3 ? "mh_ditch_old" : "mh_ditch";
  return { n, m: [...x, 0, ...y, 0, ...z, 0, ...o, 1] };
}
/** The gully's mouth in the kerb behind the grating o (modelAt of an inlet), or null where no kerb of a usual height stands within 0.4 m of its middle: it takes the place of 1 m of the kerb as drawn. One street in two has them (assumed). */
export function mouthAt(o, surface) {
  const m = o.m, h = (d, a = 0) => surface(m[12] + m[8] * d + m[0] * a, -(m[14] + m[10] * d + m[2] * a)), h0 = h(0.1); let d = 0.18;
  while (d < 0.42 && h(d) - h0 < 0.006) d += 0.01; // (the kerb's foot; it rises over KERB_M)
  return d < 0.42 && [-0.48, 0, 0.48].every((a) => { const up = h(d + KERB_M, a) - h0, half = h(d + KERB_M / 2, a) - h0; return up > 0.1 && up < 0.17 && Math.abs(half - up / 2) < 0.025; }) ? { n: "mh_mouth", m: m.map((v, i) => (i > 11 && i < 15 ? v + m[i - 4] * (d - 0.01) + (i === 13 ? h0 - v : 0) : v)) } : null;
}
/** The corners of q on the drawn street, [x, height, -y] each. Where the kerb draws in, an inlet's may lie past it: it moves towards the middle of the street (q.s: the
 *  side it is on, 1 left) until all are at the height of the road a metre in; where it finds no room it is not drawn (all corners in one point). */
export function corners(q, surface, lift = 0) {
  const none = () => Array(4).fill([q.x, surface(q.x, q.y), -q.y]).flat(), [l, b] = SIZE[q.k], c = Math.cos(q.h), s = Math.sin(q.h), at = (f, o) => { const u = q.x + c * f - s * o, v = q.y + s * f + c * o; return [u, surface(u, v), v]; };
  for (let k = 0; k < 13; k++) {
    const o0 = -(q.s || 0) * k * 0.08, P = [[1, -1], [1, 1], [-1, 1], [-1, -1]].map(([f, o]) => at((f * l) / 2, o0 + (o * b) / 2));
    if (q.k === "ditch") for (const f of [l / 2, -l / 2]) { const a = at(f, (-q.s * b) / 2)[1], c = at(f, (q.s * b) / 2)[1]; if (at(f, q.s * (b / 2 + 0.33))[1] - c - ((c - a) * 0.33) / b < 0.008) return none(); } // (where the kerb turns away from it, into another street, it ends)
    if (!q.s || P.every((p, i) => Math.abs(p[1] - at((i < 2 ? l : -l) / 2, o0 - q.s)[1]) < 0.05)) {
      let up = 0; for (const f of [-1, -0.5, 0, 0.5, 1]) for (const o of [-1, 0, 1]) { const a = (1 - f) / 2, c = (1 - o) / 2; up = Math.max(up, at((f * l) / 2, o0 + (o * b) / 2)[1] - (P[0][1] * (1 - a) * c + P[1][1] * (1 - a) * (1 - c) + P[2][1] * a * (1 - c) + P[3][1] * a * c)); }
      return P.flatMap(([u, h, v]) => [u, h + up + lift, -v]); // (up: where the road bends under it, no tip of asphalt comes through)
    }
  }
  return none();
}
const OFF = FLAGS.bridge | FLAGS.tunnel | FLAGS.unpaved | FLAGS.covered, isInlet = (k) => k === "inlet";

/** deck(row, x, y): does the street `row` go over something at (x, y), so that no drain can lie under it? By OSM's own mark on the piece of street there (the drawn row carries
 *  no such mark, and a photo's or a side street's cover is brought to whatever carriageway is nearest), or by the height the game lifts it: lift(row, x, y), m, or by the water under it: wet(x, y), where no bridge is mapped. */
export function deckOf(edges, lift = () => 0, wet = () => false) {
  const G = segGrid(edges.filter((e) => e.flags & FLAGS.bridge).map((e) => [0, ...e.pts]), () => 0.6);
  return (row, x, y) => lift(row, x, y) > 0.05 || wet(x, y) || G.clear(x, y, 1) < 0;
}
/** The covers and inlets of some streets. edges, nodes: core/roads.js decodeRoads; road: segGrid of the drawn carriageways (rows as
 *  fitted: w, soft); level(x, y): the ground's height; real: [[0 cover | 1 inlet, x, y]]; keep(x, y): is it this square's to draw?;
 *  lift(row, x, y): how high the game lifts that street over the ground there, m (bridges and what climbs to them: none there); wet(x, y).
 *  → [{k: SIZE's, x, y, h: the street's heading, src: 0 seen in photos | 1 worked out}]. */
export function ironSpots(o) { const g = ironSteps(o); for (;;) { const q = g.next(); if (q.done) return q.value; } }
/** The same a few ms at a time, between two frames. */
export async function ironSoon(o) { const g = ironSteps(o); for (;;) { const t = performance.now(); let q; do q = g.next(); while (!q.done && performance.now() - t < 4); if (q.done) return q.value; await new Promise((r) => setTimeout(r, 8)); } }
function* ironSteps({ edges, nodes, road, level = () => 0, real = [], keep = () => true, lift, wet }) {
  const deck = deckOf(edges, lift, wet), out = [], cells = new Map(), cell = (v) => Math.floor(v / APART);
  const free = (k, x, y, r, src = null) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of cells.get(`${cell(x) + i},${cell(y) + j}`) || []) { const d = Math.hypot(q.x - x, q.y - y); if (d < 1.1 || ((src == null || q.src === src) && isInlet(q.k) === isInlet(k) && d < r)) return false; } return true; }; // (nor does a cover lie on a grating)
  const put = (k, x, y, h, src, s) => { const q = { k, x, y, h, src, ...(s && { s }) }, c = `${cell(x)},${cell(y)}`; out.push(q); (cells.get(c) || cells.set(c, []).get(c)).push(q); };
  const over = (m, x, y) => deck(m.row, m.x, m.y) || deck(road.nearest(x, y, 1)?.row ?? m.row, x, y); // (where two streets part, the one it lies on may be the other)
  const paved = (row) => row[0] <= 4 && !row.soft && row.top !== 2;
  /** The drawn carriageway at (x, y): its middle there, direction, half width. */
  const lane = (x, y, look = 1.5) => { const n = road.nearest(x, y, look); if (!n || !paved(n.row)) return null; const r = n.row, i = n.i, L = Math.hypot(r[i + 2] - r[i], r[i + 3] - r[i + 1]) || 1, ux = (r[i + 2] - r[i]) / L, uy = (r[i + 3] - r[i + 1]) / L; return { x: r[i] + ux * L * n.t, y: r[i + 1] + uy * L * n.t, ux, uy, hw: n.hw, d: n.d, c: r[0], row: r }; };
  /** A grating against the kerb on side s (1: left) of the middle point m, or nothing where another street opens there. */
  const inlet = (m, s, src, mouth = false) => {
    const nx = -m.uy * s, ny = m.ux * s, o = m.hw - SIZE.inlet[1] / 2 - 0.03, x = m.x + nx * o, y = m.y + ny * o;
    if (m.hw < 2 || !keep(x, y) || over(m, x, y)) return;
    for (const t of [-1.2, 0, 1.2]) if (road.clear(m.x + nx * (m.hw + 0.5) + m.ux * t, m.y + ny * (m.hw + 0.5) + m.uy * t, 4) < 0.2) return;
    if (free("inlet", x, y, src ? APART : 2, src ? 0 : null) && free("inlet", x, y, 4)) { put("inlet", x, y, Math.atan2(m.uy, m.ux), src, s); if (mouth) out.at(-1).mouth = true; }
  };
  const kind = (e, c) => { const v = hashStr(e?.name || `w${e?.osm}`) % 10; return c >= 4 ? "slab" : v < (c <= 2 ? 6 : 3) ? "round" : "cover"; };
  const cover = (k, x, y, h, src) => { const m = keep(x, y) && lane(x, y, 9); if (m && m.hw - m.d > 0.5 && !over(m, x, y) && free(k, x, y, src ? APART : 1.5, src ? 0 : null) && free(k, x, y, src ? 8 : 1.5)) put(k, x, y, h, src); };

  for (const [t, x, y] of real) { yield; // (a photo's place is a metre or two out: brought to the carriageway or the kerb it lies by, left out farther off)
    const m = lane(x, y, 12); if (!m || m.d > m.hw + 1.5) continue;
    const s = (x - m.x) * -m.uy + (y - m.y) * m.ux, side = s >= 0 ? 1 : -1;
    if (t === 1 && m.hw - Math.abs(s) < 2.5) { inlet(m, side, 0); continue; }
    const o = side * Math.min(Math.abs(s), m.hw - 0.6); if (m.hw < 1) continue;
    cover(kind({ osm: Math.round(m.x / 200) * 1000 + Math.round(m.y / 200) }, m.c), m.x - m.uy * o, m.y + m.ux * o, Math.atan2(m.uy, m.ux), 0);
  }
  const wide = nodes.map(() => 0); // (half the widest street at each junction)
  const at = (e, s) => { let i = 0; while (i < e.cum.length - 2 && e.cum[i + 1] < s) i++; const f = (s - e.cum[i]) / (e.cum[i + 1] - e.cum[i] || 1), p = e.pts; return [p[2 * i] + (p[2 * i + 2] - p[2 * i]) * f, p[2 * i + 1] + (p[2 * i + 3] - p[2 * i + 1]) * f]; };
  const L = edges.filter((e) => e.cls <= 4 && !(e.flags & OFF) && e.len > 3), joins = nodes.map(() => 0);
  for (const e of L) for (const [n, s] of [[e.a, Math.min(4, e.len / 2)], [e.b, Math.max(e.len - 4, e.len / 2)]]) { yield; joins[n]++; wide[n] = Math.max(wide[n], lane(...at(e, s))?.hw || 0); }
  const done = new Set();
  for (const e of L) {
    yield;
    for (const n of [e.a, e.b]) if (joins[n] >= 3 && !done.has(n)) { done.add(n); const { x, y } = nodes[n], m = lane(x, y); if (m) cover(kind(e, m.c), x + m.uy * 0.9 - m.ux * 0.7, y - m.ux * 0.9 - m.uy * 0.7, Math.atan2(m.uy, m.ux), 1); }
    const S = SEWER[e.cls], n = Math.round(e.len / S), left = hashStr(`${e.name || e.osm}`) & 1 ? 1 : -1;
    for (let i = 0; i < n; i++) { const m = lane(...at(e, ((i + 0.5) * e.len) / n)); if (!m) continue; const o = left * (m.hw < 2.6 ? 0 : m.hw - IN); cover(kind(e, m.c), m.x - m.uy * o, m.y + m.ux * o, Math.atan2(m.uy, m.ux), 1); }
    if (e.cls === 4 && e.len > 12 && hashStr(`d${e.name || e.osm}`) % DITCH === 0) for (let i = 0, k = Math.floor(e.len - 4); i < k; i++) {
      const m = lane(...at(e, 2.5 + i)); if (!m || m.hw < 1.4) continue; const s = left, nx = -m.uy * s, ny = m.ux * s, o = m.hw - SIZE.ditch[1] / 2 - 0.05, x = m.x + nx * o, y = m.y + ny * o;
      if (keep(x, y) && !over(m, x, y) && road.clear(m.x + nx * (m.hw + 0.5), m.y + ny * (m.hw + 0.5), 4) >= 0.2) out.push({ k: "ditch", x, y, h: Math.atan2(m.uy, m.ux), src: 1, s, v: hashStr(`${e.osm ?? e.id}/${i}`) % 12 });
    }
    if (e.cls > 3) continue; // (a lane drains through its own covers)
    // the inlets: s from a; a street falls towards the lower end, a level one drains at both
    const s0 = joins[e.a] >= 3 ? wide[e.a] + 4 : 0, s1 = e.len - (joins[e.b] >= 3 ? wide[e.b] + 4 : 0); if (s1 - s0 < 4) continue;
    const z = (s) => level(...at(e, s)), fall = (z(s0) - z(s1)) / (s1 - s0), P = [];
    if (joins[e.a] >= 3 && fall < 0.002) P.push(s0);
    if (joins[e.b] >= 3 && fall > -0.002) P.push(s1);
    for (let s = s0 + 20; s < s1 - 20; s += 10) if (z(s) < z(s - 20) - 0.04 && z(s) < z(s + 20) - 0.04 && z(s) <= z(s - 10) && z(s) < z(s + 10)) P.push(s); // (a sag)
    P.sort((p, q) => p - q);
    const all = [...P], ends = [s0 - INLET / 2, ...P, s1 + INLET / 2];
    for (let i = 1; i < ends.length; i++) { const w = ends[i] - ends[i - 1], k = Math.ceil(w / INLET - 1e-6); for (let j = 1; j < k; j++) all.push(ends[i - 1] + (w * j) / k); }
    for (const s of all) { const m = s >= 0 && s <= e.len && lane(...at(e, s)); if (m) for (const side of [1, -1]) inlet(m, side, 1, hashStr(`m${e.name || e.osm}`) % 2 === 0); }
  }
  // (a cover on the channel's line lies beside it, nearer the middle; a grating there is the channel's own)
  const gone = new Set();
  for (const d of out) if (d.k === "ditch") for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of cells.get(`${cell(d.x) + i},${cell(d.y) + j}`) || []) {
    const dx = q.x - d.x, dy = q.y - d.y, c = Math.cos(d.h), s = Math.sin(d.h), f = Math.abs(dx * c + dy * s), o = (dy * c - dx * s) * -d.s, need = SIZE.ditch[1] / 2 + SIZE[q.k][1] / 2 + 0.12; if (f > 0.5 + SIZE[q.k][0] / 2 || o > need || o < -need) continue;
    if (isInlet(q.k)) gone.add(q); else { q.x += s * d.s * (need - o); q.y -= c * d.s * (need - o); }
  }
  return gone.size ? out.filter((q) => !gone.has(q)) : out;
}
