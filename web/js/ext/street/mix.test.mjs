// node web/js/ext/street/mix.test.mjs: the vehicle and people mixes (mix.js) against diversity.json, and no brands.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { VEH, VI, PAL, MIX, mixFor, pick, LOOKS, LOOK_IDS, LOOK_S, LOOK_PAL, lookFor, schoolTrip, exerciseLevel, weatherGrid, weatherAt } from "./mix.js";

const div = JSON.parse(readFileSync(new URL("../../../data/diversity.json", import.meta.url)));
for (const k of Object.keys(div.mix)) assert.deepEqual(MIX[k], div.mix[k], `mix.js default ${k} = diversity.json`);
const share = (cum, id) => cum[VI[id]] - (VI[id] ? cum[VI[id] - 1] : 0);
for (const y of [1990, 1995, 2005, 2012, 2017, 2018, 2022, 2026]) {
  const c = mixFor(y);
  assert.equal(c.length, VEH.length);
  assert.equal(c[c.length - 1], 1);
  for (let i = 1; i < c.length; i++) assert.ok(c[i] >= c[i - 1]);
  assert.equal(share(c, "xichlo"), 0, "no cyclos outside the old quarters");
}
const cars = (y) => ["sedan", "hatch", "suv", "mpv", "pickup", "taxi"].reduce((a, id) => a + share(mixFor(y), id), 0);
assert.ok(cars(2005) < 0.005 && cars(2010) < 0.02 && cars(2026) > 0.06, "fewer cars before 2010");
assert.equal(share(mixFor(2017), "escooter"), 0, "no electric scooters before 2018");
assert.ok(share(mixFor(2026), "escooter") > 0.05 && share(mixFor(2026), "escooter") < 0.09, "electric scooters by those on the road, not by the sales");
assert.ok(share(mixFor(1995), "bicycle") > 0.5 && share(mixFor(2026), "bicycle") < 0.1);
assert.ok(share(mixFor(2026, { tourist: true }), "xichlo") > 0);
{ // the regions own as many cars as the household survey says, all else in its measure
  const V = JSON.parse(readFileSync(new URL("../../../data/vehmix.json", import.meta.url))).regions, f = (r) => ["sedan", "hatch", "suv", "mpv", "pickup", "taxi"].reduce((a, id) => a + share(mixFor(2026, { region: r }), id), 0);
  for (const [r, v] of Object.entries(V)) { assert.equal(MIX.cars_by_region[r], v.vhlss_2022_per_100_households.cars, r); assert.ok(Math.abs(f(r) / f(null) - v.vhlss_2022_per_100_households.cars / MIX.cars_by_region.all) < 0.01, r); }
}
assert.equal(share(mixFor(2026, { big: false }), "container"), 0);
assert.equal(pick(mixFor(2026), 0), 0);
assert.equal(pick(mixFor(2026), 0.99999), VEH.length - 1 - (mixFor(2026)[VEH.length - 2] === 1 ? 1 : 0));
// looks
for (const id of LOOK_IDS) {
  for (const r of LOOKS[id].rects) assert.ok(r[4] === "S" || (r[4] >= 0 && r[4] < LOOK_PAL.length), id);
  for (const c of LOOK_S[id]) assert.ok(c >= 0 && c < LOOK_PAL.length);
}
const env = (o) => ({ h: 9, south: false, highland: false, city: true, rain: NaN, temp: 25, ...o });
const L = (i) => LOOK_IDS[i];
assert.equal(L(lookFor("market", 0.5, 0.1, env({ rain: 3 }))), "rain");
assert.notEqual(L(lookFor("festival", 0.5, 0.1, env({ rain: 3 }))), "rain");
assert.equal(L(lookFor("market", 0.9, 0.1, env({ temp: 12 }))), "winter");
assert.equal(L(lookFor("market", 0.3, 0.9, env({ highland: true }))), "pattern");
assert.notEqual(L(lookFor("market", 0.3, 0.9, env({ highland: false }))), "pattern");
assert.equal(L(lookFor("commute", 0.1, 0.9, env({ h: 6.8 }))), "school");
assert.notEqual(L(lookFor("commute", 0.1, 0.9, env({ h: 13 }))), "school");
assert.equal(L(lookFor("market", 0.5, 0.9, env({ south: true }))), "baba");
assert.ok(schoolTrip(6.5) && schoolTrip(16.5) && !schoolTrip(13) && !schoolTrip(20));
assert.ok(exerciseLevel(5.75) === 1 && exerciseLevel(9) === 0 && exerciseLevel(4) === 0);
// weather grid: nearest GFS point
const doc = { grid: { lat0: 10, lon0: 100, step: 0.5, nlat: 2, nlon: 2 }, t: [10, 20, 30, 40], rain: [0, 1, 2, 3] };
const wg = weatherGrid(doc, 200, 200, 100, (x, y) => [100 + x / 400, 10 + y / 400]);
const o = weatherAt(wg, 150, 150, {});
assert.equal(o.temp, 40); assert.equal(o.rain, 3);
assert.ok(Number.isNaN(weatherAt(wg, -5, 5, {}).temp));
// generic shapes only: no brand or company names in the drawing code
const BRANDS = /\b(honda|yamaha|suzuki|piaggio|vespa|sym|vinfast|toyota|hyundai|kia|mazda|ford|mitsubishi|grab|gojek|be group|xanh sm|mai linh|vinasun|shopee|maersk)\b/i;
for (const dir of ["street", "people", "flows", "traffic"]) {
  for (const f of readdirSync(new URL(`../${dir}/`, import.meta.url))) {
    if (!f.endsWith(".js")) continue;
    const src = readFileSync(new URL(`../${dir}/${f}`, import.meta.url), "utf8");
    assert.ok(!BRANDS.test(src), `${dir}/${f} names a brand: ${src.match(BRANDS)?.[0]}`);
  }
}
console.log("mix ok");
