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
// wind interpolation: the 0.5° grid bilinear, then the map grid, then the map point
{
  const { windAt, windField, sampleField } = await import("./geo.js");
  const g = { lat0: 10, lon0: 104, step: 0.5, nlat: 3, nlon: 3 };
  // u grows east (j), v grows north (i): u = 2 j, v = -3 i  (a linear field: bilinear must reproduce it exactly)
  const u = [], v = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { u.push(2 * j); v.push(-3 * i); }
  const d = { grid: g, u, v }, o = [0, 0];
  windAt(d, 104.25, 10.75, o);
  assert.ok(Math.abs(o[0] - 1) < 1e-9 && Math.abs(o[1] + 4.5) < 1e-9, `bilinear ${o}`);
  windAt(d, 105, 11, o); // the north-east corner is inside
  assert.ok(Math.abs(o[0] - 4) < 1e-9 && Math.abs(o[1] + 6) < 1e-9, `corner ${o}`);
  assert.ok(Number.isNaN(windAt(d, 103.9, 10.5, o)[0]), "west of the box");
  assert.ok(Number.isNaN(windAt(d, 104.5, 11.1, o)[1]), "north of the box");
  // a uniform wind from the west (u = 10) at 106° E (the central meridian) runs along +x on the map; a south wind
  // (v = 10, blowing north) runs along -y (y is down)
  const flat = (uu, vv) => ({ grid: { lat0: 8, lon0: 102, step: 0.5, nlat: 33, nlon: 33 }, u: Array(33 * 33).fill(uu), v: Array(33 * 33).fill(vv) });
  const [cx, cy] = lonLatToMap(106, 16);
  let f = windField(flat(10, 0), 11335, 8800, 100);
  assert.ok(sampleField(f, cx, cy, o));
  assert.ok(Math.abs(o[0] - 10) < 0.05 && Math.abs(o[1]) < 0.05, `west wind ${o}`);
  f = windField(flat(0, 10), 11335, 8800, 100);
  sampleField(f, cx, cy, o);
  assert.ok(Math.abs(o[0]) < 0.05 && Math.abs(o[1] + 10) < 0.05, `south wind ${o}`);
  // away from 106° E the meridian leans (Albers): at 116° E a south wind gets an x part, speed kept
  const [ex, ey] = lonLatToMap(116, 16);
  sampleField(f, ex, ey, o);
  assert.ok(Math.abs(Math.hypot(o[0], o[1]) - 10) < 0.05 && Math.abs(o[0]) > 0.3, `leaning meridian ${o}`);
  // outside the GFS box (west of 102° E here) and off the map: no wind
  const [wx, wy] = lonLatToMap(101, 16);
  assert.equal(sampleField(f, wx, wy, o), false);
  assert.equal(sampleField(f, -5, 10, o), false);
  console.log("atmos wind ok");
}
