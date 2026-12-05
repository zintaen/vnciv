// node web/js/core/lifeparity.test.mjs — life at places, the same in both views (F1 parity): a place the atlas knows
// (a temple or church of poi.json, a weekly market of livelihood.json, a park of diversity.json, a school of
// schools.json) gets the same identity in the 2D atlas (ext/people/life2d.js: core/life lifePlace over the atlas's own
// files) and in the role-play (ext/game/life3d.js: the scene's OSM landmarks, marketplaces, park polygons and the
// schools, matched to data/life_places.json), so at the same time the same groups hold the same people (catalog kinds)
// and props. Scenes hn and hcm.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lifePlace, densityIndex, planPlace, sceneAt, memberKind, propsOf, dayOf, moodOf } from "./life.js";
import { useCatalog, registerArchetypes } from "./entities.js";
import { atlasOf, scenePlaces, schoolPlaces } from "../ext/game/life3d.js";

const data = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}`, import.meta.url)));
useCatalog({ activities: data("catalog/activities.json"), spawn: data("catalog/spawn.json") });
for (const d of ["person", "prop", "animal"]) registerArchetypes(data(`catalog/${d}.json`).archetypes);
const VM = data("vehmix.json"), LP = data("life_places.json"), POI = data("poi.json"), LIV = data("livelihood.json"), DIV = data("diversity.json"), SC = data("schools.json");

// the atlas's places as life2d.js builds them (its sources, its kind rules), by id
const dens = densityIndex(LP.density), chr = POI.religions.indexOf("christian"), atlas = new Map();
const add2d = (kind, x, y, o = {}) => { const p = lifePlace(kind, x, y, { vehmix: VM, density: dens, ...o }); atlas.set(p.id, p); };
for (const r of POI.points.worship) add2d(r[4] === chr ? "church" : "pagoda", r[0], r[1]);
for (const r of SC.rows) add2d("school", r[0], r[1]);
for (const m of LIV.markets) if (m.days?.length && m.at) add2d("market", m.at.x, m.at.y, { weekday: m.days[0] % 7 });
for (const r of DIV.parks) add2d("park", Math.fround(r[0]), Math.fround(r[1])); // (life2d reads the parks through a Float32Array)

const ctxAt = (iso) => { const ms = Date.parse(`${iso}+07:00`), day = dayOf(ms); return { ms, day, ctx: { day, mood: moodOf(null), month: day.m, h: day.h } }; };
const TIMES = ["2026-06-14T06:00:00", "2026-06-15T17:30:00", "2026-07-07T08:00:00"].map(ctxAt); // (Sunday dawn, Monday evening, lunar 1st)
// the groups out at each time with their people and props, by activity and group (where a group stands may differ: the
// role-play places it on its own ground, in the park's polygon; who is in it may not)
const people = (p) => {
  const pl = planPlace(p), out = new Map();
  TIMES.forEach(({ ms, day, ctx }, t) => { for (const g of sceneAt(pl, ms, { day, mood: ctx.mood })) {
    const who = [propsOf(pl, g.q, ctx).join(",")];
    for (let j = 0; j < g.n; j++) who.push(memberKind(pl, g.q, j, ctx));
    out.set(`${t}:${g.act}/${g.q.g}`, who.join(" "));
  } });
  return out;
};
const same = (a, b) => { let n = 0; for (const [k, v] of a) if (b.has(k)) { assert.equal(v, b.get(k), k); n++; } return n; };
const KEYS = ["id", "kind", "weekday", "region", "landcover"];

for (const id of ["hn", "hcm"]) {
  const C = data(`game/${id}.json`), A = atlasOf(C, LP, VM);
  const places = [...scenePlaces(C, A), ...schoolPlaces(C, SC, A)], by = {}, kinds = new Set();
  for (const p of places) {
    const q = atlas.get(p.id);
    if (!q) continue;
    for (const k of KEYS) assert.deepEqual(p[k], q[k], `${id} ${p.id}: ${k} as on the atlas`);
    const P = people(p), Q = people(q), n = same(P, Q);
    assert.ok(n >= Math.min(P.size, Q.size) - 1, `${id} ${p.id}: the same groups out in 2D and 3D (${n} of ${P.size} / ${Q.size})`);
    by[p.kind] = (by[p.kind] || 0) + 1;
    if (n) kinds.add(p.kind);
  }
  // every place of worship the scene shows and the atlas maps is matched (hn: Đền Ngọc Sơn, Nhà thờ Lớn, Hội thánh Tin
  // lành, Đền Bạch Mã, Chùa Quán Sứ, Thánh đường Al-Noor; within WORSHIP_M of its poi.json point)
  const worship = (C.landmarks || []).filter((l) => l.kind === "place_of_worship").length;
  assert.equal((by.pagoda || 0) + (by.church || 0), worship, `${id}: each place of worship matched (${JSON.stringify(by)})`);
  assert.ok(by.school > 10 && by.park > 0 && kinds.size >= 2, `${id}: schools, parks and people at them (${JSON.stringify(by)})`);
  // the land cover is the commune's: an inner-city ward
  assert.ok(places.filter((p) => atlas.has(p.id)).every((p) => p.landcover === "city" || p.landcover === "town"), `${id}: city land cover`);
  console.log(`${id}: ${JSON.stringify(by)} places as on the atlas, the same people at ${TIMES.length} times`);
}
// a village pagoda gets village people (the land cover reaches the catalog pick)
assert.equal(lifePlace("pagoda", 0, 0, { density: () => 300 }).landcover, "village");
console.log("core/lifeparity ok");
