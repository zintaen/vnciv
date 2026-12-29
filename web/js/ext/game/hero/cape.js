// The hero's cape: the national flag (owner 2026-12-26), 2 : 3, red #DA251D with the yellow star of true shape, whole and upright. Its upper edge lies round the
// neck and over both shoulders and is fastened in front of them; that part lies in pleats on the costume itself and goes with the skeleton (yokeOf). Below it hangs
// a cloth of points: weight, wind and the air of the flight move it; the body, the ground, walls, posts and vehicles hold it off, so it goes through none of them
// and never touches the ground. Nothing dirties, tears or burns it and no effect is drawn on it (fx.js step).
import { BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, Mesh, MeshDepthMaterial, MeshStandardMaterial, Quaternion, RGBADepthPacking, SRGBColorSpace, Vector3 } from "../../../vendor/three/three.module.js";
import { RATIO, RED, paintStar } from "../../../core/flag.js";
import { WIND } from "../assets.js";
import { track } from "../look/shade.js";
import { rubble } from "../physics/lying.js";
import { drumFace } from "../physics/rewindfx.js";

export const CAPE = "flag"; // "flag" | "drum": red with a bronze drum's face
export const LONG = 1, WIDE = LONG * RATIO; // m
const C = 27, R = 18, CLEAR = 0.12, CUT = 0.56; // points across and down; m over the ground at least
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function picture() {
  if (!globalThis.document) return null; // (node tests)
  const c = document.createElement("canvas"), g = c.getContext("2d"), w = (c.width = 1152), h = (c.height = 768); g.fillStyle = RED; g.fillRect(0, 0, w, h);
  if (CAPE === "drum") { const d = drumFace().image, o = document.createElement("canvas"); o.width = o.height = d.width; const q = o.getContext("2d"); q.drawImage(d, 0, 0); q.globalCompositeOperation = "source-in"; q.fillStyle = "#d9a441"; q.fillRect(0, 0, d.width, d.width); g.drawImage(o, w / 2 - h * 0.42, h * 0.08, h * 0.84, h * 0.84); }
  else paintStar(g, w, w / 2, h / 2);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t;
}

/** The cloth alone (plain arrays, no scene): points `p` (x, y up, z; m, in a frame that goes along with the wearer).
 *  hold(list): the points (their numbers) that are held; step(dt, {pins: where those are (3 numbers each), air: the air's velocity past the wearer, push: his
 *  acceleration, out(p, last): puts all points out of what is solid, to(f): what is solid stands where it is at f (0–1) of this step from now on, fast: the farthest any of it goes in the step (m)}). */
export function createCloth() {
  const n = C * R, p = new Float32Array(n * 3), old = new Float32Array(n * 3), was = new Float32Array(n * 3), free = new Uint8Array(n).fill(1), DY = LONG / (R - 1), id = (i, j) => j * C + i, all = [];
  const link = (a, b, L, k) => all.push([a, b, L, k]), DX = (j) => (WIDE / (C - 1)) * (CUT + (1 - CUT) * ss(0, 0.36, j / (R - 1))); // (cut narrower at the shoulders, as if sewn into small pleats there: the folds open downwards)
  for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) { const x = DX(j), d = Math.hypot((x + DX(j + 1)) / 2, DY); if (i + 1 < C) link(id(i, j), id(i + 1, j), x, 1); if (j + 1 < R) link(id(i, j), id(i, j + 1), DY, 1); if (i + 1 < C && j + 1 < R) { link(id(i, j), id(i + 1, j + 1), d, 0.3); link(id(i + 1, j), id(i, j + 1), d, 0.3); } if (i + 2 < C) link(id(i, j), id(i + 2, j), 2 * x, 0.05); if (j + 2 < R) link(id(i, j), id(i, j + 2), 2 * DY, 0.12); }
  let set = false, time = 0, held = [], N = 0, la, lb, ll, lu, lv;
  const S0 = (C >> 1) - Math.round(0.2 * (C - 1)), S1 = C - 1 - S0; // (the columns at the star's two arms)
  const FOLD = Float32Array.from({ length: C }, (_, i) => 7 * Math.cos((i - (C - 1) / 2) * 1.26) * (i > S0 && i < S1 ? 0.15 : 1));
  const pull = (a, b, L, k, min) => { // (min 1: no nearer than L)
    const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6; if (min && d >= L) return; const wa = free[a / 3], wb = free[b / 3]; if (!(wa + wb)) return;
    const f = ((d - L) / d / (wa + wb)) * k, u = f * wa, v = f * wb; p[a] += dx * u; p[a + 1] += dy * u; p[a + 2] += dz * u; p[b] -= dx * v; p[b + 1] -= dy * v; p[b + 2] -= dz * v;
  };
  const api = {
    p, C, R, free, get links() { return all; },
    hold(list) { held = list; free.fill(1); for (const k of list) free[k] = 0; const L = all.filter(([a, b]) => free[a] + free[b]); N = L.length; la = Int32Array.from(L, (l) => l[0] * 3); lb = Int32Array.from(L, (l) => l[1] * 3); ll = Float32Array.from(L, (l) => l[2]); lu = Float32Array.from(L, ([a, b, , k]) => (k * free[a]) / (free[a] + free[b])); lv = Float32Array.from(L, ([a, b, , k]) => (k * free[b]) / (free[a] + free[b])); set = false; },
    /** It hangs straight down from what is held. */
    reset(pins, back = [0, 0, -1]) { held.forEach((k, q) => { for (let c = 0; c < 3; c++) p[k * 3 + c] = pins[q * 3 + c]; }); for (let k = C; k < n; k++) if (free[k]) { p[k * 3] = p[(k - C) * 3] + back[0] * 0.012; p[k * 3 + 1] = p[(k - C) * 3 + 1] - DY; p[k * 3 + 2] = p[(k - C) * 3 + 2] + back[2] * 0.012; } old.set(p); set = true; },
    step(dt, { pins, air, push = [0, 0, 0], out = null, to = null, fast = 0 }) {
      if (!set) api.reset(pins); const m = Math.min(10, Math.max(1, Math.ceil(dt / 0.0112), Math.ceil(fast / 0.035))), h = Math.min(dt, 0.09) / m, sp = Math.hypot(...air), D = 1 - 1.5 * h, t = 0.3 + Math.min(1.5, sp * 0.06);
      for (let s = 0; s < m; s++) {
        to?.((s + 1) / m); time += h; for (let q = 0; q < held.length; q++) for (let c = 0; c < 3; c++) { const k = held[q] * 3 + c; p[k] += (pins[q * 3 + c] - p[k]) / (m - s); old[k] = p[k]; }
        for (let j = 1; j < R; j++) for (let i = 0; i < C; i++) {
          if (!free[j * C + i]) continue; const k = (j * C + i) * 3, l = i ? k - 3 : k, r = i < C - 1 ? k + 3 : k, u = k - C * 3, d = j < R - 1 ? k + C * 3 : k;
          const ax = p[r] - p[l], ay = p[r + 1] - p[l + 1], az = p[r + 2] - p[l + 2], bx = p[d] - p[u], by = p[d + 1] - p[u + 1], bz = p[d + 2] - p[u + 2]; let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l1 = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l1; ny /= l1; nz /= l1;
          const fold = FOLD[i] / (1 + sp * 0.5), w = (0.05 + 0.13 * (j / R)) * Math.min(sp, 14) * Math.sin(time * (7 + sp * 0.5) - j * 0.7 + Math.sin(i * 0.5 + time * 2.3) * 1.4), vn = (air[0] - (p[k] - old[k]) / h) * nx + (air[1] - (p[k + 1] - old[k + 1]) / h) * ny + (air[2] - (p[k + 2] - old[k + 2]) / h) * nz + w, f = Math.max(-65, Math.min(65, 0.9 * vn * Math.abs(vn))) + fold;
          for (let c = 0; c < 3; c++) { let v = (p[k + c] - old[k + c]) * D + ((c ? (c > 1 ? nz : ny) : nx) * f + air[c] * t - (c === 1 ? 9.81 : 0) - push[c]) * h * h; v = v > 0.1 ? 0.1 : v < -0.1 ? -0.1 : v; old[k + c] = p[k + c]; p[k + c] += v; }
        }
        for (let q = 0; q < 8; q++) {
          for (let e = 0; e < N; e++) { const a = la[e], b = lb[e], dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, g = (d - ll[e]) / d, u = g * lu[e], v = g * lv[e]; p[a] += dx * u; p[a + 1] += dy * u; p[a + 2] += dz * u; p[b] -= dx * v; p[b + 1] -= dy * v; p[b + 2] -= dz * v; }
          for (let j = 5; j < R; j++) { const o = ss(5, 10, j), k = 0.1 + 0.4 * o; pull(id(S0, j) * 3, id(S1, j) * 3, 0.4 * WIDE * (0.6 + 0.24 * o), k, 1); for (const [a, e, h] of [[S1, 0, S0 >> 1], [S0, C - 1, C - 1 - (S0 >> 1)]]) { pull(id(a, j) * 3, id(e, j) * 3, (0.26 + 0.15 * o) * WIDE, k, 1); pull(id(a, j) * 3, id(h, j) * 3, (0.25 + 0.12 * o) * WIDE, k, 1); } } // (the star is seen whole: it keeps its width but for the folds that run through it)
          for (let i = S0; i <= S1; i += 2) for (let j = 3; j < 7; j += 3) pull(id(i, j) * 3, id(i, j + 9) * 3, 9 * DY * 0.9, 0.35, 1); // (nor is it folded over from top to bottom)
          if (out && (q === 3 || q === 7)) { was.set(p); out(p, q === 7); for (let i = 0; i < n * 3; i++) { const e = p[i] - was[i]; if (e) old[i] += e * (e > 0 && i % 3 === 1 ? 0.9 : 0.7); } } // (what is pushed aside takes no speed from it: a leg or her back panel threw the cape over the hat)
        }
      }
    },
  };
  return api;
}

const A = new Vector3(), B = new Vector3(), F = new Vector3(), UP = new Vector3(0, 1, 0), B4 = new Quaternion(), B5 = new Quaternion();
/** Point p[i …] out of the limb L[c …] = [from, to] (m), r off its line. n (an arm): L[n …] is the way to his back, and the 35 cm before the arm are as solid as the arm:
 *  the cape is behind it, always. (Pushed to the nearest side, it parted round a hand that swings back and the arm stood in it.) */
function off(L, c, p, i, r, n = 0) {
  const ax = L[c], ay = L[c + 1], az = L[c + 2], dx = L[c + 3] - ax, dy = L[c + 4] - ay, dz = L[c + 5] - az, px = p[i] - ax, py = p[i + 1] - ay, pz = p[i + 2] - az, l2 = dx * dx + dy * dy + dz * dz || 1, t0 = (px * dx + py * dy + pz * dz) / l2, t = t0 < 0 ? 0 : t0 > 1 ? 1 : t0, ex = px - dx * t, ey = py - dy * t, ez = pz - dz * t, d2 = ex * ex + ey * ey + ez * ez;
  if (d2 > (n ? 0.14 : r * r)) return;
  if (n && t0 >= 0 && t0 <= 1) { const q = (L[n] * dx + L[n + 1] * dy + L[n + 2] * dz) / l2; let nx = L[n] - dx * q, ny = L[n + 1] - dy * q, nz = L[n + 2] - dz * q; const m = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (m > 0.4) { nx /= m; ny /= m; nz /= m; const h = ex * nx + ey * ny + ez * nz, w = r * r - d2 + h * h; if (w <= 0) return; let f = Math.sqrt(w) - h; if (f <= 0) return; if (f > 0.07) f = 0.07; p[i] += nx * f; p[i + 1] += ny * f; p[i + 2] += nz * f; return; } }
  const d = Math.sqrt(d2); if (d < r && d > 1e-5) { const f = r / d - 1; p[i] += ex * f; p[i + 1] += ey * f; p[i + 2] += ez * f; }
}
const FINE = 2, C1 = (C - 1) * FINE + 1, R1 = (R - 1) * FINE + 1; // the drawn cloth: so many times finer than the one that moves, a smooth sheet through its points
const spline = (n, n1) => Array.from({ length: n1 }, (_, i) => { const k = Math.min(n - 2, Math.floor(i / FINE)), t = i / FINE - k, a = (-t + 2 * t * t - t ** 3) / 2, b = (2 - 5 * t * t + 3 * t ** 3) / 2, c = (t + 4 * t * t - 3 * t ** 3) / 2, d = (t ** 3 - t * t) / 2, w = [k ? k - 1 : 0, k, k + 1, Math.min(n - 1, k + 2), a, b, c, d]; if (!k) { w[5] += 2 * a; w[6] -= a; w[4] = 0; } if (k === n - 2) { w[6] += 2 * d; w[5] -= d; w[7] = 0; } return w; });
const ACROSS = spline(C, C1), DOWN = spline(R, R1), half = new Float32Array(C1 * R * 3);
const line = new Float32Array(C1 * R1 * 3), HEM = Float32Array.from({ length: C1 * R1 }, (_, k) => { const i = k % C1, j = Math.floor(k / C1); return Math.min(i, C1 - 1 - i, j, R1 - 1 - j) < 2 ? 0.004 : 0.0012; }); // (m from its middle to either face: the turned hem is thicker)
/** The points p of the cloth as the drawn sheet: its two faces, one after the other, with their normals. */
function smooth(p, to, nor) {
  for (let j = 0; j < R; j++) ACROSS.forEach(([a, b, c, d, wa, wb, wc, wd], i) => { for (let q = 0; q < 3; q++) half[(j * C1 + i) * 3 + q] = p[(j * C + a) * 3 + q] * wa + p[(j * C + b) * 3 + q] * wb + p[(j * C + c) * 3 + q] * wc + p[(j * C + d) * 3 + q] * wd; });
  DOWN.forEach(([a, b, c, d, wa, wb, wc, wd], j) => { for (let i = 0; i < C1 * 3; i++) line[j * C1 * 3 + i] = half[a * C1 * 3 + i] * wa + half[b * C1 * 3 + i] * wb + half[c * C1 * 3 + i] * wc + half[d * C1 * 3 + i] * wd; });
  const n = C1 * R1; for (let j = 0; j < R1; j++) for (let i = 0; i < C1; i++) {
    const v = j * C1 + i, k = v * 3, l = i ? k - 3 : k, r = i < C1 - 1 ? k + 3 : k, u = j ? k - C1 * 3 : k, d = j < R1 - 1 ? k + C1 * 3 : k, ax = line[r] - line[l], ay = line[r + 1] - line[l + 1], az = line[r + 2] - line[l + 2], bx = line[d] - line[u], by = line[d + 1] - line[u + 1], bz = line[d + 2] - line[u + 2]; let x = by * az - bz * ay, y = bz * ax - bx * az, z = bx * ay - by * ax; const m = Math.sqrt(x * x + y * y + z * z) || 1; x /= m; y /= m; z /= m;
    const h = HEM[v], w = k + n * 3; nor[k] = x; nor[k + 1] = y; nor[k + 2] = z; nor[w] = -x; nor[w + 1] = -y; nor[w + 2] = -z; to[k] = line[k] + x * h; to[k + 1] = line[k + 1] + y * h; to[k + 2] = line[k + 2] + z * h; to[w] = line[k] - x * h; to[w + 1] = line[k + 1] - y * h; to[w + 2] = line[k + 2] - z * h;
  }
}
const RAD = Math.PI / 180, mix = (a, b, t) => a + (b - a) * t, bend = (t, [a, b, c]) => (t < 0.5 ? mix(a, b, t * 2) : mix(b, c, t * 2 - 1));
/** Where the cape lies on a costumed body and what of the body it must keep off, once for each, in the mesh's own pose: points on the outside of the costume with
 *  the skeleton's weights there, each followed by one 10 cm farther out. → {X, ji, jw for move.js skin(); held: the cloth's points that lie on it, lift: m each stands off it, skin0: from where on X is the body's own surface} */
const yokes = new WeakMap(); export function yokeOf(fol) {
  let Y = yokes.get(fol); if (Y) return Y; const P0 = fol.m.B.rig.pos, I = fol.I, k = fol.m.B.H / 1.69, S = P0[I.upperarm_L], hips = P0[I.hips], T = [], bones = fol.m.D.bones, X = [], ji = [], jw = [];
  for (const m of fol.fig.meshes) { if (!m.isSkinnedMesh || /hair|head|eye/.test(m.userData.kind) || m.userData.name === "hat") continue; const a = m.geometry.attributes, p = a.position.array, ix = m.geometry.index.array; for (let t = 0; t < ix.length; t += 3) { const v = [ix[t], ix[t + 1], ix[t + 2]]; if (v.every((q) => p[q * 3 + 1] > hips.y - 0.12 * k && Math.abs(p[q * 3]) < S.x + 0.1)) T.push([a, ...v]); } }
  const slabs = [new Map(), new Map()]; for (const t of T) for (const c of [0, 1]) { const q = [1, 2, 3].map((e) => t[0].position.array[t[e] * 3 + c] * 50); for (let n = Math.floor(Math.min(...q)); n <= Math.max(...q); n++) (slabs[c].get(n) || slabs[c].set(n, []).get(n)).push(t); } // (a ray goes along one of them)
  /** The outermost of the costume from o along the unit d; adds that point and its weights. → m from o */
  const hit = (o, d, no = null) => {
    let best = 0, on = null; const c0 = d[0] ? 1 : 0; for (const t of slabs[c0].get(Math.floor(o[c0] * 50)) || []) { const p = t[0].position.array, a = t[1] * 3, b = t[2] * 3, c = t[3] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2], hx = d[1] * vz - d[2] * vy, hy = d[2] * vx - d[0] * vz, hz = d[0] * vy - d[1] * vx, det = ux * hx + uy * hy + uz * hz; if (Math.abs(det) < 1e-12) continue; const sx = o[0] - p[a], sy = o[1] - p[a + 1], sz = o[2] - p[a + 2], u = (sx * hx + sy * hy + sz * hz) / det; if (u < 0 || u > 1) continue; const wx = sy * uz - sz * uy, wy = sz * ux - sx * uz, wz = sx * uy - sy * ux, v = (d[0] * wx + d[1] * wy + d[2] * wz) / det; if (v < 0 || u + v > 1) continue; const s = (vx * wx + vy * wy + vz * wz) / det; if (s > best && s < 0.24 * k) { best = s; on = [t, 1 - u - v, u, v]; } }
    if (!on) return 0; const w = new Map(); for (let q = 0; q < 3; q++) for (let c = 0; c < 4; c++) { const v = on[0][q + 1], g = on[0][0].skinWeight.array[v * 4 + c] * on[q + 1]; if (g > 0) { const b = on[0][0].skinIndex.array[v * 4 + c]; w.set(b, (w.get(b) || 0) + g); } }
    if (no && [...w].reduce((s, [b, g]) => s + (no.test(bones[b]?.[0] || "") ? g : 0), 0) > 127) return 0; const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s, q) => s + q[1], 0); while (top.length < 4) top.push([0, 0]); for (const f of [best, best + 0.1]) { X.push(o[0] + d[0] * f, o[1] + d[1] * f, o[2] + d[2] * f); for (const [b, g] of top) { ji.push(b); jw.push((g / sum) * 255); } } return best;
  };
  const at = (x, deg) => [[x * k, S.y - 0.03 * k, S.z], [0, Math.sin(deg * RAD), Math.cos(deg * RAD)]], held = [], lift = [];
  for (let i = 0; i < C; i++) { // from the edge (round the neck, to the fastening in front) over the shoulder to where it leaves the back
    const u = (i / (C - 1)) * 2 - 1, g = Math.sign(u), a = Math.abs(u) < 0.42 ? (Math.abs(u) / 0.42) * 0.5 : 0.5 + (Math.abs(u) - 0.42) / 1.16, x0 = bend(a, [0, 0.088, 0.128]), x1 = bend(a, [0, 0.142, 0.212]), d0 = bend(a, [114, 104, 36]), long = bend(a, [0.12, 0.13, 0.23]), rows = Math.max(2, Math.round((long * k) / (LONG / (R - 1))) + 1), pleat = ss(0.3, 0.6, a) * 0.02;
    for (let j = 0; j < rows; j++) { const f = j / (rows - 1); if (!hit(...at(g * mix(x0, x1, f), mix(d0, mix(166, 146, ss(0.6, 1, a)), f)))) break; held.push(j * C + i); lift.push(0.028 + 0.008 * ss(0.35, 0.75, a) + (i % 2 ? 0 : pleat) * (0.55 + 0.45 * f)); }
  }
  const skin0 = held.length * 2; for (const g of [-1, 1]) for (const x of [0.02, 0.05, 0.08, 0.11, 0.14, 0.17, 0.2]) for (const deg of [15, 40, 65, 90, 110, 130, 145, 160, 175]) hit(...at(g * x, deg)); // the shoulders …
  for (let y = 0; y < 10; y++) for (let q = 0; q < 18; q++) { const c = (q / 18) * 2 * Math.PI, h = hips.y - 0.08 * k + (y / 9) * (S.y - 0.06 * k - hips.y + 0.08 * k); hit([0, h, mix(hips.z, S.z, ss(0, 9, y))], [Math.sin(c), 0, Math.cos(c)], /arm|hand|elbow/); } // … and the trunk
  const body1 = X.length / 3, hat = fol.fig.meshes.find((m) => m.userData.name === "hat"); let brim = 0; // the hat: a cone, from the middle of its brim to its top
  if (hat) { const p = hat.geometry.attributes.position, b = [9, 9, -9, -9], h = bones.findIndex((q) => q[0] === "head"); let top = 0, y0 = 0; for (let i = 0; i < p.count; i++) { b[0] = Math.min(b[0], p.getX(i)); b[1] = Math.min(b[1], p.getZ(i)); b[2] = Math.max(b[2], p.getX(i)); b[3] = Math.max(b[3], p.getZ(i)); if (p.getY(i) > p.getY(top)) top = i; } brim = (b[2] - b[0]) / 2; const cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2; let n = 0; for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i) - cx, p.getZ(i) - cz) > brim * 0.93) { y0 += p.getY(i); n++; } X.push(cx, y0 / n, cz, p.getX(top), p.getY(top), p.getZ(top)); ji.push(h, 0, 0, 0, h, 0, 0, 0); jw.push(255, 0, 0, 0, 255, 0, 0, 0); }
  Y = { body1, hat, brim, X: Float32Array.from(X), ji: Uint8Array.from(ji), jw: Float32Array.from(jw), held, lift, skin0 }; yokes.set(fol, Y); return Y;
}
/** Who stands in a broken wall's opening or in the room behind it (physics/breach.js), feet z over the ground: the room's sides, as block.wall gives a wall; else null. */
export function roomOf(list, x, y, z) {
  for (const { a, t, n, c, hw, wall, R } of list || []) {
    const dx = x - a[0], dy = y - a[1], u = dx * t[0] + dy * t[1], v = dx * n[0] + dy * n[1]; if (v > 1.2 || v < -R.depth || z < R.z0 - 0.4 || z > R.z1 || (v > -wall.t ? Math.abs(u - c) > hw * 0.9 - 0.2 : u < R.t0 || u > R.t1)) continue;
    const out = [{ d: R.depth + v, nx: n[0], ny: n[1] }, { d: u - R.t0, nx: t[0], ny: t[1] }, { d: R.t1 - u, nx: -t[0], ny: -t[1] }]; if (v < -wall.t - 0.1 && Math.abs(u - c) > hw - 0.6) out.push({ d: -wall.t - v, nx: -n[0], ny: -n[1] }); return out; // (beside the opening: the broken wall itself)
  }
  return null;
}
/** @param W the open world. → {step(S, char, dt, vel [east, north, up]), mesh, cloth, dispose}. */
export function createCape(W) {
  const cloth = createCloth(), geo = new BufferGeometry(), n1 = C1 * R1, pos = new BufferAttribute(new Float32Array(n1 * 6), 3), nor = new BufferAttribute(new Float32Array(n1 * 6), 3), uv = new Float32Array(n1 * 4), ix = [];
  for (let j = 0; j < R1; j++) for (let i = 0; i < C1; i++) { const a = j * C1 + i, u = [i / (C1 - 1), 1 - j / (R1 - 1)]; uv.set(u, a * 2); uv.set(u, (a + n1) * 2); if (i + 1 < C1 && j + 1 < R1) { ix.push(a, a + C1, a + 1, a + 1, a + C1, a + C1 + 1); const b = a + n1; ix.push(b, b + 1, b + C1, b + 1, b + C1 + 1, b + C1); } }
  { const edge = []; for (let i = 0; i < C1 - 1; i++) edge.push(i); for (let j = 0; j < R1 - 1; j++) edge.push(j * C1 + C1 - 1); for (let i = C1 - 1; i > 0; i--) edge.push((R1 - 1) * C1 + i); for (let j = R1 - 1; j > 0; j--) edge.push(j * C1); edge.forEach((a, q) => { const b = edge[(q + 1) % edge.length]; ix.push(a, b, a + n1, b, b + n1, a + n1); }); } // (the hem's own edge)
  geo.setAttribute("position", pos); geo.setAttribute("normal", nor); geo.setAttribute("uv", new BufferAttribute(uv, 2)); geo.setIndex(ix);
  const map = picture(), mat = track(new MeshStandardMaterial({ map, side: DoubleSide, roughness: 0.72, metalness: 0 })), mesh = new Mesh(geo, mat); mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.customDepthMaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 16 }); /* (a thin sheet: its own shadow, a little behind it, does not hatch it) */ mesh.name = "hero-cape"; mesh.visible = false; W.scene.add(mesh);
  const claspG = new CylinderGeometry(0.017, 0.024, 0.012, 20), claspM = track(new MeshStandardMaterial({ color: "#a9792f", roughness: 0.38, metalness: 0.85 })), clasps = [0, 1].map(() => { const c = new Mesh(claspG, claspM); c.castShadow = true; mesh.add(c); return c; }); // bronze, in front of the shoulders
  const mid2 = [0, 0, 0], mid0 = [0, 0, 0]; let turn = 0; const nigh = new Int32Array(C * R).fill(-1); let v0 = null, who = null, at = null; const caps = [], way = new Vector3();
  // [from, to, r]: a sleeve is 5 to 8 cm thick, and the cloth's points stand 5 cm apart, so its points keep off by a little more
  const LIMBS = [["thigh_L", "shin_L", 0.11], ["thigh_R", "shin_R", 0.11], ["shin_L", "foot_L", 0.09], ["shin_R", "foot_R", 0.09], ["upperarm_L", "forearm_L", 0.1], ["upperarm_R", "forearm_R", 0.1], ["forearm_L", "hand_L", 0.1], ["forearm_R", "hand_R", 0.1]], ARM = 4; // (LIMBS from ARM on: the arms)
  let sets = [], now = null; // what is solid of him, as numbers: now and at the last step (sets), and at the moment of the small step (now) (caps: 7 each; then two back planes: 6 each; the hat: 6; then the points of his surface: 6 each, place and outward way)
  return {
    mesh, cloth, caps, /** Drawn as nothing (a cloth all in one point). */ warm() { pos.array.fill(0); pos.needsUpdate = true; mesh.visible = true; at = null; }, hide() { mesh.visible = false; at = null; },
    step(S, char, dt, vel) {
      const o = char.object, me = S.me, fol = char.follow; if (!fol) { this.hide(); return; } // (the older figure stands in for a moment while his own comes)
      const Y = yokeOf(fol); if (who !== char || at?.Y !== Y) { who = char; at = null; cloth.hold(Y.held); }
      me.updateMatrixWorld(true); const O = me.position, rel = (v) => [v.x - O.x, v.y - O.y, v.z - O.z]; fol.pose(); fol.done = true; // (the joints of the body that is drawn)
      const k = fol.m.B.H / 1.69, joint = (n, v) => v.copy(fol.P[fol.I[n]]), Q = fol.m.skin.call({ W: fol.W, P: fol.P, __proto__: fol.m }, Y.X, Y.ji, Y.jw), L = [], back = (n) => A.set(0, 0, -1).applyQuaternion(B4.copy(fol.W[fol.I[n]]).multiply(B5.copy(fol.m.B.rig.rot[fol.I[n]]).invert())).toArray();
      for (const [a, b, r] of LIMBS) L.push(...rel(joint(a, A)), ...rel(joint(b, B)), r * (0.6 + 0.4 * k)); for (const s of "LR") { joint(`forearm_${s}`, A); joint(`hand_${s}`, B); A.sub(B).normalize().multiplyScalar(-0.16 * k).add(B); L.push(...rel(B), ...rel(A), 0.09); } // (the fists)
      joint("head", A).add(F.set(0, 0.09 * k, 0).applyQuaternion(B4.copy(fol.W[fol.I.head]).multiply(B5.copy(fol.m.B.rig.rot[fol.I.head]).invert()))); L.push(...rel(A), ...rel(A), 0.13 * k); const n0 = L.length;
      const mid = joint("upperarm_L", new Vector3()).add(joint("upperarm_R", A)).multiplyScalar(0.5); L.push(...rel(mid), ...back("spine3"), ...rel(joint("hips", A)), ...back("hips")); const nh = L.length, hatOn = Y.hat && Y.hat.visible && Y.hat.material?.visible !== false, near3 = (q) => [Q[q * 3] - O.x, Q[q * 3 + 1] - O.y, Q[q * 3 + 2] - O.z];
      if (Y.hat) L.push(...near3(Y.body1), ...near3(Y.body1 + 1)); const nb = L.length, size = nb + ((Y.body1 - Y.skin0) / 2 + 49) * 6; if (now?.length !== size) { sets = [0, 0].map(() => new Float32Array(size)); now = new Float32Array(size); at = null; } const G = sets.reverse()[0]; G.set(L); G.fill(1e6, size - 294); let e = nb; for (let q = Y.skin0 * 3; q < Y.body1 * 3; q += 6, e += 6) for (let c = 0; c < 3; c++) { const a = Q[q + c]; G[e + c] = a - (c ? (c > 1 ? O.z : O.y) : O.x); G[e + 3 + c] = (Q[q + 3 + c] - a) * 10; }
      const hem = fol.m.panels; if (hem?.X) { const N = 19, M = 20, V = (r, c) => (N * M + r * N + c) * 3, X = hem.X, hip = back("hips"); for (let r = 1; r < M; r += 3) for (let c = 0; c < N; c += 3) { const p = V(r, c), l = V(r, Math.max(0, c - 1)), q = V(r, Math.min(N - 1, c + 1)), u = V(r - 1, c), d = V(Math.min(M - 1, r + 1), c); A.set(X[q] - X[l], X[q + 1] - X[l + 1], X[q + 2] - X[l + 2]); B.set(X[d] - X[u], X[d + 1] - X[u + 1], X[d + 2] - X[u + 2]); A.cross(B).normalize(); const f = hip, g = B.fromArray(f).dot(A) < 0 ? -1 : 1; G[e] = X[p] - O.x; G[e + 1] = X[p + 1] - O.y; G[e + 2] = X[p + 2] - O.z; G[e + 3] = A.x * g; G[e + 4] = A.y * g; G[e + 5] = A.z * g; e += 6; } } // (her long back panel: the flag stays outside it)
      const pins = new Float32Array(Y.held.length * 3); for (let q = 0; q < Y.held.length; q++) for (let c = 0; c < 3; c++) { const a = Q[q * 6 + c]; pins[q * 3 + c] = a - O.getComponent(c) + (Q[q * 6 + 3 + c] - a) * 10 * Y.lift[q]; }
      { const u = A.set(0, 1, 0).applyQuaternion(B4.copy(fol.W[fol.I.spine3]).multiply(B5.copy(fol.m.B.rig.rot[fol.I.spine3]).invert())).toArray(); for (const c of [ARM * 7, ARM * 7 + 7]) { const d = [0, 1, 2].map((e) => L[c + 3 + e] - L[c + e]), up = ss(-0.35, 0.3, (d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / Math.hypot(...d)); if (up > 0) for (let i = 0; i < pins.length; i += 3) off(L, c, pins, i, 0.106 * k * up); } } // (an arm that is raised lifts the cape off the shoulder)
      caps.length = 0; for (let c = 0; c < n0; c += 7) caps.push([L.slice(c, c + 3), L.slice(c + 3, c + 6), L[c + 6]]);
      const offHat = (p, i, gap, round) => { const bx = now[nh], by = now[nh + 1], bz = now[nh + 2], ax = now[nh + 3] - bx, ay = now[nh + 4] - by, az = now[nh + 5] - bz, H = Math.sqrt(ax * ax + ay * ay + az * az), px = p[i] - bx, py = p[i + 1] - by, pz = p[i + 2] - bz, h = (px * ax + py * ay + pz * az) / H; if (h > -gap && h < H) { const rx = px - (ax * h) / H, ry = py - (ay * h) / H, rz = pz - (az * h) / H, r = Math.sqrt(rx * rx + ry * ry + rz * rz), d = (Y.brim + gap) * (1 - Math.max(0, h) / H) - r; if (d > 0) { if (h < 0.05 && !round) { const g = -gap - h; p[i] += (ax / H) * g; p[i + 1] += (ay / H) * g; p[i + 2] += (az / H) * g; } else { const g = d / (r || 1); p[i] += rx * g; p[i + 1] += ry * g; p[i + 2] += rz * g; } } } };
      const was = at ? sets[1] : G; now.set(G); if (hatOn) for (let i = 0; i < pins.length; i += 3) offHat(pins, i, 0.012); /* (head back in fast flight: the brim comes down on the collar) */ let fast = 0; for (let c = ARM * 7; c < n0; c++) if (c % 7 < 6) fast = Math.max(fast, Math.abs(G[c] - was[c]) * 1.4); const to = (f) => { if (was !== G) for (let i = 0; i < size; i++) now[i] = was[i] + (G[i] - was[i]) * f; };
      const x = O.x, y = -O.z /* (where he is drawn: lying in the air that is up to half a metre behind S.px) */, g0 = Math.max(W.surface(x, y), W.water?.(x, y) ?? -1e9) - O.y, low = -g0 < 3, wall = W.block.wall?.(S.px, S.py, 1.7), walls = (roomOf(S.phys?.breach?.list, S.px, S.py, O.y - W.surface(S.px, S.py)) || (wall && O.y - W.floor(S.px, S.py) < wall.h + 0.8 ? [wall] : [])).map((w) => ({ ...w, d: w.d + (x - S.px) * w.nx + (y - S.py) * w.ny })), near = low ? [...(W.aloft?.(x, y, 1.8) || []), ...(W.bodies?.(x, y, 1.8) || []).filter((b) => b.cls === "person" && Math.hypot(b.x - x, b.y - y) > 0.05), ...rubble(S.phys, x, y, W.surface(x, y), 1.8)].map((b) => ({ ...b, cx: b.x - x, cz: -(b.y - y), c: Math.cos(b.h || 0), s: Math.sin(b.h || 0), top: g0 + (b.z1 ?? 6) })) : [];
      // (what lies under each point, a hand round it: a kerb, a bank, the roof he is on; of a house taller than he stands only its wall counts. Asked for every other point each way)
      const roof = (px, py, r) => { const g = W.surface(px, py), t = g + (W.block.top?.(px, py, r, O.y - g) || 0); return Math.max(g, W.water?.(px, py) ?? -1e9, t < O.y + 0.5 ? t : -1e9) - O.y; }, G1 = (C + 1) >> 1, G2 = R >> 1, under = at && roof(x, y, 2) > -3 ? Array.from({ length: G1 * G2 }, (_, q) => { const i = ((Math.floor(q / G1) * 2 + 1) * C + (q % G1) * 2) * 3; return roof(x + cloth.p[i], y - cloth.p[i + 2], 0.12); }) : null;
      const ground = under?.map((g, i) => { const c = i % G1; return Math.min(1, Math.max(g, c ? under[i - 1] : g, c < G1 - 1 ? under[i + 1] : g, under[i - G1] ?? g, under[i + G1] ?? g)); }), free = cloth.free, n = C * R; // nigh: the place of his surface each point is nearest to (a third of them looked at in each picture)
      { const p = cloth.p; turn = (turn + 1) % 3; for (let q = C; q < n; q++) { if (!free[q]) { nigh[q] = -1; continue; } const i = q * 3, x = p[i], y = p[i + 1], z = p[i + 2]; let best = 0.05, e = at ? nigh[q] : -1; if (e >= 0) { const a = x - was[e], b = y - was[e + 1], c = z - was[e + 2]; best = Math.min(best, a * a + b * b + c * c); if (best === 0.05) e = -1; } for (let o = nb + (at ? turn * 6 : 0); o < size; o += at ? 18 : 6) { const a = x - was[o], b = y - was[o + 1], c = z - was[o + 2], d = a * a + b * b + c * c; if (d < best) { best = d; e = o; } } nigh[q] = e; } }
      const out = (p, last) => { if (hatOn) for (let q = C; q < n; q++) for (let d = q % C < C - 1 ? 1 : C; d <= C; d += C - 1) { // (between two points the rim of his hat would stand in the cloth: there it goes round it, outside)
        const i = q * 3, j = i + d * 3; if (q + d >= n || !free[q] || !free[q + d]) continue; let far = 0; for (let e = 0; e < 3; e++) { mid2[e] = mid0[e] = (p[i + e] + p[j + e]) / 2; far += (mid2[e] - now[nh + e]) ** 2; } if (far > 0.16) continue; offHat(mid2, 0, 0.03, true); for (let e = 0; e < 3; e++) { const u = mid2[e] - mid0[e]; p[i + e] += u; p[j + e] += u; }
      } if (!last) for (let q = C; q < n; q++) for (let d = q % C < C - 1 ? 1 : C; d <= C; d += C - 1) { // (between two points an arm would stand in the cloth with both of them clear of it)
        const i = q * 3, j = i + d * 3; if (q + d >= n || !free[q] || !free[q + d]) continue; for (let c = ARM * 7; c < ARM * 7 + 42; c += 7) { let ok = true; for (let e = 0; e < 3; e++) { const a = now[c + e], b = now[c + 3 + e], v = (mid2[e] = (p[i + e] + p[j + e]) / 2); if (v < (a < b ? a : b) - 0.1 || v > (a < b ? b : a) + 0.1) { ok = false; break; } } if (!ok) continue; const [x, y, z] = mid2; off(now, c, mid2, 0, now[c + 6] * 0.7, n0 + 3); const u = mid2[0] - x, v = mid2[1] - y, w = mid2[2] - z; p[i] += u; p[i + 1] += v; p[i + 2] += w; p[j] += u; p[j + 1] += v; p[j + 2] += w; }
      } for (let q = C; q < n; q++) {
        if (!free[q]) continue; const i = q * 3;
        for (let o = n0; o < nh; o += 6) { const a = p[i] - now[o], b = p[i + 1] - now[o + 1], c = p[i + 2] - now[o + 2], d = 0.03 - (a * now[o + 3] + b * now[o + 4] + c * now[o + 5]); if (d > 0) { p[i] += now[o + 3] * d; p[i + 1] += now[o + 4] * d; p[i + 2] += now[o + 5] * d; } } // (behind the shoulders and the hips, whatever turn he makes: it never comes round to the front)
        { const e = nigh[q]; if (e >= 0) { const h = (e < size - 294 ? 0.034 : 0.06) - ((p[i] - now[e]) * now[e + 3] + (p[i + 1] - now[e + 1]) * now[e + 4] + (p[i + 2] - now[e + 2]) * now[e + 5]); if (h > 0 && h < 0.12) { p[i] += now[e + 3] * h; p[i + 1] += now[e + 4] * h; p[i + 2] += now[e + 5] * h; } } } // (the costume's own surface)
        for (let c = 0; c < n0; c += 7) off(now, c, p, i, now[c + 6], c >= ARM * 7 && c < ARM * 7 + 42 ? n0 + 3 : 0);
        if (hatOn) offHat(p, i, 0.03); // (his hat: under its brim, or off its cone)
        for (const b of near) { if (p[i + 1] > b.top) continue; const dx = p[i] - b.cx, dz = p[i + 2] - b.cz; if (b.r != null) { const d = Math.hypot(dx, dz), r = b.r + 0.03; if (d < r && d > 1e-5) { p[i] += dx * (r / d - 1); p[i + 2] += dz * (r / d - 1); } continue; } const u = dx * b.c - dz * b.s, w = -dx * b.s - dz * b.c, du = b.L / 2 + 0.03 - Math.abs(u), dw = b.W / 2 + 0.03 - Math.abs(w); if (du <= 0 || dw <= 0) continue; if (du < dw) { p[i] += b.c * du * Math.sign(u); p[i + 2] -= b.s * du * Math.sign(u); } else { p[i] -= b.s * dw * Math.sign(w); p[i + 2] -= b.c * dw * Math.sign(w); } }
        for (const W1 of walls) { const d = W1.d + p[i] * W1.nx - p[i + 2] * W1.ny; if (d < 0.05) { p[i] += W1.nx * (0.05 - d); p[i + 2] -= W1.ny * (0.05 - d); } }
        if (ground) { const g = ground[Math.min(G2 - 1, Math.floor(q / C / 2)) * G1 + ((q % C) >> 1)] + CLEAR; if (p[i + 1] < g) p[i + 1] = g; }
      } };
      // (a hard start pulls at it no more than a runner's does: with all of it the cape stood up over his head for half a second)
      const air = [WIND.uWindDir.value.x * WIND.street - vel[0], -vel[2], WIND.uWindDir.value.y * WIND.street + vel[1]], push = v0 && dt > 0 ? [vel[0] - v0[0], vel[2] - v0[2], -(vel[1] - v0[1])].map((d, k) => { const m = k === 1 ? 25 : 10; return Math.max(-m, Math.min(m, d / dt)); }) : [0, 0, 0]; v0 = [...vel];
      // (little of the wind and the turn along the shoulders: the star stays upright)
      const wide = joint("upperarm_L", A).sub(joint("upperarm_R", B)).normalize().toArray(); for (const q of [air, push]) { const l = 0.7 * (q[0] * wide[0] + q[1] * wide[1] + q[2] * wide[2]); for (let i = 0; i < 3; i++) q[i] -= l * wide[i]; }
      o.localToWorld(F.set(0, 0, -1)).sub(o.getWorldPosition(B)).setY(0).normalize(); const spun = way.dot(F) < 0.5; way.copy(F); if (spun || !at || Math.hypot(O.x - at.x, O.y - at.y, O.z - at.z) > 6 + Math.hypot(...vel) * 0.3) cloth.reset(pins, [F.x, 0, F.z]); at = { x: O.x, y: O.y, z: O.z, Y };
      { const up = 1.2 * air[1], b = air[0] * F.x + air[2] * F.z; if (b < up) { air[0] += F.x * (up - b); air[2] += F.z * (up - b); } } // (falling feet first: he sheds the air to the sides, it carries the cape up behind him, not over his head)
      if (dt > 0) cloth.step(dt, { pins, air, push, out, to, fast }); mesh.position.copy(O); smooth(cloth.p, pos.array, nor.array); pos.needsUpdate = nor.needsUpdate = true; mesh.visible = me.visible;
      clasps.forEach((c, g) => { const q = Y.held.indexOf(g ? C - 1 : 0) * 6; A.set(Q[q + 3] - Q[q], Q[q + 4] - Q[q + 1], Q[q + 5] - Q[q + 2]).normalize(); c.position.set(Q[q] - O.x, Q[q + 1] - O.y, Q[q + 2] - O.z).addScaledVector(A, 0.016); c.quaternion.setFromUnitVectors(UP, A); });
    },
    dispose() { mesh.removeFromParent(); geo.dispose(); mat.dispose(); map?.dispose(); claspG.dispose(); claspM.dispose(); },
  };
}
