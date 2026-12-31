// node web/js/ext/game/people/faces.test.mjs — all invented people: a lid never cuts into the eyeball and both meet when shut; no lock of hair lies in skin or cloth; what one head costs.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { BODY, geometries, loadBody, shape } from "./body.js";
import { FACES, HEADS, SCANNED, STREET } from "./faces.js";
import { hair } from "./hair.js";

const D = await loadBody(BODY.map((n) => new Response(readFileSync(new URL(`../../../../assets/game/people/${n}`, import.meta.url))))), names = new Set([...D.faces, ...D.scan.names]);
for (const s of [...FACES, ...SCANNED]) {
  for (const k of Object.keys(s.face)) assert.ok(names.has(k), `${s.id}: no measure ${k}`);
  const t0 = performance.now(), B = shape(D, s), g = geometries(D, B), h = hair(D, B, g.head, g.wear, { style: s.hair, ...s.look }), ms = performance.now() - t0; let cut = 0, gap = 0;
  B.eyes.balls.forEach(({ c, R, wide, up, low }, e) => { const sg = e ? -1 : 1, at = (v, b) => { const [d, o] = B.eyes.move.get(v) || [[0, 0, 0], [0, 0, 0]]; return [0, 1, 2].map((j) => B.V[v * 3 + j] + d[j] * b + o[j] * 4 * b * (1 - b)); };
    for (const v of [...up, ...low]) for (let b = 0; b <= 1.001; b += 0.1) { const p = at(v, b), w = wide[(p[0] - c[0]) * sg < 0 ? 0 : 1]; cut = Math.max(cut, 1000 * (R - Math.hypot((p[0] - c[0]) * R / w, p[1] - c[1], p[2] - c[2]))); }
    const L = low.map((v) => at(v, 1)); for (const v of up.slice(2, -2)) { const p = at(v, 1); gap = Math.max(gap, 1000 * Math.min(...L.map((q) => Math.hypot(q[0] - p[0], (q[1] - p[1]))))); } });
  const G = h.userData.ground, X = h.attributes.position.array, J = h.attributes.fixj.array, bad = []; let n = 0; for (let i = 0; i < X.length / 3; i += 2) { const p = [0, 1, 2].map((k) => (X[i * 3 + k] + X[i * 3 + 3 + k]) / 2); if (J[i * 4] !== 2) continue; // (brows and lashes grow from the skin)
    n++; const d = G.dist(p, [0, 0, 0]) * 1000; if (d < -1) bad.push(d); }
  if (process.argv.includes("-v")) console.log(s.id, "lid in eye", cut.toFixed(2), "mm, gap shut", gap.toFixed(2), "mm; hair in skin", bad.length, "of", n, Math.min(0, ...bad).toFixed(1), "mm;", ms.toFixed(0), "ms;", g.head.index.count / 3, "+", h.index.count / 3, "triangles");
  assert.ok(cut < 0.3, `${s.id}: a lid ${cut.toFixed(2)} mm inside the eye`); assert.ok(gap < 2.5, `${s.id}: lids ${gap.toFixed(2)} mm apart when shut`); assert.ok(bad.length <= n * 0.01, `${s.id}: ${bad.length} of ${n} points of hair inside skin or cloth`);
}
// everybody of the street looks at rest: the upper lid lies 1 to 2 mm over the iris (to 3 in old age), the lower at its edge, and no white line under it
for (const s of [...STREET, ...HEADS]) { const B = shape(D, s), mm = B.H / 1600; for (const [e, { c, U, L, dy }] of B.eyes.balls.entries()) { const at = (T) => { const x = c[0] * (e ? -1 : 1); let k = 0; while (k < T.length - 2 && x > T[k + 1][0]) k++; const f = (x - T[k][0]) / (T[k + 1][0] - T[k][0]); return T[k][1] + (T[k + 1][1] - T[k][1]) * f; }, m = c[1] + dy, over = 5.89 - (at(U) - m) / mm, under = 5.89 - (m - at(L)) / mm;
  assert.ok(over > 0.85 && over < 2.1 + Math.max(0, Math.min(1, (s.age - 45) / 25)), `${s.id}: the lid covers ${over.toFixed(1)} mm of the iris`); assert.ok(under > 0 && under < 1.6, `${s.id}: ${under.toFixed(1)} mm under the lower lid`); } }
console.log("faces: ok");
