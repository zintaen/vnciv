// node web/js/ext/game/detail/houses_stand.test.mjs — every house of the data round ten places all over the country is drawn, and stands on the ground by its
// height: the whole way a street tile takes (draw.js createDetail, its worker's messages, the locally built archives), then the drawn walls against the rows.
// On 2026-12-27 the tile handed the worker its ground every 25 m and the worker read it as every 100: whole towns lay under the ground (To Hap, Dien Lam).
import assert from "node:assert/strict";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Scene } from "../../../vendor/three/three.module.js";
import * as K from "../country.js";
import * as D from "./tiles.js";
import { buildBuildings } from "./worker.js";
import { setDetailWorker } from "./spawn.js";
import { createDetail } from "./draw.js";
import { heightIn } from "../countrylife.js";

const W = fileURLToPath(new URL("../../../../", import.meta.url)), J = (p) => JSON.parse(readFileSync(W + p)), cm = J("data/game/country.json"), sm = J("data/game/streets.json"), M = K.M_PER_UNIT;
if (![cm.archive, cm.fine, sm.archive].every((a) => a && existsSync(W + a.dev_url))) console.log("skipped: the archives are not built here");
else {
  const fetch = async (u, o = {}) => {
    const p = W + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); if (!existsSync(p)) return new Response("no", { status: 404 }); if (!m) return new Response(readFileSync(p));
    const b = Buffer.alloc(+m[2] - +m[1] + 1), fd = openSync(p), n = readSync(fd, b, 0, b.length, +m[1]); closeSync(fd); return new Response(b.subarray(0, n), { status: 206 });
  }, web = { base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch };
  K.configure(web); D.configure(web);
  // the worker as the browser has it: every message copied over
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === "measureText" ? () => ({ width: 10 }) : /^create.*Gradient/.test(String(k)) ? () => ({ addColorStop() {} }) : /ImageData$/.test(String(k)) ? (a, b, w, h) => ({ data: new Uint8ClampedArray((w || a) * (h || b) * 4), width: w || a, height: h || b }) : () => {}) });
  globalThis.document = { baseURI: web.base, createElement: () => ({ width: 64, height: 64, getContext: () => ctx, addEventListener() {} }) }; globalThis.location = { search: "", hostname: web.host };
  globalThis.Worker = class {}; setDetailWorker(() => ({ onmessage: null, postMessage(m) { if (m.type === "config") return; const q = structuredClone(m); (async () => { const r = m.type === "buildings" ? { geom: buildBuildings(q) } : { plan: await D.planTile(q) }; this.onmessage({ data: { id: m.id, ...r } }); })(); } }));
  // (map units: two villages of the trials, seven built squares beside hill towns, one in the delta)
  const PLACES = [["Tô Hạp", 5808.52, 6530.97], ["Diên Lâm", 5836.18, 6376.88], ["Hà Giang", 3698, 502], ["Cao Bằng", 4322, 594], ["Sơn La", 3146, 1358], ["Hòa Bình", 3862, 1646], ["Quy Nhơn", 5926, 5546], ["Kon Tum", 5278, 5242], ["Đà Lạt", 5554, 6566], ["Cần Thơ", 4074, 7650]];
  const bad = [];
  for (const [name, mx, my] of PLACES) {
    const s = K.side(9), t9 = new Map();
    for (const [a, b] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const x = Math.floor((mx + a * 3) / s), y = Math.floor((my + b * 3) / s), k = `${x}/${y}`; if (t9.has(k)) continue; const t = await K.getTile(9, x, y), f = t && await K.fineHeights(x, y).catch(() => null); t9.set(k, t && (f ? K.withFine(t, f) : t)); }
    const of = (u, v) => { const x = Math.floor(u / s), y = Math.floor(v / s), t = t9.get(`${x}/${y}`); return t && [t, (u - x * s) * M, (v - y * s) * M]; };
    const ground = (X, Y) => { const q = of(mx + X / M, my - Y / M); return q ? [heightIn(...q), 9] : [0, 9]; }, clsAt = async (u, v) => { const q = of(u, v); return q ? q[0].cls[Math.floor(q[2] / (s * M / q[0].G)) * q[0].G + Math.floor(q[1] / (s * M / q[0].G))] : null; };
    const root = new Scene(); const det = createDetail({ root, ground, clsAt, frame: () => ({ x: mx, y: my }), frameF: () => ({ toL: (x, y) => [x, y], toM: (x, y) => [x, y], angle: 0 }), half: () => 0, ends: () => [] });
    const meshes = []; for (let i = 0; i < 2400 && meshes.length < 1; i++) { det.update(mx, my, "walk"); await new Promise((r) => setTimeout(r, 25)); root.traverse((o) => { if (o.isMesh && Array.isArray(o.material) && !meshes.includes(o)) meshes.push(o); }); }
    let rows = 0, low = 0, high = 0, most = 0;
    for (const m of meshes) {
      const g = m.parent, p = m.geometry.attributes.position, x = Math.round((g.position.x / M + mx) / 4 - 0.5), y = Math.round((g.position.z / M + my) / 4 - 0.5), T = await D.getTile(x, y);
      // each house of the plan: its corners' walls are drawn, and their tops lie over the ground there by nearly its height
      const top = new Map(), foot = new Map(); for (let i = 0; i < p.count; i++) { const k = `${Math.round(p.getX(i))},${Math.round(-p.getZ(i))}`; top.set(k, Math.max(top.get(k) ?? -Infinity, p.getY(i))); foot.set(k, Math.min(foot.get(k) ?? Infinity, p.getY(i))); }
      const pl = D.unpackPlan(await D.planTile({ x, y, hole: null, cls: null }));
      for (const r of pl.buildings.concat(pl.ms).filter((q) => !D.isFront(q) && q.length >= 8)) {
        const G = ground(g.position.x + r[2], -g.position.z + r[3])[0], ks = [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => `${Math.round(r[2]) + a},${Math.round(r[3]) + b}`)), h = Math.max(...ks.map((k) => top.get(k) ?? -Infinity)) - G; rows++;
        if (!(h > 1.2)) { low++; most = Math.min(most, h); } else if (Math.min(...ks.map((k) => foot.get(k) ?? Infinity)) - G > 0.5) high++;
      }
      assert.ok(T);
    }
    if (process.env.ALL) console.log(name, "tiles", meshes.length, "houses", rows, "under the ground or missing", low, most.toFixed(1), "in the air", high);
    if (!rows || (low + high) / rows > 0.02) bad.push([name, rows, low, most, high]); det.dispose?.();
  }
  assert.deepEqual(bad, [], "houses not standing on the ground: [place, houses, missing or under it, lowest, in the air]");
}
console.log("ok houses stand"); process.exit(0); // (three's loaders keep timers)
