import test from "node:test";
import assert from "node:assert/strict";
import { features, plan, att, nearest, daylight, REACH } from "./sound-plan.js";

const C = {
  markets: [{ name: "Chợ", x: 100, y: 0 }],
  landmarks: [{ name: "Chùa Một Cột", x: 0, y: 500 }, { name: "Nhà thờ Lớn", name_en: "Cathedral", x: 800, y: 0 }, { name: "Bảo tàng", x: 5, y: 5 }],
  roads: [[0, 0, 300, 400, 300], [3, -200, -200, -200, -100]], rivers: [[0, 0, 900, 100, 900]], water: [[2000, 2000, 2100, 2000]], rail: [[0, -500, 0, -500, 100]], base: "land",
};
const f = features(C);
const P = (o) => plan({ f, ...o });

test("features pick markets, temples, churches by name", () => {
  assert.equal(f.market.length, 1); assert.equal(f.temple.length, 1); assert.equal(f.church.length, 1);
  assert.ok(f.main.length >= 2 && f.road.length > f.main.length);
});
test("attenuation falls to 0 at the reach and is monotonic", () => {
  assert.equal(att(0, 100), 1); assert.equal(att(100, 100), 0); assert.ok(att(30, 100) > att(60, 100));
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
test("rain bed follows weather and silences birds", () => {
  const dry = P({ hour: 10 }), wet = P({ hour: 10, rain: 1 });
  assert.ok(wet.beds.rain === 1 && dry.beds.rain === 0 && wet.events.birds < dry.events.birds);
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
test("water: river near, waves on a sea scene, all levels within 0..1", () => {
  assert.ok(P({ x: 50, y: 895 }).beds.river > 0.6);
  const s = plan({ f: features({ base: "sea" }), hour: 12 });
  assert.ok(s.beds.waves > 0 && s.beds.river === 0);
  for (let h = 0; h < 24; h += 0.25) for (const v of Object.values(P({ x: 50, y: 895, hour: h, rain: 1, wind: 1, vehicle: "air", speed: 300 }).beds)) assert.ok(v >= 0 && v <= 1);
  const l = daylight(12); assert.ok(l.day === 1 && l.night === 0);
});
