// node web/js/ext/game/panels.test.mjs [id …] — how the áo dài, the long tunics and skirts hang on the shipped figures, through
// chars.js as in the game: standing, the front panel lies on belly and thighs from the belt to mid-thigh (it once stood out
// there like a shelf); in every clip the panels stay near what they cover and never go into it. Near figures and far ones.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { Vector3 } from "../../vendor/three/three.module.js";
import * as C from "./chars.js";

const WEB = new URL("../../../", import.meta.url);
C.configure({ base: WEB.href, fetch: async (u) => { const b = readFileSync(fileURLToPath(u)); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; } });
export const DRESS = ["aodai", "student_aodai", "teacher_f"], LONG = ["cham_f", "tay_f", "dao_f", "monk", "monk_khmer", "sunjacket_f", "thai_f", "ede_f", "hmong_f"];
const CLIPS = [["idle", 0], ["walk", 1.4], ["run", 3.8], ["sit", 0], ["ride", 8], ["pillion", 8], ["farm", 0], ["vendor", 0], ["talk", 0], ["idle", 0, "sit"], ["sit", 0, "idle"], ["walk", 1.4, "sit"]], SEATED = ["sit", "ride", "pillion"];

/** Where the first corners of every sixteen triangles lie, once for each picture (it says so: fresh()): [x from, to, y from, to, z from, to]. */
let kept = new Map(); const fresh = () => { kept = new Map(); };
function boxes(V, T, n) {
  let B = kept.get(T); if (B) return B; B = new Float64Array(Math.ceil(n / 16) * 6);
  for (let l = 0; l * 16 < n; l++) for (let k = 0; k < 3; k++) { let a = Infinity, b = -Infinity; for (let t = l * 16; t < Math.min(n, l * 16 + 16); t++) { const v = V[T[3 * t] * 3 + k]; if (v < a) a = v; if (v > b) b = v; } B[l * 6 + k * 2] = a; B[l * 6 + k * 2 + 1] = b; }
  kept.set(T, B); return B;
}
/** Signed distance from p to the triangles tr (corner lists in V) near it: + outside; gap.square: 1 = straight above the nearest one, less = past a rim. */
function gap(p, V, T, n) {
  let best = 9, sign = 1; const px = p[0], py = p[1], pz = p[2], B = boxes(V, T, n);
  for (let l = 0; l < B.length; l += 6) { const far = best + 0.2; if (B[l] - px > far || px - B[l + 1] > far || B[l + 2] - py > far || py - B[l + 3] > far || B[l + 4] - pz > far || pz - B[l + 5] > far) continue; // (none of these sixteen begins near enough)
  for (let t = (l / 6) * 16, end = Math.min(n, t + 16); t < end; t++) {
    const a = T[3 * t] * 3, b = T[3 * t + 1] * 3, c = T[3 * t + 2] * 3;
    if (Math.abs(V[a] - p[0]) > best + 0.2 || Math.abs(V[a + 1] - p[1]) > best + 0.2 || Math.abs(V[a + 2] - p[2]) > best + 0.2) continue;
    const e = [V[b] - V[a], V[b + 1] - V[a + 1], V[b + 2] - V[a + 2]], f = [V[c] - V[a], V[c + 1] - V[a + 1], V[c + 2] - V[a + 2]], w = [p[0] - V[a], p[1] - V[a + 1], p[2] - V[a + 2]];
    const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2], A = dot(e, e), B = dot(e, f), D = dot(f, f), E = dot(e, w), F = dot(f, w), det = A * D - B * B; if (det < 1e-14) continue;
    let u = (D * E - B * F) / det, v = (A * F - B * E) / det;
    if (u < 0 || v < 0 || u + v > 1) { // the nearest point of its rim
      let m = 9e9, U = 0, W = 0; const at = (x, y) => { const q = (w[0] - x * e[0] - y * f[0]) ** 2 + (w[1] - x * e[1] - y * f[1]) ** 2 + (w[2] - x * e[2] - y * f[2]) ** 2; if (q < m) { m = q; U = x; W = y; } }, cl = (x) => Math.max(0, Math.min(1, x));
      at(cl(E / A), 0); at(0, cl(F / D)); const k = cl((F - E + A - B) / (A - 2 * B + D)); at(1 - k, k); u = U; v = W; }
    const r = [w[0] - u * e[0] - v * f[0], w[1] - u * e[1] - v * f[1], w[2] - u * e[2] - v * f[2]], d = Math.sqrt(dot(r, r));
    if (d < best) { best = d; const N = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; const q = dot(r, N); sign = q < 0 ? -1 : 1; gap.square = Math.abs(q) / (d * Math.sqrt(dot(N, N)) + 1e-12); }
  } }
  return best * sign;
}

/** How far in front of what it covers a point of the front panel stands: from the foremost of it within 6 cm to either side, as
 *  cloth spans from thigh to thigh and lies in no hollow between them. */
function proud(p, V, T) {
  let z = -9; const n = 4;
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3; if (Math.min(V[a + 1], V[b + 1], V[c + 1]) > p[1] + 0.02 || Math.max(V[a + 1], V[b + 1], V[c + 1]) < p[1] - 0.02 || Math.max(V[a + 2], V[b + 2], V[c + 2]) < z) continue;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { const u = i / n, v = j / n, w = 1 - u - v, at = (k) => V[a + k] * w + V[b + k] * u + V[c + k] * v; if (Math.abs(at(1) - p[1]) < 0.02 && Math.abs(at(0) - p[0]) < 0.06) z = Math.max(z, at(2)); }
  }
  return z > -9 ? p[2] - z : 0;
}

/** One figure in one clip: the worst over its frames, in cm. */
export function measure(id, clip, speed, lod = 0, from) {
  const c = C.character(id, { lod }), m = c.mesh, g = m.geometry, P = g.attributes.position, J = g.attributes.skinIndex, W = g.attributes.skinWeight, I = g.index.array, n = P.count;
  const names = m.skeleton.bones.map((b) => b.name), fl = new Float32Array(n), arm = new Uint8Array(n), rest = Array.from({ length: n }, (_, i) => new Vector3().fromBufferAttribute(P, i));
  c.object.updateMatrixWorld(true); for (let i = 0; i < n; i++) { m.applyBoneTransform(i, rest[i]); for (let k = 0; k < 4; k++) { const b = names[J.getComponent(i, k)], w = W.getComponent(i, k); if (/^flap_F/.test(b)) fl[i] += w; else if (/^flap_B/.test(b)) fl[i] -= w; else if (/arm|hand|_[123]_/.test(b) && w > 0.2) arm[i] = 1; } }
  const s = c.object.scale.y, under = [], front = [], back = []; // the panels: whole pieces of cloth that ride their bones, looked at between belt and mid-thigh; under: the rest, below the ribs
  const up = Int32Array.from({ length: n }, (_, i) => i), top = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, at = new Map(), piece = new Map();
  for (let i = 0; i < n; i++) { const k = rest[i].toArray().map((e) => Math.round(e * 5e3)).join(); if (at.has(k)) up[top(i)] = top(at.get(k)); else at.set(k, i); }
  for (let t = 0; t < I.length; t += 3) { up[top(I[t + 1])] = top(I[t]); up[top(I[t + 2])] = top(I[t]); }
  for (let i = 0; i < n; i++) if (Math.abs(fl[i]) > Math.abs(piece.get(top(i)) || 0)) piece.set(top(i), fl[i]);
  const low = new Map(); for (let i = 0; i < n; i++) low.set(top(i), Math.min(low.get(top(i)) ?? 9, rest[i].y)); // (a bodice or a tunic's tail ends above the thighs: not what the panels lie on)
  const of = Float32Array.from({ length: n }, (_, i) => { const f = piece.get(top(i)) || 0; return Math.abs(f) < 0.5 ? 0 : Math.abs(fl[i]) > 0.03 ? Math.sign(fl[i]) : Math.sign(f); });
  for (let t = 0; t < I.length; t += 3) { const q = [I[t], I[t + 1], I[t + 2]]; if (q.every((i) => !of[i] && low.get(top(i)) < 0.6 * s && !arm[i] && rest[i].y < 0.93 * s && rest[i].y > 0.3 * s)) under.push(...q); }
  for (let i = 0; i < n; i++) if (!arm[i] && rest[i].y > 0.6 * s && rest[i].y < 0.86 * s && Math.abs(rest[i].x) < 0.115 * s) { if (of[i] > 0) front.push(i); else if (of[i] < 0) back.push(i); }
  const R = new Float32Array(rest.flatMap((e) => e.toArray())); fresh(); for (const L of [front, back]) for (let k = L.length - 1; k >= 0; k--) if (gap([R[L[k] * 3], R[L[k] * 3 + 1], R[L[k] * 3 + 2]], R, under, under.length / 3) < -0.003 * s) L.splice(k, 1); // (a skirt's top under its tunic)
  // the other way round: what is under the front panel and comes out through it (its outer faces: away from the body)
  const face = [], leg = []; for (let t = 0; t < I.length; t += 3) { const [a, b, d] = [I[t], I[t + 1], I[t + 2]]; if (!(of[a] > 0 && of[b] > 0 && of[d] > 0)) continue; const N = rest[b].clone().sub(rest[a]).cross(rest[d].clone().sub(rest[a])); if (N.x * rest[a].x + N.z * rest[a].z > 0) face.push(a, b, d); }
  for (const i of new Set(under)) if (rest[i].z > 0 && Math.abs(rest[i].x) < 0.1 * s && rest[i].y > 0.45 * s && rest[i].y < 0.86 * s) leg.push(i);
  const X = new Float32Array(n * 3), v = new Vector3(), out = { bare: 0, bareN: 0, proud: 0, far: 0, in: 0, inN: 0, n: front.length + back.length }; c.play(from || clip, 0);
  if (from) { for (let f = 0; f < 45; f++) c.update(1 / 30); c.play(clip); } // (getting up and sitting down: every frame of the change)
  for (let f = 0; f < 60; f++) {
    c.object.position.z += speed / 30; c.update(1 / 30); if (from ? f > 24 : f < 24 || f % 4) continue;
    c.object.updateMatrixWorld(true); m.skeleton.update(); for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i); m.applyBoneTransform(i, v); X[i * 3] = v.x; X[i * 3 + 1] = v.y; X[i * 3 + 2] = v.z; }
    fresh(); let bad = 0; for (const [L, isF] of [[front, 1], [back, 0]]) for (const i of L) { const d = gap([X[i * 3], X[i * 3 + 1], X[i * 3 + 2]], X, under, under.length / 3) * 100 / s; if (d < -0.3 && gap.square > 0.9) { bad++; out.in = Math.max(out.in, -d); } if (isF && clip === "idle") { const q = (proud([X[i * 3], X[i * 3 + 1], X[i * 3 + 2]], X, under) * 100) / s; if (q > out.proud) { out.proud = q; out.at = [rest[i].x / s, rest[i].y / s].map((e) => +e.toFixed(2)); } } if (isF && Math.abs(d) > out.far && Math.abs(d) < 500) out.far = Math.abs(d); }
    let bare = 0; for (const i of leg) { const d = gap([X[i * 3], X[i * 3 + 1], X[i * 3 + 2]], X, face, face.length / 3) * 100 / s; if (d > 0.3 && d < 12 && gap.square > 0.9) { bare++; out.bare = Math.max(out.bare, d); } }
    out.bareN = Math.max(out.bareN, bare); out.inN = Math.max(out.inN, bad);
  }
  c.dispose(); return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await C.loadChars(); await C.loadPart("people-fun");
  const only = process.argv.slice(2), ids = only.length ? only : [...DRESS, ...LONG], bad = [];
  for (const id of ids) for (const lod of [0, 1]) {
    await C.loadChar(id); const row = [], far = lod ? 2 : 0; // (the far mesh is coarse: 2 cm more)
    for (const [clip, v, from] of CLIPS) {
      const r = measure(id, clip, v, lod, from), what = `${id} lod ${lod} ${from ? `${from} > ` : ""}${clip}`; row.push(`${from ? `${from}>` : ""}${clip} ${r.far.toFixed(1)}/${r.in.toFixed(1)}(${r.inN})${r.bareN ? `/${r.bare.toFixed(1)}<${r.bareN}` : ""}`);
      const seat = !LONG.includes(id) ? 1 : SEATED.includes(clip) || from ? 8 : 3.5; // (a skirt sat upon: its back is pressed between thigh and seat, out of sight; walking it brushes the seat of the dark trousers under it)
      if (r.inN > Math.max(4, r.n * 0.05) && r.in > seat) bad.push(`${what}: ${r.inN} of ${r.n} points of the panels in the body, ${r.in.toFixed(1)} cm deep`);
      if (r.bareN > (DRESS.includes(id) && !lod && !/run|fall/.test(clip) ? 0 : Math.max(lod ? 1 : 12, r.n * 0.04)) && r.bare > 0.5) bad.push(`${what}: ${r.bareN} points of the body come ${r.bare.toFixed(1)} cm out through the front panel`);
      if (clip === "idle" && !from) row[0] = `standing ${r.proud.toFixed(1)} proud; ${row[0]}`;
      if (id === "hmong_f" || (lod && LONG.includes(id) && clip === "idle" && !from)) continue; // (a bell of pleats stands off by its cut; far skirts have no legs left under them to measure from)
      if (clip === "idle" && !from) { if (r.proud > (DRESS.includes(id) ? 3 : 5) + far) bad.push(`${what}: the front panel stands ${r.proud.toFixed(1)} cm off the body at ${r.at}`); }
      const most = from ? (DRESS.includes(id) ? 8 : 11) : SEATED.includes(clip) ? 6.5 : 14; if (r.far > most + far) bad.push(`${what}: the front panel is ${r.far.toFixed(1)} cm from the body`);
    }
    console.log(id.padEnd(14), lod, row.join("  "), "(cm off / in (points) / body out <points)");
  }
  assert.deepEqual(bad, []);
  console.log("panels ok");
}
