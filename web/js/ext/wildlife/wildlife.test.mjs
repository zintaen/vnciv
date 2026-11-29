// node web/js/ext/wildlife/wildlife.test.mjs: the wildlife layer's clock and path rules (plan.js) and wildlife.json's
// invariants (a source on every item, sensitive species generalised, timings consistent with their sources).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clock, inSeason, monthRuns, flywayPhase, visitPhase, inHours, smoothPath, measure, pointAt, iconPx, crowd, MID_RPX, NEAR_RPX, hash01 } from "./plan.js";

// --- plan.js ---------------------------------------------------------------------------------------------------------
assert.deepEqual(clock(Date.UTC(2026, 11, 31, 18, 30)), { m: 1, h: 1.5 }); // 01:30 on 1 January in Vietnam
assert.ok(inSeason(null, 5) && inSeason([], 5) && inSeason([4, 5], 5) && !inSeason([4, 5], 6));
assert.deepEqual(monthRuns([10, 11, 12, 1, 2]), [[10, 2]]);
assert.deepEqual(monthRuns([4, 5, 9]), [[4, 5], [9, 9]]);
assert.deepEqual(monthRuns([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), [[1, 12]]);
const fly = [10, 11, 12, 1, 2, 3, 4];
assert.deepEqual([10, 11, 12, 1, 2, 3, 4, 5].map((m) => flywayPhase(fly, m)), ["south", "south", "stay", "stay", "stay", "north", "north", null]);
assert.deepEqual([12, 1, 5, 6].map((m) => visitPhase([12, 1, 2, 3, 4, 5], m)), ["arrive", "stay", "leave", null]);
assert.ok(inHours([0, 5], 2) && !inHours([0, 5], 12) && inHours([22, 4], 23) && inHours([22, 4], 3) && !inHours([22, 4], 12) && inHours(null, 9));
const L = measure(Float32Array.from([0, 0, 3, 0, 3, 4]));
assert.equal(L.len, 7);
assert.deepEqual([...pointAt(L, 5, new Float32Array(4))], [3, 2, 0, 4]);
assert.deepEqual([...pointAt(L, 99, new Float32Array(4))].slice(0, 2), [3, 4]); // clamped
const sp = smoothPath([0, 0, 10, 0, 20, 5], 4);
assert.equal(sp.length, 2 * (2 * 4 + 1));
assert.deepEqual([sp[0], sp[1], sp.at(-2), sp.at(-1)], [0, 0, 20, 5]); // passes through the ends
assert.equal(iconPx(1), 18);
assert.ok(iconPx(MID_RPX) >= 28 && iconPx(NEAR_RPX) >= iconPx(NEAR_RPX - 1) && iconPx(40 * 25) === 64); // capped at the closest zoom
assert.deepEqual([crowd(1), crowd(MID_RPX), crowd(NEAR_RPX)], [1, 2, 3]);
for (let i = 0; i < 50; i++) { const h = hash01(i, 3); assert.ok(h >= 0 && h < 1); }

// --- wildlife.json -----------------------------------------------------------------------------------------------------
const D = JSON.parse(readFileSync(new URL("../../../data/wildlife.json", import.meta.url)));
const sources = new Set(D.sources);
const sites = new Map(D.sites.map((s) => [s.id, s])), regions = new Map(D.regions.map((r) => [r.id, r]));
const species = new Map(D.species.map((s) => [s.id, s]));
const okMonths = (ms) => Array.isArray(ms) && ms.length && ms.every((m) => Number.isInteger(m) && m >= 1 && m <= 12) && new Set(ms).size === ms.length;
const cited = (c, what) => {
  assert.ok(c && c.q && c.url && c.license && sources.has(c.source), `${what}: a quote, a URL, a licence and a listed source`);
};
for (const s of D.sites) assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y) && s.vi && s.en && s.place, `site ${s.id}`);
for (const s of D.species) {
  assert.ok(s.vi && s.en && s.sci && s.iucn?.code && s.iucn.vi && s.iucn.en && s.sprite && s.act, `species ${s.id}`);
  assert.equal(s.sensitive, s.iucn.code === "CR" || s.iucn.code === "EN", `${s.id}: sensitive = IUCN CR / EN`);
  if (s.behaviour) cited(s.behaviour.cite, `${s.id} behaviour`);
  assert.ok(D.links.some((l) => l.sp === s.id), `${s.id} is somewhere`);
}
for (const l of D.links) {
  const s = species.get(l.sp);
  assert.ok(s, `link species ${l.sp}`);
  assert.ok(!!l.site !== !!l.region, `${l.sp}: at a site or a region, not both`);
  assert.ok(l.site ? sites.has(l.site) : regions.has(l.region), `${l.sp}: its place exists`);
  if (l.how === "quote") cited(l.cite, `${l.sp} at ${l.site || l.region}`);
  else assert.ok(l.how === "gbif" && l.gbif >= 3, `${l.sp}: quote or ≥3 GBIF records`);
  if (s.sensitive) assert.equal(l.how, "quote", `${l.sp}: sensitive, never placed from GBIF records`);
  if (s.generalise === "region") assert.ok(l.region && !l.site, `${l.sp}: generalised to a region`);
  if (l.months) { assert.ok(okMonths(l.months), `${l.sp} months`); cited(l.season_cite || l.cite, `${l.sp} season`); }
  if (l.peak) assert.ok(okMonths(l.peak) && l.peak.every((m) => l.months.includes(m)), `${l.sp}: peak inside the season`);
}
// no precise coordinate of any occurrence: only places (sites, regions) carry x / y
const text = JSON.stringify(D);
assert.ok(!/"(decimalLatitude|decimalLongitude|lat|lon|lng)"/.test(text), "no occurrence coordinates in the file");
for (const k of ["saola", "snub_monkey"]) assert.equal(species.get(k)?.generalise, "region", `${k}: generalised to provinces`);
assert.ok(!/ebird/i.test(JSON.stringify(D.gbif.datasets.map((d) => d.title))), "no eBird dataset");

const M = new Map(D.migrations.map((m) => [m.id, m]));
for (const m of D.migrations) {
  assert.ok(okMonths(m.months) && m.paths?.length && m.vi && m.en && m.sprite, `migration ${m.id}`);
  cited(m.cite, `migration ${m.id}`);
  for (const st of m.stops || []) {
    assert.ok(sites.has(st.site), `${m.id} stop ${st.site}`);
    assert.ok(okMonths(st.months) && st.months.every((x) => m.months.includes(x)), `${m.id} stop ${st.site}: months inside the migration's`);
    if (st.how === "quote") cited(st.cite, `${m.id} stop ${st.site}`);
  }
}
// the timings the brief names, each against its source
const same = (a, b) => assert.deepEqual([...a].sort((x, y) => x - y), [...b].sort((x, y) => x - y));
same(M.get("eaaf").months, [10, 11, 12, 1, 2, 3, 4]); // Xuân Thủy: "từ tháng 10, 11 đến tháng 3, 4 năm sau"
assert.deepEqual(M.get("eaaf").stops.map((s) => s.site).sort(), ["can_gio", "tien_hai", "xuan_thuy"]);
same(M.get("sarus").months, [12, 1, 2, 3, 4, 5]); // Tràm Chim, dry season
assert.ok(M.get("sarus").months.every((m) => m === 12 || m <= 5), "sarus cranes only in the dry season");
same(M.get("turtles").months, [4, 5, 6, 7, 8, 9, 10]); // Côn Đảo: "tháng 4 đến tháng 10, cao điểm là tháng 7 đến tháng 9"
same(M.get("turtles").peak, [7, 8, 9]);
assert.deepEqual(M.get("turtles").hours, [0, 5]);
assert.match(M.get("turtles").cite.q, /nửa đêm đến rạng sáng/);
const linh = M.get("ca_linh");
same(Object.keys(linh.level).map(Number), linh.months); // a flood level for every month of the season
assert.ok(Object.values(linh.level).every((v) => v > 0 && v <= 1) && linh.level["10"] === Math.max(...Object.values(linh.level)));
console.log("wildlife ok:", D.species.length, "species,", D.sites.length, "sites,", D.links.length, "links,", D.migrations.length, "migrations");
