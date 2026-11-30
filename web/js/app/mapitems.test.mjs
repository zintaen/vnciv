// node web/js/app/mapitems.test.mjs: the "Show on the map" items (owner, 2026-11-30). Run by tests/test_mapia.py.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { ITEMS, TOPS, LIVE_TOP, TIERS, KEEP, THEMES_ON_MAP, ANALYSIS, DOMAIN_ITEMS, itemOfEntity } from "./mapitems.js";

const data = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}`, import.meta.url)));
const ids = ITEMS.map((x) => x.id), members = ITEMS.flatMap((x) => x.members);
assert.equal(new Set(ids).size, ids.length, "item ids are unique");
assert.equal(new Set(members).size, members.length, "a switch belongs to one item");
const panel = ITEMS.filter((x) => x.top !== LIVE_TOP);
assert.ok(panel.length <= 40, `at most 40 items in the panel (${panel.length})`);
for (const it of ITEMS) {
  assert.ok(TIERS.includes(it.tier) && it.tier !== "analysis", `${it.id}: a layer or display tier`);
  assert.ok((it.top in TOPS || it.top === LIVE_TOP) && (it.top === "display") === (it.tier === "display") && (it.top === LIVE_TOP) === (it.tier === "live"), `${it.id}: section matches tier`);
  assert.ok(it.label && it.members.length, it.id);
}
assert.ok(KEEP.every((k) => ids.includes(k)));
assert.ok(!members.some((m) => ANALYSIS.includes(m)), "data overlays are not layer members");
// tiers nest: clean ⊂ lively ⊂ everything (the owner's sets)
const at = (tier) => ITEMS.filter((x) => x.tier === tier).map((x) => x.id).sort().join();
assert.equal(at("clean"), "places,rail,rivers,roads,wonders");
// Sinh động is life only (owner, 2026-11-30, round 2): no data numbers, arrows, warning dots or dense dashed routes
assert.equal(at("lively"), "animals,architecture,boats,crops,food,people,traffic,urban");
assert.equal(at("live"), "air,fires,hazards,weather", "the live feeds: the Lúc này chip only");
const tierOf = Object.fromEntries(ITEMS.flatMap((x) => x.members.map((m) => [m, x.tier])));
for (const m of ["weather-figures", "wind", "lightning", "now-aq", "now-storms", "now-quakes", "nature-fires"]) assert.equal(tierOf[m], "live", m);
for (const m of ["flows-roads", "flows-water", "flows-ports", "ferries", "trade", "flora-plants"]) assert.equal(tierOf[m], "everything", `${m}: Toàn cảnh only`);
for (const m of ["weather", "regions-weather"]) assert.equal(tierOf[m], "display", `${m}: clouds and rain are effects`);
assert.equal(ITEMS.find((x) => x.id === "weather").tier, "live", "old layers=weather links open the weather figures");
// overlay themes: a lens group, a registered source, a resolution, a year (or timeless)
const groups = new Set(data("lenses.json").groups.map((g) => g.id));
const sources = new Set(data("sources.json").map((s) => s.id));
for (const o of THEMES_ON_MAP) {
  assert.ok(groups.has(o.group), `${o.id}: group ${o.group} is a Data themes group`);
  assert.ok(sources.has(o.source), `${o.id}: source ${o.source} is registered`);
  assert.ok(o.res && (Number.isFinite(o.data_year) || o.timeless), o.id);
  assert.ok(["measured", "modelled", "illustrative"].includes(o.nature), o.id);
}
// the entity catalog: every domain.class lands on an item (new kinds join an item, never a new switch)
const dir = new URL("../../data/catalog/", import.meta.url);
let n = 0;
for (const f of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
  const d = JSON.parse(readFileSync(new URL(f, dir)));
  const list = Array.isArray(d) ? d : d.archetypes || d.items || [];
  for (const a of Array.isArray(list) ? list : Object.values(list)) {
    if (!a?.domain) continue;
    n++;
    assert.ok(ids.includes(itemOfEntity(a)), `${a.id || a.domain + "." + a.class}: no item for its domain`);
  }
}
assert.ok(n > 100, "the catalog was read");
assert.ok(Object.values(DOMAIN_ITEMS).every((v) => ids.includes(v)));
assert.equal(itemOfEntity("vessel.fishing.thung"), "boats");
// every label the panel passes to t() as a variable has its Vietnamese (the extractors only see literal t("…"))
const { FILES: A } = await import("../i18n/vi-core.js"), { FILES: B } = await import("../i18n/vi-more.js");
const VI = Object.assign({}, ...Object.values(A), ...Object.values(B));
for (const k of [...ITEMS.map((x) => x.label), ...Object.values(TOPS), ...THEMES_ON_MAP.flatMap((o) => [o.name, o.res, o.timeless].filter(Boolean))]) {
  assert.ok(VI[k], `no Vietnamese for "${k}"`);
}
console.log(`mapitems.test.mjs ok (${ITEMS.length} items, ${n} catalog archetypes)`);
