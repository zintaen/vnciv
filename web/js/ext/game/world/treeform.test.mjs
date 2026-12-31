// No two neighbours alike, the same tree every time, and the CPU's numbers are the shader's. node treeform.test.mjs
import assert from "node:assert/strict";
import { cutCode, cutOff, cutTop, FORM, FORM_V, shapeAt, shapeOf, treeForm } from "./treeform.js";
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
const [T, CUT] = new Function("const { sin, cos, exp, max, abs, floor, sqrt } = Math, min = Math.min, fract = (v) => v - floor(v), atan = Math.atan2, mix = (a, b, t) => a + (b - a) * t, vec3 = (...v) => v, smoothstep = (a, b, v) => { const u = Math.min(1, Math.max(0, (v - a) / (b - a))); return u * u * (3 - 2 * u); };\n" + js.slice(0, js.indexOf("function treeLeaf")) + "\nreturn [treeShape, treeCut];")();
for (let i = 0; i < 3000; i++) { const x = (r() - 0.5) * 900, z = (r() - 0.5) * 900, p = [(r() - 0.5) * 12, r() * 26 - 0.5, (r() - 0.5) * 12], a = shapeOf(treeForm(x, z), p), b = T({ x: p[0], y: p[1], z: p[2] }, { x, y: z }); for (const k of [0, 1, 2]) assert.ok(Math.abs(a[k] - b[k]) < 1e-9, `${p} -> ${a} | ${b}`); }
// a tree pruned round the wires: the shader takes what the CPU says is taken; nothing is left above T under the line, nor beyond the pole, and the foot always stays
for (let i = 0, off = 0; i < 6000; i++) {
  const T0 = 4 + r() * 4, e = r() * 6, a = r() * 6.283, pole = r() < 0.5 ? [2 + r() * 3, r() * 6.283] : null, c = cutCode(T0, { wire: [e, a], pole }).map(Math.fround), p = [(r() - 0.5) * 12, r() * 16, (r() - 0.5) * 12];
  const q = cutOff(c, p), [h, u1, w] = CUT({ x: p[0], y: p[1], z: p[2] }, { x: c[0], y: c[1], z: c[2] }), k = h - 12 * Math.max(0, u1); if (Math.abs(k) > 1e-4 && Math.abs(w) > 1e-4) assert.equal(q, w > 0 || k > 0, `cut: ${p}`);
  const u = p[0] * Math.cos(a) + p[2] * Math.sin(a); if (p[1] > T0 + 0.01 && u > e + 0.1) assert.ok(q, `under the line: ${p[1]} of ${T0}`); assert.ok(q || p[1] <= cutTop(c, p[0], p[2]) + 1e-6);
  if (pole && p[0] * Math.cos(pole[1]) + p[2] * Math.sin(pole[1]) > pole[0] + 0.02) assert.ok(q, "off the pole"); assert.ok(!cutOff(c, [0, 2, 0])); off += q; if (i === 5999) assert.ok(off > 1500 && off < 5000, `${off}`);
}
assert.ok(!cutOff([1, 1, 1], [3, 9, 2]) && !cutOff(null, [3, 9, 2]) && CUT({ x: 3, y: 9, z: 2 }, { x: 1, y: 1, z: 1 }).every((v) => v < 0));
console.log(`treeform ok: neighbours differ in ${least} of 13 numbers at the least, shapes ${shapes}`);
