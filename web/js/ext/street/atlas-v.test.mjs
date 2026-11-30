// node web/js/ext/street/atlas-v.test.mjs — phase V (vehicles v2): the sprites-v atlas index, the 2D adapter
// (atlas-v.js), the schedules helpers (transit-v.js) against data/transit.json, vehmix.json and the 3D getter's names.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { useIndex, kindsV, cellV, drawSpriteV, drawLightsV, lightFrame, lightClass, pickV } from "./atlas-v.js";
import { trainKm, trainsNow, kmToXY, daysCover, headwayAt, validOn, current } from "./transit-v.js";
import { VEH } from "./mix.js";

const WEB = new URL("../../../", import.meta.url);
const json = (p) => JSON.parse(readFileSync(new URL(p, WEB)));
const idx = json("data/sprites-v.json"), transit = json("data/transit.json"), mix = json("data/vehmix.json"), kit = json("assets/game/kit.json");

// --- atlas index: every cell inside the sheet, anchors inside their cell, the required kinds present -------------------
const NEED = ["congnong", "bagac", "xebo", "moto_chicken", "moto_foam", "moto_tet", "xeom", "ridehail", "courier", "rain_bike", "brt",
  "schoolbus", "ghe_bau", "pha", "fast_ferry", "cabin", "cabin_big", "packhorse", "lights_bike", "lights_car", "lights_big"];
for (const k of NEED) assert.ok(idx.kinds[k], `kind ${k}`);
for (const [id, K] of Object.entries(idx.kinds)) {
  assert.ok([8, 16].includes(K.n) || K.n === 1, `${id} headings`);
  assert.ok(K.f >= 1 && K.f <= 4, `${id} frames`);
  if (K.cls !== "light" && ["vehicle", "animal", "aerial"].includes(K.cls) && K.n > 1 && id !== "brt" && id !== "schoolbus") assert.ok(K.f >= 2, `${id} animates`);
  for (const s of ["2", "3"]) {
    const c = K.c[s];
    assert.equal(c.length, 6 * K.v * K.n * K.f, `${id}@${s} cells`);
    for (let o = 0; o < c.length; o += 6) {
      const [x, y, w, h] = c.slice(o, o + 4);
      assert.ok(w > 0 && h > 0 && x + w <= idx.w[s] && y + h <= idx.h[s], `${id}@${s} cell ${o / 6} in the sheet`);
    }
  }
}
assert.ok(idx.kinds.rain_bike.v >= 3 && idx.kinds.ridehail.v >= 3, "raincoat and ride-hail variants");
assert.equal(idx.kinds.lights_car.f, 4, "light frames: lamps, left, right, brake");

// --- drawing through a fake context ------------------------------------------------------------------------------------
const calls = [];
const ctx = { globalAlpha: 1, globalCompositeOperation: "source-over", drawImage: (...a) => calls.push([ctx.globalCompositeOperation, ...a]) };
assert.equal(drawSpriteV(ctx, "xebo", 0, 1, 0, 0, 10, 10, 2), false, "not ready yet");
useIndex(idx, { fake: true }, 2);
assert.ok(kindsV().xebo);
assert.ok(drawSpriteV(ctx, "xebo", 0, 1, 0, 0.3, 10, 10, 2));
assert.ok(drawLightsV(ctx, "car", 0, 1, 10, 10, 2, 1, 0.8, 2.5));
assert.equal(calls[1][0], "lighter", "lamps drawn additively");
assert.equal(ctx.globalCompositeOperation, "source-over", "composite restored");
assert.equal(drawSpriteV(ctx, "nope", 0, 1, 0, 0, 0, 0, 1), false);
for (const K of Object.values(idx.kinds)) for (const [dx, dy] of [[1, 0], [0, 1], [-1, -1], [0, 0]]) {
  const o = cellV(K, 7, dx, dy, 1.234);
  assert.ok(o >= 0 && o + 6 <= K.c["2"].length);
}
assert.equal(lightFrame(0.1, -1, false), 1); assert.equal(lightFrame(0.4, -1, false), 0); assert.equal(lightFrame(0.1, 1, false), 2);
assert.equal(lightFrame(0.4, 1, true), 3); assert.equal(lightFrame(5, 0, true), 3);
for (const v of VEH) assert.ok(["bike", "car", "big"].includes(lightClass(v.cls)));
assert.equal(lightClass("brt"), "big");

// --- regional mix --------------------------------------------------------------------------------------------------------
const kinds = new Set(Object.keys(idx.kinds));
for (const [rid, r] of Object.entries(mix.regions)) for (const set of ["urban", "rural"]) {
  const row = r[set], sum = Object.values(row).reduce((a, b) => a + b, 0);
  assert.ok(sum > 0 && sum < 0.25, `${rid}.${set} v2 share ${sum}`);
  for (const k of Object.keys(row)) assert.ok(kinds.has(k), `${rid}.${set}: ${k} has a sprite`);
}
assert.equal(Object.keys(mix.states).length, 34, "every province has a region");
for (const r of Object.values(mix.states)) assert.ok(mix.regions[r]);
assert.equal(mix.former_provinces.length, 63);
assert.equal(pickV(mix, "highlands", "rural", 0.999), null, "most draws keep the base mix");
assert.equal(pickV(mix, "mekong", "urban", 0.1, { rain: 3 }).id, "rain_bike");
let tet = 0, notTet = 0;
for (let i = 0; i < 2000; i++) { const r = (i + 0.5) / 2000; if (pickV(mix, "red_river", "urban", r, { month: 1 })?.id === "moto_tet") tet++; if (pickV(mix, "red_river", "urban", r, { month: 6 })?.id === "moto_tet") notTet++; }
assert.ok(tet > 0 && notTet === 0, "Tết trees only before Tết");
assert.ok(mix.sources.length && mix.rules.length);

// --- schedules -----------------------------------------------------------------------------------------------------------
const rail = transit.rail;
assert.ok(rail.sources.length && rail.valid.from, "rail sources and validity");
assert.ok(rail.trains.length >= 8);
for (let i = 1; i < rail.stations.length; i++) assert.ok(rail.stations[i].km > rail.stations[i - 1].km, "stations ordered");
for (const tr of rail.trains) {
  const t0 = tr.stops[0][2], t1 = tr.stops[tr.stops.length - 1][1];
  const run = Math.abs(rail.stations[tr.stops[tr.stops.length - 1][0]].km - rail.stations[tr.stops[0][0]].km); // (SE17–SE22 end at Đà Nẵng)
  assert.ok(run >= 700 && t1 - t0 > 8 * 60 && t1 - t0 < 50 * 60, `${tr.id} run ${run} km, ${(t1 - t0) / 60} h`);
  let prev = tr.dir === "S" ? -1 : 1e9;
  for (let m = t0; m <= t1; m += 5) {
    const k = trainKm(rail, tr, m);
    assert.ok(k != null);
    assert.ok(tr.dir === "S" ? k >= prev : k <= prev, `${tr.id} monotone at ${m}`);
    prev = k;
  }
  assert.equal(trainKm(rail, tr, t0 - 1), null);
  const speed = run / ((t1 - t0) / 60);
  assert.ok(speed > 35 && speed < 80, `${tr.id} mean ${speed} km/h`);
}
const now = trainsNow(rail, 12 * 60);
assert.ok(now.length >= 4 && now.every((t) => t.km >= 0 && t.km <= 1726), "trains on the line at noon");
const [x0, y0] = kmToXY(rail, 0), [x1, y1] = kmToXY(rail, 1726);
assert.ok(y1 > y0, "Sài Gòn is south of Hà Nội");
assert.ok(daysCover("mon-fri", 3) && !daysCover("mon-fri", 0) && daysCover("sat-sun,holidays", 0) && daysCover("fri", 5));
for (const line of transit.metro) {
  assert.ok(line.sources.length && line.valid_from, `${line.id} sources`);
  assert.ok(line.stations.length >= 8, `${line.id} has ${line.stations.length} OSM stations`);
  for (let wd = 0; wd < 7; wd++) {
    let open = 0;
    for (let m = 0; m < 1440; m += 10) {
      const h = headwayAt(line, wd, m);
      if (h == null) continue;
      open++;
      assert.ok(h >= 2 && h <= 30, `${line.id} headway ${h} at ${m}`);
    }
    assert.ok(open > 0 || line.id === "hcm1", `${line.id} runs on day ${wd}`);
  }
}
for (const c of transit.cable) assert.ok(c.sources.length && c.service.length, `${c.id} cited`);
for (const f of transit.ferry) {
  assert.ok(f.sources.length && f.valid, `${f.id} cited with validity`);
  for (const list of Object.values(f.departures || {})) for (const t of list) assert.match(t, /^\d\d:\d\d$/);
}
assert.ok(transit.air.routes.length > 20 && transit.air.frequency.every((f) => f.sources.length && f.kind.includes("peak")));

// --- 3D getter names (vehicles_v.js imports three; check its table against kit.json textually) ------------------------
const src = readFileSync(new URL("js/ext/game/vehicles_v.js", WEB), "utf8");
const table = src.slice(src.indexOf("KIND_ASSET = {"), src.indexOf("};", src.indexOf("KIND_ASSET = {")));
for (const [, kind, asset] of table.matchAll(/(\w+): "(\w+)"/g)) {
  assert.ok(kit.assets[asset]?.pack === "vehicles2", `${asset} in the vehicles2 pack`);
  assert.ok(kinds.has(kind), `${kind} has a sprite`);
  const L = kit.assets[asset].lights;
  for (const k of ["head", "tail", "left", "right"]) assert.ok(Array.isArray(L[k]), `${asset} lights.${k}`);
}
const vsrc = src.slice(src.indexOf("VARIANT_ASSET = {"), src.indexOf("};", src.indexOf("VARIANT_ASSET = {")));
for (const [, a] of vsrc.matchAll(/"(veh_\w+)"/g)) assert.ok(kit.assets[a]?.pack === "vehicles2", a);
assert.ok(!kit.core.includes("vehicles2"), "vehicles2 not loaded by default");
// review fix: rows outside their validity are skipped (Bà Nà's 2026 schedule ended 2026-08-31; the builder marks it)
assert.equal(validOn({ valid: { from: "2026-11-01", to: "2026-11-30" } }, "2026-11-30"), true);
assert.equal(validOn({ valid: { from: "2026-11-01", to: "2026-11-30" } }, "2026-12-01"), false);
assert.equal(validOn({ valid: { from: "2027-02-13" } }, "2026-12-01"), false);
assert.equal(validOn({ valid_from: "2026-02-09" }, "2026-01-01"), false);
assert.equal(validOn({ valid: "2026 (page of 2026-08-18)" }, "2026-12-01"), true);
assert.equal(validOn({ valid: { to: "2099-01-01" }, expired: true }, "2026-12-01"), false);
assert.ok(!current(transit.cable, "2026-12-01").some((c) => c.id === "bana"), "Bà Nà's ended schedule is skipped");
assert.equal(trainsNow(rail, 600, "2027-03-01").length, 0, "no trains after the rail timetable's period");
assert.equal(headwayAt(transit.metro[0], 1, 600, "2020-01-01"), null, "no headway before a line's timetable");
console.log("atlas-v ok:", Object.keys(idx.kinds).length, "kinds,", rail.trains.length, "trains,", transit.metro.length, "metro lines");
