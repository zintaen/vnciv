import assert from "node:assert/strict";
import { test } from "node:test";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from "../../../vendor/three/three.module.js";
import { vehicleWhole } from "./veh_whole.js";

test("a vehicle at rest is one mesh a moving part and material; opened, its parts are back", () => {
  const m = new MeshStandardMaterial(), glass = new MeshStandardMaterial(), car = new Group(), wheel = new Group(), door = new Group(), g = new BoxGeometry(1, 1, 1); g.setAttribute("color", g.attributes.normal.clone());
  const part = (up, mat, x) => { const q = new Mesh(g, mat); q.position.x = x; up.add(q); return q; };
  car.position.set(50, 0, 9); door.position.set(3, 0, 0); door.rotation.y = 0.3; car.add(wheel, door);
  const parts = [part(car, m, 0), part(door, m, 1), part(car, glass, 0), part(door, glass, 1), part(wheel, m, 7)];
  const whole = vehicleWhole(car, [wheel, null]), drawn = () => { const L = []; car.traverse((n) => n.isMesh && n.layers.mask && L.push(n)); return L; };
  assert.equal(drawn().length, 5); whole(true); assert.equal(drawn().length, 3);
  const one = drawn().find((n) => n.name === "whole" && n.material === m), p = one.geometry.attributes.position; assert.equal(p.count, 48); assert.equal(one.geometry.index.count, 72);
  car.updateMatrixWorld(true); // the door's corners are where the door has them
  for (let i = 0; i < 24; i++) assert.ok(new Vector3().fromBufferAttribute(p, i).applyMatrix4(one.matrixWorld).distanceTo(new Vector3().fromBufferAttribute(g.attributes.position, i).applyMatrix4(parts[1].matrixWorld)) < 1e-4);
  whole(false); assert.deepEqual(drawn().map((n) => n.id).sort(), parts.map((n) => n.id).sort());
});
