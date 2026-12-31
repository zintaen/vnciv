import test from "node:test";
import assert from "node:assert/strict";
import { Group, Scene } from "../../../vendor/three/three.module.js";
import { BEAMS, beamU, dark, past, placeBeams, shine } from "./beams.js";

test("the nearest lit vehicles have the beams; one put away or switched off has none; by day none", () => {
  const S = new Scene(), all = Array.from({ length: BEAMS + 4 }, (_, i) => { const object = new Group(); object.position.set(i * 3, 0, i * 2); object.rotation.y = Math.PI / 2; S.add(object); const b = { object, at: [0, 0.7, 1], half: 0, k: 1 }; shine(b); return b; });
  const U = beamU.value, xs = () => Array.from({ length: BEAMS }, (_, i) => (U[i * 8 + 3] > 0 ? Math.round(U[i * 8]) : null));
  assert.equal(placeBeams(0, 0, 1), BEAMS);
  assert.deepEqual(xs(), all.slice(0, BEAMS).map((_, i) => i * 3 + 1)); // (the lamp 1 m ahead of each, ahead = +x)
  assert.ok(Math.abs(U[4] - 1) < 1e-6 && Math.abs(U[5]) < 1e-6 && U[3] > U[(BEAMS - 1) * 8 + 3], "its way ahead; the last one fades");
  assert.ok(past(3, 0) < 0.1 && past(20, 0) === 1 && past(3, 2) === 1 && past(-3, 0) === 1, "the one behind in a queue lights nothing but a back");
  S.remove(all[0].object); dark(all[1]);
  assert.equal(placeBeams(0, 0, 1), BEAMS); assert.equal(xs()[0], 7);
  const object = new Group(); object.position.set(45, 0, 0); S.add(object); const train = { object, at: [0, 3, 8], half: 1, k: 3 }; shine(train); placeBeams(0, 0, 1); assert.ok(xs().includes(45), "the train's lamps before the last of a queue"); dark(train);
  assert.equal(placeBeams(0, 0, 0), 0); assert.equal(U[3], 0);
});
