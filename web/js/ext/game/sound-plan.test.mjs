import test from "node:test";
import assert from "node:assert/strict";
import { features, plan, att, nearest, daylight, doppler, REACH, MAX_EMITTERS, MAX_EMIT_DIST } from "./sound-plan.js";

const C = {
  markets: [{ name: "Chợ", x: 100, y: 0 }],
  landmarks: [
    { name: "Chùa Một Cột", x: 0, y: 500 },
    { name: "Nhà thờ Lớn", name_en: "Cathedral", x: 800, y: 0 },
    { name: "Bảo tàng", x: 5, y: 5 },
  ],
  roads: [[0, 0, 300, 400, 300], [3, -200, -200, -200, -100]],
  rivers: [[0, 0, 900, 100, 900]],
  water: [[2000, 2000, 2100, 2000]],
  rail: [[0, -500, 0, -500, 100]],
  base: "land",
};
const f = features(C);
const P = (o, s) => plan({ f, ...o }, s);

test("features pick markets, temples, churches by name", () => {
  assert.equal(f.market.length, 1);
  assert.equal(f.temple.length, 1);
  assert.equal(f.church.length, 1);
  assert.ok(f.main.length >= 2 && f.road.length > f.main.length);
});

test("attenuation falls to 0 at the reach and is monotonic", () => {
  assert.equal(att(0, 100), 1);
  assert.equal(att(100, 100), 0);
  assert.ok(att(30, 100) > att(60, 100));
  assert.equal(nearest([], 0, 0), Infinity);
});

test("market near by day plays, far or at night is quieter", () => {
  assert.ok(P({ x: 100, y: 10, hour: 10 }).beds.market > 0.8);
  assert.equal(P({ x: 100, y: 10 + REACH.market, hour: 10 }).beds.market, 0);
  assert.ok(P({ x: 100, y: 10, hour: 23 }).beds.market < P({ x: 100, y: 10, hour: 10 }).beds.market / 3);
});

test("birds by day, frogs and insects by night, rooster at dawn", () => {
  const d = P({ hour: 10 }), n = P({ hour: 23 }), w = P({ hour: 5.5 });
  assert.ok(d.events.birds > 0 && n.events.birds === 0);
  assert.ok(n.events.frogs > 0 && d.events.frogs === 0 && n.beds.insects > 0 && d.beds.insects === 0);
  assert.ok(w.events.rooster > 0 && d.events.rooster === 0);
});

test("rain bed follows weather, silences birds, and shelter muffles rain", () => {
  const dry = P({ hour: 10 }), wet = P({ hour: 10, rain: 1 }), sheltered = P({ hour: 10, rain: 1, shelter: 1 });
  assert.ok(wet.beds.rain === 1 && dry.beds.rain === 0 && wet.events.birds < dry.events.birds);
  assert.ok(sheltered.beds.rain > 0 && sheltered.beds.rain < wet.beds.rain);
  assert.equal(sheltered.shelter, 1);
  assert.equal(P({ thunder: true }).events.thunder, 3);
});

test("temple bell near a temple, church bell only on the hour", () => {
  assert.ok(P({ x: 0, y: 480, hour: 5.6 }).events.bell > P({ x: 0, y: 480, hour: 11 }).events.bell);
  assert.equal(P({ x: 0, y: 480, hour: 11 }).events.church, 0);
  assert.ok(P({ x: 800, y: 20, hour: 12 }).events.church > 0);
  assert.equal(P({ x: 800, y: 20, hour: 12.5 }).events.church, 0);
  assert.equal(P({ x: 0, y: 5000, hour: 5.6 }).events.bell, 0);
});

test("traffic beside a main road; vehicle sets motor, boat, train", () => {
  assert.ok(P({ x: 200, y: 305, hour: 9 }).beds.traffic > 0.5);
  assert.equal(P({ x: 200, y: 305, hour: 9, vehicle: "rail" }).beds.traffic, 0);
  assert.ok(P({ vehicle: "bike", speed: 8 }).beds.motor > 0.5 && P({}).beds.motor === 0);
  assert.ok(P({ vehicle: "ferry" }).beds.boat > 0 && P({ vehicle: "rail" }).beds.rail > 0);
  assert.ok(P({ x: -500, y: 50 }).events.train > 0 && P({ x: 5000, y: 5000 }).events.train === 0);
});

test("water: river near, waterDist override, waves on a sea scene, all levels within 0..1", () => {
  assert.ok(P({ x: 50, y: 895 }).beds.river > 0.6);
  assert.ok(P({ x: 5000, y: 5000, waterDist: 5 }).beds.river > 0.6);
  const s = plan({ f: features({ base: "sea" }), hour: 12 });
  assert.ok(s.beds.waves > 0 && s.beds.river === 0);
  for (let h = 0; h < 24; h += 0.25) {
    for (const v of Object.values(P({ x: 50, y: 895, hour: h, rain: 1, wind: 1, shelter: 0.5, vehicle: "air", speed: 300 }).beds)) {
      assert.ok(v >= 0 && v <= 1);
    }
  }
  const l = daylight(12);
  assert.ok(l.day === 1 && l.night === 0);
});

test("doppler pitch increases on approach, decreases on recede, and clamps [0.8, 1.25]", () => {
  assert.equal(doppler(0), 1);
  assert.ok(doppler(-15) > 1);
  assert.ok(doppler(15) < 1);
  assert.equal(doppler(-500), 1.25);
  assert.equal(doppler(500), 0.8);
});

test("emitters selects up to 6 nearest moving vehicles/trains and reuses scratch slots", () => {
  const nearVehicles = [];
  for (let i = 0; i < 10; i++) {
    nearVehicles.push({ id: `v${i}`, dx: 5 + i * 7, dz: 0, dist: 5 + i * 7, cls: i % 2 ? "bike" : "car", speed: 8, radialV: i === 0 ? -10 : 10 });
  }
  nearVehicles.push({ id: "parked", dx: 2, dz: 0, dist: 2, cls: "car", speed: 0, radialV: 0 });
  nearVehicles.push({ id: "far", dx: MAX_EMIT_DIST + 10, dz: 0, dist: MAX_EMIT_DIST + 10, cls: "car", speed: 12, radialV: 0 });
  const nearTrains = [{ id: "se1", dx: 0, dz: -7, dist: 7, cls: "train", speed: 12, radialV: -12 }];

  const scratch = [];
  const res1 = P({ nearVehicles, nearTrains }, scratch);
  assert.equal(res1.emitters.length, MAX_EMITTERS);
  assert.equal(res1.emitters[0].id, "v0");
  assert.equal(res1.emitters[1].id, "se1");
  assert.ok(res1.emitters[0].pitch > 1);
  assert.ok(res1.emitters[2].pitch < 1);
  for (let i = 1; i < res1.emitters.length; i++) assert.ok(res1.emitters[i - 1].dist <= res1.emitters[i].dist);

  const slot0Ref = res1.emitters[0];
  const res2 = P({ nearVehicles: [{ id: "v0", dx: 4, dz: 0, dist: 4, cls: "bike", speed: 10, radialV: -5 }], nearTrains: [] }, scratch);
  assert.equal(res2.emitters.length, 1);
  assert.equal(res2.emitters[0], slot0Ref, "reuses pre-allocated emitter slot object");
});

test("NaN and Infinity telemetry inputs produce strictly finite beds, emitters, and events", () => {
  const res = P({
    x: NaN, y: Infinity, hour: NaN, rain: NaN, wind: Infinity, speed: NaN, shelter: -Infinity, waterDist: NaN,
    nearVehicles: [
      { id: "bad1", dx: NaN, dz: 5, dist: NaN, cls: "car", speed: 10, radialV: NaN },
      { id: "bad2", dx: 5, dz: 0, dist: Infinity, cls: "car", speed: 10, radialV: 0 },
      { id: "ok1", dx: 10, dz: 0, dist: 10, cls: "bike", speed: 8, radialV: NaN },
    ],
  });
  for (const v of Object.values(res.beds)) assert.ok(Number.isFinite(v), `non-finite bed ${v}`);
  for (const v of Object.values(res.events)) assert.ok(Number.isFinite(v), `non-finite event ${v}`);
  assert.ok(Number.isFinite(res.shelter));
  assert.equal(res.emitters.length, 1);
  assert.equal(res.emitters[0].id, "ok1");
  assert.ok(Number.isFinite(res.emitters[0].pitch) && Number.isFinite(res.emitters[0].gain));
});

test("Vietnamese street ambient event rates follow time of day and traffic/markets", () => {
  const rushRoad = P({ x: 200, y: 305, hour: 8 });
  const mktMorning = P({ x: 100, y: 15, hour: 8 });
  const noon = P({ x: 200, y: -200, hour: 13 });
  const night = P({ x: 200, y: 305, hour: 1 });
  assert.ok(rushRoad.events.moto_pass > night.events.moto_pass && rushRoad.events.moto_pass > 0);
  assert.ok(mktMorning.events.bike_chime > 0 && night.events.bike_chime === 0);
  assert.ok(mktMorning.events.cafe_clink > P({ x: 100, y: 15, hour: 1 }).events.cafe_clink);
  assert.ok(noon.events.cicada > 0 && night.events.cicada === 0);
});
