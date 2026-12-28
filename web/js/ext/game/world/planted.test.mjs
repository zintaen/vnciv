// node web/js/ext/game/world/planted.test.mjs — no plant, house, beast or person hangs over the ground it was set on: countrylife.js seat, first on made-up
// slopes, then every thing of the regional life round three hill towns, each model's own foot against the drawn ground (on the locally built archives).
// Before (level on their middle or half their width): 15,249 of 58,850 hung over 0.3 m, stands of trees up to 5.5 m, tea rows up to 8 m. ALL=1: by kind.
import assert from "node:assert/strict";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import * as K from "../country.js";
import * as CL from "../countrylife.js";
import * as CT from "../cities.js";
import { toMap } from "../logic.js";
import { parsePack } from "../assets.js";
import { registerArchetypes, useCatalog } from "../../../core/entities.js";

{ // along a slope a stand leans and meets it all round; a house stays level, on its lowest corner; a tree as low as its roots ask
  const h = (x, y) => 10 + 0.5 * x - 0.2 * y, near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`);
  CL.seat(h, "flora.forest.forest_pine", 4, 2, 8).forEach((v, i) => near(v, [h(4, 2), 0.5, -0.2][i]));
  const [z, gx, gy] = CL.seat(h, "building.house.cap4", 0, 0, 5); assert.deepEqual([gx, gy], [0, 0]); assert.ok(z < h(-3, 3) + 1e-9 && z > 6);
  assert.ok(CL.seat(h, "flora.tree.tree_keo", 0, 0, 4)[0] > 9);
  { const v = (x) => 10 + 0.3 * Math.abs(x - 6), [z, gx] = CL.seat(v, "flora.forest.forest_pine", 0, 0, 14, 6); let up = 0; for (let x = -12.6; x <= 12.6; x += 0.1) up = Math.max(up, z + gx * x - v(x)); assert.ok(up < 1e-6, `a stand hangs ${up.toFixed(2)} m over a fold of the ground between its middle and its rim`); } // (asked at its rim alone: 0.26 m)
  { const [z, gx] = CL.seat((x) => 0.5 * x, "animal.land.buffalo", 20, 0, 1.6, 100); near(z, 10); near(gx, 0.5); } // (a beast on a slope follows it: as low as its lowest foot it stood 0.7 m in the ground)
  const e = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 5, 7, 9, 1]; CL.shear(e, 0.5, -0.2); assert.deepEqual(e, [2, 1, 0, 0, 0, 2, 0, 0, 0, -0.4, 2, 0, 5, 7, 9, 1]);
}
const W = fileURLToPath(new URL("../../../../", import.meta.url)), J = (p) => JSON.parse(readFileSync(W + p)), kit = J("assets/game/kit.json"), cm = J("data/game/country.json"), gm = J("data/game/manifest.json");
if (![cm.archive, cm.fine, gm.archive].every((a) => existsSync(W + a.dev_url))) console.log("skipped on real data: the archives are not built here");
else {
  const fetch = async (u, o = {}) => {
    const p = W + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); if (!existsSync(p)) return new Response("no", { status: 404 }); if (!m) return new Response(readFileSync(p));
    const b = Buffer.alloc(+m[2] - +m[1] + 1), fd = openSync(p), n = readSync(fd, b, 0, b.length, +m[1]); closeSync(fd); return new Response(b.subarray(0, n), { status: 206 });
  }, web = { base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch };
  K.configure(web); CT.configure(web);
  const spawn = J("data/catalog/spawn.json"), ms = Date.parse("2026-12-15T02:00:00Z"); useCatalog({ activities: J("data/catalog/activities.json"), spawn });
  for (const d of ["building", "structure", "vehicle", "animal", "flora", "person", "prop", "vessel"]) registerArchetypes(J(`data/catalog/${d}.json`).archetypes);
  const env = CL.makeEnv({ rules: spawn.country, vehmix: J("data/vehmix.json"), flows: J("data/flows.json"), living: J("data/living.json"), kit }), feet = new Map(), packs = new Map(), by = new Map();
  const pack = (f) => { if (!packs.has(f)) { const p = `${W}assets/game/${f}.glb.gz`; packs.set(f, existsSync(p) ? (() => { const r = gunzipSync(readFileSync(p)); return parsePack(r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength)).catch(() => null); })() : null); } return packs.get(f); };
  /** A model's points at its foot (its lowest 0.1 m): [x, height, z]; null: its pack is not here. */
  const footOf = async (m) => {
    if (feet.has(m)) return feet.get(m);
    const p = (await pack(kit.assets[m]?.pack))?.get(m)?.attributes.position; let lo = Infinity, out = p && []; for (let i = 0; i < p?.count; i++) lo = Math.min(lo, p.getY(i));
    for (let i = 0; i < p?.count; i++) if (p.getY(i) < Math.max(0.05, lo + 0.1)) out.push([p.getX(i), Math.max(0, p.getY(i)), p.getZ(i)]); feet.set(m, out); return out;
  };
  for (const [city, px, py] of [["cao-bang", 1722, 2072], ["ha-giang", 1500, 2300], ["da-lat", 2300, -2300]]) {
    const [mx, my] = toMap(await CT.loadCity(city, { prefer: "archive" }), px, py), s = K.side(9), x = Math.floor(mx / s), y = Math.floor(my / s), t0 = await K.getTile(9, x, y), f9 = await K.fineHeights(x, y), t = Object.assign(f9 ? K.withFine(t0, f9) : t0, { x, y, z: 9, side: s }), h = (u, v) => CL.heightIn(t, u, v);
    const take = async (id, model, u, v, yaw, sc, z, [gx, gy] = [0, 0]) => {
      const f = await footOf(model); if (!f) return; const c = Math.cos(yaw), n = Math.sin(yaw); let g = -9;
      for (const [a, b, d] of f) { const X = (a * c + d * n) * sc[0], Y = (d * c - a * n) * sc[2]; g = Math.max(g, z + gx * X + gy * Y + b * sc[1] - h(u + X, v + Y)); } (by.get(id) || by.set(id, []).get(id)).push(g);
    };
    for (const i of CL.planTile(t, env, { ms, near: [mx, my] }).items) if (!["air", "water", "road"].includes(i.cat)) await take(i.id, i.model, i.x, i.y, i.yaw, i.s, i.z, i.lean);
    const c = (s * K.M_PER_UNIT) / t.G; // (what the street tiles sow by the same rule: countrydraw.js streetLife)
    for (let j = 0; j < t.G; j += 2) for (let i = 0; i < t.G; i += 2) for (let k = 0; k < 6; k++) {
      const u = (i + 0.1 + 0.8 * CL.hash(i, j, k, 1)) * c, v = (j + 0.1 + 0.8 * CL.hash(i, j, k, 2)) * c, q = CL.slotAt(env, x * s + u / K.M_PER_UNIT, y * s + v / K.M_PER_UNIT, t.cls[j * t.G + i], k, 6, { ms, elev: h(u, v) }); if (!q) continue;
      const a = kit.assets[q.model]?.size || [2, 2, 2], [z, ...lean] = CL.seat(h, q.id, u, v, (Math.hypot(a[0], a[2]) / 2) * q.s); await take(q.id, q.model, u, v, CL.hash(i, j, k, 99) * 6.283, [q.s, q.s, q.s], z, lean);
    }
  }
  const over = (q) => q.filter((g) => g > 0.3).length, all = [...by.values()].flat(), n = over(all);
  if (process.env.ALL) for (const [id, q] of [...by].sort((a, b) => over(b[1]) - over(a[1]))) console.log(id, q.length, "over 0.3 m:", over(q), "most", Math.max(...q).toFixed(2));
  console.log(`${all.length} things, ${n} with a foot over 0.3 m above the ground, the most ${all.reduce((a, b) => Math.max(a, b), 0).toFixed(2)} m`);
  assert.ok(all.length > 10000 && n / all.length < 0.003 && !all.some((g) => g > 1), "things hang in the air");
}
console.log("ok planted");
