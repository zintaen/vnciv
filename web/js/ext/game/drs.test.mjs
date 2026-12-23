import assert from "node:assert/strict";
import test from "node:test";
import { createDrs } from "./drs.js";

const run = (drs, n, ms) => { for (let i = 0; i < n; i++) drs.sample(typeof ms === "function" ? ms(drs.scale) : ms); return drs.scale; };

test("drs lowers the scale only when a whole window of frames is late, never below min", () => {
  const seen = [], drs = createDrs({ onScale: (s) => seen.push(s) });
  assert.equal(run(drs, 39, 22), 1);
  assert.equal(run(drs, 1, 22), 0.92);
  run(drs, 400, 22);
  assert.ok(seen.every((s) => s >= 0.72 && s <= 1));
});

test("drs: a loading burst or a hitch among on-time 60 Hz frames costs no resolution", () => {
  const drs = createDrs();
  for (let k = 0; k < 20; k++) { run(drs, 30, 16.7); run(drs, 10, 34); run(drs, 1, 450); }
  assert.equal(drs.scale, 1);
});

test("drs comes back to full resolution on a 60 Hz display (frames never under 16.7 ms)", () => {
  const drs = createDrs();
  assert.ok(run(drs, 80, 30) < 0.9);
  assert.equal(run(drs, 60 * 20, 16.7), 1);
});

test("drs settles where the frames are on time and tries higher ever more rarely", () => {
  const drs = createDrs(), gpu = (s) => (s > 0.86 ? 25 : 16.7); // (only 0.84 and lower keep 60 fps)
  run(drs, 60 * 120, gpu);
  let above = 0;
  for (let i = 0; i < 3600; i++) { drs.sample(gpu(drs.scale)); above += drs.scale > 0.86; }
  assert.ok(above < 3600 * 0.06, `above for ${above} frames of 3600`);
});

test("drs: when the floor does not reach 60 fps either, full resolution unless it costs frames", () => {
  assert.equal(run(createDrs(), 600, 33.3), 1); // (late at every scale)
  assert.equal(run(createDrs(), 600, (s) => (s > 0.8 ? 50 : 33.3)), 0.72);
});

test("drs stays inert when disabled (software GPU)", () => {
  const drs = createDrs({ disabled: true });
  assert.equal(run(drs, 90, 35), 1);
  drs.setDisabled(false);
  assert.equal(run(drs, 40, 35), 0.92);
  drs.setDisabled(true);
  assert.equal(drs.scale, 1);
});
