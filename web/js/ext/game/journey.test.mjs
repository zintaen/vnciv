// G4b client rules: the generation journey's stops and routes (journey.js, journey.json) and the party code check
// (party.js). Run: node web/js/ext/game/journey.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as JY from "./journey.js";
import { cleanCode } from "./party.js";

const rd = (p) => JSON.parse(readFileSync(new URL(`../../../data/game/${p}`, import.meta.url), "utf8"));
const J = rd("journey.json"), man = rd("manifest.json"), travel = rd("travel.json");
const ids = new Set(man.cities.map((c) => c.id));

// stops: from the generation's decade to now; nothing for a value that is not a generation
assert.deepEqual(JY.stopsFor(J, 1990).map((s) => s.decade), [1990, 2000, 2010, 2020]);
assert.equal(JY.stopsFor(J, 1950).length, J.stops.length);
for (const bad of [1955, "x", null, 2030]) assert.deepEqual(JY.stopsFor(J, bad), []);
// every stop is a scene the travel network reaches from every other stop (no teleport needed), never twice in a row
for (let i = 0; i < J.stops.length; i++) {
  const s = J.stops[i];
  assert.ok(ids.has(s.scene), s.scene);
  if (i) {
    assert.notEqual(s.scene, J.stops[i - 1].scene, `${s.decade}: same city twice in a row`);
    const r = JY.route(travel.legs, J.stops[i - 1].scene, s.scene, ids);
    assert.ok(r && r.length >= 1, `${J.stops[i - 1].scene} → ${s.scene}`);
  }
  for (const e of s.events) assert.match(e.cite, /^https:\/\//, `${s.decade} ${e.id}: cited`);
  for (const v of Object.values(s.stats || {})) assert.ok(/^https:\/\//.test(v.url) && v.year >= s.decade && v.year < s.decade + 10, `${s.decade}: stat year and source`);
}
// route: a real chain of legs, each leaving the scene the last one reached
{
  const r = JY.route(travel.legs, "hn", "hcm", ids), byId = new Map(travel.legs.map((l) => [l.id, l]));
  let at = "hn";
  for (const id of r) { const l = byId.get(id); assert.ok(l.a === at || l.b === at, id); at = l.a === at ? l.b : l.a; }
  assert.equal(at, "hcm");
  assert.deepEqual(JY.route(travel.legs, "hn", "hn", ids), []);
  assert.equal(JY.route(travel.legs, "hn", "truong-sa", ids), null, "no leg reaches the Trường Sa scene");
  // the shortest by km on a toy graph
  const toy = [{ id: "ab", a: "a", b: "b", km: 1 }, { id: "bc", a: "b", b: "c", km: 1 }, { id: "ac", a: "a", b: "c", km: 5 }];
  assert.deepEqual(JY.route(toy, "a", "c", new Set(["a", "b", "c"])), ["ab", "bc"]);
  assert.deepEqual(JY.route(toy, "a", "c", new Set(["a", "c"])), ["ac"], "only legs between known scenes");
}
// the saved state: only well-formed values come back
{
  const store = new Map(), st = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  assert.equal(JY.loadState(st), null);
  JY.saveState(st, { v: 1, gen: 1980, i: 2, done: [1980, 1990] });
  assert.deepEqual(JY.loadState(st), { v: 1, gen: 1980, i: 2, done: [1980, 1990] });
  store.set(JY.STORE, JSON.stringify({ v: 1, gen: 1985, i: 0, done: [] }));
  assert.equal(JY.loadState(st), null, "not a generation");
  store.set(JY.STORE, "{");
  assert.equal(JY.loadState(st), null);
  JY.saveState(st, null);
  assert.equal(store.size, 0);
}
// party codes: typed loosely, checked strictly (the server checks again)
assert.equal(cleanCode(" abc-234 "), "ABC234");
for (const bad of ["ABC10O", "ABC23", "", null, "ABCDEFG"]) assert.equal(cleanCode(bad), null, String(bad));
console.log("journey/party client tests ok");
