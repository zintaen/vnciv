import test from "node:test";
import assert from "node:assert/strict";
import { corners, PERIOD, pulse } from "./redlamps.js";

test("a tall building's red lamps: two far corners; one soft swell in 2 s, never more than one a second", () => {
  assert.deepEqual(corners([50, 0, 0, 0, 30, 0, 30, 10, 0, 10]), [[30, 10], [0, 0]]);
  assert.ok(PERIOD >= 1); let ups = 0, was = pulse(0), up = false;
  for (let t = 0.02; t < 10; t += 0.02) { const v = pulse(t); assert.ok(Math.abs(v - was) < 0.05 && v >= 0.29 && v <= 1); if (v > was && !up) ups++; up = v > was; was = v; }
  assert.equal(ups, 5);
});
