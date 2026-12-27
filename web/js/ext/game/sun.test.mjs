// The role-play's sun stands where the real one does (systems/sky.js sunAt), the sky system's light follows it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sunAt } from "./systems/sky.js";
import { sunDir } from "../twofive/proj.js";

const HCM = { lat: 10.7733, lon: 106.7015 }, HN = { lat: 21.0285, lon: 105.8542 };
const at = (day, hour, place) => { const s = sunAt(Date.parse(`${day}T15:00:00+07:00`), hour, place); return { ...s, d: sunDir(s.elev, s.az) }; }; // d: x east, y up, z south

test("at noon the sun is in the south; in June it stands a little north of Ho Chi Minh City", () => {
  for (const p of [HCM, HN]) { const s = at("2026-12-21", 12, p); assert.ok(s.d[2] > 0.4, `south: ${s.d}`); assert.ok(Math.abs(s.elev - (90 - p.lat - 23.44)) < 1, `${s.elev}`); }
  const s = at("2026-06-21", 12, HCM), h = at("2026-06-21", 12, HN);
  assert.ok(s.d[2] < -0.1 && s.elev > 75, `slightly north: ${s.d}`);
  assert.ok(h.elev > 86, `Hà Nội: near the zenith, ${h.elev}`);
});
test("in the east at 8:00, in the west at 16:00; down at 5:30 and 18:30 in December", () => {
  for (const p of [HCM, HN]) for (const day of ["2026-12-21", "2026-06-21"]) {
    assert.ok(at(day, 8, p).d[0] > 0.6); assert.ok(at(day, 16, p).d[0] < -0.6);
  }
  for (const p of [HCM, HN]) { assert.ok(at("2026-12-21", 5.5, p).elev < 0); assert.ok(at("2026-12-21", 18.5, p).elev < 0); }
});
test("the hour is the Vietnam day's, whatever the time of the clock", () => {
  assert.equal(sunAt(Date.parse("2026-12-25T00:10:00+07:00"), 9, HCM).ms, Date.parse("2026-12-25T09:00:00+07:00"));
  assert.equal(sunAt(Date.parse("2026-12-25T23:50:00+07:00"), 9, HCM).ms, Date.parse("2026-12-25T09:00:00+07:00"));
});
