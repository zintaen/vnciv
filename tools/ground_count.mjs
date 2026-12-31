// node tools/ground_count.mjs [--part i/n] [--take k] (--tiles x/y,… | --list FILE) [--out FILE]: how far the open country's things stand off the ground as it is DRAWN.
// Every 6.4 km square is built by the game's own parts (country.js buildTile, systems/tile-trees, -houses, -hills, countrylife.js); each foot is held against
// the triangles of the mesh itself, not against a height function: that is what is on trial. One line of JSON a square; the sum last.
//   tree / house / wood (every trunk of the canopy near by) / life (kit models: stands, crops, beasts, village things) / line (roads and waters, between their points)
//   n: how many; hang, sunk: over LIMIT m above, under the ground; worst: the farthest of each
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Matrix4 } from "../web/js/vendor/three/three.module.js";
import * as K from "../web/js/ext/game/country.js";
import * as CL from "../web/js/ext/game/countrylife.js";
import * as SH from "../web/js/ext/game/shore.js";
import { loadCatalog, loadDomain } from "../web/js/core/entities.js";
import { registered } from "../web/js/ext/game/registry.js";
import "../web/js/ext/game/systems/tile-trees.js";
import "../web/js/ext/game/systems/tile-houses.js";
import "../web/js/ext/game/systems/tile-hills.js";

export const LIMIT = 0.3;
// how far the trunks of a model reach from its middle, m (read from the models themselves, 29 Dec 2026: the points within 0.15 m of the lowest)
const FEET = { tree_bang: 0.44, tree_sao: 0.36, tree_dau: 1.33, palm_coconut: 0.34, palm_royal: 0.3, bamboo_clump: 1, tree_phuong: 0.5, tree_sau: 0.42, tree_me: 0.6, palm_areca: 0.09, tree_thong: 0.55, tree_keo: 0.15, tree_bach_dan: 0.32, tree_gao: 1.88, tree_su: 0.24, tree_bang_lang: 0.34, tree_ban: 0.26,
  tree_tram: 0.16, tree_dipterocarp: 0.39, tree_evergreen_tall: 2.63, forest_evergreen: 6.05, forest_pine: 5.72, forest_tram: 6.08, forest_dipterocarp: 5.76, bamboo_grove: 6.38, plantation_acacia: 6.58, cay_da: 5.56, banyan_landmark: 3.99, blossom_tree: 0.24, cay_quat: 0.26, cay_dao: 0.18 };
const WEB = new URL("../web/", import.meta.url), M = K.M_PER_UNIT, arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const env = { base: "http://127.0.0.1/", host: "", search: "", fetch: async (u, o) => { const q = new URL(u); return q.hostname !== "127.0.0.1" ? fetch(u, o) : existsSync(new URL(q.pathname.slice(1), WEB)) ? new Response(readFileSync(new URL(q.pathname.slice(1), WEB))) : new Response(null, { status: 404 }); } };

/** The ground of a built tile as its triangles lie: (x east, y north) in the tile's own metres → m, NaN off it. */
export function meshGround({ positions: P, indices: I }, side) {
  const N = 256, cell = side / N, at = Array.from({ length: N * N }, () => []), c = (v) => Math.max(0, Math.min(N - 1, Math.floor(v / cell)));
  for (let q = 0; q < I.length; q += 3) {
    const [a, b, d] = [3 * I[q], 3 * I[q + 1], 3 * I[q + 2]], x = [P[a], P[b], P[d]], y = [-P[a + 1], -P[b + 1], -P[d + 1]]; if (Math.abs((x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0])) < 1e-6) continue; // (the skirt)
    for (let j = c(Math.min(...y) + 1e-3); j <= c(Math.max(...y) - 1e-3); j++) for (let i = c(Math.min(...x) + 1e-3); i <= c(Math.max(...x) - 1e-3); i++) at[j * N + i].push(q);
  }
  return (x, y) => {
    for (const q of at[c(-y) * N + c(x)]) { const [a, b, d] = [3 * I[q], 3 * I[q + 1], 3 * I[q + 2]], D = (P[b] - P[a]) * (P[d + 1] - P[a + 1]) - (P[d] - P[a]) * (P[b + 1] - P[a + 1]), u = ((x - P[a]) * (P[d + 1] - P[a + 1]) - (P[d] - P[a]) * (y - P[a + 1])) / D, v = ((P[b] - P[a]) * (y - P[a + 1]) - (x - P[a]) * (P[b + 1] - P[a + 1])) / D;
      if (u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001) return P[a + 2] + (P[b + 2] - P[a + 2]) * u + (P[d + 2] - P[a + 2]) * v; }
    return NaN;
  };
}
/** The middles of the trunks of a clump of crowns: what of it reaches lowest (tile-hills.js leafy: each trunk a square of points 1.5 m under its foot). */
function trunksOf(geo) { const p = geo.attributes.position, L = []; let lo = Infinity; for (let i = 0; i < p.count; i++) lo = Math.min(lo, p.getY(i)); for (let i = 0; i < p.count; i++) if (p.getY(i) < lo + 1e-3) { const x = p.getX(i), z = p.getZ(i), t = L.find((q) => Math.hypot(q[0] / q[2] - x, q[1] / q[2] - z) < 1); if (t) { t[0] += x; t[1] += z; t[2]++; } else L.push([x, z, 1]); } return { lo, at: L.map((q) => [q[0] / q[2], q[1] / q[2]]) }; }

const PARTS = () => registered("tile").filter((q) => ["trees", "houses", "hills"].includes(q.id));
let ST = null, ENV = null;
async function setup() {
  const cat = { base: "data/catalog/", fetch: (u) => env.fetch(env.base + u) }; await loadCatalog(cat); for (const d of ["building", "structure", "vehicle", "animal", "flora", "person", "prop", "vessel"]) await loadDomain(d, cat);
  const J = (p) => JSON.parse(readFileSync(new URL(p, WEB))), spawn = J("data/catalog/spawn.json"); ENV = CL.makeEnv({ rules: spawn.country, vehmix: J("data/vehmix.json"), flows: J("data/flows.json"), living: J("data/living.json"), kit: J("assets/game/kit.json") });
  ST = { keep: new Set(), gone() {} }; for (const s of PARTS()) s.init?.(ST);
}

export async function count(x, y) {
  if (!ST) await setup(); let t = await K.getTile(9, x, y); if (!t) return null; const f = await K.fineHeights(x, y).catch(() => null); if (f) t = K.withFine(t, f, Math.min(f.F, 256)); if (t.cls.includes(0)) await SH.load(t).catch(() => {}); // (stream.js: 25 m cells)
  const s = t.side, side = s * M, b = K.buildTile(t, { x: x * s, y: y * s }), top = meshGround(b.mesh, side), dry = (X, Y) => { if (!t.shore) return true; const q = SH.shoreAt(t.shore, X / side, -Y / side); return !q.river && q.d > (q.sand > 0.5 ? 22 : 4 + 8 * q.rock); }, kids = [], out = { t: `${x}/${y}`, fine: !!f };
  const tile = { t, b, g: { add: (...m) => kids.push(...m) }, x0: x * s, y0: y * s, side: s, open: () => true, dry, opts: { trees: true }, wild: "#526449", woods: null, mats: [], life: null };
  const put = (kind, X, Y, hang, sunk) => { const o = (out[kind] ||= { n: 0, hang: 0, sunk: 0, over: 0, under: 0 }); o.n++; if (hang > LIMIT) o.hang++; if (sunk > LIMIT) o.sunk++; if (hang > o.over) { o.over = +hang.toFixed(2); o.at = [Math.round(X), Math.round(Y)]; } if (sunk > o.under) { o.under = +sunk.toFixed(2); o.deep = [Math.round(X), Math.round(Y)]; } };
  const m = new Matrix4(), base = new Matrix4(), each = (im, fn) => { let q = im; base.identity(); while (q) { q.updateMatrix(); base.premultiply(q.matrix); q = q.parent; } for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); fn(m.premultiply(base).elements); } };
  for (const sys of PARTS()) { const it = sys.build(tile, ST); if (it?.next) for (const _ of it); }
  const clumps = new Map(ST.wood[0].map((q) => [q, trunksOf(q)])); let far = 0;
  for (const k of kids) k.traverse((im) => { if (!im.isInstancedMesh) return; const geo = im.geometry;
    if (geo === ST.treeG) each(im, (e) => { const g = top(e[12], -e[14]); if (g === g) put("tree", e[12], -e[14], e[13] - g, g - e[13]); });
    else if (geo === ST.houseG) { geo.computeBoundingBox(); const lo = geo.boundingBox.min.y; each(im, (e) => { let hang = -Infinity, sunk = Infinity; for (const [u, v] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [0, 0]]) { const X = e[12] + e[0] * u + e[8] * v, Y = -(e[14] + e[2] * u + e[10] * v), g = top(X, Y); if (g !== g) continue; hang = Math.max(hang, e[13] + lo * e[5] - g); sunk = Math.min(sunk, g - e[13]); } if (hang > -1e9) put("house", e[12], -e[14], hang, sunk); }); }
    else if (clumps.has(geo)) { const { lo, at } = clumps.get(geo); each(im, (e) => { for (const [u, v] of at) { const X = e[12] + e[0] * u + e[8] * v, Y = -(e[14] + e[2] * u + e[10] * v), z = e[13] + e[1] * u + e[9] * v, g = top(X, Y); if (g === g) put("wood", X, Y, z + lo * e[5] - g, g - z); } }); } // (hang: the trunk's cut end; sunk: how deep its foot lies, so much shorter the tree)
    else if (geo === ST.wood[2][0]) far += im.count; });
  for (const l of b.lines) for (let i = 0; i + 5 < l.pts.length; i += 3) { const L = Math.hypot(l.pts[i + 3] - l.pts[i], l.pts[i + 4] - l.pts[i + 1]), n = Math.max(1, Math.round(L / 5)); for (let k = 0; k < n; k++) { const u = (k + 0.5) / n, X = l.pts[i] + (l.pts[i + 3] - l.pts[i]) * u, Y = l.pts[i + 1] + (l.pts[i + 4] - l.pts[i + 1]) * u, g = Math.max(0, top(X, Y)) /* (over the sea's bed a line lies on the sea) */; if (g === g) put(l.kind === 1 || l.kind === 2 ? "road5m" : "water5m", X, Y, l.pts[i + 2] + (l.pts[i + 5] - l.pts[i + 2]) * u - g - 0.6, g - l.pts[i + 2] - (l.pts[i + 5] - l.pts[i + 2]) * u); } }
  for (const it of CL.planTile(t, ENV, { ms: Date.parse("2026-12-15T02:00:00Z"), near: [(x + 0.5) * s, (y + 0.5) * s], radius: side }).items) { if (it.cat !== "land" || (/^(flora|animal)\./.test(it.id) && !dry(it.x, -it.y))) continue;
    const [gx, gy] = it.lean || [0, 0], R = FEET[it.model] ? FEET[it.model] * it.s[0] : 0.9 * it.r, g0 = top(it.x, -it.y); if (g0 !== g0) continue; let hang = it.z - g0; for (let k = 0; k < 8; k++) { const u = R * Math.cos(k * Math.PI / 4), v = R * Math.sin(k * Math.PI / 4), g = top(it.x + u, -it.y - v); if (g === g) hang = Math.max(hang, it.z + gx * u + gy * v - g); }
    put(`life.${it.id.split(".").slice(0, 2).join(".")}`, it.x, -it.y, hang, g0 - it.z); }
  out.wood && (out.wood.far = far); for (const im of kids) im.traverse((q) => q.dispose?.()); for (const q of tile.mats) q.dispose(); return out;
}

if (process.argv[1]?.endsWith("ground_count.mjs")) {
  K.configure(env); const [part, of] = arg("part", "0/1").split("/").map(Number), list = (arg("tiles") ? arg("tiles").split(",") : JSON.parse(readFileSync(arg("list")))).map((q) => q.split("/").map(Number)); // (--list: a JSON file of "x/y"; every one: pmtiles_list.mjs)
  const mine = list.filter((_, i) => i % of === part).slice(0, +arg("take", 1e9)), rows = [], sum = {}; let fail = 0;
  for (const [x, y] of mine) { const t0 = performance.now(); try { const r = await count(x, y); if (r) rows.push({ ...r, ms: Math.round(performance.now() - t0) }); } catch (e) { fail++; rows.push({ t: `${x}/${y}`, error: String(e.stack || e).slice(0, 300) }); } }
  for (const r of rows) for (const [k, v] of Object.entries(r)) if (v?.n) { const o = (sum[k] ||= { n: 0, hang: 0, sunk: 0, over: 0, under: 0 }); for (const q of ["n", "hang", "sunk"]) o[q] += v[q]; o.over = Math.max(o.over, v.over); o.under = Math.max(o.under, v.under); }
  if (arg("out")) writeFileSync(arg("out"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n"); console.log(JSON.stringify({ squares: rows.length, of: mine.length, fail, sum, first: rows.find((r) => r.error)?.error }));
}
