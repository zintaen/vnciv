// node web/js/ext/game/people/street.test.mjs — one shadow for a person: behind the skin's own triangles stand all its pieces' few, in the same place and on the same bones.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { STREET } from "./faces.js";
import { kept } from "./keep.js";
import { joinShade } from "./street.js";

for (const s of process.env.ALL ? STREET : STREET.slice(0, 3)) {
  const x = await kept(new Response(readFileSync(new URL(`../../../../assets/game/people/street-${s.id}.gz`, import.meta.url)))), list = x.parts.filter(([k]) => k !== "eye").map(([, , g]) => [g, (g.userData.far || g).index.array]), t = performance.now();
  joinShade(x.parts); const ms = performance.now() - t, g = x.parts.find(([k]) => k === "skin")[2], A = g.attributes; if (process.argv.includes("-v")) console.log(s.id, ms.toFixed(0), "ms");
  for (const h of [g, g.userData.far]) { let i = h.userData.own; assert.equal(h.drawRange.count, i); for (const [q, I] of list) for (const v of I) { const o = h.index.array[i++]; for (const k of ["position", "skinIndex", "skinWeight", "fix0", "fixj"]) for (let c = 0; c < A[k].itemSize; c++) if (Math.abs(A[k].getComponent(o, c) - q.attributes[k].getComponent(v, c)) > 1e-4) assert.fail(`${s.id} ${k}`); } assert.equal(i, h.index.count); }
}
console.log("street: ok");
