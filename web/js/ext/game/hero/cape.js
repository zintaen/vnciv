// The hero's cape: the national flag (owner 2026-12-26), 2 : 3, red #DA251D with the yellow star of true shape, whole and upright from the
// shoulders down. A cloth of points held at the shoulders: weight, wind and the air of the flight move it; the body, the ground, walls, posts and vehicles hold it
// off, so it goes through none of them and never touches the ground. Nothing dirties, tears or burns it and no effect is drawn on it (fx.js step).
import { BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, Mesh, MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, SRGBColorSpace, Vector3 } from "../../../vendor/three/three.module.js";
import { WIND } from "../assets.js";
import { track } from "../look/shade.js";
import { rubble } from "../physics/lying.js";
import { drumFace } from "../physics/rewindfx.js";

export const CAPE = "flag"; // "flag" | "drum": red with a bronze drum's face
export const WIDE = 1.35, LONG = 0.9; // m
const C = 15, R = 11, GATHER = 0.46, CLEAR = 0.12; // points across and down; m it is gathered to at the shoulders; m over the ground at least
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The star's ten corners, its middle at (0, 0), y down, for a flag `w` wide: the outer ones w / 5 from the middle, as the law draws it. */
export const star = (w) => Array.from({ length: 10 }, (_, i) => { const r = (w / 5) * (i % 2 ? 0.381966 : 1), a = -Math.PI / 2 + (i * Math.PI) / 5; return [Math.cos(a) * r, Math.sin(a) * r]; });
function picture() {
  if (!globalThis.document) return null; // (node tests)
  const c = document.createElement("canvas"), g = c.getContext("2d"), w = (c.width = 1152), h = (c.height = 768); g.fillStyle = "#DA251D"; g.fillRect(0, 0, w, h);
  if (CAPE === "drum") { const d = drumFace().image, o = document.createElement("canvas"); o.width = o.height = d.width; const q = o.getContext("2d"); q.drawImage(d, 0, 0); q.globalCompositeOperation = "source-in"; q.fillStyle = "#d9a441"; q.fillRect(0, 0, d.width, d.width); g.drawImage(o, w / 2 - h * 0.42, h * 0.08, h * 0.84, h * 0.84); }
  else { g.fillStyle = "#FFFF00"; g.translate(w / 2, h / 2); g.beginPath(); star(w).forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](x, y)); g.closePath(); g.fill(); }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t;
}

/** The cloth alone (plain arrays, no scene): points `p` (x, y up, z; m, in a frame that goes along with the wearer).
 *  step(dt, {pins: [[x, y, z] × C], air: the air's velocity past the wearer, push: his acceleration, out(p, i): puts point i out of what is solid,
 *  to(f): what is solid stands where it is at f (0–1) of this step from now on, fast: the farthest any of it goes in the step (m)}). */
export function createCloth() {
  const n = C * R, p = new Float32Array(n * 3), old = new Float32Array(n * 3), rest = [], links = [], id = (i, j) => j * C + i, lay = (i, j) => [(i / (C - 1) - 0.5) * (GATHER + (WIDE - GATHER) * ss(0, 0.32, j / (R - 1))), (-j * LONG) / (R - 1)];
  const link = (a, b, A, B, k) => links.push([a, b, Math.hypot(A[0] - B[0], A[1] - B[1]), k]);
  for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) { const A = lay(i, j); rest.push(A); if (i + 1 < C) link(id(i, j), id(i + 1, j), A, lay(i + 1, j), 1); if (j + 1 < R) link(id(i, j), id(i, j + 1), A, lay(i, j + 1), 1); if (i + 1 < C && j + 1 < R) { link(id(i, j), id(i + 1, j + 1), A, lay(i + 1, j + 1), 0.4); link(id(i + 1, j), id(i, j + 1), lay(i + 1, j), lay(i, j + 1), 0.4); } if (i + 2 < C && j) link(id(i, j), id(i + 2, j), A, lay(i + 2, j), 0.12); if (j + 2 < R) link(id(i, j), id(i, j + 2), A, lay(i, j + 2), 0.12); }
  let set = false, time = 0;
  const pull = (a, b, L, k, min = 0) => { // (min 1: no nearer than L, -1: no farther)
    a *= 3; b *= 3; const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], d = Math.hypot(dx, dy, dz) || 1e-6; if (min && (d - L) * min >= 0) return; const wa = a < C * 3 ? 0 : 1, wb = b < C * 3 ? 0 : 1; if (!(wa + wb)) return;
    const f = ((d - L) / d / (wa + wb)) * k; p[a] += dx * f * wa; p[a + 1] += dy * f * wa; p[a + 2] += dz * f * wa; p[b] -= dx * f * wb; p[b + 1] -= dy * f * wb; p[b + 2] -= dz * f * wb;
  };
  const api = {
    p, links, rest, C, R,
    reset(pins, back = [0, 0, -1]) { for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) { const k = id(i, j) * 3; for (let c = 0; c < 3; c++) p[k + c] = old[k + c] = pins[i][c] + (c === 1 ? (-j * LONG) / (R - 1) : back[c] * j * 0.02); } set = true; },
    step(dt, { pins, air, push = [0, 0, 0], out = null, to = null, fast = 0 }) {
      if (!set) api.reset(pins); const m = Math.min(10, Math.max(1, Math.ceil(dt / 0.0112), Math.ceil(fast / 0.035))), h = Math.min(dt, 0.09) / m, sp = Math.hypot(...air);
      for (let s = 0; s < m; s++) {
        to?.((s + 1) / m); time += h; for (let i = 0; i < C; i++) for (let c = 0; c < 3; c++) { const k = i * 3 + c; p[k] += (pins[i][c] - p[k]) / (m - s); old[k] = p[k]; }
        for (let j = 1; j < R; j++) for (let i = 0; i < C; i++) {
          const k = id(i, j) * 3, l = id(Math.max(0, i - 1), j) * 3, r = id(Math.min(C - 1, i + 1), j) * 3, u = id(i, j - 1) * 3, d = id(i, Math.min(R - 1, j + 1)) * 3;
          const ax = p[r] - p[l], ay = p[r + 1] - p[l + 1], az = p[r + 2] - p[l + 2], bx = p[d] - p[u], by = p[d + 1] - p[u + 1], bz = p[d + 2] - p[u + 2]; let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const N = Math.hypot(nx, ny, nz) || 1; nx /= N; ny /= N; nz /= N;
          const w = (0.1 + 0.2 * (j / R)) * sp * Math.sin(time * (7 + sp * 0.5) - j * 1.1 + Math.sin(i * 0.9 + time * 2.3) * 1.4), vn = air[0] * nx + air[1] * ny + air[2] * nz + w, f = Math.max(-85, Math.min(85, 4 * vn * Math.abs(vn))), t = Math.min(3, sp * 0.16) + 1, fold = (2.6 * Math.sin(i * 1.35) * j) / R;
          const acc = [nx * (f + fold) + air[0] * t - push[0], ny * (f + fold) + air[1] * t - 9.81 - push[1], nz * (f + fold) + air[2] * t - push[2]];
          for (let c = 0; c < 3; c++) { let v = (p[k + c] - old[k + c]) * 0.982 + acc[c] * h * h; v = Math.max(-0.1, Math.min(0.1, v)); old[k + c] = p[k + c]; p[k + c] += v; }
        }
        for (let q = 0; q < 9; q++) { for (const [a, b, L, k] of links) pull(a, b, L, k); for (let j = 3; j < R; j++) { pull(id(0, j), id(C - 1, j), WIDE * 0.74, 0.5, 1); if (sp < 4) pull(id(0, j), id(C - 1, j), WIDE * 0.86, 0.15, -1); } if (out && q % 3 === 2) for (let i = C; i < n; i++) out(p, i * 3); } // (the hem keeps its width: the star is seen whole)
      }
    },
  };
  return api;
}

const A = new Vector3(), B = new Vector3(), F = new Vector3();
/** Point p[i …] out of the limb L[c …] = [from, to] (m), r off its line. */
function off(L, c, p, i, r) {
  const ax = L[c], ay = L[c + 1], az = L[c + 2], dx = L[c + 3] - ax, dy = L[c + 4] - ay, dz = L[c + 5] - az, px = p[i] - ax, py = p[i + 1] - ay, pz = p[i + 2] - az, t = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz || 1))), ex = px - dx * t, ey = py - dy * t, ez = pz - dz * t, d = Math.hypot(ex, ey, ez);
  if (d < r && d > 1e-5) { const f = r / d - 1; p[i] += ex * f; p[i + 1] += ey * f; p[i + 2] += ez * f; }
}
const FINE = 3, C1 = (C - 1) * FINE + 1, R1 = (R - 1) * FINE + 1; // the drawn cloth: so many times finer than the one that moves, a smooth sheet through its points
const spline = (n, n1) => Array.from({ length: n1 }, (_, i) => { const k = Math.min(n - 2, Math.floor(i / FINE)), t = i / FINE - k, a = (-t + 2 * t * t - t ** 3) / 2, b = (2 - 5 * t * t + 3 * t ** 3) / 2, c = (t + 4 * t * t - 3 * t ** 3) / 2, d = (t ** 3 - t * t) / 2, w = [k ? k - 1 : 0, k, k + 1, Math.min(n - 1, k + 2), a, b, c, d]; if (!k) { w[5] += 2 * a; w[6] -= a; w[4] = 0; } if (k === n - 2) { w[6] += 2 * d; w[5] -= d; w[7] = 0; } return w; });
const ACROSS = spline(C, C1), DOWN = spline(R, R1), half = new Float32Array(C1 * R * 3);
/** The points p of the cloth as the drawn sheet `to`. */
function smooth(p, to) {
  for (let j = 0; j < R; j++) ACROSS.forEach(([a, b, c, d, wa, wb, wc, wd], i) => { for (let q = 0; q < 3; q++) half[(j * C1 + i) * 3 + q] = p[(j * C + a) * 3 + q] * wa + p[(j * C + b) * 3 + q] * wb + p[(j * C + c) * 3 + q] * wc + p[(j * C + d) * 3 + q] * wd; });
  DOWN.forEach(([a, b, c, d, wa, wb, wc, wd], j) => { for (let i = 0; i < C1 * 3; i++) to[j * C1 * 3 + i] = half[a * C1 * 3 + i] * wa + half[b * C1 * 3 + i] * wb + half[c * C1 * 3 + i] * wc + half[d * C1 * 3 + i] * wd; });
}
/** How far a body's clothes stand off behind its shoulder joints between hips and neck (m), once for each. */
const deepOf = new WeakMap(); function depth(fol) {
  let d = deepOf.get(fol); if (d) return d; const R0 = fol.m.B.rig.pos, S = R0[fol.I.upperarm_L], h = R0[fol.I.hips]; d = 0.1; for (const m of fol.fig.meshes) { if (m.userData.kind === "hair" || m.userData.name === "hat") continue; const a = m.geometry.attributes.position; for (let i = 0; i < a.count; i++) if (Math.abs(a.getX(i)) < 0.13 && a.getY(i) > h.y && a.getY(i) < S.y + 0.03) d = Math.max(d, S.z - a.getZ(i)); } deepOf.set(fol, (d = Math.min(0.19, d))); return d;
}
/** @param W the open world. → {step(S, char, dt, vel [east, north, up]), mesh, cloth, dispose}. */
/** Who stands in a broken wall's opening or in the room behind it (physics/breach.js), feet z over the ground: the room's sides, as block.wall gives a wall; else null. */
export function roomOf(list, x, y, z) {
  for (const { a, t, n, c, hw, wall, R } of list || []) {
    const dx = x - a[0], dy = y - a[1], u = dx * t[0] + dy * t[1], v = dx * n[0] + dy * n[1]; if (v > 1.2 || v < -R.depth || z < R.z0 - 0.4 || z > R.z1 || (v > -wall.t ? Math.abs(u - c) > hw * 0.9 - 0.2 : u < R.t0 || u > R.t1)) continue;
    const out = [{ d: R.depth + v, nx: n[0], ny: n[1] }, { d: u - R.t0, nx: t[0], ny: t[1] }, { d: R.t1 - u, nx: -t[0], ny: -t[1] }]; if (v < -wall.t - 0.1 && Math.abs(u - c) > hw - 0.6) out.push({ d: -wall.t - v, nx: -n[0], ny: -n[1] }); return out; // (beside the opening: the broken wall itself)
  }
  return null;
}
export function createCape(W) {
  const cloth = createCloth(), geo = new BufferGeometry(), pos = new BufferAttribute(new Float32Array(C1 * R1 * 3), 3), uv = new Float32Array(C1 * R1 * 2), ix = [];
  for (let j = 0; j < R1; j++) for (let i = 0; i < C1; i++) { uv.set([i / (C1 - 1), 1 - j / (R1 - 1)], (j * C1 + i) * 2); if (i + 1 < C1 && j + 1 < R1) { const a = j * C1 + i; ix.push(a, a + C1, a + 1, a + 1, a + C1, a + C1 + 1); } }
  geo.setAttribute("position", pos); geo.setAttribute("uv", new BufferAttribute(uv, 2)); geo.setIndex(ix); geo.computeVertexNormals();
  const map = picture(), mat = track(new MeshStandardMaterial({ map, side: DoubleSide, roughness: 0.72, metalness: 0 })), mesh = new Mesh(geo, mat); mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.customDepthMaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 16 }); /* (a sheet without thickness: its own shadow, a little behind it, does not hatch it) */ mesh.name = "hero-cape"; mesh.visible = false; W.scene.add(mesh);
  const way = new Vector3(); let v0 = null, who = null, at = null, bones = null; const caps = [];
  // [from, to, r]: a sleeve is 5 to 8 cm thick and the cloth's points stand 10 cm apart, so its points keep off by as much more as an arm would need to come in between them
  const LIMBS = [["thigh_L", "shin_L", 0.11], ["thigh_R", "shin_R", 0.11], ["shin_L", "foot_L", 0.09], ["shin_R", "foot_R", 0.09], ["upperarm_L", "forearm_L", 0.108], ["upperarm_R", "forearm_R", 0.108], ["forearm_L", "hand_L", 0.115], ["forearm_R", "hand_R", 0.115]], ARM = 4; // (LIMBS from ARM on: the arms)
  let solid = null, was = null, now = null; // what is solid of him, as numbers: at the last step, now, and at the moment of the small step (caps: 7 each; then the back planes: 9 each)
  return {
    mesh, cloth, caps, /** Drawn as nothing (a cloth all in one point). */ warm() { pos.array.fill(0); pos.needsUpdate = true; mesh.visible = true; at = null; }, hide() { mesh.visible = false; at = null; },
    step(S, char, dt, vel) {
      const o = char.object, me = S.me; if (who !== char) { who = char; bones = Object.fromEntries([...new Set(LIMBS.flatMap((l) => l.slice(0, 2)).concat("spine", "hips", "head"))].map((k) => [k, o.getObjectByName(k)])); at = null; } if (!bones.spine) return;
      me.updateMatrixWorld(true); const O = me.position, rel = (v) => [v.x - O.x, v.y - O.y, v.z - O.z], fol = char.follow; if (fol) { fol.pose(); fol.done = true; } // (the joints of the body that is drawn: its arms are longer than those of the older one under it)
      const k = fol ? fol.m.B.H / 1.69 : o.getWorldScale(A).y / 1.084, joint = (n, v) => (fol ? v.copy(fol.P[fol.I[n]]) : bones[n].getWorldPosition(v)), deep = fol ? depth(fol) : 0.13 * k, axes = (b) => { const e = b.matrixWorld; return [0, 1, 2].map((c) => new Vector3().setFromMatrixColumn(e, c).normalize()); };
      const [X1, Y1, Z1] = axes(bones.spine), [, , Z2] = axes(bones.hips), mid = joint("upperarm_L", new Vector3()).add(joint("upperarm_R", A)).multiplyScalar(0.5), hip = joint("hips", new Vector3()), L = []; for (const [a, b, r] of LIMBS) L.push(...rel(joint(a, A)), ...rel(joint(b, B)), r * (0.6 + 0.4 * k));
      for (const s of "LR") { joint(`forearm_${s}`, A); joint(`hand_${s}`, B); A.sub(B).normalize().multiplyScalar(-0.11 * k).add(B); L.push(...rel(B), ...rel(A), 0.085); } // (the fists)
      joint("head", A).addScaledVector(Y1, 0.09 * k); L.push(...rel(A), ...rel(A), 0.15 * k); const n0 = L.length; L.push(...rel(mid), ...Y1.toArray(), ...Z1.negate().toArray(), ...rel(hip), ...Y1.toArray(), ...Z2.negate().toArray());
      const pins = Array.from({ length: C }, (_, i) => { const t = (i / (C - 1)) * 2 - 1; A.copy(mid).addScaledVector(X1, (t * GATHER * k) / 2).addScaledVector(Y1, (0.06 - 0.045 * t * t) * k).addScaledVector(Z1, deep + 0.012 - 0.04 * t * t); const q = rel(A); for (let c = ARM * 7; c < ARM * 7 + 14; c += 7) off(L, c, q, 0, 0.088 * k); return q; });
      caps.length = 0; for (let c = 0; c < n0; c += 7) caps.push([L.slice(c, c + 3), L.slice(c + 3, c + 6), L[c + 6]]);
      was = solid?.length === L.length && at ? solid : L; solid = L; let fast = 0; for (let c = ARM * 7; c < n0; c++) if (c % 7 < 6) fast = Math.max(fast, Math.abs(L[c] - was[c]) * 1.4); const to = (f) => { now = was === L ? L : L.map((v, i) => was[i] + (v - was[i]) * f); }; to(1);
      const x = S.px, y = S.py, g0 = Math.max(W.surface(x, y), W.water?.(x, y) ?? -1e9) - O.y, low = -g0 < 3, wall = W.block.wall?.(x, y, 1.7), walls = roomOf(S.phys?.breach?.list, x, y, O.y - W.surface(x, y)) || (wall && O.y - W.floor(x, y) < wall.h + 0.8 ? [wall] : []), near = low ? [...(W.aloft?.(x, y, 1.8) || []), ...(W.bodies?.(x, y, 1.8) || []).filter((b) => b.cls === "person" && Math.hypot(b.x - x, b.y - y) > 0.05), ...rubble(S.phys, x, y, W.surface(x, y), 1.8)].map((b) => ({ ...b, cx: b.x - x, cz: -(b.y - y), c: Math.cos(b.h || 0), s: Math.sin(b.h || 0), top: g0 + (b.z1 ?? 6) })) : [];
      // (what lies under each point, a hand round it: a kerb, a bank, the roof he is on; of a house taller than he stands only its wall counts)
      const roof = (px, py, r) => { const g = W.surface(px, py), t = g + (W.block.top?.(px, py, r, O.y - g) || 0); return Math.max(g, W.water?.(px, py) ?? -1e9, t < O.y + 0.5 ? t : -1e9) - O.y; }, under = at && roof(x, y, 2) > -3 ? Array.from({ length: C * R }, (_, i) => roof(x + cloth.p[i * 3], y - cloth.p[i * 3 + 2], 0.12)) : null;
      const ground = under?.map((g, i) => { const c = i % C; return Math.min(1, Math.max(g, c ? under[i - 1] : g, c < C - 1 ? under[i + 1] : g, under[i - C] ?? g, under[i + C] ?? g)); });
      const out = (p, i) => {
        const d0 = deep * (0.8 + 0.2 * Math.min(1, i / (C * 9))) + 0.02; for (let o = n0; o < now.length; o += 9) { const a = p[i] - now[o], b = p[i + 1] - now[o + 1], c = p[i + 2] - now[o + 2], h = a * now[o + 3] + b * now[o + 4] + c * now[o + 5], d = d0 - (a * now[o + 6] + b * now[o + 7] + c * now[o + 8]); if (d > 0 && (o === n0 ? h > -0.42 * k : h < 0.2 * k)) { p[i] += now[o + 6] * d; p[i + 1] += now[o + 7] * d; p[i + 2] += now[o + 8] * d; } } // (the back at the shoulders and the hips each: the cloth stays behind it whatever turn he makes, so it never comes round to the front nor through him)
        for (let c = 0; c < n0; c += 7) off(now, c, p, i, now[c + 6]);
        for (const b of near) { if (p[i + 1] > b.top) continue; const dx = p[i] - b.cx, dz = p[i + 2] - b.cz; if (b.r != null) { const d = Math.hypot(dx, dz), r = b.r + 0.03; if (d < r && d > 1e-5) { p[i] += dx * (r / d - 1); p[i + 2] += dz * (r / d - 1); } continue; } const u = dx * b.c - dz * b.s, w = -dx * b.s - dz * b.c, du = b.L / 2 + 0.03 - Math.abs(u), dw = b.W / 2 + 0.03 - Math.abs(w); if (du <= 0 || dw <= 0) continue; if (du < dw) { p[i] += b.c * du * Math.sign(u); p[i + 2] -= b.s * du * Math.sign(u); } else { p[i] -= b.s * dw * Math.sign(w); p[i + 2] -= b.c * dw * Math.sign(w); } }
        for (const W1 of walls) { const d = W1.d + p[i] * W1.nx - p[i + 2] * W1.ny; if (d < 0.05) { p[i] += W1.nx * (0.05 - d); p[i + 2] -= W1.ny * (0.05 - d); } }
        if (ground && p[i + 1] < ground[i / 3] + CLEAR) p[i + 1] = ground[i / 3] + CLEAR;
      };
      const air = [WIND.uWindDir.value.x * WIND.street - vel[0], -vel[2], WIND.uWindDir.value.y * WIND.street + vel[1]], push = v0 && dt > 0 ? [vel[0] - v0[0], vel[2] - v0[2], -(vel[1] - v0[1])].map((d) => Math.max(-25, Math.min(25, d / dt))) : [0, 0, 0]; v0 = [...vel];
      // (little of the wind and the turn along the shoulders: the star stays upright)
      const e = pins[C - 1].map((q, i) => (q - pins[0][i]) / (GATHER * k)); for (const q of [air, push]) { const l = 0.7 * (q[0] * e[0] + q[1] * e[1] + q[2] * e[2]); for (let i = 0; i < 3; i++) q[i] -= l * e[i]; }
      o.localToWorld(F.set(0, 0, -1)).sub(o.getWorldPosition(B)).setY(0).normalize(); const spun = way.dot(F) < 0.5; way.copy(F); if (spun || !at || Math.hypot(O.x - at[0], O.y - at[1], O.z - at[2]) > 6 + Math.hypot(...vel) * 0.3) cloth.reset(pins, [F.x, 0, F.z]); at = [O.x, O.y, O.z];
      if (dt > 0) cloth.step(dt, { pins, air, push, out, to, fast }); mesh.position.copy(O); smooth(cloth.p, pos.array); pos.needsUpdate = true; geo.computeVertexNormals(); mesh.visible = me.visible;
    },
    dispose() { mesh.removeFromParent(); geo.dispose(); mat.dispose(); map?.dispose(); },
  };
}
