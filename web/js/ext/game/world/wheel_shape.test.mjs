import test from "node:test";
import assert from "node:assert/strict";
import { bentRim, flatDrop, flatTyre, wheelShape } from "./wheel_shape.js";
const W = { r: 0.302, rim: 0.196 }, ring = (r, n = 72) => Array.from({ length: n }, (_, i) => [0.08, r * Math.sin((i / n) * 6.2832), r * Math.cos((i / n) * 6.2832)]);

test("a flat tyre: whole above, on the ground below, the rim round, the axle lower by as much", () => {
  for (const t of [0, 1.1, 4]) { // (however far the wheel has turned)
    const dy = -Math.cos(t), dz = Math.sin(t), down = (p) => p[1] * dy + p[2] * dz, L = ring(W.r).map((p) => flatTyre(p, W, 1, dy, dz));
    assert.ok(Math.abs(Math.max(...L.map(down)) - (W.r - flatDrop(W, 1))) < 1e-9);
    assert.ok(L.filter((p) => down(p) < 0).every((p) => Math.abs(Math.hypot(p[1], p[2]) - W.r) < 1e-9 && p[0] === 0.08));
    assert.ok(L.some((p) => p[0] > 0.09), "it bulges");
    assert.deepEqual(ring(W.rim * 0.9).map((p) => flatTyre(p, W, 1, dy, dz)), ring(W.rim * 0.9));
  }
  assert.deepEqual(ring(W.r).map((p) => flatTyre(p, W, 0, -1, 0)), ring(W.r));
});
test("a bent rim: wobbles, is dented on one side, whole at the hub; the shader has the same figures", () => {
  const L = ring(W.r).map((p) => bentRim(p, W, 1, 0)), d = L.map((p) => Math.hypot(p[1], p[2]));
  assert.ok(Math.max(...L.map((p) => p[0])) - Math.min(...L.map((p) => p[0])) > 0.07); assert.ok(Math.min(...d) < 0.26 && Math.max(...d) > 0.301);
  assert.deepEqual(bentRim([0.05, 0, 0], W, 1), [0.05, 0, 0]);
  const own = (flatTyre + String(bentRim) + flatDrop); for (const k of ["0.72", "0.13", "0.16", "0.98", "0.02"]) assert.ok(own.includes(k) && wheelShape.includes(k), k);
});
