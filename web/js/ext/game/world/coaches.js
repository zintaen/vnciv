// Inside a railway coach, seen through its windows: seats, luggage racks, people, a row of ceiling lamps, curtains. Nothing of it is a mesh: each pane looks along the eye's ray into a
// box of the coach's own size and draws what the ray meets first, so it moves behind the glass as a real inside does. No two coaches alike (attribute `car`). Metres in the coach's frame:
// x across, y up from the rail, z along. Sizes: the shells of tools/blender/vnkit_c_road.py (train_se, metro_car); seats 2 + 2 at 0.8 m, 0.45 m high: usual sizes, no drawing of one coach.
import { BufferAttribute, BufferGeometry, InstancedBufferAttribute, MeshStandardMaterial } from "../../../vendor/three/three.module.js";
import { KIT_NIGHT } from "../assets.js";

const isGlass = (c, tint, i) => { const r = c.getX(i), b = c.getZ(i); return !tint?.getX(i) && b > r * 1.5 + 0.002 && 0.3 * r + 0.59 * c.getY(i) + 0.11 * b < 0.16; }; // (assets.js steadyWindows)
/** A coach's geometry in two, the arrays shared: [its body, its panes]. Panes: glass in the long sides from z0 to z1; what glass is left (cab, end door) stays dark in the body. */
export function parted(g, z0, z1) {
  const { position: p, color: c, tint } = g.attributes, I = g.index.array, body = [], pane = [], dark = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) if (isGlass(c, tint, i)) dark[i] = 7; // (assets.js GLOW.none)
  for (let t = 0; t < I.length; t += 3) (dark[I[t]] && [0, 1, 2].every((k) => p.getZ(I[t + k]) > z0 && p.getZ(I[t + k]) < z1) ? pane : body).push(I[t], I[t + 1], I[t + 2]);
  const make = (ix, names) => { const q = new BufferGeometry(); for (const k of names) q.setAttribute(k, g.attributes[k]); q.setIndex(ix); return q; };
  const a = make(body, Object.keys(g.attributes)); a.setAttribute("lamp", new BufferAttribute(dark, 1)); return [a, make(pane, ["position", "normal"])];
}
/** Room for n copies' numbers on the panes; carOf(mesh, i, number) sets one. */
export const numbered = (g, n) => g.setAttribute("car", new InstancedBufferAttribute(new Float32Array(n), 1));
export function carOf(m, i, k) { const a = m.geometry.attributes.car; if (a.array[i] !== k) { a.array[i] = k; a.needsUpdate = true; } }

const ROOM = `
varying vec3 vIn, vEye; flat varying float vCar; uniform float uLamps;
float h1(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
/** Where the ray meets an ellipsoid (centre c, radii r) before t: t and the place on it go over. */
bool ball(vec3 o, vec3 d, vec3 c, vec3 r, inout float t, out vec3 n) {
  vec3 a = (o - c) / r, b = d / r; float A = dot(b, b), B = dot(a, b), C = dot(a, a) - 1.0, D = B * B - A * C; if (D < 0.0) return false;
  float s = (-B - sqrt(D)) / A; if (s < 0.0 || s > t) return false; t = s; n = a + b * s; return true;
}
bool block(vec3 o, vec3 d, vec3 lo, vec3 hi, inout float t, out vec3 n) {
  vec3 a = (lo - o) / d, b = (hi - o) / d, m = min(a, b), M = max(a, b); float s = max(m.x, max(m.y, m.z)), e = min(M.x, min(M.y, M.z)); if (s > e || s < 0.0 || s > t) return false;
  t = s; n = vec3(m.x == s ? -sign(d.x) : 0.0, m.y == s ? -sign(d.y) : 0.0, m.z == s ? -sign(d.z) : 0.0); return true;
}
vec3 cloth(float k) { return k < 0.2 ? vec3(0.75, 0.74, 0.70) : k < 0.36 ? vec3(0.05, 0.07, 0.13) : k < 0.5 ? vec3(0.10, 0.22, 0.42) : k < 0.62 ? vec3(0.42, 0.06, 0.05) : k < 0.74 ? vec3(0.50, 0.36, 0.20) : k < 0.88 ? vec3(0.12, 0.13, 0.12) : vec3(0.12, 0.30, 0.18); }
/** Somebody: sits or stands, the crown of the head at top, facing f (x, z). */
void somebody(vec3 o, vec3 d, vec2 at, float top, vec2 f, float seed, inout float t, inout vec3 col) {
  vec3 n; vec2 side = abs(vec2(f.y, f.x)); vec3 wide = vec3(0.21, 0.0, 0.21) * vec3(side.x, 0.0, side.y) + vec3(0.115, 0.0, 0.115) * vec3(side.y, 0.0, side.x); vec3 c = cloth(fract(seed * 7.31));
  float nod = (fract(seed * 13.7) - 0.5) * 0.07;
  if (ball(o, d, vec3(at.x, top - 0.37, at.y), wide + vec3(0.0, 0.12, 0.0), t, n)) col = c * (0.55 + 0.45 * n.y);
  if (ball(o, d, vec3(at.x, top - 0.56, at.y), wide * 0.92 + vec3(0.0, 0.36, 0.0), t, n)) col = c * (0.5 + 0.4 * n.y);
  if (top > 2.6 && ball(o, d, vec3(at.x, top - 0.76, at.y), wide * 0.86 + vec3(0.0, 0.2, 0.0), t, n)) col = c * (0.5 + 0.4 * n.y);
  if (top > 2.6) for (float e = -1.0; e < 2.0; e += 2.0) if (ball(o, d, vec3(at.x + e * side.x * 0.085, top - 1.2, at.y + e * side.y * 0.085), vec3(0.085, 0.52, 0.085), t, n)) col = cloth(0.25 + 0.5 * fract(seed * 17.0)) * 0.4;
  if (ball(o, d, vec3(at.x, top - 0.25, at.y), vec3(0.055, 0.1, 0.055), t, n)) col = vec3(0.36, 0.22, 0.14) * 0.6;
  if (ball(o, d, vec3(at.x + f.y * nod, top - 0.12, at.y + f.x * nod), vec3(0.076, 0.12, 0.076) + 0.018 * vec3(abs(f.x), 0.0, abs(f.y)), t, n)) {
    float front = dot(n.xz, f), hair = step(front, 0.25 + 0.5 * n.y * step(fract(seed * 5.1), 0.5)) + step(0.5, n.y); col = (hair > 0.5 ? (fract(seed * 3.7) < 0.14 ? vec3(0.30) : vec3(0.022, 0.018, 0.016)) : vec3(0.50, 0.31, 0.21)) * (0.6 + 0.4 * n.y); }
}
vec3 curtain(float u, float k) { return mix(vec3(0.34, 0.46, 0.60), vec3(0.62, 0.55, 0.42), step(0.5, k)) * (0.72 + 0.28 * sin(u * 34.0 + 3.0 * sin(u * 5.0))); }
/** How much of a window's half is behind its curtain (0 to 1), window i of side s. */
float drawn(float i, float s) { float k = h1(vec3(i, s * 7.0 + 3.0, vCar + 1.0)); return k < 0.16 ? 1.02 : k < 0.3 ? 0.62 : 0.14 + 0.12 * k; }
vec3 inside(vec3 o, vec3 d) {
  d += vec3(1e-5); const vec3 WALL = vec3(0.70, 0.68, 0.61); vec3 col, n; float tt;
  vec3 lo = vec3(-HALF, 1.16, -8.4), hi = vec3(HALF, 3.28, 8.4); if (abs(o.z) > 8.4) { float s = sign(o.z); lo.z = min(s * 8.4, s * 9.6); hi.z = max(s * 8.4, s * 9.6); } o.x = clamp(o.x, lo.x + 0.001, hi.x - 0.001);
  vec3 far = (mix(lo, hi, step(0.0, d)) - o) / d; float t = min(far.x, min(far.y, far.z)); vec3 q = o + d * t;
  float i = floor((q.z + 8.0) / 1.6), u = (q.z + 7.2 - 1.6 * i) / 0.525, lampy = 0.0;
  if (t == far.y) { if (d.y < 0.0) col = vec3(0.10, 0.12, 0.14); else { float on = LAMPS(q); lampy = on; col = mix(WALL * 0.8, vec3(2.6), on); } }
  else if (t == far.z) { col = abs(q.x) < 0.4 && q.y < 3.1 ? vec3(0.32, 0.36, 0.40) : WALL * 0.75; if (abs(q.x) < 0.22 && q.y > 2.3 && q.y < 2.9) col = vec3(0.03); }
  else { col = WALL * mix(0.6, 1.0, smoothstep(1.2, 2.9, q.y));
#ifdef METRO
    if (q.y > 1.94 && q.y < 2.9) col = vec3(0.025, 0.03, 0.04);
#else
    if (abs(q.z) > 8.4) { float v = abs(abs(q.z) - 8.95); if (v < 0.4) col = v < 0.225 && q.y > 2.27 && q.y < 2.83 ? vec3(0.02, 0.025, 0.035) : vec3(0.20, 0.23, 0.25) * (abs(v - 0.31) < 0.02 && q.y < 2.5 ? 2.4 : 1.0); } // (the door across the vestibule)
    if (abs(q.z) < 8.0 && abs(u) < 1.0 && q.y > 2.0 && q.y < 2.7) col = abs(u) > 1.0 - drawn(i, sign(q.x)) ? curtain(u, fract(vCar * 0.37)) : vec3(0.02, 0.025, 0.035);
#endif
  }
  if (abs(o.z) < 8.4) {
    vec3 a = o, b = o + d * t; float r0 = floor(min(a.z, b.z) / PITCH - 0.5), r1 = min(r0 + 11.0, floor(max(a.z, b.z) / PITCH + 1.0)); if (d.z < 0.0) { r1 = floor(max(a.z, b.z) / PITCH + 1.0); r0 = max(r0, r1 - 11.0); }
#ifndef METRO
    for (float s = -1.0; s < 2.0; s += 2.0) { // the rack along either side and what lies on it
      float k = (2.86 - o.y) / d.y; vec3 w = o + d * k; if (k > 0.0 && k < t && w.x * s > 0.86 && abs(w.z) < 8.2 && (fract(w.x * 18.0) < 0.45 || fract(w.z / 0.8) < 0.05)) { t = k; col = vec3(0.30, 0.31, 0.32) * (d.y > 0.0 ? 0.45 : 1.0); }
      if (block(o, d, vec3(s > 0.0 ? 0.84 : -0.88, 2.84, -8.2), vec3(s > 0.0 ? 0.88 : -0.84, 2.90, 8.2), t, n)) col = vec3(0.55, 0.56, 0.57);
    }
#endif
    for (float r = r0; r <= r1; r += 1.0) {
      float z = (r + 0.5) * PITCH; if (abs(z) > 7.9) continue;
#ifdef METRO
      for (float s = -1.0; s < 2.0; s += 2.0) { float k = h1(vec3(r, s, vCar)); if (k < 0.62) somebody(o, d, vec2(s * 1.16, z), 2.40 + 0.09 * fract(k * 31.0), vec2(-s, 0.0), k, t, col); }
      { float k = h1(vec3(r, 5.0, vCar)); if (k < 0.22) somebody(o, d, vec2(k * 4.0 - 0.45, z), 2.74 + 0.16 * fract(k * 57.0), fract(k * 91.0) < 0.5 ? vec2(1.0, 0.0) : vec2(-1.0, 0.0), k, t, col); }
      if (mod(r, 4.0) < 0.5) for (float s = -1.0; s < 2.0; s += 2.0) if (block(o, d, vec3(s * 0.75 - 0.017, 1.16, z - 0.017), vec3(s * 0.75 + 0.017, 3.28, z + 0.017), t, n)) col = vec3(0.62, 0.64, 0.66) * (0.6 + 0.4 * abs(n.x));
#else
      vec3 seat = fract(vCar * 0.61) < 0.5 ? vec3(0.05, 0.10, 0.24) : vec3(0.28, 0.05, 0.05);
      for (float s = -1.0; s < 2.0; s += 2.0) {
        if (block(o, d, vec3(s > 0.0 ? 0.30 : -1.30, 1.5, z - 0.06), vec3(s > 0.0 ? 1.30 : -0.30, 2.26, z + 0.06), t, n)) { vec3 w = o + d * t; float two = abs(abs(w.x) - 0.8); col = (w.y > 2.06 && two > 0.05 && two < 0.44 ? vec3(0.66, 0.66, 0.63) : seat) * (two < 0.015 ? 0.4 : 1.0) * (0.62 + 0.38 * n.y + 0.12 * abs(n.x)); }
        float bag = h1(vec3(r, s + 9.0, vCar)); if (bag < 0.6 && block(o, d, vec3(s > 0.0 ? 0.93 : -1.28, 2.87, z - 0.12 - 0.2 * bag), vec3(s > 0.0 ? 1.28 : -0.93, 2.98 + 0.3 * bag, z + 0.14 + 0.22 * bag), t, n)) col = cloth(fract(bag * 23.0)) * (0.55 + 0.35 * n.y);
        for (float e = 0.0; e < 2.0; e += 1.0) { float k = h1(vec3(r, s * (2.0 + e), vCar)); if (k < 0.58) somebody(o, d, vec2(s * (e < 0.5 ? 0.55 : 1.05), z + 0.2), 2.34 + 0.12 * fract(k * 31.0) - (fract(k * 77.0) < 0.12 ? 0.2 : 0.0), vec2(0.0, 1.0), k, t, col); }
      }
      { float k = h1(vec3(r, 6.0, vCar)); if (k < 0.05) somebody(o, d, vec2(0.0, z), 2.76, vec2(0.0, k < 0.025 ? 1.0 : -1.0), k * 9.0, t, col); }
#endif
    }
  }
#ifndef METRO
  { float j = floor((o.z + 8.0) / 1.6), v = (o.z + 7.2 - 1.6 * j) / 0.525; if (abs(o.z) < 8.0 && abs(v) > 1.0 - drawn(j, sign(o.x))) return curtain(v, fract(vCar * 0.37)) * 0.8; }
#endif
  if (abs(o.z) > 8.4) col *= 0.55;
  return col * (lampy > 0.0 ? 1.0 : 0.62 + 0.38 * smoothstep(1.3, 2.9, (o + d * t).y));
}`;

const mats = new Map();
/** The panes' material, kind "coach" | "metro". By night its lamps light it, by day it is a dim room behind the glass. */
export function paneMat(kind) {
  if (mats.has(kind)) return mats.get(kind);
  const metro = kind === "metro", m = new MeshStandardMaterial({ color: 0x06080a, roughness: 0.12, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uLamps = KIT_NIGHT.uLamps;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float car; varying vec3 vIn, vEye; flat varying float vCar;").replace("#include <begin_vertex>", `#include <begin_vertex>
vIn = position; vCar = car;
{ mat4 wm = modelMatrix;
#ifdef USE_INSTANCING
wm = wm * instanceMatrix;
#endif
vEye = transpose(mat3(wm)) * (cameraPosition - wm[3].xyz); }`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\n${metro ? "#define METRO\n#define HALF 1.42\n#define PITCH 0.5\n#define LAMPS(q) step(abs(abs(q.x) - 0.7), 0.06)" : "#define HALF 1.34\n#define PITCH 0.8\n#define LAMPS(q) (step(abs(q.x), 0.09) * step(abs(fract(q.z / 1.6) - 0.5), 0.36))"}\n${ROOM}`)
      .replace("#include <emissivemap_fragment>", `{ vec3 f = fwidth(vIn); float big = smoothstep(0.03, 0.16, max(f.x, max(f.y, f.z))); // (a picture's dot wider than a head: the whole's mean, else it glitters)
  vec3 c = big < 1.0 ? inside(vIn, normalize(vIn - vEye)) : vec3(0.0); totalEmissiveRadiance = mix(c, vec3(0.33, 0.32, 0.29), big) * vec3(1.0, 0.92, 0.78) * mix(0.16, 1.0, uLamps); }`);
  };
  m.customProgramCacheKey = () => `pane-${kind}`; mats.set(kind, m); return m;
}
