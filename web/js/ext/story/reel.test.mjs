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
const D = { T: load("timeline"), N: load("nation"), states: load("states"), raw, grid, lenses: load("lenses"),
  cities: load("cities"), history: load("history"), merger: load("merger"), disasters: load("disasters"), sealevel: load("sealevel"),
  roads: load("living_roads"), built: load("living_built"), geo: load("geo"), forest: load("forest_loss"), wonders: load("wonders"),
  places: load("places"), ethnic: load("ethnic"), sources: load("sources"), living: load("living"), borders: load("borders_history") };
const chapters = buildChapters(D);
const stops = buildStops({ cities: D.cities, wonders: D.wonders, places: D.places, world: raw, lenses: D.lenses, grid });
const frames = D.borders.frames;
const js = buildJourneys({ chapters, stops, frames });

// one journey per chapter, plus the flight and the borders
assert.equal(js.length, chapters.length + 2);
assert.deepEqual(js.slice(0, 2).map((j) => j.id), ["fly", "borders"]);
for (const c of chapters) assert.ok(js.some((j) => j.id === c.id && j.shots.length === c.steps.length), c.id);
assert.equal(js[0].shots.length, stops.length);
assert.equal(js[1].shots.length, frames.length);
// the four the brief names
for (const id of ["fly", "yagi", "p34", "borders"]) assert.ok(js.some((j) => j.id === id), id);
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
    // a chapter's and a frame's sources are links; the flight's facts are the map's own data
    if (j.kind !== "fly") assert.ok(s.cite.some((c) => /^https:\/\//.test(c.url)), `${j.id}#${k}: no source link`);
    assert.ok(s.cam || s.fit || s.frame != null, `${j.id}#${k}: no camera`);
    // locate: the shot's start and its middle belong to it
    assert.equal(locate(tm, tm.starts[k]).k, k);
    assert.equal(locate(tm, tm.starts[k] + tm.durs[k] / 2).k, k);
    assert.ok(flyMs(5, tm.durs[k]) <= tm.durs[k] * 0.45 + 1e-9);
  }
  assert.ok(hourOf(j) >= 0 && hourOf(j) < 24);
}
// the borders frames keep their legal sources
assert.ok(js[1].shots.every((s, k) => s.cite.some((c) => c.url === frames[k].legal[0].url)));
// the 1954–1975 frames (North only) say the South is not digitised
assert.ok(frames.some((f) => f.line17) && js[1].shots.every((s, k) => s.facts.some((x) => /not digitised|chưa được số hóa/.test(x)) === !!frames[k].line17));
assert.equal(locate(timing(js[0].shots), 1e9).k, js[0].shots.length - 1);
assert.equal(clock(75000), "1:15");
assert.equal(catOf({ id: "yagi", theme: "nature" }), "hazard");
assert.equal(catOf({ id: "tet", theme: "occasion" }), "occasion");
// search ignores accents and case; a category filters
assert.ok(filter(js, "bao yagi").some((j) => j.id === "yagi"));
assert.ok(filter(js, "", "borders").every((j) => j.cat === "borders"));
assert.ok(filter(js, "", "borders").some((j) => j.id === "p34"));
assert.equal(filter(js, "zzzz").length, 0);
// the borders journey without its file yet: listed, no shots
assert.equal(buildJourneys({ chapters, stops }).find((j) => j.id === "borders").shots.length, 0);
if (process.argv.includes("-v")) for (const j of js) console.log(j.id, j.cat, j.shots.length, clock(timing(j.shots).total), "|", j.title);
console.log(`journeys ok (${js.length})`);

// beats: establish during the flight, then focus → event → consequence; the event runs 0 → 1; a still is the end state
assert.deepEqual(beatAt(500, 8000, 2000), { beat: 0, ev: 0 });
assert.equal(beatAt(2500, 8000, 2000).beat, 1);
assert.ok(beatAt(5000, 8000, 2000).beat === 2 && beatAt(5000, 8000, 2000).ev > 0 && beatAt(5000, 8000, 2000).ev < 1);
assert.deepEqual(beatAt(7900, 8000, 2000), { beat: 3, ev: 1 });
assert.deepEqual(beatAt(0, 8000, 2000, true), { beat: 3, ev: 1 });
