// node --experimental-strip-types web/js/ext/game/world/rail_bridges.test.mjs — street bridges over railways in the towns' squares: the room under each one's slab where the trains go, and how steep it and
// its ramps are, with the heights the game builds with. LIST=1: every crossing; WAS=<another checkout's bridges.js>: with its rule, for a before count; ONLY=hue.
import assert from "node:assert/strict";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as CT from "../cities.js";
import { heightAt, terrainOf } from "../logic.js";
import { cutScene, loadMeasured } from "../measured/frame.js";
import * as NOW from "./bridges.js";
import { fitStreets, streetHeights } from "./heights.js";
import { fitScene } from "./streets.js";
import { loadRoads } from "../../../core/roads.js";
import * as SG from "../../../core/signs.js";
import { createSpace } from "../../../core/space.js";

const { detectOsmBridges } = process.env.WAS ? await import(pathToFileURL(process.env.WAS)) : NOW, GRADE = NOW.GRADE || [0.05, 0.06, 0.06, 0.07, 0.08], CLEAR = 5.3, SLAB = 0.65 + 0.3; // (free over the rail, whose top is 0.3 m over the ground)
const WEB = fileURLToPath(new URL("../../../../", import.meta.url)), gm = JSON.parse(readFileSync(WEB + "data/game/manifest.json")), ONLY = process.env.ONLY?.split(","), run = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } };
const fetch = async (u, o = {}) => {
  const p = WEB + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); if (!existsSync(p)) return new Response("no", { status: 404 }); if (!m) return new Response(readFileSync(p));
  const b = Buffer.alloc(+m[2] - +m[1] + 1), fd = openSync(p), n = readSync(fd, b, 0, b.length, +m[1]); closeSync(fd); return new Response(b.subarray(0, n), { status: 206 });
}, web = { base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch }; CT.configure(web); globalThis.fetch = fetch; SG.configure(web);
if (!existsSync(WEB + gm.archive.dev_url)) { console.log("rail bridges: no local archive; skipped"); process.exit(0); }
let n = 0, low = 0, steep = 0, jumps = 0; const L = [];
for (const c of gm.cities) {
  if (ONLY && !ONLY.includes(c.id)) continue;
  const C00 = await CT.loadCity(c.id); if (!C00.rail?.some((r) => r[0] === 0)) continue;
  const coreRoads = await loadRoads(c.id, { base: `${web.base}data/core/roads/`, fetch }), doc = await CT.loadRelief(c.id).then((d) => d && run(fitStreets(d, C00.roads)));
  const C0 = cutScene({ ...C00, coreRoads }, await loadMeasured(c, `${web.base}data/game/measured/`)), C = { ...C0, ...fitScene(C0) }, T = terrainOf(C, doc), g = T.hasRelief ? (x, y) => heightAt(T.ter, C.half_m, x, y) - T.base : () => 0;
  const own0 = T.hasRelief ? streetHeights(C0.roads, doc?.doc) : null, own = own0 && Object.assign((x, y) => { const h = own0(x, y); return h == null ? null : h - T.base; }, { bridges: own0.bridges }), br = detectOsmBridges(C, g, null, createSpace(C, { roads: C.roads }), own);
  if (!br.hasBridges) continue;
  const seen = [];
  for (const row of C.roads) if (row[0] <= 4 || row[0] === 6) for (let i = 1; i + 3 < row.length; i += 2) for (const r of C.rail) if (r[0] === 0) for (let j = 1; j + 3 < r.length; j += 2) {
    const [ax, ay, bx, by] = row.slice(i, i + 4), ux = bx - ax, uy = by - ay, vx = r[j + 2] - r[j], vy = r[j + 3] - r[j + 1], k = ux * vy - uy * vx; if (Math.abs(k) < 1e-6) continue;
    const wx = r[j] - ax, wy = r[j + 1] - ay, t = (wx * vy - wy * vx) / k, q = (wx * uy - wy * ux) / k; if (t < 0 || t > 1 || q < 0 || q > 1) continue;
    const x = ax + ux * t, y = ay + uy * t, lift = br.liftFor(row); if (!br.isBridgeRow(row) || seen.some((s) => Math.hypot(s[0] - x, s[1] - y) < 0.5)) continue; seen.push([x, y]);
    // the lowest slab over the train's width; the steepest 8 m along the deck and its ramps (the ground's own small bumps are not the bridge's), and any step of over 20 % in 2 m
    const R = Math.hypot(vx, vy), S = Math.hypot(ux, uy); let room = Infinity; for (const o of [-1.6, 0, 1.6]) { const s = (o * R * S) / Math.abs(k), X = x + (ux / S) * s, Y = y + (uy / S) * s; room = Math.min(room, lift(X, Y) - SLAB + g(X, Y) - g(x, y)); }
    let up = 0, at = 0; const b = br.bridges.find((b) => b.segments.some((s) => Math.hypot((s.ax + s.bx) / 2 - x, (s.ay + s.by) / 2 - y) < s.len / 2 + 1)); for (const s of b?.segments || []) if (s.len > 1) { const v = Math.abs(s.zb - s.za) / s.len; if (v > up) { up = v; at = `deck ${s.ax.toFixed(0)},${s.ay.toFixed(0)}`; } }
    let jump = 0; for (const s of b?.ramps || []) { const e = s.seg, own = C.roads.find((r) => { for (let i = 1; i + 3 < r.length; i += 2) if (Math.hypot(r[i] - e.ax, r[i + 1] - e.ay) + Math.hypot(r[i + 2] - e.bx, r[i + 3] - e.by) < 0.01) return true; }), z = (f) => { const X = e.ax + (e.bx - e.ax) * f, Y = e.ay + (e.by - e.ay) * f; return g(X, Y) + (br.liftFor(own)?.(X, Y) || 0); }; if (!own) continue; /* (as the street itself is told: another that climbs beside it is not its step; and one the square does not draw has none) */ for (let m = 0; m + 2 <= e.len; m += 2) { const v = Math.abs(z((m + 2) / e.len) - z(m / e.len)) / 2; const M = Math.min(8, e.len), w = m + M <= e.len ? Math.abs(z((m + M) / e.len) - z(m / e.len)) / M : 0; if (w > up) { up = w; at = `ramp ${e.ax.toFixed(0)},${e.ay.toFixed(0)} +${m}`; } if (v > 0.2) { jump = Math.max(jump, v); if (process.env.LIST) console.log("    jump", c.id, (e.ax + ((e.bx - e.ax) * m) / e.len).toFixed(1), (e.ay + ((e.by - e.ay) * m) / e.len).toFixed(1), JSON.stringify(s.rail), "len", e.len.toFixed(1), "at", m, "z", z(m / e.len).toFixed(2), z((m + 2) / e.len).toFixed(2)); } } }
    n++; if (jump) jumps++; if (room < CLEAR - 0.01) low++; if (up > GRADE[Math.min(row[0], 4)] + 0.005) steep++; L.push([c.id, x.toFixed(0), y.toFixed(0), `class ${row[0]}`, `clear ${room.toFixed(2)}`, `slope ${(100 * up).toFixed(1)} %`, at, `span ${b?.spanLen.toFixed(0)}`, `arch ${b?.arch.toFixed(1)}`, jump ? `JUMP ${jump.toFixed(1)}` : ""]);
  }
}
if (process.env.LIST) for (const q of L) console.log(" ", q.join(" "));
console.log(`street bridges over a railway: ${n} crossings; under ${CLEAR} m clear ${low}; steeper than their class ${steep}; with a step ${jumps}`);
if (!process.env.WAS) { assert.equal(low, 0, "a bridge too low for the trains"); assert.equal(steep, 0, "a bridge too steep"); assert.equal(jumps, 0, "a step in a ramp"); }
