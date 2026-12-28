// node web/js/ext/game/people/dress.test.mjs — every person of the game has one new figure; each dress of dress.js names its source, is a whole net, and its bones' shares are whole.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { BODY, geometries, loadBody, shape } from "./body.js";
import { DRESS, HEADCLOTH } from "./dress.js";
import { STREET } from "./faces.js";

const at = (n) => new URL(`../../../../assets/game/${n}`, import.meta.url), D = await loadBody(BODY.map((n) => new Response(readFileSync(at(`people/${n}`))))), as = STREET.flatMap((s) => s.as), all = Object.keys(JSON.parse(readFileSync(at("chars/chars.json"))).characters);
assert.equal(new Set(as).size, as.length, "one figure stands for a person twice"); assert.equal(new Set(STREET.map((s) => s.id)).size, STREET.length); assert.deepEqual(all.filter((id) => !as.includes(id)), [], "people without a new figure");
for (const [n, d] of Object.entries(DRESS)) if (d.cut) { assert.ok(d.by, `${n}: after what?`); assert.ok(STREET.some((s) => s.wear.includes(n)), `${n}: nobody wears it`); }
for (const s of STREET.filter((s) => DRESS[s.wear.at(-1)])) {
  assert.ok(!s.khan || HEADCLOTH[s.khan], s.id); assert.ok(!s.legs || DRESS[s.legs], s.id); const B = shape(D, s), { wear } = geometries(D, B);
  for (const [n, g] of wear) { const P = g.attributes.position.array, w = g.attributes.skinWeight.array; assert.ok(P.every(Number.isFinite) && g.index.count > 90, `${s.id} ${n}`); for (let i = 0; i < w.length; i += 4) assert.equal(w[i] + w[i + 1] + w[i + 2] + w[i + 3], 255, `${s.id} ${n}: point ${i / 4}`); }
  if (DRESS[s.wear.at(-1)].skirt) assert.ok(!wear.some(([n]) => n === "trousers"), s.id);
}
console.log(`dress ok: ${as.length} people of the game, ${STREET.length} figures`);
