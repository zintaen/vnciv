// node web/js/ext/story/reel.test.mjs: the journeys build from the real chapters, tour stops and borders frames; every
// journey lasts 60–90 s, its shots carry facts and sources, the timing adds up and locate() finds the right shot.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildChapters } from "./chapters.js";
import { buildStops } from "../tour/stops.js";
import { makeGrid } from "../../hex.js";
import { buildJourneys, timing, locate, flyMs, clock, filter, catOf, CATS, MIN_S, MAX_S, hourOf, beatAt } from "./reel.js";

const load = (n) => JSON.parse(readFileSync(new URL(`../../../data/${n}.json`, import.meta.url)));
const raw = load("world"), grid = makeGrid(raw.grid);
const D = { N: load("nation"), states: load("states"), raw, grid, lenses: load("lenses"), cities: load("cities"), sealevel: load("sealevel"),
  geo: load("geo"), wonders: load("wonders"), places: load("places"), ethnic: load("ethnic"), sources: load("sources"), living: load("living") };
const chapters = buildChapters(D);
const stops = buildStops({ cities: D.cities, wonders: D.wonders, places: D.places, world: raw, lenses: D.lenses, grid });
const js = buildJourneys({ chapters, stops });

// one journey per chapter, plus the flight; present-day only (no history, boundaries or storm journeys)
assert.equal(js.length, chapters.length + 1);
assert.equal(js[0].id, "fly");
for (const c of chapters) assert.ok(js.some((j) => j.id === c.id && j.shots.length === c.steps.length), c.id);
assert.equal(js[0].shots.length, stops.length);
for (const id of ["borders", "yagi", "p34", "thongnhat"]) assert.ok(!js.some((j) => j.id === id), id);
const cats = new Set(CATS.map((c) => c[0]));
for (const j of js) {
  assert.ok(cats.has(j.cat), `${j.id}: ${j.cat}`);
  assert.ok(j.title && j.blurb, j.id);
  const tm = timing(j.shots);
  assert.ok(tm.total >= MIN_S * 1000 - 5 && tm.total <= MAX_S * 1000 + 5, `${j.id}: ${tm.total} ms`);
  assert.equal(tm.durs.reduce((a, b) => a + b, 0), tm.total);
  assert.ok(tm.durs.every((d) => d >= 3000), `${j.id}: a shot under 3 s`);
  for (const [k, s] of j.shots.entries()) {
    assert.ok(s.title && s.facts.length >= 1, `${j.id}#${k}`);
    for (const f of s.facts) assert.ok(typeof f === "string" && !/undefined|NaN|null|\{\w+\}/.test(f), `${j.id}#${k}: ${f}`);
    assert.ok(s.cite.length >= 1 && s.cite.every((c) => c.label), `${j.id}#${k}: cite`);
    // a chapter's sources are links; the flight's facts are the map's own data
    if (j.kind !== "fly") assert.ok(s.cite.some((c) => /^https:\/\//.test(c.url)), `${j.id}#${k}: no source link`);
    assert.ok(s.cam || s.fit, `${j.id}#${k}: no camera`);
    // locate: the shot's start and its middle belong to it
    assert.equal(locate(tm, tm.starts[k]).k, k);
    assert.equal(locate(tm, tm.starts[k] + tm.durs[k] / 2).k, k);
    assert.ok(flyMs(5, tm.durs[k]) <= tm.durs[k] * 0.45 + 1e-9);
  }
  assert.ok(hourOf(j) >= 0 && hourOf(j) < 24);
}
assert.equal(locate(timing(js[0].shots), 1e9).k, js[0].shots.length - 1);
assert.equal(clock(75000), "1:15");
assert.equal(catOf({ id: "mekong", theme: "nature" }), "fly");
assert.equal(catOf({ id: "rice", theme: "nature" }), "occasion");
assert.equal(catOf({ id: "tet", theme: "occasion" }), "occasion");
// every category has a journey (an empty one would be a dead filter)
for (const [c] of CATS) assert.ok(js.some((j) => j.cat === c), c);
// search ignores accents and case; a category filters
assert.ok(filter(js, "tet nguyen dan").some((j) => j.id === "tet"));
assert.ok(filter(js, "", "occasion").every((j) => j.cat === "occasion"));
assert.ok(filter(js, "", "occasion").some((j) => j.id === "rice"));
assert.equal(filter(js, "zzzz").length, 0);
if (process.argv.includes("-v")) for (const j of js) console.log(j.id, j.cat, j.shots.length, clock(timing(j.shots).total), "|", j.title);
console.log(`journeys ok (${js.length})`);

// beats: establish during the flight, then focus → event → consequence; the event runs 0 → 1; a still is the end state
assert.deepEqual(beatAt(500, 8000, 2000), { beat: 0, ev: 0 });
assert.equal(beatAt(2500, 8000, 2000).beat, 1);
assert.ok(beatAt(5000, 8000, 2000).beat === 2 && beatAt(5000, 8000, 2000).ev > 0 && beatAt(5000, 8000, 2000).ev < 1);
assert.deepEqual(beatAt(7900, 8000, 2000), { beat: 3, ev: 1 });
assert.deepEqual(beatAt(0, 8000, 2000, true), { beat: 3, ev: 1 });
