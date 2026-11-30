// node web/js/ext/story/story.test.mjs [-v]: every chapter builds from web/data with real numbers on every step.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildChapters } from "./chapters.js";
import { makeGrid } from "../../hex.js";
import { pairRows, ROWS } from "./pair.js";

const load = (n) => JSON.parse(readFileSync(new URL(`../../../data/${n}.json`, import.meta.url)));
const raw = load("world");
const D = { T: load("timeline"), N: load("nation"), states: load("states"), raw, grid: makeGrid(raw.grid), lenses: load("lenses"),
  cities: load("cities"), history: load("history"), merger: load("merger"), disasters: load("disasters"), sealevel: load("sealevel"),
  roads: load("living_roads"), built: load("living_built"), geo: load("geo"), forest: load("forest_loss"), wonders: load("wonders"),
  places: load("places"), ethnic: load("ethnic"), sources: load("sources"), living: load("living"), borders: load("borders_history") };
const ch = buildChapters(D);
const IDS = ["doimoi", "mekong", "yagi", "p34", "bachdang", "thanglong", "railway", "expressway", "bacninh", "hcmc", "forest",
  "unesco", "sea", "ageing", "floods", "highlands", "rice", "tet", "quockhanh", "thongnhat", "bao2025"];
assert.deepEqual(ch.map((c) => c.id), IDS.filter((id) => ch.some((c) => c.id === id)), "order");
for (const id of IDS) assert.ok(ch.some((c) => c.id === id), `chapter ${id} has fewer than 4 steps`);
// every toggle a step switches on is a real map toggle (the ids app.ui.mapToggles() lists)
const TOGGLES = new Set("resources motion roads rail hubs trade military wonders places communes relics worship hospitals universities markets beaches reserves metro bridges sealevel ambient traffic daynight rivers peaks passes lakes gates parks crafts battles festivals trees homes seasons boats tet growth split weather".split(" "));
const THEMES = new Set(["history", "growth", "nature", "people", "occasion"]);
const histIds = new Set(D.history.events.map((e) => e.id));
const storyIds = new Set(D.history.events.flatMap((e) => e.story || []));
for (const id of storyIds) assert.ok(IDS.includes(id), `history.json story id ${id} is not a chapter`);
const lensIds = new Set(D.lenses.lenses.map((l) => l.id));
const abbr = new Set(D.states.map((s) => s.abbr));
for (const c of ch) {
  assert.ok(c.title && c.blurb && c.steps.length >= 4 && c.steps.length <= 8, `${c.id}: ${c.steps.length} steps`);
  assert.ok(THEMES.has(c.theme), `${c.id}: theme ${c.theme}`);
  for (const e of c.events || []) assert.ok(histIds.has(e), `${c.id}: event ${e}`);
  if (c.theme === "occasion") assert.ok(/^\d{4}-\d\d-\d\d$/.test(c.next) && typeof c.soon === "boolean", `${c.id}: next ${c.next}`);
  for (const [i, s] of c.steps.entries()) {
    const id = `${c.id}#${i + 1}`;
    assert.ok(s.title, id);
    assert.ok(s.facts.length >= 1 && s.facts.length <= 2, `${id}: ${s.facts.length} facts`);
    for (const f of s.facts) assert.ok(typeof f === "string" && !/undefined|NaN|null|Infinity|\{\w+\}/.test(f), `${id}: ${f}`);
    assert.ok(s.lens === null || lensIds.has(s.lens), `${id}: lens ${s.lens}`);
    const stormYears = s.lens === "disasters" ? D.T.storms.map((x) => x.season) : [];
    assert.ok(s.year === null || D.T.years.includes(s.year) || stormYears.includes(s.year), `${id}: year ${s.year}`);
    for (const l of s.layers) assert.ok(TOGGLES.has(l), `${id}: layer ${l}`);
    assert.ok([null, "storm", "merger", "growth", "forest"].includes(s.replay), `${id}: replay ${s.replay}`);
    assert.ok(s.cam || s.fit, `${id}: no camera`);
    for (const a of [...(s.fit || []), ...(s.hl || [])]) assert.ok(abbr.has(a), `${id}: ${a}`);
    assert.ok(s.cite.length >= 1 && s.cite.every((x) => /^https:\/\//.test(x.url) && x.label), `${id}: cite`);
    if (s.replay === "storm") assert.equal(D.T.storms[s.storm]?.season, s.year, `${id}: storm ${s.storm}`);
  }
}
// the merger steps cross from 63 to 34 (the replay plays on the crossing)
for (const c of ch) c.steps.forEach((s, i) => { if (s.replay === "merger") assert.equal(s.year, 2025, `${c.id}#${i + 1}`); });
// two provinces: every row has both values formatted (or "–"), bars in 0..1, a year label
const st = (a) => D.states.find((s) => s.abbr === a);
const rows = pairRows(st("AGI"), st("HCM"));
assert.ok(rows.length >= ROWS.length - 2, `${rows.length} rows`);
for (const r of rows) {
  for (const s of [r.a, r.b]) { assert.ok(s.text && !/NaN|undefined/.test(s.text), r.field); assert.ok(s.w >= 0 && s.w <= 1, r.field); }
  assert.ok(r.year, `${r.field}: no year`);
}
assert.equal(rows.find((r) => r.field === "poverty").better, rows.find((r) => r.field === "poverty").a.v < rows.find((r) => r.field === "poverty").b.v ? "a" : "b");
// the HCM chapter's "most populous province" step and the ranked former-province lenses (never a mean of several)
assert.equal([...D.states].sort((x, y) => y.population - x.population)[0].abbr, "HCM", "HCM is not the most populous");
const agMax = Math.max(...D.lenses.lenses.find((l) => l.id === "ageing_index").values.filter((v) => v != null)).toFixed(1);
for (const s of ch.find((c) => c.id === "ageing")?.steps || []) if (s.lens === "ageing_index") assert.ok(s.facts[0].includes(agMax) || s.facts[0].includes(agMax.replace(".", ",")), s.facts[0]);
if (process.argv.includes("-v")) for (const c of ch) { console.log("##", c.title); for (const s of c.steps) console.log(" -", s.title, "|", s.facts.join(" | ")); }
// occasions: the picker's window (Tết from 30 days before to 7 after; a fixed day from 14 before to 3 after)
{
  const { occasion, vnDay } = await import("./occasions.js");
  const tet = Object.values(D.living.tet.dates).sort();
  assert.deepEqual(occasion(tet, "2027-01-10", 30, 7), { next: "2027-02-06", soon: true });
  assert.deepEqual(occasion(tet, "2026-11-29", 30, 7), { next: "2027-02-06", soon: false });
  assert.deepEqual(occasion(tet, "2026-02-20", 30, 7), { next: "2026-02-17", soon: true });
  assert.equal(vnDay(Date.parse("2026-09-01T17:30:00Z")), "2026-09-02"); // 00:30 in Vietnam
  const near = buildChapters({ ...D, now: Date.parse("2027-01-20T00:00:00Z") });
  assert.ok(near.find((c) => c.id === "tet").soon && !near.find((c) => c.id === "quockhanh").soon);
  // the 2025 count matches disasters.json (same rule)
  assert.ok(ch.find((c) => c.id === "bao2025").steps[0].title.startsWith(String(D.disasters.typhoons.national.by_year.find((b) => b.year === 2025).storms)));
}
console.log("story ok");
// "(former province)" never follows a province that is unchanged since 2025 (Điện Biên tops poverty at the 63 level)
for (const n of ["Điện Biên", "Lai Châu", "Sơn La", "Cao Bằng", "Lạng Sơn", "Nghệ An", "Hà Tĩnh", "Thanh Hóa", "Quảng Ninh", "Hà Nội", "Huế"])
  for (const c of ch) for (const s of c.steps) for (const f of s.facts) assert.ok(!f.includes(`${n} (tỉnh cũ)`) && !f.includes(`${n} (former province)`), f);
// the journey stage (stage.js) draws only what the steps carry from the files: an event's history.json position, the
// expressway links that opened in the step's years, the flood cells, the festival places
{
  const evIds = new Set(D.history.events.filter((e) => e.x != null).map((e) => `${e.x},${e.y}`));
  const steps = ch.flatMap((c) => c.steps);
  const evs = steps.filter((s) => s.ev);
  assert.ok(evs.length >= 20 && evs.every((s) => evIds.has(`${s.ev.x},${s.ev.y}`) && s.ev.date), `${evs.length} event steps`);
  const grows = ch.find((c) => c.id === "expressway").steps.filter((s) => s.grow);
  assert.ok(grows.length >= 3 && grows.every((s) => s.grow.links.length && s.grow.km > 0 && s.grow.links.every((l) => l[2] > s.grow.from && l[2] <= s.grow.to)));
  assert.deepEqual(steps.find((s) => s.area)?.area, D.living.flood.cells);
  assert.ok(steps.find((s) => s.pts)?.pts.every((p) => D.geo.festivals.some((f) => f.x === p.x && f.y === p.y)));
}
console.log("stage data ok");
