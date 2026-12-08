// node web/js/core/clock.test.mjs — the world clock: Vietnam time, lunar day, rice stage, festivals, live weather.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { vnTimeText, vnTimeLabel, freshWeather, vnParts, vnHour, riceAt, festivalsOn, weatherAt, pickHour, fetchWeather, freshDoc, worldAt, rainLevel, STAGE_COLOR, tetDate, lunarToSolar, solarToLunar, lunarDate, solarOf } from "./clock.js";
import { lunarDay } from "./moon.js";

const data = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}`, import.meta.url)));
const L = data("living.json"), S = data("seasons.json");
const W = JSON.parse(readFileSync(new URL("../../../tests/fixtures/weather_now.json", import.meta.url)));

const ms = Date.parse("2026-02-16T16:30:00Z"); // 23:30 on 16 Feb in Vietnam: Tết eve of 2026
assert.deepEqual(vnParts(ms), { y: 2026, m: 2, d: 16, wd: 1, h: 23.5 });
assert.equal(vnHour(ms), 23.5);
assert.equal(vnTimeText(ms), "23:30 giờ VN"); assert.equal(vnTimeText(ms, "en"), "23:30 VN time"); // whatever the device's zone
assert.equal(vnTimeLabel("vi"), "giờ Việt Nam (UTC+7)");
const w = worldAt(ms, { lon: 105.85, lat: 21.03 }, { living: L, seasons: S, weather: W });
assert.equal(w.tetEve, 2026);
assert.equal(w.rice.region, "north"); assert.ok(STAGE_COLOR[w.rice.stage]);
assert.equal(riceAt(ms, 10.03, L).region, "south");
assert.equal(worldAt(ms + 864e5, { lon: 105.85, lat: 21.03 }, { living: L }).lunarDay, 1, "mùng 1 Tết");
// festivals: a listed solar date gives that festival
const f = S.festivals.find((x) => x.solar?.["2026"]);
assert.ok(festivalsOn(Date.parse(`${f.solar["2026"]}T05:00:00+07:00`), S).some((x) => x.n === f.n));
assert.equal(festivalsOn(ms, null).length, 0);
// weather from the GFS fixture: a value inside Vietnam, null outside the grid
const at = Date.parse(W.valid), hnW = weatherAt(W, 105.85, 21.03, at), hn = hnW.value;
assert.ok(hn && Number.isFinite(hn.t) && hn.t > -10 && hn.t < 45 && hn.mm >= 0 && hn.cloud >= 0 && !hnW.stale);
assert.equal(weatherAt(W, -40, 60, at).value, null); assert.equal(weatherAt(W, -40, 60, at).stale, true);
// stale (the model's valid time 7 h away) or missing ⇒ the neutral state, never a guess
assert.equal(weatherAt(W, 105.85, 21.03, at + 7 * 3600e3).stale, true);
assert.equal(freshWeather(weatherAt(W, 105.85, 21.03, at + 7 * 3600e3)), null);
assert.equal(freshWeather(weatherAt(null, 105.85, 21.03, at)), null);
// hourly series: the entry nearest now is used; stale only when none is within 1 h; a file without series is unchanged
const hr = (h) => new Date(at + h * 3600e3).toISOString().replace(".000", ""), tOf = (d) => weatherAt(d, 105.85, 21.03, at + 5.2 * 3600e3);
const WS = { ...W, series: [1, 2, 3, 4, 5, 6].map((h) => ({ ...W, valid: hr(h), t: W.t.map((x) => x + h) })) };
assert.equal(pickHour(WS, at + 5.2 * 3600e3).valid, hr(5));
assert.ok(!tOf(WS).stale && Math.abs(tOf(WS).value.t - hn.t - 5) < 1e-6);
assert.equal(weatherAt(WS, 105.85, 21.03, at + 8 * 3600e3).stale, true); // 2 h past the last entry
assert.equal(freshDoc(WS, at + 8 * 3600e3), null); assert.ok(freshDoc(WS, at + 6.4 * 3600e3));
assert.equal(pickHour(W, at), W);
// series.json is fetched only when now.json is more than 1 h from now
const urls = [], fake = (named) => (u) => (urls.push(u), Promise.resolve({ ok: true, json: async () => (u.endsWith("series.json") ? { series: WS.series } : named ? { ...W, series: "series.json" } : W) }));
assert.equal((await fetchWeather(fake(true), {}, at + 0.5 * 3600e3)).series, "series.json"); assert.equal(urls.length, 1); // fresh: no request
assert.equal((await fetchWeather(fake(false), {}, at + 5 * 3600e3)).series, undefined); assert.equal(urls.length, 2); // old file, no series named: no request (the 400 from the live bucket)
assert.equal((await fetchWeather(fake(true), {}, at + 5 * 3600e3)).series.length, 6); assert.equal(urls.length, 4);
assert.equal(rainLevel(0), 0); assert.equal(rainLevel(20), 1);
// same place + time ⇒ same answer (both views)
assert.deepEqual(worldAt(ms, { lon: 106.7, lat: 10.77 }, { living: L, seasons: S, weather: W }), worldAt(ms, { lon: 106.7, lat: 10.77 }, { living: L, seasons: S, weather: W }));
// the lunar calendar is computed (Hồ Ngọc Đức's algorithm, UTC+7): it gives every Tết of living.json (1990–2040, from
// his tables) and every festival date of seasons.json (2025–2028), and agrees with the day count 1900–2100
for (const [y, d] of Object.entries(L.tet.dates)) assert.equal(tetDate(+y), d, `Tết ${y}`);
for (const f of S.festivals) assert.deepEqual(solarOf(f, 2025, 2028), f.solar, f.n);
for (let t = Date.UTC(1900, 0, 1); t < Date.UTC(2101, 0, 1); t += 864e5 * 5) assert.equal(lunarDate(t).day, lunarDay(t));
for (let y = 1900; y <= 2100; y++) {
  const d = tetDate(y), [, m, dd] = d.split("-").map(Number);
  assert.ok((m === 1 && dd >= 21) || (m === 2 && dd <= 20), `Tết ${y} between 21 Jan and 20 Feb (${d})`);
  const [a, b, c2] = lunarToSolar(1, 1, y), back = solarToLunar(a, b, c2);
  assert.deepEqual([back.day, back.month, back.year, back.leap], [1, 1, y, false]);
  const len = (Date.parse(tetDate(y + 1 <= 2100 ? y + 1 : y)) - Date.parse(d)) / 864e5;
  if (y < 2100) assert.ok([353, 354, 355, 383, 384, 385].includes(len), `lunar year ${y}: ${len} days`);
}

// live files (loadFeed / feedState): {value, fetchedAt, generatedAt, stale}, never throws, snapshot fallback
{
  const { loadFeed, feedState, FEED_BASE } = await import("./clock.js");
  const gen = Date.parse("2026-11-29T15:00:00Z"), doc = { schema: 1, generated: "2026-11-29T15:00:00Z", events: [] };
  assert.equal(feedState("quakes.json", doc, gen, gen + 11 * 3600e3).stale, false);
  assert.equal(feedState("quakes.json", doc, gen, gen + 13 * 3600e3).stale, true);
  assert.equal(feedState("aq_months.json", doc, gen, gen + 30 * 864e5).stale, false); // monthly file
  assert.equal(feedState("storms.json", null).stale, true);
  assert.equal(feedState("storms.json", { schema: 1 }).stale, true); // no time: stale
  const seen = [];
  const fake = (map) => async (u) => { seen.push(u); if (!(u in map)) throw new TypeError("offline"); return new Response(JSON.stringify(map[u]), { status: 200 }); };
  let s = await loadFeed("quakes.json", { fetch: fake({ [FEED_BASE + "quakes.json"]: doc }), now: gen + 3600e3 });
  assert.deepEqual([s.value, s.fetchedAt, s.generatedAt, s.stale], [doc, gen + 3600e3, gen, false]);
  s = await loadFeed("fires.json", { fetch: fake({ "data/nature_fires.json": doc }), fallback: "data/nature_fires.json", now: gen + 864e5 });
  assert.deepEqual([s.value, s.stale], [doc, true]); // the old snapshot, flagged
  assert.deepEqual(seen.slice(-2), [FEED_BASE + "fires.json", "data/nature_fires.json"]);
  s = await loadFeed("storms.json", { fetch: fake({ [FEED_BASE + "storms.json"]: { schema: 2 } }) });
  assert.deepEqual([s.value, s.fetchedAt, s.stale], [null, null, true]); // unknown schema = no file
  s = await loadFeed("aq.json", { fetch: async () => new Response("nope", { status: 404 }) });
  assert.equal(s.value, null);
  assert.ok(FEED_BASE.endsWith("/vnciv-weather/"));
}
console.log("core/clock ok");
// the time machine: now() runs on from the picked moment; null = the real clock again
{
  const { now, setNow, simulated } = await import("./clock.js");
  assert.equal(now(1000), 1000); assert.equal(simulated(), false);
  setNow(5e12, 1000); assert.equal(simulated(), true);
  assert.equal(now(1000), 5e12); assert.equal(now(61000), 5e12 + 60000);
  setNow(null); assert.equal(simulated(), false); assert.equal(now(42), 42);
  setNow("x"); assert.equal(simulated(), false);
  console.log("ok: time machine");
}
