// node web/js/ext/game/people/other.test.mjs — no two of the same near each other, however many come; another's face on a body leaves its neck and seams where they were.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { HEADS, RESTS, STREET } from "./faces.js";
import { kept } from "./keep.js";
import { cast, FACE, wearing, whole } from "./other.js";

const WHO = new Map(STREET.flatMap((s) => s.as.map((a) => [a, s]))), ids = [...WHO.keys()]; let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pairs = (near) => { let n = 0; for (const [i, a] of near.entries()) for (const b of near.slice(0, i)) if (a.face === b.face && Math.hypot(a.x - b.x, a.z - b.z) < 12) n++; return n; };
// 36 near the eye, drawn as the streets draw them: a few kinds of person over and over
let before = 0, faces = 0; for (let t = 0; t < 300; t++) { const few = Array.from({ length: 12 }, () => ids[Math.floor(r() * ids.length)]).filter((c) => WHO.get(c).age > 17), list = Array.from({ length: 36 }, () => ({ char: few[Math.floor(r() * few.length)], x: (r() - 0.5) * 36, z: (r() - 0.5) * 36, phase: r() })); for (const h of list) h.dEye = Math.hypot(h.x, h.z) * 0.7;
  before += pairs(list.map((h) => ({ ...h, face: WHO.get(h.char).id }))); cast(list, WHO); const near = list.filter((h) => h.face); faces += new Set(near.map((h) => h.face)).size / near.length; assert.equal(pairs(near), 0, `crowd ${t}`);
  const had = near.map((h) => h.face); for (const h of near) h.c = { follow: { off: false } }; for (const h of list) { h.x += r() * 8 - 4; h.dEye = Math.hypot(h.x, h.z) * 0.7; } cast(list, WHO); assert.deepEqual(near.map((h) => h.face), had); } // (nobody's face changes while they are seen)
assert.ok(before > 1000);
{ const kids = Array.from({ length: 6 }, (_, i) => ({ char: "child", x: i, z: 0, dEye: 3, phase: r() })); cast(kids, WHO); assert.equal(new Set(kids.map((h) => h.face)).size, 6); }
// 12 persons by chance: at least five faces at rest among them, 99 times in 100
let few5 = 0; for (let t = 0; t < 2000; t++) { const s = STREET.map((x) => [r(), x.rest]).sort((a, b) => a[0] - b[0]).slice(0, 12); few5 += new Set(s.map((x) => x[1])).size < 5; } assert.ok(few5 < 20, `${few5} of 2000`); assert.equal(new Set(STREET.map((s) => s.rest)).size, 8); assert.equal(Object.keys(RESTS).length, 8);

const A = new URL("../../../../assets/game/people/", import.meta.url), D = JSON.parse(readFileSync(new URL("bones.json", A))).bones, hb = D.findIndex(([n]) => n === "head"), files = new Map(), get = async (id) => files.get(id) || files.set(id, await kept(new Response(readFileSync(new URL(`street-${id}.gz`, A))))).get(id);
if (existsSync(new URL("street-h1.gz", A))) {
  const all = process.env.ALL, bodies = all ? STREET : ["m27", "w23", "w26", "b10", "m46"].map((i) => FACE.get(i)); let made = 0, worst = 0, ms = 0;
  for (const s of bodies) for (const f of all ? FACE.values() : ["m45", "w34", "w44", "h1", "h5", "m51"].map((i) => FACE.get(i))) { if (f === s || (f.sex !== s.sex && s.age > 13) || (f.age < 13) !== (s.age < 13)) continue;
    const a = await get(s.id), b = await get(f.id), t = performance.now(), m = wearing(a, b, s, f, hb); ms = Math.max(ms, performance.now() - t); made++;
    const part = (x, k) => x.parts.find((p) => p[0] === k)[2], g = part(m, "head"), P = g.attributes.position.array, H = part(a, "head").attributes.position.array, I = g.index.array, E = new Map(); assert.ok(P.every(Number.isFinite));
    for (let i = 0; i < I.length; i += 3) for (let k = 0; k < 3; k++) { const p = I[i + k], q = I[i + ((k + 1) % 3)], e = p < q ? p * 65536 + q : q * 65536 + p; E.set(e, (E.get(e) || 0) + 1); }
    const y0 = a.body.rig.pos[hb].y; for (const [e, n] of E) if (n === 1) for (const v of [Math.floor(e / 65536), e % 65536]) if (P[v * 3 + 1] < y0 - 0.05) worst = Math.max(worst, Math.hypot(P[v * 3] - H[v * 3], P[v * 3 + 1] - H[v * 3 + 1], P[v * 3 + 2] - H[v * 3 + 2])); // the neck's edge: where the body's skin begins
    if (!whole(s, f)) assert.equal(part(m, "hair").attributes.position.count, part(a, "hair").attributes.position.count + part(b, "hair").attributes.position.count);
  }
  assert.ok(worst < 5e-4, `the neck's edge moved by ${(worst * 1000).toFixed(2)} mm`); console.log(`other: ${made} faces on other bodies, the neck's edge moves ${(worst * 1000).toFixed(2)} mm at most, ${ms.toFixed(0)} ms at most`);
}
console.log(`other: ok; pairs of the same person within 12 m in 300 crowds: ${before} before, 0 now; ${((100 * faces) / 300).toFixed(0)} % of those near have a face of their own`);
