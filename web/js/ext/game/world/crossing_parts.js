// A level crossing out of its models (pack "railway", tools/blender/vnkit_d_rail.py): the plan's list (world/crossings.js) in, every
// part at its place out. armsOf() and partsOf() are pure; drawCrossings() makes one instanced mesh a model, near and far levels by
// assets.js spread(). Used by systems/crossings.js (moving, lamps lit) and by a street tile (arms up, lamps dark).
import { AdditiveBlending, Color, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, InstancedMesh, PlaneGeometry, Vector3 } from "../../../vendor/three/three.module.js";
import { getAsset, loadPack, putInstance, spread } from "../assets.js";
import { instanced, NIGHT } from "./materials.js";
import { softDot } from "./redlamps.js";

const ISLE = 0.15, SLAB_UP = 0.03; // m: an island's height; the slabs' head over the asphalt (the drawn asphalt lies a little over or under the height asked for)
/** How much higher than the ground (x, y) lies on side s: on one of its islands. */
const up = (s, x, y) => ((s.isles || []).some((q) => Math.hypot(q[0] - x, q[1] - y) < (q[2] ? 0.3 : 0.9)) ? ISLE : 0);
export const PIVOT = 1.1, UP = (80 * Math.PI) / 180; // m; rad: an open arm
const ROOT = 0.6, MID = 0.6, TIP = 0.3, HANG = 0.55, FIRST = 0.9, GAP = 0.3, PART = 3; // m: the arm's pieces, the net's rods, a gate's piece
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const at = (x = 0, y = 0, z = 0) => new Matrix4().makeTranslation(x, y, z), rot = (ax, a) => new Matrix4().makeRotationAxis(ax, a), size = (x, y = 1, z = 1) => new Matrix4().makeScale(x, y, z);
const mul = (...m) => m.reduce((a, b) => a.multiply(b), new Matrix4());
/** The frame of a part that stands at (x, y) on the map, height z, its +x along the heading h. */
const stand = (x, y, z, h) => mul(at(x, z, -y), rot(Y, h));

/** Every barrier of the plan: {c, s, x, y, z, len, h, left, a: its angle (UP open, 0 shut), kind}. The map never says which kind a barrier is, so it is assumed (crossings.json "assumed"; c.assumed). kind: "auto" (nobody mapped a guard, or half
 *  arms), "hand", or "gate": rolled across where the plan has a strip beside the road to keep it on (s.strip [x, y, heading away]). */
export function armsOf(L, ground) {
  const out = [];
  for (const c of L) for (const s of c.sides) {
    if (s.strip) { const [x, y, h] = s.strip, sx = x - s.x, sy = y - s.y; out.push({ c, s, x, y, z: ground(x, y), len: PART * Math.ceil((2 * s.hw + 0.6) / PART), h: h + Math.PI, left: sx * -Math.sin(s.h) + sy * Math.cos(s.h) > 0, a: UP, kind: "gate" }); continue; }
    for (const [x, y, len, h, left] of s.posts) out.push({ c, s, x, y, z: ground(x, y) + up(s, x, y), len, h, left: !!left, a: UP, kind: c.guess || c.arms === "half" ? "auto" : "hand" });
  }
  return out;
}

/** The parts of barrier a: [{n: model, m: its place in its frame, on: "arm" turns with it | "hang" hangs down from it | "rail" the net's lower rail | "gate" rolls | "" stands, r?, lens?}]. */
export function partsOf(a) {
  const P = [], put = (n, m, on = "", o = {}) => P.push({ n, m, on, ...o }), road = a.left ? 0 : Math.PI; // (which way the road's side is, from a part that looks along +z)
  if (a.kind === "gate") { // (the STOP board and the lamps toward who comes)
    const n = a.len / PART, turn = a.left ? new Matrix4() : mul(at(a.len), rot(Y, Math.PI));
    for (let i = 0; i < n; i++) {
      const m = mul(turn, at(i * PART));
      put(i % 2 === n % 2 || n === 1 ? "lx_gate_stop" : "lx_gate", m, "gate"); put("lx_lens", mul(m, at(1.5, 1.225, 0.05), size(0.45, 0.45, 0.45)), "gate", { lens: 2 });
      for (const x of [0.6, 2.4]) for (const z of [-0.355, 0.355]) put("lx_wheel", mul(m, at(x, 0.11, z)), "gate", { wheel: a.left ? 1 : -1 });
    }
    put("lx_gate_end", at(a.len), "gate"); put("lx_gate_end", rot(Y, Math.PI), "gate");
    return P;
  }
  const n = Math.max(0, Math.round((a.len - ROOT - TIP) / MID)), k = n ? (a.len - ROOT - TIP) / (n * MID) : 1, hand = a.kind === "hand";
  put(`lx_post_${a.kind}`, new Matrix4()); put(`lx_arm_${a.kind}`, new Matrix4(), "arm");
  for (let i = 0; i < n; i++) put(`lx_arm_${a.kind}_mid`, mul(at(ROOT + i * MID * k), size(k)), "arm");
  put(`lx_arm_${a.kind}_tip`, at(a.len - TIP), "arm");
  if (hand) {
    for (const r of [a.len - 0.3, a.len * 0.55]) put("lx_wire", mul(at(0.1, 0.46), rot(Z, Math.atan2(-0.42, r - 0.1)), size(Math.hypot(0.42, r - 0.1))), "arm");
    const m = 2 * Math.floor((a.len - 0.2 - FIRST) / GAP / 2); // (whole pieces of the lower rail, two rods each)
    if (m > 0) for (let i = 0; i <= m; i++) { put("lx_drop", new Matrix4(), "hang", { r: FIRST + i * GAP }); if (i % 2 === 0 && i < m) put("lx_droprail", new Matrix4(), "rail", { r: FIRST + i * GAP }); }
    if (a.s.posts.length === 1 && a.c.arms === "full") put("lx_rest", at(a.len - 0.12)); // (one arm over the whole road: its tip comes to lie in a fork)
  } else { // (lamps a metre or more apart, the last 15 cm from the tip: QCVN 104:2025, 2.17)
    const far = a.len - 0.15, m = Math.max(1, Math.min(4, Math.floor((far - 0.9) / 1.2) + 1));
    for (let i = 0; i < m; i++) { const l = mul(at(far - i * (m > 1 ? (far - 0.9) / (m - 1) : 0)), rot(Y, road)); put("lx_armlamp", l, "arm"); for (const [m, clear] of [[l, false], [mul(l, rot(Y, Math.PI)), true]]) put("lx_lens", mul(m, at(0, 0.146, 0.026), size(0.5, 0.5, 0.5)), "arm", { lens: i % 2, clear }); } // (red to the road, white to the rails)
  }
  return P;
}
/** The place of part p of barrier a at its angle now. */
export function placeOf(a, p) {
  const m = stand(a.x, a.y, a.z, a.h);
  if (p.on === "gate") { const off = -a.len * (a.a / UP); m.multiply(at(off)).multiply(p.m); return p.wheel ? m.multiply(rot(Z, (-p.wheel * off) / 0.11)) : m; }
  if (!p.on) return m.multiply(p.m);
  m.multiply(at(0, PIVOT)).multiply(rot(Z, a.a));
  if (p.on === "arm") return m.multiply(p.m);
  m.multiply(at(p.r)).multiply(rot(Z, -a.a));
  return p.on === "hang" ? m : m.multiply(at(0, -HANG)).multiply(rot(Z, a.a));
}

/** What stands still at crossing c: the masts with their lamps [lens 0 | 1 flash in turn, 3 is the yellow one, lit only when the red ones fail] and the guard's house. ground(x, y). */
export function stillOf(c, ground) {
  const P = [];
  for (const s of c.sides) for (const [x, y, small] of s.isles || []) P.push({ n: small ? "lx_isle_s" : "lx_isle", m: stand(x, y, ground(x, y), s.h) });
  for (const [x0, y0, x1, y1] of c.tracks || []) { // (the rails among their slabs; each metre as high as the road's highest place under it)
    const L = Math.hypot(x1 - x0, y1 - y0), n = Math.round(L), u = (x1 - x0) / L, v = (y1 - y0) / L, h = Math.atan2(v, u);
    for (let i = 0; i < n; i++) { const d = ((i + 0.5) * L) / n, a = x0 + u * d, b = y0 + v * d; const at = (f, o) => ground(a + u * f - v * o, b + v * f + u * o), low = at(0, 0); let z = low; for (const f of [-0.5, 0, 0.5]) for (const o of [-1.25, -0.6, 0.6, 1.25]) { const h = at(f, o); if (h < low + 0.08) z = Math.max(z, h); } // (no kerb beside it)
      P.push({ n: "lx_deck", m: mul(stand(a, b, z + SLAB_UP, h), size(L / n)) }); }
  }
  if (c.lamps) for (const s of c.sides) if (s.mast) { // (its face toward who comes; over four lanes a second head hangs above the road: 72/VBHN-BXD)
    const [x, y] = s.mast, m = stand(x, y, ground(x, y) + up(s, x, y), s.h - Math.PI / 2), three = !c.arms, tall = s.hw >= 6.5, k = three ? 3 : 2;
    const right = (x - s.x) * Math.sin(s.h) - (y - s.y) * Math.cos(s.h) > 0, lamps = (m, y, z) => (three ? [[-0.2, 0, 0], [0.2, 0, 1], [0, -0.3, 3]] : [[-0.3, 0, 0], [0.3, 0, 1]]).forEach(([dx, dy, lens]) => P.push({ n: "lx_lens", m: mul(m, at(dx, y + dy, z)), lens }));
    P.push({ n: `lx_mast${k}${tall ? "_tall" : ""}`, m }); lamps(m, three ? 2.3 : 2.5, (tall ? 0.084 : 0.07) + 0.144);
    if (c.sin > 0.97) P.push({ n: "lx_cross", m: mul(m, at(0, three ? 2.89 : 3.09, tall ? 0.014 : 0)) }); // (askew: the plate of W.243 stands on its own post)
    if (tall) { P.push({ n: "lx_boom", m: mul(m, rot(Y, right ? Math.PI : 0)) }); const h = mul(m, at(right ? -3.9 : 3.9, 5.8)); P.push({ n: `lx_head${k}`, m: h }); lamps(h, 0, three ? 0.184 : 0.154); }
  }
  if (c.hut) {
    const [x, y, h, kind] = c.hut, m = stand(x, y, ground(x, y), h + Math.PI / 2);
    P.push({ n: kind === "hut" ? "lx_hut" : "lx_house", m }); if (kind !== "hut") P.push({ n: "lx_door", m: mul(m, at(0.2, 0.15, 1.86), rot(Y, -1.75)) });
  }
  return P;
}
/** The circles [x, y, r] nobody walks or drives through. */
export function roundOf(L, arms) {
  const out = [];
  for (const a of arms) if (a.kind !== "gate") {
    const c = Math.cos(a.h), s = Math.sin(a.h);
    if (a.kind === "auto") out.push([a.x, a.y, 0.12], [a.x + 0.32 * s, a.y - 0.32 * c, 0.29]); else out.push([a.x, a.y, 0.3]);
    if (a.kind === "hand" && a.s.posts.length === 1 && a.c.arms === "full") out.push([a.x + c * (a.len - 0.12), a.y + s * (a.len - 0.12), 0.08]);
  }
  for (const c of L) if (c.lamps) for (const s of c.sides) if (s.mast) out.push([...s.mast, 0.16]);
  for (const c of L) for (const s of c.sides) for (const [x, y, small] of s.isles || []) if (small) out.push([x, y, 0.3]); else for (const k of [-0.6, 0, 0.6]) out.push([x + Math.cos(s.h) * k, y + Math.sin(s.h) * k, 0.6]);
  return out;
}
/** The guard's houses as rings [x0, y0, x1, y1, …] of their walls' corners, for whoever asks where buildings stand. */
export const houseOf = (L) => L.filter((c) => c.hut).map(({ hut: [x, y, h, kind] }) => {
  const [w, d] = kind === "hut" ? [0.85, 0.85] : [2.8, 1.9], c = Math.cos(h), s = Math.sin(h); // (half along the door's side, half in depth)
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].flatMap(([a, b]) => [x + a * d * c - b * w * s, y + a * d * s + b * w * c]);
});

// (dark: the glass itself, behind its hood; [red, clear, amber])
const ON = [new Color("#ff1408"), new Color("#fff1d2")], OFF = [new Color("#5e1613"), new Color("#7c817e"), new Color("#6a4a12")];
/** A lens: its glass takes the world's light, and shines by itself where its colour is a lit one (brighter than any OFF; the seams between its squares stay darker). */
function lensMat() {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0 });
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * 1.6 * smoothstep(0.3, 0.42, vColor.r) * step(0.3, vColor.g);")
      // a red one: deep red with a brighter heart. The tone curve would wash it out to pink, so its pixels carry the flag's mark (blue below zero: post.js keeps their hue); drawn straight to the screen it stays under the curve's bend.
      .replace("#include <opaque_fragment>", `#include <opaque_fragment>
      { float on = smoothstep(0.3, 0.42, vColor.r) * (1.0 - step(0.3, vColor.g)), heart = 1.0 - smoothstep(0.0, 0.075, length(vGlass));
        #ifdef TONE_MAPPING
          vec3 red = vec3(0.75 + 0.5 * heart, 0.004 + 0.05 * heart, 0.0);
        #else
          vec3 red = vec3(1.0, 0.03 + 0.3 * heart, -0.5) * (1.8 + 4.5 * heart);
        #endif
        gl_FragColor.rgb = mix(gl_FragColor.rgb, red * (0.55 + 0.45 * vColor.r), on); }`);
    s.fragmentShader = "varying vec2 vGlass;\n" + s.fragmentShader; s.vertexShader = "varying vec2 vGlass;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vGlass = position.xy;"); };
  m.customProgramCacheKey = () => "lx_lens"; return m;
}
const DARK = new Color(0, 0, 0), RED = new Color(1, 0.05, 0.02), WHITE = new Color(0.5, 0.46, 0.38);
/** The light a lit lens throws at night: a halo that turns to the eye and is seen only from before the lens (an instance a lens, at the lens's own place). */
export function haloMat() {
  const m = new MeshBasicMaterial({ map: softDot(), transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false });
  m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace("#include <project_vertex>", `mat4 hM = modelViewMatrix * instanceMatrix; vec4 mvPosition = hM * vec4(0.0, 0.0, 0.0, 1.0);
    vec3 hE = normalize(-mvPosition.xyz); float hS = length(hM[0].xyz) * smoothstep(0.05, 0.5, dot(normalize(hM[2].xyz), hE));
    mvPosition.xyz += hE * 0.35; mvPosition.xy += position.xy * hS; gl_Position = projectionMatrix * mvPosition;`); }; // (0.35: out of the hood)
  m.customProgramCacheKey = () => "lx_halo"; return m;
}
/** The red on the ground before mast lamp heads at p (a lens's place), lying on the ground there. */
function redPool(p, ground, mat) {
  const g = new PlaneGeometry(6, 6, 12, 12).rotateX(-Math.PI / 2), q = g.attributes.position, v = new Vector3(); g.applyMatrix4(mul(p, at(0, 0, 2)));
  for (let i = 0; i < q.count; i++) { v.fromBufferAttribute(q, i); q.setY(i, ground(v.x, -v.z) + 0.03); }
  const m = new Mesh(g, mat); m.name = "lx_pool"; m.visible = false; return m;
}
/** Draws them all into a group. → {group, place(a): after a.a changed, light(b): b 0 | 1 the half second's turn, lit(c), shut(c): do its lamps flash, is it closed} */
export async function drawCrossings(L, arms, ground) {
  await loadPack("railway"); if (!getAsset("lx_post_auto")) return null;
  const group = new Group(), by = new Map(), eyes = []; group.name = "level crossings";
  const add = (p, a, c) => { const l = by.get(p.n) || by.set(p.n, []).get(p.n); (a ? (a.parts ||= []) : []).push(p); p.a = a; p.i = l.push(p) - 1; if (p.lens !== undefined) eyes.push({ c, k: p.lens, w: p.clear ? 1 : 0, i: p.i, on: null }); };
  for (const a of arms) for (const p of partsOf(a)) add(p, a, a.c);
  for (const c of L) for (const p of stillOf(c, ground)) add(p, null, c);
  const at0 = (p) => (p.a ? placeOf(p.a, p) : p.m); let lens = null, halo = null;
  for (const [n, l] of by) {
    const g = getAsset(n), eye = n === "lx_lens", im = eye ? new InstancedMesh(g.geometry, lensMat(), l.length) : instanced(g.geometry, g.material, l.length);
    for (const p of l) { im.setMatrixAt(p.i, at0(p)); p.im = im; }
    im.name = n; im.receiveShadow = !eye; group.add(im);
    if (eye) { lens = im; im.frustumCulled = false; for (const e of eyes) im.setColorAt(e.i, OFF[e.k === 3 ? 2 : e.w]); } else { im.userData.model = n; spread(im); }
  }
  const pools = [];
  if (lens && globalThis.document) {
    halo = new InstancedMesh(new PlaneGeometry(1.1, 1.1), haloMat(), lens.count); halo.name = "lx_halo"; halo.frustumCulled = halo.visible = false; halo.renderOrder = 3; group.add(halo);
    for (const p of by.get("lx_lens")) { halo.setMatrixAt(p.i, at0(p)); halo.setColorAt(p.i, DARK); p.halo = halo; }
    halo.onBeforeRender = () => { halo.material.opacity = 0.55 * NIGHT.uLamps.value; };
    const mat = new MeshBasicMaterial({ map: softDot(true), color: "#ff1206", transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -10 });
    for (const e of eyes) { const p = by.get("lx_lens")[e.i]; if (p.a || e.k !== 0) continue; const m = redPool(mul(p.m, at(0.25)), ground, mat); m.onBeforeRender = () => { mat.opacity = 0.07 * NIGHT.uLamps.value; }; pools.push([e.c, m]); group.add(m); } // (one for the pair: they flash in turn)
  }
  return {
    group,
    place(a) { for (const p of a.parts) if (p.on) { putInstance(p.im, p.i, placeOf(a, p)); if (p.halo) { halo.setMatrixAt(p.i, placeOf(a, p)); halo.instanceMatrix.needsUpdate = true; } } },
    light(b, lit, shut) {
      let any = false;
      for (const e of eyes) { if (e.k === 3) continue; const on = e.k === 2 ? shut(e.c) : lit(e.c) && e.k === b; if (e.on !== on) { e.on = on; lens.setColorAt(e.i, (on ? ON : OFF)[e.w]); halo?.setColorAt(e.i, on ? (e.w ? WHITE : RED) : DARK); any = true; } }
      if (any) lens.instanceColor.needsUpdate = true;
      if (any && halo) { halo.instanceColor.needsUpdate = true; halo.visible = eyes.some((e) => e.on); for (const [c, m] of pools) m.visible = !!lit(c); }
    },
  };
}
