// node web/js/ext/atmos/geo.test.mjs — projection round trip, the GFS file parser, rain levels.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lonLatToMap, mapToLonLat, parseGfs, rainLevel } from "./geo.js";

for (const [lo, la] of [[105.85, 21.03], [106.7, 10.78], [103.5, 22.5], [112, 9], [108.2, 16.05]]) {
  const [x, y] = lonLatToMap(lo, la), [lo2, la2] = mapToLonLat(x, y);
  assert.ok(Math.abs(lo - lo2) < 1e-9 && Math.abs(la - la2) < 1e-9, `round trip ${lo},${la}`);
}
assert.equal(rainLevel(0), 0);
assert.equal(rainLevel(0.05), 0);
assert.equal(rainLevel(0.3), 0);
assert.equal(rainLevel(0.5), 0.3);
assert.equal(rainLevel(2), 0.65);
assert.equal(rainLevel(10), 1);
// a 1×2 grid: wind from the north (v < 0 blows south) and from the west (u > 0 blows east)
const doc = { schema: 1, source: "NOAA GFS (public domain)", run: "2026-11-28T12:00:00Z", valid: "2026-11-28T16:00:00Z",
  grid: { lat0: 10, lon0: 106, step: 0.5, nlat: 1, nlon: 2 }, t: [25, 26], rain: [0, 3], cloud: [10, 90], u: [0, 5], v: [-5, 0], rh: [70, 80] };
const p = parseGfs(doc);
assert.equal(p.length, 2);
assert.deepEqual([p[1].lat, p[1].lon, p[1].i, p[1].j], [10, 106.5, 0, 1]);
assert.ok(Math.abs(p[0].wd - 0) < 1e-9 || Math.abs(p[0].wd - 360) < 1e-9, `north wind ${p[0].wd}`);
assert.ok(Math.abs(p[1].wd - 270) < 1e-9, `west wind ${p[1].wd}`);
assert.ok(Math.abs(p[1].ws - 18) < 1e-9); // 5 m/s = 18 km/h
assert.throws(() => parseGfs({ ...doc, t: [1] }));
assert.throws(() => parseGfs({ ...doc, source: "Open-Meteo" }));
assert.throws(() => parseGfs(null));
// the real file from the pipeline (tests/fixtures/weather_now.json, a GFS run kept as a fixture)
const real = parseGfs(JSON.parse(readFileSync(new URL("../../../../tests/fixtures/weather_now.json", import.meta.url))));
assert.equal(real.length, 34 * 34);
console.log("atmos geo ok");
