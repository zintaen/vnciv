// Vehicle night lights: smooth elliptical Gaussian ground light pools, class-fitted circular/oval lens glow,
// radial soft lens-flare corona sprites, and subtle Fresnel volumetric headlight cones.
import {
  AdditiveBlending, Box3, CanvasTexture, Color, CylinderGeometry, DataTexture, DoubleSide,
  Group, LinearFilter, Matrix4, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, RGBAFormat,
  ShaderMaterial, Sprite, SpriteMaterial, SRGBColorSpace, Vector3,
} from "../../../vendor/three/three.module.js";
import { RAINU } from "./materials.js";
import { shine, dark } from "./beams.js";

/** The headlights at this hour: k 0 (day: the lamps are seen, not their light) … 1 (night); flat: no beams in the materials (WebGPU), pools on the ground instead. */
const HOUR = { value: 0 };
let flat = false;
export function setBeamHour(k, gpu = false) { HOUR.value = k; flat = gpu; }
let vehLtCache = null;
const vehLayoutCache = new Map();

const smoothstep = (e0, e1, x) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function makeCanvasTex(size, fillFn, srgb = true) {
  if (typeof document === "undefined") {
    const t = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat);
    t.needsUpdate = true;
    t.userData = { shared: true };
    return t;
  }
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  if (ctx && typeof ctx.createImageData === "function" && typeof ctx.putImageData === "function") {
    const img = ctx.createImageData(size, size);
    fillFn(img.data, size);
    ctx.putImageData(img, 0, 0);
  }
  const tex = new CanvasTexture(c);
  if (srgb) tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.userData = { shared: true };
  return tex;
}

/** onBeforeCompile of light laid on the ground: its depth counts 5 % nearer. (A flat patch on a cambered road lay half under it and ended in a hard line.) */
export function nearer(s) { s.vertexShader = s.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\nvec4 pz = projectionMatrix * vec4(mvPosition.xyz * 0.95, 1.0); gl_Position.z = pz.z / pz.w * gl_Position.w;"); }

/** 256x256 smooth elliptical Gaussian-falloff headlight pool (dual-lobe for 4-wheelers, single-lobe for 2/3-wheelers). */
function fillPoolData(data, size, dual) {
  for (let py = 0; py < size; py++) {
    // FlipY=true: py=0 is UV v=1 (z=0 near bumper), py=size-1 is UV v=0 (z=1 far ahead)
    const t = (py + 0.5) / size;
    const envZ = smoothstep(0.0, 0.14, t)
      * Math.exp(-Math.pow((t - 0.18) / 0.44, 2) * 1.15)
      * (1.0 - smoothstep(0.68, 0.99, t));
    const sigX = (dual ? 0.11 : 0.14) + 0.27 * t;
    const cx = dual ? 0.25 * (1.0 - 0.34 * t) : 0.0;
    for (let px = 0; px < size; px++) {
      const x = ((px + 0.5) / size) * 2.0 - 1.0;
      const winX = 1.0 - smoothstep(0.72, 0.98, Math.abs(x));
      let lobe;
      if (dual) {
        const l1 = Math.exp(-((x - cx) * (x - cx)) / (2.0 * sigX * sigX));
        const l2 = Math.exp(-((x + cx) * (x + cx)) / (2.0 * sigX * sigX));
        const mid = Math.exp(-(x * x) / (2.0 * Math.pow(sigX * 1.6, 2))) * 0.22;
        lobe = Math.min(1.0, 1.0 - (1.0 - l1) * (1.0 - l2) + mid);
      } else {
        const core = Math.exp(-(x * x) / (2.0 * sigX * sigX));
        const halo = Math.exp(-(x * x) / (2.0 * Math.pow(sigX * 1.75, 2))) * 0.24;
        lobe = Math.min(1.0, core + halo);
      }
      const a = Math.max(0, Math.min(1, envZ * lobe * winX));
      const warm = 1.0 - a * 0.45;
      const i = (py * size + px) * 4;
      data[i] = 255;
      data[i + 1] = Math.round(244 - 22 * warm);
      data[i + 2] = Math.round(218 - 54 * warm);
      data[i + 3] = Math.round(a * 255);
    }
  }
}

/** Smooth circular/oval lamp lens glow fading strictly to 0 before the quad edge (zero rectangle borders). */
function fillLensData(data, size) {
  for (let py = 0; py < size; py++) {
    const dy = ((py + 0.5) / size) * 2.0 - 1.0;
    for (let px = 0; px < size; px++) {
      const dx = ((px + 0.5) / size) * 2.0 - 1.0;
      const r = Math.hypot(dx, dy);
      const core = Math.exp(-r * r * 3.8);
      const body = 1.0 - smoothstep(0.48, 0.94, r);
      const a = Math.max(0, Math.min(1, core * 0.45 + body * 0.72)) * (1.0 - smoothstep(0.82, 0.98, r));
      const i = (py * size + px) * 4;
      data[i] = 255;
      data[i + 1] = Math.round(252 - (1 - core) * 14);
      data[i + 2] = Math.round(244 - (1 - core) * 32);
      data[i + 3] = Math.round(a * 255);
    }
  }
}

/** Soft radial lens-flare corona sprite with gentle horizontal flare bloom and zero outer edge. */
function fillCoronaData(data, size) {
  for (let py = 0; py < size; py++) {
    const dy = ((py + 0.5) / size) * 2.0 - 1.0;
    for (let px = 0; px < size; px++) {
      const dx = ((px + 0.5) / size) * 2.0 - 1.0;
      const r = Math.hypot(dx, dy);
      const win = 1.0 - smoothstep(0.62, 0.98, r);
      const glow = Math.exp(-r * 4.4) * 0.85 + Math.exp(-r * r * 16.0) * 0.55;
      const anamorphic = Math.exp(-Math.abs(dy) * 11.0) * Math.exp(-dx * dx * 4.5) * 0.24;
      const a = Math.max(0, Math.min(1, (glow + anamorphic) * win));
      const i = (py * size + px) * 4;
      data[i] = 255;
      data[i + 1] = 248;
      data[i + 2] = 232;
      data[i + 3] = Math.round(a * 255);
    }
  }
}

/** Shared cached textures, geometries, and materials across every vehicle in the session. */
export function ensureVehLights() {
  if (vehLtCache) return vehLtCache;
  const poolTex1 = makeCanvasTex(256, (d, s) => fillPoolData(d, s, false), true);
  const poolTex2 = makeCanvasTex(256, (d, s) => fillPoolData(d, s, true), true);
  const lensTex = makeCanvasTex(64, fillLensData, true);
  const coronaTex = makeCanvasTex(128, fillCoronaData, true);

  const lensGeo = new PlaneGeometry(1, 1);
  const poolGeo = new PlaneGeometry(1, 1);
  poolGeo.rotateX(-Math.PI / 2);
  poolGeo.translate(0, 0, 0.5);

  // Open frustum cone along +z (0 = lens aperture r=0.11, 1 = beam mouth r=0.90)
  const coneGeo = new CylinderGeometry(0.11, 0.90, 1.0, 14, 1, true);
  coneGeo.rotateX(-Math.PI / 2);
  coneGeo.translate(0, 0, 0.5);

  const hlMat = new MeshBasicMaterial({
    map: lensTex, color: "#fff7df", transparent: true, opacity: 0.96,
    toneMapped: false, depthWrite: false, side: DoubleSide,
  });
  const tailMat = new MeshBasicMaterial({
    map: lensTex, color: "#cf2018", transparent: true, opacity: 0.92,
    toneMapped: false, depthWrite: false, side: DoubleSide,
  });
  const brkMat = new MeshBasicMaterial({
    map: lensTex, color: "#ff3528", transparent: true, opacity: 0.98,
    toneMapped: false, depthWrite: false, side: DoubleSide,
  });
  const ambMat = new MeshBasicMaterial({
    map: lensTex, color: "#ffaa1d", transparent: true, opacity: 0.95,
    toneMapped: false, depthWrite: false, side: DoubleSide,
  });

  // (a lamp that is a part of its model shines in its own shape: what lies behind a clear glass in its own colours, a coloured glass all over: own_head, own_head_glass, …)
  const own = (color, k, glass) => new MeshBasicMaterial({
    color: new Color(color).multiplyScalar(k), vertexColors: !glass, transparent: glass, opacity: glass ? 0.92 : 1, depthWrite: !glass,
    toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  const owns = Object.fromEntries(Object.entries({ head: ["#fff7df", 1.6], signal: ["#ffaa1d", 1.3], tail: ["#cf2018", 1.6], brake: ["#ff3528", 1.6], meter: ["#ffffff", 1] }).flatMap(([n, [c, k]]) => [[`own_${n}`, own(c, k, false)], [`own_${n}_glass`, own(c, 1, true)]]));

  const mkPoolMat = (tex, opacity) => Object.assign(new MeshBasicMaterial({
    map: tex, color: "#fff2ce", transparent: true, opacity,
    depthWrite: false, blending: AdditiveBlending, polygonOffset: true,
    polygonOffsetFactor: -3, polygonOffsetUnits: -10,
  }), { onBeforeCompile: nearer });
  const poolMat1 = mkPoolMat(poolTex1, 0.34);
  const poolMat2 = mkPoolMat(poolTex2, 0.36);
  const poolMat1Player = mkPoolMat(poolTex1, 0.46);
  const poolMat2Player = mkPoolMat(poolTex2, 0.48);

  const coronaMatHl = new SpriteMaterial({
    map: coronaTex, color: "#fff2cc", transparent: true, opacity: 0.56,
    blending: AdditiveBlending, depthWrite: false, depthTest: true,
  });
  const coronaMatBrk = new SpriteMaterial({
    map: coronaTex, color: "#ff3828", transparent: true, opacity: 0.46,
    blending: AdditiveBlending, depthWrite: false, depthTest: true,
  });
  const coronaMatAmb = new SpriteMaterial({
    map: coronaTex, color: "#ffaa22", transparent: true, opacity: 0.42,
    blending: AdditiveBlending, depthWrite: false, depthTest: true,
  });

  const coneMat = new ShaderMaterial({
    userData: { gm: { kind: "vfx_veh_cone", uRain: RAINU.uRain, uHour: HOUR }, look: false },
    uniforms: { uRain: RAINU.uRain, uHour: HOUR },
    vertexShader: `varying vec3 vVcN; varying vec3 vVcV; varying float vVcZ; varying float vVcD;
      void main() {
        vec4 wPos = modelMatrix * vec4(position, 1.0);
        vec4 mv = viewMatrix * wPos;
        vVcN = normalize(normalMatrix * normal);
        vVcV = normalize(-mv.xyz);
        vVcZ = clamp(position.z, 0.0, 1.0);
        vVcD = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform float uRain; uniform float uHour;
      varying vec3 vVcN; varying vec3 vVcV; varying float vVcZ; varying float vVcD;
      void main() {
        float nv = abs(dot(normalize(vVcN), normalize(vVcV)));
        float edge = pow(clamp(nv, 0.0, 1.0), 1.85);
        float zFade = smoothstep(0.0, 0.08, vVcZ) * (1.0 - smoothstep(0.32, 1.0, vVcZ));
        float distFade = 1.0 - smoothstep(38.0, 72.0, vVcD);
        float a = edge * zFade * distFade * (0.015 + 0.085 * clamp(uRain, 0.0, 1.0)) * uHour; // (a beam is seen in the rain it falls through)
        gl_FragColor = vec4(1.0, 0.91, 0.72, min(0.18, a));
      }`,
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false,
  });

  vehLtCache = {
    poolTex1, poolTex2, lensTex, coronaTex,
    lensGeo, poolGeo, coneGeo,
    hlMat, tailMat, brkMat, ambMat, ...owns,
    poolMat1, poolMat2, poolMat1Player, poolMat2Player,
    coronaMatHl, coronaMatBrk, coronaMatAmb, coneMat,
  };
  return vehLtCache;
}

/** Dispose cached vehicle-light GPU resources (mainly for tests or full teardown). */
export function disposeVehLightsCache() {
  if (!vehLtCache) return;
  const c = vehLtCache;
  vehLtCache = null;
  vehLayoutCache.clear();
  for (const k of Object.keys(c)) c[k]?.dispose?.();
}

// Per-class headlamp/taillight proportions matching tools/blender/chars.py models
const CLASS_PROFILE = {
  scooter:   { dualHead: false, dualTail: false, fy: 0.57, ry: 0.46, fx: 0,    rx: 0,    lw: 0.18, lh: 0.11, tw: 0.16, th: 0.075, corona: 0.54, poolW: 3.6, poolL: 10.5, coneW: 0.95, coneH: 0.58, coneL: 5.2, pitch: 0.10, tiltX: -0.22 },
  underbone: { dualHead: false, dualTail: false, fy: 0.79, ry: 0.49, fx: 0,    rx: 0,    lw: 0.16, lh: 0.095, tw: 0.14, th: 0.070, corona: 0.50, poolW: 3.3, poolL: 9.5,  coneW: 0.86, coneH: 0.54, coneL: 4.8, pitch: 0.11, tiltX: -0.15 },
  bagac:     { dualHead: false, dualTail: true,  fy: 0.94, ry: 0.54, fx: 0,    rx: 0.40, lw: 0.16, lh: 0.095, tw: 0.14, th: 0.068, corona: 0.50, poolW: 3.4, poolL: 9.5,  coneW: 0.88, coneH: 0.54, coneL: 4.8, pitch: 0.11, tiltX: -0.15 },
  xichlo:    { dualHead: false, dualTail: false, fy: 0.36, ry: 0.49, fx: 0,    rx: 0,    lw: 0.10, lh: 0.10,  tw: 0.10, th: 0.060, corona: 0.38, poolW: 2.5, poolL: 6.5,  coneW: 0.65, coneH: 0.44, coneL: 3.4, pitch: 0.08, tiltX: 0 },
  sedan:     { dualHead: true,  dualTail: true,  fy: 0.36, ry: 0.38, fx: 0.30, rx: 0.30, lw: 0.27, lh: 0.105, tw: 0.28, th: 0.105, corona: 0.68, poolW: 6.0, poolL: 14.0, coneW: 0.78, coneH: 0.50, coneL: 6.6, pitch: 0.08, tiltX: 0 },
  suv:       { dualHead: true,  dualTail: true,  fy: 0.39, ry: 0.41, fx: 0.30, rx: 0.30, lw: 0.28, lh: 0.115, tw: 0.29, th: 0.115, corona: 0.72, poolW: 6.4, poolL: 15.0, coneW: 0.82, coneH: 0.54, coneL: 7.0, pitch: 0.085, tiltX: 0 },
  bus:       { dualHead: true,  dualTail: true,  fy: 0.215, ry: 0.245, fx: 0.30, rx: 0.31, lw: 0.34, lh: 0.135, tw: 0.30, th: 0.145, corona: 0.86, poolW: 7.2, poolL: 18.0, coneW: 0.96, coneH: 0.62, coneL: 8.2, pitch: 0.08, tiltX: 0 },
  police:    { dualHead: true,  dualTail: true,  fy: 0.36, ry: 0.38, fx: 0.30, rx: 0.30, lw: 0.27, lh: 0.105, tw: 0.28, th: 0.105, corona: 0.72, poolW: 6.2, poolL: 14.5, coneW: 0.80, coneH: 0.52, coneL: 6.8, pitch: 0.08, tiltX: 0 },
  ambulance: { dualHead: true,  dualTail: true,  fy: 0.39, ry: 0.41, fx: 0.30, rx: 0.30, lw: 0.28, lh: 0.115, tw: 0.29, th: 0.115, corona: 0.74, poolW: 6.4, poolL: 15.0, coneW: 0.82, coneH: 0.54, coneL: 7.0, pitch: 0.085, tiltX: 0 },
};

const _probeV = new Vector3();
const _meshBox = new Box3();

/** Bounds ignoring protrusive variant attachments (_var_*) so mirrors/racks/beacons never push lamps into thin air. */
function computeBodyBox(object) {
  const body = new Box3();
  const full = new Box3().setFromObject(object);
  object.traverse((n) => {
    if (!n.isMesh || !n.geometry) return;
    if (/_var_/.test(n.name) || /_var_/.test(n.parent?.name || "")) return;
    if (!n.geometry.boundingBox) n.geometry.computeBoundingBox();
    if (!n.geometry.boundingBox) return;
    _meshBox.copy(n.geometry.boundingBox).applyMatrix4(n.matrixWorld);
    body.union(_meshBox);
  });
  return body.isEmpty() ? full : body;
}

/** Probe mesh vertices around target (tx, ty) to hug actual headlamp/taillight housing Z (avoiding mirrors/wheels). */
function probeSurfaceZ(object, tx, ty, tolX, tolY, wantMax, fallbackZ) {
  let tightBest = wantMax ? -Infinity : Infinity, tightFound = false;
  let wideBest = wantMax ? -Infinity : Infinity, wideFound = false;
  const wideX = Math.max(tolX, 0.36), wideY = Math.max(tolY, 0.16);
  object.traverse((n) => {
    if (!n.isMesh || !n.geometry?.attributes?.position) return;
    if (/_var_/.test(n.name) || /_var_/.test(n.parent?.name || "")) return;
    const pos = n.geometry.attributes.position;
    const m = n.matrixWorld;
    for (let i = 0; i < pos.count; i++) {
      _probeV.fromBufferAttribute(pos, i).applyMatrix4(m);
      const adx = Math.abs(_probeV.x - tx), ady = Math.abs(_probeV.y - ty);
      if (adx <= tolX && ady <= tolY) {
        if (wantMax ? _probeV.z > tightBest : _probeV.z < tightBest) {
          tightBest = _probeV.z;
          tightFound = true;
        }
      } else if (adx <= wideX && ady <= wideY) {
        if (wantMax ? _probeV.z > wideBest : _probeV.z < wideBest) {
          wideBest = _probeV.z;
          wideFound = true;
        }
      }
    }
  });
  return tightFound ? tightBest : (wideFound ? wideBest : fallbackZ);
}

function resolveProfileKey(id, spec, isPoliceVar, isAmbVar) {
  const hint = spec?.class || id || "";
  if (isAmbVar && (id === "suv" || id === "sedan" || !CLASS_PROFILE[id])) return "ambulance";
  if (isPoliceVar && (id === "sedan" || id === "suv" || !CLASS_PROFILE[id])) return "police";
  if (CLASS_PROFILE[id]) return id;
  if (CLASS_PROFILE[spec?.class]) return spec.class;
  const m = /^(scooter|underbone|bagac|xichlo|sedan|suv|bus|police|ambulance)\b/.exec(hint);
  if (m) return m[1];
  return spec?.kind === "bike" || spec?.kind === "trike" ? "scooter" : "sedan";
}

function computeVehicleLayout(object, id, spec, bb, isPoliceVar, isAmbVar) {
  const profKey = resolveProfileKey(id, spec, isPoliceVar, isAmbVar);
  const P = CLASS_PROFILE[profKey];
  if (spec?.lamps?.head && spec.lamps.tail) return drawnLampLayout(P, spec.lamps, bb);
  const minX = Number.isFinite(bb.min.x) ? bb.min.x : -0.5;
  const maxX = Number.isFinite(bb.max.x) ? bb.max.x : 0.5;
  const minY = Number.isFinite(bb.min.y) ? bb.min.y : 0;
  const maxY = Number.isFinite(bb.max.y) ? bb.max.y : 1.4;
  const minZ = Number.isFinite(bb.min.z) ? bb.min.z : -1.0;
  const maxZ = Number.isFinite(bb.max.z) ? bb.max.z : 1.0;

  const w = Math.max(0.45, maxX - minX);
  const h = Math.max(0.6, maxY - minY);
  const lyF = minY + h * P.fy;
  const lyR = minY + h * P.ry;
  const lxF = P.dualHead ? w * P.fx : 0;
  const lxR = P.dualTail ? w * P.rx : 0;

  const tolX = P.dualHead ? 0.14 : 0.09;
  const tolY = 0.09;
  const fz = probeSurfaceZ(object, lxF, lyF, tolX, tolY, true, maxZ);
  const rz = probeSurfaceZ(object, lxR, lyR, P.dualTail ? 0.14 : 0.09, tolY, false, minZ);
  const sigFx = P.dualHead ? Math.min(w * 0.44, lxF + 0.16) : Math.max(0.11, w * 0.18);
  const sigRx = P.dualTail ? Math.min(w * 0.44, lxR + 0.13) : Math.max(0.11, w * 0.16);
  const sigFz = probeSurfaceZ(object, sigFx, lyF, 0.10, tolY, true, fz);
  const sigRz = probeSurfaceZ(object, sigRx, lyR, 0.10, tolY, false, rz);

  return {
    P, minY, fz, rz, lyF, lyR, lxF, lxR, sigFx, sigRx, sigFz, sigRz,
  };
}

/** A catalog vehicle's lamps where its own paint draws them ([x, y, z, w, h] of the +x one; tools/blender/vehicles/fit.py). */
function drawnLampLayout(P, { head, tail }, bb) {
  const side = (l, dual, w) => (dual ? l[0] + Math.min(0.12, w * 0.4) : Math.max(0.09, w * 0.7));
  return {
    P: { ...P, dualHead: head[0] > 0, dualTail: tail[0] > 0, lw: head[3], lh: head[4], tw: tail[3], th: tail[4], tiltX: 0 },
    minY: bb.min.y, fz: head[2], rz: tail[2], lyF: head[1], lyR: tail[1], lxF: head[0], lxR: tail[0],
    sigFx: side(head, head[0] > 0, head[3]), sigRx: side(tail, tail[0] > 0, tail[3]), sigFz: head[2], sigRz: tail[2],
  };
}

const A4 = new Matrix4(), B4 = new Matrix4();
/** The node of a part by its name (`part` in its extras: docs/MODEL_STANDARD.md), or null. */
export function partNode(object, part) { let o = null; object.traverse((n) => { if (!o && n.userData.part?.toLowerCase?.() === part.toLowerCase()) o = n; }); return o; }
/** What shines on a model whose lamps are parts of their own (its manifest line `lights`: {part, does, at, lens, always}). The glow and the beam hang on the lamp: they turn with the handlebar and droop with a lamp
 *  that hangs by its wires. (High beam and fog lamps: nothing in the game switches them yet; a plate lamp behind a red glass is seen by what it lights.) */
function ownLamps(object, lights, P, lt) {
  const S = { hls: [], coronas: [], cones: [], tails: [], brks: [], sigL: [], sigR: [], small: [], back: [], always: false }, heads = [];
  for (const l of lights) {
    const node = l.does?.length ? partNode(object, l.part) : null; if (!node) continue;
    const aim = new Object3D(), dir = l.at[2] < 0 ? -1 : 1, tinted = !!l.lens && l.lens !== "clear", shapes = [], lamps = [l.part]; aim.name = "_veh_lit";
    A4.copy(node.matrixWorld).invert().multiply(object.matrixWorld).multiply(B4.makeTranslation(...l.at)).decompose(aim.position, aim.quaternion, aim.scale);
    node.traverse((n) => { if (n.isMesh && !!n.userData.lens === tinted) shapes.push(n); });
    node.add(aim);
    const lit = (list, kind) => { for (const n of shapes) { const m = new Mesh(n.geometry, lt[`own_${kind}${tinted ? "_glass" : ""}`]); m.name = "_veh_lit"; m.userData = { lamps, of: n }; m.renderOrder = 3; n.add(m); list.push(m); } };
    const glow = (list, mat, k) => { const s = new Sprite(mat); s.scale.set(k, k, 1); s.position.z = 0.035 * dir; s.renderOrder = 4; s.userData.lamps = lamps; aim.add(s); list.push(s); };
    for (const d of l.does) {
      if (d === "low") {
        lit(S.hls, "head"); glow(S.coronas, lt.coronaMatHl, P.corona); heads.push([l, aim]); S.always ||= !!l.always;
        const c = new Mesh(lt.coneGeo, lt.coneMat); c.name = "_veh_lit"; c.scale.set(P.coneW, P.coneH, P.coneL); c.position.z = 0.02; c.rotation.x = P.pitch; c.renderOrder = 2; c.userData.lamps = lamps; aim.add(c); S.cones.push(c);
      } else if (d === "tail") lit(S.tails, "tail");
      else if (d === "brake") { lit(S.brks, "brake"); glow(S.brks, lt.coronaMatBrk, P.corona * 0.7); }
      else if (d === "signal") { const L = /l$/.test(l.part) ? S.sigL : S.sigR; lit(L, "signal"); glow(L, lt.coronaMatAmb, P.corona * 0.54); }
      else if (d === "reverse") lit(S.back, "head");
      else if (d === "meter" || (!tinted && (d === "position" || d === "plate"))) lit(S.small, d === "meter" ? "meter" : "head");
    }
  }
  if (!heads.length) return S;
  const [[l, aim]] = heads;
  S.beam = heads.length > 1 ? { object, at: [0, l.at[1], l.at[2] + 0.05], half: Math.abs(l.at[0]), k: 1 } : { object: aim, at: [0, 0, 0.05], half: 0, k: 1 };
  return S;
}

/**
 * Attach shared smooth headlights, ground light pool, lens-flare coronas, volumetric beam cones,
 * taillights, brake lights, and turn/hazard indicators to a drivable vehicle `object`.
 */
export function attachVehLights(object, id, spec) {
  if (spec?.watercraft || (spec?.class || id) === "bicycle") { // (the makes of the catalog too)
    return () => {};
  }
  const lt = ensureVehLights();
  object.updateMatrixWorld(true);
  const bb = computeBodyBox(object);
  const isPoliceVar = !!object.getObjectByName("_var_police");
  const isAmbVar = !!object.getObjectByName("_var_ambulance");
  const sx = Math.round(((bb.max.x - bb.min.x) || 0) * 100);
  const sy = Math.round(((bb.max.y - bb.min.y) || 0) * 100);
  const sz = Math.round(((bb.max.z - bb.min.z) || 0) * 100);
  const cacheKey = `${id || "sedan"}|${spec?.class || ""}|${isAmbVar ? "a" : isPoliceVar ? "p" : ""}|${object.children?.length || 0}|${sx}x${sy}x${sz}`;
  let layout = vehLayoutCache.get(cacheKey);
  if (!layout) {
    layout = computeVehicleLayout(object, id, spec, bb, isPoliceVar, isAmbVar);
    vehLayoutCache.set(cacheKey, layout);
  }
  const { P, minY, fz, rz, lyF, lyR, lxF, lxR, sigFx, sigRx, sigFz, sigRz } = layout;

  const grp = new Group();
  grp.name = "_veh_lights";

  const mkLens = (mat, sx, sy, x, y, z, rx = 0, ry = 0) => {
    const m = new Mesh(lt.lensGeo, mat);
    m.scale.set(sx, sy, 1);
    m.position.set(x, y, z);
    if (rx || ry) m.rotation.set(rx, ry, 0);
    m.renderOrder = 3;
    grp.add(m);
    return m;
  };
  const mkCorona = (mat, scale, x, y, z) => {
    const s = new Sprite(mat);
    s.scale.set(scale, scale, 1);
    s.position.set(x, y, z);
    s.renderOrder = 4;
    grp.add(s);
    return s;
  };
  const mkCone = (x, y, z, yawOff = 0) => {
    const c = new Mesh(lt.coneGeo, lt.coneMat);
    c.scale.set(P.coneW, P.coneH, P.coneL);
    c.position.set(x, y, z);
    c.rotation.set(P.pitch, yawOff, 0);
    c.renderOrder = 2;
    grp.add(c);
    return c;
  };

  const own = spec?.lights ? ownLamps(object, spec.lights, P, lt) : null;
  const hls = own?.hls || (P.dualHead
    ? [
        mkLens(lt.hlMat, P.lw, P.lh, lxF, lyF, fz + 0.012, P.tiltX),
        mkLens(lt.hlMat, P.lw, P.lh, -lxF, lyF, fz + 0.012, P.tiltX),
      ]
    : [mkLens(lt.hlMat, P.lw, P.lh, 0, lyF, fz + 0.012, P.tiltX)]);

  const coronas = own?.coronas || (P.dualHead
    ? [
        mkCorona(lt.coronaMatHl, P.corona, lxF, lyF, fz + 0.035),
        mkCorona(lt.coronaMatHl, P.corona, -lxF, lyF, fz + 0.035),
      ]
    : [mkCorona(lt.coronaMatHl, P.corona, 0, lyF, fz + 0.035)]);

  const cones = own?.cones || (P.dualHead
    ? [
        mkCone(lxF, lyF, fz + 0.02, 0.025),
        mkCone(-lxF, lyF, fz + 0.02, -0.025),
      ]
    : [mkCone(0, lyF, fz + 0.02, 0)]);

  const pool = new Mesh(lt.poolGeo, P.dualHead ? lt.poolMat2 : lt.poolMat1);
  pool.scale.set(P.poolW, 1, P.poolL);
  pool.position.set(0, Math.max(0.035, minY + 0.035), fz - 0.35);
  pool.renderOrder = 1;
  grp.add(pool);

  const tails = own?.tails || (P.dualTail
    ? [
        mkLens(lt.tailMat, P.tw, P.th, lxR, lyR, rz - 0.012, 0, Math.PI),
        mkLens(lt.tailMat, P.tw, P.th, -lxR, lyR, rz - 0.012, 0, Math.PI),
      ]
    : [mkLens(lt.tailMat, P.tw, P.th, 0, lyR, rz - 0.012, 0, Math.PI)]);

  const brks = own?.brks || (P.dualTail
    ? [
        mkLens(lt.brkMat, P.tw * 1.18, P.th * 1.22, lxR, lyR, rz - 0.016, 0, Math.PI),
        mkLens(lt.brkMat, P.tw * 1.18, P.th * 1.22, -lxR, lyR, rz - 0.016, 0, Math.PI),
        mkCorona(lt.coronaMatBrk, P.corona * 0.72, lxR, lyR, rz - 0.035),
        mkCorona(lt.coronaMatBrk, P.corona * 0.72, -lxR, lyR, rz - 0.035),
      ]
    : [
        mkLens(lt.brkMat, P.tw * 1.22, P.th * 1.25, 0, lyR + 0.006, rz - 0.016, 0, Math.PI),
        mkCorona(lt.coronaMatBrk, P.corona * 0.68, 0, lyR + 0.006, rz - 0.035),
      ]);

  const sigL = own?.sigL || [
    mkLens(lt.ambMat, 0.11, 0.085, sigRx, lyR, sigRz - 0.016, 0, Math.PI),
    mkLens(lt.ambMat, 0.095, 0.08, sigFx, lyF, sigFz + 0.016),
    mkCorona(lt.coronaMatAmb, P.corona * 0.56, sigRx, lyR, sigRz - 0.032),
    mkCorona(lt.coronaMatAmb, P.corona * 0.52, sigFx, lyF, sigFz + 0.032),
  ];
  const sigR = own?.sigR || [
    mkLens(lt.ambMat, 0.11, 0.085, -sigRx, lyR, sigRz - 0.016, 0, Math.PI),
    mkLens(lt.ambMat, 0.095, 0.08, -sigFx, lyF, sigFz + 0.016),
    mkCorona(lt.coronaMatAmb, P.corona * 0.56, -sigRx, lyR, sigRz - 0.032),
    mkCorona(lt.coronaMatAmb, P.corona * 0.52, -sigFx, lyF, sigFz + 0.032),
  ];

  // (which parts' names, drive/dents.js, make each dark: a model with one lamp in the middle goes by either corner's too, one with two by the single one's)
  const HEAD = P.dualHead ? [["lamp_fl", "headlamp"], ["lamp_fr", "headlamp"]] : [["headlamp", "lamp_fl", "lamp_fr"]], TAIL = P.dualTail ? [["lamp_rl", "tail_lamp"], ["lamp_rr", "tail_lamp"]] : [["tail_lamp", "lamp_rl", "lamp_rr"]];
  if (!own) for (const [list, N] of [[hls, HEAD], [coronas, HEAD], [cones, HEAD], [tails, TAIL], [brks, TAIL], [sigL, [["signal_rl"], ["signal_fl"]]], [sigR, [["signal_rr"], ["signal_fr"]]]]) list.forEach((m, i) => { m.userData.lamps = N[i % N.length]; });
  const small = own?.small || [], back = own?.back || [], all = [...hls, ...coronas, ...cones, ...tails, ...brks, ...sigL, ...sigR, ...small, ...back];
  pool.visible = false;
  for (const m of all) m.visible = false;
  object.add(grp);

  const beam = own ? own.beam : { object, at: [0, lyF, fz + 0.05], half: P.dualHead ? lxF : 0, k: 1 };
  let out = null; // the lamps that broke, by their parts' names (drive/dents.js); true: all
  const works = (m) => !out || (out !== true && !m.userData.lamps.some((k) => out[k])), put = (list, on) => { for (const m of list) m.visible = on && works(m); };
  let lastH = false, lastLow = false, lastB = false, lastSL = false, lastSR = false, lastBack = false, lastRun = false, lastPlayer = false;
  /** run: it is being ridden or driven (some headlamps burn all day then); reverse: it backs. */
  const set = ({ headlights = false, brake = false, turn = 0, hazard = false, t = 0, isPlayer = false, run = false, reverse = false } = {}) => {
    const h = !!headlights, b = !!brake, pl = !!isPlayer, low = h || (!!run && !!own?.always), bk = !!reverse;
    const blink = (turn !== 0 || hazard) && Math.sin(t * 9.0) > 0;
    const sL = blink && (turn > 0 || hazard);
    const sR = blink && (turn < 0 || hazard);
    lastRun = run;
    if (pl !== lastPlayer) {
      lastPlayer = pl;
      const k = pl ? 1.18 : 1.0;
      pool.scale.set(P.poolW * (pl ? 1.10 : 1.0), 1, P.poolL * k);
      pool.material = P.dualHead ? (pl ? lt.poolMat2Player : lt.poolMat2) : (pl ? lt.poolMat1Player : lt.poolMat1);
      for (const c of cones) c.scale.set(P.coneW * (pl ? 1.10 : 1.0), P.coneH * (pl ? 1.08 : 1.0), P.coneL * k);
      for (const s of coronas) s.scale.setScalar(P.corona * (pl ? 1.16 : 1.0));
    }
    if (h !== lastH || low !== lastLow) {
      lastH = h; lastLow = low;
      put(hls, low); put(coronas, h); put(cones, h); put(small, h); put(tails, h && !lastB);
      if (beam) { beam.k = hls.filter(works).length / hls.length; if (!h) dark(beam); }
    }
    if (h && beam) shine(beam);
    pool.visible = flat && h && beam?.k > 0 && HOUR.value > 0.2;
    if (b !== lastB) { lastB = b; put(brks, b); put(tails, lastH && !b); }
    if (sL !== lastSL) { lastSL = sL; put(sigL, sL); }
    if (sR !== lastSR) { lastSR = sR; put(sigR, sR); }
    if (bk !== lastBack) { lastBack = bk; put(back, bk); }
  };
  set.broken = (o) => {
    out = o && o !== true ? { ...o } : o || null;
    for (const m of all) if (m.userData.of) m.geometry = m.userData.of.geometry; // (bent with its lamp, or whole again)
    const s = { headlights: lastH, brake: lastB, run: lastRun, reverse: lastBack, isPlayer: lastPlayer }; lastH = lastLow = lastB = lastSL = lastSR = lastBack = null; set(s);
  };
  const at = (N, x, y, z) => N.flatMap((L, i) => L.map((n) => [n, [i ? -x : x, y, z]]));
  set.lampAt = own ? {} : Object.fromEntries([...at(HEAD, lxF, lyF, fz), ...at(TAIL, lxR, lyR, rz)]); // (where the body round a broken one is dark; a lamp that is a part of its own breaks itself)
  return set;
}

/** Shared far-traffic / pooled-traffic smooth ground headlight pool & material helper. */
export function getTrafficLightPoolSpec(dual = true) {
  const lt = ensureVehLights();
  return {
    geometry: lt.poolGeo,
    material: dual ? lt.poolMat2 : lt.poolMat1,
    coronaTexture: lt.coronaTex,
    lensTexture: lt.lensTex,
  };
}
