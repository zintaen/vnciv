// Role-play diorama (split from world.js by concern): shared constants, geometry merging, materials and shaders (paint, night lamps, the see-through hole, ground bake), canvas textures (facades, roofs, labels), the sky dome and the water.
import {
  ACESFilmicToneMapping, AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, DynamicDrawUsage, Fog, Group, HemisphereLight, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, OctahedronGeometry, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Points, PointsMaterial, Quaternion, RepeatWrapping, SRGBColorSpace, Scene, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, TubeGeometry, UniformsLib, UniformsUtils, Vector3, Vector4, WebGLRenderer, Euler, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, PMREMGenerator, Vector2,
} from "../../../vendor/three/three.module.js"; // named imports: the build keeps only what is used
import { KITC_M, buildings, polygons, ribbons, scatter, hex3, MAT, roadIndex, oldFabric, inside, heightGrid, zebras, BARE, BLOCK_UV } from "../geom.js";
import { OPEN_WATER, SKYU, SKY_GLSL, skClock } from "../look/sky.js";
import { postChain } from "../post.js";
import { ktxOK, loadKTX2, releaseTexCpu, disposeTexCpu, onKtxRendererChange } from "./ktx2.js";
import { free } from "../../../core/util.js";
import { createRain } from "../rain.js";
import { getAsset, kitMaterial, kitPatch, lodPatch, q8, rmBind, RMU, LODU, BATCHU } from "../assets.js"; // the GLB kit (G1.5 assets stream); every use keeps a procedural fallback
import { track, wear } from "../look/shade.js";
import { WOODS } from "./place.js";
import { rng, pathOf, planVehicles, roadEnds, vehicleAt, planCrowd, walkerAt, heightAt, decodeLook, LOOK, along, blocker } from "../logic.js";
import { VEH, PAL, SHIRTS, mixFor, pick } from "../../street/mix.js";

// (asphalt throws back about 0.12 of the light, the published value for old roads, slabs 0.3, kerbs 0.4, as on the measured streets: docs/STREET_COLOURS.md)
const ASPHALT = "#5f6165", ROAD = [[16, ASPHALT], [12, ASPHALT], [10, ASPHALT], [8, ASPHALT], [5.5, ASPHALT], [4, "#a89a80"], [3.8, ASPHALT], [2, "#a59c88"]].map(([w, c]) => ({ w, c }));
const WATER_REFL_DUMMY = (() => { const tx = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); tx.needsUpdate = true; return tx; })();
const GROUND = "#c9c1af", WATER = "#2d8ca8", PARK = "#5a9938", WALK = "#a0978a", KERB = "#b3aea3", KERB_TOP = "#a8a195"; // (worn tiles and a grey concrete kerb, sunlit park greens)
const tmpM = new Matrix4(), tmpQ = new Quaternion(), tmpS = new Vector3(1, 1, 1), tmpP = new Vector3(), UP = new Vector3(0, 1, 0), tmpE = new Euler(), aE = new Euler(0, 0, 0, "YXZ");
const out3 = [0, 0, 0];

let normScratch = null;
function computeNormalsQ8(pos, idx) {
  const n = pos.length;
  if (!normScratch || normScratch.length < n) {
    if (normScratch) free(normScratch);
    normScratch = new Float32Array(n);
  } else {
    normScratch.fill(0, 0, n);
  }
  const ns = normScratch;
  const addFace = (i0, i1, i2) => {
    const a = i0 * 3, b = i1 * 3, c = i2 * 3;
    const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
    const bx = pos[b], by = pos[b + 1], bz = pos[b + 2];
    const cx = pos[c], cy = pos[c + 1], cz = pos[c + 2];
    const cbx = cx - bx, cby = cy - by, cbz = cz - bz;
    const abx = ax - bx, aby = ay - by, abz = az - bz;
    const nx = cby * abz - cbz * aby;
    const ny = cbz * abx - cbx * abz;
    const nz = cbx * aby - cby * abx;
    ns[a] += nx; ns[a + 1] += ny; ns[a + 2] += nz;
    ns[b] += nx; ns[b + 1] += ny; ns[b + 2] += nz;
    ns[c] += nx; ns[c + 1] += ny; ns[c + 2] += nz;
  };
  if (idx) {
    for (let i = 0; i + 2 < idx.length; i += 3) addFace(idx[i], idx[i + 1], idx[i + 2]);
  } else {
    for (let i = 0, v = n / 3; i + 2 < v; i += 3) addFace(i, i + 1, i + 2);
  }
  const out = new Int8Array(n);
  for (let i = 0; i < n; i += 3) {
    const x = ns[i], y = ns[i + 1], z = ns[i + 2];
    const l = Math.hypot(x, y, z);
    if (l > 0) {
      const k = 127 / l;
      out[i] = Math.max(-127, Math.min(127, Math.round(x * k)));
      out[i + 1] = Math.max(-127, Math.min(127, Math.round(y * k)));
      out[i + 2] = Math.max(-127, Math.min(127, Math.round(z * k)));
    }
  }
  return new BufferAttribute(out, 3, true);
}
function freeGeoScratch() {
  if (normScratch) { free(normScratch); normScratch = null; }
}

/** Geometry from geom.js arrays; flat = a ground layer (normals straight up; but `sides`, upright faces among them, look where they
 *  face: a kerb turned from the sun was lit like the road), else normals from the faces. */
function geo({ position, color, index, uv, kitc, front, normal, colorScratch, sides }, flat = true) { // (normal: given, C14's sliced builds)
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(position, 3));
  const colAttr = packColor(color, !!colorScratch);
  g.setAttribute("color", colAttr);
  if (!colorScratch && colAttr.array !== color) free(color);
  if (uv) g.setAttribute("uv", new BufferAttribute(uv, 2));
  if (front) g.setAttribute("front", new BufferAttribute(front, 2)); // (world/typical.js)
  if (kitc) g.setAttribute("kitc", new BufferAttribute(kitc, 2, true)); // (geom.js Buf.out: normalized int16, × KITC_M)
  g.setIndex(new BufferAttribute(index, 1));
  // (normals at 8 bits, as the kit's, assets.js q8: a normal moves < 0.4 %)
  if (normal) {
    if (normal instanceof Int8Array) {
      g.setAttribute("normal", new BufferAttribute(normal, 3, true));
    } else {
      g.setAttribute("normal", q8({ array: normal, itemSize: 3 }, Int8Array, 127));
      if (g.attributes.normal.array !== normal) free(normal);
    }
  }
  else if (flat) { const n = sides ? computeNormalsQ8(position, index).array : new Int8Array(position.length); for (let i = 1; i < n.length; i += 3) if (!sides || Math.abs(n[i]) > 64) { n[i - 1] = n[i + 1] = 0; n[i] = 127; } g.setAttribute("normal", new BufferAttribute(n, 3, true)); }
  else { g.setAttribute("normal", computeNormalsQ8(position, index)); }
  // the scene's own: its arrays go once on the GPU (drawn, never read again: bounds are computed before, three culls
  // before it uploads; attributes added later, lodF, keep theirs), or when the scene is disposed (world.js); a lost
  // WebGL context rebuilds the scene (mode.js)
  g.userData.own = true;
  for (const k in g.attributes) g.attributes[k].onUpload(drop);
  g.index?.onUpload(drop);
  return g;
}
/** Vertex colours packed for the GPU, the role-play's largest share (a float colour is 12 bytes a vertex): 8 bits when
 * every value is an 8-bit one (geom.js hex3 paints: exact), else 16 bits (shaded paints: within 1e-5, so the shaders'
 * colour tests, the lit night glass, see the same values); floats past [0, 1] stay floats. */
function packColor(c, copyOnFloat = false) {
  let u8 = true;
  for (const v of c) { if (!(v >= 0 && v <= 1)) return new BufferAttribute(copyOnFloat ? c.slice() : c, 3); if (u8 && Math.abs(v * 255 - Math.round(v * 255)) > 1e-3) u8 = false; }
  if (u8) return q8({ array: c, itemSize: 3 }, Uint8Array, 255);
  const o = new Uint16Array(c.length); for (let i = 0; i < c.length; i++) o[i] = Math.round(c[i] * 65535);
  return new BufferAttribute(o, 3, true);
}
function drop() { free(this.array); this.array = null; } // (detached now, not at the next major GC: core/util.js free)
/** A matrix from position, rotation (x, y, z) and scale. */
const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(tmpE.set(rx, ry, rz)), new Vector3(sx, sy, sz));
/**
 * Merge parts [geometry, "#colour", matrix?, tint?] into one geometry with vertex colours, normals and a "tint"
 * attribute (0 keep the colour, 1 the instance's first paint, 2 its second: vehicles and people, see tinted()).
 */
function merge(parts) {
  const list = parts.map(([g, c, m, tint = 0]) => {
    let x = g.index ? g.toNonIndexed() : g.clone();
    if (m) x.applyMatrix4(m);
    if (!x.attributes.normal) x.computeVertexNormals();
    return [x, hex3(c), tint];
  });
  const n = list.reduce((s, [x]) => s + x.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), tin = new Float32Array(n);
  let o = 0;
  for (const [x, c, tint] of list) {
    const k = x.attributes.position.count;
    pos.set(x.attributes.position.array, o * 3); nor.set(x.attributes.normal.array, o * 3);
    for (let i = 0; i < k; i++) { col.set(c, (o + i) * 3); tin[o + i] = tint; }
    o += k; x.dispose();
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3)); g.setAttribute("normal", new BufferAttribute(nor, 3));
  g.setAttribute("color", new BufferAttribute(col, 3)); g.setAttribute("tint", new BufferAttribute(tin, 1));
  return g;
}
/**
 * A Lambert material whose vertex colours can take per-instance paints (instance attributes paintA, paintB); tint 3 =
 * a head lamp, 4 = a tail lamp: lit at night (G1.5, the bloom makes them glow).
 */
const NIGHT = { uLamps: { value: 0 }, uWindows: { value: 0 }, uDrive: { value: 0 } }; // (uWindows: the share of a town's windows lit at the hour, systems/sky.js; uDrive: the vehicles' own lamps: on from 18:00 to 6:00 and in rain, Law 36/2024 Article 20)
/** The windows of the plain blocks (geom.js massing) by night, seen from afar or from high up only: none within 60 m, all from
 *  150 m (always: the 2.5D map). Illustrative: nobody has measured which. Which one is lit, and how warmly, hangs on its place on
 *  the wall and on the block alone, so none flickers or changes. The uv's BARE + up to BLOCK_UV carries the block (u) and the storey (v / 64). */
export function farWindows(m, share, always = false) {
  const f = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (s, r) => {
    f?.call(m, s, r); s.uniforms.uBwShare = share;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vBwP; varying vec3 vBwN;").replace("#include <project_vertex>", `#include <project_vertex>
{ mat4 bwM = modelMatrix;
#ifdef USE_INSTANCING
bwM = modelMatrix * instanceMatrix;
#endif
vBwP = (bwM * vec4(transformed, 1.0)).xyz; vBwN = mat3(bwM) * objectNormal; }`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vBwP; varying vec3 vBwN; uniform float uBwShare;\nfloat bwH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }").replace("#include <lights_fragment_begin>", `{ vec2 be = (vMapUv - vec2(${BARE[0]}, ${BARE[1]})) / ${BLOCK_UV}, bn = normalize(vBwN.xz + 1e-6);
  vec2 bc = vec2(dot(vBwP.xz, vec2(-bn.y, bn.x)) / 3.2, be.y * 64.0), bf = fract(bc), bw = fwidth(bc), bi = floor(bc) + floor(be.x * 200.0 + 0.5) * vec2(17.0, 5.0);
  if (emissive.r > 0.0 && abs(vBwN.y) < 0.5 && be.x > -0.01 && be.x < 1.01 && be.y > 0.0 && be.y < 1.0) {
    float br = bwH(bi), bh = bwH(bi.yx + 71.0), bs = uBwShare * (0.12 + 0.36 * bwH(vec2(floor(be.x * 200.0 + 0.5), 3.0))), bk = max(bw.x, bw.y);
    vec2 bb = smoothstep(vec2(0.26, 0.28) - bw, vec2(0.26, 0.28) + bw, bf) * smoothstep(vec2(0.74, 0.74) + bw, vec2(0.74, 0.74) - bw, bf);
    vec3 bt = bh < 0.55 ? vec3(1.0, 0.72, 0.42) : bh < 0.85 ? vec3(1.0, 0.86, 0.66) : vec3(0.74, 0.87, 1.0);
    totalEmissiveRadiance += emissive.r * mix(bt * step(br, bs) * bb.x * bb.y * (0.25 + 0.45 * fract(br * 57.3)) /* (warm, not bleached: with the houses' measured heights three times the panes stand over Hoàn Kiếm lake, check 260) */, vec3(1.0, 0.8, 0.56) * bs * 0.15, smoothstep(0.3, 0.8, bk)) * ${always ? "1.0" : "smoothstep(60.0, 150.0, length(vViewPosition))"};
  } }
#include <lights_fragment_begin>`);
  };
  m.customProgramCacheKey = () => `${key.call(m)}|far-windows-${always}`;
  return m;
}
function cloneGm(gm) {
  if (!gm || typeof gm !== "object") return gm;
  const out = {};
  for (const k of Object.keys(gm)) {
    const d = Object.getOwnPropertyDescriptor(gm, k);
    if (d && (d.get || d.set)) Object.defineProperty(out, k, d);
    else if (k === "facadePbr" && gm.facadePbr && typeof gm.facadePbr === "object") out.facadePbr = cloneGm(gm.facadePbr);
    else out[k] = gm[k];
  }
  return out;
}
function preserveGm(m) {
  if (!m || m.clone?.__preservesGm) return m;
  const baseClone = m.clone;
  function cloneWithGm() {
    const gm = this.userData?.gm;
    if (gm) delete this.userData.gm;
    let out;
    try { out = baseClone.call(this); }
    finally { if (gm) (this.userData ||= {}).gm = gm; }
    if (gm) (out.userData ||= {}).gm = cloneGm(gm);
    return preserveGm(out);
  }
  cloneWithGm.__preservesGm = true;
  m.clone = cloneWithGm;
  return m;
}
function tinted(o = {}) {
  const m = new MeshLambertMaterial({ vertexColors: true, ...o });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, NIGHT);
    const vDecl = [
      !s.vertexShader.includes("attribute float tint;") && "attribute float tint;",
      !s.vertexShader.includes("attribute vec3 paintA;") && "attribute vec3 paintA;",
      !s.vertexShader.includes("attribute vec3 paintB;") && "attribute vec3 paintB;",
      !s.vertexShader.includes("varying float vLamp;") && "varying float vLamp;",
    ].filter(Boolean).join("\n");
    const fDecl = [
      !s.fragmentShader.includes("varying float vLamp;") && "varying float vLamp;",
      !s.fragmentShader.includes("uniform float uLamps;") && "uniform float uLamps;",
    ].filter(Boolean).join("\n");
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>${vDecl ? "\n" + vDecl : ""}`)
      .replace("#include <color_vertex>", "#include <color_vertex>\nvLamp = tint > 3.5 ? 2.0 : tint > 2.5 ? 1.0 : 0.0;\n#ifdef USE_INSTANCING\nvColor.rgb = tint < 0.5 || tint > 2.5 ? vColor.rgb : tint < 1.5 ? paintA : paintB;\n#endif");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>${fDecl ? "\n" + fDecl : ""}`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += (vLamp > 1.5 ? vec3(2.2, 0.15, 0.1) : vec3(3.0, 2.6, 1.8)) * step(0.5, vLamp) * uLamps;");
  };
  m.customProgramCacheKey = () => "tinted";
  m.userData.gm = { tinted: true, night: NIGHT }; // (hints for the WebGPU path, gpu.js)
  return track(preserveGm(m));
}
/** An instanced mesh of geometry g with paints (and room for n). */
function instanced(g, mat, n, cast = true) {
  const m = new InstancedMesh(g, mat, Math.max(1, n));
  m.count = n;
  if (g.attributes.tint) {
    g.setAttribute("paintA", new InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 3).fill(1), 3));
    g.setAttribute("paintB", new InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 3).fill(1), 3));
  }
  m.castShadow = cast; m.receiveShadow = false;
  return m;
}
const paint = (m, i, a, b) => { const A = m.geometry.attributes.paintA, B = m.geometry.attributes.paintB; if (a) A.setXYZ(i, ...hex3(a)); if (b) B.setXYZ(i, ...hex3(b)); };

/** A text label drawn once into a canvas (constant size on screen). */
/** maxW (px of the label, no sub line): the text wraps onto at most two lines, the second ending in "…" if it runs on.
 *  plain: the reference's world label (owner 2026-12-08): small plain text, no box, a soft shadow to read on any ground. */
function label(text, sub, { color = "#fff8e6", bg = "rgba(20,24,30,0.72)", scale = 1, maxW = Infinity, plain = false } = {}) {
  const c = document.createElement("canvas"), x = c.getContext("2d"), dpr = 2;
  const f1 = plain ? `400 ${13 * dpr}px "Be Vietnam Pro", system-ui, sans-serif` : `600 ${15 * dpr}px "Be Vietnam Pro", system-ui, sans-serif`, f2 = `${11 * dpr}px "Be Vietnam Pro", system-ui, sans-serif`;
  x.font = f1;
  const lines = [], room = (maxW - 16) * dpr, fits = (s) => x.measureText(s).width <= room;
  for (const word of text.split(" ")) { // greedy: words onto the line while it fits
    const last = lines.length - 1;
    if (last >= 0 && fits(`${lines[last]} ${word}`)) lines[last] += ` ${word}`; else lines.push(word);
  }
  if (lines.length > 2) lines.splice(1, lines.length, lines.slice(1).join(" "));
  for (let i = 0; i < lines.length; i++) if (!fits(lines[i])) { const ch = [...lines[i]]; while (ch.length > 1 && !fits(`${ch.join("")}…`)) ch.pop(); lines[i] = `${ch.join("")}…`; }
  let w = Math.max(...lines.map((l) => x.measureText(l).width));
  if (sub) { x.font = f2; w = Math.max(w, x.measureText(sub).width); }
  const H = (sub ? 40 : 5 + 19 * lines.length) * dpr;
  c.width = Math.ceil(w + 16 * dpr); c.height = H;
  if (!plain) { x.fillStyle = bg; x.beginPath(); x.roundRect(0, 0, c.width, H, 7 * dpr); x.fill(); }
  else { x.shadowColor = "rgba(0,0,0,.75)"; x.shadowBlur = 4 * dpr; x.shadowOffsetY = dpr; }
  x.fillStyle = color; x.font = f1; x.textBaseline = "top"; lines.forEach((l, i) => x.fillText(l, 8 * dpr, (4 + 19 * i) * dpr));
  if (sub) { x.font = f2; x.fillStyle = "#d8cfb8"; x.fillText(sub, 8 * dpr, 23 * dpr); }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  const s = new Sprite(new SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
  const k = 0.0016 * scale; // sizeAttenuation off: scale is a share of the view's height, so labels read the same at any distance
  s.scale.set((c.width / dpr) * k, (H / dpr) * k, 1);
  s.renderOrder = 10;
  s.layers.set(1); // drawn after the post chain (sharp, not blurred or bloomed)
  return s;
}

// --- facade atlases: 8 × 8 tiles (a window bay × a storey), row 0 = the ground floor; a second canvas holds the
// windows lit at night (a seeded share of them, so streets do not light up in a grid); paired PBR normal + (windowMask,
// roughness, metalness) maps drive MeshStandardMaterial + tangent-space Interior Mapping on the "real" look tier. ---
function linkFacadeDispose(map, getBuilt) {
  map.addEventListener("dispose", () => {
    const b = getBuilt();
    if (b) { b.normal.dispose(); b.pbr.dispose(); }
  });
}
function facade(kind, px, seed) {
  const pxDraw = kind === "shop" ? px : Math.min(px, 128), S = pxDraw * 8, pxLit = Math.min(pxDraw, 128), SL = pxLit * 8, ql = pxLit / 32;
  const c = document.createElement("canvas"), l = document.createElement("canvas");
  c.width = c.height = S; l.width = l.height = SL;
  const x = c.getContext("2d"), y = l.getContext("2d");
  const r = rng(seed);
  y.fillStyle = "#000"; y.fillRect(0, 0, SL, SL);
  const baseRough = kind === "glass" ? 0.38 : kind === "plain" ? 0.90 : 0.84;
  const q = pxDraw / 32; // drawn on a 32-unit tile
  const ops = [];
  const setBox = (X, Y, a, b, w, h, hVal, winMask, rough, metal) => {
    ops.push(X, Y, a, b, w, h, hVal ?? -1, winMask ?? -1, rough ?? -1, metal ?? -1);
  };
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const X = col * pxDraw, Y = (7 - row) * pxDraw; // canvas y down; texture v up
    const XL = col * pxLit, YL = (7 - row) * pxLit;
    const R = (a, b, w, h, f) => { x.fillStyle = f; x.fillRect(X + a * q, Y + b * q, w * q, h * q); };
    const C = (cx, cy, rad, f) => {
      x.fillStyle = f; x.beginPath(); x.arc(X + cx * q, Y + cy * q, rad * q, 0, 6.2832); x.fill();
    };
    const lit = (a, b, w, h, on) => { if (on) { const v = r(); y.fillStyle = v < 0.2 ? "#ffd7a0" : v < 0.55 ? "#ffbf6a" : v < 0.8 ? "#d99a55" : "#a87443"; y.fillRect(XL + a * ql, YL + b * ql, w * ql, h * ql); } }; // (bright, warm, curtained, dim: one draw of the seed as before)
    const mottle = (baseCol, nPatches = 4) => {
      R(0, 0, 32, 32, baseCol);
      for (let m = 0; m < nPatches; m++) {
        const mx = r() * 22, my = r() * 22, mw = 5 + r() * 10, mh = 4 + r() * 9;
        R(mx, my, mw, mh, r() < 0.5 ? "rgba(130,115,92,0.055)" : "rgba(255,250,240,0.06)");
      }
    };
    const drip = (dx, dy, dw, dh, str = 0.09) => {
      R(dx, dy, dw, dh, `rgba(74,66,54,${str.toFixed(3)})`);
      R(dx + dw * 0.2, dy, Math.max(0.35, dw * 0.5), dh * 1.45, `rgba(62,56,46,${(str * 0.65).toFixed(3)})`);
    };
    const baseDamp = () => {
      if (row !== 0) return;
      for (let k = 0; k < 8; k++) {
        const bx = k * 4, bh = 2.5 + r() * 4.5;
        R(bx, 32 - bh, 4, bh, r() < 0.55 ? "rgba(72,76,56,0.11)" : "rgba(88,78,62,0.10)");
        setBox(X, Y, bx, 32 - bh, 4, bh, 0.51, 0, 0.94, 0);
      }
      R(0, 30.2, 32, 1.8, "rgba(58,62,44,0.14)");
    };
    const night = r() < (kind === "glass" ? 0.42 : 0.5);
    if (kind === "shop") { // a nhà ống front: one tile = the whole width of the house
      mottle("#f6f1e6", 5);
      setBox(X, Y, 0, 30, 32, 2, 0.46, 0, 0.88, 0);
      if (row === 0) { // the shop: an open front or a rolled shutter, under the awning line
        R(0, 7.2, 32, 1.8, "#d9d1c2"); setBox(X, Y, 0, 7.2, 32, 1.8, 0.78, 0, 0.84, 0);
        R(0, 9, 32, 0.8, "rgba(35,30,24,0.28)");
        const open = r() < 0.65;
        R(2, 9, 28, 23, open ? "#2e241e" : "#a8a39b");
        if (open) {
          setBox(X, Y, 2, 9, 28, 23, 0.12, 0.72, 0.32, 0.06);
          R(2, 9, 28, 2.2, "#1c1511"); // deep upper lintel shadow
          R(3, 12, 10, 1.4, "#f4eedc"); // interior lit sign strip
          R(2, 9, 1.2, 23, "#c4bcb0"); R(28.8, 9, 1.2, 23, "#c4bcb0"); // frame pilasters
          setBox(X, Y, 2, 9, 1.2, 23, 0.72, 0, 0.65, 0.25); setBox(X, Y, 28.8, 9, 1.2, 23, 0.72, 0, 0.65, 0.25);
          R(4.5, 14.5, 7.5, 13.5, ["#e8c35a", "#c0392b", "#5aa0d8", "#7bbf6a"][col % 4]);
          R(5.5, 16, 5.5, 4, "rgba(255,255,255,0.18)");
          R(14, 18, 12, 10.5, "#d9cdb8");
          R(14.5, 19, 11, 2.5, "#e6dcc8");
          R(2, 29.5, 28, 2.5, "#9c9487");
          lit(3, 9.5, 26, 20, true);
        } else {
          setBox(X, Y, 2, 9, 28, 23, 0.66, 0, 0.42, 0.72);
          R(2, 9, 1.2, 23, "#7c7770"); R(28.8, 9, 1.2, 23, "#7c7770"); // shutter guide rails
          R(2, 9, 28, 2.2, "#8f8a81"); setBox(X, Y, 2, 9, 28, 2.2, 0.78, 0, 0.46, 0.68); // shutter box
          for (let k = 0; k < 13; k++) {
            const sy = 11.4 + k * 1.5;
            R(3.2, sy, 25.6, 0.75, "#bab5ac");
            R(3.2, sy + 0.75, 25.6, 0.55, "#827d74");
            setBox(X, Y, 3.2, sy, 25.6, 0.75, 0.70, 0, 0.38, 0.74);
            setBox(X, Y, 3.2, sy + 0.75, 25.6, 0.55, 0.54, 0, 0.52, 0.62);
          }
          R(13.5, 27.5, 5, 2.2, "#4a4742"); // central lock plate
        }
        R(0, 30, 32, 2, "#9e978a");
        setBox(X, Y, 0, 30, 32, 2, 0.72, 0, 0.86, 0);
        baseDamp();
      } else {
        const style = (col + row * 3) % 4;
        R(0, 30, 32, 2, "rgba(0,0,0,0.09)");
        if (style === 0) { // window + balcony rail
          R(5.5, 5.2, 21, 1.2, "#dfd7c6"); setBox(X, Y, 5.5, 5.2, 21, 1.2, 0.76, 0, 0.84, 0);
          R(6, 6.4, 20, 17.6, "#6f8f9f"); setBox(X, Y, 6, 6.4, 20, 17.6, 0.14, 1.0, 0.08, 0.15);
          R(7, 7.2, 4, 15, "rgba(255,255,255,0.10)");
          R(6, 6.4, 20, 1.0, "#e9e2d2"); R(6, 6.4, 1.0, 17.6, "#e9e2d2"); R(25, 6.4, 1.0, 17.6, "#e9e2d2");
          R(15.3, 6.4, 1.4, 17.6, "#e9e2d2"); setBox(X, Y, 15.3, 6.4, 1.4, 17.6, 0.70, 0, 0.65, 0.0);
          R(6, 14.5, 20, 0.9, "#e9e2d2"); setBox(X, Y, 6, 14.5, 20, 0.9, 0.68, 0, 0.65, 0.0);
          lit(6.5, 7, 19, 16.5, night);
          R(3, 21, 26, 1.4, "#4b555f"); setBox(X, Y, 3, 21, 26, 1.4, 0.86, 0, 0.44, 0.82);
          R(3, 25.2, 26, 0.8, "#56606a");
          for (let k = 0; k < 11; k++) { R(3.8 + k * 2.4, 22.4, 0.75, 6.8, "#4b555f"); setBox(X, Y, 3.8 + k * 2.4, 22.4, 0.75, 6.8, 0.82, 0, 0.46, 0.82); }
          R(3, 29, 26, 2, "#c9c1b0"); setBox(X, Y, 3, 29, 26, 2, 0.86, 0, 0.82, 0.0);
          drip(4, 30.8, 1.5, 1.2, 0.08); drip(25, 30.8, 1.2, 1.2, 0.07);
        } else if (style === 1) { // green louvered shutters (cửa chớp)
          R(4.5, 3, 23, 1.4, "#dcd4c3"); setBox(X, Y, 4.5, 3, 23, 1.4, 0.78, 0, 0.84, 0);
          R(5, 4.4, 9, 19.6, "#2d6856"); R(18, 4.4, 9, 19.6, "#2d6856");
          setBox(X, Y, 5, 4.4, 9, 19.6, 0.68, 0, 0.68, 0); setBox(X, Y, 18, 4.4, 9, 19.6, 0.68, 0, 0.68, 0);
          R(5, 4.4, 1.1, 19.6, "#235042"); R(12.9, 4.4, 1.1, 19.6, "#235042");
          R(18, 4.4, 1.1, 19.6, "#235042"); R(25.9, 4.4, 1.1, 19.6, "#235042");
          for (let s = 5.4; s < 23.0; s += 1.6) {
            R(6.1, s, 6.8, 0.75, "#3b7b67"); R(6.1, s + 0.75, 6.8, 0.5, "#1f493c");
            R(19.1, s, 6.8, 0.75, "#3b7b67"); R(19.1, s + 0.75, 6.8, 0.5, "#1f493c");
            setBox(X, Y, 6.1, s, 6.8, 0.8, 0.78, 0, 0.68, 0); setBox(X, Y, 19.1, s, 6.8, 0.8, 0.78, 0, 0.68, 0);
          }
          R(14, 4.4, 4, 19.6, "#5c7785"); setBox(X, Y, 14, 4.4, 4, 19.6, 0.14, 1.0, 0.09, 0.15);
          lit(14, 4.4, 4, 19.6, night);
          R(3, 24, 26, 2, "#b7ae9c"); setBox(X, Y, 3, 24, 26, 2, 0.86, 0, 0.84, 0);
          drip(3.8, 26, 1.2, 4.2, 0.11); drip(26.5, 26, 1.4, 3.8, 0.09);
        } else if (style === 2) { // glass door + parapet + detailed AC unit
          R(4, 5, 24, 17, "#7d9dad"); setBox(X, Y, 4, 5, 24, 17, 0.14, 1.0, 0.08, 0.15);
          R(4, 5, 24, 1.8, "#e9e2d2"); setBox(X, Y, 4, 5, 24, 1.8, 0.74, 0, 0.75, 0);
          R(15.4, 6.8, 1.2, 15.2, "#d8d1c2"); setBox(X, Y, 15.4, 6.8, 1.2, 15.2, 0.72, 0, 0.55, 0.35);
          R(5, 7.5, 4, 12, "rgba(255,255,255,0.11)");
          lit(4, 6.8, 24, 15.2, night);
          R(2, 22, 28, 8, "#e0d6c4"); setBox(X, Y, 2, 22, 28, 8, 0.78, 0, 0.85, 0);
          R(2, 21.4, 28, 0.9, "#cfc5b2");
          // Outdoor AC unit with fan grille & copper pipe
          R(4, 23.6, 6.8, 4.6, "#c2c1ba"); setBox(X, Y, 4, 23.6, 6.8, 4.6, 0.92, 0, 0.44, 0.58);
          C(6.3, 25.9, 1.75, "#3a3e42"); C(6.3, 25.9, 1.15, "#262a2e");
          R(8.6, 24.4, 1.6, 2.8, "#94948d");
          R(10.8, 26.8, 1.2, 2.8, "#565a5e");
          drip(5.5, 28.2, 1.2, 2.8, 0.14);
        } else { // window with decorative security grille
          R(6, 4, 20, 2, "#c7bba5"); setBox(X, Y, 6, 4, 20, 2, 0.82, 0, 0.82, 0);
          R(8, 6, 16, 16, "#75909d"); setBox(X, Y, 8, 6, 16, 16, 0.14, 1.0, 0.09, 0.15);
          R(8, 13.3, 16, 0.9, "#e9e2d2"); setBox(X, Y, 8, 13.3, 16, 0.9, 0.68, 0, 0.65, 0);
          R(15.5, 6, 1.0, 16, "#e9e2d2"); setBox(X, Y, 15.5, 6, 1.0, 16, 0.68, 0, 0.65, 0);
          lit(8, 6, 16, 16, night);
          R(7, 22, 18, 1.6, "#cfc4b0"); setBox(X, Y, 7, 22, 18, 1.6, 0.82, 0, 0.84, 0);
          for (let k = 0; k < 7; k++) { R(8.8 + k * 2.35, 6, 0.7, 16, "#2c2824"); setBox(X, Y, 8.8 + k * 2.35, 6, 0.7, 16, 0.84, 0, 0.45, 0.85); }
          R(8, 10, 16, 0.6, "#2c2824"); R(8, 18, 16, 0.6, "#2c2824");
          drip(8, 23.6, 1.2, 4.2, 0.10); drip(22.5, 23.6, 1.2, 3.6, 0.09);
        }
      }
    } else if (kind === "plain") { // side and back walls: warm lime-wash plaster, base plinth, floor ledges, casement windows & bông gió
      const tones = ["#f4efe4", "#eee7d8", "#f1ead9", "#e9e2d2", "#f6f0e3"];
      mottle(tones[(row * 5 + col * 3 + Math.floor(r() * 5)) % tones.length], 5);
      if (r() < 0.45) {
        const px0 = r() * 20, py0 = 4 + r() * 18, pw = 6 + r() * 7, ph = 2 + r() * 4;
        R(px0, py0, pw, ph, "#e3dccd");
        setBox(X, Y, px0, py0, pw, ph, 0.53, 0, 0.93, 0);
      }
      if (row === 0) { // weathered cement/stone base plinth
        R(0, 25, 32, 7, "#cfc8ba"); setBox(X, Y, 0, 25, 32, 7, 0.62, 0, 0.92, 0);
        R(0, 24, 32, 1, "#b8b0a1"); setBox(X, Y, 0, 24, 32, 1, 0.72, 0, 0.88, 0);
        baseDamp();
      }
      R(0, 0, 32, 1.5, "#e6dfd1"); setBox(X, Y, 0, 0, 32, 1.5, 0.68, 0, 0.86, 0);
      if (r() < 0.64) {
        if (r() < 0.65) { // recessed casement window with sill and lintel
          R(10, 7, 12, 2, "#dfd7c6"); setBox(X, Y, 10, 7, 12, 2, 0.76, 0, 0.86, 0);
          R(11, 9, 10, 10, "#6f8a96"); setBox(X, Y, 11, 9, 10, 10, 0.14, 1.0, 0.09, 0.14);
          R(11.6, 9.6, 2.2, 8, "rgba(255,255,255,0.09)");
          R(15.5, 9, 1, 10, "#dcd5c5"); setBox(X, Y, 15.5, 9, 1, 10, 0.70, 0, 0.65, 0.2);
          R(11, 13.6, 10, 0.75, "#dcd5c5");
          R(10, 19, 12, 2, "#d4ccb9"); setBox(X, Y, 10, 19, 12, 2, 0.82, 0, 0.84, 0);
          lit(11, 9, 10, 10, night && r() < 0.55);
          drip(10.5, 21, 1.1, 4.5, 0.10); drip(20.4, 21, 1.0, 3.8, 0.08);
        } else { // perforated ventilation blocks (bông gió)
          R(8, 9, 16, 8, "#d9d1c0"); setBox(X, Y, 8, 9, 16, 8, 0.68, 0, 0.86, 0);
          for (let gx = 0; gx < 4; gx++) for (let gy = 0; gy < 2; gy++) {
            const bx = 9.5 + gx * 3.5, by = 10.5 + gy * 3;
            R(bx, by, 2.1, 2.1, "#454d52");
            R(bx + 0.6, by, 0.9, 2.1, "#9a9386"); R(bx, by + 0.6, 2.1, 0.9, "#9a9386");
            setBox(X, Y, bx, by, 2.1, 2.1, 0.18, 0.35, 0.45, 0);
          }
          drip(8.5, 17, 1.2, 4.0, 0.09);
        }
      } else if (r() < 0.5) {
        const jx = 4 + Math.floor(r() * 24);
        R(jx, 2, 1, 28, "#e0d8c9"); setBox(X, Y, jx, 2, 1, 28, 0.47, 0, 0.90, 0);
      }
      R(0, 30, 32, 2, "#cfc7b7"); setBox(X, Y, 0, 30, 32, 2, 0.44, 0, 0.92, 0);
    } else if (kind === "house") { // low houses and villas: shuttered windows, a door on the ground floor
      mottle("#f6f1e6", 4);
      if (row === 0 && col % 3 === 0) {
        R(9, 6.5, 14, 1.5, "#dfd7c4"); setBox(X, Y, 9, 6.5, 14, 1.5, 0.78, 0, 0.84, 0);
        R(10, 8, 12, 24, "#6b4a2e"); setBox(X, Y, 10, 8, 12, 24, 0.44, 0, 0.66, 0);
        R(10.8, 14, 4.2, 6, "#5c3e25"); R(17, 14, 4.2, 6, "#5c3e25");
        R(10.8, 22, 4.2, 7.5, "#5c3e25"); R(17, 22, 4.2, 7.5, "#5c3e25");
        R(15.4, 8, 1.2, 24, "#4a3220"); setBox(X, Y, 15.4, 8, 1.2, 24, 0.36, 0, 0.72, 0);
        R(14.6, 19.5, 0.7, 1.6, "#c9a55b"); R(16.7, 19.5, 0.7, 1.6, "#c9a55b"); // brass handles
        R(11, 9, 10, 4, "#7590a0"); setBox(X, Y, 11, 9, 10, 4, 0.15, 1.0, 0.10, 0.12);
        R(13.5, 9, 0.7, 4, "#dfd6c5"); R(17.8, 9, 0.7, 4, "#dfd6c5");
        lit(11, 9, 10, 4, night);
        baseDamp();
      } else {
        R(4.5, 5.2, 23, 1.8, "#ddd4c1"); setBox(X, Y, 4.5, 5.2, 23, 1.8, 0.78, 0, 0.84, 0);
        R(9, 7, 14, 16, "#7590a0"); setBox(X, Y, 9, 7, 14, 16, 0.14, 1.0, 0.08, 0.15);
        R(9.8, 7.8, 3, 14, "rgba(255,255,255,0.10)");
        R(9, 14.3, 14, 1, "#e9e2d2"); setBox(X, Y, 9, 14.3, 14, 1, 0.72, 0, 0.65, 0);
        R(15.5, 7, 1, 16, "#e9e2d2"); setBox(X, Y, 15.5, 7, 1, 16, 0.72, 0, 0.65, 0);
        R(5, 7, 4, 16, "#386f58"); R(23, 7, 4, 16, "#386f58");
        setBox(X, Y, 5, 7, 4, 16, 0.74, 0, 0.68, 0); setBox(X, Y, 23, 7, 4, 16, 0.74, 0, 0.68, 0);
        for (let s = 8; s < 22; s += 1.5) {
          R(5.6, s, 2.8, 0.7, "#48856c"); R(23.6, s, 2.8, 0.7, "#48856c");
          setBox(X, Y, 5.6, s, 2.8, 0.7, 0.80, 0, 0.68, 0); setBox(X, Y, 23.6, s, 2.8, 0.7, 0.80, 0, 0.68, 0);
        }
        lit(9, 7, 14, 16, night);
        R(8, 23, 16, 2, "#d9cfbc"); setBox(X, Y, 8, 23, 16, 2, 0.86, 0, 0.82, 0);
        drip(8.5, 25, 1.2, 4.0, 0.10); drip(22.2, 25, 1.2, 3.5, 0.08);
        baseDamp();
      }
      R(0, 30, 32, 2, "rgba(0,0,0,0.08)"); setBox(X, Y, 0, 30, 32, 2, 0.48, 0, 0.88, 0);
    } else if (kind === "apt") { // apartment blocks: window bands, AC units, balconies
      mottle("#efebe3", 4);
      if (row === 0) {
        R(2, 8, 28, 24, "#5f7783"); setBox(X, Y, 2, 8, 28, 24, 0.14, 1.0, 0.10, 0.15);
        R(9, 11, 1, 21, "#cfd6d9"); R(22, 11, 1, 21, "#cfd6d9");
        R(2, 8, 28, 3, "#d8cfbe"); setBox(X, Y, 2, 8, 28, 3, 0.82, 0, 0.80, 0);
        lit(2, 11, 28, 21, true);
        baseDamp();
      } else {
        R(3, 6, 26, 15, "#7491a1"); setBox(X, Y, 3, 6, 26, 15, 0.14, 1.0, 0.08, 0.15);
        R(3.8, 6.8, 9, 4.5, "rgba(255,255,255,0.12)");
        for (const mx of [9.2, 15.5, 21.8]) {
          R(mx, 6, 0.9, 15, "#dcd6ca"); setBox(X, Y, mx, 6, 0.9, 15, 0.72, 0, 0.52, 0.55);
        }
        lit(3, 6, 26, 15, night);
        R(2, 21, 28, 3, "#d4ccbd"); setBox(X, Y, 2, 21, 28, 3, 0.86, 0, 0.82, 0);
        if (r() < 0.45) {
          R(22, 15, 6.4, 5, "#c5c5be"); setBox(X, Y, 22, 15, 6.4, 5, 0.92, 0, 0.45, 0.58);
          C(24.3, 17.5, 1.6, "#3a3e42");
          drip(23.5, 20, 1.2, 3.2, 0.12);
        }
        if (r() < 0.2) R(4, 10, 8, 6, ["#c0392b", "#2e86c1", "#e6b422"][col % 3]);
        drip(2.6, 24, 1.1, 3.8, 0.08); drip(28, 24, 1.1, 3.4, 0.08);
      }
      R(0, 30, 32, 2, "rgba(0,0,0,0.08)"); setBox(X, Y, 0, 30, 32, 2, 0.48, 0, 0.88, 0);
    } else { // glass: curtain wall with mullions and spandrels
      R(0, 0, 32, 32, "#7b99ad");
      const g = 140 + (r() * 30) | 0;
      R(1, 1, 30, 24, `rgb(${g - 60},${g - 25},${g})`);
      setBox(X, Y, 1, 1, 30, 24, 0.12, 1.0, 0.07, 0.18);
      R(1, 12.5, 30, 0.7, "#b6c5ce"); setBox(X, Y, 1, 12.5, 30, 0.7, 0.80, 0, 0.30, 0.82);
      R(0, 25, 32, 7, "#b4c3cc"); setBox(X, Y, 0, 25, 32, 7, 0.72, 0, 0.34, 0.72);
      R(0, 25, 32, 0.8, "#8c9ca6");
      R(15.4, 0, 1.2, 32, "#c7d2d9"); setBox(X, Y, 15.4, 0, 1.2, 32, 0.86, 0, 0.30, 0.82);
      R(0, 0, 1, 32, "#c7d2d9"); setBox(X, Y, 0, 0, 1, 32, 0.86, 0, 0.30, 0.82);
      lit(1, 1, 30, 24, night || row === 0);
      R(2.5, 2.5, 10, 4, "rgba(255,255,255,0.13)");
      R(18, 14.5, 8, 3, "rgba(255,255,255,0.09)");
    }
  }
  const t = (cv, cs = SRGBColorSpace, sz = S) => {
    const tx = new CanvasTexture(cv);
    tx.wrapS = tx.wrapT = RepeatWrapping;
    if (cs) tx.colorSpace = cs;
    tx.anisotropy = 4;
    tx.onUpdate = () => {
      tx.onUpdate = null;
      if (cv.width) { tx.image = { width: sz, height: sz }; cv.width = cv.height = 0; }
    };
    return tx;
  };
  let builtPbr = null;
  const ensurePbr = () => {
    if (builtPbr) return builtPbr;
    const pbrPx = kind === "glass" ? Math.min(px, 32) : Math.min(px, 64);
    const SP = pbrPx * 8, qp = pbrPx / 32, ps = SP / S, total = SP * SP;
    const H = new Uint8Array(total);
    const pD = new Uint8Array(total * 4);
    const br = Math.round(baseRough * 255);
    // Small 64x64 tileable plaster micro-grain for crisp stucco/lime-wash normal relief at 128-256 px/tile
    const GN = 64, gH = new Uint8Array(GN * GN), gR = new Int8Array(GN * GN);
    const grng = rng(seed + 77);
    for (let i = 0; i < GN * GN; i++) {
      const v = grng() - 0.5;
      gH[i] = Math.round((0.55 + v * 0.032) * 255);
      gR[i] = Math.round(v * 18);
    }
    if (kind === "glass") {
      H.fill(140);
      for (let i = 0; i < total; i++) { pD[i * 4 + 1] = br; pD[i * 4 + 3] = 255; }
    } else {
      for (let py = 0; py < SP; py++) {
        const gy = (py & 63) * GN, outRow = (SP - 1 - py) * SP;
        for (let px2 = 0; px2 < SP; px2++) {
          const gi = gy + (px2 & 63);
          H[py * SP + px2] = gH[gi];
          const o = (outRow + px2) * 4;
          pD[o + 1] = Math.max(20, Math.min(250, br + gR[gi]));
          pD[o + 3] = 255;
        }
      }
    }
    for (let k = 0; k < ops.length; k += 10) {
      const X = ops[k] * ps, Y = ops[k + 1] * ps, a = ops[k + 2], b = ops[k + 3], w = ops[k + 4], h = ops[k + 5];
      const hVal = ops[k + 6], winMask = ops[k + 7], rough = ops[k + 8], metal = ops[k + 9];
      const x0 = Math.max(0, Math.floor(X + a * qp)), y0 = Math.max(0, Math.floor(Y + b * qp));
      const x1 = Math.min(SP, Math.ceil(X + (a + w) * qp)), y1 = Math.min(SP, Math.ceil(Y + (b + h) * qp));
      const hv = hVal >= 0 ? Math.round(hVal * 255) : -1;
      const rm = winMask >= 0 ? Math.round(winMask * 255) : -1;
      const rg = rough >= 0 ? Math.round(rough * 255) : -1;
      const mt = metal >= 0 ? Math.round(metal * 255) : -1;
      for (let py = y0; py < y1; py++) {
        const outRow = (SP - 1 - py) * SP;
        for (let px2 = x0; px2 < x1; px2++) {
          if (hv >= 0) H[py * SP + px2] = hv;
          const o = (outRow + px2) * 4;
          if (rm >= 0) pD[o] = rm;
          if (rg >= 0) pD[o + 1] = rg;
          if (mt >= 0) pD[o + 2] = mt;
        }
      }
    }
    ops.length = 0;
    const nD = new Uint8Array(total * 4), str = 3.2 * (0.5 / 255);
    for (let py = 0; py < SP; py++) {
      const ym = (py - 1 + SP) % SP, yp = (py + 1) % SP, outRow = (SP - 1 - py) * SP;
      for (let px2 = 0; px2 < SP; px2++) {
        const xm = (px2 - 1 + SP) % SP, xp = (px2 + 1) % SP;
        const dx = (H[py * SP + xp] - H[py * SP + xm]) * str;
        const dy = (H[yp * SP + px2] - H[ym * SP + px2]) * str;
        const inv = 1 / Math.hypot(dx, dy, 1);
        const o = (outRow + px2) * 4;
        nD[o] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
        nD[o + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
        nD[o + 2] = Math.round((inv * 0.5 + 0.5) * 255);
        nD[o + 3] = 255;
      }
    }
    free(H);
    const dt = (d) => {
      const tx = new DataTexture(d, SP, SP);
      tx.wrapS = tx.wrapT = RepeatWrapping;
      tx.generateMipmaps = true;
      tx.minFilter = LinearMipmapLinearFilter;
      tx.magFilter = LinearFilter;
      tx.anisotropy = 4;
      tx.needsUpdate = true;
      releaseTexCpu(tx, true);
      return tx;
    };
    builtPbr = { normal: dt(nD), pbr: dt(pD) };
    if (map.userData.shared) { builtPbr.normal.userData.shared = true; builtPbr.pbr.userData.shared = true; }
    map.userData.facadeNormal = builtPbr.normal;
    map.userData.facadePbr = builtPbr.pbr;
    return builtPbr;
  };
  const map = t(c, SRGBColorSpace, S), litTex = t(l, SRGBColorSpace, SL);
  map.userData.facadePbrInit = ensurePbr;
  map.userData.facadeKind = kind;
  linkFacadeDispose(map, () => builtPbr);
  return { map, lit: litTex };
}
const facadeCache = new WeakMap();
/** Share deterministic facade atlases per WebGL renderer so scene switches and street tiles reuse GPU textures. */
function cachedFacade(renderer, kind, px, seed, aniso = 4) {
  const pxDraw = kind === "shop" ? px : Math.min(px, 128);
  if (!renderer) {
    const f = facade(kind, pxDraw, seed);
    f.map.anisotropy = f.lit.anisotropy = aniso;
    return f;
  }
  let byKey = facadeCache.get(renderer);
  if (!byKey) facadeCache.set(renderer, (byKey = new Map()));
  const key = `${kind}|${pxDraw}|${seed}`;
  let f = byKey.get(key);
  if (!f) {
    f = facade(kind, pxDraw, seed);
    f.map.anisotropy = f.lit.anisotropy = aniso;
    f.map.userData.shared = true;
    f.lit.userData.shared = true;
    if (renderer.isWebGLRenderer && !renderer.getContext?.()?.isContextLost?.()) {
      try { renderer.initTexture(f.map); renderer.initTexture(f.lit); } catch { /* uploaded on first draw */ }
    }
    byKey.set(key, f);
  }
  return f;
}
function disposeFacadeCache(renderer) {
  const byKey = renderer && facadeCache.get(renderer);
  if (!byKey) return;
  facadeCache.delete(renderer);
  for (const f of byKey.values()) { f.map.dispose(); f.lit.dispose(); }
}
/** Slice the 5×512 Sobel PBR map bakes across yieldFn() turns before first compile so startup never stalls synchronously. */
async function prewarmPbr(facadeMats, yieldFn) {
  if (!facadeMats) return;
  const seen = new Set();
  for (const m of facadeMats) {
    const init = m?.map?.userData?.facadePbrInit || m?.userData?.facadePbrInit;
    if (!init || seen.has(init)) continue;
    seen.add(init);
    init();
    if (yieldFn) await yieldFn();
  }
}
/** Roof sheets: tile rows across, a faint joint along (u, v in metres; tôn swaps them so its ridges run down the slope). */
function roofTex() {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const x = c.getContext("2d");
  x.fillStyle = "#f2f2f2"; x.fillRect(0, 0, 64, 64);
  for (let k = 0; k < 4; k++) { x.fillStyle = "#b9b9b9"; x.fillRect(0, k * 16 + 12, 64, 4); x.fillStyle = "#ffffff"; x.fillRect(0, k * 16, 64, 3); }
  for (let k = 0; k < 4; k++) { x.fillStyle = "#d6d6d6"; x.fillRect(k * 16 + ((k % 2) * 8), 0, 2, 64); }
  const tx = new CanvasTexture(c); tx.wrapS = tx.wrapT = RepeatWrapping; tx.colorSpace = SRGBColorSpace; tx.repeat.set(1 / 1.6, 1 / 1.2);
  return tx;
}
function noiseTex(seed, base = 238, amp = 22) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const x = c.getContext("2d"), r = rng(seed), img = x.createImageData(128, 128);
  for (let i = 0; i < 128 * 128; i++) { const v = base + (r() - 0.5) * amp; img.data.set([v, v, v * 0.98, 255], i * 4); }
  x.putImageData(img, 0, 0);
  for (let k = 0; k < 40; k++) { x.fillStyle = `rgba(120,100,70,${0.03 + r() * 0.05})`; x.beginPath(); x.arc(r() * 128, r() * 128, 4 + r() * 14, 0, 6.3); x.fill(); }
  const tx = new CanvasTexture(c); tx.wrapS = tx.wrapT = RepeatWrapping; tx.colorSpace = SRGBColorSpace;
  return tx;
}

const COLONIAL_WIKI = new Set(["Q428129", "Q2227270", "Q1949129", "Q2227195", "Q2756351", "Q1186043", "Q10743330", "Q1923783", "Q5370414"]);
const FACADE_KIT = /^(no|mr|tw|co)_/; // facade and roof modules: the building's box casts their shadow

// --- building materials: a see-through hole between the camera and the player (dithered) ----------------------------
const HOLE = { uEye: { value: new Vector3() }, uFocus: { value: new Vector3() }, uHole: { value: 0 }, uClear: { value: 0 } }; // (uClear: 0 … 1, a flight comes down through the crowns: they open wider round the eye, flight.js; uHole 0: off, the camera arm stops short of buildings instead: mode.js)
// The eye (w: uClear), and what it looks at, some 50, 100 and 150 ms ago: a tall prop is whole or gone, and passes from one to the other as these
// say so one after another. Fading by its distance alone, a post that happened to stand 0.9 m off the look stayed a column of dots for good.
Object.assign(HOLE, { uHoleRest: LODU.uLodRest, uPast: { value: [0, 1, 2].map(() => new Vector4()) }, uPastTo: { value: [0, 1, 2].map(() => new Vector3()) } });
const PAST_MS = 50, eyes = []; // [ms, eye, to] of the last frames, the oldest first
/** The look moves on to `eye` → `to`: what the last frame had is remembered. */
function lookFrom(eye, to, now = performance.now()) {
  const q = eyes.length > 40 ? eyes.shift() : [0, new Vector4(), new Vector3()];
  q[0] = now; q[1].copy(HOLE.uEye.value); q[1].w = HOLE.uClear.value; q[2].copy(HOLE.uFocus.value); eyes.push(q);
  for (let k = 0; k < 3; k++) { let i = eyes.length - 1; while (i > 0 && now - eyes[i][0] < PAST_MS * (k + 1) - 8) i--; HOLE.uPast.value[k].copy(eyes[i][1]); HOLE.uPastTo.value[k].copy(eyes[i][2]); }
  HOLE.uEye.value.copy(eye); HOLE.uFocus.value.copy(to);
}
const SUNU = { uSunDir: { value: new Vector3(0.4, 0.8, 0.3) }, uSunColor: { value: new Color("#fff1d6") }, uSunUp: { value: 1 } };
// G1.6: the box version of a kit house (vertices with kitc, geom.js) is dropped within uKit.z m of uKit.xy, where the
// kit's modules draw it (the shadow pass keeps the boxes: the house's volume casts the shadow)
const KITU = { uKit: { value: new Vector3(0, 0, 0) } };
// weathering in world space (no texture, a few ALU): rain streaks down the walls, broad damp blotches and a slight
// brown-grey cast, strongest on light walls; a lime wash in Hà Nội or Sài Gòn is never one clean colour
const GRIME = `float gmH(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float gmN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gmH(i), gmH(i + vec2(1.0, 0.0)), f.x), mix(gmH(i + vec2(0.0, 1.0)), gmH(i + vec2(1.0, 1.0)), f.x), f.y); }
vec3 grime(vec3 c, vec3 w) {
  float u = w.x + w.z, blot = gmN(w.xz * 0.11 + w.y * 0.07) * 0.6 + gmN(vec2(u * 0.9, w.y * 0.45)) * 0.4;
  float streak = smoothstep(0.62, 0.95, gmN(vec2(u * 4.3, w.y * 0.12))) * smoothstep(0.35, 0.8, gmN(vec2(u * 0.7, w.y * 0.6 + 3.1)));
  float k = smoothstep(0.08, 0.45, dot(c, vec3(0.3, 0.59, 0.11))); // (linear light: a cream wall ≈ 0.7)
  vec3 dirt = vec3(dot(c, vec3(0.3, 0.59, 0.11))) * vec3(0.95, 0.91, 0.84);
  return mix(c, dirt, k * (0.09 + 0.16 * blot)) * (1.0 - k * (0.11 * blot + 0.15 * streak));
}`;
// tree crowns (green vertices of the tree material): leaf clusters of light and shade instead of flat facets, and a
// ragged outline where the crown turns away from the eye (fragments dropped by a noise that rises toward the rim)
const LEAFY = `
bool leaf = false; vec3 lw = vWp * 2.1;
#ifndef FLAT_SHADED
if (vLeaf > 0.5) {
  leaf = true;
  float lc = gmN(lw.xz + lw.y * 1.7) * 0.55 + gmN(lw.zy * 1.9 + lw.x) * 0.45;
  diffuseColor.rgb *= 0.72 + 0.5 * lc;
  float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
  if (gmN(vWp.xy * 3.7 + vWp.z * 2.3) * 0.5 + lc * 0.5 < rim * rim * rim * 0.9 - 0.1) discard;
}
#endif
if (vLeaf > 0.5) { // leaves dissolve (dithered) round the eye (gone within 2.6 m, whole from 4.0 m) and on the sightline to
  // the player (a tight 1.8 m tube growing slightly toward the player, using non-inverted smoothstep + max(tp, 0) so
  // edge0 <= edge1 always holds in GLSL, keeping nearby sidewalk trees intact during 360 camera orbits)
  vec3 ab = uFocus - uEye; float L = length(ab); vec3 d = ab / max(L, 0.001); float tp = dot(vWp - uEye, d); float tp0 = max(tp, 0.0);
  float line = tp > 0.0 && tp < L - 1.0 ? (1.0 - smoothstep(1.8 + 0.06 * tp0, 2.8 + 0.08 * tp0, length(vWp - uEye - d * tp))) * (1.0 - smoothstep(L - 2.2, L - 1.0, tp)) * (1.0 - uClear) : 0.0; // (a soft end: a bough across it is not cut through)
  // and a canopy directly over the camera eye (tight 3.2..4.8 m column above eye.y + 0.25..1.4 so nearby street canopies
  // never shimmer or dissolve horizontally while orbiting)
  float over = vWp.y > uEye.y + 0.25 ? (1.0 - smoothstep(3.2, 4.8, length(vWp.xz - uEye.xz))) * smoothstep(uEye.y + 0.25, uEye.y + 1.4, vWp.y) : 0.0;
  float gone = max(max(1.0 - smoothstep(2.6 + 6.4 * uClear, 4.0 + 10.0 * uClear, distance(vWp, uEye)), line), over);
  gone = mix(gone, step(0.5, gone), uHoleRest); // (the soft edge is for a camera on the move: at rest it settles as the levels' fade does, assets.js lodRest; a band of dots stood in the crowns)
  // (interleaved gradient noise, Jimenez 2014: a fine grain instead of the 4 × 4 ordered pattern's coarse stipple; no
  // texture, no GPU memory)
  if (gone > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
}`;
// (and their lighting: the facet's normal bent by the same clusters, so the sun dapples the crown instead of
// lighting it plane by plane; plus backlit chlorophyll subsurface scattering when the sun is up)
const LEAFN = `
if (leaf) normal = normalize(normal + (vec3(gmN(lw.xy * 1.3), gmN(lw.yz * 1.3 + 5.0), gmN(lw.zx * 1.3 + 9.0)) - 0.5) * 1.4);
if (vLeaf > 0.5) {
  vec3 leafUpV = normalize(viewMatrix[1].xyz);
  float leafNy = dot(normal, leafUpV);
  float leafBias = smoothstep(0.25, -0.85, leafNy);
  normal = normalize(normal + leafUpV * (leafBias * (0.65 - min(leafNy, 0.0) * 1.15)));
}`;
const LEAFS = `
#include <lights_fragment_end>
if (vLeaf > 0.5 && uSunUp > 0.01) {
  vec3 sssV = normalize(cameraPosition - vWp);
  vec3 sssNw = normalize(vec3(dot(viewMatrix[0].xyz, normal), dot(viewMatrix[1].xyz, normal), dot(viewMatrix[2].xyz, normal)));
  vec3 sssH = normalize(uSunDir + sssNw * 0.35);
  float sssBack = pow(clamp(dot(sssV, -sssH), 0.0, 1.0), 3.0);
  float sssRim = pow(max(0.0, 1.0 - abs(dot(sssNw, sssV))), 1.5);
  float sssUp = 0.5 + 0.5 * clamp(-dot(sssNw, uSunDir) * 0.5 + 0.5, 0.0, 1.0);
  float sssCanopy = smoothstep(0.0, 0.65, -sssV.y);
  vec3 sssCol = diffuseColor.rgb * vec3(1.10, 1.32, 0.48);
  reflectedLight.directDiffuse += sssCol * uSunColor * (0.62 * sssBack + 0.16 * sssRim * sssUp + 0.24 * sssCanopy) * uSunUp;
  reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.42, 0.56, 0.22) * (0.08 + 0.22 * sssCanopy) * uSunUp;
  reflectedLight.directSpecular *= 0.2; // (a leaf's wax glints, it is no mirror: at full strength a crown against the sun went white)
}`;
// --- tall props (trees with their whitewash, lamp and sign posts, poles, traffic lights, parasols, stalls): one that
// stands between the camera and the player, or round the camera, fades whole (dithered, over 0.15 s: uPast) by the plan distance of its foot
// to the sightline, so no base, collar or board is left hanging; not where the sightline passes well over it (an air
// view) nor under its foot (a lamp on a bridge above), nor in the first person (gpu.js seeGone: its TSL version), nor from a flight 18 m
// off and more (uClear, coming in from 6 m): at its speed a tree beside the way was gone and back within 0.1 s
const SEE = `float seeAt(vec3 o, vec4 r, vec3 eye, vec3 to, float clear) { // (r: whole within r.x + r.y t m of the sightline, t m along it, nothing beyond r.z + r.w t)
  vec2 ab = to.xz - eye.xz, p = o.xz - eye.xz; float L = length(ab), tp = dot(p, ab / max(L, 0.001)), t = clamp(tp, 0.0, L);
  float y = mix(eye.y, to.y, t / max(L, 0.001)) - o.y;
  return step(0.5, (1.0 - smoothstep(r.x + r.y * t, r.z + r.w * t, length(p - ab / max(L, 0.001) * t))) * (1.0 - smoothstep(L - 0.4, L - 0.25, tp))
    * smoothstep(-4.0, -2.5, y) * (1.0 - smoothstep(7.0, 10.0, y)) * smoothstep(1.0, 2.0, L) * (1.0 - clear));
}
float seeGone(vec3 o, vec4 r) { float g = seeAt(o, r, uEye, uFocus, uClear); for (int k = 0; k < 3; k++) g += seeAt(o, r, uPast[k].xyz, uPastTo[k], uPast[k].w); g *= 0.25; return mix(g, step(0.5, g), uHoleRest); }`; // (at rest a thing is there or not: half gone it stood as a grid of dots)
/** The same for whoever draws something that goes with such a prop (systems/blobs.js): 0 there … 1 gone, for a foot at x, y, z; r: seeOf. */
const seeGone = (x, y, z, r) => { let g = seeAt(x, y, z, r); for (let k = 0; k < 3; k++) g += seeAt(x, y, z, r, HOLE.uPast.value[k], HOLE.uPastTo.value[k], HOLE.uPast.value[k].w); g /= 4; return g + ((g >= 0.5 ? 1 : 0) - g) * HOLE.uHoleRest.value; };
const seeAt = (x, y, z, r, eye = HOLE.uEye.value, to = HOLE.uFocus.value, clear = HOLE.uClear.value) => {
  const ss = (a, b, q) => { const t = Math.max(0, Math.min(1, (q - a) / (b - a))); return t * t * (3 - 2 * t); }, bx = to.x - eye.x, bz = to.z - eye.z, L = Math.hypot(bx, bz), k = Math.max(L, 0.001), px = x - eye.x, pz = z - eye.z, tp = (px * bx + pz * bz) / k, t = Math.max(0, Math.min(L, tp)), h = eye.y + ((to.y - eye.y) * t) / k - y;
  const g = (1 - ss(r[0] + r[1] * t, r[2] + r[3] * t, Math.hypot(px - (bx / k) * t, pz - (bz / k) * t))) * (1 - ss(L - 0.4, L - 0.25, tp)) * ss(-4, -2.5, h) * (1 - ss(7, 10, h)) * ss(1, 2, L) * (1 - clear);
  return g >= 0.5 ? 1 : 0;
};
/** How near to the look things of material m fade, or null: they do not. */
const seeOf = (m) => { const g = (Array.isArray(m) ? m[0] : m)?.userData?.gm; return g?.see ? (g.wind || g.leafy ? SEE_TREE : g.slim ? SEE_SLIM : SEE_R) : null; };
const SEE_R = [1.3, 0, 2.1, 0], SEE_SLIM = [0.7, 0, 1.1, 0] /* a sign on its post: half a plate and half a person; at SEE_R it stood half dissolved beside the view */, SEE_TREE = [1.8, 0.06, 2.8, 0.08]; // (a tree as far as its leaves do, LEAFY: its trunk is thick)
/** Patch a shader so; flag: a batch's instances say in their first texel's w whether they are such props (systems/kit.js). */
function seePatch(s, flag = false, r = SEE_R) {
  const glsl = (q) => q.map((x) => x.toFixed(2)).join(", ");
  if (s.vertexShader.includes("seeGone(")) return;
  Object.assign(s.uniforms, HOLE);
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform vec3 uEye;\nuniform vec3 uFocus;\nuniform float uClear;\nuniform vec4 uPast[3];\nuniform vec3 uPastTo[3];\nuniform float uHoleRest;\nvarying float vGone;\n" + SEE)
    .replace("#include <project_vertex>", `#include <project_vertex>
{ vec4 so = vec4(0.0, 0.0, 0.0, 1.0), sr = vec4(${glsl(r)});
#ifdef USE_BATCHING
so = batchingMatrix * so;${flag ? `
int si = int(getIndirectIndex(gl_DrawID)); float sw = texelFetch(uBatchData, ivec2((si & 1023) * 4, si >> 10), 0).w; // (0 no such prop, 1 one, 2 a slim one: systems/kit.js)
if (sw > 1.5) sr = vec4(${glsl(SEE_SLIM)});` : ""}
#elif defined(USE_INSTANCING)
so = instanceMatrix * so;
#endif
vGone = seeGone((modelMatrix * so).xyz, sr);${flag ? `
#ifdef USE_BATCHING
vGone *= min(sw, 1.0);
#endif` : ""}
}`);
  s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vGone;")
    .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nif (vGone > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;");
}
/** Is geometry g such a prop: over head height and slim, or a plant (a forest stand and a house are places, not props). */
function tallProp(g) {
  if (!g.boundingBox) g.computeBoundingBox();
  const { min, max } = g.boundingBox;
  return max.y > 1.7 && Math.max(max.x - min.x, max.z - min.z) < (g.attributes.wind ? 16 : 4);
}
const seen = [new WeakMap(), new WeakMap()]; // (wide, slim)
/** The material (or list of them) of a tall prop: a copy of m that fades between the camera and the player. */
function seeThrough(m, slim = false) {
  if (Array.isArray(m)) return m.map((q) => seeThrough(q, slim));
  const had = seen[+slim]; if (had.has(m)) return had.get(m);
  const t = preserveGm(m).clone();
  t.onBeforeCompile = (s, r) => { m.onBeforeCompile(s, r); seePatch(s, false, m.userData.gm?.wind ? SEE_TREE : slim ? SEE_SLIM : SEE_R); };
  t.customProgramCacheKey = () => `${m.customProgramCacheKey()}|see${slim ? 1 : ""}`;
  t.onBeforeRender = m.onBeforeRender;
  t.userData.gm = { ...t.userData.gm, see: HOLE, slim };
  m.addEventListener("dispose", () => t.dispose());
  had.set(m, t);
  return track(preserveGm(t));
}
/** A copy of material m that fades whole by the same dither as those props, as far as u.value says: 0 there … 1 gone (live.js: the player's wrecked bicycle is taken away). WebGL only: ?gpu=webgpu shows it whole to the end. */
function fading(m, u) {
  const t = preserveGm(m).clone();
  t.onBeforeCompile = (s, r) => { m.onBeforeCompile?.(s, r); s.uniforms.uGone = u; s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uGone;").replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nif (uGone > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;"); };
  t.customProgramCacheKey = () => `${m.customProgramCacheKey?.() ?? ""}|gone`;
  t.onBeforeRender = m.onBeforeRender;
  return preserveGm(t);
}
/** The see-through hole (and, tag "box", the kit-house drop; tag "kit", the kit paints; facade PBR + Interior Mapping). */
function holed(m, tag = "", leafy = false, opts = {}) {
  if (typeof tag === "object" && tag !== null) { opts = tag; tag = opts.tag || ""; leafy = !!opts.leafy; }
  const useLod = opts.lod ?? (tag === "box" || leafy), useHole = !!opts.hole || HOLE.uHole.value > 0.5;
  const facInit = m.map?.userData?.facadePbrInit || null;
  const facPbr = m.map?.userData?.facadePbr || null, facNrm = m.map?.userData?.facadeNormal || null;
  const hasFacPbr = !!(facInit || facPbr);
  const hasGlassPbr = !!(hasFacPbr && m.map?.userData?.facadeKind === "glass");
  if (tag === "kit") rmBind(m);
  const batchU = { value: m.userData?.uBatchData || null };
  if (tag === "kit" || useLod) {
    const prevRender = m.onBeforeRender;
    m.onBeforeRender = function (...a) {
      if (this.userData?.uBatchData !== undefined) batchU.value = this.userData.uBatchData;
      prevRender?.apply(this, a);
    };
  }
  m.onBeforeCompile = (s) => {
    if (tag === "kit") { // the kit's paints; at night a seeded half of the dark glass (per instance and floor) lit warm
      kitPatch(s);
      Object.assign(s.uniforms, NIGHT);
      const hasVKlV = s.vertexShader.includes("varying float vKl;");
      s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>${hasVKlV ? "" : "\nvarying float vKl;"}`)
        .replace("#include <project_vertex>", `#include <project_vertex>
#ifdef USE_BATCHING
vKl = step(0.5, fract(sin(dot(batchingMatrix[3].xz + floor(position.y / 3.0) * 7.31, vec2(12.9898, 78.233))) * 43758.5));
#elif defined(USE_INSTANCING)
vKl = step(0.5, fract(sin(dot(instanceMatrix[3].xz + floor(position.y / 3.0) * 7.31, vec2(12.9898, 78.233))) * 43758.5));
#else
vKl = 0.0;
#endif
vKl *= step(tint, 0.5); // (glass only: a dark blue car or a black scooter is no lit window)`);
      const hasVKlF = s.fragmentShader.includes("varying float vKl;");
      const hasULamps = s.fragmentShader.includes("uniform float uLamps;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>${hasVKlF ? "" : "\nvarying float vKl;"}${hasULamps ? "" : "\nuniform float uLamps;"}`)
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n{ vec3 kc = pow(max(vColor.rgb, 0.0), vec3(0.4545)); float kl = dot(kc, vec3(0.3, 0.59, 0.11)); totalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * 0.6 * uLamps * vKl * step(kl, 0.16) * step(kc.r + 0.04, kc.b); }");
    }
    if (useHole || leafy) Object.assign(s.uniforms, HOLE);
    if (tag !== "kit" && useLod) lodPatch(s, tag === "box"); // (only when LOD crossfading is active; avoids discarding on plain tiles so Early-Z holds)
    if (tag === "kit" || useLod) {
      if (m.userData?.uBatchData) batchU.value = m.userData.uBatchData;
      s.uniforms.uBatchData ??= batchU;
      if (!s.vertexShader.includes("uBatchData")) {
        s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n#ifdef USE_BATCHING\nuniform highp sampler2D uBatchData;\n#endif");
        if (tag === "kit") {
          s.vertexShader = s.vertexShader.replace("#include <color_vertex>", `#include <color_vertex>
#ifdef USE_BATCHING
{
  int bIdx = int(getIndirectIndex(gl_DrawID));
  ivec2 bSz = textureSize(uBatchData, 0);
  if (bSz.x > 1) {
    int bx = (bIdx & 1023) * 4, by = bIdx >> 10;
    vec3 bPA = texelFetch(uBatchData, ivec2(bx, by), 0).rgb;
    vec3 bPB = texelFetch(uBatchData, ivec2(bx + 1, by), 0).rgb;
    vColor.rgb *= tint < 0.5 ? vec3(1.0) : tint < 1.5 ? bPA : bPB;
  }
}
#endif`);
        }
        if (s.vertexShader.includes("vLodT")) {
          s.vertexShader = s.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
#ifdef USE_BATCHING
{
  int bIdx = int(getIndirectIndex(gl_DrawID));
  ivec2 bSz = textureSize(uBatchData, 0);
  if (bSz.x > 1) {
    int bx = (bIdx & 1023) * 4, by = bIdx >> 10;
    vec4 bLod = texelFetch(uBatchData, ivec2(bx + 2, by), 0);
    bool bpv = bLod.y < -1.5 || bLod.w < -1.5; vec4 blf = abs(bLod);
    vec3 blo = (modelMatrix * batchingMatrix * vec4(bpv ? transformed : vec3(0.0), 1.0)).xyz;
    float bd = distance(cameraPosition, blo);
    float bfi = blf.y > 1.5 ? clamp((bd - blf.x) / (blf.y - blf.x), 0.0, 1.0) : 1.0;
    float bfo = blf.w > 1.5 ? clamp((bd - blf.z) / (blf.w - blf.z), 0.0, 1.0) : 0.0;
    bfi = mix(bfi, step(0.5, bfi), uLodRest); bfo = mix(bfo, step(0.5, bfo), uLodRest);
    vLodT = bfo > 0.0 ? -bfo : bfi;
  }
}
#endif`);
        }
      }
    }
    if (tag === "box") {
      Object.assign(s.uniforms, KITU);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 kitc;\nuniform vec3 uKit;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nif (distance(kitc * " + KITC_M.toFixed(1) + ", uKit.xy) < uKit.z) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);");
    }
    if (leafy) { // (a leaf: the green of the vertex colour itself, before an instance's tint: a red bàng crown stays leafy, and its tint
      // (flora.js redBang) turns its leaves rust red at their own shade instead of multiplying the green into olive brown)
      Object.assign(s.uniforms, SUNU);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vLeaf;")
        .replace("#include <color_vertex>", "#include <color_vertex>\n#ifdef USE_COLOR\nvLeaf = float(color.g > color.r * 1.23 && color.g > color.b * 1.23);\n#ifdef USE_INSTANCING_COLOR\nif (vLeaf > 0.5 && instanceColor.r > instanceColor.g * 1.3) vColor.rgb = vec3(0.34, 0.033, 0.006) * (0.6 + 7.0 * dot(color.rgb, vec3(0.3, 0.59, 0.11)));\nelse if (instanceColor.r > instanceColor.g * 1.3) vColor.rgb = color.rgb; // (its bark keeps its own colour)\n#endif\n#else\nvLeaf = 0.0;\n#endif");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vLeaf;\nuniform vec3 uSunDir;\nuniform vec3 uSunColor;\nuniform float uSunUp;")
        .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>" + LEAFN)
        .replace("#include <lights_fragment_end>", LEAFS);
    }
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWp;")
      .replace("#include <project_vertex>", `#include <project_vertex>
#ifdef USE_BATCHING
vWp = (modelMatrix * batchingMatrix * vec4(transformed, 1.0)).xyz;
#elif defined(USE_INSTANCING)
vWp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif`);
    const isStdPbr = hasFacPbr && (s.shaderID === "standard" || s.shaderID === "physical");
    const isGlassPbr = hasGlassPbr && isStdPbr;
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vWp;\n" + (useHole || leafy ? "uniform vec3 uEye;\nuniform vec3 uFocus;\nuniform float uHole;\nuniform float uClear;\n" : "") + (leafy ? "uniform float uHoleRest;\n" : "") + (isStdPbr ? "uniform sampler2D uFacPbr;\nuniform sampler2D uFacNrm;\n" : "") + (isGlassPbr ? "uniform float uGlOn;\nuniform sampler2D uGlAlb;\nuniform sampler2D uGlNrm;\nuniform sampler2D uGlOrm;\n" : "") + GRIME)
      .replace("#include <color_fragment>", "#include <color_fragment>\n" + (leafy ? "if (vLeaf < 0.5) diffuseColor.rgb = grime(diffuseColor.rgb, vWp);" + LEAFY : "diffuseColor.rgb = grime(diffuseColor.rgb, vWp);"));
    if (isStdPbr) {
      const built = facInit ? facInit() : { normal: facNrm, pbr: facPbr };
      Object.assign(s.uniforms, { uFacPbr: { value: built.pbr }, uFacNrm: { value: built.normal } });
      if (isGlassPbr) Object.assign(s.uniforms, { uGlOn: WORLD_PBR.on, uGlAlb: WORLD_PBR.glass.albedo, uGlNrm: WORLD_PBR.glass.normal, uGlOrm: WORLD_PBR.glass.orm });
      s.fragmentShader = s.fragmentShader
        .replace("#include <color_fragment>", `#include <color_fragment>
vec3 fPbr = vec3(0.0, 0.85, 0.0);
float fWin = 0.0, fRoomGlow = 1.0;
vec3 fTw = vec3(1.0, 0.0, 0.0), fBw = vec3(0.0, 1.0, 0.0);
#if defined(STANDARD) && defined(USE_MAP)
fPbr = texture2D(uFacPbr, vMapUv).rgb;
fWin = smoothstep(0.25, 0.65, fPbr.r);
{ vec3 dp1 = dFdx(vWp), dp2 = dFdy(vWp); vec2 duv1 = dFdx(vMapUv), duv2 = dFdy(vMapUv);
  float det = duv1.x * duv2.y - duv1.y * duv2.x;
  vec3 Nw = normalize(cross(dp1, dp2) + 1e-9);
  vec3 Vw = vWp - cameraPosition;
  if (dot(Nw, Vw) > 0.0) Nw = -Nw;
  if (abs(det) > 1e-8) {
    float sg = det > 0.0 ? 1.0 : -1.0;
    fTw = normalize((dp1 * duv2.y - dp2 * duv1.y) * sg + 1e-9);
    fBw = normalize((dp2 * duv1.x - dp1 * duv2.x) * sg + 1e-9);
  } else { fTw = normalize(cross(vec3(0.0, 1.0, 0.0), Nw) + 1e-9); fBw = normalize(cross(Nw, fTw)); }
  if (fWin > 0.01) {
    vec3 rd = vec3(dot(Vw, fTw), dot(Vw, fBw), dot(Vw, Nw));
    float isShop = 1.0 - smoothstep(4.2, 4.8, vWp.y);
    vec2 rScale = mix(vec2(8.0, 8.0), vec2(5.5, 4.0), isShop);
    vec2 cellUV = fract(vMapUv * rScale), roomId = floor(vMapUv * rScale) + floor(vWp.xz * 0.17);
    float rh = gmH(roomId), rh2 = fract(rh * 4.3), depth = 0.55 + 0.35 * rh;
    vec3 p0 = vec3(cellUV, 0.0);
    float tx = ((rd.x > 0.0 ? 1.0 : 0.0) - p0.x) / (rd.x > 0.0 ? max(rd.x, 1e-4) : min(rd.x, -1e-4));
    float ty = ((rd.y > 0.0 ? 1.0 : 0.0) - p0.y) / (rd.y > 0.0 ? max(rd.y, 1e-4) : min(rd.y, -1e-4));
    float tz = (-depth - p0.z) / min(rd.z, -1e-4);
    float tHit = min(min(tx, ty), tz);
    vec3 hp = p0 + rd * tHit;
    bool hitBack = tz <= tx && tz <= ty, hitCeil = !hitBack && ty <= tx && rd.y > 0.0, hitFloor = !hitBack && ty <= tx && rd.y <= 0.0;
    vec3 aptWall = mix(mix(vec3(0.56, 0.50, 0.43), vec3(0.41, 0.48, 0.55), step(0.35, rh)), vec3(0.47, 0.54, 0.49), step(0.72, rh2));
    vec3 shopWall = mix(vec3(0.68, 0.54, 0.36), vec3(0.76, 0.62, 0.44), rh2);
    vec3 wallCol = mix(aptWall, shopWall, isShop);
    vec3 backCol = wallCol * (0.72 + 0.28 * smoothstep(0.0, 0.2, hp.y));
    float shopShelf = isShop * step(hp.y, 0.38) * step(0.14, hp.x) * step(hp.x, 0.86);
    backCol = mix(backCol, vec3(0.36, 0.22, 0.14) * (0.8 + 0.35 * step(0.5, fract(hp.x * 8.0))), shopShelf * 0.72);
    vec3 surfCol = hitBack ? backCol
      : hitCeil ? mix(vec3(0.75, 0.72, 0.66), vec3(0.86, 0.80, 0.68), isShop)
      : hitFloor ? mix(vec3(0.28, 0.23, 0.19), vec3(0.38, 0.32, 0.25), isShop) : wallCol * 0.62;
    float blind = step(0.35, fract(rh * 7.3)) * step(1.0 - (0.18 + 0.22 * fract(rh * 3.1)), hp.y) * (1.0 - isShop * 0.85);
    vec3 blindCol = mix(vec3(0.78, 0.72, 0.60), vec3(0.84, 0.66, 0.58), step(0.5, fract(rh * 9.7)));
    surfCol = mix(surfCol, blindCol, blind * 0.45);
    float cAO = smoothstep(0.0, 0.18, min(min(hp.x, 1.0 - hp.x), min(hp.y, 1.0 - hp.y)) + (hitBack ? 0.05 : 0.12));
    float atten = exp(-tHit * 0.85) * (0.55 + 0.45 * cAO);
    float lamp = hitCeil ? smoothstep(mix(0.28, 0.38, isShop), 0.12, length(hp.xz - vec2(0.5, -depth * 0.5))) : 0.0;
    float ndotv = clamp(-rd.z / max(length(rd), 1e-4), 0.0, 1.0), fresnel = pow(1.0 - ndotv, 3.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(surfCol * atten * mix(0.55, 0.65, isShop), diffuseColor.rgb * 0.85, fresnel), fWin * 0.82);
    fRoomGlow = min(1.45, (0.38 + 0.62 * atten) + lamp * mix(0.95, 1.05, isShop));
  }
}
${isGlassPbr ? `if (uGlOn > 0.5) {
  vec2 gUv = vMapUv * 4.4;
  vec3 gAlb = texture2D(uGlAlb, gUv).rgb / 0.925;
  float gAo = texture2D(uGlOrm, gUv).r;
  diffuseColor.rgb *= mix(vec3(1.0), gAlb * mix(1.0, gAo, 0.35), 0.25 + 0.65 * fWin);
}` : ""}
#endif`)
        .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>
#if defined(STANDARD) && defined(USE_MAP)
roughnessFactor = clamp(fPbr.g, 0.04, 1.0);
metalnessFactor = clamp(fPbr.b, 0.0, 1.0);
${isGlassPbr ? `if (uGlOn > 0.5) {
  vec3 gOrm = texture2D(uGlOrm, vMapUv * 4.4).rgb;
  roughnessFactor = clamp(mix(fPbr.g, fPbr.g * (0.45 + 1.1 * gOrm.g), 0.85), 0.04, 1.0);
  metalnessFactor = clamp(mix(fPbr.b, max(fPbr.b, gOrm.b * 0.65), 0.25 + 0.75 * fWin), 0.0, 1.0);
}` : ""}
#endif`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
#if defined(STANDARD) && defined(USE_MAP)
{ vec3 fn = texture2D(uFacNrm, vMapUv).xyz * 2.0 - 1.0;
  ${isGlassPbr ? `if (uGlOn > 0.5) {
    vec3 gn = texture2D(uGlNrm, vMapUv * 4.4).xyz * 2.0 - 1.0;
    fn.xy += gn.xy * (0.45 + 0.35 * fWin);
  }` : ""}
  vec3 fnW = (fTw * fn.x + fBw * fn.y) * (0.85 * (1.0 - 0.7 * fWin));
  normal = normalize(normal + (viewMatrix * vec4(fnW, 0.0)).xyz); }
#endif`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
#if defined(STANDARD) && defined(USE_MAP)
if (fWin > 0.01) totalEmissiveRadiance *= mix(1.0, fRoomGlow, fWin);
#endif`);
    }
    if (useHole) {
      s.fragmentShader = s.fragmentShader.replace("void main() {", `void main() {
  if (uHole > 0.5) {
    vec3 ab = uFocus - uEye; float L = length(ab); vec3 d = ab / max(L, 0.001); float tp = dot(vWp - uEye, d);
    if (tp > 0.0 && tp < L - 1.0) {
      float rr = length(vWp - uEye - d * tp), R = 1.8 + 0.07 * tp;
      float a = smoothstep(R, R * 0.55, rr);
      vec2 p = mod(floor(gl_FragCoord.xy), 4.0);
      float bayer = (mod(p.x + p.y * 2.0, 4.0) * 4.0 + mod(p.y, 2.0) * 2.0 + mod(p.x, 2.0)) / 16.0;
      if (a * 0.92 > bayer) discard;
    }
  }`);
    }
    if (leafy || tag === "kit") seePatch(s, !leafy, leafy ? SEE_TREE : SEE_R);
  };
  m.customProgramCacheKey = () => `holed${tag}${leafy ? "|leafy" : ""}${tag !== "kit" && useLod ? "|lod" : ""}${useHole ? "|hole" : ""}${hasFacPbr ? "|fpbr" : ""}${hasGlassPbr ? "|glpbr" : ""}`;
  m.userData.gm = {
    ...m.userData.gm,
    holed: HOLE,
    ...((leafy || tag === "kit") && { see: HOLE }),
    ...(tag === "box" && { box: KITU }),
    ...(tag === "kit" && { kit: NIGHT, rm: RMU, lod: LODU, batch: BATCHU }),
    ...(tag !== "kit" && useLod && { lod: LODU }),
    ...(leafy && { leafy: true, sun: SUNU }),
    ...(hasFacPbr && {
      facadePbr: {
        map: m.map,
        init: facInit,
        get pbr() { return m.map?.userData?.facadePbr || facPbr; },
        get normal() { return m.map?.userData?.facadeNormal || facNrm; },
      },
    }),
    ...(hasGlassPbr && { glassPbr: { on: WORLD_PBR.on, tex: WORLD_PBR.glass } }),
  }; // (hints for gpu.js)
  return track(preserveGm(m));
}

// --- G1.5 baked ground light: one RGBA texture over the square, sampled in world space ------------------------------
// R: a soft contact shadow around buildings (ambient occlusion, ~3 m), G: open ground far from buildings and roads
// (grows grass patches), B: dry land (water inside the shore fades to 0 over ~20 m: the water's depth gradient and
// the band where the shore reflects). Rasterised on a canvas, blurred here (box blur ×2), uploaded once.
function blur(a, N, r) {
  if (r < 1) return;
  const t = new Float32Array(N), w = 2 * r + 1;
  for (let pass = 0; pass < 4; pass++) { // rows, columns, rows, columns (a running sum: cost independent of r)
    const st = pass % 2 ? N : 1, ln = pass % 2 ? 1 : N;
    for (let l = 0; l < N; l++) {
      const o = l * ln;
      let s = 0;
      for (let k = -r; k <= r; k++) s += a[o + Math.min(N - 1, Math.max(0, k)) * st];
      for (let k = 0; k < N; k++) { t[k] = s / w; s += a[o + Math.min(N - 1, k + r + 1) * st] - a[o + Math.max(0, k - r) * st]; }
      for (let k = 0; k < N; k++) a[o + k * st] = t[k];
    }
  }
}
/** In slices (world.js sliced): a generator that returns the texture. */
function* groundBake(C, rows, half, N, wooded = null) { // (wooded(x, y): is it a wood's ground: kept in A, turned round, soft over some 30 m)
  const m = (2 * half) / N, cv = document.createElement("canvas");
  cv.width = cv.height = N;
  const x = cv.getContext("2d", { willReadFrequently: true });
  const P = (px, py) => [(px + half) / m, (half - py) / m];
  const path = (row, from, close) => { x.beginPath(); for (let i = from; i + 1 < row.length; i += 2) { const [a, b] = P(row[i], row[i + 1]); if (i === from) x.moveTo(a, b); else x.lineTo(a, b); } if (close) x.closePath(); };
  const skipWater = C.base === "sea" && !C.land?.length;
  // Pack R (buildings), G (buildings+roads), B (water/land) in one canvas before a single getImageData().
  x.globalCompositeOperation = "source-over";
  if (skipWater) {
    x.fillStyle = "#000000"; x.fillRect(0, 0, N, N);
  } else {
    x.fillStyle = "#0000ff"; x.fillRect(0, 0, N, N);
    x.fillStyle = x.strokeStyle = "#000000"; x.lineCap = x.lineJoin = "round";
    for (const w of C.water || []) { path(w, 0, true); x.fill(); }
    for (const r of C.rivers || []) { if (r[0] <= 0) continue; x.lineWidth = Math.min(r[0], 400) / m; path(r, 1, false); x.stroke(); }
    if (C.land?.length) { x.fillStyle = "#0000ff"; for (const l of C.land) { path(l, 0, true); x.fill(); } }
  }
  x.globalCompositeOperation = "lighter";
  x.fillStyle = x.strokeStyle = "#ff0000";
  for (const row of rows) { path(row, 2, true); x.fill(); }
  x.fillStyle = x.strokeStyle = "#00ff00"; x.lineCap = x.lineJoin = "round";
  for (const row of rows) { path(row, 2, true); x.fill(); }
  for (const r of C.roads || []) { x.lineWidth = ((ROAD[r[0]]?.w || 4) + 8) / m; path(r, 1, false); x.stroke(); }
  for (const st of C.measured?.streets || []) { x.lineWidth = 110 / m; path([st.a0 - 25, st.a1 + 25].flatMap((a) => st.f.at(a, 0)), 0, false); x.stroke(); } // (no lawns round a measured street of a city centre)
  yield;
  const d = x.getImageData(0, 0, N, N).data;
  yield;
  const o = new Uint16Array(N * N);
  const data = new Uint8Array(N * N * 4);
  const blurLayer = (ch, rad, invert, skip = false) => {
    if (skip) o.fill(0);
    else for (let i = 0; i < o.length; i++) o[i] = (invert ? 255 - d[i * 4 + ch] : d[i * 4 + ch]) * 256;
    blur(o, N, rad);
    for (let j = 0; j < N; j++) {
      const srcRow = (N - 1 - j) * N, dstRow = j * N * 4;
      for (let i = 0; i < N; i++) data[dstRow + i * 4 + ch] = (o[srcRow + i] + 128) >> 8;
    }
  };
  blurLayer(0, Math.max(1, Math.round(2.5 / m)), true); yield;
  blurLayer(1, Math.max(1, Math.round(9 / m)), true); yield;
  blurLayer(2, Math.max(1, Math.round(14 / m)), false, skipWater);
  free(d);
  if (wooded) { const G = Math.round((2 * half) / 25), g = Uint16Array.from({ length: G * G }, (_, i) => (wooded((i % G + 0.5) * 25 - half, (Math.floor(i / G) + 0.5) * 25 - half) ? 65280 : 0)); for (let i = 0; i < o.length; i++) o[i] = g[Math.floor((Math.floor(i / N) * G) / N) * G + Math.floor(((i % N) * G) / N)]; blur(o, N, Math.max(1, Math.round(9 / m))); }
  for (let i = 3; i < data.length; i += 4) data[i] = wooded ? 255 - (o[i >> 2] >> 8) : 255;
  if (wooded && C.parks?.length) { // (under a park's trees the grass goes on to the pavement: half grass, half slabs, that strip stood pale with a hard edge beside the lawn. 9 m: what lies between a park's mapped edge and its street)
    x.globalCompositeOperation = "source-over"; x.fillStyle = "#000000"; x.fillRect(0, 0, N, N); x.fillStyle = x.strokeStyle = "#00ff00"; x.lineWidth = 18 / m;
    for (const r of C.parks) { path(r, 0, true); x.fill(); x.stroke(); }
    x.fillStyle = "#000000"; for (const row of rows) { path(row, 2, true); x.fill(); }
    const k = x.getImageData(0, 0, N, N).data; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = (j * N + i) * 4, v = (k[((N - 1 - j) * N + i) * 4 + 1] * (255 - data[q + 3])) / 255; if (v > data[q + 1]) data[q + 1] = v; } free(k); yield;
  }
  free(o);
  cv.width = cv.height = 0;
  const tex = new DataTexture(data, N, N);
  tex.magFilter = LinearFilter; tex.minFilter = LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.needsUpdate = true;
  return releaseTexCpu(tex);
}
const GB = { uGB: { value: null }, uGHalf: { value: 1500 }, uGrass: { value: new Color("#559234") }, uWoods: { value: new Color(WOODS) } };
const CUT = { uCut: { value: null }, uUnder: { value: null }, uCutQ: { value: new Vector3(1, 1, 0) } }; // (the raster of core/space.js cutOf; [half its side in m, its points a side, uUnder's bytes a row])
/** A long list of bytes as a texture any card takes: four to a texel, line after line of 2048 (as rows of its own it grew with the square: 1250 x 10000 at Đà Nẵng, and many cards end at 8192, some at 4096: none of it was there). In GLSL: byteAt(tex, i), BYTE_AT. */
const byteTexture = (a) => { const h = Math.ceil(a.length / 8192), d = new Uint8Array(h * 8192); d.set(a); const t = new DataTexture(d, 2048, h); t.needsUpdate = true; return t; };
const BYTE_AT = "int byteAt(sampler2D t, int i) { return int(texelFetch(t, ivec2((i >> 2) & 2047, i >> 13), 0)[i & 3] * 255.0 + 0.5); }";
/** A ground's material that leaves out what lies above the raster: the hill over a street and its bank. The raster has a point every 2 m, so hill stood out through a bank's face in pale streaks: under a bank (uUnder: a bit for each half metre it covers whole) what lies up to 0.95 m below the raster goes too; past a bank's top the raster is 1 m over the hill. (raised: 1 on what is laid over the cut, apron.js; a mesh without it reads 0) */
function cutAway(m) {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey.call(m), patch = (s, r) => {
    was.call(m, s, r); Object.assign(s.uniforms, CUT);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float raised; varying vec3 vCutW;").replace("#include <project_vertex>", "#include <project_vertex>\nvCutW = (modelMatrix * vec4(transformed, 1.0)).xyz; vCutW.y -= raised * 1e4;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vCutW; uniform highp sampler2D uCut; uniform sampler2D uUnder; uniform vec3 uCutQ; ${BYTE_AT}`)
      .replace("#include <color_fragment>", "float cutH = vCutW.y - texture2D(uCut, ((vec2(vCutW.x, -vCutW.z) / uCutQ.x * 0.5 + 0.5) * (uCutQ.y - 1.0) + 0.5) / uCutQ.y).r; ivec2 cutU = ivec2(floor((vec2(vCutW.x, -vCutW.z) + uCutQ.x) * 2.0)); int cutB = int(uCutQ.z); if (cutH > 0.02 || (cutH > -0.95 && min(cutU.x, cutU.y) >= 0 && max(cutU.x, cutU.y) < cutB * 8 && ((byteAt(uUnder, cutU.y * cutB + (cutU.x >> 3)) >> (cutU.x & 7)) & 1) == 1)) discard;\n#include <color_fragment>");
  };
  for (const x of new Set([m, wear(m)])) { x.onBeforeCompile = patch; x.customProgramCacheKey = () => `${key}|cut`; x.needsUpdate = true; }
  return m;
}
/**
 * A flat layer that reads the ground bake: its colour darkened by the contact shadow (ao 0..1); grass = bare ground
 * grows grass patches far from buildings and roads (a noise pattern in world space).
 */
function grounded(m, ao = 0.55, grass = false) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    prev?.call(m, s, r);
    Object.assign(s.uniforms, GB);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vGw;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvGw = (modelMatrix * vec4(transformed, 1.0)).xz;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
varying vec2 vGw; uniform sampler2D uGB; uniform float uGHalf; uniform vec3 uGrass, uWoods;
float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
float sfGr = 0.0, sfSea = 0.0; // (the grass patch's weight and the water's over it: lmdraw.js surfaced lays the grass and soil tiles by them, SF_GRASS)
{ vec4 gb = texture2D(uGB, vec2(vGw.x + uGHalf, uGHalf - vGw.y) / (2.0 * uGHalf));
  diffuseColor.rgb *= 1.0 - ${ao.toFixed(2)} * (1.0 - gb.r);
  ${grass ? `float nz = gn(vGw * 0.045) * 0.65 + gn(vGw * 0.19) * 0.35, gr = smoothstep(0.35, 0.8, gb.g) * smoothstep(0.42, 0.6, nz) * gb.b;
  diffuseColor.rgb = mix(diffuseColor.rgb, uGrass * (0.82 + 0.36 * gn(vGw * 1.3)) * (1.0 - 0.55 * (1.0 - gb.r)), gr);
  float wd = (1.0 - gb.a) * smoothstep(0.1, 0.6, gb.g) * gb.b; diffuseColor.rgb = mix(diffuseColor.rgb, uWoods * (0.7 + 0.6 * nz) * (0.8 + 0.4 * gn(vGw * 1.3)), wd); sfGr = max(gr, wd); sfSea = 1.0 - smoothstep(0.42, 0.5, gb.b);` : ""} }`);
    if (grass) s.fragmentShader = "#define SF_GRASS\n" + s.fragmentShader;
  };
  m.customProgramCacheKey = () => `grounded${ao}${grass}${prev ? "h" : ""}`;
  m.userData.gm = { ...m.userData.gm, grounded: { ao, grass, uni: GB } };
  return track(preserveGm(m));
}
// KTX2 PBR detail textures (web/assets/game/tex, generated by tools/game_textures.py & tools/facade_textures.py; manifest.json):
// real tier uses dedicated Albedo + Normal + ORM triplets for asphalt, paving, grass, tiles, glass, roof_ngoi,
// roof_ton (1024x1024), facade_wall, and roof_flat (512x512); clean tier loads lightweight albedo-only maps (Lambert uses no normal/ORM maps).
const TEX = { tiles: 1.6, glass: 6, asphalt: 4, paving: 3.2, grass: 3, roof_ngoi: 2.0, roof_ton: 2.0, facade_wall: 3.0, roof_flat: 3.2 };
const WORLD_PBR = {
  on: { value: 0 },
  asphalt: { albedo: { value: null }, normal: { value: null }, orm: { value: null }, tile: TEX.asphalt },
  paving: { albedo: { value: null }, normal: { value: null }, orm: { value: null }, tile: TEX.paving },
  grass: { albedo: { value: null }, normal: { value: null }, orm: { value: null }, tile: TEX.grass },
  tiles: { albedo: { value: null }, normal: { value: null }, orm: { value: null }, tile: TEX.tiles },
  glass: { albedo: { value: null }, normal: { value: null }, orm: { value: null }, tile: TEX.glass },
  roof_ngoi: { albedo: { value: null }, normal: { value: null }, orm: { value: null }, tile: TEX.roof_ngoi },
  roof_ton: { albedo: { value: null }, normal: { value: null }, orm: { value: null }, tile: TEX.roof_ton },
  facade_wall: { albedo: { value: null }, normal: { value: null }, orm: { value: null }, tile: TEX.facade_wall },
  roof_flat: { albedo: { value: null }, normal: { value: null }, orm: { value: null }, tile: TEX.roof_flat },
};
const CLEAN_NAMES = ["tiles", "asphalt", "paving", "grass", "glass", "roof_ngoi"];
const REAL_NAMES = ["asphalt", "paving", "grass", "tiles", "glass", "roof_ngoi", "roof_ton", "facade_wall", "roof_flat"];
const REAL_KINDS = ["albedo", "normal", "orm"];
/** The detail textures loadTextures fetches (real: while the city loads, world.js preloadSurfaces): [[name, kind, file under assets/game/tex/]…];
 *  real loads PBR triplets (albedo, normal, orm) for world surfaces, glass, roofs (roof_ngoi + roof_ton + roof_flat),
 *  and building walls (facade_wall); clean loads albedo-only maps (Lambert uses no normal or ORM map); KTX2 where the
 *  page allows the Basis transcoder (basis/), else the WebP twins. */
export const detailFiles = (ktx, clean = false) => {
  const ext = ktx ? "ktx2" : "webp";
  if (clean) return CLEAN_NAMES.map((name) => [name, "albedo", `${name}_albedo.${ext}`]);
  const out = [];
  for (const name of REAL_NAMES) for (const kind of REAL_KINDS) out.push([name, kind, `${name}_${kind}.${ext}`]);
  return out;
};
/** In place of a sheet that did not come: the surface smooth, in its own colour. (An empty one reads as 0: its normal leans 40 degrees and a road went nearly black.) */
const PLAIN = { albedo: [215, 215, 215, 255], normal: [128, 128, 255, 255], orm: [255, 230, 0, 255] };
const plainSheet = (kind) => { const t = new DataTexture(new Uint8Array(PLAIN[kind]), 1, 1); t.needsUpdate = true; return t; };
let worldPbrCache = null, worldPbrSeq = 0;
onKtxRendererChange(() => {
  worldPbrSeq++;
  worldPbrCache = null;
  WORLD_PBR.on.value = 0;
  for (const n of REAL_NAMES) for (const k of REAL_KINDS) { disposeTexCpu(WORLD_PBR[n][k].value); WORLD_PBR[n][k].value = null; }
});
async function loadTextures(renderer, clean = false) {
  // KTX2 where the page and browser allow the Basis transcoder (world/ktx2.js), else (or when a file fails) the WebP twin
  const ktx = ktxOK(), base = new URL("assets/game/tex/", document.baseURI).href; // (page-relative: the built bundle moves the modules)
  const { TextureLoader } = await import("../../../vendor/three/three.module.js");
  const webp = (file) => new TextureLoader().loadAsync(base + file.replace(/\.ktx2$/, ".webp")).then((t) => { if (/_albedo/.test(file)) t.colorSpace = SRGBColorSpace; return t; });
  const fetchOne = (name, kind, file) => (ktx ? loadKTX2(base + file, { priority: 2 }).catch(() => webp(file)) : webp(file)).then((t) => {
    const tile = TEX[name];
    t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(1 / tile, 1 / tile); t.anisotropy = 8;
    return t;
  });
  const out = {};
  if (clean) {
    await Promise.all(detailFiles(ktx, true).map(([name, kind, file]) => fetchOne(name, kind, file).then((t) => {
      (out[name] ||= {})[kind] = t;
    }).catch((e) => console.warn("game: texture", name, kind, e))));
    return out;
  }
  if (!worldPbrCache) {
    const seq = worldPbrSeq, files = detailFiles(ktx, false), rows = new Array(files.length).fill(null);
    let fi = 0;
    worldPbrCache = Promise.all(Array.from({ length: 2 }, async () => {
      while (fi < files.length) {
        if (worldPbrSeq !== seq) return;
        const idx = fi++, [name, kind, file] = files[idx];
        try {
          const raw = await fetchOne(name, kind, file);
          if (worldPbrSeq !== seq) { disposeTexCpu(raw); return; }
          raw.userData = { ...raw.userData, shared: true };
          const t = releaseTexCpu(raw, true);
          WORLD_PBR[name][kind].value = t;
          rows[idx] = [name, kind, t];
        } catch (e) { console.warn("game: texture", name, kind, e); if (worldPbrSeq === seq) WORLD_PBR[name][kind].value = plainSheet(kind); }
      }
    })).then(() => {
      if (worldPbrSeq === seq && rows.some(Boolean)) WORLD_PBR.on.value = 1;
      return rows;
    });
  }
  await worldPbrCache;
  return out;
}

// --- sky, water ----------------------------------------------------------------------------------------------------
/** The sky dome: look/sky.js's sky in every direction (systems/sky.js sets it by the hour and the weather). t = seconds, for
 *  the WebGPU sky (gpu.js), which draws its own noise clouds in the same colours. */
function skyDome() {
  const m = new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false, uniforms: { ...SKYU, top: SKYU.skTop, mid: SKYU.skMid, hor: SKYU.skHor, sun: SKYU.skSun, sunC: SKYU.skSunC, night: SKYU.skNight, cov: SKYU.skCov, t: { value: 0 } },
    vertexShader: "varying vec3 vD; void main() { vD = normalize(position); gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }", // (at the far plane: the ball is 900 m wide, and what is drawn before it, the sea and the tiles' ground, ended there),
    fragmentShader: `varying vec3 vD;
      ${SKY_GLSL}
      void main() {
        gl_FragColor = vec4(lookSky(normalize(vD)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  m.userData.gm = { kind: "sky" };
  preserveGm(m);
  const s = new Mesh(new SphereGeometry(900, 32, 16), m);
  s.frustumCulled = false; s.renderOrder = -1;
  return s;
}
/**
 * Water (G1.5): shallow teal at the shore deepening to blue (the ground bake's B channel: distance inside the shore),
 * small ripples near the eye, the sky's gradient in the reflection, a darker band where the shore's trees and
 * buildings would reflect, a light line at the very edge, sun glints by day and a warm sheen of the city at night.
 */
/** The water's shore line and band (waterMat): drawn where open water (the bake's b under open[0], fully under open[1])
 *  lies within m metres; a body smaller than that (a plaza pool, a pond) gets neither. Regress 250 reads these. */
export const SHORE = { m: 8, open: [0.42, 0.2] };
export const RAINU = { uRain: { value: 0 }, uWet: { value: 0 }, uTime: { value: 0 } };
/** m inside a square's edge over which its water goes over into the open water outside. */
export const WATER_EDGE = 450;
function waterMat() {
  const m = preserveGm(new ShaderMaterial({
    userData: { gm: { kind: "water" } },
    fog: true, transparent: true, depthWrite: false,
    uniforms: UniformsUtils.merge([UniformsLib.fog, {
      t: { value: 0 }, deep: { value: new Color("#196e84") }, shallow: { value: new Color("#49c8bd") },
      sky: { value: new Color("#cfe3ee") }, skyMid: { value: new Color("#83bce8") }, skyTop: { value: new Color("#4b8bd4") },
      refl: { value: new Color("#366045") }, sun: { value: new Vector3(0.3, 0.8, 0.2) }, sunC: { value: new Color("#fff0d0") },
      glow: { value: 0 }, uRain: { value: 0 }, uOpaque: { value: 0 }, uGB: { value: null }, uGHalf: { value: 1500 },
      uReflTex: { value: WATER_REFL_DUMMY }, uReflOn: { value: 0 }, uReflMat: { value: new Matrix4() },
      uBody: { value: WATER_REFL_DUMMY }, uBodyOn: { value: 0 }, uBodyMat: { value: new Matrix4() }, // (who swims, drawn alone: systems/ground.js)
      uRipples: { value: Array.from({ length: 8 }, () => new Vector4(0, 0, -99, 0)) },
    }]),
    vertexShader: `varying vec3 vW;
      #include <fog_pars_vertex>
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: `#define SHORE_M ${SHORE.m.toFixed(1)}
      #define SHORE_OPEN vec2(${SHORE.open[0].toFixed(2)}, ${SHORE.open[1].toFixed(2)})
      uniform float t; uniform vec3 deep; uniform vec3 shallow; uniform vec3 refl; uniform vec3 sun; uniform vec3 sunC; uniform float glow; uniform float uRain; uniform float uOpaque; uniform sampler2D uGB; uniform float uGHalf; uniform sampler2D uReflTex; uniform float uReflOn; uniform mat4 uReflMat; uniform sampler2D uBody; uniform float uBodyOn; uniform mat4 uBodyMat; uniform vec4 uRipples[8]; varying vec3 vW;
      ${SKY_GLSL}
      ${OPEN_WATER}
      #define EDGE_M ${WATER_EDGE.toFixed(1)}
      #include <common>
      #include <fog_pars_fragment>
      vec2 wRainRing(vec2 q, float tm) {
        vec2 i = floor(q), f = fract(q) - 0.5;
        float h = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
        float ph = fract(tm + h);
        vec2 c = (vec2(h, fract(h * 17.3)) - 0.5) * 0.52;
        vec2 dv = f - c;
        float d = length(dv), rad = ph * 0.46;
        float ring = sin((d - rad) * 44.0) * exp(-abs(d - rad) * 14.0) * (1.0 - ph) * smoothstep(0.0, 0.06, ph) * smoothstep(0.46, 0.08, d);
        return (dv / max(d, 1e-4)) * ring;
      }
      void main() {
        vec2 p = vW.xz;
        float w1 = sin(p.x * 0.21 + t * 1.1) + sin(p.y * 0.17 - t * 0.9) * 0.8 + sin((p.x + p.y) * 0.53 + t * 1.7) * 0.35 + sin((p.x - p.y) * 1.3 - t * 2.3) * 0.15 + sin(p.x * 3.1 - p.y * 2.7 + t * 2.9) * 0.08;
        // the ripples' slope: noise of three lengths, turned against each other (sums of sines crossed in a grid, and a cloud's mirror broke into dots), each gone before a pixel spans it
        vec2 g = vec2(0.0); float px = max(length(dFdx(p)), length(dFdy(p))), rl = 1.3; vec2 rq = p;
        for (int i = 0; i < 3; i++) {
          rq = mat2(0.8, 0.6, -0.6, 0.8) * rq; vec2 q = rq / (rl * vec2(1.0, 1.9)) + t * vec2(0.55, 0.12) / sqrt(rl), a = vec2(skN(q) - skN(q + vec2(0.4, 0.0)), skN(q) - skN(q + vec2(0.0, 0.4)));
          g += (i == 0 ? a : i == 1 ? a * mat2(0.8, 0.6, -0.6, 0.8) : a.yx) * (1.0 - smoothstep(0.12, 0.45, px / rl)); rl *= 2.7;
        }
        float dx = g.x * 1.6, dz = g.y * 1.6;
        float fade = clamp(1.0 - length(cameraPosition - vW) / 260.0, 0.0, 1.0); // small ripples only near the eye
        float rFade = clamp(1.0 - length(cameraPosition - vW) / 75.0, 0.0, 1.0) * uRain;
        vec2 rr = (wRainRing(p * 0.85, t * 1.15) + wRainRing(p * 1.42 + 11.3, t * 1.35)) * rFade * 0.32;
        vec2 ripGrad = vec2(0.0);
        float ripFoam = 0.0;
        for (int i = 0; i < 8; i++) {
          vec4 rp = uRipples[i];
          if (rp.w <= 0.01) continue;
          float age = mod(t - rp.z + 3600.0, 3600.0);
          if (age >= 0.0 && age < 3.6) {
            vec2 dv = p - rp.xy;
            float d = length(dv);
            if (d < 14.0) {
              float rad = 0.22 + age * 2.35;
              float env = exp(-abs(d - rad) * 1.45) * exp(-age * 0.85) * smoothstep(0.0, 0.08, age) * rp.w;
              float wave = sin((d - rad) * 9.5);
              ripGrad += (dv / max(d, 1e-4)) * cos((d - rad) * 9.5) * env * 0.42;
              ripFoam += max(0.0, wave) * env * 0.45;
            }
          }
        }
        vec3 n = normalize(vec3(-dx * 0.15 * fade + rr.x + ripGrad.x, 1.0, -dz * 0.15 * fade + rr.y + ripGrad.y));
        vec3 v = normalize(cameraPosition - vW);
        float ndv = max(dot(n, v), 0.0);
        float fr = 0.04 + 0.96 * pow(1.0 - ndv, 3.6);
        vec2 gq = vec2(vW.x + uGHalf, uGHalf - vW.z) / (2.0 * uGHalf), go = vec2(SHORE_M / (2.0 * uGHalf), 0.0);
        float dry = texture2D(uGB, gq).b; // 0.5 at the shore … 0 deep
        float near = min(min(texture2D(uGB, gq + go).b, texture2D(uGB, gq - go).b), min(texture2D(uGB, gq + go.yx).b, texture2D(uGB, gq - go.yx).b));
        float open = smoothstep(SHORE_OPEN.x, SHORE_OPEN.y, min(dry, near));
        float depth = max(smoothstep(0.55, 0.05, dry), 0.6 * (1.0 - open));
        vec3 c = mix(shallow, deep, depth) * (1.0 + 0.06 * w1 * fade);
        vec3 r = reflect(-v, n);
        float ry = max(r.y, 0.0);
        vec3 sk = lookSky(normalize(vec3(r.x, ry, r.z)));
        float band = smoothstep(0.08, 0.42, dry) * (1.0 - smoothstep(0.5, 0.62, dry)) * open; // where the shore reflects
        sk = mix(sk, mix(skHor, skMid, smoothstep(0.0, 0.5, ry + 0.15)), 0.8 * (1.0 - fade) * depth * open); // (from afar the waves mix the sky, as in openWater: no cloud and no sun stands in the sea)
        float ng = smoothstep(0.45, 1.0, glow);
        if (uReflOn > 0.5) {
          vec4 rc = uReflMat * vec4(vW, 1.0);
          if (rc.w > 0.01) {
            vec2 ruv = rc.xy / rc.w * 0.5 + 0.5 + n.xz * (0.042 * fade);
            if (ruv.x > 0.002 && ruv.x < 0.998 && ruv.y > 0.002 && ruv.y < 0.998) {
              vec3 plan = texture2D(uReflTex, clamp(ruv, 0.004, 0.996)).rgb;
              sk = mix(sk, plan, 0.82);
            }
          }
        } else {
          sk = mix(sk, refl, band * 0.68) * (1.0 - ng * 0.52);
        }
        float reflW = uReflOn > 0.5 ? clamp(0.10 + fr * 0.46, 0.08, 0.58) : clamp(0.10 + fr * 0.42 + band * 0.16, 0.08, 0.56);
        c = mix(c, sk, reflW);
        float caustic = pow(max(0.0, sin(p.x * 2.1 + t * 1.8) * cos(p.y * 2.3 - t * 1.5)), 2.0) * smoothstep(0.06, 0.56, dry) * fade * (1.0 - ng);
        c += sunC * caustic * 0.18;
        float body = 0.0; // the swimmer under the surface: in their own colours, tinted by the water; foam and sparks over them
        if (uBodyOn > 0.5) {
          vec4 bc = uBodyMat * vec4(vW, 1.0), bt = texture2D(uBody, bc.xy / bc.w * 0.5 + 0.5 + n.xz * 0.012);
          body = bt.a * 0.92;
          if (body > 0.0) c = mix(c, bt.rgb / bt.a * vec3(0.8, 1.0, 1.05) * 1.4 + mix(shallow, deep, depth) * 0.06, body);
        }
        float foamWave = sin(dry * 54.0 - t * 2.2 + sin(p.x * 0.35 + p.y * 0.35)) * 0.5 + 0.5;
        float foamBand = smoothstep(0.44, 0.56, dry) * mix(0.45, 0.95, foamWave) * open;
        float totFoam = clamp(foamBand * 0.48 + ripFoam, 0.0, 0.85);
        c = mix(c, vec3(0.92, 0.97, 0.96) * (1.0 - ng * 0.85), totFoam);
        // the sun's glitter: fine ripples near the eye break it into sparks (on the long waves alone it was one white disc
        // metres wide, over whoever swam there), a faint sheen round them
        vec2 gs = vec2(sin(p.x * 8.3 + p.y * 3.1 + w1 * 1.7 + t * 3.1) + sin(p.x * 14.9 - p.y * 11.3 - t * 4.3), sin(p.y * 9.7 - p.x * 4.3 - w1 * 1.3 - t * 2.7) + sin(p.y * 16.1 + p.x * 9.1 + t * 3.9));
        vec3 rg = reflect(-v, normalize(n + vec3(gs.x, 0.0, gs.y) * 0.06 * clamp(1.0 - length(cameraPosition - vW) / 60.0, 0.0, 1.0)));
        vec3 sd = normalize(sun);
        c += sunC * (pow(max(dot(rg, sd), 0.0), 700.0) * 1.9 + pow(max(dot(r, sd), 0.0), 14.0) * 0.08 * (1.0 - body));
        c += vec3(1.0, 0.72, 0.4) * glow * (mix(0.05, 0.01, ng) * fr + band * mix(0.18, 0.032, ng) * (0.6 + 0.4 * sin(p.x * 0.9 + w1 * 2.0) * sin(p.y * 0.7 + t)));
        float alpha = uOpaque > 0.5 ? 1.0 : clamp(0.46 + depth * 0.30 + fr * 0.28 + totFoam * 0.30, 0.44, 0.94);
        alpha = max(mix(alpha, 1.0, smoothstep(0.35, 0.1, dry) * open), body); // (deep open water hides its bed: seen through, a street tile's pale ground under it stood in the sea as a square)
        c *= mix(1.0, swell(vW.xz), depth * open * (1.0 - body));
        // towards the square's edge it goes over, softly, into the water that runs on outside it (the street tiles', the sea under everything): one sea, no line in it
        float rim = 1.0 - smoothstep(0.0, EDGE_M, uGHalf - max(abs(vW.x), abs(vW.z)));
        if (rim > 0.0) { float mir; c = mix(c, openWater(vW, -v, length(cameraPosition - vW), mir), rim * (1.0 - body)); alpha = mix(alpha, 1.0, rim); }
        gl_FragColor = vec4(c, alpha);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.uniforms.uRain = RAINU.uRain;
  Object.assign(m.uniforms, SKYU, { skClock });
  return m;
}

/** Overhead wires: a line is drawn one pixel wide at any distance, a wire is not. Its strength is the share of that pixel it
 *  truly fills (WIRE_M thick; uWireW: the picture's width, px), so a dozen strands from 200 m up are a hair, not a black band.
 *  Seen flat along a street they go from 55 to 145 m (a smudge on the horizon). uWireOn 1: full strength (regress 292). */
const WIRE_M = 0.022, WIREU = { uWireW: { value: 1440 }, uWireOn: { value: 0 } };
function wireMat(opts = {}) {
  const m = new LineBasicMaterial({ transparent: true, depthWrite: false, ...opts }), size = new Vector2();
  m.userData.wire = WIREU;
  m.onBeforeRender = (r) => { WIREU.uWireW.value = r.getRenderTarget()?.width || r.getDrawingBufferSize(size).x; };
  m.customProgramCacheKey = () => "wireFade";
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, WIREU);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uWireW;\nvarying float vWireD;\nvarying float vWireEl;\nvarying float vWirePx;")
      .replace("#include <project_vertex>", `#include <project_vertex>\nvec4 wWire = modelMatrix * vec4(transformed, 1.0);\nvWireD = -mvPosition.z;\nvWireEl = abs(wWire.y - cameraPosition.y) / max(length(wWire.xyz - cameraPosition), 1.0);\nvWirePx = ${WIRE_M} * abs(projectionMatrix[0][0]) * uWireW * 0.5 / max(gl_Position.w, 0.01);`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uWireOn;\nvarying float vWireD;\nvarying float vWireEl;\nvarying float vWirePx;")
      .replace("#include <fog_fragment>", "gl_FragColor.a *= max(uWireOn, min(vWirePx, 1.0) * max(1.0 - smoothstep(55.0, 145.0, vWireD), smoothstep(0.24, 0.38, vWireEl)));\n#include <fog_fragment>");
  };
  return m;
}

export { ROAD, GROUND, WATER, PARK, WALK, KERB, KERB_TOP, tmpM, tmpQ, tmpS, tmpP, UP, tmpE, aE, out3, geo, computeNormalsQ8, freeGeoScratch, M, merge, NIGHT, tinted, instanced, seeThrough, fading, tallProp, SEE_R, SEE_SLIM, SEE_TREE, seeGone, seeAt, lookFrom, seeOf, paint, label, facade, cachedFacade, disposeFacadeCache, prewarmPbr, roofTex, noiseTex, COLONIAL_WIKI, FACADE_KIT, HOLE, SUNU, KITU, holed, blur, groundBake, GB, grounded, CUT, byteTexture, cutAway, TEX, WORLD_PBR, loadTextures, skyDome, waterMat, wireMat };
