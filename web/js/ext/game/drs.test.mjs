import assert from "node:assert/strict";
import test from "node:test";
import { createDrs } from "./drs.js";

test("drs scales down only after settleDown consecutive slow frames and never below min", () => {
  const seen = [];
  const drs = createDrs({ min: 0.72, stepDown: 0.08, targetMs: 17.5, settleDown: 8, onScale: (s) => seen.push(s) });

  for (let i = 0; i < 7; i++) drs.sample(22);
  assert.equal(drs.scale, 1);
  assert.deepEqual(seen, []);

  drs.sample(22);
  assert.equal(drs.scale, 0.92);
  assert.deepEqual(seen, [0.92]);

  for (let i = 0; i < 40; i++) drs.sample(25);
  assert.equal(drs.scale, 0.72);
  assert.ok(seen.every((s) => s >= 0.72 && s <= 1));
});

test("drs ignores outliers and respects hysteresis band", () => {
  const drs = createDrs({ settleDown: 3, settleUp: 4 });
  for (let i = 0; i < 3; i++) drs.sample(21);
  assert.equal(drs.scale, 0.92);

  // Hysteresis band [13, 17.5] should keep scale stable
  for (let i = 0; i < 12; i++) drs.sample(15.5);
  assert.equal(drs.scale, 0.92);

  // Huge compile/tab-switch outlier resets streak without dropping resolution
  for (let i = 0; i < 2; i++) drs.sample(21);
  drs.sample(450);
  drs.sample(21);
  assert.equal(drs.scale, 0.92);

  // Fast frames restore resolution after settleUp
  for (let i = 0; i < 4; i++) drs.sample(10);
  assert.equal(drs.scale, 0.96);
});

test("drs stays inert when disabled (software GPU)", () => {
  const drs = createDrs({ disabled: true });
  for (let i = 0; i < 30; i++) drs.sample(35);
  assert.equal(drs.scale, 1);
  drs.setDisabled(false);
  for (let i = 0; i < 8; i++) drs.sample(35);
  assert.equal(drs.scale, 0.92);
  drs.setDisabled(true);
  assert.equal(drs.scale, 1);
});
