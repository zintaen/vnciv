// How wide the main roads (classes 0 to 2) of a street tile are outside the towns, by what OpenStreetMap says of each way: its width; else its lanes; else, where traffic runs both ways, two
// lanes. The class's own width (space.js ROAD_W: 16 m for a trunk) is a town street's: on a pass the arms of a hairpin lay over each other. The evidence for two lanes (5,000 tiles all over
// the country, 2026-12-27): of the two-way trunk outside towns that has the tag 79 % has two lanes, and Mapillary's signs stand as near its middle where there is no tag (median 5.8 m) as
// where two are tagged (6.1 m). A one-way road without a tag and a town's streets stay as they are.
import { decodeRoads } from "./roads.js";
import { LANE_W, rowEdges } from "./space.js";

/** m of paving a lane takes, and m of paved shoulder, both sides together: an expressway (closed to motorbikes: flag 512), then classes 0, 1, 2 (a lane as everywhere, LANE_W, and BESIDE it 0.25 m more). Two lanes come to 11, 9, 8 and 8 m: illustrative, between
 *  what TCVN 4054:2005 has at the least for two lanes and the paved part of their shoulders: 11 m (grade III) and 8 m (IV) in plains and hills (table 6), 8 m (III) and 6.5 m (IV) in
 *  mountains (table 7). One figure for both: a tile's plan knows no slopes. */
const FAST = [3.75, 3.5], BESIDE = 0.25, SHOULDER = [2, 1, 1], MOST = 8;
export function outWidth(e) {
  if (e.width >= 3 && e.width <= 40) return e.width;
  const n = (e.oneway < 0 ? 0 : e.lanesF) + (e.oneway > 0 ? 0 : e.lanesB) || (e.oneway ? 0 : 2), [lane, side] = e.flags & 512 ? FAST : [LANE_W + BESIDE, SHOULDER[e.cls]];
  return n ? Math.min(n, MOST) * lane + side : 0;
}
/** Writes those widths into tile T (its `way`, and the ways of its road graph `core`, so that the drawing and the traffic agree), once; T without either stays as it is. */
export function trueWidths(T) {
  if (!T || T.wide || !T.way || !T.core?.ways) return T;
  T.wide = true; const E = decodeRoads(T.core).edges.filter((e) => e.cls <= 2), rows = T.roads.map((r, i) => /** @type {any} */ ([r, i])).filter(([r, i]) => r[0] <= 2 && T.way[i] >= 0 && T.way[i] & 1), at = rowEdges(rows.map(([r]) => r), E);
  if (!rows.length) return T; T.way = T.way.slice(); T.arm = []; const ways = T.core.ways.slice();
  for (const [r, i] of rows) {
    let e = at.get(r); // (its middle may lie past what the graph holds: then by any of its pieces; a road wholly in the tile's margin is not in the graph: two lanes, as most)
    if (!e) for (let k = 1; k + 3 < r.length && !e; k += 2) { const p = [r[0], r[k], r[k + 1], r[k + 2], r[k + 3]]; e = rowEdges([p], E).get(p); }
    if (e?.oneway) T.arm[i] = e.lanesF + e.lanesB || 2; // (its lanes: the other arm may take its shoulder, not them; world/streets.js)
    const w = outWidth(e || { cls: r[0], flags: 0, width: 0, oneway: 0, lanesF: 0, lanesB: 0 }); if (!w) continue; T.way[i] = (T.way[i] & 7) | (Math.round(w * 10) << 3);
    if (!e) continue; const n = T.core.edges[e.row][2], q = ways[n] = ways[n].slice(); q[9] = Math.round(w * 10); if (!e.oneway && !e.lanesF && !e.lanesB) q[3] = 2;
  }
  T.core = { ...T.core, ways }; return T;
}
