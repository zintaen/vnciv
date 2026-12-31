// node web/js/ext/game/countrylife.test.mjs — the regional country life on a synthetic tile: deterministic, catalog
// kinds only, nothing on the road / in the water / in a house (core/rules.js), vessels on water, and the sea's hulls afloat.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { useCatalog, registerArchetypes } from "../../core/entities.js";
import { check } from "../../core/rules.js";
import { makeEnv, planTile, planSea, hullAfloat, BIT, under, slotAt, heightIn } from "./countrylife.js";
import { M_PER_UNIT as M, side } from "./country.js";

const D = new URL("../../../data/", import.meta.url), J = (p) => JSON.parse(readFileSync(new URL(p, D)));
const spawn = J("catalog/spawn.json");
useCatalog({ activities: J("catalog/activities.json"), spawn });
for (const d of ["building", "structure", "vehicle", "animal", "flora", "person", "prop", "vessel"]) registerArchetypes(J(`catalog/${d}.json`).archetypes);
const env = makeEnv({ rules: spawn.country, vehmix: J("vehmix.json"), flows: J("flows.json"), living: J("living.json"), kit: J("../assets/game/kit.json") });

// a z9 tile in the Red River delta (Nam Định): paddies, a river (water class) on columns 40–43, a road across row 20,
// a canal, houses in a village block
const G = 64, s = side(9), tx = Math.floor(4298.8 / s), ty = Math.floor(1841.8 / s), S = s * M, q = 65535 / S;
const cls = new Uint8Array(G * G).fill(2), h = new Int16Array((G + 1) ** 2).fill(30);
for (let j = 0; j < G; j++) for (let i = 40; i < 44; i++) cls[j * G + i] = 1;
for (let j = 10; j < 18; j++) for (let i = 10; i < 30; i++) cls[j * G + i] = 7;
const line = (kind, attr, pts) => ({ kind, attr, flags: 0, xy: Uint16Array.from(pts.map((v) => Math.round(v * q))) });
const lines = [line(1, 1, [0, 2050, S, 2050]), line(4, 0, [500, 3000, 3500, 3000])];
const hx = [], hy = [];
for (let k = 0; k < 40; k++) { hx.push(1100 + (k % 10) * 60); hy.push(1100 + Math.floor(k / 10) * 60); }
const houses = { x: Uint16Array.from(hx.map((v) => v * q)), y: Uint16Array.from(hy.map((v) => v * q)), size: new Uint8Array(40).fill(12), angle: new Uint8Array(40) };
const t = { z: 9, x: tx, y: ty, G, side: s, h, cls, lines, houses, meta: { points: [] } };
const near = [tx * s + 2500 / M, ty * s + 2500 / M], ms = Date.parse("2026-12-15T02:00:00Z");

const a = planTile(t, env, { ms, near }), b = planTile(t, env, { ms, near });
assert.ok(a.items.length > 200, `items ${a.items.length}`);
assert.deepEqual(a.items.map((i) => [i.id, i.x, i.y]), b.items.map((i) => [i.id, i.x, i.y]), "same tile + time ⇒ same placements");
const doms = new Set(a.items.map((i) => i.id.split(".")[0]));
for (const d of ["building", "flora", "animal", "person"]) assert.ok(doms.has(d), `has ${d}`);
assert.ok(a.items.some((i) => i.house != null && /ba_gian|cap4|tube_new/.test(i.id)), "delta houses");
assert.ok(!a.items.some((i) => /rice_paddy/.test(i.id)) && !a.items.some((i) => /fish_pond|shrimp_pond/.test(i.id)), "paddies and ponds are painted on the ground (ground.js), none stands on it");
{ // salt pans stand on salt fields alone (class 10), while salt is made (January to July); nothing else is built on ponds (9), wetland (11) or among mangroves (12): that is painted ground
  const built = (c, d) => planTile({ ...t, cls: new Uint8Array(G * G).fill(c), lines: [], houses: { x: [], y: [], size: [], angle: [] } }, env, { ms: Date.parse(d + "T02:00:00Z"), near }).items.filter((i) => i.id.startsWith("structure."));
  const salt = built(10, "2027-02-15"); assert.ok(salt.length > 20 && salt.every((i) => i.id === "structure.aquaculture.salt_field"), `salt pans ${salt.length}`);
  for (const [c, d] of [[10, "2026-12-15"], [9, "2027-02-15"], [11, "2027-02-15"], [12, "2027-02-15"]]) assert.equal(built(c, d).length, 0, `class ${c}, ${d}`); }
{ // a wood with one field in it: its farmers stand within a cell of the field or a house
  const wood = new Uint8Array(G * G).fill(4); for (let j = 24; j < 28; j++) for (let i = 24; i < 28; i++) wood[j * G + i] = 3;
  const w = S / G, few = { ...env, rules: { ...env.rules, life: env.rules.life.map((L) => (L.id === "farm" ? { ...L, per_km2: 100 } : L)) } }, ps = planTile({ ...t, cls: wood, lines: [], houses: { x: [], y: [], size: [], angle: [] } }, few, { ms, near }).items.filter((i) => i.id.startsWith("person."));
  assert.ok(ps.length > 5 && ps.every((p) => p.x > 23 * w - 15 && p.x < 29 * w + 15 && p.y > 23 * w - 15 && p.y < 29 * w + 15), `farmers in the woods: ${ps.length}`);
}
const cellCls = (x, y) => cls[Math.floor(y / (S / G)) * G + Math.floor(x / (S / G))];
for (const it of a.items) {
  const road = Math.max(0, (it.cat === "road" ? 0.8 : it.r) + 5 - Math.abs(it.y - 2050)), wet = cellCls(it.x, it.y) === 1;
  const v = check({ id: it.id, cat: it.cat, road: it.cat === "road" ? 0 : road, wet, house: 0 });
  assert.deepEqual(v, [], `${it.id} at ${it.x.toFixed(0)},${it.y.toFixed(0)}: ${JSON.stringify(v)}`);
  if (it.cat === "water") assert.ok(under(a.blocked, it.x, it.y, 0.1) & BIT.water, "vessel on water");
}
// the sea: only hulls wholly on water (here: everything west of a coast line is land)
const waterAt = (mx) => mx > 5000, sea = planSea(env, 5040, 4060, ms, { waterAt, range: 80 });
for (const v of sea) assert.ok(hullAfloat(env, v.model, v.mx, v.my, v.yaw, waterAt), `${v.id} afloat`);
assert.deepEqual(sea, planSea(env, 5040, 4060, ms, { waterAt, range: 80 }), "same sea at the same time");
// a street tile's slot (detail/tiles.js LIFE): the class's stand or life kinds of the region, fit to the slot, stable
const sl = [0, 1, 2, 3, 4, 5].map((k) => slotAt(env, 4300, 1842, 2, k, 8, { ms }));
assert.ok(sl.every((q) => !q || (q.s > 0 && q.s * Math.hypot(...[0, 2].map((i) => env.kit[q.model].size[i])) / 2 <= 8 + 1e-6)), JSON.stringify(sl));
assert.ok(sl.some((q) => q === null), "a paddy slot is the painted ground");
assert.deepEqual(sl, [0, 1, 2, 3, 4, 5].map((k) => slotAt(env, 4300, 1842, 2, k, 8, { ms })));
{ // the delta's trees round its houses are gardens and orchards: no clump of cajuput there; where nobody lives it stands
  const { lonLatToMap } = await import("../../core/util.js"), [mx, my] = lonLatToMap(106.043, 10.314), at = (lived) => Array.from({ length: 400 }, (_, k) => slotAt(env, mx + k, my, 4, k, 8, { ms, lived })?.id).filter(Boolean), tram = (l) => l.filter((id) => /tram$/.test(id)).length;
  const L = at(true); assert.equal(tram(L), 0); assert.ok(L.length > 200 && L.some((id) => /orchard$/.test(id)), `${L.length} ${[...new Set(L)]}`); assert.ok(tram(at(false)) > 20);
}
// on folded ground no stand is left whose middle lies under it, and no heavy beast stands on more than 25 degrees
{ const P = G + 1, up = [165.4 * s, 150.4 * s], flat = { ...t, x: 165, y: 150, cls: new Uint8Array(G * G).fill(4) }, folded = { ...flat, h: Int16Array.from({ length: P * P }, (_, k) => 900 + ((k % P) % 2 ? 0 : 300)) }, q = planTile(folded, env, { ms, near: up }).items, stand = (i) => /^flora\.(forest|crop)\./.test(i.id), st = q.filter(stand);
  assert.ok(st.length < planTile(flat, env, { ms, near: up }).items.filter(stand).length, "stands on folds are left out");
  for (const i of st) assert.ok(heightIn(folded, i.x, i.y) - i.z <= 1 + 1e-6, i.id + " sunk");
  for (const i of q) if (/buffalo|cow|horse|pig/.test(i.id) && i.lean) assert.ok(Math.hypot(...i.lean) <= 0.466, i.id + " on a steep slope"); }
console.log(`countrylife ok: ${a.items.length} items, ${new Set(a.items.map((i) => i.id)).size} kinds; sea ${sea.length}`);
