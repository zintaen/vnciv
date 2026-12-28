// node web/js/ext/story/story.test.mjs [-v]: every chapter builds from web/data with real numbers on every step.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildChapters } from "./chapters.js";
import { makeGrid } from "../../hex.js";
import { pairRows, ROWS } from "./pair.js";

const load = (n) => JSON.parse(readFileSync(new URL(`../../../data/${n}.json`, import.meta.url)));
const raw = load("world");
const D = { N: load("nation"), states: load("states"), raw, grid: makeGrid(raw.grid), lenses: load("lenses"),
  cities: load("cities"), sealevel: load("sealevel"), geo: load("geo"), places: load("places"), ethnic: load("ethnic"),
  sources: load("sources"), living: load("living") };
const ch = buildChapters(D);
// present-day chapters only (the history chapters went with the year bar, owner 2026-11-30)
const IDS = ["mekong", "sea", "highlands", "rice", "tet"];
assert.deepEqual(ch.map((c) => c.id), IDS, "chapters");
// every toggle a step switches on is a real map toggle (the ids app.ui.mapToggles() lists)
const TOGGLES = new Set("resources motion roads rail hubs trade military wonders places communes relics worship hospitals universities markets beaches reserves metro bridges sealevel ambient traffic daynight rivers peaks passes lakes gates parks crafts battles festivals trees homes seasons boats tet split weather".split(" "));
const THEMES = new Set(["nature", "people", "occasion"]);
const lensIds = new Set(D.lenses.lenses.map((l) => l.id));
const abbr = new Set(D.states.map((s) => s.abbr));
for (const c of ch) {
  assert.ok(c.title && c.blurb && c.steps.length >= 4 && c.steps.length <= 8, `${c.id}: ${c.steps.length} steps`);
  assert.ok(THEMES.has(c.theme), `${c.id}: theme ${c.theme}`);
  if (c.theme === "occasion") assert.ok(/^\d{4}-\d\d-\d\d$/.test(c.next) && typeof c.soon === "boolean", `${c.id}: next ${c.next}`);
  for (const [i, s] of c.steps.entries()) {
    const id = `${c.id}#${i + 1}`;
    assert.ok(s.title, id);
    assert.ok(s.facts.length >= 1 && s.facts.length <= 2, `${id}: ${s.facts.length} facts`);
    for (const f of s.facts) assert.ok(typeof f === "string" && !/undefined|NaN|null|Infinity|\{\w+\}/.test(f), `${id}: ${f}`);
    assert.ok(s.lens === null || lensIds.has(s.lens), `${id}: lens ${s.lens}`);
    assert.ok(!("year" in s) && !("replay" in s) && !("ev" in s) && !("grow" in s), `${id}: a history field`);
    for (const l of s.layers) assert.ok(TOGGLES.has(l), `${id}: layer ${l}`);
    assert.ok(s.cam || s.fit, `${id}: no camera`);
    for (const a of [...(s.fit || []), ...(s.hl || [])]) assert.ok(abbr.has(a), `${id}: ${a}`);
    assert.ok(s.cite.length >= 1 && s.cite.every((x) => /^https:\/\//.test(x.url) && x.label), `${id}: cite`);
  }
}
// two provinces: every row has both values formatted (or "–"), bars in 0..1, a year label
const st = (a) => D.states.find((s) => s.abbr === a);
const rows = pairRows(st("AGI"), st("HCM"));
assert.ok(rows.length >= ROWS.length - 2, `${rows.length} rows`);
for (const r of rows) {
  for (const s of [r.a, r.b]) { assert.ok(s.text && !/NaN|undefined/.test(s.text), r.field); assert.ok(s.w >= 0 && s.w <= 1, r.field); }
  assert.ok(r.year, `${r.field}: no year`);
}
assert.equal(rows.find((r) => r.field === "poverty").better, rows.find((r) => r.field === "poverty").a.v < rows.find((r) => r.field === "poverty").b.v ? "a" : "b");
if (process.argv.includes("-v")) for (const c of ch) { console.log("##", c.title); for (const s of c.steps) console.log(" -", s.title, "|", s.facts.join(" | ")); }
// occasions: the picker's window (Tết from 30 days before to 7 after)
{
  const { occasion, vnDay } = await import("./occasions.js");
  const tet = Object.values(D.living.tet.dates).sort();
  assert.deepEqual(occasion(tet, "2027-01-10", 30, 7), { next: "2027-02-06", soon: true });
  assert.deepEqual(occasion(tet, "2026-11-29", 30, 7), { next: "2027-02-06", soon: false });
  assert.deepEqual(occasion(tet, "2026-02-20", 30, 7), { next: "2026-02-17", soon: true });
  assert.equal(vnDay(Date.parse("2026-09-01T17:30:00Z")), "2026-09-02"); // 00:30 in Vietnam
  const near = buildChapters({ ...D, now: Date.parse("2027-01-20T00:00:00Z") });
  assert.ok(near.find((c) => c.id === "tet").soon);
}
console.log("story ok");
// "(former province)" never follows a province that is unchanged since 2025 (Điện Biên tops poverty at the 63 level)
for (const n of ["Điện Biên", "Lai Châu", "Sơn La", "Cao Bằng", "Lạng Sơn", "Nghệ An", "Hà Tĩnh", "Thanh Hóa", "Quảng Ninh", "Hà Nội", "Huế"])
  for (const c of ch) for (const s of c.steps) for (const f of s.facts) assert.ok(!f.includes(`${n} (tỉnh cũ)`) && !f.includes(`${n} (former province)`), f);
// the journey stage (stage.js) draws only what the steps carry from the files: the flood cells, the festival places
{
  const steps = ch.flatMap((c) => c.steps);
  assert.deepEqual(steps.find((s) => s.area)?.area, D.living.flood.cells);
  assert.ok(steps.find((s) => s.pts)?.pts.every((p) => D.geo.festivals.some((f) => f.x === p.x && f.y === p.y)));
}
console.log("stage data ok");
