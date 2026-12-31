// node web/js/ext/game/world/water_bed.test.mjs — in every square, wherever the game says "water", the ground it gives lies under the surface (terrain_mesh.js waterIn,
// on the ground as systems/ground.js carves it). At Da Lat's lake the ground stood up to 3 m over the water: a body is level, its shore is not. ALL=1 prints each.
import { fitStreets } from "./heights.js";
import assert from "node:assert/strict";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as CT from "../cities.js";
import { heightAt, terrainOf } from "../logic.js";
import { createSpace } from "../../../core/space.js";
import { buildCarvedGround } from "./carved.js";
import { dryGround, waterIn, waterLevels } from "./terrain_mesh.js";
const done = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } };

const WEB = fileURLToPath(new URL("../../../../", import.meta.url)), gm = JSON.parse(readFileSync(`${WEB}data/game/manifest.json`)), built = existsSync(WEB + gm.archive.dev_url);
CT.configure({ base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch: async (u, o = {}) => {
  const p = WEB + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); if (!existsSync(p)) return new Response("no", { status: 404 }); if (!m) return new Response(readFileSync(p));
  const b = Buffer.alloc(+m[2] - +m[1] + 1), fd = openSync(p), n = readSync(fd, b, 0, b.length, +m[1]); closeSync(fd); return new Response(b.subarray(0, n), { status: 206 });
} });
let edge = 0, off = 0, far = 0, n = 0, before = 0, bad = 0, slope = 0, towns = 0, worst = 0, slow = 0;
for (const c of gm.cities) {
  if (!built && !c.fallback) continue; // (the archive is not in git: the big cities' own files then)
  const C = await CT.loadCity(c.id, { prefer: built ? "archive" : "json" }), T = terrainOf(C, done(fitStreets(await CT.loadRelief(c.id), C.roads))), half = C.half_m, sea = C.base === "sea"; if (sea || !C.water?.length) continue; towns++;
  const raw = T.hasRelief ? (x, y) => heightAt(T.ter, half, x, y) - T.base : () => 0, lakes = T.hasRelief ? waterLevels(C.water, C.rivers, raw) : null, ground0 = lakes ? dryGround(raw, lakes) : raw, sp = createSpace(C, { roads: C.roads });
  const natural = (x, y) => sp.road.clear(x, y, 8) > 5 && sp.walkway.clear(x, y, 8) > 5 && sp.rail(x, y) > 5 && !sp.buildings.touch(x, y, 5), roadD = (x, y) => sp.road.clear(x, y, 12);
  const g = T.hasRelief ? buildCarvedGround(C, half, half * 2 + 1200, T.relief, ground0, true, true, lakes, natural) : { heightAt: () => -0.04 };
  const { lake, bed } = waterIn({ half, wet: sp.wet, roadD, paved: (x, y) => sp.road.clear(x, y, 6) < 4, sp, land: C.holes ? null : C.land, lakes, ground0, plane: g.heightAt, bankAt: g.bankAt }); let was = 0, now = 0, k = 0, most = 0;
  const at = (x, y) => {
    const z = lake(x, y); if (z == null) { const b = T.hasRelief ? bed(x, y) : null; if (b != null) slope++; return; }
    const over = (T.hasRelief ? bed(x, y) ?? -Infinity : -0.04) - z; k++; was += ground0(x, y) > z; if (over > 0) { now++; most = Math.max(most, over); }
  };
  // and there one stands on what is drawn, not in it or over it: the bed, the bank or the land (world.js surface; away from streets and walkers' lanes)
  const feet = (x, y) => { if (!T.hasRelief || Math.max(Math.abs(x), Math.abs(y)) > half - 1 || sp.road.clear(x, y, 6) < 4 || sp.walkway.clear(x, y, 2) < 1) return; const p = g.heightAt(x, y), h = ground0(x, y), d = Math.abs((bed(x, y) ?? (p - h > -1.5 ? p : h - 0.3)) - Math.max(p, g.bankAt?.(x, y) ?? -Infinity)); edge++; if (d > 0.02) { off++; far = Math.max(far, d); if (process.env.WHY && off % 50 === 1) console.log(c.id, x.toFixed(1), y.toFixed(1), "off", d.toFixed(2), "bed", bed(x, y), "plane", p.toFixed(2), "ground", h.toFixed(2), "bank", g.bankAt?.(x, y)); } };
  for (let x = -half + 7; x < half; x += 13) for (let y = -half + 7; y < half; y += 13) at(x, y);
  for (const r of C.water) for (let i = 0; i + 3 < r.length; i += 2) { const L = Math.hypot(r[i + 2] - r[i], r[i + 3] - r[i + 1]) || 1; for (const d of [-9, -6, -3, -1, 1, 3, 6, 9]) { const x = (r[i] + r[i + 2]) / 2 - ((r[i + 3] - r[i + 1]) / L) * d, y = (r[i + 1] + r[i + 3]) / 2 + ((r[i + 2] - r[i]) / L) * d; at(x, y); feet(x, y); } } // (along the shores)
  const t = performance.now(); if (T.hasRelief) for (let i = 0; i < 20000; i++) bed(((i * 0.61803) % 1 - 0.5) * 2 * half, ((i * 0.75488) % 1 - 0.5) * 2 * half); slow = Math.max(slow, (performance.now() - t) / 20);
  n += k; before += was; bad += now; worst = Math.max(worst, most); if (process.env.ALL) console.log(c.id, "water asked at", k, "ground over it before", was, "now", now, +most.toFixed(2));
}
console.log(towns, "squares with water, asked at", n, "places of it, the ground over the surface before", before, "now", bad, "; on banks", slope, "; us a question, the slowest square", slow.toFixed(1));
console.log("feet within 10 m of the water: asked", edge, "places, over 2 cm off what is drawn", off, "by up to", far.toFixed(2));
assert.ok(n > 1000); assert.equal(off, 0, `feet off the drawn shore at ${off} places`); assert.equal(bad, 0, `ground over the water it lies under, by ${worst.toFixed(2)} m`);
{ // round an island all is sea, also where the island has a pond of its own (Trường Sa: with it nobody swam in the sea)
  const q = { half: 100, wet: () => true, roadD: () => 12, sp: { rivers: { clear: () => 1 }, walkway: { clear: () => 5 } }, lakes: { at: () => null }, ground0: () => 0, plane: () => -Infinity };
  assert.equal(waterIn({ ...q, sea: true }).lake(10, 10), 0.12); assert.equal(waterIn(q).lake(10, 10), null);
}
console.log("ok water bed");
