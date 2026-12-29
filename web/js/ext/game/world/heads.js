// The junction furniture a drive graph implies (pure: no DOM, no three.js; node-tested by heads.test.mjs), the same for
// the scene squares and the street tiles:
// - signalHeads: the traffic lights (catalog prop.street.traffic_light), one head per approach of a signalled node
//   (core/graph.js buildGraph: OSM highway=traffic_signals nodes and the junctions grouped with them), at the stop line
//   the sim's vehicles stop at (core/traffic.js stopLine), just past the kerb on the approaching drivers' right, facing
//   them. Each carries its controller's offset and axis: its phase is the sim's own (core/graph.js phaseAt), opposing
//   approaches green together, crossing ones red.
// - crossingSpots: the zebra crossings: OSM highway=crossing nodes (crossing=* not unmarked: core_roads.py ctrl's third
//   field) and mid-block signals, as mapped; those seen in street photos (src "seen": world/road_surface.js), brought to
//   their street and out of the junction; inferred (src "inferred", catalog/infer.json "zebra": rule
//   z.signal_approach) on each approach of a signalled junction with no mapped crossing on that arm, between its stop
//   line and the cross street.
import { pointAt, lanesOf, LANE_W, phaseAt } from "../../../core/graph.js";
import { sideOf, stopLine, waysOn } from "../../../core/traffic.js";
import { crossHalf, segGrid, segDist } from "../../../core/space.js";
import { aside } from "../../../core/streetplan.js";

export const KERB_OFF = 0.9; // m past the carriageway's edge
/** The inferred zebras' numbers (catalog/infer.json "zebra", rule z.signal_approach; these defaults are its values). */
export const ZEBRA = { rule: "z.signal_approach", mapped_m: 20, back_m: 1.8, clear_m: 0.2 };
const hwOf = (e) => (e.oneway ? (lanesOf(e, e.oneway) * LANE_W) / 2 : Math.max(lanesOf(e, 1), lanesOf(e, -1)) * LANE_W);

/**
 * signalHeads(g, {keep(n) → bool (the nodes this view draws), clear(x, y) → m off the drawn carriageways (< 0 inside;
 * none: the lanes' width)}) → [{n, e (edge id), x, y (the post), h (the approach's heading, rad), sx, sy (the stop line
 * at the lane's middle), off, ax (its controller's offset and this approach's axis: headState)}].
 */
export function signalHeads(g, { keep = () => true, clear = null } = {}) {
  const out = [];
  g.nodes.forEach((N, n) => {
    if (!N.light || !keep(n)) return;
    const d = stopLine(g, n);
    for (const id of N.e) {
      const e = g.edges[id];
      if (e.a === e.b) continue;
      if (g.nodes[e.a === n ? e.b : e.a].zone === N.light.group) continue; // (between two nodes of one junction: no line and no light there, core/traffic.js; who is in clears it)
      const dir = e.b === n ? 1 : -1;
      if ((e.oneway && e.oneway !== dir) || e.len < d + 2) continue;
      const k = lanesOf(e, dir), half = e.oneway ? (k * LANE_W) / 2 : k * LANE_W, s = e.len - d;
      const c = pointAt(e, s, dir, e.oneway ? 0 : half / 2);
      let off = half + KERB_OFF, p = pointAt(e, s, dir, off);
      if (clear) for (let i = 0; i < 16 && clear(p[0], p[1]) < KERB_OFF; i++) p = pointAt(e, s, dir, (off += 0.5)); // (out to the drawn kerb)
      if (clear && clear(p[0], p[1]) < 0.3) { const q = aside(clear, ...pointAt(e, s, dir, half + KERB_OFF).slice(0, 2), 0.5, undefined, 16); if (q) p = [q[0], q[1], p[2]]; } // (another carriageway all along on the right: the nearest pavement or median)
      out.push({ n, e: id, x: p[0], y: p[1], h: p[2], sx: c[0], sy: c[1], off: N.light.offset, ax: N.light.axis.get(id) ?? 0 });
    }
  });
  return out;
}

/** The lights beside whatever stands at their very place (taken(x, y): a trunk, a lamp, a sign's post) and beside one another: the nearest free place along the kerb, always from where they were
 *  first (h.at), so it may be asked again when the signs come. clear: as signalHeads'. */
export function settleHeads(list, clear, taken) {
  const done = []; for (const h of list) { h.at ||= [h.x, h.y]; const q = aside(clear, ...h.at, 0.3, undefined, 3, (x, y) => taken(x, y) || done.some((p) => Math.hypot(p.x - x, p.y - y) < 0.4)); [h.x, h.y] = q || h.at; done.push(h); }
  return list;
}

/** The phase a head shows at time t (s, the sim's clock): "green" | "yellow" | "red". */
export const headState = (hd, t) => phaseAt(hd.off, hd.ax, t);

/** three.js yaw of a +z-facing model that faces the traffic arriving with heading h. */
export const headYaw = (h) => Math.atan2(-Math.cos(h), Math.sin(h));

/**
 * crossingSpots(g, {keep(x, y) → bool, road(x, y) → {hw (m), ux, uy} | null: the drawn carriageway there (null: no
 * zebra; across another street: the lanes' width, the graph's line; no road(): the lanes' width), seen [[x, y]] (crossings in photos), photos [[x, y]] (all that photos show on the roads)}) → [{x, y (the crossing's middle), ux, uy (the street's
 * direction, towards the junction it stands before, if any), w (m, the carriageway's width), cls (the street's class: core/space.js crossHalf; 4 where only the least width finds room), of [x, y] (where the map or the photo has it), src "osm" | "seen" | "inferred", stops (the
 * ways along (ux, uy) that have a stop line before it: 1, -1), full (one-way: that line from kerb to kerb), e (g's edge), s (m along it from its a), at (it stands before a junction)}]; rule: infer.json "zebra". The shape world/place.js crossingWalkers and geom.js zebraBands read.
 */
export function crossingSpots(g, { keep = () => true, road = null, rule = ZEBRA, seen = [], photos = [] } = {}) {
  const out = [];
  const end = (n, e, d) => { for (let N = g.nodes[n]; d < 25; N = g.nodes[n]) { if (N.e.length > 2) return d; const f = g.edges[N.e.find((i) => i !== e.id)]; if (!f || f === e) break; n = f.a === n ? f.b : f.a; d += f.len; e = f; } return Infinity; }; // (m on to a junction, through the nodes between)
  const put = (e, s, to, src, s0 = s) => { // (s: m from the edge's a; to: 1 = it stands before the junction at b, -1 at a, null = as the streets lie)
    if (to == null) { const a = end(e.a, e, s), b = end(e.b, e, e.len - s); to = a === b || Math.abs(a - b) < 5 ? 0 : a < b ? -1 : 1; }
    let cls = e.cls; const dir = to || 1, one = e.oneway, way = (s) => pointAt(e, dir > 0 ? s : e.len - s, dir);
    if (road?.across) { // (never out on the carriageway of a street across, as wide as it is drawn: back along its own street until it is clear)
      const clear = (s) => { if (s < 0 || s > e.len) return false; const p = way(s); return road.across(p[0], p[1], Math.cos(p[2]), Math.sin(p[2])) >= rule.clear_m + crossHalf({ cls }); };
      let d = 0; const go = () => { for (d = 0; d <= 14 && !clear(s - d * dir) && (to || !clear(s + d * dir)); d++); return d <= 14; };
      if (!go()) { if (src === "inferred") return false; cls = 4; if (!go()) return false; } // (one the map or a photo has: with no room as wide as its street asks, the narrowest there is)
      s = clear(s - d * dir) ? s - d * dir : s + d * dir;
    }
    const p = way(s), o = way(s0); if (out.some((z) => { const ax = z.of[0] - o[0], ay = z.of[1] - o[1], c = Math.cos(p[2]), n = Math.sin(p[2]), d = Math.hypot(z.x - p[0], z.y - p[1]); return d < 5 || (Math.max(d, Math.hypot(ax, ay)) < 16 && Math.abs(z.ux * c + z.uy * n) > 0.8 && !(z.at && to && z.ux * c + z.uy * n < 0) && Math.abs(ax * n - ay * c) < 4); })) return true; // (one there already; those on two sides of one junction are two, and so are the two of a corner)
    const stops = (one ? [one] : [1, -1]).filter((t) => !to || t === to).map((t) => t * dir);
    let ux = Math.cos(p[2]), uy = Math.sin(p[2]), w = 2 * hwOf(e);
    const r = road?.(p[0], p[1]);
    if (road && !r) return false; // (no carriageway drawn there: the fit dropped it under a building)
    if (r && Math.abs(r.ux * ux + r.uy * uy) > 0.8) { const k = Math.sign(r.ux * ux + r.uy * uy); w = 2 * r.hw; ux = k * r.ux; uy = k * r.uy; }
    if (keep(p[0], p[1])) out.push({ x: p[0], y: p[1], ux, uy, w, cls, src, stops, full: !!one, e: e.id, s, at: !!to, of: [o[0], o[1]] });
    return true;
  };
  g.nodes.forEach((N, n) => { // mapped: a crossing node, a signal between junctions
    if (!(N.ctrl === "crossing" && N.cross !== 2) && !(N.ctrl === "traffic_signals" && N.e.length === 2)) return;
    const e = g.edges[N.e[0]];
    if (e) put(e, e.a === n ? 0 : e.len, null, "osm");
  });
  const crossW = (n, e, half) => (g.nodes[n].e.length < 3 ? 0 : Math.max(0, ...g.nodes[n].e.filter((j) => j !== e.id).map((j) => { const f = g.edges[j], p = pointAt(e, e.a === n ? 0 : e.len, 1), q = pointAt(f, f.a === n ? 0 : f.len, 1); return Math.abs(Math.cos(p[2] - q[2])) > 0.8 ? 0 : hwOf(f); })) + rule.clear_m + half);
  const grid = seen.length ? segGrid(g.edges.map((e) => Object.assign([e.cls, ...e.pts], { e })), (r) => (r[0] <= 4 ? hwOf(r.e) : 0)) : null;
  for (const [x, y] of seen) for (const least of [false, true]) { // seen in photos: a point somewhere on the stripes, often off by a few metres: on the street that takes it with the least move, clear of the junction; with no room there, once more as narrow as may be
    let best = null, cost = 7;
    grid.visit(x, y, 6, ([ax, ay, bx, by, hw, ri, i]) => {
      const e = g.edges[ri], L = Math.hypot(bx - ax, by - ay) || 1, t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L, o = Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / L;
      if (o > hw + 2) return;
      const s0 = e.cum[(i - 1) / 2] + Math.max(0, Math.min(L, t)), h = crossHalf(least ? { cls: 4 } : e), lo = crossW(e.a, e, h), hi = e.len - crossW(e.b, e, h); if (lo > hi) return;
      const s = Math.max(lo, Math.min(hi, s0)), c = Math.abs(s - s0) + Math.abs(t - Math.max(0, Math.min(L, t))) + 0.3 * o; if (c < cost) { cost = c; best = [e, s, s0]; }
    });
    if (best && put(best[0], best[1], null, "seen", best[2])) break;
  }
  const mapped = out.slice();
  g.nodes.forEach((N, n) => { // inferred: each approach of a signalled junction
    if (!N.light || N.e.length < 3) return;
    const d = stopLine(g, n);
    for (const id of N.e) {
      const e = g.edges[id], m = e.a === n ? e.b : e.a;
      if (e.a === e.b || g.nodes[m].light?.group === N.light.group) continue; // (inside the junction: between its nodes)
      let cross = 0;
      for (const j of N.e) if (j !== id) cross = Math.max(cross, hwOf(g.edges[j]));
      const c = Math.max(d - rule.back_m - crossHalf(e), cross + rule.clear_m + crossHalf(e)), dir = e.b === n ? 1 : -1;
      if (e.len < c + 4) continue;
      const p = pointAt(e, e.len - c, dir);
      const ux = Math.cos(p[2]), uy = Math.sin(p[2]); // (a mapped crossing on this arm, not across the junction: near, along its line, across it)
      if (mapped.some((z) => (z.x - N.x) * ux + (z.y - N.y) * uy < 1 && Math.hypot(z.x - p[0], z.y - p[1]) < rule.mapped_m && Math.abs((z.x - p[0]) * uy - (z.y - p[1]) * ux) < 4 && Math.abs(z.ux * ux + z.uy * uy) > 0.8)) continue;
      if (photos.filter((q) => Math.abs(q[0] - p[0]) < 25 && Math.abs(q[1] - p[1]) < 25).length >= 5) continue; // (photos cover this arm and show none)
      put(e, dir > 0 ? e.len - c : c, dir, "inferred");
    }
  });
  return out;
}

/** Where people cross a street with no crossing painted near (36/2024/QH15 art. 30: they look, let the vehicles by, and go when it is safe; never over a median, so not one carriageway
 *  of two, nor a fast road): one place at each junction without a light, on its widest street, clear of the junction, none within FREE m of a painted one. The shape of crossingSpots,
 *  src "free", stops none, free: true; nothing is painted there. Which junctions and how wide a street people cross (WIDEST) are ours. */
const FREE = 60, WIDEST = 12;
export function freeSpots(g, zebras, { keep = () => true, road = null } = {}) {
  const out = [], C = FREE, cell = (x, y) => Math.floor(x / C) * 65599 + Math.floor(y / C), at = new Map(); for (const z of zebras) at.set(cell(z.x, z.y), (at.get(cell(z.x, z.y)) || []).concat(z));
  const clear = (x, y) => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) if ((at.get(cell(x + i * C, y + j * C)) || []).some((z) => Math.hypot(z.x - x, z.y - y) < FREE)) return false; return true; };
  g.nodes.forEach((N, n) => {
    if (N.light || N.e.length < 3 || !keep(N.x, N.y) || !clear(N.x, N.y)) return; const d = stopLine(g, n) + 2;
    const E = N.e.map((id) => g.edges[id]).filter((e) => e.a !== e.b && !e.dual && !e.expressway && e.cls <= 4 && !e.layer && !(e.flags & 8) && 2 * hwOf(e) <= WIDEST && e.len > d + stopLine(g, e.a === n ? e.b : e.a) + 2).sort((p, q) => hwOf(q) - hwOf(p) || p.id - q.id);
    for (const e of E) {
      const dir = e.b === n ? 1 : -1, p = pointAt(e, e.len - d, dir), r = road ? road(p[0], p[1]) : { hw: hwOf(e), ux: Math.cos(p[2]), uy: Math.sin(p[2]) };
      if (!r || !keep(p[0], p[1]) || 2 * r.hw > WIDEST || Math.abs(r.ux * Math.cos(p[2]) + r.uy * Math.sin(p[2])) < 0.8) continue;
      out.push({ x: p[0], y: p[1], ux: r.ux, uy: r.uy, w: 2 * r.hw, src: "free", stops: [], free: true }); return;
    }
  });
  return out;
}

/** The painted stop lines the traffic keeps to (core/traffic.js lineOf), from the crossings (crossingSpots) and the lone lines in photos (lane_marks.js seenMarks), g: their graph,
 *  core: the road file it was built from → {edge's place in the file (row): [dm before its b, before its a], 0: none}. The nearest one to the junction, as far as LINE m out, and only where a few can wait behind it clear of the junction before. */
export const LINE = 25;
export function linesBy(g, core, zebras, stops = []) {
  const out = {}, put = (e, s, dir, back) => {
    const m = (dir > 0 ? e.len - s : s) + back, n = dir > 0 ? e.b : e.a; if (m > LINE || m + stopLine(g, dir > 0 ? e.a : e.b) + 20 > e.len || (g.nodes[n].e.length < 3 && !g.nodes[n].light) || (e.oneway && e.oneway !== dir)) return;
    const r = (out[core.edges[e.id].row] ||= [0, 0]), i = dir > 0 ? 0 : 1; if (!r[i] || m * 10 < r[i]) r[i] = Math.ceil(m * 10);
  };
  const way = (e, s, z, t) => { const h = pointAt(e, s, 1)[2]; return Math.sign((Math.cos(h) * z.ux + Math.sin(h) * z.uy) * t); };
  const along = (e, x, y) => { let s = 0, D = Infinity; for (let i = 0, p = e.pts; i + 3 < p.length; i += 2) { const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], L = Math.hypot(dx, dy) || 1, u = Math.max(0, Math.min(L, ((x - p[i]) * dx + (y - p[i + 1]) * dy) / L)), d = Math.hypot(x - p[i] - (dx * u) / L, y - p[i + 1] - (dy * u) / L); if (d < D) { D = d; s = e.cum[i / 2] + u; } } return s; }; // (mouths.js may have moved it along its street)
  for (const z of zebras) if (z.w >= 5) { const e = g.edges[z.e], s = along(e, z.x, z.y); for (const t of z.stops) put(e, s, way(e, s, z, t), crossHalf(z) + 1.8); } // (geom.js zebraBands: 1.5 m before the stripes, the line 0.2 or 0.3 m)
  for (const z of stops) { const q = g.near(z.x, z.y, 6, (e, dx, dy) => Math.abs(dx * z.ux + dy * z.uy) > 0.8 * Math.hypot(dx, dy)); if (q) put(q.e, q.s, way(q.e, q.s, z, 1), 0.1); }
  return out;
}

/** The lanes from which nobody goes straight on, by the arrows in photos (lane_marks.js seenMarks) → {row: [[lanes, bits] towards its b, the same towards its a], 0: none}. An arrow counts for the junction it leads
 *  to, through mere bends, within 120 m; only where a street does go that way there and one goes straight on too, and where another lane is left for that. */
export function onlyBy(g, core, arrows = []) {
  const at = new Map(), SIDE = { left: [1], uturn: [], right: [-1], left_right: [1, -1] };
  for (const a of arrows) { const want = SIDE[a.kind]; if (!want) continue;
    const q = g.near(a.x, a.y, 6, (e, dx, dy) => Math.abs(dx * a.ux + dy * a.uy) > 0.8 * Math.hypot(dx, dy)); if (!q) continue; let e = q.e; const h = pointAt(e, q.s, 1)[2]; let dir = Math.cos(h) * a.ux + Math.sin(h) * a.uy > 0 ? 1 : -1, far = dir > 0 ? e.len - q.s : q.s, n = dir > 0 ? e.b : e.a;
    while (g.nodes[n].e.length === 2 && far < 120) { const f = g.edges[g.nodes[n].e.find((i) => i !== e.id)]; if (!f) break; dir = f.a === n ? 1 : -1; far += f.len; e = f; n = dir > 0 ? f.b : f.a; }
    if (far > 120 || g.nodes[n].e.length < 3 || (e.oneway && e.oneway !== dir) || lanesOf(e, dir) !== a.of) continue;
    const T = waysOn(g, e, dir, "sedan", "car", null).map((w) => w.turn); // (the ways the law leaves a car)
    if (!T.some((t) => !sideOf(t)) || !(want.length ? want : [1]).some((s) => T.some((t) => sideOf(t) === s))) continue;
    const k = `${core.edges[e.id].row}|${dir > 0 ? 0 : 1}`, m = at.get(k) || at.set(k, [a.of, 0]).get(k); m[1] |= 1 << a.lane;
  }
  const out = {}; for (const [k, m] of at) if (m[1] !== (1 << m[0]) - 1) { const [row, i] = k.split("|"); (out[row] ||= [0, 0])[i] = m; } return out;
}

/** crossingSpots' road(x, y) over a grid of fitted rows (core/space.js segGrid). */
export const roadAt = (grid) => Object.assign((x, y) => {
  const n = grid.nearest(x, y, 6), r = n?.row; if (!r || n.d > n.hw + 1) return null;
  const dx = r[n.i + 2] - r[n.i], dy = r[n.i + 3] - r[n.i + 1], L = Math.hypot(dx, dy) || 1; return { hw: n.hw, ux: dx / L, uy: dy / L };
}, { across: (x, y, ux, uy) => { // (m from the carriageway of the nearest street across (ux, uy), < 0 on it)
  let c = Infinity;
  grid.visit(x, y, 4, ([ax, ay, bx, by, hw]) => { const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1; if (Math.abs(dx * ux + dy * uy) < 0.7 * L) c = Math.min(c, segDist(x, y, ax, ay, bx, by) - hw); });
  return c;
} });

/** The head that stops the traffic over zebra z (the nearest within r m whose approach runs along z's street), or
 *  null: walkers cross when it shows red (systems/walkers.js, detail/draw.js foot). */
export function zebraHead(z, heads, r = 35) {
  let hd = null, bd = r;
  for (const q of heads) { const d = Math.hypot(q.x - z.x, q.y - z.y); if (d < bd && Math.abs(Math.cos(q.h) * z.ux + Math.sin(q.h) * z.uy) > 0.7) { bd = d; hd = q; } }
  return hd;
}
