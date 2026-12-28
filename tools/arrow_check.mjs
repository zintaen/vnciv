#!/usr/bin/env node
// node tools/arrow_check.mjs [town …]: the lane arrows that photos show (web/data/game/road-surface) against the ways the traffic's
// road graph has on at the junction ahead: how many agree, how many point where no street goes, by kind.
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { decodeRoads, DRIVEN } from "../web/js/core/roads.js";
import { buildGraph, lanesOf, pointAt } from "../web/js/core/graph.js";
import { segGrid, edgeWidth } from "../web/js/core/space.js";
import { mPerDeg } from "../web/js/core/util.js";
import { turnName } from "../web/js/core/law.js";
import { seenMarks } from "../web/js/ext/game/world/lane_marks.js";
const W = new URL("../web/data/", import.meta.url).pathname, DIR = `${W}game/road-surface/`, P = [];
for (const f of readdirSync(DIR)) if (f.endsWith(".gz")) { const d = JSON.parse(gunzipSync(readFileSync(DIR + f))); for (const [k, x, y] of d.points) if (k > 3) P.push([k, d.at[0] + x * 1e-6, d.at[1] + y * 1e-6]); }
const WAYS = { straight: ["straight"], left: ["left"], right: ["right"], straight_left: ["straight", "left"], straight_right: ["straight", "right"], left_right: ["left", "right"], uturn: ["uturn"] };
for (const id of process.argv.length > 2 ? process.argv.slice(2) : ["hcm", "hn", "dn", "bien-hoa", "da-lat"]) {
  const doc = JSON.parse(readFileSync(`${W}core/roads/${id}.json`)), g = buildGraph([], { core: decodeRoads(doc, DRIVEN) }), O = doc.origin, [kx, ky] = mPerDeg(O);
  const rows = g.edges.map((e) => Object.assign([e.cls, ...e.pts], { w: edgeWidth(e), e })), grid = segGrid(rows, (r) => (r[0] <= 4 ? r.w / 2 : 0));
  const { arrows } = seenMarks(P.map(([k, a, b]) => [k, (a - O.lon) * kx, (b - O.lat) * ky]).filter((q) => Math.abs(q[1]) < 1500 && Math.abs(q[2]) < 1500), grid, (r) => [r.e.oneway < 0 ? lanesOf(r.e, -1) : r.e.oneway > 0 ? lanesOf(r.e, 1) : lanesOf(r.e, 1), r.e.oneway ? 0 : lanesOf(r.e, -1), r.e.oneway]);
  const n = { agree: 0, "no street that way": 0, "no junction ahead": 0 }, bad = {};
  for (const a of arrows) {
    const r = grid.nearest(a.x, a.y, 6)?.row; if (!r) continue; let e = r.e, h, far = 0;
    const p = pointAt(e, e.len / 2, 1); let dir = Math.cos(p[2]) * a.ux + Math.sin(p[2]) * a.uy > 0 ? 1 : -1, node = dir > 0 ? e.b : e.a;
    while (g.nodes[node].e.length === 2 && far < 200) { const f = g.edges[g.nodes[node].e.find((i) => i !== e.id)]; if (!f) break; dir = f.a === node ? 1 : -1; far += f.len; e = f; node = dir > 0 ? f.b : f.a; }
    if (g.nodes[node].e.length < 3) { n["no junction ahead"]++; continue; }
    h = pointAt(e, e.len, dir)[2]; const go = new Set(["uturn"]);
    for (const i of g.nodes[node].e) { const f = g.edges[i]; if (i === e.id) continue; for (const d of [1, -1]) if ((d > 0 ? f.a : f.b) === node && (!f.oneway || f.oneway === d)) { const q = pointAt(f, 0, d)[2] - h, t = Math.atan2(Math.sin(q), Math.cos(q)); go.add(turnName(t)); if (Math.abs(t) < 0.9) go.add("straight"); if (t > 0.3) go.add("left"); if (t < -0.3) go.add("right"); } }
    if (WAYS[a.kind].every((w) => go.has(w))) n.agree++; else { n["no street that way"]++; bad[a.kind] = (bad[a.kind] || 0) + 1; }
  }
  console.log(id, "arrows laid", arrows.length, n, "disagree by kind", bad);
}
