// node web/js/ext/game/world/memorials.test.mjs — each memorial stands at the height written down, on a footing that reaches down; the block it replaces is gone.
import assert from "node:assert/strict";
import { Box3 } from "../../../vendor/three/three.core.js";
import { MEMORIALS, memorialParts, withMemorials } from "./memorials.js";
for (const [id, L] of Object.entries(MEMORIALS)) for (const m of L) {
  assert.ok(m.from || /assumed/.test(m.inferred), `${id}: where from?`);
  const C = { buildings: [[32, 5, m.x - 9, m.y - 9, m.x + 9, m.y - 9, m.x + 9, m.y + 9, m.x - 9, m.y + 9], [32, 5, 9e3, 9e3, 9e3 + 5, 9e3, 9e3, 9e3 + 5]] }, w = withMemorials(C, id);
  assert.equal(w.buildings.length, 1 + L.filter((q) => q.form !== "none").length, `${id}: the block gone, its foot there`);
  const b = new Box3();
  if (m.form === "none") continue;
  for (const [g, , q] of memorialParts(m)) { const c = g.clone().applyMatrix4(q); c.computeBoundingBox(); b.union(c.boundingBox); }
  assert.ok(b.min.y < -3.9, `${id}: a footing down to the bed of a pond`); assert.ok(Math.abs(b.max.y - m.h) < 0.01, `${id}: ${b.max.y} m, not ${m.h}`);
}
assert.deepEqual(withMemorials({ buildings: [] }, "vinh"), {});
console.log("ok memorials");
