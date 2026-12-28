// node --experimental-strip-types web/js/ext/game/social/hub_sites.test.mjs — the places a player goes back to stand in a row of houses, face a street and leave alone what they must: every
// town, asked independently of the rule that chose them (hub_sites.js). Three towns; ALL=1: every one; ONLY=hue,hn; WAS=<another checkout's hubs3d.js>: its places too, for a before count.
import assert from "node:assert/strict";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as CT from "../cities.js";
import { heightAt, terrainOf } from "../logic.js";
import { cutScene, loadMeasured } from "../measured/frame.js";
import { fitStreets } from "../world/heights.js";
import { fitScene } from "../world/streets.js";
import { loadRoads } from "../../../core/roads.js";
import * as SG from "../../../core/signs.js";
import { createSpace, polyGrid, ringDist, SIDEWALK } from "../../../core/space.js";
import { hubSites, PLACES, toScene } from "./hub_sites.js";

const WEB = fileURLToPath(new URL("../../../../", import.meta.url)), gm = JSON.parse(readFileSync(WEB + "data/game/manifest.json")), built = existsSync(WEB + gm.archive.dev_url), ONLY = process.env.ONLY?.split(",") || (process.env.ALL ? null : ["hcm", "hn", "dn"]);
const fetch = async (u, o = {}) => {
  const p = WEB + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); if (!existsSync(p)) return new Response("no", { status: 404 }); if (!m) return new Response(readFileSync(p));
  const b = Buffer.alloc(+m[2] - +m[1] + 1), fd = openSync(p), n = readSync(fd, b, 0, b.length, +m[1]); closeSync(fd); return new Response(b.subarray(0, n), { status: 206 });
}, web = { base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch }; CT.configure(web); globalThis.fetch = fetch; SG.configure(web);
const old = process.env.WAS ? await import(pathToFileURL(process.env.WAS)) : null, run = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } };

const size = (r) => { let a = 0; for (let i = 2, j = r.length - 2; i + 1 < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a / 2); };
/** What is wrong with a place at h in the town as it is mapped (its houses before any gave way). */
function faults(C, sp, id, h, g) {
  const { plot: [x0, z0, x1, z1] } = PLACES[id], out = new Set(), kept = polyGrid(C.kept?.rings || []), parks = polyGrid(C.parks || []); let on = 0, all = 0, lo = Infinity, hi = -Infinity;
  for (let lx = x0 + 0.05; lx <= x1; lx += 0.98) for (let lz = z0 + 0.05; lz <= z1; lz += 0.98) {
    const { x, y } = toScene(h, lx, lz), r = sp.road.nearest(x, y, 8), k = sp.buildings.inside(x, y), b = k >= 0; if (b && size(sp.buildings.rings[k]) > 400) out.add("in a large building"); lo = Math.min(lo, g(x, y)); hi = Math.max(hi, g(x, y));
    if (sp.wet(x, y)) out.add("water"); if (parks.inside(x, y) >= 0 || sp.walkway.clear(x, y) < 0) out.add("park or square"); if (sp.rail(x, y) < 1) out.add("railway");
    if (r && r.d - r.hw < 0) out.add("carriageway"); else if (r && r.d - r.hw < Math.min(1, SIDEWALK(r.row[0]) / 2, r.row.walk ?? 9)) out.add("pavement");
    if (lz <= 0) { all++; if (b) on++; }
  }
  if (hi - lo > 1.1) out.add("slope");
  if (kept.touch(h.x, h.y, 10) || (C.landmarks || []).some((l) => Math.hypot(l.x - h.x, l.y - h.y) < 30)) out.add("at a heritage or state building");
  for (const l of [...(C.landmarks || []), ...(C.markets || [])]) { const k = sp.buildings.inside(l.x, l.y); if (k >= 0 && ringDist(sp.buildings.rings[k], h.x, h.y, 2) < 25) out.add("beside a landmark or a market"); }
  const side = [x0, x1].filter((lx) => [0.5, 1.5, 2.5, 3.2].some((d) => [-0.5, -2, -4].some((lz) => { const p = toScene(h, lx + Math.sign(lx) * d, lz); return sp.buildings.inside(p.x, p.y) >= 0; }))).length;
  if (on < 0.45 * all && !side) out.add("in no row of houses");
  let sees = false; for (let lz = z1; lz < z1 + 9 && !sees; lz += 0.5) { const p = toScene(h, 0, lz); if (sp.buildings.inside(p.x, p.y) >= 0 && lz > z1 + 0.6) break; sees = sp.clear(p.x, p.y) < 0; } if (!sees) out.add("faces no street");
  return [...out];
}
let towns = 0, ms = 0, worst = 0; const N = { before: {}, after: {} }, T = { before: [0, 0], after: [0, 0] }, rows = [0, 0, 0], missing = [], real = {};
for (const c of gm.cities) {
  if ((ONLY && !ONLY.includes(c.id)) || (!built && !c.fallback) || c.kind === "island") continue;
  const C00 = await CT.loadCity(c.id, { prefer: built ? "archive" : "json" }), coreRoads = await loadRoads(c.id, { base: `${web.base}data/core/roads/`, fetch });
  const C0 = cutScene({ ...C00, coreRoads }, await loadMeasured(c, `${web.base}data/game/measured/`)), C = { ...C0, ...fitScene(C0) }, sp = createSpace(C, { roads: C.roads }), rel = await CT.loadRelief(c.id), t = terrainOf(C, rel && run(fitStreets(rel, C00.roads))), g = t.hasRelief ? (x, y) => heightAt(t.ter, C.half_m, x, y) - t.base : () => 0; towns++;
  if (process.env.NOMAP) delete C.services; const t0 = performance.now(), S = hubSites(C, sp, { ground: g }), dt = performance.now() - t0; ms += dt; worst = Math.max(worst, dt);
  const say = (when, H) => { for (const id of Object.keys(PLACES)) { const h = H[id]; if (!h) { missing.push(`${c.id} ${id}`); continue; } const f = faults(C, sp, id, h, g); T[when][0]++; if (f.length) T[when][1]++; for (const k of f) N[when][k] = (N[when][k] || 0) + 1; if (f.length && when === "after") console.log("  bad", c.id, id, h.x.toFixed(0), h.y.toFixed(0), f.join(", ")); } };
  if (old) say("before", old.resolveCityHubs({ C, px: 0, py: 0, world: { block: { hit: sp.hit }, space: sp, surface: g, park: (x, y) => (polyGrid(C.parks || []).inside(x, y) >= 0 ? 0 : -Infinity) } }));
  say("after", S.hubs); for (const [id, h] of Object.entries(S.hubs)) { rows[h.row]++; if (h.near) real[id] = (real[id] || 0) + 1; }
  // the houses gave them their ground, and nothing else is gone
  const B = [...S.buildings, ...S.buildings_ms], all = polyGrid(B, 2); assert.ok(B.length >= C.buildings.length + C.buildings_ms.length - 60, `${c.id}: houses lost`);
  for (const [id, h] of Object.entries(S.hubs)) { const [x0, z0, x1, z1] = PLACES[id].plot; for (let lx = x0 + 0.2; lx < x1; lx += 0.7) for (let lz = z0 + 0.2; lz < z1; lz += 0.7) { const p = toScene(h, lx, lz), k = all.inside(p.x, p.y); assert.ok(k < 0 || ringDist(B[k], p.x, p.y, 2) < 0.1, `${c.id}: a house stands in ${id}`); } }
  const L = Object.values(S.hubs); for (const a of L) for (const b of L) assert.ok(a === b || Math.hypot(a.x - b.x, a.y - b.y) >= 18, `${c.id}: two in one place`);
}
if (old) console.log(`before: ${T.before[1]} of ${T.before[0]} places bad`, JSON.stringify(N.before));
console.log(`after: ${T.after[1]} of ${T.after[0]} places bad in ${towns} towns`, JSON.stringify(N.after), `; houses on both sides ${rows[2]}, one side or in their place ${rows[1]}; beside a real one`, JSON.stringify(real), "; none:", missing.join(", ") || "-", `; ${(ms / towns).toFixed(0)} ms a town, most ${worst.toFixed(0)}`);
assert.equal(T.after[1], 0, "a badly placed one"); if (!ONLY || !built) assert.equal(missing.length, 0, "a town without one");
console.log("ok hub sites");
// plinths: level, as high as the highest ground under the place, its floors over it, nothing beside it; and every vehicle that waits there stands on one height with all its wheels
{
  const { plinths, PLACES, toScene } = await import("./hub_sites.js"), { readFileSync } = await import("node:fs"), kit = JSON.parse(readFileSync(new URL("../../../../assets/game/kit.json", import.meta.url))).assets;
  const slope = (x, y) => 5 + 0.05 * x - 0.03 * y;
  for (const [id, P] of Object.entries(PLACES)) {
    const h = { x: 40, y: -20, yaw: 0.7 }, at = plinths({ [id]: h }, slope), on = (lx, lz) => { const p = toScene(h, lx, lz); return at(p.x, p.y); }, [x0, z0, x1, z1] = P.plot;
    for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) { const lx = x0 + 0.01 + ((x1 - x0 - 0.02) * i) / 10, lz = z0 + 0.01 + ((z1 - z0 - 0.02) * j) / 10, p = toScene(h, lx, lz); assert.ok(on(lx, lz) >= slope(p.x, p.y) - 1e-9 && on(lx, lz) - h.z <= 0.0501, `${id}: the ground comes through`); }
    assert.equal(on(x1 + 0.2, 0), null); assert.equal(on(0, z1 + 0.2), null);
    for (const [v, x, z, yaw] of kit[P.asset].service?.ride || []) { const L = v.startsWith("trike") ? [1.05, 0.5] : [0.75, 0.05], H = new Set(); for (const a of [-1, 0, 1]) for (const b of [-1, 1]) H.add(on(x + Math.sin(yaw) * L[0] * a + Math.cos(yaw) * L[1] * b, z + Math.cos(yaw) * L[0] * a - Math.sin(yaw) * L[1] * b)); assert.equal(H.size, 1, `${id}: ${v} stands half on a step`); }
  }
}
