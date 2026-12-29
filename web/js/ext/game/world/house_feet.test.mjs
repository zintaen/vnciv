// node web/js/ext/game/world/house_feet.test.mjs — no house hangs in the air: at every corner of every house's outline, and each 3 m along its walls, the drawn wall
// reaches down to the drawn open land (world/carved.js: the carved mesh, else the plane 0.3 m down), which is the lowest ground beside a house: a pavement, a street or
// a lawn lies higher and only covers more of the wall. ONLY=hcm,hue: some squares; WHY=1: the places. The street tiles' houses: the same builder (detail/worker.js) on the country's 100 m triangles.
import assert from "node:assert/strict";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as CT from "../cities.js";
import { buildings } from "../geom.js";
import { heightAt, lookKey, lookTags, terrainOf } from "../logic.js";
import { buildBuildings } from "../detail/worker.js";
import { carvedOf } from "./carved.js";
import { all as whole } from "./terrain_mesh.js";
import { fitScene } from "./streets.js";
import { fitStreets } from "./heights.js";
import { dryGround, waterLevels } from "./terrain_mesh.js";
import { createSpace } from "../../../core/space.js";


/** What of these walls hangs: rows [h, flags?, x, y, …], b their mesh (float positions x, up, −y), land(x, y) the drawn ground. */
export function hanging(row, pos, land, step = 3) {
  if (row.posts) { let l = Infinity; for (let i = 1; i < pos.length; i += 3) l = Math.min(l, pos[i]); return Array.from({ length: (row.length - 2) >> 1 }, (_, i) => ({ x: row[2 + 2 * i], y: row[3 + 2 * i], corner: true, posts: true })).map((o) => ({ ...o, gap: l - land(o.x, o.y) })).filter((o) => o.gap > 0.005); } // (on posts over the water: these reach down, the floor stands clear)
  const out = [], m = (row.length - 2) >> 1, low = (x, y) => { let l = Infinity; for (let i = 0; i < pos.length; i += 3) if (Math.abs(pos[i] - x) < 0.03 && Math.abs(pos[i + 2] + y) < 0.03) l = Math.min(l, pos[i + 1]); return l; };
  const L = Array.from({ length: m }, (_, i) => low(row[2 + 2 * i], row[3 + 2 * i]));
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m, ax = row[2 + 2 * i], ay = row[3 + 2 * i], bx = row[2 + 2 * j], by = row[3 + 2 * j], n = Math.ceil(Math.hypot(bx - ax, by - ay) / step);
    if (L[i] === Infinity) { out.push({ x: ax, y: ay, gap: NaN, corner: true }); continue; }
    for (let k = 0; k < Math.max(1, n); k++) { const t = k / n || 0, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, gap = (L[j] === Infinity ? L[i] : L[i] + (L[j] - L[i]) * t) - land(x, y); if (gap > 0.005) out.push({ x, y, gap, corner: !k }); }
  }
  return out;
}

const WEB = fileURLToPath(new URL("../../../../", import.meta.url)), gm = JSON.parse(readFileSync(`${WEB}data/game/manifest.json`)), built = existsSync(WEB + gm.archive.dev_url), ONLY = process.env.ONLY?.split(",");
CT.configure({ base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch: async (u, o = {}) => {
  const p = WEB + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); if (!existsSync(p)) return new Response("no", { status: 404 }); if (!m) return new Response(readFileSync(p));
  const b = Buffer.alloc(+m[2] - +m[1] + 1), fd = openSync(p), n = readSync(fd, b, 0, b.length, +m[1]); closeSync(fd); return new Response(b.subarray(0, n), { status: 206 });
} });
const all = { squares: 0, houses: 0, corners: 0, corner: 0, along: 0, none: 0, worst: 0 }, tiles = { ...all };
const add = (q, row, pos, land, name, step) => {
  q.houses++; q.corners += (row.length - 2) >> 1;
  for (const o of hanging(row, pos, land, step)) { if (Number.isNaN(o.gap)) { q.none++; continue; } q[o.corner ? "corner" : "along"]++; if (process.env.WHY && (o.gap > q.worst || q.corner % 50 === 1)) console.log("  ", name, o.posts ? "post" : o.corner ? "corner" : "wall", o.x.toFixed(1), o.y.toFixed(1), "in the air by", o.gap.toFixed(2)); q.worst = Math.max(q.worst, o.gap); }
};
const done = (g) => { for (;;) { const r = g.next(); if (r.done) return r.value; } };
for (const c of gm.cities) {
  if ((ONLY && !ONLY.includes(c.id)) || (!built && !c.fallback)) continue;
  const C0 = await CT.loadCity(c.id, { prefer: built ? "archive" : "json" }), C = { ...C0, ...fitScene(C0) }, T = terrainOf(C, done(fitStreets(await CT.loadRelief(c.id), C0.roads))), half = C.half_m;
  const raw = T.hasRelief ? (x, y) => heightAt(T.ter, half, x, y) - T.base : () => 0, lakes = T.hasRelief && C.water?.length ? waterLevels(C.water, C.rivers, raw) : null, g = lakes ? dryGround(raw, lakes) : raw;
  const plane = T.hasRelief ? whole(carvedOf({ C, half, relief: T.relief, ground0: g, lakes, sp: createSpace(C, { roads: C.roads }) })).heightAt : null;
  const land = plane || (() => -0.3); // (a bank and the bed under the water too: whatever is drawn)
  const tags = lookTags(C.look), q = { houses: 0, corners: 0, corner: 0, along: 0, none: 0, worst: 0 };
  for (const row of [...(C.buildings || []), ...(C.buildings_ms || [])]) { if (row.length < 8 || tags?.get(lookKey(row))?.min) continue; const b = buildings([row], g, { tags, detail: true, slopedGround: T.hasRelief, land: plane && land }); if (b.index.length) add(q, row, b.position, land, c.id); }
  // the street tiles' builder on the same relief as the tiles have it, 100 m triangles: with the grid, and (beside a square or a measured street) with each house's middle and corners
  if (T.hasRelief) {
    const H = 1000, N = 20, P1 = N + 1, hv = new Float64Array(P1 * P1); for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) hv[j * P1 + i] = raw(i * 100 - H, H - j * 100);
    const at = (x, y) => { const fi = Math.min(Math.max((x + H) / 100, 0), N - 1e-9), fj = Math.min(Math.max((H - y) / 100, 0), N - 1e-9), i = Math.floor(fi), j = Math.floor(fj), u = fi - i, w = fj - j, k = j * P1 + i; return u + w <= 1 ? hv[k] + u * (hv[k + 1] - hv[k]) + w * (hv[k + P1] - hv[k]) : hv[k + P1 + 1] + (1 - u) * (hv[k + P1] - hv[k + P1 + 1]) + (1 - w) * (hv[k + 1] - hv[k + P1 + 1]); };
    const rows = (C.buildings || []).filter((r) => r.length >= 8 && !tags?.get(lookKey(r))?.min && r.slice(2).every((v) => Math.abs(v) < H)).slice(0, 400), roads = C.roads.slice(0, 1), z = { houses: 0, corners: 0, corner: 0, along: 0, none: 0, worst: 0 };
    for (const r of rows) for (const two of [0, 1]) {
      const n = (r.length - 2) >> 1, c2 = Array.from({ length: n }, (_, i) => [r[2 + 2 * i], r[3 + 2 * i]]), mid = [0, 1].map((a) => c2.reduce((s, p) => s + p[a], 0) / n);
      const b = buildBuildings({ rows: [r], roads, look: C.look, ...(two ? { rowGround: Float32Array.of(at(...mid)), cornerGround: Float32Array.from(c2, (p) => at(...p)) } : { hv, H, N }) });
      if (b) add(z, r, b.position, at, c.id + " tile", two ? 1e9 : 3);
    }
    tiles.squares++; for (const k in z) tiles[k] = k === "worst" ? Math.max(tiles[k], z[k]) : tiles[k] + z[k]; if (ONLY || z.corner || z.along || z.none) console.log(c.id, "tile", JSON.stringify(z));
  }
  for (const k in q) all[k] = k === "worst" ? Math.max(all[k], q[k]) : all[k] + q[k]; all.squares++;
  if (ONLY || q.corner || q.along || q.none) console.log(c.id, JSON.stringify(q));
}
console.log("squares", JSON.stringify(all)); console.log("tiles", JSON.stringify(tiles));
assert.ok(all.corners > 1000); assert.equal(all.corner + all.along + all.none, 0, "a house hangs in the air"); assert.equal(tiles.corner + tiles.along + tiles.none, 0, "a street tile's house hangs in the air");
console.log("ok house feet");
