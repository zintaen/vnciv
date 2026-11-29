// node web/js/core/clock.test.mjs — the world clock: Vietnam time, lunar day, rice stage, festivals, live weather.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { vnParts, vnHour, riceAt, festivalsOn, weatherAt, worldAt, rainLevel, STAGE_COLOR } from "./clock.js";

const data = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}`, import.meta.url)));
const L = data("living.json"), S = data("seasons.json");
const W = JSON.parse(readFileSync(new URL("../../../tests/fixtures/weather_now.json", import.meta.url)));

const ms = Date.parse("2026-02-16T16:30:00Z"); // 23:30 on 16 Feb in Vietnam: Tết eve of 2026
assert.deepEqual(vnParts(ms), { y: 2026, m: 2, d: 16, wd: 1, h: 23.5 });
assert.equal(vnHour(ms), 23.5);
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
const hn = weatherAt(W, 105.85, 21.03);
assert.ok(hn && Number.isFinite(hn.t) && hn.t > -10 && hn.t < 45 && hn.mm >= 0 && hn.cloud >= 0);
assert.equal(weatherAt(W, -40, 60), null);
assert.equal(rainLevel(0), 0); assert.equal(rainLevel(20), 1);
// same place + time ⇒ same answer (both views)
assert.deepEqual(worldAt(ms, { lon: 106.7, lat: 10.77 }, { living: L, seasons: S, weather: W }), worldAt(ms, { lon: 106.7, lat: 10.77 }, { living: L, seasons: S, weather: W }));
console.log("core/clock ok");
