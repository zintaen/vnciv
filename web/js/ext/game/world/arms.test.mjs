// node --experimental-strip-types web/js/ext/game/world/arms.test.mjs — the barriers of the level crossings in the towns' squares: an arm closes its own road and reaches into no other street, over no track
// and into no house. LIST=1: every bad one; ONLY=hue.
import assert from "node:assert/strict";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as CT from "../cities.js";
import { cutScene, loadMeasured } from "../measured/frame.js";
import { planCrossings } from "./crossings.js";
import { fitScene } from "./streets.js";
import { loadRoads } from "../../../core/roads.js";
import * as SG from "../../../core/signs.js";
import { createSpace } from "../../../core/space.js";

const WEB = fileURLToPath(new URL("../../../../", import.meta.url)), fetch = async (u, o = {}) => {
  const p = WEB + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); if (!existsSync(p)) return new Response("no", { status: 404 }); if (!m) return new Response(readFileSync(p));
  const b = Buffer.alloc(+m[2] - +m[1] + 1), fd = openSync(p), n = readSync(fd, b, 0, b.length, +m[1]); closeSync(fd); return new Response(b.subarray(0, n), { status: 206 });
}, web = { base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch }; CT.configure(web); SG.configure(web); globalThis.fetch = fetch;
const gm = await CT.listCities(), rows = JSON.parse(readFileSync(WEB + "data/game/crossings.json")).rows, ONLY = process.env.ONLY?.split(","), N = {}; let n = 0, arms = 0, bad = 0;
if (!existsSync(WEB + gm.archive.dev_url)) { console.log("arms: no local archive; skipped"); process.exit(0); }
for (const c of gm.cities) {
  if (ONLY && !ONLY.includes(c.id)) continue;
  const C00 = await CT.loadCity(c.id), rails = (C00.rail || []).filter((r) => r[0] === 0); if (!rails.length) continue;
  const C0 = cutScene({ ...C00, coreRoads: await loadRoads(c.id, { base: `${web.base}data/core/roads/`, fetch }) }, await loadMeasured(c, `${web.base}data/game/measured/`)), C = { ...C0, ...fitScene(C0) }, sp = createSpace(C, { roads: C.roads });
  for (const q of planCrossings(rows, C.origin, C.half_m, sp.road, rails)) { n++; for (const s of q.sides) for (const [x, y, len, h] of s.posts) {
    arms++; const f = new Set();
    for (let r = 0.5; r < len; r += 0.5) {
      const X = x + Math.cos(h) * r, Y = y + Math.sin(h) * r; if (sp.rail(X, Y) < -0.3) f.add("over the track"); if (sp.hit(X, Y, 0.05)) f.add("in a house");
      sp.road.visit(X, Y, 0.1, (g) => { const L = Math.hypot(g[2] - g[0], g[3] - g[1]) || 1, t = ((X - g[0]) * (g[2] - g[0]) + (Y - g[1]) * (g[3] - g[1])) / L; if (t < 0 || t > L || Math.abs(((g[2] - g[0]) * Math.cos(s.h) + (g[3] - g[1]) * Math.sin(s.h)) / L) > 0.75) return; if (Math.abs((X - g[0]) * (g[3] - g[1]) - (Y - g[1]) * (g[2] - g[0])) / L < g[4] - 0.3) f.add("into another street"); });
    }
    if (f.size) { bad++; if (process.env.LIST) console.log(" ", c.id, q.id, x.toFixed(1), y.toFixed(1), `class ${q.cls}, half ${s.hw}, arm ${len.toFixed(1)}:`, [...f].join(", ")); } for (const k of f) N[k] = (N[k] || 0) + 1;
  } }
}
console.log(`level crossings ${n}, arms ${arms}, reaching wrongly ${bad}`, JSON.stringify(N));
assert.ok(bad <= 0, "an arm where it must not be");
