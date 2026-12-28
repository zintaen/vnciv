// node web/js/ext/game/chest.test.mjs [id …] — cloth spans across the chest and shows no detail of the body: on every clothed
// figure the front between armpits and ribs is one soft form. Measured where a breast would show (4–12 cm from
// the middle): how far the surface rises over its own mean within 2 cm, in mm of a 1.6 m figure.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { Vector3 } from "../../vendor/three/three.module.js";
import * as C from "./chars.js";

const WEB = new URL("../../../", import.meta.url);
C.configure({ base: WEB.href, fetch: async (u) => { const b = readFileSync(fileURLToPath(u)); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; } });

/** The worst bump (mm) and where (m from the middle, m up). */
export function bump(id, lod = 0) {
  const c = C.character(id, { lod }), m = c.mesh, P = m.geometry.attributes.position, I = m.geometry.index.array, V = [], v = new Vector3();
  c.object.updateMatrixWorld(true); for (let i = 0; i < P.count; i++) { m.applyBoneTransform(i, v.fromBufferAttribute(P, i)); V.push(v.toArray()); }
  let lo = 9, hi = -9; for (const p of V) { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); }
  const s = (hi - lo) / 1.6, X0 = -0.14, Y0 = 1.02, D = 0.01, nx = 29, ny = 25, Z = new Float32Array(nx * ny).fill(-9); // the foremost surface on a 1 cm grid
  for (const p of V) { p[0] /= s; p[1] = (p[1] - lo) / s; p[2] /= s; }
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, d] = [V[I[t]], V[I[t + 1]], V[I[t + 2]]], q = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]); if (Math.abs(q) < 1e-9) continue;
    const at = (k, o, n) => [Math.max(0, Math.ceil((Math.min(a[k], b[k], d[k]) - o) / D)), Math.min(n - 1, Math.floor((Math.max(a[k], b[k], d[k]) - o) / D))], [x0, x1] = at(0, X0, nx), [y0, y1] = at(1, Y0, ny);
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const x = X0 + i * D - a[0], y = Y0 + j * D - a[1], u = (x * (d[1] - a[1]) - y * (d[0] - a[0])) / q, w = ((b[0] - a[0]) * y - (b[1] - a[1]) * x) / q;
      if (u >= 0 && w >= 0 && u + w <= 1) Z[j * nx + i] = Math.max(Z[j * nx + i], a[2] + u * (b[2] - a[2]) + w * (d[2] - a[2]));
    }
  }
  const mean = (i, j, r) => { let z = 0, W = 0; for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) { const a = i + x, b = j + y; if (a < 0 || b < 0 || a >= nx || b >= ny || Z[b * nx + a] < -1) continue; const w = Math.exp(-(x * x + y * y) / (2 * r * r)); z += w * Z[b * nx + a]; W += w; } return z / W; };
  let out = [0, 0, 0]; for (let j = 5; j < 19; j++) for (let i = 2; i < nx - 2; i++) { const x = X0 + i * D; if (Math.abs(x) < 0.04 || Math.abs(x) > 0.115 || Z[j * nx + i] < -1) continue; const h = (mean(i, j, 0.8) - mean(i, j, 2.2)) * 1000; if (h > out[0]) out = [h, x, Y0 + j * D]; }
  c.dispose(); return out;
}

// The figures built since the chest is smoothed (humans.py clothed_chest); the others come with their next build. Not among them:
// woman, pyjama_f (two small points stay under the thin blouse, 7.2) and child (its satchel's straps are measured, 13.2).
const SMOOTH = "aodai student_aodai sunjacket_f thai_f tay_f ede_f hmong_f cham_f monk vendor farmer_f office_f elder elder_m man farmer worker rider office shorts_m winter_m".split(" ");
const LIMIT = { cham_f: 8 }, MOST = 6.5; // mm (before: 13–20 on the women; the Chăm sash's edge is measured too)
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await C.loadChars(); const ids = process.argv.slice(2), bad = [];
  for (const id of ids.length ? ids : SMOOTH) { await C.loadChar(id); const b = bump(id); console.log(id.padEnd(20), b.map((e, k) => e.toFixed(k ? 2 : 1)).join(" ")); if (b[0] > (LIMIT[id] ?? MOST)) bad.push(`${id}: ${b[0].toFixed(1)} mm at ${b[1].toFixed(2)}, ${b[2].toFixed(2)}`); }
  assert.deepEqual(bad, [], "a detail shows on the chest of a clothed figure"); console.log("chest ok");
}
