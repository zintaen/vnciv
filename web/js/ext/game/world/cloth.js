// Loose things in the wind: clothes, hair and hat straps on people (each figure's own air flow: the wind less its own
// speed, on a damped spring, so they trail, swing on in a stop and swing out in a turn) and cloth on the houses (awnings'
// valances, laundry). One wind for all: assets.js WIND, set here from the live weather (setWind).
// A garment only ever leaves the body: a vertex moves along its own way out of the limb it hangs on, or round it, never in.
import { BufferAttribute, Matrix4, Vector3 } from "../../../vendor/three/three.module.js";
import { WIND } from "../assets.js";

export const CALM_KMH = 9; // (no fresh weather: a light breeze, as on most days)
const STREET = 0.6; // (among houses at a person's height the wind is weaker than the model's at 10 m)
let base = CALM_KMH / 3.6;
/** The wind from the weather's value {ws km/h, wd ° it comes from} (core/clock.js freshWeather), or null: a light breeze. */
export function setWind(wx) {
  base = Math.min(40, Math.max(0, (wx?.ws ?? CALM_KMH) / 3.6));
  const a = ((wx?.wd ?? 45) * Math.PI) / 180;
  WIND.uWindDir.value.set(-Math.sin(a), Math.cos(a)); // (scene x east, z south; where it blows to)
}
/** m/s (10 m) at time t (s): gusts of a few seconds to a minute. */
export const windAt = (t) => base * (1 + 0.22 * Math.sin(t * 0.31) + 0.16 * Math.sin(t * 0.83 + 1.3) + 0.08 * Math.sin(t * 2.1 + 0.4));
/** Each frame, before anything reads the wind (world.js draw). uWindStrength: 1 at a fresh breeze (9 m/s), 2 in a gale. */
export function blow(t) { WIND.uWindTime.value = t; const v = windAt(t); WIND.uWindStrength.value = Math.min(2, Math.max(0.06, v / 9)); WIND.street = v * STREET; }

// --- how far each vertex can go -------------------------------------------------------------------------------------
const AMP = { hem: 0.075, skirt: 0.11, sleeve: 0.03, leg: 0.035, hair: 0.15, chest: 0.008 }; // metres in a strong flow at the free edge
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a || 1))); return t * t * (3 - 2 * t); };
/** g's `sway` attribute (xyz: the way out of the body × metres it can go; 0 what is fast) from its rest pose. joints: name →
 *  [x, y, z]; names: the skin index's bone names. Tags (chars.js prep): mat 2 cloth, 3 hair; tint 2 the trousers' paint. */
export function swayAttr(g, joints, names) {
  if (g.attributes.sway) return g;
  const p = g.attributes.position, n = p.count, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, mat = g.attributes.mat, tint = g.attributes.tint, out = new Float32Array(n * 3);
  if (!si || !sw || !mat || !joints.head || !joints.hips) return g;
  const chain = {}; // name → [from, to, kind] the limb's axis
  for (const s of ["L", "R"]) {
    chain[`upperarm_${s}`] = chain[`forearm_${s}`] = chain[`hand_${s}`] = { a: joints[`upperarm_${s}`], b: joints[`hand_${s}`], k: "sleeve", s, len: 0.2 };
    chain[`thigh_${s}`] = chain[`shin_${s}`] = chain[`foot_${s}`] = { a: joints[`thigh_${s}`], b: joints[`foot_${s}`], k: "leg", s, len: 0.32 };
  }
  const main = (i) => { let b = 0, w = -1; for (let k = 0; k < 4; k++) { const v = sw.getComponent(i, k); if (v > w) { w = v; b = si.getComponent(i, k); } } return names[b] || ""; };
  const along = (c, i) => { const d = [0, 1, 2].map((k) => c.b[k] - c.a[k]), L2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1; return ((p.getX(i) - c.a[0]) * d[0] + (p.getY(i) - c.a[1]) * d[1] + (p.getZ(i) - c.a[2]) * d[2]) / L2; };
  const bone = new Array(n), end = {}, hemY = {}; // the free edges: how far down its limb each garment reaches
  for (let i = 0; i < n; i++) {
    if (mat.getX(i) !== 2) { bone[i] = mat.getX(i) === 3 ? "hair" : ""; continue; }
    const b = (bone[i] = main(i)), c = chain[b];
    if (c) { const key = c.k + c.s, t = along(c, i); if (t < 1.06) end[key] = Math.max(end[key] ?? 0, t); }
    else { const k = /^flap/.test(b) ? b[5] : tint?.getX(i) === 2 ? "low" : "top"; hemY[k] = Math.min(hemY[k] ?? 9, p.getY(i)); }
  }
  const H = joints.head, hip = joints.hips;
  for (let i = 0; i < n; i++) {
    const b = bone[i]; if (!b) continue;
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), c = chain[b]; let o, w;
    if (b === "hair") { w = AMP.hair * ss(H[1] + 0.05, H[1] - 0.3, y); o = [x * 0.6, 0, z - H[2]]; if (o[2] < 0.05 && w) o[2] -= 0.04; }
    else if (c) {
      const t = along(c, i), e = end[c.k + c.s] ?? 1, L = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1], c.b[2] - c.a[2]);
      w = AMP[c.k] * ss(e - c.len / L, e, Math.min(t, e)); if (t > 1.06) w = 0;
      o = [x - c.a[0] - (c.b[0] - c.a[0]) * t, y - c.a[1] - (c.b[1] - c.a[1]) * t, z - c.a[2] - (c.b[2] - c.a[2]) * t];
    } else {
      const flap = /^flap/.test(b), low = !flap && tint?.getX(i) === 2, h = flap ? hemY[b[5]] : low ? hemY.low : hemY.top;
      w = low ? 0 : flap ? AMP.skirt * ss(hip[1] - 0.14, Math.min(h, hip[1] - 0.34), y) /* (lifts from the hem: still on belly and hips) */ : AMP.hem * ss(h + 0.34, h, y) * (h < hip[1] + 0.12 ? 1 : 0.3) + (y > hip[1] + 0.3 ? AMP.chest : 0);
      o = [x - hip[0], 0, z - hip[2]];
    }
    const l = Math.hypot(...o); if (l < 1e-4 || w < 5e-4) continue;
    out[i * 3] = (o[0] / l) * w; out[i * 3 + 1] = (o[1] / l) * w; out[i * 3 + 2] = (o[2] / l) * w;
  }
  g.setAttribute("sway", new BufferAttribute(out, 3));
  return g;
}
/** A hat's hanging parts (chin strap, ribbon) as `sway`: everything below y0 (m, the hat's own frame), the more the lower. */
export function strapAttr(g, bone, y0, amp = 0.03) {
  if (g.attributes.sway) return g;
  const p = g.attributes.position, n = p.count, out = new Float32Array(n * 3), si = new Uint8Array(n * 4), sw = new Float32Array(n * 4); let lo = 9;
  for (let i = 0; i < n; i++) lo = Math.min(lo, p.getY(i));
  for (let i = 0; i < n; i++) { si[i * 4] = bone; sw[i * 4] = 1; const w = amp * ss(y0, lo, p.getY(i)), l = Math.hypot(p.getX(i), p.getZ(i)) || 1; out[i * 3] = (p.getX(i) / l) * w; out[i * 3 + 2] = (p.getZ(i) / l) * w; }
  g.setAttribute("skinIndex", new BufferAttribute(si, 4)); g.setAttribute("skinWeight", new BufferAttribute(sw, 4)); g.setAttribute("sway", new BufferAttribute(out, 3));
  return g;
}

// --- the figure's own air flow --------------------------------------------------------------------------------------
/** A figure's flow {f: m/s past it in its own frame (+x its left, +z ahead), v, ph: the ripple's phase}. */
export const AMP_MAX = 1.6; // (a vertex goes at most this × its `sway`)
export const newFlow = () => ({ f: [0, 0, 0], v: [0, 0, 0], ph: 0 });
/** One step to the flow `to` (its frame): a damped spring, so cloth lags, swings on and settles. Pure. */
export function stepFlow(q, to, dt) {
  const n = Math.max(1, Math.ceil(dt / 0.02)), h = Math.min(dt, 0.1) / n;
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { q.v[k] += (70 * (to[k] - q.f[k]) - 7.5 * q.v[k]) * h; q.f[k] += q.v[k] * h; }
  const s = Math.hypot(...q.f); q.ph = (q.ph + Math.min(dt, 0.1) * (1.6 + Math.min(16, s * 1.5))) % (Math.PI * 2);
  return q;
}
/** Where a vertex with `sway` s goes in flow f (the shader's formula, for the tests): [dx, dy, dz]. */
export function lift(s, f, ph, pos = [0, 0, 0]) {
  const w = Math.hypot(...s), v = Math.hypot(...f); if (w < 1e-4 || v < 0.02) return [0, 0, 0];
  const o = s.map((c) => c / w), d = f.map((c) => c / v), k = (v * v) / (v * v + 30), a = o[0] * d[0] + o[1] * d[1] + o[2] * d[2], r = pos[0] * 23 + pos[1] * 17 + pos[2] * 19;
  const out = Math.max(0, a) * k * (0.8 + 0.2 * Math.sin(ph + r)) + (k * (0.3 + 0.35 * (1 - Math.abs(a)))) * (0.5 + 0.5 * Math.sin(2 * ph - r * 1.4)) * (a < -0.3 ? 0.25 : 1), side = 0.45 * k;
  return o.map((c, i) => w * (c * out + (d[i] - c * a) * side));
}
const SWAY = `#ifdef USE_SKINNING
{ float w = length(sway); int e = textureSize(boneTexture, 0).x - 1; vec4 fl = texelFetch(boneTexture, ivec2(e, e), 0); float v = length(fl.xyz);
if (w > 1e-4 && v > 0.02) { vec3 o = sway / w, d = fl.xyz / v; float k = v * v / (v * v + 30.0), a = dot(o, d), r = dot(position, vec3(23.0, 17.0, 19.0));
float outw = max(0.0, a) * k * (0.8 + 0.2 * sin(fl.w + r)) + k * (0.3 + 0.35 * (1.0 - abs(a))) * (0.5 + 0.5 * sin(2.0 * fl.w - r * 1.4)) * (a < -0.3 ? 0.25 : 1.0);
transformed += w * (o * outw + (d - o * a) * 0.45 * k); } }
#endif`;
/** Add the sway to a skinned character material's shader (a mesh without the attribute, or not skinned, is as before). */
export function swayPatch(s) {
  if (!s.vertexShader.includes("#include <skinning_vertex>")) return;
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n#ifdef USE_SKINNING\nattribute vec3 sway;\n#endif").replace("#include <begin_vertex>", `#include <begin_vertex>\n${SWAY}`);
}
/** The skeleton's rest joints: name → [x, y, z] in the bind pose, and the names by skin index. */
export function restJoints(sk) {
  const at = {}, m = new Matrix4(), v = new Vector3(); sk.bones.forEach((b, i) => { v.setFromMatrixPosition(m.copy(sk.boneInverses[i]).invert()); at[b.name] ??= v.toArray(); });
  return { at, names: sk.bones.map((b) => b.name) };
}
/** Write flow q into skeleton sk's bone texture (its last texel, free: 41 bones fill 164 of 256): each figure has its own there,
 *  while the materials are shared and three.js uploads a shared one's uniforms once. */
export function writeFlow(sk, q) {
  if (!sk.boneTexture) sk.computeBoneTexture();
  const a = sk.boneMatrices, n = a.length; if (n < sk.bones.length * 16 + 4) return false;
  a[n - 4] = q.f[0]; a[n - 3] = q.f[1]; a[n - 2] = q.f[2]; a[n - 1] = q.ph; return true;
}

// --- cloth on the houses (instanced) --------------------------------------------------------------------------------
/** Make an instanced mesh's cloth move: `free(x, y, z)` → 0 fast … 1 a free edge (geometry's frame), amp m. */
export function hangCloth(mesh, free, amp) {
  const g = mesh.geometry, p = g.attributes.position, w = new Float32Array(p.count); for (let i = 0; i < p.count; i++) w[i] = free(p.getX(i), p.getY(i), p.getZ(i)) * amp;
  g.setAttribute("hang", new BufferAttribute(w, 1));
  const m = mesh.material, ob = m.onBeforeCompile, ck = m.customProgramCacheKey;
  m.onBeforeCompile = (s, r) => {
    ob?.call(m, s, r); Object.assign(s.uniforms, { uWindTime: WIND.uWindTime, uWindStrength: WIND.uWindStrength, uWindDir: WIND.uWindDir });
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float hang;\nuniform float uWindTime;\nuniform float uWindStrength;\nuniform vec2 uWindDir;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
#ifdef USE_INSTANCING
{ mat3 im = mat3(modelMatrix * instanceMatrix); vec3 nx = normalize(im[2]), sc = vec3(length(im[0]), length(im[1]), length(im[2])); // (its plane faces z)
float ph = dot(instanceMatrix[3].xz, vec2(0.37, 0.23)), k = min(1.0, uWindStrength), a = dot(nx.xz, uWindDir);
float d = a * k * (0.75 + 0.25 * sin(uWindTime * 1.3 + ph)) + 0.45 * k * sin(uWindTime * (3.0 + 3.0 * k) + ph * 5.0 + position.x * sc.x * 3.1);
transformed.z += hang * d / max(0.05, sc.z); transformed.y += hang * abs(d) * 0.35; }
#endif`);
  };
  m.customProgramCacheKey = () => `${ck ? ck.call(m) : ""}|hang`;
}
