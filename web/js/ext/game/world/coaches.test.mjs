import test from "node:test";
import assert from "node:assert/strict";
import { BufferAttribute, BufferGeometry } from "../../../vendor/three/three.module.js";
import { carOf, numbered, parted } from "./coaches.js";

test("a coach's panes are its glass between the ends; the end's glass stays dark in the body, no triangle is lost", () => {
  const g = new BufferGeometry(), z = [0, 1, 2, 9.9, 10, 10.1, 0, 1, 2], glass = [1, 1, 1, 1, 1, 1, 0, 0, 0];
  g.setAttribute("position", new BufferAttribute(new Float32Array(z.flatMap((v) => [1.4, 2, v])), 3)); g.setAttribute("normal", new BufferAttribute(new Float32Array(27), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(glass.flatMap((v) => (v ? [0.023, 0.04, 0.061] : [0.7, 0.7, 0.7]))), 3)); g.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  const [body, panes] = parted(g, -9.7, 9.6);
  assert.deepEqual([...panes.index.array], [0, 1, 2]); assert.deepEqual([...body.index.array], [3, 4, 5, 6, 7, 8]);
  assert.deepEqual([...body.attributes.lamp.array], [7, 7, 7, 7, 7, 7, 0, 0, 0]); assert.equal(body.attributes.position, g.attributes.position);
  const m = { geometry: numbered(panes, 3) }; carOf(m, 1, 5); assert.deepEqual([...m.geometry.attributes.car.array], [0, 5, 0]);
});
