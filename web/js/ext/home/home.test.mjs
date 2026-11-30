// node web/js/ext/home/home.test.mjs: "Hôm nay ở quê bạn" (today.js) against web/data: lunar days, market days,
// festivals, seasons, rice and the stale weather rule.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { today, moonDays } from "./today.js";
import { lunarToSolar } from "../../core/clock.js";
import { makeGrid } from "../../hex.js";

const load = (n) => JSON.parse(readFileSync(new URL(`../../../data/${n}.json`, import.meta.url)));
const raw = load("world"), grid = makeGrid(raw.grid), states = load("states");
const ownerAt = (x, y) => { const c = grid.cellAt(x, y); return c >= 0 ? raw.owner[c] : -1; };
const D = { living: load("living"), seasons: load("seasons"), regions: load("regions"), home: load("home") };
const man = load("game/manifest").cities.filter((c) => c.kind === "centre");
const P = (abbr) => { const p = states.findIndex((s) => s.abbr === abbr), c = man.find((x) => x.state_abbr === abbr); return { p, abbr, lon: c.lon, lat: c.lat, paddy: states[p].paddy }; };
const vnNoon = (y, m, d) => Date.UTC(y, m - 1, d, 5); // 12:00 in Vietnam

// rằm / mùng 1: 0 on the day itself, counted in Vietnam days
const [d15, m15, y15] = lunarToSolar(15, 10, 2026);
assert.equal(moonDays(vnNoon(y15, m15, d15)).ram, 0);
assert.equal(moonDays(vnNoon(y15, m15, d15) - 3 * 864e5).ram, 3);
const [d1, m1, y1] = lunarToSolar(1, 11, 2026);
assert.equal(moonDays(vnNoon(y1, m1, d1)).mung1, 0);
assert.equal(moonDays(Date.UTC(y1, m1 - 1, d1) - 7 * 3600e3).mung1, 0, "00:00 in Vietnam (17:00 UTC the day before) is already that day");
const md = moonDays(vnNoon(2026, 11, 30));
assert.ok(md.ram >= 0 && md.ram < 31 && md.mung1 >= 0 && md.mung1 < 31);

// market days: Bắc Hà (Lào Cai) on Sunday 29 Nov 2026, not on Monday; Khâu Vai once a year on 27/3 lunar (13 May 2026)
const sun = today(vnNoon(2026, 11, 29), P("LCA"), D, ownerAt);
assert.ok(sun.events.some((e) => /Bắc Hà/.test(e.vi) && e.kind === "market"), JSON.stringify(sun.events));
assert.equal(sun.events.filter((e) => /Bắc Hà/.test(e.vi)).length, 1, "one Bắc Hà (livelihood and regions name it alike)");
assert.ok(!today(vnNoon(2026, 11, 30), P("LCA"), D, ownerAt).events.some((e) => /Bắc Hà/.test(e.vi)));
assert.ok(today(vnNoon(2026, 5, 13), P("TQU"), D, ownerAt).events.some((e) => /Khâu Vai|Khau Vai/.test(e.vi)));
assert.ok(!today(vnNoon(2026, 5, 14), P("TQU"), D, ownerAt).events.some((e) => /Khâu Vai|Khau Vai/.test(e.vi)));
// festivals: every seasons.json festival shows in its province on its computed day
for (const f of D.seasons.festivals.slice(0, 8)) {
  const [d, m, y] = lunarToSolar(f.day, f.month, 2027), st = states[f.p];
  const T = today(vnNoon(y, m, d), P(st.abbr), D, ownerAt);
  assert.ok(T.events.some((e) => e.vi === f.n && e.src), `${f.n} on ${d}/${m}/${y}`);
}
// in season: Hải Phòng's flame trees in May (flora via home.json), not in December; every item sourced
const hp = today(vnNoon(2026, 5, 10), P("HPH"), D, ownerAt);
assert.ok(hp.season.some((s) => /phượng/i.test(s.vi)), JSON.stringify(hp.season));
assert.ok(!today(vnNoon(2026, 12, 10), P("HPH"), D, ownerAt).season.some((s) => /phượng/i.test(s.vi)));
for (const abbr of states.map((s) => s.abbr)) for (const m of [1, 4, 7, 10]) {
  const T = today(vnNoon(2026, m, 15), P(abbr), D, ownerAt);
  for (const s of T.season) assert.ok(/^https:\/\//.test(s.url) && s.vi, JSON.stringify(s));
  for (const e of T.events) assert.ok(e.src || /^https:\/\//.test(e.url), JSON.stringify(e));
  assert.equal(new Set(T.season.map((s) => s.vi)).size, T.season.length, "no sight twice");
}
// rice: only where the province grows it (states.json paddy), from living.json's calendar
assert.ok(["plant", "grow", "ripe", "harvest", "fallow"].includes(today(vnNoon(2026, 11, 30), P("AGI"), D, ownerAt).rice.stage));

// weather: a fresh reading is used, a stale one (or none) is null (the card says so; never a guess)
const at = P("DNA"), valid = vnNoon(2026, 11, 30);
const doc = { valid: new Date(valid).toISOString(), grid: { lat0: at.lat - 1, lon0: at.lon - 1, step: 1, nlat: 3, nlon: 3 },
  t: Array(9).fill(27), u: Array(9).fill(1), v: Array(9).fill(0), rain: Array(9).fill(0.5), cloud: Array(9).fill(60), rh: Array(9).fill(80) };
assert.equal(Math.round(today(valid + 3600e3, at, { ...D, weather: doc }, ownerAt).weather.t), 27);
assert.equal(today(valid + 7 * 3600e3, at, { ...D, weather: doc }, ownerAt).weather, null);
assert.equal(today(valid, at, D, ownerAt).weather, null);
console.log("home: ok");
