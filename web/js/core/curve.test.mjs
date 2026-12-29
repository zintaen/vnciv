// node web/js/core/curve.test.mjs — a bend told by a few points becomes a curve through all of them, never OFF_M off the told line; straight roads and corners stay as they are.
import assert from "node:assert/strict";
import { curved, OFF_M } from "./curve.js";
const row = [0]; for (let a = 0; a <= 180; a += 36) row.push(14 * Math.cos((a * Math.PI) / 180), 14 * Math.sin((a * Math.PI) / 180)); row.w = 9;
const c = curved(row), turns = (r) => { let w = 0; for (let i = 1; i + 5 < r.length; i += 2) { const a = Math.atan2(r[i + 3] - r[i + 1], r[i + 2] - r[i]), b = Math.atan2(r[i + 5] - r[i + 3], r[i + 4] - r[i + 2]); w = Math.max(w, Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))); } return w * 57.3; };
assert.equal(c.w, 9); assert.ok(turns(row) > 35 && turns(c) < turns(row) / 2, `${turns(row)} -> ${turns(c)} degrees`);
for (let i = 1; i < row.length; i += 2) assert.ok(c.some((v, k) => k % 2 && v === row[i] && c[k + 1] === row[i + 1]), "a told point is gone");
for (const r of [row, [0, 0, 0, 30, 0, 50, 22, 55, 60, 20, 80]]) { const q = curved(r); let far = 0, side = 0;
  for (let i = 1; i < q.length; i += 2) { let d = Infinity; for (let k = 1; k + 3 < r.length; k += 2) { const dx = r[k + 2] - r[k], dy = r[k + 3] - r[k + 1], t = Math.min(1, Math.max(0, ((q[i] - r[k]) * dx + (q[i + 1] - r[k + 1]) * dy) / (dx * dx + dy * dy))); d = Math.min(d, Math.hypot(q[i] - r[k] - t * dx, q[i + 1] - r[k + 1] - t * dy)); } far = Math.max(far, d); }
  assert.ok(far > 0.1 && far <= OFF_M + 1e-6, `${far} m off`); }
const out = curved(row); for (let i = 1; i < out.length; i += 2) assert.ok(Math.hypot(out[i], out[i + 1]) <= 14.01, "a bend bulges outwards, to the circle it was told from");
const line = [1, 0, 0, 40, 1, 90, 0], corner = [2, 0, 0, 20, 0, 20, 30]; assert.equal(curved(line), line); assert.equal(curved(corner), corner);
console.log("curve tests passed");
