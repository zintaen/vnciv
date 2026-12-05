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

// the peaks' snow (render/art/terrain.js, owner 2026-12-05): only in the cold season (Dec–Feb, Vietnam's calendar) or
// where the live weather freezes the summit; never in June from the month alone
{
  const { freezingCells } = await import("./geo.js");
  const T = await import("../../render/art/terrain.js");
  assert.equal(T.snowAt(0, Date.parse("2026-06-15T03:00:00Z")), false, "no snow in June");
  assert.equal(T.snowAt(0, Date.parse("2026-01-15T03:00:00Z")), true, "snow in January");
  assert.equal(T.snowAt(0, Date.parse("2026-11-30T18:00:00Z")), true, "1 December 01:00 in Vietnam is the cold season");
  assert.equal(T.snowAt(0, Date.parse("2026-03-01T03:00:00Z")), false, "March is out");
  // a 2-cell world: cell 0 a 3100 m summit over a 1900 m mean, cell 1 low ground; GFS 6 °C there: 6 - 6.5 * 1.2 < 0
  const [x0, y0] = lonLatToMap(103.77, 22.3), [x1, y1] = lonLatToMap(105.8, 21.0);
  const w = { raw: { owner: [0, 0], elev: [1900, 20], elev_max: [3100, 40] }, grid: { cx: (i) => [x0, x1][i], cy: (i) => [y0, y1][i] } };
  const doc = (t) => ({ grid: { lat0: 20, lon0: 103, step: 0.5, nlat: 8, nlon: 8 }, t: new Array(64).fill(t) });
  assert.deepEqual([...freezingCells(doc(6), w)], [0], "a summit 1.2 km over its cell's mean freezes at 6 °C");
  assert.deepEqual([...freezingCells(doc(9), w)], [], "and not at 9 °C");
  assert.equal(T.setFreezing(new Set([5])), true);
  assert.equal(T.snowAt(5, Date.parse("2026-06-15T03:00:00Z")), true, "a freezing summit snows in June");
  assert.equal(T.snowAt(6, Date.parse("2026-06-15T03:00:00Z")), false);
  assert.equal(T.setFreezing(new Set([5])), false, "the same set: no re-render");
  assert.equal(T.setFreezing(null), true);
  console.log("atmos snow ok");
}
