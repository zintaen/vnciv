// A blow breaks a house's wall: a hole where it lands, as large as the energy and the kind of wall allow (data/game/physics.json
// breach), pieces of the wall that fall by the engine and go home by the world's own return (returns.js), a dark room behind.
// The wall is not cut: one mesh holds a whole tile's houses. Its shader drops what lies in the hole (SLOTS of them at
// once), in a version of the material that only a mesh with a hole wears, made ready before the first blow.
// The house keeps its shadow. Frame: x east, y north, z m above the ground at the wall's foot (scene: x, up, -y).
// ponytail: plain blocks only; a measured front, a glass tower, a house on posts and what is kept hold every blow; a storey's floor inside a tall hole is not drawn.
import { BoxGeometry, BufferAttribute, BufferGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Quaternion, Vector3, Vector4 } from "../../../vendor/three/three.module.js";
import { STOREY_M } from "../../../core/space.js";
import { through } from "../../../core/rules/material.js";
import { paintOf } from "../geom.js";
import { wear } from "../look/shade.js";

export const SLOTS = 8;
const FRONT = 9; /* (measured/frame.js BUILT) */ const N = 56, STOREY = STOREY_M, TAU = Math.PI * 2;
const hash = (a, b, c = 0) => { let h = Math.imul(Math.round(a * 50) ^ 0x5bd1, 374761393) ^ Math.imul(Math.round(b * 50), 668265263) ^ Math.imul(c + 7, 2147483629 | 1); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const tri = (x) => Math.abs((x - Math.floor(x)) * 2 - 1);
/** The jagged outline: how far it goes at angle a, as a share of the hole's half width and height (the shader's EDGE is the same). */
export const edge = (a, seed) => 0.84 + 0.08 * tri((a * 5) / TAU + seed) + 0.08 * tri((a * 11) / TAU + seed * 1.7);
const far = (u, v) => (u ** 4 + v ** 4) ** 0.25, JAMB = -0.55, within = (H, t, z, k = 1) => { const u = (t - H.c) / H.hw, v = H.foot ? Math.max(JAMB, (z - H.z) / H.hh) : (z - H.z) / H.hh; return far(u, v) < k * edge(Math.atan2(v, u), H.seed); };

/** The wall's class by its house: {t: m thick, e: J a square metre costs}. Guessed: nobody measured a wall. */
export const wallOf = (D, brick, h, area) => { const t = h <= D.low && area <= D.small ? D.thin : D.thick; return { t, e: through(brick, t) }; };
/** The hole a blow of J makes at (at m along the wall, z m up) in a wall L m long and h m high, joined with was (a hole there already); null: the wall holds.
 *  Near the wall's end it is narrower and higher, not moved aside: it opens where the fist lands (at least 1.5 m wide: he fits through). */
export function holeOf(D, wall, J, at, z, L, h, was = null) {
  const A = J / wall.e; if (A < D.least && !was) return null;
  const all = A + (was ? 3.2 * was.hw * was.hh : 0), top = Math.min(D.high / 2, (h - 0.3) / 2), wide = Math.min(D.wide / 2, L / 2 - 0.3, Math.max(0.75, Math.min(at, L - at) - 0.3)); if (wide < 0.3 || top < 0.4) return null;
  let hh = Math.min(top, Math.sqrt(all / (3.2 * 0.8))), hw = Math.min(wide, all / (3.2 * hh)); hh = Math.min(top, Math.max(hh, all / (3.2 * hw)));
  let c = at, Z = z; if (was) { const k = A / all; c = was.c * (1 - k) + at * k; Z = was.z * (1 - k) + z * k; hw = Math.max(hw, was.hw); hh = Math.max(hh, was.hh); }
  c = Math.min(L - 0.3 - hw, Math.max(0.3 + hw, c)); if (Z - hh < 0.6) Z = hh * 0.75; // (so near the ground it goes down to it, at its full width)
  const f = Math.floor((Z - 0.6) / STOREY) * STOREY; if (f > 0 && Z - hh > f - 1.2 && Z - hh * 0.92 < f + 0.6) { const to = Math.min(Z + hh, h - 0.3); hh = (to - f - 0.02) / 2; Z = to - hh; } // (upstairs too: a blow at the height of who stands on that floor opens it down to the floor, no stub under the knee is left that he cannot step over, none of the storey below is opened)
  return { c, z: Math.min(Z, h - 0.3 - hh), hw, hh };
}
/** A hole that reaches the ground goes straight down to it from JAMB on: how far out, as a share of its half width, on side s. */
const jamb = (H, s) => { let u = 1; while (u > 0.3 && far(u, JAMB) > edge(Math.atan2(JAMB, s * u), H.seed)) u -= 0.01; return u; };
/** The wall in the hole as pieces: [{t, z (its middle), q: [[t, z], …] round it, k: 0 at the middle … 1 at the edge}]. */
export function cells(H, least, most) {
  const lo = H.foot ? H.low : Math.max(0, H.z - H.hh), hi = H.z + H.hh, A = 2 * H.hw * (hi - lo), s = Math.max(least, Math.sqrt(A / most)), nx = Math.max(1, Math.floor((2 * H.hw) / s)), nz = Math.max(1, Math.floor((hi - lo) / s)), out = [];
  const P = []; for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const w = i && i < nx ? (hash(i, j, H.id) - 0.5) * 0.55 : 0, v = j && j < nz ? (hash(j, i, H.id + 3) - 0.5) * 0.55 : 0; let t = H.c - H.hw + ((i + w) * 2 * H.hw) / nx, z = lo + ((j + v) * (hi - lo)) / nz;
    const u = (t - H.c) / H.hw, y = (z - H.z) / H.hh, f = far(u, y), e = edge(Math.atan2(y, u), H.seed); if (H.foot && y < JAMB) { const m = jamb(H, Math.sign(u) || 1); t = H.c + Math.max(-m, Math.min(m, u)) * H.hw; } else if (f > e) { t = H.c + (u * e / f) * H.hw; z = Math.max(lo, H.z + (y * e / f) * H.hh); } P.push([t, z]); }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, q = [P[a], P[a + 1], P[a + nx + 2], P[a + nx + 1]]; let S = 0; q.forEach(([x, y], n) => { const [u, v] = q[(n + 1) % 4]; S += (x * v - u * y) / 2; }); if (S < 0.06 * s * s) continue;
    const t = q.reduce((n, p) => n + p[0], 0) / 4, z = q.reduce((n, p) => n + p[1], 0) / 4; if (H.old && within(H.old, t, z)) continue; out.push({ t, z, q, k: Math.min(1, far((t - H.c) / H.hw, (z - H.z) / H.hh)) }); }
  return out;
}

const U = { brAt: { value: Array.from({ length: SLOTS }, () => new Vector4()) }, brTo: { value: Array.from({ length: SLOTS }, () => new Vector4()) } }; // (x, y, z, half width; the wall's normal x, z, half height, seed)
const made = new WeakMap();
/** m with the holes cut out: everything else is m's own, now and later. */
function holed(m) {
  if (!made.has(m)) {
    const v = Object.create(m, { uuid: { value: `${m.uuid}-br`, writable: true }, userData: { value: { ...m.userData, breach: m }, writable: true }, _listeners: { value: undefined, writable: true } });
    v.onBeforeCompile = (s, r) => {
      m.onBeforeCompile?.call(m, s, r); Object.assign(s.uniforms, U);
      s.vertexShader = s.vertexShader.replace("void main() {", "varying vec3 vBr;\nvoid main() {").replace("#include <project_vertex>", `#include <project_vertex>
#ifdef USE_INSTANCING
vBr = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
vBr = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif`);
      s.fragmentShader = s.fragmentShader.replace("void main() {", `varying vec3 vBr; uniform vec4 brAt[${SLOTS}]; uniform vec4 brTo[${SLOTS}];
float brT(float x) { return abs(fract(x) * 2.0 - 1.0); }
void main() {
for (int i = 0; i < ${SLOTS}; i++) { vec4 a = brAt[i], b = brTo[i]; if (a.w <= 0.0) continue;
  vec3 d = vBr - a.xyz; if (abs(dot(d.xz, b.xy)) > 0.6) continue; vec2 q = vec2(dot(d.xz, vec2(b.y, -b.x)) / a.w, d.y / b.z); if (b.w < 0.0) { b.w = -b.w; q.y = max(q.y, ${JAMB.toFixed(2)}); } if (max(abs(q.x), abs(q.y)) >= 1.0) continue;
  float an = atan(q.y, q.x) / 6.283185307; q *= q; if (sqrt(sqrt(dot(q, q))) < 0.84 + 0.08 * brT(an * 5.0 + b.w) + 0.08 * brT(an * 11.0 + b.w * 1.7)) discard; }`);
    };
    v.customProgramCacheKey = () => `${m.customProgramCacheKey?.call(m) || ""}|breach`;
    made.set(m, v);
  }
  return made.get(m);
}
const isWall = (m) => m?.isMaterial && m.userData.wall, walled = (o) => o.isMesh && Array.isArray(o.material) && o.material.some(isWall);

const BRICK = [[0.36, 0.13, 0.07], [0.42, 0.17, 0.09], [0.31, 0.11, 0.06]], PLASTER = [0.34, 0.31, 0.27];
/** @param env {W, E, D: physics.json breach, brick: its material, S, put(q, src, key, parts, p, rot) → the body's record, returns, rewall(x0, y0, x1, y1): the walls' bodies there anew, shops(): the measured streets' broken shop fronts (measured/shopfront.js), whose ways are holes too} */
export function createBreach({ W, E, D, brick, S, put, returns, rewall, shops = () => null }) {
  const list = [], v3 = new Vector3(), q4 = new Quaternion(), out = [0, 0, 0]; let ids = 0, look = 0, asked = 0;
  const local = (H, x, y) => { const dx = x - H.a[0], dy = y - H.a[1]; return [dx * H.t[0] + dy * H.t[1], dx * H.n[0] + dy * H.n[1]]; }, scene = (H, t, n, z) => [H.a[0] + H.t[0] * t + H.n[0] * n, H.g + z, -(H.a[1] + H.t[1] * t + H.n[1] * n)];
  /** The hole a body of radius r, tall m high, with its feet z m over the surface has room in at (x, y): {floor (over the surface too), H}, else null. */
  function open(x, y, r = 0.02, z = 0, tall = Math.min(1.5, r * 5), view = false) {
    for (const H of list) {
      if (view && H.shut) continue; // (it closes: the view goes back before the wall)
      const [t, n] = local(H, x, y); if (n > r + 0.05 || n < -H.R.depth || Math.abs(t - H.c) > H.hw + 2) continue; const e = W.surface(x, y) - H.g, up = (h) => (h > 0 ? h - e : 0); // (the house is drawn from g, its ground lies as the street's does)
      if (n <= -(H.wall.t + r) && n >= -H.R.depth + r && t >= H.R.t0 + r && t <= H.R.t1 - r && z >= up(H.R.z0) - 0.35 && z + tall <= H.R.z1 - e) return { floor: up(H.R.z0), H };
      const w = H.hw * 0.92 - r, lo = up(H.z - H.hh * 0.92); if (n > -(H.wall.t + r) && Math.abs(t - H.c) <= w && z >= lo - 0.35 && z + tall <= H.z + H.hh * 0.92 - e) return { floor: lo, H };
    }
    return shops()?.open(W.surface, x, y, r, z, tall, view) || null;
  }
  const flr = (x, y) => W.floor?.(x, y) ?? 0, rooms = () => { const L = shops()?.ways; return L?.length ? [...list, ...L] : list; };
  /** A line of the camera or of a blow that met a wall at the share f of its way: does it go on through a hole? */
  function ray([ax, ay, az, bx, by, bz, , r0 = 0, r1 = r0], f) {
    if (!rooms().some((H) => { const [x, , y] = scene(H, H.c, 0, 0), L = Math.hypot(bx - ax, by - ay) || 1, k = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (-y - ay) * (by - ay)) / (L * L))); return Math.hypot(ax + (bx - ax) * k - x, ay + (by - ay) * k + y) < H.hw + H.R.depth + 1; })) return f;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay, bz - az) / 0.15)), za = az + flr(ax, ay), zb = bz + flr(bx, by);
    for (let i = Math.max(1, Math.floor(f * n)); i <= n; i++) { const k = i / n, x = ax + (bx - ax) * k, y = ay + (by - ay) * k, z = za + (zb - za) * k, r = Math.max(0.02, r0 + (r1 - r0) * k); if (W.block.roof(x, y, r) > z && !open(x, y, r, z - W.surface(x, y), 0.3 /* (the view does not cut the ceiling open) */, true)) return (i - 1) / n; }
    return 1;
  }
  /** Is somebody in the room or in the opening? Then it stays open. */
  function held(H) {
    const L = (W.bodies?.(...((p) => [p[0], -p[2]])(scene(H, H.c, 0, 0)), H.hw + H.R.depth + 6) || []).filter((b) => b.cls !== "barrier"), c = S.live?.car?.st; if (!c) L.push({ x: S.px, y: S.py, r: 0.3, z0: S.feetZ || 0 });
    let near = false; const inside = L.some((b) => { const m = (b.L || 0) / 2, k = Math.ceil(m / 0.6); for (let i = -k; i <= k; i++) { const s = k ? (i / k) * m : 0, [t, n] = local(H, b.x + Math.cos(b.h || 0) * s, b.y + Math.sin(b.h || 0) * s), z = b.z0 || 0; near ||= n > 0 && n - (b.r || b.W / 2 || 0) < 0.6 && Math.abs(t - H.c) < H.hw + 0.8; if (n < 0.1 && n > -H.R.depth && z > H.R.z0 - 0.5 && z < H.R.z1 && (n > -H.wall.t ? Math.abs(t - H.c) < H.hw + 0.2 : t > H.R.t0 && t < H.R.t1)) return true; } return false; }); H.near = near; return inside;
  }

  // --- what is drawn ------------------------------------------------------------------------------------------------
  const quads = () => ({ p: [], n: [], c: [] }), quad = (G, a, b, c, d, n, ...col) => { [a, b, c, a, c, d].forEach((v, i) => { G.p.push(...v); G.n.push(...n); G.c.push(...col[[0, 1, 2, 0, 2, 3][i] % col.length]); }); };
  const mesh = (G, cast) => { const g = new BufferGeometry(); for (const [k, a] of [["position", G.p], ["normal", G.n], ["color", G.c]]) g.setAttribute(k, new BufferAttribute(new Float32Array(a), 3)); const m = new Mesh(g, wear(stuff)); m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = false; m.name = cast ? "breach pieces" : "breach room"; return m; };
  const stuff = new MeshLambertMaterial({ vertexColors: true, side: 2 });
  /** The room behind it: floor, back, sides, ceiling, the wall's inner face and its broken edge. */
  function room(H) {
    const G = quads(), { t0, t1, z0, z1, depth } = H.R, T = H.wall.t, P = (t, n, z) => { const p = scene(H, t, n, z); return p; }, up = [0, 1, 0], nx = [H.n[0], 0, -H.n[1]], tx = [H.t[0], 0, -H.t[1]], neg = (v) => v.map((q) => -q), d = -depth, f = H.foot ? H.low - 0.05 : z0, fl0 = (t, n) => { if (z0) return P(t, n, z0); const q = P(t, n, 0); return [q[0], W.surface(q[0], -q[2]) + 0.02, q[2]]; }, dim = (c, k) => c.map((q) => q * k), W1 = [0.3, 0.29, 0.26], near = dim(W1, 0.7), back = dim(W1, 0.4), fl = [0.24, 0.2, 0.16];
    quad(G, fl0(t0, H.foot ? 0 : -T), fl0(t1, H.foot ? 0 : -T), fl0(t1, d), fl0(t0, d), up, dim(fl, 0.9), dim(fl, 0.9), dim(fl, 0.45), dim(fl, 0.45));
    quad(G, P(t0, -T, z1), P(t1, -T, z1), P(t1, d, z1), P(t0, d, z1), neg(up), near, near, back, back);
    quad(G, P(t0, d, f), P(t1, d, f), P(t1, d, z1), P(t0, d, z1), nx, back); quad(G, P(t0, -T, f), P(t0, d, f), P(t0, d, z1), P(t0, -T, z1), tx, near, back, back, near); quad(G, P(t1, -T, f), P(t1, d, f), P(t1, d, z1), P(t1, -T, z1), neg(tx), near, back, back, near);
    const lim = (t, z) => [Math.min(t1, Math.max(t0, t)), Math.min(z1, Math.max(f, z))], E1 = [], R1 = []; for (let i = 0; i <= N; i++) { const a = (i / N) * TAU - Math.PI, c = Math.cos(a), s = Math.sin(a), k = edge(a, H.seed) / far(c, s), o = 1 / Math.max(Math.abs(c), Math.abs(s)); E1.push(H.foot && s * k < JAMB ? [H.c + (c > 0 ? jamb(H, 1) : -jamb(H, -1)) * H.hw, f] : lim(H.c + c * k * H.hw, H.z + s * k * H.hh)); R1.push([c, s, o]); }
    for (let i = 0; i < N; i++) { const [a, b] = E1[i], [u, v] = E1[i + 1], far1 = ([c, s, o]) => [c * o > 0.999 ? t1 : c * o < -0.999 ? t0 : H.c + c * o * (c > 0 ? t1 - H.c : H.c - t0), s * o > 0.999 ? z1 : s * o < -0.999 ? f : H.z + s * o * (s > 0 ? z1 - H.z : H.z - f)], [g, h] = far1(R1[i]), [k, l] = far1(R1[i + 1]);
      quad(G, P(a, -T, b), P(u, -T, v), P(k, -T, l), P(g, -T, h), neg(nx), near); // (the wall from inside)
      if (Math.hypot(u - a, v - b) < 1e-3 || (b <= f && v <= f)) continue; const m = [H.t[0] * (H.c - (a + u) / 2), H.z - (b + v) / 2, -H.t[1] * (H.c - (a + u) / 2)], L = Math.hypot(...m) || 1; quad(G, P(a, 0.005, b), P(u, 0.005, v), P(u, -T, v), P(a, -T, b), m.map((q) => q / L), BRICK[i % 3]); }
    return mesh(G, false);
  }
  /** The pieces' own shapes round their middles, and where they are now. */
  function pieces(H) {
    const G = quads(); let n = 0; for (const q of H.bits) { q.from = n; const T = H.wall.t / 2, V = q.poly, tone = (z) => { const k = z < 1.5 ? 0.69 + 0.22 * Math.max(0, z / 1.5) : 0.91; return H.paint.map((c) => c * k); }, b = BRICK[q.i % 3];
      quad(G, ...V.map(([u, v]) => [u, v, T + 0.004]), [0, 0, 1], ...V.map(([, v]) => tone(q.z + v))); quad(G, ...V.map(([u, v]) => [u, v, -T]), [0, 0, -1], PLASTER);
      V.forEach(([u, v], i) => { const [x, y] = V[(i + 1) % 4], L = Math.hypot(x - u, y - v) || 1; quad(G, [u, v, T], [x, y, T], [x, y, -T], [u, v, -T], [(y - v) / L, -(x - u) / L, 0], b); }); n = G.p.length / 3; q.to = n; }
    const m = mesh(G, true); m.userData.own = [new Float32Array(G.p), new Float32Array(G.n)]; for (const q of H.bits) pose(H, m, q); return m;
  }
  function pose(H, m, q) {
    const [P, M] = m.userData.own, at = m.geometry.attributes.position, nm = m.geometry.attributes.normal; if (q.mark) { v3.copy(q.mark.position); q4.copy(q.mark.quaternion); } else { v3.fromArray(q.p); q4.fromArray(q.rot); }
    const { x, y, z, w } = q4, a = 1 - 2 * (y * y + z * z), b = 2 * (x * y - w * z), c = 2 * (x * z + w * y), d = 2 * (x * y + w * z), e = 1 - 2 * (x * x + z * z), f = 2 * (y * z - w * x), g = 2 * (x * z - w * y), h = 2 * (y * z + w * x), i = 1 - 2 * (x * x + y * y), A = at.array, B = nm.array;
    for (let k = q.from * 3; k < q.to * 3; k += 3) { const X = P[k], Y = P[k + 1], Z = P[k + 2], u = M[k], v = M[k + 1], s = M[k + 2]; A[k] = a * X + b * Y + c * Z + v3.x; A[k + 1] = d * X + e * Y + f * Z + v3.y; A[k + 2] = g * X + h * Y + i * Z + v3.z; B[k] = a * u + b * v + c * s; B[k + 1] = d * u + e * v + f * s; B[k + 2] = g * u + h * v + i * s; }
    at.needsUpdate = nm.needsUpdate = true;
  }
  /** Cracks in a wall F {a, t, n, g, L, h, low} from from(angle) → [t, z] outward, about R m long, drawn from their roots on (setDrawRange lets them run and draw back). */
  function cracks(F, from, R, seed) {
    const G = quads(), SEG = 10, rings = [], ink = [0.055, 0.045, 0.04], add = (k, ...q) => (rings[k] ||= []).push(q);
    for (let i = 0, n = 13; i < n; i++) {
      const go = (t, z, a, k0, len, w, a0 = a) => { for (let k = k0; k < SEG; k++) { a += (hash(i, k, seed) - 0.5) * 1.9 - (a - a0) * 0.5; const l = (len / SEG) * (0.6 + 0.8 * hash(k, i, seed + 1)), u = t + Math.cos(a) * l, v = z + Math.sin(a) * l; if (u < 0.04 || u > F.L - 0.04 || v > F.h - 0.05 || v < F.low) return; const w0 = w * (1 - k / SEG), w1 = w * (1 - (k + 1) / SEG), x = -Math.sin(a), y = Math.cos(a); add(k, [t + x * w0, z + y * w0], [t - x * w0, z - y * w0], [u - x * w1, v - y * w1], [u + x * w1, v + y * w1]); if (k === 3 + (i % 3) && k0 === 0) go(u, v, a + (i % 2 ? 0.9 : -0.9), k + 1, len * 0.8, w * 0.7); t = u; z = v; } };
      const a = ((i + (hash(i, 9, seed) - 0.5) * 0.8) / n) * TAU, [t, z] = from(a); go(t, z, a, 0, R * (0.55 + 0.7 * hash(i, 5, seed)), 0.003 + 0.004 * Math.min(1.5, R) * hash(i, 6, seed));
    }
    for (const q of rings.flat()) quad(G, ...q.map(([t, z]) => scene(F, t, 0.012, z)), [F.n[0], 0, -F.n[1]], ink);
    const m = mesh(G, false); m.name = "breach cracks"; m.geometry.setDrawRange(0, 0); W.scene.add(m); return m;
  }
  const run = (m, k) => m.geometry.setDrawRange(0, Math.round((k * m.geometry.attributes.position.count) / 6) * 6), only = []; // (only: [{m, t}], cracks without a hole)
  /** The small bits: no bodies; each falls once by its own way (s after the blow → place) and lies; the same way back. */
  const BITS = 150, FALL = 1.3; let bits = null; const M4 = new Matrix4(), SC = new Vector3(), tint = new Color();
  function strew(H, count) {
    if (!bits) return; const at = H.tau, L = (H.small ||= []), T = H.wall.t, R = H.R;
    for (let i = L.length, n = Math.min(BITS, L.length + count); i < n; i++) {
      const h = (k) => hash(i, k, H.id * 7 + 1), a = h(1) * TAU, q = Math.sqrt(h(2)) * 0.8, t = H.c + Math.cos(a) * q * H.hw, z = Math.max((H.foot ? H.low : 0) + 0.05, H.z + Math.sin(a) * q * H.hh), size = 0.025 + 0.07 * h(3) ** 2, outer = h(4) < 0.28, nn = outer ? 0.05 + 0.45 * h(5) : -T - 0.1 - h(5) ** 1.4 * Math.max(0, Math.min(R.depth - 0.25, 2.8)), tt = Math.max(outer ? 0.1 : R.t0 + 0.12, Math.min(outer ? H.L - 0.1 : R.t1 - 0.12, t + (h(6) - 0.5) * 1.3));
      const p = scene(H, tt, nn, 0), z1 = (outer || !R.z0 ? W.surface(p[0], -p[2]) - H.g + 0.02 : R.z0) + size * 0.4; if (H.old && Math.hypot(p[0] - S.px, p[2] + S.py) < 0.5) continue; const up = 1.5 * h(7), tl = Math.min(FALL, (up + Math.sqrt(Math.max(0, up * up + 19.62 * (z - z1)))) / 9.81);
      L.push({ at, outer, a: [t, -T * h(8), z], b: [tt, nn, z1], up, tl, size: [size * (1 + h(9)), size * 0.8, size], ax: [h(10) - 0.5, h(11) - 0.5, h(12) - 0.5], sp: 4 + 8 * h(13), yaw: h(14) * TAU }); const c = h(15) < 0.6 ? BRICK[i % 3] : h(16) < 0.5 ? H.paint.map((v) => v * 0.8) : PLASTER; bits.setColorAt(H.slot * BITS + i, tint.setRGB(...c));
    }
    bits.instanceColor.needsUpdate = true; bits.visible = true; H.end = at + FALL; H.drawn = -1;
  }
  function lay(H) {
    if (!bits || !H.small || H.drawn === H.tau + H.tauO) return; H.drawn = H.tau + H.tauO;
    H.small.forEach((q, i) => { const T = Math.max(0, Math.min(q.tl, (q.outer ? H.tauO : H.tau) - q.at)), k = T / q.tl, z = k === 1 ? q.b[2] : q.a[2] + q.up * T - 4.905 * T * T; v3.fromArray(scene(H, q.a[0] + (q.b[0] - q.a[0]) * k, q.a[1] + (q.b[1] - q.a[1]) * k, Math.max(q.b[2], z))); SC.fromArray(q.ax).normalize(); q4.setFromAxisAngle(SC, (1 - k) * q.sp).multiply(turn.setFromAxisAngle(SC.set(0, 1, 0), q.yaw)); M4.compose(v3, q4, SC.fromArray(q.size)); bits.setMatrixAt(H.slot * BITS + i, M4); });
    bits.instanceMatrix.needsUpdate = true;
  }
  const turn = new Quaternion(), none = new Matrix4().makeScale(0, 0, 0), sweep = (H) => { if (bits && H.small) for (let i = 0; i < BITS; i++) bits.setMatrixAt(H.slot * BITS + i, none); if (bits) { bits.instanceMatrix.needsUpdate = true; bits.visible = list.length > 0; } };
  /** The hole's cracks and bits, once a frame. */
  function dress(H, dt) {
    const back = H.bits.some((q) => q.b.heap) || H.bits.every((q) => q.home), rate = (H.end || FALL) / 0.8; H.tau = back ? Math.max(0, H.tau - dt * rate) : Math.min(H.end || FALL, H.tau + dt); if (!(back && H.near)) H.tauO = back ? Math.max(0, H.tauO - dt * rate) : Math.min(H.end || FALL, H.tauO + dt); lay(H);
    H.split = Math.max(0, Math.min(1, H.split + (back ? -dt / 0.8 : dt / 0.15))); run(H.cracks, H.split);
  }
  const away = (m) => { if (m) { m.removeFromParent(); m.geometry.dispose(); } };

  // --- the wall's material ------------------------------------------------------------------------------------------
  /** Its version with holes is built and drawn once, on one triangle of the wall itself, before anybody strikes: else the whole tile would be out for a moment (admit.js). */
  function ready() {
    if (!bits && W.scene?.traverse) { bits = new InstancedMesh(new BoxGeometry(1, 1, 1), wear(new MeshLambertMaterial()), SLOTS * BITS); for (let i = 0; i < bits.count; i++) { bits.setMatrixAt(i, none); bits.setColorAt(i, tint); } bits.frustumCulled = false; bits.receiveShadow = true; bits.name = "breach bits"; bits.onAfterRender = () => { if (!list.length) bits.visible = false; }; W.scene.add(bits); } // (drawn once, empty: its program is there when the first wall breaks)
    W.scene?.traverse?.((o) => { if (!walled(o) || !o.geometry.index?.count || !o.parent) return; const m = o.material.find(isWall); if (m.userData.breach || seen.has(m)) return; seen.add(m);
      const g = new BufferGeometry(); for (const k in o.geometry.attributes) g.setAttribute(k, o.geometry.attributes[k]); g.setIndex(o.geometry.index); const r = o.geometry.groups.find((q) => o.material[q.materialIndex] === m); if (!r) return seen.delete(m); g.setDrawRange(r.start, 3); g.boundingSphere = o.geometry.boundingSphere;
      const p = o.isInstancedMesh ? new InstancedMesh(g, holed(m), 1) : new Mesh(g, holed(m)); if (o.isInstancedMesh) p.instanceMatrix = o.instanceMatrix; p.castShadow = false; p.receiveShadow = o.receiveShadow; p.frustumCulled = false; p.layers.mask = o.layers.mask; p.onAfterRender = () => { p.userData.drawn = true; }; o.add(p); probes.push([p, 0]); });
  }
  const seen = new WeakSet(), probes = [];
  function wearHoles(H, on) {
    const at = v3.fromArray(scene(H, H.c, 0, H.z)).clone(); if (!on) { for (const o of H.on || []) if (!list.some((K) => K !== H && K.on?.includes(o))) o.userData.was = null, o.material = o.material.map((m) => m.userData.breach || m); return; }
    H.on = []; W.scene.traverse?.((o) => { if (!walled(o)) return; const b = o.geometry.boundingSphere; if (!b) return; o.updateWorldMatrix(true, false); const c = b.center.clone(); if (o.isInstancedMesh) { const I = o.instanceMatrix.array; c.x += I[12]; c.y += I[13]; c.z += I[14]; } if (c.applyMatrix4(o.matrixWorld).distanceTo(at) > b.radius + 4 || b.radius > 900) return; H.on.push(o); if (o.material.some((m) => m.userData.breach)) return; o.userData.was = [o.geometry, o.material]; o.material = o.material.map((m) => (isWall(m) ? holed(m) : m)); }); // (was: admit.js draws it whole until the other can be drawn)
  }
  const slot = (H, on) => { U.brAt.value[H.slot].set(...scene(H, H.c, 0, H.z), on ? H.hw : 0); U.brTo.value[H.slot].set(H.n[0], -H.n[1], H.hh, H.foot ? -H.seed : H.seed); };

  // --- a blow ---------------------------------------------------------------------------------------------------------
  /** How deep a room fits into the house behind the wall. */
  function space(H, ring) {
    const inside = (x, y) => { let c = false; for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) if (ring[i + 1] > y !== ring[j + 1] > y && x < ((ring[j] - ring[i]) * (y - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]) c = !c; return c; };
    const fits = (t, d) => { const p = scene(H, t, -d, 0); return inside(p[0], -p[2]); }, lo = H.z - H.hh, z0 = lo < 0.5 ? 0 : Math.floor(lo / STOREY) * STOREY;
    for (const side of [0.8, 0]) { const t0 = Math.max(0.15, H.c - H.hw - side), t1 = Math.min(H.L - 0.15, H.c + H.hw + side); let depth = 0; for (let d = 0.25; d <= D.deep + 0.21; d += 0.25) { if (![t0, (t0 + t1) / 2, t1].every((t) => fits(t, d))) break; depth = d - 0.2; } if (depth >= 0.6) return { t0, t1, z0, z1: Math.min(H.h - 0.05, Math.max(z0 + 2.8, Math.ceil((H.z + H.hh + 0.1) / STOREY) * STOREY - 0.2)), depth }; }
    return null;
  }
  function fixed(H) {
    for (const h of H.fixed || []) E.drop(h); H.fixed = []; const { t0, t1, z0, z1, depth } = H.R, rot = q4.setFromAxisAngle(v3.set(0, 1, 0), H.yaw).toArray(), add = (L, h, d, t, n, z) => { const s = [L / 2, h / 2, d / 2]; H.fixed.push(E.fix(E.shape(`room ${s.map((v) => v.toFixed(2))} ${H.yaw.toFixed(3)}`, [{ box: s, q: rot }]), scene(H, t, n, z))); }, m = (t0 + t1) / 2, h = z1 - z0;
    add(t1 - t0 + 0.6, h, 0.3, m, -depth - 0.15, z0 + h / 2); for (const t of [t0 - 0.15, t1 + 0.15]) add(0.3, h, depth, t, -depth / 2 - 0.1, z0 + h / 2); if (z0) add(t1 - t0 + 0.6, 0.3, depth, m, -depth / 2 - 0.05, z0 - 0.15);
    const lo = H.z - H.hh * 0.9; if (lo - z0 > 0.3) add(2 * H.hw, lo - z0, H.wall.t, H.c, -H.wall.t / 2, (z0 + lo) / 2); // (the sill)
  }
  /** A blow of J from p = [x, y, z above the sea] along dir on the first wall within r m: → {kind: "wall", state: "hole" | "larger" | "cracked" | "kept", p, n, w, h, id} or null: no wall there. */
  function strike({ p, dir, J, r, share = 1 }) {
    const L0 = dir && Math.hypot(dir[0], dir[1]); if (!(L0 > 0.1) || !(J > 0) || !W.block.house) return null;
    const n = Math.ceil(r / 0.1); let hit = null, thru = null, x, y, z; for (let i = 0; i <= n && !hit; i++) { const k = i * 0.1; x = p[0] + dir[0] * k; y = p[1] + dir[1] * k; z = p[2] + dir[2] * k; if (W.block.roof(x, y, 0.05) <= z) continue; const o = open(x, y, 0.05, z - W.surface(x, y), 0); if (!o) hit = W.block.house(x, y, 0.6); else thru ||= [o.H.hit, x, y, z]; }
    if (!hit && thru) [hit, x, y, z] = thru; if (!hit) return null; // (through the hole that is there: it grows)
    if (hit.nx * dir[0] + hit.ny * dir[1] > -0.05 * L0) return null; // (from inside, or along it)
    const a = [...hit.a], Lw = Math.hypot(hit.b[0] - a[0], hit.b[1] - a[1]); let t = [(hit.b[0] - a[0]) / Lw, (hit.b[1] - a[1]) / Lw]; if (t[0] * hit.ny - t[1] * hit.nx > 0) { a[0] = hit.b[0]; a[1] = hit.b[1]; t = [-t[0], -t[1]]; } // (seen from outside it runs to the right: along × up = out)
    const at = (x - a[0]) * t[0] + (y - a[1]) * t[1], g = W.ground?.(x, y) ?? W.surface(x, y), id = `${hit.k}|${a.map((v) => v.toFixed(1))}`, say = (state, H) => ({ kind: "wall", id, state, p: [a[0] + t[0] * at, a[1] + t[1] * at, z], n: [hit.nx, hit.ny], w: H ? 2 * H.hw : 0, h: H ? 2 * H.hh : 0 });
    const look = paintOf(hit.own || hit.ring, hit.tags, hit.h); if (!W.kept || W.kept.knows?.(x, y) === false || W.kept(x, y) || W.kept(a[0] + (t[0] * Lw) / 2, a[1] + (t[1] * Lw) / 2) || hit.src === FRONT || hit.src < 0 || look.glass) return say("kept");
    let A = 0; for (let i = 0, j = hit.ring.length - 2; i < hit.ring.length; j = i, i += 2) A += (hit.ring[j] * hit.ring[i + 1] - hit.ring[i] * hit.ring[j + 1]) / 2;
    const wall = wallOf(D, brick, hit.h, Math.abs(A)), was = list.find((H) => H.wid === id && Math.abs(at - H.c) < H.hw + 1.5 && Math.abs(z - g - H.z) < H.hh + 1.5), size = holeOf(D, wall, J * share, at, z - g, Lw, hit.h, was); const F = { a, t, n: [hit.nx, hit.ny], g, L: Lw, h: hit.h, low: W.surface(x, y) - g + 0.02 }, crack = () => { const q = Math.sqrt((J * share) / wall.e); if (q > 0.12) { if (only.length > 7) away(only.shift().m); only.push({ m: cracks(F, () => [at, z - g], Math.min(2.5, Math.max(0.35, 1.3 * q)), Math.round(at * 10 + z * 10)), t: 0 }); } return say("cracked"); }; if (!size) return crack();
    let H = was; if (!H) { const s = [...Array(SLOTS).keys()].find((k) => !list.some((K) => K.slot === k)); if (s == null) return crack(); H = { id: ++ids, wid: id, hit, slot: s, a, t, n: [hit.nx, hit.ny], L: Lw, h: hit.h, g, wall, paint: look.paint, seed: 0, bits: [], tau: 0, tauO: 0, split: 0, yaw: Math.atan2(hit.nx, -hit.ny), old: null }; }
    const before = was ? { c: H.c, z: H.z, hw: H.hw, hh: H.hh, seed: H.seed, R: H.R } : null; Object.assign(H, size, { old: before, seed: 0.01 + hash(at, z, H.id) }); const R = space(H, hit.ring); if (!R) { if (before) Object.assign(H, before); return say("cracked"); } H.R = R; const G1 = [-1, 0, 1].map((k) => { const q = scene(H, H.c + k * H.hw, 0, 0); return W.surface(q[0], -q[2]) - g; }); H.foot = !R.z0 && H.z + JAMB * H.hh < 1; H.low = Math.min(...G1); // (g: where the house is drawn from; its ground may lie lower)
    const free = D.most - list.reduce((s, K) => s + K.bits.length, 0) - 12 * (SLOTS - list.length - (was ? 0 : 1)), C = free < 6 ? [] : cells(H, D.piece, Math.min(D.each, free)); if (!was && !C.length) return crack(); if (!was) list.push(H);
    slot(H, true); wearHoles(H, true); away(H.room); W.scene.add((H.room = room(H))); fixed(H); const c = scene(H, H.c, 0, 0), e = H.hw + H.R.depth + 1; rewall(c[0] - e, c[2] - e, c[0] + e, c[2] + e);
    const kg = (q) => Math.max(1, 1800 * wall.t * q), rot = q4.setFromAxisAngle(v3.set(0, 1, 0), H.yaw).toArray(), speed = Math.min(D.fast, Math.sqrt((D.fly * J * share) / (wall.t * 1800 * 3.2 * H.hw * H.hh))), u = [dir[0] / L0, dir[1] / L0];
    for (const [i, q] of C.entries()) {
      const poly = q.q.map(([a1, b1]) => [a1 - q.t, b1 - q.z]), w = poly.reduce((m, v) => [Math.max(m[0], Math.abs(v[0])), Math.max(m[1], Math.abs(v[1]))], [0.04, 0.04]).map((v) => Math.max(0.05, Math.round(v * 0.7 * 20) / 20)), o = { i, H, poly, z: q.z, p: scene(H, q.t, -wall.t / 2, q.z), rot, mark: null };
      const b = put(o, api, `bit ${w} ${wall.t}`, [{ box: [w[0], w[1], wall.t / 2] }], kg(4 * w[0] * w[1]), Math.min(0.35, Math.max(...w))); if (!b) continue; o.b = b; b.half = [w[0], w[1], wall.t / 2]; b.of = `hole ${H.id}`; b.aside = () => H.held; b.ready = () => !H.held; H.bits.push(o);
      const s = speed * (1 - 0.6 * q.k) * (0.7 + 0.6 * hash(q.t, q.z, 1)), back = q.k > 0.75 && hash(q.t, q.z, 2) < 0.3, j = (hash(q.t, q.z, 3) - 0.5) * 0.7, V = back ? [H.n[0] * 1.6 + H.t[0] * j, H.n[1] * 1.6 + H.t[1] * j, 0.3] : [u[0] * s + H.t[0] * j * s, u[1] * s + H.t[1] * j * s, (dir[2] / L0) * s + 0.15 * s];
      E.place(b.h, o.p, rot, [V[0], V[2], -V[1]], [0, 1, 2].map((n1) => (hash(q.t, q.z, 4 + n1) - 0.5) * s), true); // (some of the edge falls outward)
    }
    away(H.mesh); W.scene.add((H.mesh = pieces(H))); strew(H, was ? 40 : Math.round(70 + 25 * H.hw * H.hh)); away(H.cracks); F.low = H.low + 0.02; H.cracks = cracks(F, (a1) => { const v = Math.sin(a1), u = Math.cos(a1), k = edge(Math.atan2(v, u), H.seed) / far(u, v), y = k * v; return [H.c + (H.foot && y < JAMB ? (u > 0 ? jamb(H, 1) : -jamb(H, -1)) : k * u) * H.hw, H.z + (H.foot ? Math.max(JAMB, y) : y) * H.hh]; }, 0.5 + 0.35 * Math.max(H.hw, H.hh), H.id); return say(was ? "larger" : "hole", H);
  }
  function close(H) { list.splice(list.indexOf(H), 1); slot(H, false); wearHoles(H, false); away(H.room); away(H.mesh); away(H.cracks); sweep(H); for (const h of H.fixed) E.drop(h); const c = scene(H, H.c, 0, 0), e = H.hw + H.R.depth + 1; rewall(c[0] - e, c[2] - e, c[0] + e, c[2] + e); }
  const api = {
    list, rooms, floor: (x, y) => { const s = shops(); return s?.ways.length ? s.floor(x, y) : null; }, open, ray, held, strike, probes, /** From where to where (m in the scene) is a cell of the walls' bodies there open for a hole or its room? null: not at all. (Half a cell wider: they are coarser than the wall.) */
    gap(x, y) { let q = null; for (const H of list) { const [t, n] = local(H, x, y); if (!(n < 0.4 && n > -H.R.depth - 0.1 && (n > -0.4 ? Math.abs(t - H.c) < H.hw + 0.4 : t > H.R.t0 - 0.2 && t < H.R.t1 + 0.2))) continue; const wall = n > -0.4, lo = H.foot || !(wall ? 1 : H.R.z0) ? -Infinity : H.g + (wall ? H.z - H.hh : H.R.z0) - 0.1, hi = H.g + (wall ? H.z + H.hh : H.R.z1) + 0.1; q = q ? [Math.min(q[0], lo), Math.max(q[1], hi)] : [lo, hi]; } return q || shops()?.gap(x, y) || null; },
    /** What the bodies ask of what they are pieces of (street.js put src). */
    body: (q) => (q.mark = new Group()), take() {}, give(q) { q.mark = null; q.home = true; E.hold(q.b.h, true); }, gone: (q, moved) => q.home && !moved, let(q) { q.home = q.off = true; }, rows: () => list.flatMap((H) => H.bits.filter((q) => !q.off).map((q) => [q, q.p[0], -q.p[2]])), stand() {},
    step(dt) {
      if ((look -= dt) < 0) { look = 2; ready(); } for (const s of [...probes]) if (s[0].userData.drawn ? ++s[1] > 3 : !s[0].parent?.parent) { if (!s[0].userData.drawn) seen.delete(s[0].material.userData.breach); s[0].removeFromParent(); s[0].instanceMatrix = null; probes.splice(probes.indexOf(s), 1); }
      if ((asked -= dt) < 0) { asked = 0.2; for (const H of list) { H.held = held(H); H.shut = !H.held && H.bits.some((q) => q.b.heap); const b = H.held && H.bits.find((q) => q.b.heap); if (b) returns.stop(b.b.heap); } } // (who came in while it closed: it opens again)
      for (const c of [...only]) { c.t += dt; run(c.m, Math.min(1, c.t / 0.15, Math.max(0, (10.5 - c.t) / 0.6))); if (c.t > 10.6) { away(c.m); only.splice(only.indexOf(c), 1); } }
      for (const H of [...list]) { let left = 0; dress(H, dt); for (const q of H.bits) { if (!q.home && !q.b.moved && !E.active(q.b.h)) q.home = true; /* (jammed where it was: it never left, or the hole stayed open) */ if (!q.home) left++; if (q.mark ? q.b.awake || q.b.heap || !q.set : !q.set) { pose(H, H.mesh, q); q.set = !q.mark || !(q.b.awake || q.b.heap); } else if (!q.mark && q.home && !q.last) { pose(H, H.mesh, q); q.last = true; } } if (!left && !H.held && !(H.tau + H.tauO > 0)) close(H); }
    },
    dispose() { for (const H of [...list]) close(H); for (const [p] of probes) p.removeFromParent(); for (const c of only) away(c.m); if (bits) { away(bits); bits.dispose(); } },
  };
  return api;
}
