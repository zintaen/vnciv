// node web/js/ext/game/world/crossing_parts.test.mjs
import assert from "node:assert/strict";
import { Vector3 } from "../../../vendor/three/three.module.js";
import { armsOf, houseOf, partsOf, placeOf, stillOf, UP } from "./crossing_parts.js";

const side = (o) => ({ x: 0, y: 0, h: Math.PI / 2, hw: 3, posts: [[3.5, 0, 6.8, Math.PI, false]], mast: [4.2, -0.6], ...o }); // (who comes drives north)
const c = { arms: "full", lamps: true, sin: 1, guess: false, sides: [side(), side({ posts: [[-3.5, 0, 3.3, 0, true], [3.5, 0, 3.3, Math.PI, false]] })] };
const A = armsOf([c, { ...c, guess: true }], () => 2), end = (a, p, x = 0, y = 0, z = 0) => new Vector3(x, y, z).applyMatrix4(placeOf(a, p));
assert.deepEqual(A.map((a) => a.kind), ["hand", "hand", "hand", "auto", "auto", "auto"]);
for (const a of A) for (const angle of [0, 0.7, UP]) {
  a.a = angle; const P = partsOf(a), arm = P.filter((p) => /_(mid|tip)$/.test(p.n)), ux = Math.cos(a.h);
  let x = 0.6; for (const p of arm) { const q = end(a, p); assert.ok(Math.abs(Math.hypot(q.x - a.x, q.y - 3.1) - x) < 1e-6, "no gap between the arm's pieces"); x = Math.hypot(end(a, p, /tip/.test(p.n) ? 0.3 : 0.6).x - a.x, end(a, p, /tip/.test(p.n) ? 0.3 : 0.6).y - 3.1); }
  assert.ok(Math.abs(x - a.len) < 1e-6, "as long as planned"); const tip = end(a, arm.at(-1), 0.3); assert.ok(Math.abs(tip.x - (a.x + ux * a.len * Math.cos(angle))) < 1e-6 && Math.abs(tip.y - 3.1 - a.len * Math.sin(angle)) < 1e-6);
  for (const p of P.filter((p) => p.on === "hang")) { const q = end(a, p), f = end(a, p, 0, -0.55); assert.ok(Math.abs(q.x - f.x) < 1e-6 && Math.abs(q.y - f.y - 0.55) < 1e-6, "the net's rods hang straight down"); }
  if (a.kind === "auto") { const l = P.filter((p) => p.n === "lx_lens" && !p.clear).map((p) => new Vector3(0, 0, 1).transformDirection(placeOf(a, p)).z); assert.ok(l.length && l.every((z) => z > 0.99), "its lamps look at who comes"); }
}
assert.equal(partsOf(A[0]).filter((p) => p.n === "lx_rest").length, 1); assert.equal(partsOf(A[1]).filter((p) => p.n === "lx_rest").length, 0);
{ // the rolled gate: shut it covers the road, open none of it
  const [g] = armsOf([{ ...c, sides: [side({ strip: [3.4, 0, 0] })] }], () => 0), P = partsOf(g).filter((p) => /^lx_gate(_stop)?$/.test(p.n)), xs = () => P.flatMap((p) => [end(g, p).x, end(g, p, 3).x]);
  assert.equal(g.kind, "gate"); g.a = 0; assert.ok(Math.min(...xs()) <= -3 && Math.max(...xs()) <= 3.41); g.a = UP; assert.ok(Math.min(...xs()) >= 3.39);
  assert.ok(P.every((p) => new Vector3(0, 0, 1).transformDirection(placeOf(g, p)).z > 0.99), "its board looks at who comes");
}
{ const S = stillOf({ ...c, hut: [9, 9, Math.PI, "house"] }, () => 0), m = S.find((p) => p.n === "lx_mast2"); assert.ok(new Vector3(0, 0, 1).transformDirection(m.m).z > 0.99, "the mast's face"); assert.ok(new Vector3(0, 0, 1).transformDirection(S.find((p) => p.n === "lx_house").m).x < -0.99, "the door's side"); assert.equal(stillOf({ ...c, arms: null }, () => 0).filter((p) => p.lens === 3).length, 2); }
{ const [r] = houseOf([{ hut: [10, 20, Math.PI / 2, "house"] }]), xs = r.filter((_, i) => i % 2 === 0), ys = r.filter((_, i) => i % 2); assert.ok(Math.abs(Math.max(...xs) - 12.8) < 1e-9 && Math.abs(Math.max(...ys) - 21.9) < 1e-9, "the door looks north: 5.6 m from east to west, 3.8 m deep"); }
console.log("crossing_parts: ok");
