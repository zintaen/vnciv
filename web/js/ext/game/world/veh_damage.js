// A crashed vehicle as drawn: the record of drive/dents.js applied to one vehicle() (chars.js). Its meshes get their own
// geometry (the shared one stays whole): pushed in where it was hit, scuffed there, soot when burnt; glass cracked or
// gone; mirrors, bumpers and plates taken off and handed to the caller as loose pieces. The catalog models are one
// textured body, doors, a glass mesh, wheels and joints, so there everything goes by place; a rebuilt model (tier
// "recipe": docs/MODEL_STANDARD.md) has a node for each thing hurt.json names, and that one hangs or comes off.
import {
  Box3, BufferAttribute, BufferGeometry, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, RepeatWrapping, RGBAFormat, SRGBColorSpace, UnsignedByteType, Vector3,
} from "../../../vendor/three/three.module.js";
import { crushOf } from "../drive/dents.js";
import { barTop } from "../physics/shapes.js";
import { TWO_WHEELS } from "../drive/crash.js";
import { preserveGm } from "../detail/mask.js";
import { track, wear } from "../look/shade.js";
import { cutOut } from "./knock.js";
import { partNode } from "./veh_lights.js";
import { bentRim, flatDrop, flatTyre } from "./wheel_shape.js";

/** Vehicles drawn damaged at once (each has its own ~2 MB of geometry); past it the longest undrawn one looks whole again. */
export const MAX_DAMAGED = 12;
const live = new Set(); // (oldest first)
/** How many vehicles are drawn damaged now. */
export const damagedCount = () => live.size;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const V = new Vector3(), P = new Vector3(), Q = new Vector3(), M = new Matrix4();

// --- materials ------------------------------------------------------------------------------------------------------------
const scuffed = new WeakMap(); // a model's material → the same with scratches (all its data is in the vertices, so one serves every damaged vehicle)
function scuffMat(src) {
  let m = scuffed.get(src);
  if (m) return m;
  m = src.clone();
  m.vertexColors = true; m.onBeforeRender = src.onBeforeRender;
  const before = src.onBeforeCompile, key = src.customProgramCacheKey?.() || "", at = src.map ? "#include <map_fragment>" : "#include <color_fragment>"; // (a scratch lies over the paint: over the picture, or over the corners' colours)
  m.onBeforeCompile = function (s, r) {
    before?.call(this, s, r);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 dent;\nvarying vec4 vDent;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvDent = dent;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      varying vec4 vDent;
      float dh(vec2 p) { return fract(sin(dot(floor(p), vec2(41.3, 289.1))) * 43758.5); }
      float dn(vec2 p) { vec2 f = fract(p); f *= f * (3.0 - 2.0 * f); return mix(mix(dh(p), dh(p + vec2(1, 0)), f.x), mix(dh(p + vec2(0, 1)), dh(p + 1.0), f.x), f.y); }
      float scratched() { float along = vDent.x + vDent.z; // fine streaks lying down, broken along their way, over patches rubbed through
        float s = dn(vec2(vDent.y * 260.0 + along * 9.0, along * 5.0)) * 0.55 + dn(vec2(vDent.y * 70.0 - along * 6.0, along * 3.0 + 7.0)) * 0.3 + dn(vec2(vDent.y * 14.0, along * 11.0)) * 0.35;
        return smoothstep(0.0, 0.16, s - 1.02 + vDent.w * 0.62) * step(0.01, vDent.w); }`)
      .replace(at, `${at}
      float scr = scratched(), bare = step(0.55, dn(vec2(vDent.y * 60.0, (vDent.x - vDent.z) * 23.0)));
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.16), vec3(0.42, 0.43, 0.45), bare), scr * 0.85);`)
      .replace("#include <lights_physical_fragment>", "roughnessFactor = mix(roughnessFactor, 0.72, scr);\n#include <lights_physical_fragment>")
      // (what is bent down mirrors the warm ground, brown as rust: a crushed car's light is taken without its colour, and dimmer where it is crushed)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
      { const vec3 Y = vec3(0.2126, 0.7152, 0.0722); float in_ = 1.0 - 0.55 * smoothstep(0.02, 0.4, vDent.w); vec3 pd = max(material.diffuseColor, vec3(0.004)), li = reflectedLight.indirectDiffuse / pd;
        reflectedLight.indirectDiffuse = pd * mix(li, vec3(dot(li, Y)), 0.85);
        reflectedLight.indirectSpecular = vec3(dot(reflectedLight.indirectSpecular, Y)) * in_;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect = vec3(dot(clearcoatSpecularIndirect, Y)) * in_;
        #endif
      }`);
  };
  m.customProgramCacheKey = () => `${key}|dent`;
  src.addEventListener("dispose", () => m.dispose());
  scuffed.set(src, track(preserveGm(m)));
  return m;
}

/** Broken glass: rays from the blow and rings between them (a web), 0 clear .. 255 white, drawn once from a fixed seed. */
let crackMat = null;
function crackMaterial() {
  if (crackMat) return crackMat;
  const N = 256, a = new Uint8Array(N * N * 4), rays = Array.from({ length: 17 }, (_, i) => ((i + 0.35 * Math.sin(i * 12.9)) / 17) * 2 * Math.PI);
  const near = (t) => { let b = 9, k = 0; rays.forEach((r, i) => { const d = Math.abs(Math.atan2(Math.sin(t - r), Math.cos(t - r))); if (d < b) { b = d; k = i; } }); return [b, k]; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const X = (x + 0.5) / N * 2 - 1, Y = (y + 0.5) / N * 2 - 1, r = Math.hypot(X, Y), t = Math.atan2(Y, X), [d, k] = near(t + Math.sin(r * 21) * 0.02);
    const ray = d * r < 0.0065 && r < 0.62 + 0.36 * Math.abs(Math.sin(k * 7.7)) ? 1 : 0;
    const rr = r * (1 + 0.05 * Math.cos((t * 17) + k)), step = 0.05 + r * 0.12, ring = Math.abs(rr / step - Math.round(rr / step)) * step < 0.006 && r < 0.75 && Math.sin(k * 3.1 + Math.round(rr / step) * 5.3) > -0.35 ? 1 : 0;
    const o = (y * N + x) * 4; a[o] = a[o + 1] = a[o + 2] = 235; a[o + 3] = clamp(Math.max(ray, ring) * 215 + 150 * Math.exp(-r * r * 160) + 46 * Math.max(0, 1 - r * 1.1), 0, 235);
  }
  const tex = new DataTexture(a, N, N, RGBAFormat, UnsignedByteType);
  tex.magFilter = LinearFilter; tex.minFilter = LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.colorSpace = SRGBColorSpace; tex.anisotropy = 4; tex.needsUpdate = true;
  crackMat = new MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.6, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  return (crackMat = track(preserveGm(crackMat)));
}

let bayMat = null;
const bayMaterial = () => (bayMat ||= track(preserveGm(new MeshBasicMaterial({ color: 0x0b0b0c, side: DoubleSide }))));

// --- the shape ------------------------------------------------------------------------------------------------------------
const noise = (x, y, z) => Math.sin(13 * x + 2) * Math.sin(11 * y + 4 * z) * 0.6 + Math.sin(29 * z + 5) * Math.sin(23 * x - 17 * y) * 0.4;
/** The hits in the model's own frame (x left, y up, z ahead) and size. */
function placed(dents, kind, box) {
  const hx = box.skin, H = box.max.y - box.min.y;
  return dents.hits.map((h) => {
    const D = crushOf(kind, h.v, h.narrow), end = h.side === "F" || h.side === "B", z = h.u >= 0 ? h.u * box.max.z : -h.u * box.min.z;
    return {
      x: h.w * hx, z, y: box.min.y + Math.min(H * 0.36, 0.75), nx: h.nw, nz: h.nl, // (n: into the body)
      D: Math.min(D, end ? 9 : hx * 0.4), R: h.narrow ? 0.38 + D * 0.5 : Math.min(end ? hx * 1.15 : 1.1, 0.45 + D * 1.6),
      ry: h.narrow ? 2.5 : Math.max(0.55, H * 0.42), L: Math.max(end ? (box.max.z - box.min.z) * 0.32 : hx * 0.9, D * 2.2), scuff: clamp(0.3 + h.v / 9, 0, 1),
    };
  });
}
/** Moves p (model frame) as the hits bend it; → how scuffed it is there (0..1). */
function bend(hits, p) {
  let scuff = 0;
  for (const h of hits) {
    const dx = p.x - h.x, dz = p.z - h.z, s = dx * h.nx + dz * h.nz, t = -dx * h.nz + dz * h.nx, dy = (p.y - h.y) / h.ry, r2 = (t / h.R) ** 2 + dy * dy;
    if (r2 >= 1.4) continue;
    const near = Math.max(0, 1 - Math.max(0, s) / 0.3);
    if (near > 0) scuff = Math.max(scuff, h.scuff * Math.min(1, (1.4 - r2) * 1.3) * near);
    if (r2 >= 1) continue;
    const w = (1 - r2) ** 2, f = clamp(1 - Math.max(0, s) / h.L, 0, 1), d = h.D * w * f, n = noise(p.x, p.y, p.z);
    const k = d * (1 + 0.3 * n);
    p.x += h.nx * k - h.nz * d * 0.12 * n; p.z += h.nz * k + h.nx * d * 0.12 * n;
    p.y += d * (1 - f) * 1.3 * (0.6 + 0.4 * n); // (panels buckle up behind the blow)
  }
  return scuff;
}
const E = 0.012;
const bent = new Vector3(), bu = new Vector3(), bv = new Vector3(), tu = new Vector3(), tv = new Vector3();
/** The normal n at p after bending: that of two bent steps along the surface. */
function bendNormal(hits, p, n, to) {
  tu.set(-n.z, 0, n.x); if (tu.lengthSq() < 0.01) tu.set(1, 0, 0); tu.normalize(); tv.crossVectors(n, tu);
  bent.copy(p); bend(hits, bent);
  bu.copy(p).addScaledVector(tu, E); bend(hits, bu); bv.copy(p).addScaledVector(tv, E); bend(hits, bv);
  to.crossVectors(bu.sub(bent), bv.sub(bent)).normalize();
}

const paneOf = (name, c, box) => { // which pane a glass triangle (centre c, model frame) belongs to
  const door = /_door_(\w)([lr])_/.exec(name);
  if (door) return `${door[2] === "l" ? "L" : "R"}${door[1] === "f" ? "f" : "r"}`;
  if (/_trunk/.test(name)) return "B";
  if (c.y < box.min.y + (box.max.y - box.min.y) * 0.52 && c.z > box.max.z * 0.72) return c.x > 0 ? "lampL" : "lampR"; // (the headlight's cover)
  const L = box.max.z - box.min.z, zc = (box.max.z + box.min.z) / 2;
  return c.z > zc + L * 0.09 && Math.abs(c.x) < box.max.x * 0.8 ? "F" : c.z < zc - L * 0.27 ? "B" : `${c.x > 0 ? "L" : "R"}${c.z > zc - L * 0.04 ? "f" : "r"}`;
};

/** @param v a vehicle() of chars.js. → {set(health), dispose()}. set() draws the health's dents (or none) and returns the
 *  pieces that have just come off: [{object: Mesh placed in the model frame, own: its geometry is its own, part}] */
export function createVehicleDamage(v, kind) {
  let rev = 0, state = null; // state: what to put back
  const named = v.spec?.tier === "recipe", root = v.object, seats = new Set(Object.values(v.seats || {})); // (who sits there is no part of it)
  const walk = (o, f) => { if (seats.has(o)) return; f(o); for (const c of [...o.children]) walk(c, f); };
  function restore() {
    live.delete(api); // (first, state or not: one whose set() threw stayed in the list for good, and whoever made room there went round for ever, the game stood still)
    if (!state) return;
    for (const [m, g, mat] of state.meshes) { m.userData.was = null; m.geometry.dispose(); m.geometry = g; m.material = wear(mat); }
    for (const [o, p, vis] of state.nodes) { o.position.copy(p); o.visible = vis; }
    for (const m of state.extra) { m.removeFromParent(); m.geometry.dispose(); }
    for (const f of state.undo) f();
    v.setLights?.broken?.(null);
    state = null;
  }
  function box() {
    const b = new Box3(), inv = M.copy(root.matrixWorld).invert().clone(), t = new Box3();
    walk(root, (n) => {
      if (!n.isMesh || n.isSprite || /_var_|_veh_/.test(`${n.name}${n.parent?.name}`) || n.name === "_crack") return;
      if (!n.geometry.boundingBox) n.geometry.computeBoundingBox();
      t.copy(n.geometry.boundingBox).applyMatrix4(M.multiplyMatrices(inv, n.matrixWorld)); b.union(t);
    });
    // (the body's own side, mirrors and handlebars off: as far out as it goes at the height of the sills)
    b.skin = 0; const lo = b.min.y + (b.max.y - b.min.y) * 0.2, hi = b.min.y + (b.max.y - b.min.y) * 0.5, zs = (b.max.z - b.min.z) * 0.36;
    walk(root, (n) => {
      if (!n.isMesh || !/_(body|pbr)_?/.test(n.name) || /_glass/.test(n.name)) return;
      const q = n.geometry.attributes.position; if (!q?.array) return; /* (its model went back to the store) */ M.multiplyMatrices(inv, n.matrixWorld);
      for (let i = 0; i < q.count; i += 3) { V.fromBufferAttribute(q, i).applyMatrix4(M); if (V.y > lo && V.y < hi && Math.abs(V.z) < zs) b.skin = Math.max(b.skin, Math.abs(V.x)); }
    });
    b.skin ||= b.max.x;
    if (TWO_WHEELS.has(kind)) { // (its fairing stands behind the mudguard; where the front wheel turns)
      b.nose = -9; const lo2 = b.min.y + (b.max.y - b.min.y) * 0.42, hi2 = b.min.y + (b.max.y - b.min.y) * 0.72;
      walk(root, (n) => { if (!n.isMesh || !/_body/.test(n.name)) return; const q = n.geometry.attributes.position; if (!q?.array) return; M.multiplyMatrices(inv, n.matrixWorld); for (let i = 0; i < q.count; i++) { V.fromBufferAttribute(q, i).applyMatrix4(M); if (V.y > lo2 && V.y < hi2 && V.z > b.nose) b.nose = V.z; } });
      const w = (v.wheels || []).find((e) => /_wheel_f$/.test(e.node.name)); if (w) { w.node.getWorldPosition(V).applyMatrix4(inv); b.axle = { y: V.y, z: V.z, r: w.r }; }
    }
    return b;
  }
  function set(health, swing = null) {
    const d = health?.dents, dead = !!health?.exploded, want = (d?.rev || 0) + (dead ? 0.5 : 0);
    if (want === rev && (!!state || !want)) return [];
    const had = d ? (d.off ||= {}) : {}; // (what already lies somewhere: a model drawn anew does not drop it again)
    restore(); rev = want;
    if (!want) return [];
    while (live.size >= MAX_DAMAGED) [...live][0].dispose();
    live.add(api);
    const rest = [...(v.doors?.values?.() || [])].map((e) => [e.node, e.node.position.clone(), e.node.quaternion.clone(), e]);
    for (const [n, , , e] of rest) { n.position.copy(e.restPos); n.quaternion.copy(e.restQuat); } // (measured shut)
    const wheelQ = (v.wheels || []).map((w) => [w.node, w.node.rotation.clone()]);
    root.updateMatrixWorld(true);
    const B = box(), hits = d ? placed(d, kind, B) : [], apron = d?.parts?.apron || 0, inv = new Matrix4().copy(root.matrixWorld).invert();
    state = { meshes: [], nodes: [], extra: [], undo: [], wheels: [], twist: 0, lost: { ...(d?.lost || {}) } };
    if (apron && B.nose > -9) { const h = d.hits.find((q) => q.side === "F") || { w: 0 }; hits.push({ x: h.w * B.skin * 0.5, y: B.min.y + (B.max.y - B.min.y) * 0.56, z: B.nose, nx: (h.w > 0 ? -1 : 1) * 0.25, nz: -0.97, D: [0, 0.035, 0.08, 0.13][apron], R: 0.2 + apron * 0.05, ry: 0.24 + apron * 0.03, L: 0.3, scuff: [0, 0.65, 0.85, 1][apron] }); }
    if (d?.parts?.fender_f === 3 && B.axle) state.lost.fenderF = true;
    const parts = d?.parts || {}, pieces = [], hung = [], limp = []; hood = null;
    const off = (n, k) => { state.lost[k] = true; if (!had[k]) { const q = whole(n, inv, k); if (q) pieces.push(q); } state.nodes.push([n, n.position.clone(), n.visible]); n.visible = false; };
    if (named) for (const [k, s] of [...Object.entries(parts), ["mirror_l", d?.lost?.mirrorL ? 3 : 0], ["mirror_r", d?.lost?.mirrorR ? 3 : 0]]) {
      const n = s > 1 && !v.doors?.has?.(k) && !state.lost[k] && !/^(wheel|fork|handlebar|block)/.test(k) ? partNode(root, k) : null; if (n) s === 3 ? off(n, k) : limp.push(n);
    }
    for (const e of v.doors?.values?.() || []) { // a door, the boot (a bonnet of its own): loose it hangs ajar, off it lies on the road
      const s = parts[e.key] || 0;
      if (s === 3) off(e.node, e.key);
      else if (s === 2) { e.ajar = e.key === "bonnet" && d.open ? 1 : e.key === "trunk" ? 0.4 : 0.16; hung.push(e); state.undo.push(() => { e.ajar = 0; swing?.(e); }); }
    }
    if (parts.bonnet >= 2 && !v.doors?.has?.("bonnet") && B.skin > 0.55) hood = hinge(B);
    const wheelNodes = new Set((v.wheels || []).map((w) => w.node)), lampAt = v.setLights?.lampAt || {};
    const dark = d ? Object.entries(d.lamps).filter(([k, on]) => on && lampAt[k]).map(([k]) => lampAt[k]) : [];
    const underWheel = (n) => { for (; n && n !== root; n = n.parent) if (wheelNodes.has(n)) return true; return false; };
    const shift = (o) => { // (a thing that keeps its shape: it goes where its place goes)
      o.getWorldPosition(P).applyMatrix4(inv); Q.copy(P); bend(hits, Q);
      if (Q.distanceToSquared(P) < 1e-6) return;
      state.nodes.push([o, o.position.clone(), o.visible]);
      Q.applyMatrix4(root.matrixWorld); o.parent.worldToLocal(Q); o.position.copy(Q);
    };
    const jobs = [];
    walk(root, (n) => {
      if (wheelNodes.has(n)) return void jobs.push(() => shift(n));
      const own = n.parent?.parent === root && /^_veh_|^_var_/.test(n.parent.name);
      if (own) {
        const plate = /^_veh_plate_([FR])_wrap$/.exec(n.name);
        if (plate && state.lost[plate[1] === "F" ? "plateF" : "plateB"]) {
          jobs.push(() => { state.nodes.push([n, n.position.clone(), n.visible]); n.visible = false; });
          if (!had[plate[1] === "F" ? "plateF" : "plateB"]) jobs.push(() => { const q = platePiece(n, inv); if (q) pieces.push(q); });
        } else jobs.push(() => shift(n));
        return;
      }
      if (!n.isMesh || !n.geometry?.attributes.position || underWheel(n) || n.name === "_veh_lit" || inOwn(n, root)) return; // (an empty part has no skin to bend)
      jobs.push(() => mesh(n, inv, B, hits, d, dark, dead, had, pieces));
    });
    for (const j of jobs) j();
    for (const [n, p, q] of rest) { n.position.copy(p); n.quaternion.copy(q); }
    for (const e of hung) swing?.(e);
    for (const n of limp) { // (it hangs by what still holds it: its far end sinks round its foot)
      const q = n.quaternion.clone(), b = new Box3(); for (const m of skins(n)) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); b.union(new Box3().copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld)); }
      const r = b.getSize(V).length() / 2, c = n.worldToLocal(b.getCenter(P)); state.nodes.push([n, n.position.clone(), n.visible]); state.undo.push(() => n.quaternion.copy(q));
      n.rotateX(Math.sign(c.z || 1) * Math.min(0.6, 0.05 / Math.max(r, 0.05))); n.position.y -= 0.012;
    }
    for (const [n, r] of wheelQ) n.rotation.copy(r);
    if (hood?.idx.length) bonnet(hood, B, d, had, pieces);
    for (const w of v.wheels || []) { const k = /_wheel_(\w+)$/.exec(w.node.name)?.[1], flat = d?.flat?.[k] ? 1 : 0, bent = [0, 0.6, 0.85, 1][parts[`wheel_${k}`] || 0]; if (flat || bent) wheel(w, flat, bent); }
    if (parts.fork && v.steer) { // (pushed back under the machine and turned to the side of the blow)
      const n = v.steer, x = n.rotation.x; n.rotation.x = x + [0, 0.16, 0.3, 0.4][parts.fork]; state.twist = -(d.forkTo || 1) * 0.09 * parts.fork; state.undo.push(() => { n.rotation.x = x; });
    }
    turn();
    v.setLights?.broken?.(dead || d?.lamps || null);
    root.updateMatrixWorld(true);
    if (d) d.off = { ...state.lost };
    return pieces;
  }
  let hood = null; // {z, y: its hinge, idx, g, m, mat: the triangles of the body it is made of}
  /** Where the bonnet hangs: at the foot of the windscreen; null: a van, a bus (it has none to speak of). */
  function hinge(B) {
    let z = -9, y = 0; const inv = M.copy(root.matrixWorld).invert().clone(), H = B.max.y - B.min.y;
    walk(root, (n) => {
      if (!n.isMesh || !/_glass$/.test(n.name) || /door|trunk/.test(n.name) || !n.geometry.index) return;
      const p = n.geometry.attributes.position, ix = n.geometry.index, m = new Matrix4().multiplyMatrices(inv, n.matrixWorld);
      for (let t = 0; t < ix.count; t += 3) {
        P.set(0, 0, 0); for (let k = 0; k < 3; k++) P.add(V.fromBufferAttribute(p, ix.getX(t + k)).applyMatrix4(m)); P.multiplyScalar(1 / 3);
        if (paneOf(n.name, P, B) === "F" && P.y > B.min.y + H * 0.45 && P.z > z) { z = P.z; y = P.y; }
      }
    });
    return z > -9 && B.max.z - z > 0.55 ? { z: z + 0.03, y, idx: [], g: null, mat: null, m: null } : null;
  }
  /** The bonnet cut out of the body: ajar, thrown open against the windscreen (dents.open) or gone; under it the dark bay. */
  function bonnet(h, B, d, had, pieces) {
    const L = B.max.z - h.z, bay = new BufferGeometry(), x = B.skin * 0.78, y0 = h.y - 0.13, y1 = y0 - L * 0.1, z1 = Math.max(h.z + 0.2, B.max.z - 0.25 - Math.max(0, ...d.hits.filter((q) => q.side === "F").map((q) => crushOf(kind, q.v, q.narrow))));
    bay.setAttribute("position", new BufferAttribute(new Float32Array([-x, y0, h.z, x, y0, h.z, x, y1, z1, -x, y1, z1]), 3)); bay.setAttribute("normal", new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3)); bay.setIndex([0, 2, 1, 0, 3, 2]);
    const floor = new Mesh(bay, wear(bayMaterial())); floor.name = "_crack"; root.add(floor); state.extra.push(floor);
    if (d.parts.bonnet === 3) { state.lost.bonnet = true; if (!had.bonnet) pieces.push(piece(h.g, h.idx, h.m, h.mat, "bonnet", "bonnet")); return; }
    const g = cutOut(h.g, h.idx); g.applyMatrix4(h.m); g.translate(0, -h.y, -h.z);
    const m = new Mesh(g, h.mat); m.name = "_crack"; m.castShadow = true; m.position.set(0, h.y, h.z); m.rotation.x = d.open ? -1.05 : -0.2; root.add(m); state.extra.push(m);
  }
  /** A wheel with its own shape: the rim bent once, the flat tyre pressed to the ground as it turns (turn()). */
  function wheel(w, flat, bent) {
    const size = { r: w.r, rim: w.node.userData.rim || w.r * (TWO_WHEELS.has(kind) ? 0.8 : 0.68) };
    w.node.traverse((n) => {
      if (!n.isMesh || !n.geometry?.attributes.position?.array) return;
      const g = n.geometry, src = g.attributes.position, p = new Float32Array(src.count * 3), q = [0, 0, 0], out = new BufferGeometry();
      n.updateMatrix(); const back = n.matrix.clone().invert();
      for (let i = 0; i < src.count; i++) { V.fromBufferAttribute(src, i).applyMatrix4(n.matrix).toArray(q); if (bent) bentRim(q, size, bent, 0.6); p.set(q, i * 3); }
      for (const k in g.attributes) out.setAttribute(k, g.attributes[k]);
      out.setAttribute("position", new BufferAttribute(new Float32Array(p), 3)); out.setIndex(g.index); for (const c of g.groups) out.addGroup(c.start, c.count, c.materialIndex);
      out.boundingBox = g.boundingBox; out.boundingSphere = g.boundingSphere; out.userData = { ...g.userData, of: g };
      state.meshes.push([n, g, n.material]); n.geometry = out;
      state.wheels.push({ w, p, out, back, size, flat, at: null });
    });
    if (flat) { state.nodes.push([w.node, w.node.position.clone(), w.node.visible]); w.node.position.y -= flatDrop(size, flat); }
  }
  function turn() {
    for (const q of state?.wheels || []) {
      const s = q.w.node.rotation.x; if (q.at !== null && (!q.flat || Math.abs(s - q.at) < 0.02)) continue; q.at = s;
      const a = q.out.attributes.position, dy = -Math.cos(s), dz = Math.sin(s), t = [0, 0, 0];
      for (let i = 0; i < a.count; i++) { for (let j = 0; j < 3; j++) t[j] = q.p[i * 3 + j]; if (q.flat) flatTyre(t, q.size, q.flat, dy, dz); V.fromArray(t).applyMatrix4(q.back); a.setXYZ(i, V.x, V.y, V.z); }
      a.needsUpdate = true;
    }
  }
  const inOwn = (n) => { for (n = n.parent; n && n !== root; n = n.parent) if (/^_veh_|^_var_/.test(n.name)) return true; return false; };

  function mesh(n, inv, B, hits, d, dark, dead, had, pieces) {
    const g = n.geometry, pos = g.attributes.position, nor = g.attributes.normal, N = pos.count, toModel = new Matrix4().multiplyMatrices(inv, n.matrixWorld), back = toModel.clone().invert();
    const glass = /_glass$/i.test(n.name) || n.userData.part === "glass", textured = !!n.material.map || !!n.userData._embeddedPbr, lamp = n.userData.lens ? n.userData.part.replace(/_glass$/, "") : "";
    // (nothing of this part is near a blow, a dead lamp or a thing that came off: it stays the shared one)
    if (!g.boundingBox) g.computeBoundingBox(); const bb = new Box3().copy(g.boundingBox).applyMatrix4(toModel), near = (x, z, r) => bb.distanceToPoint(V.set(x, clamp(0.6, bb.min.y, bb.max.y), z)) < r;
    if (!dead && !glass && !hits.some((h) => near(h.x, h.z, h.R * 1.2 + 0.3)) && !dark.some((l) => near(l[0], l[2], 0.25)) && !Object.keys(state.lost).length) return;
    // (a door's lining, a few big faces: it cannot follow a dent, so it goes in as a whole, or it would show through the skin)
    const stiff = N < 80 && !glass ? hits.filter((h) => { n.getWorldPosition(P).applyMatrix4(inv); return Math.abs(h.nx) > 0.5 && P.x * h.x > 0 && Math.abs(P.z - h.z) < h.R + 1.2; }) : null;
    const at = new Float32Array(N * 3), np = new Float32Array(N * 3), nn = nor ? new Float32Array(N * 3) : null, dent = (textured || named) && !glass ? new Float32Array(N * 4) : null;
    const col = !glass ? new Uint8Array(N * 3) : null, c0 = g.attributes.color, old = !!c0 && !textured, nm = new Vector3(), n2 = new Vector3();
    let any = dead; const tall = B.max.y - B.min.y, sag = B.skin > 0.55 && [["bumper_f", 1, "F"], ["bumper_r", -1, "B"]].filter(([k]) => d?.parts?.[k] === 2).map(([, z, s]) => [(d.hits.find((q) => q.side === s)?.w || 0) < 0 ? -1 : 1, z]);
    const soot = dead ? 0.09 : 1;
    for (let i = 0; i < N; i++) {
      V.fromBufferAttribute(pos, i); P.copy(V).applyMatrix4(toModel); P.toArray(at, i * 3);
      Q.copy(P); const s = stiff ? 0 : bend(hits, Q); if (stiff) for (const h of stiff) Q.x += h.nx * h.D * 1.25;
      if (sag && textured && !stiff) for (const [e, z] of sag) if (z > 0 ? P.z > B.max.z - 0.34 : P.z < B.min.z + 0.34) Q.y -= 0.15 * clamp((0.36 * tall - (P.y - B.min.y)) / 0.08, 0, 1) * clamp(0.5 + (P.x * e) / (2 * B.skin), 0, 1); // (one end of the bumper hangs)
      const moved = Q.distanceToSquared(P) > 1e-7;
      if (nn) { nm.fromBufferAttribute(nor, i); }
      if (moved) {
        any = true;
        if (nn) { n2.copy(nm).transformDirection(toModel); bendNormal(hits, P, n2, bu); nm.copy(bu).transformDirection(back); }
        V.copy(Q).applyMatrix4(back);
      }
      V.toArray(np, i * 3); if (nn) nm.toArray(nn, i * 3);
      if (dent) { dent[i * 4] = P.x; dent[i * 4 + 1] = P.y; dent[i * 4 + 2] = P.z; dent[i * 4 + 3] = s; if (s > 0) any = true; }
      if (col) {
        let k = dead ? soot * (1 + 0.8 * noise(P.x, P.y, P.z)) + (P.y < 0.4 ? 0.05 : 0) : 1 - 0.25 * s;
        for (const l of dark) if ((P.x - l[0]) ** 2 + (P.y - l[1]) ** 2 + (P.z - l[2]) ** 2 < 0.045) { k *= 0.25; any = true; }
        for (let j = 0; j < 3; j++) col[i * 3 + j] = clamp((old ? c0.getComponent(i, j) : 1) * k * 255, 0, 255);
      }
    }
    // what is taken off: triangles by place
    const ix = g.index, T = (ix ? ix.count : N) / 3, tri = (t, k) => (ix ? ix.getX(t * 3 + k) : t * 3 + k), keep = [], part = {}, crack = {};
    const lost = state.lost, hx = B.skin, H = B.max.y - B.min.y, bike = hx < 0.55, sx = (i) => at[i * 3], sy = (i) => at[i * 3 + 1] - B.min.y, sz = (i) => at[i * 3 + 2];
    const ax = bike && !named && /_steer/.test(n.name) && B.axle, guard = (i) => { const y = at[i * 3 + 1] - ax.y, q = Math.hypot(y, sz(i) - ax.z); return q > ax.r * 0.97 && q < ax.r * 1.4 && y > -ax.r * 0.45 && Math.abs(sx(i)) < 0.2; };
    if (ax && d?.parts?.fender_f === 2) for (let i = 0; i < N; i++) if (guard(i)) { // (loose: slid forward round the wheel)
      const c = Math.cos(0.3), s = Math.sin(0.3); V.fromArray(np, i * 3).applyMatrix4(toModel); const y = V.y - ax.y, z = V.z - ax.z; V.y = ax.y + y * c - z * s; V.z = ax.z + y * s + z * c; V.x += 0.02; V.applyMatrix4(back).toArray(np, i * 3); any = true;
    }
    let bar = Infinity; if (bike && /_steer/.test(n.name) && (lost.mirrorL || lost.mirrorR)) { let top = 0; for (let i = 0; i < N; i++) top = Math.max(top, at[i * 3 + 1]); bar = barTop(top, root.userData.anchors?.grip_l?.[1]) - B.min.y; } // (from the road up: the box round it is up to 11 cm too large below and above)
    const cls = (i) => {
      if (glass || named) return null;
      const x = sx(i), y = sy(i), z = sz(i), side = x > 0 ? "mirrorL" : "mirrorR";
      if (lost[side] && (bike ? y > bar && Math.abs(x) > 0.13 : y > H * 0.5 && y < H * 0.85 && z > B.max.z * (B.max.z > 2.9 ? 0.6 : 0.1) /* (a lorry's are on its cab, not on what it carries) */ && Math.abs(x) > hx + 0.015)) return side;
      return null;
    };
    const bon = [], lies = (a, b, c) => { // (a face of the bonnet: between the wings, behind the grille, looking up)
      if (![a, b, c].every((i) => sz(i) > hood.z && sz(i) < B.max.z - 0.16 && Math.abs(sx(i)) < hx * 0.8 && sy(i) > H * 0.34)) return false;
      bu.set(sx(b) - sx(a), sy(b) - sy(a), sz(b) - sz(a)); bv.set(sx(c) - sx(a), sy(c) - sy(a), sz(c) - sz(a)); return bu.cross(bv).y > 0.75 * bu.length();
    };
    for (let t = 0; t < T; t++) {
      const a = tri(t, 0), b = tri(t, 1), c = tri(t, 2);
      if (glass) {
        V.set((sx(a) + sx(b) + sx(c)) / 3, B.min.y + (sy(a) + sy(b) + sy(c)) / 3, (sz(a) + sz(b) + sz(c)) / 3);
        const p = lamp || paneOf(n.name, V, B), dim = (k) => (d?.lamps[k] || d?.lamps.headlamp ? 2 : 0), lv = dead ? 2 : lamp ? Math.min(2, d?.parts?.[lamp] || 0) : p === "lampL" ? dim("lamp_fl") : p === "lampR" ? dim("lamp_fr") : d?.glass[p] || 0;
        if (lv === 2) { any = true; continue; }
        if (lv === 1) (crack[p] ||= []).push(a, b, c);
        keep.push(a, b, c); continue;
      }
      if (hood && textured && !/door|trunk/.test(n.name) && lies(a, b, c)) { bon.push(a, b, c); any = true; continue; }
      const q = cls(a) || cls(b) || cls(c) || (ax && lost.fenderF && guard(a) && guard(b) && guard(c) ? "fenderF" : null);
      if (q) { (part[q] ||= []).push(a, b, c); any = true; continue; }
      if (textured && !bike) for (const [k, z] of [["bumperF", 1], ["bumperB", -1]]) {
        if (!lost[k]) continue;
        const zc = (sz(a) + sz(b) + sz(c)) / 3, y = (sy(a) + sy(b) + sy(c)) / 3;
        if (y > 0.16 && y < 0.34 * H && (z > 0 ? zc > B.max.z - 0.34 : zc < B.min.z + 0.34)) { (part[k] ||= []).push(a, b, c); for (const i of [a, b, c]) { for (let j = 0; j < 3; j++) col[i * 3 + j] = 14; dent[i * 4 + 3] = 0; } any = true; }
      }
      keep.push(a, b, c);
    }
    if (!any && !Object.keys(crack).length) return;
    const out = new BufferGeometry();
    for (const k in g.attributes) out.setAttribute(k, g.attributes[k]);
    out.setAttribute("position", new BufferAttribute(np, 3)); if (nn) out.setAttribute("normal", new BufferAttribute(nn, 3));
    if (col) out.setAttribute("color", new BufferAttribute(col, 3, true));
    if (dent) out.setAttribute("dent", new BufferAttribute(dent, 4));
    if (dead && g.attributes.lamp) out.setAttribute("lamp", new BufferAttribute(new Uint8Array(N), 1));
    out.setIndex(new BufferAttribute(N > 65535 ? new Uint32Array(keep) : new Uint16Array(keep), 1));
    out.boundingBox = g.boundingBox; out.boundingSphere = g.boundingSphere; out.userData = { ...g.userData, of: g }; // (of: the whole one it comes back to: chars.js prunePaintedCache leaves that)
    state.meshes.push([n, g, n.material]);
    n.userData.was = [g, n.material]; n.geometry = out; if (dent) n.material = wear(scuffMat(n.material));
    if (bon.length > (hood?.idx.length || 0)) Object.assign(hood, { idx: bon, g: out, m: toModel, mat: n.material });
    for (const [k, idx] of Object.entries(crack)) webOn(n, np, nn, at, idx, k, hits, lamp ? 0.16 : 0);
    for (const [k, idx] of Object.entries(part)) if (!had[k] && idx.length > 30) pieces.push(piece(out, idx, toModel, n.material, k.slice(0, -1), k));
  }
  /** The web of cracks over one pane, centred where the blow came closest. */
  function webOn(n, np, nn, at, idx, pane, hits, wide) { // (wide: m across, a lamp's glass; 0: a window)
    const g = new BufferGeometry(), p = [], q = [], uv = [], flat = wide || pane === "F" || pane === "B";
    let cx = 0, cy = 0, best = 1e9; const h = hits.reduce((a, b) => (b.scuff > (a?.scuff ?? 0) ? b : a), null) || { x: 0, z: 0 };
    for (const i of idx) { const e = (at[i * 3] - h.x) ** 2 + (at[i * 3 + 2] - h.z) ** 2 - at[i * 3 + 1] * 0.4; if (e < best) { best = e; cx = flat ? at[i * 3] * 0.75 : at[i * 3 + 2]; cy = at[i * 3 + 1]; } }
    for (const i of idx) { p.push(np[i * 3], np[i * 3 + 1], np[i * 3 + 2]); if (nn) q.push(nn[i * 3], nn[i * 3 + 1], nn[i * 3 + 2]); uv.push(((flat ? at[i * 3] : at[i * 3 + 2]) - cx) / (wide || 1.5) + 0.5, (at[i * 3 + 1] - cy) / (wide || 1.1) + 0.5); }
    g.setAttribute("position", new BufferAttribute(new Float32Array(p), 3)); if (nn) g.setAttribute("normal", new BufferAttribute(new Float32Array(q), 3)); g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    const m = new Mesh(g, wear(crackMaterial())); m.name = "_crack"; m.renderOrder = (n.renderOrder || 0) + 1; n.add(m); state.extra.push(m);
  }
  const api = { set, turn, get twist() { return state?.twist || 0; }, get drawn() { return !!state; }, dispose() { restore(); rev = 0; } };
  return api;
}
/** The triangles idx of g as a piece of its own, about its middle (m: g's frame → the model's). */
function piece(g, idx, m, material, part, key) {
  const out = cutOut(g, idx);
  if (part === "bumper" && out.attributes.color) out.attributes.color.array.fill(235); // (what stays on the vehicle is the dark beam behind it)
  out.applyMatrix4(m);
  return centred(out, material, part, key);
}
function centred(g, material, part, key = part) {
  g.computeBoundingBox(); g.boundingBox.getCenter(P); const at = P.toArray();
  g.translate(-P.x, -P.y, -P.z); g.computeBoundingSphere();
  const object = new Mesh(g, material); object.position.set(...at);
  return { object, own: true, part, key };
}
/** The meshes a part is made of (not its light). */
const skins = (node) => { const all = []; node.traverse((n) => { if (n.isMesh && n.visible && n.name !== "_veh_lit" && n.geometry?.attributes.position?.array) all.push(n); }); return all; };
/** A door, the boot, a lamp as it is, all its meshes in one piece about the middle of the biggest. */
function whole(node, inv, key) {
  const all = skins(node); if (!all.length) return null;
  all.sort((a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count);
  const [top] = all, g = top.geometry.clone(), o = new Mesh(g, top.material), at = top.matrixWorld.clone().invert(); g.computeBoundingBox(); const c = g.boundingBox.getCenter(new Vector3()); g.translate(-c.x, -c.y, -c.z); g.computeBoundingSphere();
  for (const n of all.slice(1)) { const k = new Mesh(n.geometry, n.material); M.multiplyMatrices(at, n.matrixWorld).decompose(k.position, k.quaternion, k.scale); k.position.sub(c); o.add(k); }
  M.multiplyMatrices(inv, top.matrixWorld).decompose(o.position, o.quaternion, o.scale); o.position.add(c.multiply(o.scale).applyQuaternion(o.quaternion));
  return { object: o, own: true, part: key === "bonnet" || key === "trunk" ? "bonnet" : partOf(key), key };
}
const partOf = (key) => (/^(mirror|fender|muffler|rail|signal|horn)|lamp/.exec(key)?.[0] || "door");
/** A plate's backing with its face on it. */
function platePiece(wrap, inv) {
  const [face, back] = wrap.children; if (!back) return null;
  const o = back.clone(), f = face.clone(); back.updateMatrix(); face.updateMatrix();
  f.matrix.copy(back.matrix).invert().multiply(face.matrix).decompose(f.position, f.quaternion, f.scale); o.add(f);
  M.multiplyMatrices(inv, back.matrixWorld).decompose(o.position, o.quaternion, o.scale);
  return { object: o, own: false, part: "plate" };
}
