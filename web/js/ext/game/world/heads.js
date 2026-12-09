// The junction furniture a drive graph implies (pure: no DOM, no three.js; node-tested by heads.test.mjs), the same for
// the scene squares and the street tiles:
// - signalHeads: the traffic lights (catalog prop.street.traffic_light), one head per approach of a signalled node
//   (core/graph.js buildGraph: OSM highway=traffic_signals nodes and the junctions grouped with them), at the stop line
//   the sim's vehicles stop at (core/traffic.js stopLine), just past the kerb on the approaching drivers' right, facing
//   them. Each carries its controller's offset and axis: its phase is the sim's own (core/graph.js phaseAt), opposing
//   approaches green together, crossing ones red.
// - crossingSpots: the zebra crossings: OSM highway=crossing nodes (crossing=* not unmarked: core_roads.py ctrl's third
//   field) and mid-block signals, as mapped; inferred (src "inferred", catalog/infer.json "zebra": rule
//   z.signal_approach) on each approach of a signalled junction with no mapped crossing on that arm, between its stop
//   line and the cross street.
import { pointAt, lanesOf, LANE_W, phaseAt } from "../../../core/graph.js";
import { stopLine } from "../../../core/traffic.js";

export const KERB_OFF = 0.9; // m past the carriageway's edge
/** The inferred zebras' numbers (catalog/infer.json "zebra", rule z.signal_approach; these defaults are its values). */
export const ZEBRA = { rule: "z.signal_approach", mapped_m: 20, back_m: 1.8, clear_m: 1.8 };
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
      const dir = e.b === n ? 1 : -1;
      if ((e.oneway && e.oneway !== dir) || e.len < d + 2) continue;
      const k = lanesOf(e, dir), half = e.oneway ? (k * LANE_W) / 2 : k * LANE_W, s = e.len - d;
      const c = pointAt(e, s, dir, e.oneway ? 0 : half / 2);
      let off = half + KERB_OFF, p = pointAt(e, s, dir, off);
      if (clear) for (let i = 0; i < 16 && clear(p[0], p[1]) < KERB_OFF; i++) p = pointAt(e, s, dir, (off += 0.5)); // (out to the drawn kerb)
      out.push({ n, e: id, x: p[0], y: p[1], h: p[2], sx: c[0], sy: c[1], off: N.light.offset, ax: N.light.axis.get(id) ?? 0 });
    }
  });
  return out;
}

/** The phase a head shows at time t (s, the sim's clock): "green" | "yellow" | "red". */
export const headState = (hd, t) => phaseAt(hd.off, hd.ax, t);

/** three.js yaw of a +z-facing model that faces the traffic arriving with heading h. */
export const headYaw = (h) => Math.atan2(-Math.cos(h), Math.sin(h));

/**
 * crossingSpots(g, {keep(x, y) → bool, road(x, y) → {hw (m), ux, uy} | null: the drawn carriageway there (null: no
 * zebra; across another street: the lanes' width, the graph's line; no road(): the lanes' width)}) → [{x, y (the crossing's middle), ux, uy (the street's direction), w (m, the
 * carriageway's width), src "osm" | "inferred"}]; rule: infer.json "zebra". The shape world/place.js crossingWalkers and geom.js zebraBands read.
 */
export function crossingSpots(g, { keep = () => true, road = null, rule = ZEBRA } = {}) {
  const out = [];
  const put = (e, s, dir, src) => {
    const p = pointAt(e, s, dir);
    let ux = Math.cos(p[2]), uy = Math.sin(p[2]), w = 2 * hwOf(e);
    const r = road?.(p[0], p[1]);
    if (road && !r) return; // (no carriageway drawn there: the fit dropped it under a building)
    if (r && Math.abs(r.ux * ux + r.uy * uy) > 0.8) { w = 2 * r.hw; ux = r.ux; uy = r.uy; }
    if (keep(p[0], p[1])) out.push({ x: p[0], y: p[1], ux, uy, w, src });
  };
  g.nodes.forEach((N, n) => { // mapped: a crossing node, a signal between junctions
    if (!(N.ctrl === "crossing" && N.cross !== 2) && !(N.ctrl === "traffic_signals" && N.e.length === 2)) return;
    const e = g.edges[N.e[0]];
    if (e) put(e, e.a === n ? 0 : e.len, 1, "osm");
  });
  const mapped = out.slice();
  g.nodes.forEach((N, n) => { // inferred: each approach of a signalled junction
    if (!N.light || N.e.length < 3) return;
    const d = stopLine(g, n);
    for (const id of N.e) {
      const e = g.edges[id], m = e.a === n ? e.b : e.a;
      if (e.a === e.b || g.nodes[m].light?.group === N.light.group) continue; // (inside the junction: between its nodes)
      let cross = 0;
      for (const j of N.e) if (j !== id) cross = Math.max(cross, hwOf(g.edges[j]));
      const c = Math.max(d - rule.back_m, cross + rule.clear_m), dir = e.b === n ? 1 : -1;
      if (e.len < c + 4) continue;
      const p = pointAt(e, e.len - c, dir);
      const ux = Math.cos(p[2]), uy = Math.sin(p[2]); // (a mapped crossing on this arm: near, along its line, across it)
      if (mapped.some((z) => Math.hypot(z.x - p[0], z.y - p[1]) < rule.mapped_m && Math.abs((z.x - p[0]) * uy - (z.y - p[1]) * ux) < 4 && Math.abs(z.ux * ux + z.uy * uy) > 0.8)) continue;
      put(e, e.len - c, dir, "inferred");
    }
  });
  return out;
}

/** The head that stops the traffic over zebra z (the nearest within r m whose approach runs along z's street), or
 *  null: walkers cross when it shows red (systems/walkers.js, detail/draw.js foot). */
export function zebraHead(z, heads, r = 35) {
  let hd = null, bd = r;
  for (const q of heads) { const d = Math.hypot(q.x - z.x, q.y - z.y); if (d < bd && Math.abs(Math.cos(q.h) * z.ux + Math.sin(q.h) * z.uy) > 0.7) { bd = d; hd = q; } }
  return hd;
}
