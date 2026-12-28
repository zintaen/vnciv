// How Mapillary's covers, basins and markings lie on the roads of the game's towns (data/raw/big/mapillary_surface, fetched by
// pipeline/build/mapillary_surface.py): counts, ages, the share on a carriageway, how far from the kerb, how far apart.
//   node tools/surface_measure.mjs
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { decodeRoads } from "../web/js/core/roads.js";
import { edgeWidth, segGrid } from "../web/js/core/space.js";
import { mPerDeg } from "../web/js/core/util.js";

const RAW = "data/raw/big/mapillary_surface/", towns = JSON.parse(readFileSync("web/data/game/manifest.json")).cities;
const all = readdirSync(RAW).filter((f) => f.startsWith("z14_")).flatMap((f) => JSON.parse(readFileSync(RAW + f)));
const kindOf = (v) => (v === "object--manhole" ? "cover" : v === "object--catch-basin" ? "basin" : /crosswalk/.test(v) ? "zebra" : /stop-line/.test(v) ? "stop" : /arrow/.test(v) ? "arrow" : null);
const q = (l, p) => (l.length ? l.sort((a, b) => a - b)[Math.floor((l.length - 1) * p)] : NaN), KINDS = ["cover", "basin", "zebra", "stop", "arrow"];
const sum = { n: {}, on: {}, near: {}, years: {}, kerb: { cover: [], basin: [] }, gap: { cover: [], basin: [] } }, rows = [];
for (const c of towns) {
  const f = `web/data/core/roads/${c.id}.json`; if (!existsSync(f)) continue;
  const doc = JSON.parse(readFileSync(f)), core = decodeRoads(doc), at = core.edges.filter((e) => e.cls <= 6 && !(e.flags & 16)), o = doc.origin || { lon: c.lon, lat: c.lat }, [kx, ky] = mPerDeg(o);
  const g = segGrid(at.map((e) => Object.assign([e.cls, ...e.pts], { e })), (r) => edgeWidth(r.e) / 2), n = {}, seen = {}, by = { cover: new Map(), basin: new Map() };
  for (const [v, lon, lat, , last] of all) {
    const k = kindOf(v), x = (lon - o.lon) * kx, y = (lat - o.lat) * ky; if (!k || Math.abs(x) > c.half_m || Math.abs(y) > c.half_m) continue;
    if ((seen[k] ||= []).some(([a, b]) => Math.hypot(a - x, b - y) < 1.5)) continue; seen[k].push([x, y]); // (one thing found twice)
    n[k] = (n[k] || 0) + 1; sum.n[k] = (sum.n[k] || 0) + 1; const yr = new Date(last || 0).getFullYear(); sum.years[yr] = (sum.years[yr] || 0) + 1;
    const r = g.nearest(x, y, 12); if (r && r.d <= r.hw) sum.on[k] = (sum.on[k] || 0) + 1; if (r && r.d <= r.hw + 1.5) sum.near[k] = (sum.near[k] || 0) + 1;
    if (by[k] && r && r.d <= r.hw + 1.5) { sum.kerb[k].push(r.hw - r.d); const e = r.row.e, i = (r.i - 1) / 2, s = e.cum[i] + r.t * (e.cum[i + 1] - e.cum[i]), side = k === "basin" ? Math.sign((x - r.row[r.i]) * (r.row[r.i + 3] - r.row[r.i + 1]) - (y - r.row[r.i + 1]) * (r.row[r.i + 2] - r.row[r.i])) : 0, key = `${e.id}/${side}`; (by[k].get(key) || by[k].set(key, []).get(key)).push(s); }
  }
  for (const k in by) for (const l of by[k].values()) { l.sort((a, b) => a - b); for (let i = 1; i < l.length; i++) sum.gap[k].push(l[i] - l[i - 1]); }
  rows.push([c.id, ...KINDS.map((k) => n[k] || 0)]);
}
console.log(["town", ...KINDS].join("\t")); for (const r of rows.sort((a, b) => b[1] + b[2] - a[1] - a[2])) console.log(r.join("\t"));
console.log("sum", sum.n, "on the carriageway", sum.on, "or within 1.5 m", sum.near, "last seen", sum.years);
for (const k of ["cover", "basin"]) console.log(k, "m in from the kerb, quartiles", [0.25, 0.5, 0.75].map((p) => +q(sum.kerb[k], p).toFixed(1)), "m to the next on one street", [0.25, 0.5, 0.75].map((p) => +q(sum.gap[k], p).toFixed(1)), "n", sum.gap[k].length);
