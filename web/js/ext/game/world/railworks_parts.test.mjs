// node web/js/ext/game/world/railworks_parts.test.mjs
import assert from "node:assert/strict";
import { Vector3 } from "../../../vendor/three/three.module.js";
import { trussParts, tunnelParts } from "./railworks_parts.js";

const on = (p, x = 0, y = 0, z = 0) => { const v = new Vector3(x, y, z).applyMatrix4(p.m); return [v.x, -v.z, v.y]; }, near = (a, b, e = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < e);
for (const b of [[130, 40, 9], [-60, 12, 5], [5, -44, 6]]) {
  const a = [10, 20, 6], P = trussParts({ a, b, ground: () => -3 }), B = P.filter((p) => p.n === "rw_bay" || p.n === "rw_end"), E = P.filter((p) => p.n === "rw_end");
  assert.ok(near(on(E[0]), a) && near(on(E.at(-1)), b), "from the first end to the last"); assert.equal(E.length % 2, 0); assert.equal(E.length / 2 + 1, P.filter((p) => p.n === "rw_cap").length, "a pier under each joint");
  const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), sum = B.reduce((s, p) => s + new Vector3().setFromMatrixColumn(p.m, 2).length() * 6, 0); assert.ok(Math.abs(sum - L) < 0.2, `no gap: ${sum} ${L}`);
  for (const p of P.filter((q) => q.n === "rw_pier")) assert.ok(Math.abs(on(p, 0, -1)[2] - -3.5) < 1e-6, "half a metre into the ground");
}
const h = 0.7, T = tunnelParts({ x: 3, y: 4, z: 5, h }), m = T[0]; assert.ok(near(on(m, 0, 0, 1), [3 + Math.cos(h), 4 + Math.sin(h), 5]), "its face looks out of the hill"); assert.equal(T.filter((p) => p.n === "rw_bore").length, 8);
const n = T.find((p) => p.n === "rw_niche"), o = on(n), f = on(n, 0, 0, 1), q = on(m, 0, 0, -12); assert.ok(Math.hypot(f[0] - q[0], f[1] - q[1]) < Math.hypot(o[0] - q[0], o[1] - q[1]), "a refuge looks at the track");
console.log("railworks_parts: ok");
