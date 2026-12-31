// Animals that walk on their legs. The kit's animals are static models drawn instanced: their legs are found in the
// geometry itself (what stands on the ground: 4 feet, or a bird's 2), so any model with feet at y = 0 facing +z walks,
// no rig, no clip, no name asked. Per vertex aLeg = [pivot height, pivot z, step phase, weight 0..1] (phase < 0: head and
// neck); per instance aGait = [phase, leg swing, head down] in radians. A model with other feet (a flock, one lying) stays rigid.
import { BufferAttribute, InstancedBufferAttribute, DynamicDrawUsage } from "../../../vendor/three/three.module.js";

const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The feet of positions p (y up, 0 the ground): centres [[x, z]] of the clusters near the ground, or null when it does not stand
 *  on legs. A bird's toes reach each other: its shanks above them are asked next, closer. A muzzle or trunk down there, the foremost, or a tail's tip, the hindmost, is no foot. */
export const feetOf = (p, H, L) => feetAt(p, 0, 0.09 * H, 0.035 * L, L) || feetAt(p, 0.09 * H, 0.17 * H, 0.012 * L, L) || feetAt(p, 0.09 * H, 0.17 * H, 0.03 * L, L);
function feetAt(p, y0, y1, gap, L) {
  const f = [];
  for (let i = 0; i < p.count; i++) if (p.getY(i) >= y0 && p.getY(i) < y1) {
    const x = p.getX(i), z = p.getZ(i), hit = f.filter((c) => x > c[0] - gap && x < c[1] + gap && z > c[2] - gap && z < c[3] + gap);
    const c = hit[0] || [x, x, z, z];
    for (const h of hit.slice(1)) { f.splice(f.indexOf(h), 1); c[0] = Math.min(c[0], h[0]); c[1] = Math.max(c[1], h[1]); c[2] = Math.min(c[2], h[2]); c[3] = Math.max(c[3], h[3]); }
    c[0] = Math.min(c[0], x); c[1] = Math.max(c[1], x); c[2] = Math.min(c[2], z); c[3] = Math.max(c[3], z);
    if (!hit.length) f.push(c);
  }
  const o = f.map((c) => [(c[0] + c[1]) / 2, (c[2] + c[3]) / 2]).sort((a, b) => a[1] - b[1]);
  const pair = (a, b) => a[0] * b[0] < 0 && Math.abs(a[1] - b[1]) < 0.22 * L; // (one each side, about level)
  const ok = (q) => (q.length === 4 && pair(q[0], q[1]) && pair(q[2], q[3]) && q[2][1] - q[1][1] > 0.2 * L) || (q.length === 2 && pair(q[0], q[1]));
  return [o, o.slice(0, -1), o.slice(1)].find(ok) || null;
}
/** Geometry g with aLeg → {leg: leg length m, four, dip: how far its head can go down (rad) before it touches the ground}, or null (rigid). Once per geometry, kept on its userData. */
export function legsOf(g) {
  if (g.userData.gait !== undefined) { if (g.userData.gait) g.setAttribute("aLeg", g.userData.gait.at); return g.userData.gait; }
  if (!g.boundingBox) g.computeBoundingBox();
  const p = g.attributes.position, b = g.boundingBox, H = b.max.y - b.min.y, L = b.max.z - b.min.z, feet = feetOf(p, H, L);
  if (!feet) return (g.userData.gait = null);
  const four = feet.length === 4, z0 = (feet[0][1] + feet[1][1]) / 2, z1 = four ? (feet[2][1] + feet[3][1]) / 2 : z0;
  // the belly: the lowest of the middle, between the fore and hind legs (a bird's: over its feet)
  let belly = 0.42 * H;
  if (four) { belly = Infinity; for (let i = 0; i < p.count; i++) if (Math.abs(p.getZ(i) - (z0 + z1) / 2) < 0.12 * (z1 - z0)) belly = Math.min(belly, p.getY(i)); belly = Math.max(0.2 * H, Math.min(0.6 * H, belly)); }
  const piv = belly * (four ? 1.25 : 1.1), a = new Float32Array(p.count * 4), PH = four ? [0, 0.5, 0.25, 0.75] : [0, 0.5];
  // (a walk: hind left, fore left, hind right, fore right, a quarter of the stride apart)
  const phase = feet.map(([x], i) => PH[(i > 1 ? 2 : 0) + (x > 0 ? 0 : 1)]);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i); let k = 0, d = Infinity;
    feet.forEach((f, j) => { const e = Math.hypot(x - f[0], z - f[1]); if (e < d) { d = e; k = j; } });
    const ahead = ease(z1 + 0.08 * L, z1 + 0.16 * L, z); // (a head already down, or a trunk: the neck's too, not the forelegs'; a tail hanging behind the hind legs sways a little with them)
    const w = (1 - ease(belly * 0.72, piv, y)) * (1 - 0.8 * ease(0.06 * L, 0.11 * L, z0 - z)), n = four ? ease(z1 + 0.02 * L, z1 + 0.3 * (b.max.z - z1) + 0.02 * L, z) * Math.max(ease(belly * 0.7, belly, y), ahead) : 0;
    if (n > 0 && (w < 0.5 || ahead > 0.5)) a.set([b.min.y + belly + 0.45 * (H - belly), z1, -1, n], i * 4); else a.set([piv, feet[k][1], phase[k], w], i * 4);
  }
  let dip = 0;
  const low = (q) => { for (let i = 0; i < p.count; i++) if (a[i * 4 + 2] < 0) { const e = q * a[i * 4 + 3]; if (a[i * 4] + Math.cos(e) * (p.getY(i) - a[i * 4]) - Math.sin(e) * (p.getZ(i) - z1) < b.min.y + 0.02 * H) return true; } return false; };
  while (four && dip < 1 && !low(dip + 0.05)) dip += 0.05;
  return (g.userData.gait = { at: new BufferAttribute(a, 4), leg: piv, four, dip }), g.setAttribute("aLeg", g.userData.gait.at), g.userData.gait;
}

const HEAD = "attribute vec4 aLeg;\nattribute vec3 aGait;\nfloat gaitA() { return aLeg.z < 0.0 ? aLeg.w * (aGait.z + 0.12 * aGait.y * sin(aGait.x * 2.0)) : aLeg.w * aGait.y * sin(aGait.x + aLeg.z * 6.2832); }";
const TURN = (v) => `{ float ga = gaitA(), gc = cos(ga), gs = sin(ga); ${v} }`;
/** The shader's part (chain it into onBeforeCompile). A leg swings about its hip and lifts its foot as it comes forward. */
export function gaitPatch(s) {
  // (a graphics chip gives a corner 16 attributes, and the kit's take all but two: these pools never fade between levels, so its lodF is a constant here)
  s.vertexShader = s.vertexShader.replace("attribute vec4 lodF;", "const vec4 lodF = vec4(0.0);").replace("#include <common>", "#include <common>\n" + HEAD)
    .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\n" + TURN("objectNormal.yz = vec2(gc * objectNormal.y - gs * objectNormal.z, gs * objectNormal.y + gc * objectNormal.z);"))
    .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + TURN(`vec2 gp = transformed.yz - aLeg.xy;
transformed.yz = aLeg.xy + vec2(gc * gp.x - gs * gp.y, gs * gp.x + gc * gp.y);
if (aLeg.z >= 0.0) transformed.y += aLeg.w * aLeg.w * aLeg.x * 0.3 * aGait.y * max(0.0, -cos(aGait.x + aLeg.z * 6.2832));`));
}
const mats = new WeakMap();
/** Material m for walking models (once per material). */
export function gaitMat(m) {
  let q = mats.get(m); if (q) return q;
  const ud = m.userData; m.userData = {}; try { q = m.clone(); } finally { m.userData = ud; }
  q.userData = ud; q.onBeforeRender = m.onBeforeRender;
  q.onBeforeCompile = (s, r) => { m.onBeforeCompile(s, r); gaitPatch(s); };
  q.customProgramCacheKey = () => m.customProgramCacheKey() + "|gait";
  mats.set(m, q); return q;
}
/** Asset a ready for a pool of n: {geometry, material, G: its legs, gait: the instances' attribute}. */
export function walker(a, n) {
  const G = Array.isArray(a.material) ? null : legsOf(a.geometry); if (!G) return a;
  const gait = new InstancedBufferAttribute(new Float32Array(n * 3), 3); gait.setUsage(DynamicDrawUsage); a.geometry.setAttribute("aGait", gait);
  return { ...a, material: gaitMat(a.material), G, gait };
}
/** One step of an animal's legs: q [phase, swing, head down] at v m/s, legs `leg` m long; graze: how far down its head goes when
 *  it stands. The planted foot keeps its place: at mid stance it goes back as fast as the body goes on (swing × leg × rate = v). */
export function stepGait(q, v, leg, graze, dt) {
  const going = v > 0.05, A = going ? Math.min(0.6, 0.24 + 0.09 * v) : 0, k = Math.min(1, dt * 5);
  q[1] += (A - q[1]) * k; q[2] += ((going ? 0 : graze) - q[2]) * Math.min(1, dt * 1.5);
  if (going) q[0] = (q[0] + Math.min(20, v / (A * leg)) * dt) % (2 * Math.PI);
  return q;
}
