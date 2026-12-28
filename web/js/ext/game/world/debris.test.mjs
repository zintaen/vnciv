// node web/js/ext/game/world/debris.test.mjs
import assert from "node:assert/strict";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { createDebris, MAX, stepPiece } from "./debris.js";

const piece = (h, v = [3, 2, 0]) => ({ p: new Vector3(0, 1, 0), q: new Quaternion(), v: new Vector3(...v), w: new Vector3(1, 2, 5), h });
{ // a plate comes to rest flat on the ground; a stick (a pole) lying down, not standing
  for (const [h, thin] of [[[0.25, 0.06, 0.003], 2], [[0.03, 0.9, 0.03], null]]) {
    const b = piece(h); let n = 0; while (stepPiece(b, 1 / 60, () => 0.2) && n++ < 900);
    assert.ok(b.still, "rests"); const y = (i) => Math.abs(new Vector3(+(i === 0), +(i === 1), +(i === 2)).applyQuaternion(b.q).y);
    if (thin != null) assert.ok(y(thin) > 0.99); else assert.ok(y(1) < 0.05, `a pole lies: ${y(1)}`);
    assert.ok(Math.abs(b.p.y - 0.2) < 0.08 && b.p.x > 0.5);
  }
}
{ // a sign post sheared off at its foot goes down, though the blow only tips it
  const b = { p: new Vector3(0, 1.3, 0), q: new Quaternion(), v: new Vector3(3, 0.5, 0), w: new Vector3(0, 0, -1.6), h: [0.35, 1.3, 0.05] };
  for (let i = 0; i < 900 && !b.still; i++) stepPiece(b, 1 / 60, () => 0);
  assert.ok(b.still && b.p.y < 0.4, `${b.p.y}`);
}
{ // a wall stops it
  const b = piece([0.1, 0.1, 0.1], [8, 1, 0]); for (let i = 0; i < 300; i++) stepPiece(b, 1 / 60, () => 0, (x) => x > 1);
  assert.ok(b.p.x <= 1);
}
{ // bounded; gone when old and unseen, and then the prop is put back
  const s = new Group(), d = createDebris(s, { ground: () => 0 }), g = new BoxGeometry(0.3, 0.4, 0.3), m = new MeshBasicMaterial(); let back = 0;
  for (let i = 0; i < MAX + 9; i++) d.add({ mesh: new Mesh(g, m), v: new Vector3(1, 1, 0), w: new Vector3(), back: () => back++ });
  assert.ok(d.list.length === MAX && back === 0);
  for (let i = 0; i < 80; i++) { d.list.forEach((b) => { b.age += 1; }); d.update(0.016, 0, 0, () => true); }
  assert.equal(d.list.length, MAX, "not while it is seen"); assert.equal(back, 0);
  d.update(0.016, 0, 0, () => false); d.update(80, 0, 0, () => false); assert.ok(d.list.length === 0 && back === MAX + 9, `${back}`);
  d.dispose(); assert.equal(s.children.length, 0);
}
{ // a sign on its pole knocked at a house: neither its middle nor an end of it comes to lie in the wall
  const wall = (x, z, r) => x + r > 1; let n = 0;
  for (let k = 0; k < 24; k++) { const b = { p: new Vector3(0.4, 1.5, 0), q: new Quaternion(), v: new Vector3(3 + (k % 5), 2, (k % 7) - 3), w: new Vector3((k % 3) - 1, (k % 4) - 2, -2 - (k % 6)), h: [0.3, 1.5, 0.05], mu: 0.5 };
    for (let i = 0; i < 600 && stepPiece(b, 1 / 60, () => 0, wall); i++); const e = new Vector3(0, 1.4, 0).applyQuaternion(b.q); if (Math.max(b.p.x, b.p.x + e.x, b.p.x - e.x) > 1.06) n++; }
  assert.equal(n, 0, `${n} of 24 lie in the wall`);
}
console.log("debris ok");
