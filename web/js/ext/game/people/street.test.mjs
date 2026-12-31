// node web/js/ext/game/people/street.test.mjs — one shadow for a person: behind the skin's own triangles stand all its pieces' few, in the same place and on the same bones.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { STREET } from "./faces.js";
import { kept } from "./keep.js";
import { joinShade, Street } from "./street.js";

for (const s of process.env.ALL ? STREET : STREET.slice(0, 3)) {
  const x = await kept(new Response(readFileSync(new URL(`../../../../assets/game/people/street-${s.id}.gz`, import.meta.url)))), list = x.parts.filter(([k]) => k !== "eye").map(([, , g]) => [g, (g.userData.far || g).index.array]), t = performance.now();
  joinShade(x.parts); const ms = performance.now() - t, g = x.parts.find(([k]) => k === "skin")[2], A = g.attributes; if (process.argv.includes("-v")) console.log(s.id, ms.toFixed(0), "ms");
  for (const h of [g, g.userData.far]) { let i = h.userData.own; assert.equal(h.drawRange.count, i); for (const [q, I] of list) for (const v of I) { const o = h.index.array[i++]; for (const k of ["position", "skinIndex", "skinWeight", "fix0", "fixj"]) for (let c = 0; c < A[k].itemSize; c++) if (Math.abs(A[k].getComponent(o, c) - q.attributes[k].getComponent(v, c)) > 1e-4) assert.fail(`${s.id} ${k}`); } assert.equal(i, h.index.count); }
}
{ // a file of another release or a broken one: nothing is thrown (each throw left the whole crowd as it was drawn before), it is said once
  const S = new Street(new Map(), async (n) => new Response(readFileSync(new URL(`../../../../assets/game/people/${n}`, import.meta.url)))), [a, b] = STREET.filter((s) => s.sex === "f" && s.age > 25), h = { char: a.as[0], face: b.id }, said = [], tell = console.error; console.error = (...x) => said.push(x.join(" "));
  const get = async (n = 2000) => { let r = null; for (let i = 0; i < n && !r; i++) { S.at = i; r = S.ready(h); if (!r) await new Promise((ok) => setTimeout(ok, 5)); } return r; }, both = `${a.id} ${b.id}`;
  assert.ok(await get()); assert.ok(S.set.get(both)); assert.equal(said.length, 0); S.set.clear(); const head = S.made.get(b.id).parts.find(([k]) => k === "head")[2], p = head.attributes.position; head.setAttribute("position", new p.constructor(p.array.slice(3), 3));
  assert.ok(await get()); assert.equal(S.set.get(both), null); assert.ok(S.set.get(a.id)); assert.equal(said.length, 1); // (another number of points: their own face)
  S.set.delete(a.id); S.made.get(a.id).parts = [["skin", "", null]]; assert.equal(await get(30), null); assert.equal(said.length, 2, said.join()); console.error = tell; // (nor their own: the far figure stays)
}
console.log("street: ok");
