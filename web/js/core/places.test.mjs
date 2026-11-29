// node web/js/core/places.test.mjs — the place registry: stable ids, the passport's stamps resolve to the atlas's own
// items, Wikidata links across kinds.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createPlaces, entriesOf, KINDS, slug } from "./places.js";

const load = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url)));
const P = createPlaces(load);
assert.equal(slug("Đền Hùng – Phú Thọ"), "den-hung-phu-tho");
// every kind loads, ids are unique and carry their kind
for (const k of Object.keys(KINDS)) {
  const es = entriesOf(k, load(KINDS[k].file));
  assert.ok(es.length > 0, k);
  assert.equal(new Set(es.map((e) => e.id)).size, es.length, `${k} ids unique`);
  assert.ok(es.every((e) => e.id.startsWith(`${k}:`) && (e.name || k === "poi")), k); // (some mapped POIs have no name)
}
// the role-play passport's 156 stamps are registry ids: each resolves to the atlas item at the same place
const pass = load("game/passport");
for (const s of pass.stamps) {
  const e = await P.resolve(s.stamp);
  assert.ok(e, `stamp ${s.stamp} resolves`);
  assert.ok(Math.abs(e.x - s.x) < 0.2 && Math.abs(e.y - s.y) < 0.2, `${s.stamp} at its place`);
}
// Wikidata links: Hạ Long Bay is a wonder and a culture landscape
const ha = (await P.all("culture")).find((e) => e.key === "land-Q190128");
assert.ok(ha && (await P.sameAs(ha.id)).some((e) => e.kind === "wonder"));
assert.equal(await P.resolve("nope:x"), null);
// a new kind plugs in
P.register("test", { file: "places", list: (d) => d.islands.slice(0, 2).map((i) => ({ key: slug(i.name), name: i.name, x: i.x, y: i.y })) });
assert.equal((await P.all("test")).length, 2);
console.log("core/places ok");
