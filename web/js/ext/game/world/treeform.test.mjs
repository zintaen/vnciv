// No two neighbours alike, the same tree every time, and the CPU's numbers are the shader's. node treeform.test.mjs
import assert from "node:assert/strict";
import { FORM, FORM_V, shapeAt, shapeOf, treeForm } from "./treeform.js";
const SEEN = { tall: 0.04, girth: 0.05, spread: 0.05, leanX: 0.012, leanZ: 0.012, bendX: 0.1, bendZ: 0.1, oval: 0.03, ovalAt: 0.6, lobe: 0.03, lobeAt: 0.6, light: 0.05, warm: 0.03 }; // (what one sees of each)
const differ = (p, q) => { const a = treeForm(...p), b = treeForm(...q); return Object.keys(SEEN).filter((k) => Math.abs(a[k] - b[k]) > SEEN[k]).length; };
assert.deepEqual(treeForm(12.5, -7), treeForm(12.5, -7));
let rnd = 7; const r = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647; let least = 99, few = 0, n = 0; const shapes = [0, 0, 0];
for (let s = 0; s < 400; s++) { // streets anywhere within 6 km, any way they run, trees 4 to 12 m apart, planted by a tape: the very same step all along
  const x = (r() - 0.5) * 12000, z = (r() - 0.5) * 12000, a = r() * 6.283, step = 4 + r() * 8, at = (i) => [x + Math.cos(a) * step * i, z + Math.sin(a) * step * i];
  for (let i = 0; i < 40; i++) { shapes[shapeAt(...at(i), 3)]++; for (const j of [1, 2]) { const d = differ(at(i), at(i + j)); least = Math.min(least, d); few += d < 5; n++; } }
}
assert.ok(least >= 2 && few / n < 0.01, `neighbours differ in at least ${least} of 13 numbers; ${((100 * few) / n).toFixed(2)} % of pairs in fewer than five`);
assert.ok(Math.min(...shapes) > 0.3 * Math.max(...shapes), `the shapes come about as often: ${shapes}`);
for (let i = 0; i < 2000; i++) { // the ground of a tile in a GPU's 32-bit numbers: the same tree to the eye
  const x = (r() - 0.5) * 12000, z = (r() - 0.5) * 12000, f = treeForm(x, z), h = treeForm(Math.fround(x), Math.fround(z)); assert.ok(f.tall >= 1 && f.girth > 0.8 && f.girth < 1.32);
  for (const k in FORM) assert.ok(Math.abs(f[k] - h[k]) < SEEN[k] / 5, k);
}
// the shader's own text, run here as JavaScript, moves every point to where shapeOf says
const js = FORM_V.replace(/\/\/.*$/gm, "").replace(/\b(float|vec2|vec3) (\w+)\((.*)\) \{/g, (_, t, n, a) => `function ${n}(${a.replace(/\b(float|vec2|vec3) /g, "")}) {`).replace(/\bfloat /g, "let ").replace(/length\(p\.xz\)/g, "Math.hypot(p.x, p.z)");
const T = new Function("const { sin, cos, exp, max } = Math, atan = Math.atan2, mix = (a, b, t) => a + (b - a) * t, vec3 = (...v) => v, smoothstep = (a, b, v) => { const u = Math.min(1, Math.max(0, (v - a) / (b - a))); return u * u * (3 - 2 * u); };\n" + js.slice(0, js.indexOf("function treeLeaf")) + "\nreturn treeShape;")();
for (let i = 0; i < 3000; i++) { const x = (r() - 0.5) * 900, z = (r() - 0.5) * 900, p = [(r() - 0.5) * 12, r() * 26 - 0.5, (r() - 0.5) * 12], a = shapeOf(treeForm(x, z), p), b = T({ x: p[0], y: p[1], z: p[2] }, { x, y: z }); for (const k of [0, 1, 2]) assert.ok(Math.abs(a[k] - b[k]) < 1e-9, `${p} -> ${a} | ${b}`); }
console.log(`treeform ok: neighbours differ in ${least} of 13 numbers at the least, shapes ${shapes}`);
