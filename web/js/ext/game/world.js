// Role-play mode: the three.js diorama of one city (web/data/game/<id>.json, built from OpenStreetMap by
// pipeline/build/game_city.py) and everything that moves in it. Loaded only when the mode opens (with three.js).
// G1 art direction "sa bàn tí hon" (a miniature diorama): warm paints, a low sun with one soft shadow that follows the
// player, a hemisphere sky light, a sky gradient and haze by the hour (ACES tone mapping), nhà ống with shop fronts,
// awnings, plain sign boards, tiled or sheet roofs and water tanks, glass towers, window atlases drawn on canvases
// (lit at night), streets with sidewalks, kerbs and markings, street trees, poles and wires, lamps, vehicles shaped
// from street/mix.js kinds (no logos), a water shader, and chibi people. All art is drawn here in code.
// Draw calls stay few: one mesh with material groups for the buildings, merged ribbons, instanced trees, vehicles,
// boats, trains, people, poles and lamps; small groups for landmarks, markers and the avatars.
import {
  ACESFilmicToneMapping, AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, DynamicDrawUsage, Fog, Group, HemisphereLight, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, OctahedronGeometry, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Points, PointsMaterial, Quaternion, RepeatWrapping, SRGBColorSpace, Scene, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, TubeGeometry, UniformsLib, UniformsUtils, Vector3, WebGLRenderer, Euler, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, PMREMGenerator, Vector2,
} from "../../vendor/three/three.module.js"; // named imports: the build keeps only what is used
import { lodBands, lodFade } from "./look/lod.js";
import { buildings, polygons, ribbons, scatter, hex3, MAT, roadIndex, oldFabric, inside, heightGrid, zebras } from "./geom.js";
import { postChain } from "./post.js";
import { getAsset, kitMaterial, kitPatch, lodEntry, lodPatch } from "./assets.js"; // the GLB kit (G1.5 assets stream); every use keeps a procedural fallback
import { rng, pathOf, planVehicles, roadEnds, vehicleAt, planCrowd, walkerAt, heightAt, decodeLook, LOOK, along, blocker, lookTags } from "./logic.js";
import { VEH, PAL, SHIRTS, mixFor, pick } from "../street/mix.js";

const ROAD = [{ w: 16, c: "#303338" }, { w: 12, c: "#33363b" }, { w: 10, c: "#383a3e" }, { w: 8, c: "#3c3e42" }, { w: 5.5, c: "#45474a" }, { w: 4, c: "#a89a80" }];
const GROUND = "#c9c1af", WATER = "#3f8ea6", PARK = "#86b45e", WALK = "#cfc6b4", KERB = "#ece5d6";
const tmpM = new Matrix4(), tmpQ = new Quaternion(), tmpS = new Vector3(1, 1, 1), tmpP = new Vector3(), UP = new Vector3(0, 1, 0), tmpE = new Euler(), aE = new Euler(0, 0, 0, "YXZ");
const out3 = [0, 0, 0];

/** Geometry from geom.js arrays; flat = a ground layer (normals straight up), else normals from the faces. */
function geo({ position, color, index, uv, kitc }, flat = true) {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(position, 3));
  g.setAttribute("color", new BufferAttribute(color, 3));
  if (uv) g.setAttribute("uv", new BufferAttribute(uv, 2));
  if (kitc) g.setAttribute("kitc", new BufferAttribute(kitc, 2));
  g.setIndex(new BufferAttribute(index, 1));
  if (flat) { const n = new Float32Array(position.length); for (let i = 1; i < n.length; i += 3) n[i] = 1; g.setAttribute("normal", new BufferAttribute(n, 3)); }
  else g.computeVertexNormals();
  return g;
}
/** A matrix from position, rotation (x, y, z) and scale. */
const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(tmpE.set(rx, ry, rz)), new Vector3(sx, sy, sz));
/**
 * Merge parts [geometry, "#colour", matrix?, tint?] into one geometry with vertex colours, normals and a "tint"
 * attribute (0 keep the colour, 1 the instance's first paint, 2 its second: vehicles and people, see tinted()).
 */
export function merge(parts) {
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
const NIGHT = { uLamps: { value: 0 } };
function tinted(o = {}) {
  const m = new MeshLambertMaterial({ vertexColors: true, ...o });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, NIGHT);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float tint;\nattribute vec3 paintA;\nattribute vec3 paintB;\nvarying float vLamp;")
      .replace("#include <color_vertex>", "#include <color_vertex>\nvLamp = tint > 3.5 ? 2.0 : tint > 2.5 ? 1.0 : 0.0;\n#ifdef USE_INSTANCING\nvColor.rgb = tint < 0.5 || tint > 2.5 ? vColor.rgb : tint < 1.5 ? paintA : paintB;\n#endif");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vLamp;\nuniform float uLamps;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += (vLamp > 1.5 ? vec3(2.2, 0.15, 0.1) : vec3(3.0, 2.6, 1.8)) * step(0.5, vLamp) * uLamps;");
  };
  m.customProgramCacheKey = () => "tinted";
  m.userData.gm = { tinted: true, night: NIGHT }; // (hints for the WebGPU path, gpu.js)
  return m;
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
export function label(text, sub, { color = "#fff8e6", bg = "rgba(20,24,30,0.72)", scale = 1 } = {}) {
  const c = document.createElement("canvas"), x = c.getContext("2d"), dpr = 2;
  const f1 = `600 ${15 * dpr}px "Be Vietnam Pro", system-ui, sans-serif`, f2 = `${11 * dpr}px "Be Vietnam Pro", system-ui, sans-serif`;
  x.font = f1;
  let w = x.measureText(text).width;
  if (sub) { x.font = f2; w = Math.max(w, x.measureText(sub).width); }
  const H = (sub ? 40 : 24) * dpr;
  c.width = Math.ceil(w + 16 * dpr); c.height = H;
  x.fillStyle = bg;
  x.beginPath(); x.roundRect(0, 0, c.width, H, 7 * dpr); x.fill();
  x.fillStyle = color; x.font = f1; x.textBaseline = "top"; x.fillText(text, 8 * dpr, 4 * dpr);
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
// windows lit at night (a seeded share of them, so streets do not light up in a grid) ---------------------------------
function facade(kind, px, seed) {
  const S = px * 8, c = document.createElement("canvas"), l = document.createElement("canvas");
  c.width = c.height = l.width = l.height = S;
  const x = c.getContext("2d"), y = l.getContext("2d"), r = rng(seed);
  y.fillStyle = "#000"; y.fillRect(0, 0, S, S);
  const q = px / 32; // drawn on a 32-unit tile
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const X = col * px, Y = (7 - row) * px; // canvas y down; texture v up
    const R = (a, b, w, h, f) => { x.fillStyle = f; x.fillRect(X + a * q, Y + b * q, w * q, h * q); };
    const lit = (a, b, w, h, on) => { if (on) { y.fillStyle = r() < 0.25 ? "#ffd7a0" : "#ffbf6a"; y.fillRect(X + a * q, Y + b * q, w * q, h * q); } };
    const night = r() < (kind === "glass" ? 0.42 : 0.5);
    if (kind === "shop") { // a nhà ống front: one tile = the whole width of the house
      R(0, 0, 32, 32, "#f6f1e6");
      if (row === 0) { // the shop: an open front or a rolled shutter, under the awning line
        const open = r() < 0.65;
        R(2, 9, 28, 23, open ? "#3a2f28" : "#a7a29a");
        if (open) { R(4, 14, 8, 14, ["#e8c35a", "#c0392b", "#5aa0d8", "#7bbf6a"][col % 4]); R(14, 18, 12, 10, "#d9cdb8"); lit(2, 9, 28, 23, true); }
        else for (let k = 0; k < 7; k++) R(2, 10 + k * 3, 28, 1, "#8d887f");
        R(0, 30, 32, 2, "#9e978a");
      } else {
        const style = (col + row * 3) % 4;
        R(0, 30, 32, 2, "#00000018");
        if (style === 0) { R(6, 6, 20, 18, "#7393a3"); R(15, 6, 2, 18, "#e9e2d2"); lit(6, 6, 20, 18, night); R(3, 21, 26, 2, "#56606a"); for (let k = 0; k < 7; k++) R(4 + k * 4, 23, 1, 7, "#56606a"); R(3, 29, 26, 2, "#c9c1b0"); } // window + balcony rail
        else if (style === 1) { R(5, 4, 9, 20, "#2f6a58"); R(18, 4, 9, 20, "#2f6a58"); R(9, 4, 1, 20, "#24503f"); R(22, 4, 1, 20, "#24503f"); lit(14, 4, 4, 20, night); R(3, 24, 26, 2, "#b7ae9c"); } // green shutters (cửa chớp)
        else if (style === 2) { R(4, 5, 24, 17, "#86a6b4"); R(4, 5, 24, 2, "#e9e2d2"); lit(4, 7, 24, 15, night); R(2, 22, 28, 8, "#e0d6c4"); R(4, 24, 6, 4, "#bdbdb6"); } // glass door + a parapet and an AC unit
        else { R(8, 6, 16, 16, "#7a95a2"); R(8, 13, 16, 1, "#e9e2d2"); lit(8, 6, 16, 16, night); R(6, 4, 20, 2, "#c7bba5"); for (let k = 0; k < 5; k++) R(9 + k * 3.5, 6, 1, 16, "#2a2622"); } // window with a grille
      }
    } else if (kind === "plain") { // side and back walls: plaster, the odd small window, damp stains
      R(0, 0, 32, 32, "#f3eee4");
      if (r() < 0.4) R(r() * 20, 4 + r() * 18, 6 + r() * 6, 2 + r() * 4, "#e3dccd");
      if (r() < 0.35) { R(12, 10, 7, 9, "#7d929c"); lit(12, 10, 7, 9, night && r() < 0.6); }
      R(0, 31, 32, 1, "#00000012");
    } else if (kind === "house") { // low houses and villas: shuttered windows, a door on the ground floor
      R(0, 0, 32, 32, "#f5f0e5");
      if (row === 0 && col % 3 === 0) { R(10, 8, 12, 24, "#6b4a2e"); R(15.5, 8, 1, 24, "#4a3220"); lit(11, 9, 10, 4, night); }
      else { R(9, 7, 14, 16, "#7590a0"); R(9, 14, 14, 1, "#e9e2d2"); R(15.5, 7, 1, 16, "#e9e2d2"); R(5, 7, 4, 16, "#3f7a62"); R(23, 7, 4, 16, "#3f7a62"); lit(9, 7, 14, 16, night); R(8, 23, 16, 2, "#d9cfbc"); }
      R(0, 30, 32, 2, "#00000014");
    } else if (kind === "apt") { // apartment blocks: window bands, AC units, balconies
      R(0, 0, 32, 32, "#efebe3");
      if (row === 0) { R(2, 8, 28, 24, "#5f7783"); R(2, 8, 28, 3, "#d8cfbe"); lit(2, 11, 28, 21, true); }
      else { R(3, 6, 26, 15, "#7895a5"); R(3, 6, 10, 4, "#a9c0cb"); R(15.5, 6, 1, 15, "#dcd6ca"); lit(3, 6, 26, 15, night); R(2, 21, 28, 3, "#d4ccbd"); if (r() < 0.45) R(22, 15, 6, 5, "#c8c8c2"); if (r() < 0.2) R(4, 10, 8, 6, ["#c0392b", "#2e86c1", "#e6b422"][col % 3]); }
      R(0, 30, 32, 2, "#00000014");
    } else { // glass: curtain wall with mullions and spandrels
      R(0, 0, 32, 32, "#7f9db0");
      const g = 140 + (r() * 30) | 0;
      R(1, 1, 30, 24, `rgb(${g - 60},${g - 25},${g})`);
      R(0, 25, 32, 7, "#b8c6cf"); R(15.5, 0, 1, 32, "#c7d2d9"); R(0, 0, 1, 32, "#c7d2d9");
      lit(1, 1, 30, 24, night || row === 0);
      R(3, 3, 8, 3, "#ffffff22");
    }
  }
  const t = (cv) => { const tx = new CanvasTexture(cv); tx.wrapS = tx.wrapT = RepeatWrapping; tx.colorSpace = SRGBColorSpace; tx.anisotropy = 4; return tx; };
  return { map: t(c), lit: t(l) };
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
const HOLE = { uEye: { value: new Vector3() }, uFocus: { value: new Vector3() }, uHole: { value: 1 } };
// G1.6: the box version of a kit house (vertices with kitc, geom.js) is dropped within uKit.z m of uKit.xy, where the
// kit's modules draw it (the shadow pass keeps the boxes: the house's volume casts the shadow)
const KITU = { uKit: { value: new Vector3(0, 0, 0) } };
/** The see-through hole (and, tag "box", the kit-house drop; tag "kit", the kit paints) on a material. */
function holed(m, tag = "") {
  m.onBeforeCompile = (s) => {
    if (tag === "kit") { // the kit's paints; at night a seeded half of the dark glass (per instance and floor) lit warm
      kitPatch(s);
      Object.assign(s.uniforms, NIGHT);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vKl;")
        .replace("#include <color_vertex>", "#include <color_vertex>\n#ifdef USE_INSTANCING\nvKl = step(0.5, fract(sin(dot(instanceMatrix[3].xz + floor(position.y / 3.0) * 7.31, vec2(12.9898, 78.233))) * 43758.5));\n#else\nvKl = 0.0;\n#endif");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vKl;\nuniform float uLamps;")
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n{ float kl = dot(vColor.rgb, vec3(0.3, 0.59, 0.11)); totalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * 0.9 * uLamps * vKl * step(kl, 0.16) * step(vColor.r + 0.04, vColor.b); }");
    }
    Object.assign(s.uniforms, HOLE);
    if (tag !== "kit") lodPatch(s); // (the building tiles' and trees' near/far crossfade; kitPatch has its own)
    if (tag === "box") {
      Object.assign(s.uniforms, KITU);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 kitc;\nuniform vec3 uKit;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nif (distance(kitc, uKit.xy) < uKit.z) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);");
    }
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWp;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n#ifdef USE_INSTANCING\nvWp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vWp;\nuniform vec3 uEye;\nuniform vec3 uFocus;\nuniform float uHole;")
      .replace("void main() {", `void main() {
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
  };
  m.customProgramCacheKey = () => `holed${tag}`;
  m.userData.gm = { ...m.userData.gm, holed: HOLE, ...(tag === "box" && { box: KITU }), ...(tag === "kit" && { kit: NIGHT }) }; // (hints for gpu.js)
  return m;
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
export function groundBake(C, rows, half, N) {
  const m = (2 * half) / N, cv = document.createElement("canvas");
  cv.width = cv.height = N;
  const x = cv.getContext("2d", { willReadFrequently: true });
  const P = (px, py) => [(px + half) / m, (half - py) / m];
  const path = (row, from, close) => { x.beginPath(); for (let i = from; i + 1 < row.length; i += 2) { const [a, b] = P(row[i], row[i + 1]); if (i === from) x.moveTo(a, b); else x.lineTo(a, b); } if (close) x.closePath(); };
  const layer = (draw) => { x.fillStyle = "#fff"; x.fillRect(0, 0, N, N); x.fillStyle = x.strokeStyle = "#000"; x.lineCap = x.lineJoin = "round"; draw(); const d = x.getImageData(0, 0, N, N).data, o = new Float32Array(N * N); for (let i = 0; i < o.length; i++) o[i] = d[i * 4] / 255; return o; };
  const foot = layer(() => { for (const row of rows) { path(row, 2, true); x.fill(); } });
  const near = layer(() => { for (const row of rows) { path(row, 2, true); x.fill(); } for (const r of C.roads || []) { x.lineWidth = ((ROAD[r[0]]?.w || 4) + 8) / m; path(r, 1, false); x.stroke(); } for (const p of C.parks || []) { path(p, 0, true); x.fill(); } });
  const dry = layer(() => { for (const w of C.water || []) { path(w, 0, true); x.fill(); } for (const r of C.rivers || []) { if (r[0] <= 0) continue; x.lineWidth = Math.min(r[0], 400) / m; path(r, 1, false); x.stroke(); } if (C.land?.length) { x.fillStyle = "#fff"; for (const l of C.land) { path(l, 0, true); x.fill(); } } });
  if (C.base === "sea" && !C.land?.length) dry.fill(0);
  blur(foot, N, Math.max(1, Math.round(2.5 / m))); blur(near, N, Math.max(1, Math.round(9 / m))); blur(dry, N, Math.max(1, Math.round(14 / m)));
  const data = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { // texture row 0 = the south edge
    const s = (N - 1 - j) * N + i, d = (j * N + i) * 4;
    data[d] = foot[s] * 255; data[d + 1] = near[s] * 255; data[d + 2] = dry[s] * 255; data[d + 3] = 255;
  }
  const tex = new DataTexture(data, N, N);
  tex.magFilter = LinearFilter; tex.minFilter = LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.needsUpdate = true;
  return tex;
}
const GB = { uGB: { value: null }, uGHalf: { value: 1500 }, uGrass: { value: new Color("#7fa956") } };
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
varying vec2 vGw; uniform sampler2D uGB; uniform float uGHalf; uniform vec3 uGrass;
float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
{ vec4 gb = texture2D(uGB, vec2(vGw.x + uGHalf, uGHalf - vGw.y) / (2.0 * uGHalf));
  diffuseColor.rgb *= 1.0 - ${ao.toFixed(2)} * (1.0 - gb.r);
  ${grass ? `float nz = gn(vGw * 0.045) * 0.65 + gn(vGw * 0.19) * 0.35, gr = smoothstep(0.35, 0.8, gb.g) * smoothstep(0.42, 0.6, nz) * gb.b;
  diffuseColor.rgb = mix(diffuseColor.rgb, uGrass * (0.82 + 0.36 * gn(vGw * 1.3)) * (1.0 - 0.55 * (1.0 - gb.r)), gr);` : ""} }`);
  };
  m.customProgramCacheKey = () => `grounded${ao}${grass}${prev ? "h" : ""}`;
  m.userData.gm = { ...m.userData.gm, grounded: { ao, grass, uni: GB } };
  return m;
}
// small KTX2 detail textures (web/assets/game/tex, generated by tools/game_textures.py; manifest.json): near-white
// albedo multiplied by the paints, tangent normals; uv in metres → repeat 1 / tile_m. Missing or unsupported: plain paints.
const TEX = { plaster: 2, tiles: 1.6, glass: 6, asphalt: 4, paving: 3.2, grass: 3 };
async function loadTextures(renderer, phone) {
  // KTX2 needs the Basis transcoder (a blob: worker + WebAssembly); a page whose CSP forbids either gets the WebP twins
  const csp = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content || "";
  const ktx = !csp || (/wasm-unsafe-eval/.test(csp) && /worker-src[^;]*blob:/.test(csp));
  const base = new URL("assets/game/tex/", document.baseURI).href; // (page-relative: the built bundle moves the modules)
  let ld;
  if (ktx) {
    const { KTX2Loader } = await import("../../vendor/three/addons/loaders/KTX2Loader.js");
    ld = new KTX2Loader().setTranscoderPath(new URL("assets/game/basis/", document.baseURI).href).detectSupport(renderer);
  } else {
    const { TextureLoader } = await import("../../vendor/three/three.module.js");
    ld = new TextureLoader();
  }
  const out = {}, jobs = [];
  for (const [name, tile] of Object.entries(TEX)) for (const kind of phone || name === "glass" ? ["albedo"] : ["albedo", "normal"]) {
    jobs.push(ld.loadAsync(`${base}${name}_${kind}.${ktx ? "ktx2" : "webp"}`).then((t) => {
      t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(1 / tile, 1 / tile); t.anisotropy = phone ? 2 : 8;
      if (!ktx && kind === "albedo") t.colorSpace = SRGBColorSpace;
      (out[name] ||= {})[kind] = t;
    }).catch((e) => console.warn("game: texture", name, kind, e)));
  }
  await Promise.all(jobs);
  ld.dispose?.();
  return out;
}

// --- sky, water ----------------------------------------------------------------------------------------------------
function skyDome() {
  const m = new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new Color("#7fb2e0") }, hor: { value: new Color("#e8eef0") }, sun: { value: new Vector3(0, 1, 0) }, sunC: { value: new Color("#fff1d6") }, night: { value: 0 } },
    vertexShader: "varying vec3 vD; void main() { vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 top; uniform vec3 hor; uniform vec3 sun; uniform vec3 sunC; uniform float night; varying vec3 vD;
      void main() {
        float h = clamp(vD.y, -0.2, 1.0);
        vec3 c = mix(hor, top, smoothstep(0.0, 0.55, h));
        float s = max(dot(normalize(vD), normalize(sun)), 0.0);
        c += sunC * (pow(s, 600.0) * 2.0 + pow(s, 12.0) * 0.25) * (1.0 - night * 0.8);
        vec3 q = floor(vD * 260.0); float st = fract(sin(dot(q, vec3(12.99, 78.23, 37.71))) * 43758.5);
        c += vec3(step(0.9975, st) * night * smoothstep(0.05, 0.4, h));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  m.userData.gm = { kind: "sky" };
  const s = new Mesh(new SphereGeometry(900, 32, 16), m);
  s.frustumCulled = false; s.renderOrder = -1;
  return s;
}
/**
 * Water (G1.5): shallow teal at the shore deepening to blue (the ground bake's B channel: distance inside the shore),
 * small ripples near the eye, the sky's gradient in the reflection, a darker band where the shore's trees and
 * buildings would reflect, a light line at the very edge, sun glints by day and a warm sheen of the city at night.
 */
function waterMat() {
  return new ShaderMaterial({
    userData: { gm: { kind: "water" } },
    fog: true, transparent: false,
    uniforms: UniformsUtils.merge([UniformsLib.fog, { t: { value: 0 }, deep: { value: new Color("#2a6f8f") }, shallow: { value: new Color("#5fae9f") }, sky: { value: new Color("#cfe3ee") }, skyTop: { value: new Color("#7fb2e0") }, refl: { value: new Color("#3d5a3c") }, sun: { value: new Vector3(0.3, 0.8, 0.2) }, sunC: { value: new Color("#fff1d6") }, glow: { value: 0 }, uGB: { value: null }, uGHalf: { value: 1500 } }]),
    vertexShader: `varying vec3 vW;
      #include <fog_pars_vertex>
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: `uniform float t; uniform vec3 deep; uniform vec3 shallow; uniform vec3 sky; uniform vec3 skyTop; uniform vec3 refl; uniform vec3 sun; uniform vec3 sunC; uniform float glow; uniform sampler2D uGB; uniform float uGHalf; varying vec3 vW;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        vec2 p = vW.xz;
        float w1 = sin(p.x * 0.21 + t * 1.1) + sin(p.y * 0.17 - t * 0.9) * 0.8 + sin((p.x + p.y) * 0.53 + t * 1.7) * 0.35 + sin((p.x - p.y) * 1.3 - t * 2.3) * 0.15;
        float dx = cos(p.x * 0.21 + t * 1.1) * 0.21 + cos((p.x + p.y) * 0.53 + t * 1.7) * 0.18 + cos((p.x - p.y) * 1.3 - t * 2.3) * 0.2;
        float dz = cos(p.y * 0.17 - t * 0.9) * 0.14 + cos((p.x + p.y) * 0.53 + t * 1.7) * 0.18 - cos((p.x - p.y) * 1.3 - t * 2.3) * 0.2;
        float fade = clamp(1.0 - length(cameraPosition - vW) / 260.0, 0.0, 1.0); // small ripples only near the eye (no stripes far off)
        vec3 n = normalize(vec3(-dx * 0.12 * fade, 1.0, -dz * 0.12 * fade));
        vec3 v = normalize(cameraPosition - vW);
        float fr = pow(1.0 - max(dot(n, v), 0.0), 4.0);
        float dry = texture2D(uGB, vec2(vW.x + uGHalf, uGHalf - vW.z) / (2.0 * uGHalf)).b; // 0.5 at the shore … 0 deep
        float depth = smoothstep(0.55, 0.05, dry);
        vec3 c = mix(shallow, deep, depth) * (1.0 + 0.05 * w1 * fade);
        vec3 r = reflect(-v, n);
        vec3 sk = mix(sky, skyTop, smoothstep(0.0, 0.45, r.y));
        float band = smoothstep(0.08, 0.42, dry) * (1.0 - smoothstep(0.5, 0.62, dry)); // where the shore reflects
        sk = mix(sk, refl, band * 0.75);
        c = mix(c, sk, 0.12 + fr * 0.5 + band * 0.25);
        c = mix(c, vec3(0.86, 0.9, 0.86), smoothstep(0.47, 0.56, dry) * 0.35); // a light line at the edge
        c += sunC * pow(max(dot(r, normalize(sun)), 0.0), 90.0) * 1.6;
        c += vec3(1.0, 0.72, 0.4) * glow * (0.05 * fr + band * 0.18 * (0.6 + 0.4 * sin(p.x * 0.9 + w1 * 2.0) * sin(p.y * 0.7 + t)));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

// --- vehicles: generic shapes from street/mix.js kinds, real sizes (m), facing +z; paintA = body, paintB = rider ------
const VSIZE = { scooter: [1.85, 0.7], underbone: [1.9, 0.62], sport: [2, 0.75], escooter: [1.75, 0.7], delivery: [1.9, 0.75], cargo: [2.1, 1.1], bicycle: [1.7, 0.5], xichlo: [2.4, 1],
  sedan: [4.5, 1.75], hatch: [3.9, 1.7], suv: [4.6, 1.85], mpv: [4.6, 1.8], pickup: [5.2, 1.85], taxi: [4.4, 1.72], bus: [10.5, 2.5], coach: [12, 2.5], boxtruck: [7, 2.3], container: [12.5, 2.5] };
const box = (w, h, l) => new BoxGeometry(w, h, l);
const wheel = (r, w) => new CylinderGeometry(r, r, w, 8).rotateZ(Math.PI / 2);
function rider(z, seat, parts) { // a rider: shirt (paintB), a helmet, skin hands
  parts.push([new CapsuleGeometry(0.2, 0.3, 2, 6), "#ffffff", M(0, seat + 0.38, z, -0.15), 2]);
  parts.push([new SphereGeometry(0.17, 7, 5), "#e9c3a0", M(0, seat + 0.86, z + 0.02)]);
  parts.push([new SphereGeometry(0.19, 7, 4, 0, Math.PI * 2, 0, Math.PI * 0.55), ["#2a2622", "#c0392b", "#f4f1e8", "#2f6db5"][Math.abs(Math.round(z * 10)) % 4], M(0, seat + 0.9, z + 0.01)]);
  parts.push([box(0.1, 0.1, 0.45), "#ffffff", M(0.2, seat + 0.5, z + 0.25, 0.3), 2], [box(0.1, 0.1, 0.45), "#ffffff", M(-0.2, seat + 0.5, z + 0.25, 0.3), 2]);
  parts.push([box(0.14, 0.14, 0.45), "#2f3a4f", M(0.14, seat + 0.05, z + 0.18, 0.2)], [box(0.14, 0.14, 0.45), "#2f3a4f", M(-0.14, seat + 0.05, z + 0.18, 0.2)]);
}
function vehicleGeo(id) {
  const [L, W] = VSIZE[id], p = [];
  const cls = VEH.find((v) => v.id === id).cls;
  if (cls === "bike") {
    if (id === "bicycle") {
      p.push([wheel(0.33, 0.05), "#2a2622", M(0, 0.33, 0.55)], [wheel(0.33, 0.05), "#2a2622", M(0, 0.33, -0.55)], [box(0.05, 0.05, 1.1), "#ffffff", M(0, 0.6, 0, 0.2), 1], [box(0.05, 0.5, 0.05), "#ffffff", M(0, 0.55, -0.15), 1]);
      rider(-0.15, 0.55, p);
    } else if (id === "xichlo") {
      p.push([wheel(0.3, 0.06), "#2a2622", M(0.42, 0.3, 0.55)], [wheel(0.3, 0.06), "#2a2622", M(-0.42, 0.3, 0.55)], [wheel(0.33, 0.05), "#2a2622", M(0, 0.33, -0.9)]);
      p.push([box(0.9, 0.35, 0.8), "#ffffff", M(0, 0.62, 0.5), 1], [box(0.9, 0.55, 0.15), "#ffffff", M(0, 0.95, 0.15), 1], [new CylinderGeometry(0.5, 0.5, 0.9, 10, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), "#2f6a58", M(0, 1.15, 0.45)]);
      p.push([box(0.05, 0.05, 1.3), "#2a2622", M(0, 0.6, -0.3)]);
      rider(-0.85, 0.75, p);
    } else {
      const big = id === "cargo" ? 1.15 : 1;
      p.push([wheel(0.27, 0.12), "#2a2622", M(0, 0.27, L * 0.36)], [wheel(0.27, 0.12), "#2a2622", M(0, 0.27, -L * 0.36)]);
      p.push([new CapsuleGeometry(0.22, L * 0.55, 2, 6).rotateX(Math.PI / 2), "#ffffff", M(0, 0.45, 0, 0, 0, 0, 1, 0.8, 1), 1]);
      p.push([box(0.3, 0.12, 0.6), "#2a2622", M(0, 0.7, -0.15)], [box(0.5, 0.06, 0.06), "#2a2622", M(0, 1.0, L * 0.38)], [box(0.12, 0.45, 0.1), "#ffffff", M(0, 0.78, L * 0.38, -0.3), 1]);
      p.push([box(0.14, 0.1, 0.05), "#fff3c4", M(0, 0.95, L * 0.42), 3], [box(0.12, 0.06, 0.04), "#b8322a", M(0, 0.62, -L * 0.45), 4]);
      if (id === "delivery") p.push([box(0.5, 0.45, 0.45), ["#3d9a5b", "#d8483a", "#e9c547", "#2f6db5"][2], M(0, 1.05, -0.7)]);
      if (id === "cargo") p.push([box(1.0 * big, 0.6, 0.8), "#8a5a2e", M(0, 1.0, -0.6)], [box(0.9, 0.2, 0.7), "#c7d9d2", M(0, 1.4, -0.6)]);
      rider(-0.1, 0.72, p);
    }
  } else if (cls === "car") {
    const cab = { sedan: [-0.22, 0.52, 0.5], hatch: [-0.3, 0.6, 0.52], suv: [-0.2, 0.62, 0.62], mpv: [-0.05, 0.78, 0.62], pickup: [0.1, 0.32, 0.6], taxi: [-0.22, 0.52, 0.5] }[id];
    const h0 = id === "suv" || id === "pickup" ? 0.42 : 0.32, body = id === "suv" || id === "mpv" ? 0.72 : 0.62;
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) p.push([wheel(0.33, 0.24), "#22201e", M(sx * (W / 2 - 0.12), 0.33, sz * L * 0.32)]);
    p.push([box(W, body, L), "#ffffff", M(0, h0 + body / 2, 0), 1]);
    const cl = L * cab[1], cz = L * (cab[0] + 0.0), ch = cab[2];
    p.push([box(W * 0.86, ch, cl), "#ffffff", M(0, h0 + body + ch / 2, cz), 1]);
    p.push([box(W * 0.88, ch * 0.7, cl * 0.92), "#22303c", M(0, h0 + body + ch * 0.42, cz)], [box(W * 0.8, ch * 0.66, cl * 1.02), "#22303c", M(0, h0 + body + ch * 0.4, cz)]);
    p.push([box(0.3, 0.12, 0.05), "#fff3c4", M(W * 0.32, h0 + body * 0.7, L / 2), 3], [box(0.3, 0.12, 0.05), "#fff3c4", M(-W * 0.32, h0 + body * 0.7, L / 2), 3]);
    p.push([box(0.3, 0.1, 0.05), "#b8322a", M(W * 0.34, h0 + body * 0.75, -L / 2), 4], [box(0.3, 0.1, 0.05), "#b8322a", M(-W * 0.34, h0 + body * 0.75, -L / 2), 4]);
    if (id === "taxi") p.push([box(0.5, 0.18, 0.25), "#ffd85a", M(0, h0 + body + ch + 0.09, cz)]);
    if (id === "pickup") p.push([box(W * 0.9, 0.3, L * 0.38), "#3a3530", M(0, h0 + body + 0.02, -L * 0.28)]);
  } else {
    for (const [sx, sz] of [[1, 0.36], [-1, 0.36], [1, -0.3], [-1, -0.3]]) p.push([wheel(0.5, 0.35), "#22201e", M(sx * (W / 2 - 0.2), 0.5, sz * L)]);
    for (const sx of [1, -1]) p.push([box(0.35, 0.18, 0.05), "#fff3c4", M(sx * W * 0.36, 0.9, L / 2 + 0.02), 3], [box(0.3, 0.15, 0.05), "#b8322a", M(sx * W * 0.38, 1.0, -L / 2 - 0.02), 4]);
    if (id === "bus" || id === "coach") {
      const H = id === "coach" ? 3.3 : 2.9;
      p.push([box(W, H - 0.5, L), "#ffffff", M(0, 0.45 + (H - 0.5) / 2, 0), 1]);
      p.push([box(W + 0.02, 0.85, L * 0.86), "#22303c", M(0, H - 0.75, -L * 0.04)], [box(W * 0.9, 1.1, 0.05), "#22303c", M(0, H - 0.95, L / 2)]);
      p.push([box(W * 0.9, 0.12, L * 0.9), "#f4f1e8", M(0, H - 0.02, 0)]);
    } else {
      p.push([box(W, 1.9, 2.0), "#ffffff", M(0, 1.45, L / 2 - 1.0), 1], [box(W * 0.92, 0.75, 0.05), "#22303c", M(0, 1.85, L / 2 + 0.01)]);
      p.push([box(W, id === "container" ? 2.6 : 2.4, L - 2.3), id === "container" ? "#ffffff" : "#f4f1e8", M(0, 0.6 + (id === "container" ? 1.3 : 1.2), -1.15), id === "container" ? 2 : 0]);
    }
  }
  return merge(p);
}
const CAR_PAINT = [1, 1, 1, 2, 2, 5, 3, 4, 6, 7].map((i) => PAL[i]), BIKE_PAINT = [2, 14, 3, 16, 4, 5].map((i) => PAL[i]);
const SHIRT = SHIRTS.map((i) => PAL[i]), CONTAINER = [22, 23, 24].map((i) => PAL[i]);

// --- trees (G1.5: real street-tree sizes, crowns of several soft blobs in varied greens, shaded darker underneath and
// inside: a baked ambient occlusion in the vertex colours). bàng: wide tiers ~7 m; sao/dầu: a tall straight trunk and a
// narrow crown ~14 m; a round crown ~7 m. Blob normals point out from each blob's centre, so low-poly shapes light softly.
function blob(r) {
  const g = new IcosahedronGeometry(r, 0), p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { tmpP.set(p.getX(i), p.getY(i), p.getZ(i)).normalize(); n.setXYZ(i, tmpP.x, tmpP.y, tmpP.z); }
  return g;
}
/** Darken a merged tree's leaves (green-ish vertices) toward the bottom of the crown and its middle (baked AO). */
function shadeCrown(g, y0, y1, rad) {
  const p = g.attributes.position, c = g.attributes.color;
  for (let i = 0; i < p.count; i++) {
    if (c.getY(i) <= c.getX(i)) continue; // the trunk
    const up = Math.min(1, Math.max(0, (p.getY(i) - y0) / (y1 - y0))), out = Math.min(1, Math.hypot(p.getX(i), p.getZ(i)) / rad);
    const k = 0.62 + 0.3 * up + 0.16 * out;
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
  return g;
}
function treeGeos(phone) {
  const trunk = "#6b4f35", G = ["#5f9a45", "#6aa64c", "#4f8a3c", "#76b055", "#588f3e"];
  const bang = [[new CylinderGeometry(0.13, 0.22, 3.4, 6, 1, true), trunk, M(0, 1.7, 0, 0.04, 0, 0.05)]];
  [[3.3, 2.6, 5], [4.3, 2.0, 4], [5.2, 1.3, 3]].forEach(([y, R, n], t) => { // three tiers of flat leaf clusters
    for (let k = 0; k < (phone ? n - 1 : n); k++) { const a = (k / n) * 6.283 + t; bang.push([blob(1.15), G[(k + t) % 5], M(Math.cos(a) * R * 0.55, y + (k % 2) * 0.15, Math.sin(a) * R * 0.55, 0, a, 0, 1.2, 0.55, 1.2)]); }
  });
  const sao = [[new CylinderGeometry(0.16, 0.26, 10, 6, 1, true), "#7a6450", M(0, 5, 0)]];
  [[0, 10.4, 0, 1.6], [0.9, 11.6, 0.4, 1.3], [-0.8, 12, -0.5, 1.25], [0.2, 13.2, -0.2, 1.1], [-0.3, 9.6, 0.8, 1.15], [0.6, 9.9, -0.9, 1.1]].slice(0, phone ? 4 : 6)
    .forEach(([x, y, z, r], k) => sao.push([blob(r), G[k % 5], M(x, y, z, 0, k, 0, 1, 1.15, 1)]));
  const round = [[new CylinderGeometry(0.15, 0.24, 2.8, 6, 1, true), trunk, M(0, 1.4, 0)]];
  [[0, 4.4, 0, 1.9], [1.3, 4.0, 0.5, 1.4], [-1.2, 4.1, -0.5, 1.4], [0.4, 4.0, -1.3, 1.35], [-0.5, 4.2, 1.3, 1.35], [0.2, 5.6, 0.1, 1.3]].slice(0, phone ? 4 : 6)
    .forEach(([x, y, z, r], k) => round.push([blob(r), G[(k + 2) % 5], M(x, y, z, 0, k * 0.7, 0, 1, 0.85, 1)]));
  return [shadeCrown(merge(bang), 2.9, 5.8, 3), shadeCrown(merge(sao), 8.5, 14.3, 2.4), shadeCrown(merge(round), 2.8, 6.8, 2.8)];
}

/** The far trees (look: beyond TREE_D of the camera): a trunk and one crown each, ~20 triangles, same sizes. */
function lowTrees() {
  const T = (h, r) => new CylinderGeometry(r * 0.6, r, h, 4, 1, true), C = (r, sy) => new OctahedronGeometry(r, 0).scale(1, sy, 1);
  return [merge([[T(3.4, 0.2), "#6b4f35", M(0, 1.7, 0)], [C(2.9, 0.62), "#5f9a45", M(0, 4.2, 0)]]),
    merge([[T(10, 0.24), "#7a6450", M(0, 5, 0)], [C(2.1, 1.25), "#588f3e", M(0, 11.2, 0)]]),
    merge([[T(2.8, 0.22), "#6b4f35", M(0, 1.4, 0)], [C(2.6, 0.9), "#6aa64c", M(0, 4.4, 0)]])];
}

// --- people: chibi figures drawn in code (original) ----------------------------------------------------------------
const HAIR = "#1d1a18";
const shade = (h, k) => { const c = hex3(h); return `#${c.map((v) => Math.round(Math.max(0, Math.min(1, v * k)) * 255).toString(16).padStart(2, "0")).join("")}`; };
/**
 * A person from a look code; ghost = translucent (another player). About 1.55 m tall with a big round head (chibi);
 * faces +z of its group. group.userData.anim(dt, move 0..1, run) swings the legs and arms, bobs and breathes.
 */
export function avatar(look, ghost = false) {
  const L = decodeLook(look), g = new Group();
  const col = LOOK.colour[L.colour], skin = LOOK.skin[L.skin], w = [0.86, 1, 1.16][L.build], o = L.outfit;
  const mat = new MeshLambertMaterial({ vertexColors: true, ...(ghost ? { transparent: true, opacity: 0.55, depthWrite: false } : {}) });
  const mesh = (parts, x = 0, y = 0, z = 0) => { const m = new Mesh(merge(parts), mat); m.position.set(x, y, z); m.castShadow = !ghost; g.add(m); return m; };
  const trousers = ["#f7f3ea", "#2b2a33", "#3b4f74", "#3a3d46", "#3b4f74"][o];
  const shoes = o === 0 ? "#d8c7a0" : "#2a2622";
  const hip = 0.56;
  // legs: pivots at the hips, geometry hanging down
  const leg = (sx) => mesh([
    [new CapsuleGeometry(o <= 1 ? 0.11 * w : 0.095 * w, 0.32, 3, 8), trousers, M(0, -0.25, 0)],
    [new SphereGeometry(0.1, 8, 6), shoes, M(0, -0.5, 0.04, 0, 0, 0, 1, 0.6, 1.5)],
  ], sx * 0.1 * w, hip, 0);
  const legL = leg(1), legR = leg(-1);
  // body
  const body = [];
  if (o === 4) body.push([new CapsuleGeometry(0.24 * w, 0.26, 4, 10), col, M(0, 0.82, 0, 0, 0, 0, 1, 1, 0.82)], [box(0.02, 0.36, 0.02), "#2a2622", M(0, 0.82, 0.2)], [new SphereGeometry(0.16, 8, 6), shade(col, 0.8), M(0, 1.02, -0.15, 0, 0, 0, 1.2, 0.6, 0.8)]);
  else body.push([new CapsuleGeometry(0.2 * w, 0.26, 4, 10), col, M(0, 0.82, 0, 0, 0, 0, 1, 1, 0.82)]);
  if (o === 0) body.push([new CylinderGeometry(0.075, 0.08, 0.07, 10), col, M(0, 1.04, 0)], [box(0.04, 0.12, 0.02), shade(col, 0.75), M(0.07, 0.92, 0.16, 0, 0, -0.5)]); // mandarin collar, the side opening
  if (o === 1) for (let k = 0; k < 4; k++) body.push([new SphereGeometry(0.015, 5, 4), "#efe6d2", M(0, 0.95 - k * 0.07, 0.17)]);
  if (o === 1) body.push([new CylinderGeometry(0.2 * w, 0.25 * w, 0.14, 10), col, M(0, 0.62, 0)]);
  if (o === 3) body.push([box(0.2, 0.05, 0.12), "#f7f3ea", M(0, 1.02, 0.08)], [box(0.025, 0.3, 0.02), shade(col, 1.15), M(0, 0.85, 0.165)], [new CylinderGeometry(0.205 * w, 0.205 * w, 0.05, 10), "#3a2a20", M(0, 0.63, 0)]);
  if (o === 2) body.push([new CylinderGeometry(0.07, 0.08, 0.04, 10), shade(col, 0.85), M(0, 1.03, 0)]);
  body.push([new CylinderGeometry(0.06, 0.07, 0.08, 8), skin, M(0, 1.06, 0)]);
  const torso = mesh(body);
  // áo dài flaps: front and back panels from the waist to the ankles (sway with the stride)
  let flapF = null, flapB = null;
  if (o === 0) {
    flapF = mesh([[box(0.3 * w, 0.62, 0.025), col, M(0, -0.31, 0)]], 0, 0.7, 0.13);
    flapB = mesh([[box(0.32 * w, 0.62, 0.025), col, M(0, -0.31, 0)]], 0, 0.7, -0.13);
  }
  // arms: pivots at the shoulders
  const sleeve = o === 2 ? skin : col;
  const arm = (sx) => mesh([
    [new CapsuleGeometry(0.065, 0.12, 3, 6), col, M(0, -0.06, 0)],
    [new CapsuleGeometry(0.058, 0.16, 3, 6), sleeve, M(0, -0.2, 0)],
    [new SphereGeometry(0.065, 8, 6), skin, M(0, -0.33, 0)],
  ], sx * 0.26 * w, 0.98, 0);
  const armL = arm(1), armR = arm(-1);
  // head: the face on +z (eyes with a highlight, brows, blush, a small mouth), hair, hat
  const hd = [[new SphereGeometry(0.3, 18, 14), skin, M(0, 0, 0, 0, 0, 0, 1, 0.94, 0.96)],
    [new SphereGeometry(0.06, 8, 6), skin, M(0.29, -0.02, 0)], [new SphereGeometry(0.06, 8, 6), skin, M(-0.29, -0.02, 0)]];
  for (const sx of [1, -1]) {
    hd.push([new SphereGeometry(0.05, 10, 8), "#241c18", M(sx * 0.105, -0.01, 0.272, 0, 0, 0, 0.85, 1.15, 0.5)]);
    hd.push([new SphereGeometry(0.017, 6, 5), "#ffffff", M(sx * 0.105 + 0.015, 0.02, 0.298)]);
    hd.push([box(0.08, 0.016, 0.02), HAIR, M(sx * 0.11, 0.085, 0.28, 0, 0, sx * -0.12)]);
    hd.push([new SphereGeometry(0.04, 8, 6), "#f29a8e", M(sx * 0.17, -0.08, 0.235, 0, 0, 0, 1, 0.6, 0.4)]);
  }
  hd.push([new SphereGeometry(0.03, 8, 6), "#9c3b2e", M(0, -0.13, 0.272, 0, 0, 0, 1.3, 0.55, 0.5)]);
  const hairC = L.hair === 4 ? shade(skin, 0.55) : HAIR;
  const cap = (r = 0.315) => [new SphereGeometry(r, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hairC, M(0, 0.02, -0.015, -0.25)];
  if (L.hair !== 4) hd.push(cap(), [box(0.42, 0.08, 0.1), hairC, M(0, 0.18, 0.22, -0.5)]);
  else hd.push(cap(0.303));
  if (L.hair === 1) hd.push([box(0.5, 0.5, 0.12), hairC, M(0, -0.18, -0.2)], [box(0.08, 0.36, 0.1), hairC, M(0.27, -0.12, 0.05)], [box(0.08, 0.36, 0.1), hairC, M(-0.27, -0.12, 0.05)]);
  if (L.hair === 2) hd.push([new SphereGeometry(0.12, 10, 8), hairC, M(0, 0.2, -0.27)]);
  if (L.hair === 3) for (let k = 0; k < 9; k++) { const a = (k / 9) * 6.283; hd.push([new SphereGeometry(0.09, 7, 5), hairC, M(Math.cos(a) * 0.24, 0.17 + (k % 2) * 0.05, Math.sin(a) * 0.24 - 0.04)]); }
  const hatC = L.hat === 2 ? "#c0392b" : col;
  if (L.hat === 1) hd.push([new ConeGeometry(0.56, 0.34, 20, 1), "#e9d8a6", M(0, 0.33, 0)], [new ConeGeometry(0.5, 0.3, 20, 1, true), "#d6c38c", M(0, 0.31, 0)], [box(0.012, 0.32, 0.012), "#8a6a3a", M(0.2, -0.13, 0.12)], [box(0.012, 0.32, 0.012), "#8a6a3a", M(-0.2, -0.13, 0.12)]);
  else if (L.hat === 2) hd.push([new SphereGeometry(0.345, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), hatC, M(0, 0.03, -0.02, -0.15)], [new CylinderGeometry(0.2, 0.2, 0.025, 12, 1, false, -0.9, 1.8), "#2a2622", M(0, 0.06, 0.08)], [box(0.012, 0.3, 0.012), "#2a2622", M(0.25, -0.15, 0.06)], [box(0.012, 0.3, 0.012), "#2a2622", M(-0.25, -0.15, 0.06)]);
  else if (L.hat === 3) hd.push([new SphereGeometry(0.325, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), hatC, M(0, 0.05, -0.02, -0.2)], [new CylinderGeometry(0.2, 0.2, 0.025, 14, 1, false, -1.1, 2.2), hatC, M(0, 0.14, 0.15, 0.12)]);
  const head = mesh(hd, 0, 1.36, 0);
  let phase = 0, idle = 0;
  g.userData.anim = (dt, move = 0, run = false) => {
    phase += dt * (run ? 11 : 7.5) * (move > 0 ? 1 : 0);
    idle += dt;
    const s = Math.sin(phase), amp = move * (run ? 0.85 : 0.55);
    legL.rotation.x = s * amp; legR.rotation.x = -s * amp;
    armL.rotation.x = -s * amp * 0.9 + (run ? -0.35 : 0) * move; armR.rotation.x = s * amp * 0.9 + (run ? -0.35 : 0) * move;
    armL.rotation.z = 0.12 + (1 - move) * 0.04 * Math.sin(idle * 1.7); armR.rotation.z = -armL.rotation.z;
    const bob = Math.abs(Math.cos(phase)) * 0.045 * move, breathe = (1 - move) * Math.sin(idle * 2.1) * 0.012;
    torso.position.y = bob; torso.scale.y = 1 + breathe; torso.rotation.x = run ? 0.16 * move : 0.04 * move;
    head.position.y = 1.36 + bob + breathe * 0.9; head.rotation.y = (1 - move) * Math.sin(idle * 0.45) * 0.22; head.rotation.x = torso.rotation.x * 0.5;
    armL.position.y = armR.position.y = 0.98 + bob;
    if (flapF) { flapF.rotation.x = -Math.abs(s) * amp * 0.5 - (run ? 0.25 : 0) * move; flapB.rotation.x = Math.abs(s) * amp * 0.4 + 0.1 * move; flapF.position.y = flapB.position.y = 0.7 + bob; }
  };
  g.userData.anim(0, 0);
  g.userData.dispose = () => { g.traverse((m) => m.geometry?.dispose?.()); mat.dispose(); };
  return g;
}

/**
 * A live preview of a look for the character dialog: its own small renderer on `canvas` (a turntable on a round
 * tile, walking a few seconds, then standing). {set(look), render(t), dispose()}. Drawn by the mode's frame loop.
 */
export function preview(canvas) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputColorSpace = SRGBColorSpace; renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
  const scene = new Scene(), cam = new PerspectiveCamera(30, canvas.clientWidth / Math.max(1, canvas.clientHeight), 0.1, 50);
  cam.position.set(0, 1.35, 4.6); cam.lookAt(0, 0.85, 0);
  const sun = new DirectionalLight("#fff1d6", 2.4); sun.position.set(2, 4, 3);
  scene.add(new HemisphereLight("#dfeaff", "#b49a78", 1.5), sun);
  const tile = new Mesh(merge([[new CylinderGeometry(1.1, 1.18, 0.16, 32), "#86b45e", M(0, -0.08, 0)], [new CylinderGeometry(1.18, 1.22, 0.1, 32), "#cfc6b4", M(0, -0.2, 0)]]), new MeshLambertMaterial({ vertexColors: true }));
  scene.add(tile);
  let av = null;
  return {
    set(look) { if (av) { scene.remove(av); av.userData.dispose(); } av = avatar(look); scene.add(av); },
    render(t, dt = 1 / 30) {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (w && h && (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio()))) { renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
      if (!av) return;
      const walking = t % 8 < 4.5;
      av.rotation.y = t * 0.55;
      av.userData.anim(dt, walking ? 1 : 0, false);
      renderer.render(scene, cam);
    },
    dispose() { if (av) av.userData.dispose(); tile.geometry.dispose(); tile.material.dispose(); renderer.dispose(); },
  };
}

// --- landmarks drawn from primitives where the data names them (original silhouettes, not copies of photographs) --
/** A kit model with its LOD levels (look/lod.js; a plain Mesh when it has one level): a Group of one mesh per level,
 * lodUpdate() shows the level(s) of the camera's distance and sets their crossfade. */
function lodObject(name) {
  const e = lodEntry(name), a = getAsset(name);
  if (!e) return new Mesh(a.geometry, a.material);
  const g = new Group();
  const parts = e.lods.map((l) => { const x = l.level ? getAsset(`${name}@${l.level}`) : a, m = new Mesh(x.geometry, x.material); m.castShadow = m.receiveShadow = true; m.userData.level = l.level; g.add(m); return m; });
  g.userData.lod = { e, parts, key: "" };
  return g;
}
const lodV = new Vector3();
/** cfg = {fovY, viewH, tier, key}: the bands are recomputed when the key changes. */
function lodUpdate(o, camera, cfg) {
  const L = o.userData.lod;
  if (L.key !== cfg.key) {
    L.key = cfg.key;
    const bands = lodBands(L.e, cfg);
    for (const m of L.parts) {
      const b = (m.userData.band = bands.find((x) => x.level === m.userData.level) || null), n = m.geometry.attributes.position.count;
      if (!b) continue;
      const f = lodFade(b), arr = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) arr.set(f, i * 4);
      m.geometry.setAttribute("lodF", new BufferAttribute(arr, 4));
    }
  }
  const d = camera.position.distanceTo(o.getWorldPosition(lodV));
  for (const m of L.parts) { const b = m.userData.band; m.visible = !!b && d >= b.from * 0.9 - 1 && d < b.to * 1.1 + 1; }
}

function landmarkModels(C, ground, roadD) {
  const parts = [], meshes = [], by = (re) => (C.landmarks || []).find((l) => re.test(l.name));
  // a kit model (assets.js) when its pack is in: a Mesh of its own, its +z turned to `yaw` (0 north, east positive)
  const kit = (name, x, y, yaw, sz = 1) => { if (!getAsset(name)) return false; const m = lodObject(name); m.position.set(x, ground(x, y) + 0.05, -y); m.rotation.y = Math.PI - yaw; m.scale.set(1, 1, sz); m.castShadow = m.receiveShadow = true; meshes.push(m); return true; };
  const facing = (l) => { let best = 0, bd = Infinity; for (let k = 0; k < 16; k++) { const a = (k / 16) * 6.2832, d = roadD(l.x + Math.sin(a) * 30, l.y + Math.cos(a) * 30); if (d < bd) { bd = d; best = a; } } return best; }; // toward the nearest street (yaw: 0 north)
  const at = (l, list) => { const g = ground(l.x, l.y); for (const [geom, c, m] of list) parts.push([geom, c, new Matrix4().makeTranslation(l.x, g, -l.y).multiply(m || new Matrix4())]); };
  const tower = (stone, roof) => [ // a small three-tier tower on a round islet
    [new CylinderGeometry(7, 8, 0.8, 18), "#7f8f62", M(0, 0.3, 0)],
    [box(4.4, 3.2, 4.4), stone, M(0, 2.3, 0)], [box(3.6, 2.6, 3.6), stone, M(0, 5.2, 0)], [box(2.6, 2.2, 2.6), stone, M(0, 7.6, 0)],
    [new ConeGeometry(2.4, 1.4, 4), roof, M(0, 9.4, 0, 0, Math.PI / 4)], [box(1.2, 1.6, 4.5), "#3c3a34", M(0, 1.6, 0)], [box(4.5, 1.6, 1.2), "#3c3a34", M(0, 1.6, 0)],
  ];
  const tr = by(/^Tháp Rùa$/); if (tr && !kit("lm_thaprua", tr.x, tr.y, 0)) at(tr, tower("#d9cfb4", "#8e8a78"));
  const bt = by(/^Chợ Bến Thành$/);
  if (bt && getAsset("lm_benthanh_tower")) { // the clock tower faces the nearest street, the hall behind it
    const f = facing(bt);
    kit("lm_benthanh_tower", bt.x, bt.y, f); kit("lm_benthanh_hall", bt.x - Math.sin(f) * 3.75, bt.y - Math.cos(f) * 3.75, f);
  } else if (bt) at(bt, [ // the market's clock tower
    [box(6, 14, 6), "#efe2bc", M(0, 7, 0)], [box(7, 1, 7), "#d9c690", M(0, 14.4, 0)], [box(4.6, 4.5, 4.6), "#efe2bc", M(0, 17, 0)],
    ...[0, 1, 2, 3].map((k) => [new CylinderGeometry(1.4, 1.4, 0.2, 18).rotateX(Math.PI / 2), "#fbfbf2", M(Math.sin((k * Math.PI) / 2) * 2.35, 17, Math.cos((k * Math.PI) / 2) * 2.35, 0, (k * Math.PI) / 2)]),
    [new ConeGeometry(3.6, 2.4, 4), "#a8462a", M(0, 20.4, 0, 0, Math.PI / 4)],
  ]);
  for (const re of [/^Nhà thờ Đức Bà/, /^Nhà thờ Lớn$/]) { // twin bell towers of the cathedrals
    const c = by(re);
    if (c && re.source.includes("Đức") && kit("lm_ducba", c.x, c.y, facing(c))) continue;
    if (c) at(c, [-1, 1].flatMap((s) => [[box(6, 30, 6), re.source.includes("Đức") ? "#b8644a" : "#9a958a", M(s * 9, 15, 0)], [new ConeGeometry(4.3, 13, 4), "#4f5a62", M(s * 9, 36.5, 0, 0, Math.PI / 4)]]).concat([[box(12, 18, 7), re.source.includes("Đức") ? "#b8644a" : "#9a958a", M(0, 9, 0)]]));
  }
  // Cầu Rồng: a golden dragon arching from the data's "Dragon's Tail" point to its "Dragon's Head" point
  const head = by(/^Dragon's Head$/), tail = by(/^Dragon's Tail$/);
  if (head && tail && getAsset("lm_caurong_seg")) { // the kit's 40 m humps tiled along the bridge, the tail and the head at the ends
    const L = Math.hypot(head.x - tail.x, head.y - tail.y), n = Math.max(1, Math.round(L / 40)), f = Math.atan2(head.x - tail.x, head.y - tail.y);
    for (let i = 0; i < n; i++) { const q = (i + 0.5) / n; kit("lm_caurong_seg", tail.x + (head.x - tail.x) * q, tail.y + (head.y - tail.y) * q, f, L / (n * 40)); }
    kit("lm_caurong_tail", tail.x, tail.y, f + Math.PI); kit("lm_caurong_head", head.x, head.y, f);
  } else if (head && tail) {
    const pts = [];
    for (let k = 0; k <= 60; k++) {
      const f = k / 60, x = tail.x + (head.x - tail.x) * f, y = tail.y + (head.y - tail.y) * f;
      pts.push(new Vector3(x, ground(x, y) + 9 + Math.abs(Math.sin(f * Math.PI * 4.5)) * 16 * Math.sin(f * Math.PI * 0.95 + 0.1), -y));
    }
    parts.push([new TubeGeometry(new CatmullRomCurve3(pts), 160, 1.6, 8), "#d9a521"]);
    const hd = new Vector3(head.x, ground(head.x, head.y) + 14, -head.y), dir = Math.atan2(head.x - tail.x, -(head.y - tail.y));
    parts.push([new SphereGeometry(3.2, 12, 10), "#d9a521", M(hd.x, hd.y, hd.z, 0, dir, 0, 1, 0.8, 1.5)], [new ConeGeometry(0.8, 3, 6), "#b3801a", M(hd.x, hd.y + 3, hd.z, -0.5, dir)]);
  }
  return { geo: parts.length ? merge(parts) : null, meshes };
}

/**
 * Build the scene for city data C. opts: {phone (fewer and cheaper things), canvas}. Returns {scene, camera, renderer,
 * tick(t), view(px, py, pz) (shadow and see-through hole follow the player), ground(x, y), items (interactables),
 * walkers(t), setDay(hour), dispose(), stats, block (collision + camera rays)}.
 */
export function buildWorld(C, opts) {
  const t0 = performance.now();
  const half = C.half_m, phone = !!opts.phone;
  // G2's optional fields: Microsoft footprints where OSM has none (buildings_ms, src 4 = own height), islands (land),
  // reefs, and a sea base (island scenes)
  const allB = (C.buildings || []).concat(C.buildings_ms || []), sea = C.base === "sea";
  const ter = C.terrain, relief = ter?.z?.length ? Math.max(...ter.z) - Math.min(...ter.z) : 0;
  const base = ter?.z?.length ? Math.min(...ter.z) : 0;
  // coarse elevation (ETOPO) only where the city has real relief; flat otherwise (a 1.8 km grid would only tilt streets)
  const ground = relief > 15 ? (x, y) => heightAt(ter, half, x, y) - base : () => 0;
  const gpu = opts.gpu || null; // ?gpu=webgpu: three.js WebGPURenderer (gpu.js), else WebGL 2
  // G5d: a session keeps one WebGL renderer across scenes (opts.renderer): a new scene never re-creates the context
  const shared = !gpu && opts.renderer || null;
  const renderer = shared || (gpu ? new gpu.WebGPURenderer({ canvas: opts.canvas, antialias: !phone, powerPreference: "high-performance" }) : new WebGLRenderer({ canvas: opts.canvas, antialias: !phone, powerPreference: "high-performance" }));
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, phone ? 1.25 : 1.75));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap; // (this three.js build folds PCFSoft into PCF; shadow.radius softens it)
  const aniso = gpu ? (phone ? 2 : 8) : Math.min(phone ? 2 : 8, renderer.capabilities.getMaxAnisotropy());
  const scene = new Scene();
  const sky = new Color("#cfe0ea");
  scene.background = sky;
  // desktop sees past the scene to the G4 country terrain around it (hills, rice, forest) before the haze closes in
  const FAR = phone ? 950 : 4200;
  scene.fog = new Fog(sky, phone ? 160 : 220, FAR);
  const camera = new PerspectiveCamera(50, 1, 0.5, FAR + 150); // nothing past the haze is drawn
  camera.layers.enableAll(); // 0 the scene, 1 the labels (the post chain draws them last)
  const hemi = new HemisphereLight("#dfeaff", "#b49a78", 1.2);
  const sun = new DirectionalLight("#fff1d6", 2.4);
  const SH = phone ? 70 : 120;
  sun.castShadow = true;
  sun.shadow.mapSize.set(phone ? 512 : 1024, phone ? 512 : 1024);
  Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 10, far: 1400 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.5; sun.shadow.radius = phone ? 2 : 3;
  scene.add(hemi, sun, sun.target);
  const dome = skyDome(), domeU = dome.material.uniforms; scene.add(dome); // (uniforms kept: gpu.js swaps the material)
  const disposables = [];
  const keep = (x) => { disposables.push(x); return x; };

  // ground: a warm paved base with a faint grain
  const size = half * 2 + 1200, gseg = relief > 15 ? 48 : 1;
  const gg = new PlaneGeometry(size, size, gseg, gseg);
  gg.rotateX(-Math.PI / 2);
  if (gseg > 1) { const p = gg.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, ground(p.getX(i), -p.getZ(i)) - 0.3); gg.computeVertexNormals(); }
  else gg.translate(0, -0.3, 0);
  const uv = gg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * size / 40, uv.getY(i) * size / 40);
  const gtex = keep(noiseTex(3, 236, 12)); gtex.anisotropy = aniso;
  const tb0 = performance.now();
  GB.uGB.value = keep(groundBake(C, allB, half, phone ? 512 : 1024)); GB.uGHalf.value = half;
  const bakeMs = performance.now() - tb0;
  const groundM = new Mesh(gg, grounded(new MeshLambertMaterial({ color: GROUND, map: gtex }), 0.5, true));
  groundM.receiveShadow = true; scene.add(groundM);
  const wmat = waterMat();
  wmat.uniforms.uGB.value = GB.uGB.value; wmat.uniforms.uGHalf.value = half;
  if (sea) { groundM.material.dispose(); groundM.material = wmat; groundM.receiveShadow = false; }

  const flat = (c, o = {}, ao = 0) => { const m = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: c, ...o }); return ao ? grounded(m, ao) : m; };
  const texUse = []; // [material, texture name, normal too] — filled in when the KTX2 files arrive
  const add = (g, m, recv = true) => { const x = new Mesh(g, m); x.receiveShadow = recv; scene.add(x); return x; };
  if (C.parks?.length) {
    const pg = geo(polygons(C.parks, PARK, 0.05, ground)), col = pg.attributes.color, r0 = rng(5);
    for (let i = 0; i < col.count; i++) { const k = 0.9 + r0() * 0.18; col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k); }
    texUse.push([add(pg, flat(-1, {}, 0.45)).material, "grass", 1]);
  }
  if (C.water?.length) add(geo(polygons(C.water, WATER, 0.12, ground)), Object.assign(wmat, { side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), false);
  if (C.land?.length) add(geo(polygons(C.land, GROUND, 0.16, ground)), flat(-3));
  if (C.reefs?.length) add(geo(polygons(C.reefs, "#8fd3c8", 0.14, ground)), flat(-3, { transparent: true, opacity: 0.6 }), false);
  const riverRows = (C.rivers || []).filter((r) => r[0] > 0);
  if (riverRows.length) add(geo(ribbons(riverRows.map((r) => [Math.min(r[0], 400), ...r.slice(1)]), (w) => ({ w, c: WATER, lift: 0.11 }), ground)), wmat, false);
  // streets: sidewalk band, kerb line, carriageway, markings (each a merged ribbon; later ones drawn on top)
  if (C.roads?.length) {
    const st = (c, f) => (ROAD[c] ? f(ROAD[c], c) : null);
    texUse.push([add(geo(ribbons(C.roads, (c) => st(c, (s) => (c >= 5 ? null : { w: s.w + (c <= 1 ? 7 : 4.5), c: WALK, lift: 0.14 })), ground)), flat(-2, {}, 0.6)).material, "paving", 1]);
    add(geo(ribbons(C.roads, (c) => st(c, (s) => (c >= 5 ? null : { w: s.w + 0.7, c: KERB, lift: 0.16 })), ground)), flat(-3, {}, 0.45));
    texUse.push([add(geo(ribbons(C.roads, (c) => st(c, (s) => ({ ...s, lift: 0.2 + (5 - c) * 0.004 })), ground)), flat(-4, {}, 0.45)).material, "asphalt", 1]);
    add(geo(zebras(C.roads, (c) => ROAD[c].w, ground)), flat(-6));
    add(geo(dashes(C.roads.filter((r) => r[0] <= 3), (c) => (c <= 1 ? { w: 0.25, c: "#f3d36b", dash: 4, gap: 0 } : { w: 0.18, c: "#f1efe6", dash: 3, gap: 4 }), ground)), flat(-6));
  }
  if (C.rail?.length) {
    add(geo(ribbons(C.rail, (k) => ({ w: k ? 7 : 5, c: k ? "#9a8f84" : "#7d6e62", lift: 0.3 }), ground)), flat(-5));
    add(geo(ribbons(C.rail.flatMap((row) => [-0.75, 0.75].map((o) => offsetRow(row, o))), () => ({ w: 0.14, c: "#cfd3d6", lift: 0.36 }), ground)), flat(-7));
  }

  // buildings: one mesh, a material per group (facade atlases lit at night, roofs)
  // in tiles (about 500 m), so the camera and the shadow pass skip what they do not see
  const roadD = roadIndex(C.roads), tile = Math.max(250, (half * 2) / 12), tiles = new Map(); // (≈250 m: finer culling)
  for (const row of allB) { const k = `${Math.floor(row[2] / tile)},${Math.floor(row[3] / tile)}`; (tiles.get(k) || tiles.set(k, []).get(k)).push(row); }
  const ta0 = performance.now(), grid = heightGrid(allB, half);
  // G1.7: colonial-era facades within 220 m of these French-era landmarks (by Wikidata id, when the scene lists them):
  // TP.HCM Notre-Dame cathedral, Central Post Office, Opera House, City Hall, Fine Arts Museum; Hà Nội Opera House, Bắc
  // Bộ Phủ, St Joseph's Cathedral, National Museum of Vietnamese History. A styling rule, not a heritage map.
  const coAt = (C.landmarks || []).filter((l) => COLONIAL_WIKI.has(l.wiki));
  const bopt = { tags: lookTags(C.look), roadD, old: oldFabric(allB, C.zones), detail: !phone, grid, blocks: !!getAsset("mr_shop"), colonial: coAt.length ? (x, y) => coAt.some((l) => (l.x - x) ** 2 + (l.y - y) ** 2 < 220 * 220) : null };
  const bgeo = { n: 0, styles: {}, tanks: [], tiles: [], kit: [], blocks: [] };
  const tileRows = [...tiles.values()];
  for (const rows of tileRows) {
    const b = buildings(rows, ground, bopt);
    bgeo.n += b.n; for (const v of b.tanks) bgeo.tanks.push(v); bgeo.tiles.push(b);
    for (const o of b.kit) bgeo.kit.push(o);
    for (const o of b.blocks) bgeo.blocks.push(o);
    for (const [k, v] of Object.entries(b.styles)) bgeo.styles[k] = (bgeo.styles[k] || 0) + v;
  }
  const px = phone ? 32 : 64;
  const kinds = [["shop", 11], ["plain", 12], ["house", 13], ["apt", 14], ["glass", 15]].map(([k, s]) => facade(k, px, s));
  for (const f of kinds) { f.map.anisotropy = f.lit.anisotropy = aniso; keep(f.map); keep(f.lit); }
  const bmats = [];
  bmats[MAT.SHOP] = kinds[0]; bmats[MAT.PLAIN] = kinds[1]; bmats[MAT.HOUSE] = kinds[2]; bmats[MAT.APT] = kinds[3]; bmats[MAT.GLASS] = kinds[4];
  // glass (desktop): a light PBR surface reflecting the sky (an environment from the sky dome, setDay); the rest Lambert
  const facadeMats = bmats.map((f, k) => holed(k === MAT.GLASS && !phone ? new MeshStandardMaterial({ vertexColors: true, map: f.map, emissiveMap: f.lit, emissive: new Color("#ffffff"), emissiveIntensity: 0, roughness: 0.22, metalness: 0.45 })
    : new MeshLambertMaterial({ vertexColors: true, map: f.map, emissiveMap: f.lit, emissive: new Color("#ffffff"), emissiveIntensity: 0 }), "box"));
  for (const k of [MAT.SHOP, MAT.PLAIN, MAT.HOUSE, MAT.APT]) texUse.push([facadeMats[k], "plaster", 2]);
  if (!phone) texUse.push([facadeMats[MAT.GLASS], "glass", 3]);
  const rtex = keep(roofTex());
  facadeMats[MAT.ROOF] = holed(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), "box");
  facadeMats[MAT.PITCH] = holed(new MeshLambertMaterial({ vertexColors: true, map: rtex, side: DoubleSide }), "box");
  texUse.push([facadeMats[MAT.PITCH], "tiles", 1]);
  // PBR hints for the real look (look/shade.js): plaster and paint rough, tiles a little less, glass keeps its own
  for (const [k, p] of [[MAT.SHOP, 0.82], [MAT.PLAIN, 0.9], [MAT.HOUSE, 0.86], [MAT.APT, 0.8], [MAT.ROOF, 0.93], [MAT.PITCH, 0.72]]) facadeMats[k].userData.pbr = { roughness: p };
  // building tiles (≈250 m, frustum-culled by the camera and the shadow pass), each in three meshes crossfaded by the
  // distance of each vertex from the camera (assets.js lodPatch): near = the footprints with their roofs; its details
  // (awnings, balconies, parapets, stair heads) within TILE_D[1]; far = one oriented box with a flat roof per
  // building (geom.js far) beyond TILE_D[0]. One-instance InstancedMeshes: the fade is a per-instance attribute.
  const tileLod = [], tileOne = (g, mat, c) => {
    const m = new InstancedMesh(g, mat, 1);
    m.setMatrixAt(0, tmpM.makeTranslation(c.x, 0, c.z)); m.computeBoundingSphere();
    g.setAttribute("lodF", new InstancedBufferAttribute(new Float32Array(4), 4));
    m.castShadow = m.receiveShadow = true; scene.add(m);
    return m;
  };
  const farOpt = { ...bopt, far: true, detail: false, blocks: false };
  bgeo.tiles.forEach((b, ti) => {
    const bg = geo(b, false);
    bg.computeBoundingBox();
    const c = bg.boundingBox.getCenter(new Vector3()).setY(0);
    bg.translate(-c.x, 0, -c.z); // (the instance carries the centre: the shader's distance is to it)
    for (const gr of b.groups) if (gr.mat !== MAT.DETAIL) bg.addGroup(gr.start, gr.count, gr.mat);
    const t = { c, near: tileOne(bg, facadeMats, c), detail: null, far: null };
    t.r = Math.hypot(bg.boundingBox.max.x - bg.boundingBox.min.x, bg.boundingBox.max.z - bg.boundingBox.min.z) / 2;
    const dg = b.groups.find((gr) => gr.mat === MAT.DETAIL);
    if (dg) {
      const g2 = new BufferGeometry();
      for (const k in bg.attributes) if (k !== "lodF") g2.setAttribute(k, bg.attributes[k]);
      g2.setIndex(bg.index); g2.setDrawRange(dg.start, dg.count); bg.computeBoundingSphere(); g2.boundingSphere = bg.boundingSphere;
      t.detail = tileOne(g2, facadeMats[MAT.ROOF], c);
    }
    const fb = buildings(tileRows[ti], ground, farOpt), fg = geo(fb, false);
    fg.translate(-c.x, 0, -c.z);
    for (const gr of fb.groups) fg.addGroup(gr.start, gr.count, gr.mat);
    t.far = tileOne(fg, facadeMats, c);
    tileLod.push(t);
  });
  let tileKey = "";
  /** Each draw: which of a tile's meshes are in, and (on a tier change) their fades. */
  function tilesLod() {
    const [D, Dd] = TILE_D(), key = `${D}|${Dd}`, cp = camera.position;
    for (const t of tileLod) {
      if (key !== tileKey) {
        // (negative = by each vertex's distance, assets.js: a tile is ~250 m across)
        t.near.geometry.attributes.lodF.array.set([0, 0, -D * 0.9, -D * 1.1]); t.far.geometry.attributes.lodF.array.set([-D * 0.9, -D * 1.1, 0, 0]);
        t.detail?.geometry.attributes.lodF.array.set([0, 0, -Dd * 0.9, -Dd * 1.1]);
        for (const m of [t.near, t.far, t.detail]) if (m) m.geometry.attributes.lodF.needsUpdate = true;
      }
      const d = Math.hypot(t.c.x - cp.x, t.c.z - cp.z), r = t.r; // (nearest and farthest parts: d ∓ r)
      t.near.visible = d - r < D * 1.1 + 1; t.far.visible = d + r > D * 0.9 - 1; if (t.detail) t.detail.visible = d - r < Dd * 1.1 + 1;
    }
    tileKey = key;
  }
  delete bgeo.tiles;
  const aoMs = performance.now() - ta0; // (footprints + baked AO + normals)
  const block = blocker(allB, half);
  // rooftop water tanks (stainless, on a small stand)
  const nt = bgeo.tanks.length / 5, TK = bgeo.tanks;
  let tankM = null;
  /** The procedural tanks, less those on the kit houses drawn now (within r of x, y). */
  const fillTanks = (x = 0, y = 0, r = 0, far = Infinity) => {
    if (!tankM) return;
    let n = 0;
    for (let i = 0; i < nt; i++) {
      if (r && Math.hypot(TK[i * 5 + 3] - x, TK[i * 5 + 4] - y) < r) continue;
      if (Math.hypot(TK[i * 5] - x, TK[i * 5 + 2] + y) > far) continue; // (a tank is a few pixels farther off)
      tmpM.compose(tmpP.set(TK[i * 5], TK[i * 5 + 1], TK[i * 5 + 2]), tmpQ.setFromAxisAngle(UP, i * 1.7), tmpS.set(1, 1, 1)); tankM.setMatrixAt(n++, tmpM);
    }
    tankM.count = n; tankM.instanceMatrix.needsUpdate = true;
  };
  if (nt) {
    const tg = merge([[new CylinderGeometry(0.55, 0.55, 1.3, 10), "#d9dde0", M(0, 1.15, 0, 0, 0, Math.PI / 2)], [box(1.2, 0.5, 0.9), "#8d8f90", M(0, 0.25, 0)]]);
    tankM = instanced(tg, new MeshLambertMaterial({ vertexColors: true }), nt);
    fillTanks(); tankM.computeBoundingSphere();
    scene.add(tankM);
  }
  const { geo: lmGeo, meshes: lmKit } = landmarkModels(C, ground, roadD);
  for (const m of lmKit) scene.add(m);
  const lodObjs = lmKit.filter((m) => m.userData.lod);
  if (lmGeo) { const lm = new Mesh(lmGeo, new MeshLambertMaterial({ vertexColors: true })); lm.castShadow = lm.receiveShadow = true; scene.add(lm); }

  // trees: in parks (illustrative placement inside the mapped parks) and along streets, kept off buildings
  const r = rng(7), tgs = treeGeos(phone), treeAt = [[], [], []];
  for (const [x, y] of scatter(C.parks || [], phone ? 300 : 180, phone ? 450 : 1400, r)) treeAt[r() < 0.6 ? 2 : 0].push([x, y]);
  // over water (a bridge): no trees or power poles there
  const wbox = (C.water || []).map((w) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 0; i + 1 < w.length; i += 2) { a = Math.min(a, w[i]); c = Math.max(c, w[i]); b = Math.min(b, w[i + 1]); d = Math.max(d, w[i + 1]); } return [a, b, c, d, w]; });
  const wet = (x, y) => wbox.some(([a, b, c, d, w]) => x >= a && x <= c && y >= b && y <= d && inside(w, x, y)) !== (sea && !(C.land || []).some((l) => inside(l, x, y)));
  const along2 = (cls, every, side, cap, fn, dry = true) => {
    let n = 0;
    for (const row of C.roads || []) {
      if (!cls.includes(row[0])) continue;
      const p = pathOf(row, 1), w = ROAD[row[0]].w / 2;
      for (let s = every / 2; s < p.len && n < cap; s += every) {
        along(p, s, out3);
        for (const sd of side) {
          const ox = Math.sin(out3[2]) * (w + 1.6) * sd, oy = -Math.cos(out3[2]) * (w + 1.6) * sd, x = out3[0] + ox, y = out3[1] + oy;
          if (Math.abs(x) > half - 4 || Math.abs(y) > half - 4 || block.hit(x, y, 1.2) || roadD(x, y) < w - 0.5 || (dry && wet(x, y))) continue;
          fn(x, y, out3[2], sd); n++;
        }
      }
    }
  };
  along2([1, 2, 3, 4], phone ? 24 : 16, [1, -1], phone ? 700 : 2400, (x, y) => treeAt[r() < 0.45 ? 0 : r() < 0.6 ? 1 : 2].push([x, y]));
  const month = new Date().getMonth() + 1, redBang = month === 12 || month <= 2; // bàng leaves turn red in the cool months
  const leaf = ["#ffffff", "#e8f2d8", "#f4f8e0", "#dcebc8", "#fff3d8", "#eef6e4"];
  const tmat = holed(new MeshLambertMaterial({ vertexColors: true })), lowTG = lowTrees();
  // the kit's trees (bàng, sao, dầu) in the tiles near the player, the lighter procedural ones farther (view() swaps them)
  const treeTiles = [], TREEK = ["tree_bang", "tree_sao", "tree_dau"];
  treeAt.forEach((all, k) => {
    const byTile = new Map();
    for (const p of all) { const key = `${Math.floor(p[0] / tile)},${Math.floor(p[1] / tile)}`; (byTile.get(key) || byTile.set(key, []).get(key)).push(p); }
    for (const [key, list] of byTile) {
      const ms = [new InstancedMesh(tgs[k], tmat, list.length)];
      ms[0].castShadow = true;
      list.forEach(([x, y], i) => {
        const s = 0.82 + r() * 0.36, ry = r() * 6.28, sy = s * (0.9 + r() * 0.25), c = new Color(k === 0 && redBang && r() < 0.35 ? "#f0a070" : leaf[(i * 7 + k) % leaf.length]);
        tmpM.compose(tmpP.set(x, ground(x, y), -y), tmpQ.setFromAxisAngle(UP, ry), tmpS.set(s, sy, s)); // (both drawn at real sizes)
        for (const m of ms) { m.setMatrixAt(i, tmpM); m.setColorAt(i, c); }
      });
      for (const m of ms) { m.computeBoundingSphere(); disposables.push(m); } // (data only, not in the scene: treePools draw them)
      const [i0, j0] = key.split(",").map(Number);
      treeTiles.push({ x: (i0 + 0.5) * tile, y: (j0 + 0.5) * tile, far: ms[0], near: null, nearOn: false, k });
    }
  });
  // the procedural trees outside the near kit tiles, per kind: "mid" (the full shapes) within TREE_D of the camera,
  // "low" (lowTrees) beyond, up to the haze; rebucketed per instance every KB_STEP m (tbucket), crossfaded
  const treePools = [0, 1, 2].map((k) => {
    const n = Math.max(1, treeTiles.filter((t) => t.k === k).reduce((a, t) => a + t.far.count, 0));
    const mk = (g, cast) => {
      const m = new InstancedMesh(g.clone(), tmat, n);
      m.instanceColor = new InstancedBufferAttribute(new Float32Array(n * 3), 3);
      m.geometry.setAttribute("lodF", new InstancedBufferAttribute(new Float32Array(n * 4), 4));
      m.count = 0; m.castShadow = cast; scene.add(m);
      return m;
    };
    return { mid: mk(tgs[k], false), mids: mk(tgs[k], true), low: mk(lowTG[k], false) }; // (mids: inside the shadow box, casting)
  });
  const tbAt = [Infinity, Infinity, 0];
  function tbucket() {
    const cx = camera.position.x, cz = camera.position.z;
    if (Math.hypot(cx - tbAt[0], cz - tbAt[1]) < 6 && !turned(tbAt)) return;
    tbAt[0] = cx; tbAt[1] = cz; tbAt[2] = wedgeNow();
    const TD = TREE_D(), FT = FAR_R * 1.6, fm = [0, 0, TD * 0.9, TD * 1.1], fl = [TD * 0.9, TD * 1.1, 0, 0];
    const cnt = treePools.map(() => [0, 0, 0]);
    for (const tt of treeTiles) {
      if (tt.nearOn) continue;
      const P = treePools[tt.k], X = tt.far.instanceMatrix.array, Cc = tt.far.instanceColor.array, c = cnt[tt.k];
      for (let i = 0; i < tt.far.count; i++) {
        const dx = X[i * 16 + 12] - cx, dz = X[i * 16 + 14] - cz, d = Math.hypot(dx, dz);
        if (!inWedge(dx, dz, d)) continue;
        if (d < TD * 1.1 + 6) { const s = inShadow(X[i * 16 + 12], X[i * 16 + 14]) ? 2 : 0, M = s ? P.mids : P.mid, j = c[s]++; M.instanceMatrix.array.set(X.subarray(i * 16, i * 16 + 16), j * 16); M.instanceColor.array.set(Cc.subarray(i * 3, i * 3 + 3), j * 3); M.geometry.attributes.lodF.array.set(fm, j * 4); }
        if (d > TD * 0.9 - 6 && d < FT) { const j = c[1]++; P.low.instanceMatrix.array.set(X.subarray(i * 16, i * 16 + 16), j * 16); P.low.instanceColor.array.set(Cc.subarray(i * 3, i * 3 + 3), j * 3); P.low.geometry.attributes.lodF.array.set(fl, j * 4); }
      }
    }
    treePools.forEach((P, k) => { for (const [m, n] of [[P.mid, cnt[k][0]], [P.low, cnt[k][1]], [P.mids, cnt[k][2]]]) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = m.geometry.attributes.lodF.needsUpdate = true; if (n) m.computeBoundingSphere(); } });
  }
  // power poles with sagging wires (one side of secondary/tertiary/residential streets) and street lamps (main roads)
  // G1.6: the poles are the kit's concrete pole (two crossarms at 9.4 and 8.6 m, a transformer) near the player and a
  // matching cheap one farther; the wires hang from the crossarms' insulators (lateral offset, height, sag)
  const poles = [], wires = [], lamps = [], WIRE = [[0.95, 9.55, 0.55], [-0.95, 9.55, 0.6], [0.75, 8.75, 0.75], [-0.75, 8.75, 0.8]];
  let prev = null;
  along2([2, 3, 4], 32, [1], phone ? 500 : 1600, (x, y, hd) => {
    poles.push([x, y, hd]);
    if (prev && Math.hypot(prev[0] - x, prev[1] - y) < 45) { // the next pole on (most likely) the same street
      const g0 = ground(prev[0], prev[1]), g1 = ground(x, y);
      for (const [o, hgt, sag] of WIRE) {
        const ax = prev[0] + Math.sin(prev[2]) * o, ay = prev[1] - Math.cos(prev[2]) * o, bx = x + Math.sin(hd) * o, by = y - Math.cos(hd) * o;
        for (let k = 0; k < 4; k++) {
          const f0 = k / 4, f1 = (k + 1) / 4, z = (f) => hgt + g0 + (g1 - g0) * f - sag * 4 * f * (1 - f);
          wires.push(ax + (bx - ax) * f0, z(f0), -(ay + (by - ay) * f0), ax + (bx - ax) * f1, z(f1), -(ay + (by - ay) * f1));
        }
      }
    }
    prev = [x, y, hd];
  });
  along2([0, 1, 2], 38, [-1], phone ? 300 : 900, (x, y, hd, sd) => lamps.push([x, y, hd, sd]), false);
  let poleFar = null;
  if (poles.length) {
    poleFar = instanced(merge([[new CylinderGeometry(0.11, 0.18, 10, 6), "#b9b4aa", M(0, 5, 0)], [box(2.2, 0.12, 0.12), "#8f8a80", M(0, 9.4, 0)], [box(1.8, 0.12, 0.12), "#8f8a80", M(0, 8.6, 0)], [box(0.9, 0.7, 0.6), "#8a8d8f", M(0, 6.9, 0.35)]]), new MeshLambertMaterial({ vertexColors: true }), poles.length);
    scene.add(poleFar);
    if (wires.length) { const wg = new BufferGeometry(); wg.setAttribute("position", new BufferAttribute(new Float32Array(wires), 3)); scene.add(new LineSegments(wg, new LineBasicMaterial({ color: "#2a2622" }))); }
  }
  const lampHeads = [];
  let lampM = null, lampHeadM = null, glow = null, pools = null;
  if (lamps.length) {
    const kl = getAsset("street_lamp"); // (the kit's head sits where the procedural one does: z 1.9, y 7.3)
    lampM = kl ? instanced(kl.geometry, kl.material, lamps.length) : instanced(merge([[new CylinderGeometry(0.07, 0.11, 7.5, 6), "#5f666b", M(0, 3.75, 0)], [box(0.08, 0.08, 2), "#5f666b", M(0, 7.4, 1)]]), new MeshLambertMaterial({ vertexColors: true }), lamps.length);
    lampHeadM = new InstancedMesh(box(0.35, 0.14, 0.7), new MeshBasicMaterial({ color: "#d8d4c8" }), lamps.length);
    lamps.forEach(([x, y, hd, sd], i) => {
      const yaw = Math.atan2(-Math.sin(hd) * sd, -Math.cos(hd) * sd), g0 = ground(x, y); // the arm reaches over the road
      tmpQ.setFromAxisAngle(UP, yaw);
      tmpM.compose(tmpP.set(x, g0, -y), tmpQ, tmpS.set(1, 1, 1)); lampM.setMatrixAt(i, tmpM);
      const hx = x + Math.sin(yaw) * 1.9, hz = -y + Math.cos(yaw) * 1.9;
      tmpM.compose(tmpP.set(hx, g0 + 7.3, hz), tmpQ, tmpS); lampHeadM.setMatrixAt(i, tmpM);
      lampHeads.push(hx, g0 + 7.1, hz);
    });
    scene.add(lampM, lampHeadM);
    const gc = document.createElement("canvas"); gc.width = gc.height = 64;
    const gx = gc.getContext("2d"), grd = gx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, "rgba(255,220,160,1)"); grd.addColorStop(0.35, "rgba(255,190,110,0.35)"); grd.addColorStop(1, "rgba(255,170,90,0)");
    gx.fillStyle = grd; gx.fillRect(0, 0, 64, 64);
    const gtx = keep(new CanvasTexture(gc));
    const pg = new BufferGeometry(); pg.setAttribute("position", new BufferAttribute(new Float32Array(lampHeads), 3));
    glow = new Points(pg, new PointsMaterial({ size: 6, map: gtx, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0, sizeAttenuation: true }));
    scene.add(glow);
    // a warm pool of light on the street under each lamp (an additive disc, night only)
    pools = new InstancedMesh(new PlaneGeometry(16, 16).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: gtx, color: "#ffcf90", transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }), lamps.length);
    for (let i = 0; i < lamps.length; i++) { tmpM.compose(tmpP.set(lampHeads[i * 3], lampHeads[i * 3 + 1] - 6.85, lampHeads[i * 3 + 2]), tmpQ.identity(), tmpS.set(1, 1, 1)); pools.setMatrixAt(i, tmpM); }
    pools.computeBoundingSphere(); pools.visible = false;
    scene.add(pools);
  }

  // --- G1.6: the kit near the player, relaid every ~40 m (25 m on phones): the modular nhà ống (shop front, upper floors
  // by a hash: plain, balcony or window cage; the roof by geom.js's roof rule with water tanks and antennas), the things
  // in front of the shops (pot plants, a vertical sign, a food cart with stools, plastic stools) and the kit poles. The
  // houses are the nearest KIT_CAP within KIT_R; their box fronts and roofs are dropped by the shader within kitR.
  // (the look's clean tier: the phone's ranges; on a phone four fifths of them)
  let lodTier = "real", KIT_R, KIT_CAP, POLE_R, POLE_CAP, BLOCK_R, BLOCK_COST, FAR_R;
  const ranges = () => {
    const lite = phone || lodTier === "clean", f = phone && lodTier === "clean" ? 0.8 : 1;
    [KIT_R, KIT_CAP, POLE_R, POLE_CAP, BLOCK_R, BLOCK_COST] = lite ? [110 * f, 120 * f, 70 * f, 14, 100 * f, 1600 * f] : [170, 380, 140, 40, 150, 3600]; // (real: the kit's facade modules to ~170 m (blocks 150 m), the textured boxes beyond)
    FAR_R = (lite ? 380 : 650) * f; // small things (tanks, poles, lamp posts) beyond it are not drawn
  };
  ranges();
  /** [far boxes beyond, details within] in metres from the camera to a tile's centre (≥ the tile's half diagonal) */
  /** The distance (camera → tree) where the procedural trees give way to the far ones. */
  const TREE_D = () => (phone || lodTier === "clean" ? 80 : 150);
  function TILE_D() { const lite = phone || lodTier === "clean"; return phone && lodTier === "clean" ? [240, 180] : lite ? [280, 200] : [420, 240]; }
  // G1.7: the big-city blocks (geom.js `blocks`: shophouse blocks, glass towers, colonial-era facades) within BLOCK_R,
  // nearest first, up to BLOCK_COST facade modules
  const hasMid = !!getAsset("mr_shop"), kitHouses = !getAsset("no_shop") ? [] : bgeo.kit, kitBlocks = hasMid ? bgeo.blocks : [];
  const kmat0 = holed(new MeshLambertMaterial({ vertexColors: true }), "kit"), kmat = gpu ? gpu.nodeOf(kmat0) : kmat0; // (WebGPU: its node version, gpu.js)
  const kits = new Map(); // asset → {name, buf}
  const kms = new Map(); // asset@level → {m, cap} (its instanced mesh)
  const kput = (name, x, y, z, yaw, sx, sy, sz, a, b) => {
    let o = kits.get(name);
    if (!o) { if (!getAsset(name)) return; kits.set(name, (o = { name, buf: [] })); }
    o.buf.push(x, y, z, yaw, sx, sy, sz, a || null, b || null);
  };
  const WHITE = [1, 1, 1], NOFADE = [0, 0, 0, 0];
  // LOD (look/lod.js over lod.json): each asset's instances go to the level of their distance band from the camera,
  // rebucketed every KB_STEP m the camera moves; within the step (+ 10 %) of a band's edge an instance is in both
  // levels, which the shader crossfades by the camera's own distance (no popping)
  const LOD_MIN_D = 30; // (m: the first LOD edge is never nearer: a dithered crossfade a few metres away shows)
  const KB_STEP = 6, kbAt = [Infinity, Infinity, 0];
  // the view's wedge on the ground (the camera's heading ± half the horizontal field + 25°): instances outside it (and
  // over 30 m off) are left out of a bucket; a turn of more than 8° rebuckets
  const wedge = { fx: 0, fz: -1, cos: -1 }, fwd = new Vector3();
  function wedgeNow() {
    camera.getWorldDirection(fwd); const L = Math.hypot(fwd.x, fwd.z) || 1;
    wedge.fx = fwd.x / L; wedge.fz = fwd.z / L;
    const hh = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) + (25 * Math.PI) / 180;
    wedge.cos = hh >= Math.PI ? -1 : Math.cos(hh);
    return Math.atan2(wedge.fx, wedge.fz);
  }
  // the shadow camera's box around the player (view()), as a circle on the ground with room for the sun's slant
  const inShadow = (x, z) => Math.hypot(x - sun.target.position.x, z - sun.target.position.z) < SH * 1.6 + 10;
  const inWedge = (dx, dz, d) => d < 30 || (dx * wedge.fx + dz * wedge.fz) / d >= wedge.cos;
  const turned = (at) => { const y = wedgeNow(); return Math.abs(Math.atan2(Math.sin(y - at[2]), Math.cos(y - at[2]))) > (8 * Math.PI) / 180; };
  /** relay() → per asset: its instance matrices and paints (the buffers kput filled), then kbucket(). */
  function kflush() {
    for (const o of kits.values()) {
      const n = o.buf.length / 9, f = o.buf;
      if (!o.mx || o.mx.length < n * 16) { o.mx = new Float32Array(n * 16 + 64); o.pa = new Float32Array(n * 3 + 12); o.pb = new Float32Array(n * 3 + 12); }
      for (let i = 0; i < n; i++) {
        const q = i * 9;
        tmpM.compose(tmpP.set(f[q], f[q + 1], f[q + 2]), tmpQ.setFromAxisAngle(UP, f[q + 3]), tmpS.set(f[q + 4], f[q + 5], f[q + 6]));
        tmpM.toArray(o.mx, i * 16); o.pa.set(f[q + 7] || WHITE, i * 3); o.pb.set(f[q + 8] || WHITE, i * 3);
      }
      o.n = n; o.buf.length = 0;
    }
    kbAt[0] = Infinity; kbucket();
  }
  function kbucket() {
    const cx = camera.position.x, cz = camera.position.z;
    if (Math.hypot(cx - kbAt[0], cz - kbAt[1]) < KB_STEP && !turned(kbAt)) return;
    kbAt[0] = cx; kbAt[1] = cz; kbAt[2] = wedgeNow();
    const used = new Set(), fovY = (camera.fov * Math.PI) / 180, viewH = renderer.domElement.clientHeight || renderer.domElement.height || 900;
    for (const o of kits.values()) {
      const n = o.n || 0, X = o.mx, e = lodEntry(o.name);
      const bands = e ? lodBands(e, { fovY, viewH, tier: lodTier, minD: LOD_MIN_D }) : [{ level: 0, from: 0, to: Infinity }];
      const cast = !FACADE_KIT.test(o.name); // (facades and roofs: the box casts the shadow)
      for (const b of bands) {
        const key0 = b.level ? `${o.name}@${b.level}` : o.name, fade = e ? lodFade(b) : NOFADE;
        const lo = b.from * 0.9 - KB_STEP, hi = b.to * 1.1 + KB_STEP;
        // two meshes per level: the instances inside the shadow box cast, the rest do not (the shadow pass then draws
        // only what can reach the shadow map)
        const pick = [[], []];
        for (let i = 0; i < n; i++) {
          const dx = X[i * 16 + 12] - cx, dz = X[i * 16 + 14] - cz, d = Math.hypot(dx, dz);
          if (d >= lo && d < hi && inWedge(dx, dz, d)) pick[cast && inShadow(X[i * 16 + 12], X[i * 16 + 14]) ? 1 : 0].push(i);
        }
        for (const s of [0, 1]) {
          const key = s ? `${key0}|s` : key0, list = pick[s];
          let k = kms.get(key);
          if (!k) kms.set(key, (k = { m: null, cap: 0 }));
          if (list.length > k.cap) { // grow (a new geometry over the kit's shared buffers, with room for its paints and fades)
            if (k.m) { scene.remove(k.m); k.m.geometry.dispose(); k.m.dispose(); }
            k.cap = Math.ceil(list.length * 1.4) + 8;
            k.m = instanced(getAsset(key0).geometry, kmat, k.cap, !!s);
            k.m.geometry.setAttribute("lodF", new InstancedBufferAttribute(new Float32Array(k.cap * 4), 4));
            k.m.receiveShadow = true; k.m.userData.cast0 = k.m.castShadow; k.m.castShadow &&= lodTier !== "clean"; scene.add(k.m);
          }
          if (!k.m) continue;
          const m = k.m, IM = m.instanceMatrix.array, A = m.geometry.attributes.paintA, B = m.geometry.attributes.paintB, F = m.geometry.attributes.lodF;
          list.forEach((i, j) => { IM.set(X.subarray(i * 16, i * 16 + 16), j * 16); A.array.set(o.pa.subarray(i * 3, i * 3 + 3), j * 3); B.array.set(o.pb.subarray(i * 3, i * 3 + 3), j * 3); F.array.set(fade, j * 4); });
          m.count = list.length; m.visible = list.length > 0; used.add(key);
          m.instanceMatrix.needsUpdate = A.needsUpdate = B.needsUpdate = F.needsUpdate = true;
          if (list.length) m.computeBoundingSphere();
        }
      }
    }
    for (const [key, k] of kms) if (!used.has(key) && k.m) { k.m.count = 0; k.m.visible = false; }
  }
  /** Instances of a static mesh within FAR_R of the player only (refilled by relay()): keeps its full set aside. */
  const farSets = [];
  function farSet(m, k = 1) {
    if (!m) return;
    const g = m.geometry, attrs = Object.entries(g.attributes).filter(([, a]) => a.isInstancedBufferAttribute).map(([k, a]) => [a, a.array.slice(0, m.count * a.itemSize)]);
    farSets.push({ m, k, n: m.count, mx: m.instanceMatrix.array.slice(0, m.count * 16), col: m.instanceColor?.array.slice(0, m.count * 3), attrs });
  }
  function farFill(x, y) {
    for (const f of farSets) {
      const { m, mx } = f;
      let j = 0;
      for (let i = 0; i < f.n; i++) {
        if (Math.hypot(mx[i * 16 + 12] - x, mx[i * 16 + 14] + y) > FAR_R * f.k) continue;
        m.instanceMatrix.array.set(mx.subarray(i * 16, i * 16 + 16), j * 16);
        if (f.col) m.instanceColor.array.set(f.col.subarray(i * 3, i * 3 + 3), j * 3);
        for (const [a, src] of f.attrs) a.array.set(src.subarray(i * a.itemSize, (i + 1) * a.itemSize), j * a.itemSize);
        j++;
      }
      m.count = j; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
      for (const [a] of f.attrs) a.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }
  const hk = (k, s) => (Math.imul(k + 1, 2654435761) ^ Math.imul(s + 7, 40503)) >>> 0;
  const P3 = (a) => a.map(hex3);
  const TONC = P3(["#3f6f9a", "#a8432f", "#9aa0a3", "#4f7f5a", "#5f86a8"]), POTC = P3(["#2e6db5", "#c0392b", "#e9c547", "#3d9a5b", "#8e5a3a", "#d8d2c4"]);
  const SIGNC = P3(["#c0392b", "#f1c40f", "#2471a3", "#28b463", "#e74c3c", "#f39c12", "#1abc9c", "#8e44ad"]), STOOLC = P3(["#d8483a", "#2e86c1", "#e9c547", "#3d9a5b"]), GREY = hex3("#9a9a96");
  let kitAt = null;
  const kitStats = { houses: 0, blocks: 0, modules: 0, r: 0, poles: 0 };
  /** The bays of a block's walls (about 4 m each): f(x, z (three), yaw, sx, bay number). */
  function bays(o, f) {
    for (let i = 0, q = 0; i < o.walls.length; i += 4) {
      const ax = o.walls[i], ay = o.walls[i + 1], bx = o.walls[i + 2], by = o.walls[i + 3], L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(L / 4));
      const nx = (by - ay) / L, ny = -(bx - ax) / L, yaw = Math.atan2(nx, -ny);
      for (let j = 0; j < n; j++, q++) { const t = (j + 0.5) / n; f(ax + (bx - ax) * t + nx * 0.02, -(ay + (by - ay) * t + ny * 0.02), yaw, L / (4 * n), q); }
    }
  }
  /** A block's storeys: [ground height, storey height, storeys above the ground floor, y scale] by kind. */
  const rows = (o) => { const [g0, f0] = o.kind === "tower" || o.kind === "office" ? [6, 14.4] : o.kind === "colonial" ? [4.6, 4.2] : [4.2, 3.3], nf = Math.max(o.kind === "tower" || o.kind === "office" ? 1 : 0, Math.round((o.h - g0) / f0)); return [g0, f0, nf, o.h / (g0 + f0 * nf)]; };
  const blockCost = (o) => (o.cost ??= (() => { let n = 0; bays(o, () => n++); return n * (rows(o)[2] + 2); })());
  /** One block: per bay a ground module, the storeys and a cap (shop, AC/balcony columns and signs; tower glass;
   * colonial arcade, shuttered windows and a cornice). */
  function kitBlock(o) {
    const [g0, f0, nf, sy] = rows(o), top = o.g + o.h, T = o.kind === "tower" || o.kind === "office", Co = o.kind === "colonial";
    const glass = hk(o.k, 500) % 3 ? "tw_glass" : "tw_fins";
    bays(o, (X, Z, yaw, sx, q) => {
      const sb = SIGNC[hk(o.k, 400 + q) % 8];
      kput(T ? "tw_lobby" : Co ? "co_ground" : "mr_shop", X, o.g, Z, yaw, sx, sy, 1, o.paint, sb);
      const balc = hk(o.k, 200 + q) % 100 < [80, 45, 12][hk(o.k, 199) % 3]; // (a balcony scheme per block: most, some or few bays)
      for (let s = 0; s < nf; s++) {
        const name = T ? glass : Co ? "co_floor" : s < 2 && hk(o.k, 300 + q * 7 + s) % 100 < 30 ? "mr_floor_sign" : balc ? "mr_floor_balc" : "mr_floor_ac";
        kput(name, X, o.g + (g0 + f0 * s) * sy, Z, yaw, sx, sy, 1, o.paint, SIGNC[hk(o.k, 600 + q * 7 + s) % 8]);
      }
      kput(T ? "tw_crown" : Co ? "co_cornice" : "mr_cap", X, top, Z, yaw, sx, 1, 1, o.paint);
    });
  }
  /** One kit house: modules on the front line, the roof over the footprint, roof things and shop-front things. */
  function kitHouse(o) {
    const Lf = Math.hypot(o.bx - o.ax, o.by - o.ay), nm = Lf > 6.5 ? 2 : 1, sx = Lf / (4 * nm);
    const tall = o.h >= 15 && hasMid, g0 = tall ? 4.2 : 3.6; // G1.7: a narrow mid-rise (5+ storeys) takes the shophouse-block modules
    const nf = Math.max(0, Math.round((o.h - g0) / 3.3)), sy = o.h / (g0 + 3.3 * nf);
    const fx = Math.sin(o.yaw), fz = Math.cos(o.yaw), cy = Math.cos(o.yaw), balc = hk(o.k, 89) % 100 < 50;
    for (let j = 0; j < nm; j++) {
      const f = (j + 0.5) / nm, X = o.ax + (o.bx - o.ax) * f + fx * 0.02, Z = -(o.ay + (o.by - o.ay) * f) + fz * 0.02;
      kput(tall ? "mr_shop" : "no_shop", X, o.g, Z, o.yaw, sx, sy, 1, o.paint, tall ? SIGNC[hk(o.k, 88 + j) % 8] : o.awning);
      for (let s = 0; s < nf; s++) {
        const v = hk(o.k, 90 + s * 2 + j) % 100;
        const name = tall ? (s < 2 && v < 25 ? "mr_floor_sign" : balc !== (v < 15) ? "mr_floor_balc" : "mr_floor_ac") : v < 38 ? "no_floor" : v < 74 ? "no_floor_balcony" : "no_floor_cage";
        kput(name, X, o.g + (g0 + 3.3 * s) * sy, Z, o.yaw, sx, sy, 1, o.paint, SIGNC[(v + j) % 8]);
      }
    }
    const top = o.g + o.h, R = (lx, lz) => [o.x + lx * cy + lz * fx, -o.y - lx * fx + lz * cy]; // roof-local → three x, z
    if (o.roof === "ngoi") kput("no_roof_ngoi", o.x, top, -o.y, o.yaw + Math.PI / 2, o.d / 4, Math.min(1.3, o.w / 4), o.w / 4, o.paint); // (the ridge runs front to back: the gable faces the street)
    else kput(o.roof === "terrace" ? "no_roof_terrace" : "no_roof_flat", o.x, top, -o.y, o.yaw, o.w / 4, 1, o.d / 4, o.paint);
    if (o.roof === "ton") { const dt = Math.min(o.d, 6), [tx, tz] = R(0, -(o.d - dt) / 2); kput("no_roof_ton", tx, top, tz, o.yaw, o.w / 4, 1, dt / 4, GREY, TONC[o.k % 5]); } // a sheet shed over the back of the roof
    const flatTop = o.roof === "flat" || o.roof === "terrace";
    if (flatTop && hk(o.k, 120) % 100 < 65) { const [tx, tz] = R((hk(o.k, 121) % 2 ? 1 : -1) * o.w * 0.24, o.d * 0.12); kput(hk(o.k, 122) % 2 ? "water_tank_v" : "water_tank_h", tx, top + 0.05, tz, o.yaw, 1, 1, 1); }
    if (o.roof !== "ngoi" && hk(o.k, 123) % 100 < 30) { const [tx, tz] = R((hk(o.k, 121) % 2 ? -1 : 1) * o.w * 0.28, -o.d * 0.3); kput(hk(o.k, 124) % 3 ? "antenna_tv" : "antenna_dish", tx, top + (o.roof === "ton" ? 2.85 : 0.05), tz, o.yaw, 1, 1, 1); }
    // on the sidewalk in front of the shop (never on the carriageway, in water or in a building)
    const mx = (o.ax + o.bx) / 2, my = (o.ay + o.by) / 2, ux = (o.bx - o.ax) / Lf, uy = (o.by - o.ay) / Lf, nx = fx, ny = -fz;
    const put = (name, a, out, yaw, pa, pb) => { const x = mx + ux * a + nx * out, y = my + uy * a + ny * out; if (roadD(x, y) > 3.4 && !block.hit(x, y, 0.25) && !wet(x, y)) kput(name, x, ground(x, y), -y, yaw, 1, 1, 1, pa, pb); };
    const side = hk(o.k, 114) % 2 ? 1 : -1, edge = Lf / 2 - 0.45;
    const v = hk(o.k, 110) % 100;
    if (v < 50) put(v < 34 ? "pot_plant" : "pot_tall", side * edge, 0.55, o.yaw + v, POTC[v % 6]);
    if (hk(o.k, 115) % 100 < 30) put("pot_plant", -side * edge, 0.5, o.yaw + 1.3, POTC[(v + 3) % 6]);
    if (hk(o.k, 111) % 100 < 32) put("sign_frame_v", -side * (edge - 0.1), 0.42, o.yaw, SIGNC[hk(o.k, 116) % 8]);
    const st = hk(o.k, 112) % 100;
    if (st < 11) { put("stall_cart", side * 0.4, 1.7, o.yaw + Math.PI / 2, o.awning); put("stools_set", -side * 1.3, 1.9, o.yaw, STOOLC[st % 4], STOOLC[(st + 1) % 4]); }
    else if (st < 24) for (let s = 0; s < 3; s++) put("stool_plastic", -side * (0.3 + s * 0.55), 1.0 + (s % 2) * 0.35, o.yaw + s, STOOLC[(st + s) % 4]);
  }
  function relay(x, y) {
    if (kitAt && Math.hypot(x - kitAt[0], y - kitAt[1]) < (phone ? 25 : 40)) return;
    kitAt = [x, y];
    const near = (list, R) => { const c = []; for (let i = 0; i < list.length; i++) { const o = list[i], d = (o.x - x) ** 2 + (o.y - y) ** 2; if (d < (R + 30) ** 2) c.push([d, i]); } return c.sort((a, b) => a[0] - b[0]); };
    const cut = (c, n, R) => (n < c.length ? (n ? (Math.sqrt(c[n - 1][0]) + Math.sqrt(c[n][0])) / 2 : Math.sqrt(c[0][0]) - 0.01) : R + 30); // halfway to the first one left out
    const c = near(kitHouses, KIT_R), cb = near(kitBlocks, BLOCK_R);
    let n = 0, nb = 0, cost = 0;
    while (n < c.length && n < KIT_CAP && c[n][0] < KIT_R * KIT_R) n++;
    while (nb < cb.length && cb[nb][0] < BLOCK_R * BLOCK_R && cost + blockCost(kitBlocks[cb[nb][1]]) <= BLOCK_COST) cost += blockCost(kitBlocks[cb[nb++][1]]);
    const r = !getAsset("no_shop") && bgeo.kit.length ? 0 : Math.max(0, Math.min(cut(c, n, KIT_R), cut(cb, nb, BLOCK_R))), r2 = r * r; // (one drop radius: every kit house and block inside it is drawn)
    let nh = 0, nbk = 0;
    for (let q = 0; q < n && c[q][0] < r2; q++, nh++) kitHouse(kitHouses[c[q][1]]);
    for (let q = 0; q < nb && cb[q][0] < r2; q++, nbk++) kitBlock(kitBlocks[cb[q][1]]);
    KITU.uKit.value.set(x, y, r);
    fillTanks(x, y, r, FAR_R * 0.45);
    // poles: the kit's model for the nearest ones, the light one for the rest
    let np = 0;
    const kitPole = getAsset("pole_transformer") ? poles.map((p, i) => [(p[0] - x) ** 2 + (p[1] - y) ** 2, i]).filter((d) => d[0] < POLE_R * POLE_R).sort((a, b) => a[0] - b[0]).slice(0, POLE_CAP) : [];
    const isKit = new Set(kitPole.map((d) => d[1]));
    poles.forEach(([px, py, hd], i) => {
      if (isKit.has(i)) { kput("pole_transformer", px, ground(px, py), -py, hd - Math.PI / 2, 1, 1, 1); return; }
      if (Math.hypot(px - x, py - y) > FAR_R) return;
      tmpM.compose(tmpP.set(px, ground(px, py), -py), tmpQ.setFromAxisAngle(UP, hd - Math.PI / 2), tmpS.set(1, 1, 1)); poleFar.setMatrixAt(np++, tmpM);
    });
    farFill(x, y);
    if (poleFar) { poleFar.count = np; poleFar.instanceMatrix.needsUpdate = true; poleFar.computeBoundingSphere(); }
    const mods = [...kits.values()].reduce((s, o) => s + o.buf.length / 9, 0);
    kflush();
    Object.assign(kitStats, { houses: nh, blocks: nbk, modules: mods, r: Math.round(r), poles: isKit.size });
  }

  // --- G1.5: where the player starts: on a dry sidewalk of a main street near the scene's centre, facing the most open
  // view, with a landmark in sight when one is near (scored over 16 headings; never in water or inside a building)
  function pickStart() {
    const cands = [];
    for (const row of C.roads || []) {
      if (row[0] > 3) continue;
      const len = pathOf(row, 1).len;
      for (let i = 1, run = 0; i + 3 < row.length; run += Math.hypot(row[i + 2] - row[i], row[i + 3] - row[i + 1]), i += 2) {
        const d = Math.hypot(row[i], row[i + 1]);
        if (d < 500) cands.push([d + (run > 22 && len - run > 22 ? 0 : 450), row, i]); // (away from a junction first)
      }
    }
    cands.sort((a, b) => a[0] - b[0]);
    const lms = (C.landmarks || []).filter((l) => !wet(l.x, l.y) || /Dragon/.test(l.name));
    const clutter = [...treeAt.flat(), ...poles, ...lamps];
    const shopG = new Map(), gk = (i, j) => i * 4099 + j; // G1.6: a street lined with nhà ống shops (kit houses within 60 m)
    for (const o of bgeo.kit) { const k = gk(Math.floor(o.x / 30), Math.floor(o.y / 30)); shopG.set(k, (shopG.get(k) || 0) + 1); }
    const shops = (x, y, r = 2, full = 40) => { let n = 0; const i0 = Math.floor(x / 30), j0 = Math.floor(y / 30); for (let i = i0 - r; i <= i0 + r; i++) for (let j = j0 - r; j <= j0 + r; j++) n += shopG.get(gk(i, j)) || 0; return Math.min(1, n / full); };
    let best = null;
    for (const [d, row, i] of cands.slice(0, 90)) {
      const hd = Math.atan2(row[i + 3] - row[i + 1], row[i + 2] - row[i]), off = ROAD[row[0]].w / 2 + 1.8;
      for (const sd of [1, -1]) {
        const x = (row[i] + row[i + 2]) / 2 + Math.sin(hd) * off * sd, y = (row[i + 1] + row[i + 3]) / 2 - Math.cos(hd) * off * sd;
        if (Math.abs(x) > half - 60 || Math.abs(y) > half - 60 || block.hit(x, y, 0.8) || wet(x, y) || roadD(x, y) < off - 0.4) continue; // (not on the other carriageway)
        if (clutter.some(([px, py]) => Math.abs(px - x) < 5 && Math.abs(py - y) < 5)) continue; // not against a pole or a trunk
        const along0 = Math.atan2(Math.cos(hd), Math.sin(hd)), shop = shops(x, y); // the street's bearing as a yaw
        const poleNear = poles.filter(([px, py]) => Math.abs(px - x) < 20 && Math.abs(py - y) < 20); // (none between the camera and the player)
        for (let k = 0; k < 16; k++) {
          const yaw = (k / 16) * 6.2832, vx = Math.sin(yaw), vy = Math.cos(yaw);
          const open = block.ray(x, y, 3, x + vx * 140, y + vy * 140, 3), back = Math.min(...[-2.2, 0, 2.2].map((o) => block.ray(x + vy * o, y - vx * o, 4, x - vx * 18 + vy * o, y - vy * 18 - vx * o, 10))); // (a camera-wide corridor: kit balconies stand out of the footprints)
          if (back < 0.95 || Math.abs(Math.cos(yaw - along0)) < 0.8) continue; // (the camera would sit in a building, or in the shop fronts' balconies, behind the player)
          if (poleNear.some(([px, py]) => { const t = -((px - x) * vx + (py - y) * vy); return t > 2 && t < 18 && Math.abs((px - x) * vy - (py - y) * vx) < 3; })) continue;
          let see = 0;
          for (const l of lms) {
            const dl = Math.hypot(l.x - x, l.y - y);
            if (dl < 35 || dl > 380) continue;
            const da = Math.abs(((Math.atan2(l.x - x, l.y - y) - yaw + 9.4248) % 6.2832) - 3.1416);
            if (da < 0.55 && block.ray(x, y, 12, l.x, l.y, 12) > 1 - 45 / dl) see = Math.max(see, 1 - da / 0.55); // in sight (the landmark's own building aside)
          }
          const sc = open + 0.5 * back + 1.6 * see + 0.5 * Math.abs(Math.cos(yaw - along0)) + 0.6 * shop + 1.6 * (shops(x + vx * 35, y + vy * 35, 1, 14) + shops(x + vx * 75, y + vy * 75, 1, 14)) / 2 - d / 700; // (looking down a street: traffic and people in view; shops along it)
          if (!best || sc > best.sc) best = { x, y, yaw, sc };
        }
      }
    }
    return best || { x: 0, y: 0, yaw: 0, sc: 0 };
  }
  const start = pickStart();

  // --- things that move: positions = f(t, seed) ---------------------------------------------------------------------
  // a share of the vehicles and the sidewalk walkers live near the player (planned here, re-planned when they walk far)
  const LOCAL_V = phone ? 56 : 150, LOCAL_W = phone ? 80 : 220; // (G1.6: denser near the player)
  const nearRows = (x, y, R, maxCls) => (C.roads || []).filter((row) => { if (row[0] > maxCls) return false; for (let i = 1; i + 1 < row.length; i += 2) if (Math.abs(row[i] - x) < R && Math.abs(row[i + 1] - y) < R) return true; return false; });
  // (G1.6: the nearest streets fill first, two passes, so the street the player stands on is busy)
  const rowD = (row, x, y) => { let d = Infinity; for (let i = 1; i + 1 < row.length; i += 2) d = Math.min(d, Math.hypot(row[i] - x, row[i + 1] - y)); return d; };
  const ends = roadEnds(C.roads); // (G1.7: short streets drive on through their junctions)
  const localV = (x, y, seed) => {
    const near = nearRows(x, y, 260, 4).map((row) => [Math.min(row[0], 3), ...row.slice(1)]).sort((a, b) => rowD(a, x, y) - rowD(b, x, y)), out = [];
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < near.length && out.length < LOCAL_V; i++) out.push(...planVehicles([near[i]], seed + i * 7 + pass * 1009, LOCAL_V - out.length, 0.22, ends));
    return out;
  };
  const vehicles = planVehicles(C.roads || [], 11, (phone ? 160 : 420) - LOCAL_V, 1, ends);
  const lv = localV(start.x, start.y, 17);
  for (let i = 0; i < LOCAL_V && lv.length; i++) vehicles.push({ ...lv[i % lv.length], off: lv[i % lv.length].off + (i >= lv.length ? 37 * i : 0), local: true });
  const relane = (v) => { v.lane = Math.sign(v.lane || 1) * (VEH[v.kind].cls === "bike" ? Math.abs(v.lane) + 0.9 : Math.abs(v.lane)); };
  const cum = mixFor(null, { tourist: C.id === "hn" }), vr = rng(23);
  const byKind = VEH.map(() => []);
  for (const v of vehicles) {
    let k = pick(cum, vr());
    if (VEH[k].cls === "big" && (v.p.len < 120 || vehicles.indexOf(v) % 3)) k = pick(cum, vr() * 0.85); // fewer big ones in a small square (illustrative)
    v.kind = k; relane(v);
    byKind[k].push(v);
  }
  // G1.5 kit LOD: pools of instances refilled every frame, the kit's model near the player, the procedural one farther
  // (riders and walkers are ~1.3k triangles in the kit: a distance cut keeps phones in budget)
  const pl = [start.x, start.y], NEAR_V = phone ? 70 : 150, NEAR_W = phone ? 45 : 90;
  function pool(g, mat, cap) {
    const m = instanced(g, mat, cap);
    m.instanceMatrix.setUsage(DynamicDrawUsage); scene.add(m); // (frustum-culled by the camera and the shadow pass: done() refits its sphere)
    const A = m.geometry.attributes.paintA, B = m.geometry.attributes.paintB;
    let n = 0;
    return {
      m, ok: () => n < cap, reset() { n = 0; },
      put(mx, pa) { // (none beyond 0.6 × FAR_R of the camera or outside the view wedge: people and vehicles are dots there)
        const dx = mx.elements[12] - camera.position.x, dz = mx.elements[14] - camera.position.z, d = Math.hypot(dx, dz);
        if (d > FAR_R * 0.6 || !inWedge(dx, dz, d)) return;
        m.setMatrixAt(n, mx); if (A && pa) { A.setXYZ(n, pa[0][0], pa[0][1], pa[0][2]); B.setXYZ(n, pa[1][0], pa[1][1], pa[1][2]); } n++; },
      done() { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; if (A) A.needsUpdate = B.needsUpdate = true; if (n) m.computeBoundingSphere(); },
    };
  }
  const near = (x, y, R) => Math.abs(x - pl[0]) < R && Math.abs(y - pl[1]) < R;
  const vmat = tinted();
  const vmesh = byKind.map((list, k) => {
    if (!list.length) return null;
    const id = VEH[k].id, cls = VEH[k].cls;
    const paints = list.map((_, i) => [hex3(cls === "car" ? (id === "taxi" ? "#f4f1e8" : CAR_PAINT[(i * 7) % CAR_PAINT.length]) : cls === "big" ? (id === "bus" ? "#2f7f8f" : id === "coach" ? "#f4f1e8" : "#5b5f66") : BIKE_PAINT[(i * 5) % BIKE_PAINT.length]),
      hex3(id === "container" ? CONTAINER[i % 3] : SHIRT[(i * 3) % SHIRT.length])]);
    return { id, list, paints, far: pool(vehicleGeo(id), vmat, list.length), near: null }; // (near: the kit's model, kitLife())
  }).filter(Boolean);
  // boats: a hull with a small cabin, on rivers and canals (illustrative)
  const boatPaths = (C.rivers || []).map((row) => pathOf(row, 1)).filter((p) => p.len > 200);
  const boats = [];
  boatPaths.forEach((p, k) => { const n = Math.min(6, Math.floor(p.len / 350)); for (let i = 0; i < n; i++) boats.push({ p, off: ((i + 0.5) / n) * p.len, v: (k + i) % 2 ? 2.4 : -2.4, lane: 0 }); });
  const BOATK = ["boat_ghe", "boat_sampan", "boat_ghe", "boat_barge"]; // (rivers: ghe, xuồng, a sand barge now and then)
  let boatKitM = null; // (kitLife())
  const boatM = instanced(merge([[box(2.6, 0.9, 8), "#ffffff", M(0, 0.45, 0), 1], [new ConeGeometry(1.3, 2.2, 4, 1).rotateX(Math.PI / 2).rotateZ(Math.PI / 4), "#ffffff", M(0, 0.45, 5.0, 0, 0, 0, 1.4, 0.7, 1), 1], [box(2.0, 1.3, 3), "#f4efe2", M(0, 1.5, -1.2)], [box(2.2, 0.15, 3.4), "#2f6a58", M(0, 2.2, -1.2)]]), tinted(), Math.max(1, boats.length));
  boatM.count = boats.length; boatM.frustumCulled = false; scene.add(boatM);
  const boatC = (i) => ["#7a4e2d", "#2e5e8e", "#3d7a52", "#8e2f2a"][(i * 3) % 4];
  boats.forEach((_, i) => paint(boatM, i, boatC(i)));
  // metro / trains: a 3-car train on every rail line, back and forth
  const trains = (C.rail || []).map((row) => ({ p: pathOf(row, 1), kind: row[0] })).filter((o) => o.p.len > 150).slice(0, 6)
    .map((o, i) => ({ ...o, off: i * 400, v: o.kind ? 14 : 12, lane: 0 }));
  const carM = instanced(merge([[box(3, 3.2, 18), "#ffffff", M(0, 1.9, 0), 1], [box(3.04, 1.0, 16), "#22303c", M(0, 2.4, 0)], [box(3.05, 0.25, 18), "#ffffff", M(0, 1.2, 0), 2], [box(2.6, 0.5, 17), "#3a3530", M(0, 0.25, 0)]]), tinted(), Math.max(1, trains.length * 3));
  carM.count = trains.length * 3; carM.frustumCulled = false; scene.add(carM);
  trains.forEach((o, i) => { for (let c = 0; c < 3; c++) paint(carM, i * 3 + c, o.kind ? "#f4f6f7" : "#f0ece2", o.kind ? "#2e86c1" : "#1e5e3a"); });

  // interactables: landmarks, markets (stalls + a crowd), stations
  const items = [];
  const markerGeo = new OctahedronGeometry(1.6, 0), markerMat = new MeshLambertMaterial({ color: "#f0c040", emissive: "#7a5a10", flatShading: true });
  const markers = [];
  for (const l of C.landmarks || []) {
    const g = ground(l.x, l.y), mk = new Mesh(markerGeo, markerMat);
    mk.position.set(l.x, g + 22, -l.y); scene.add(mk); markers.push(mk);
    const lab = label(l.name, null, { color: "#ffe9a8", scale: 0.8 }); lab.position.set(l.x, g + 26, -l.y); scene.add(lab);
    items.push({ kind: "landmark", data: l, x: l.x, y: l.y, r: 45, lab });
  }
  const crowd = [], stalls = [];
  (C.markets || []).forEach((m, k) => {
    for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; stalls.push([m.x + Math.cos(a) * 8, m.y + Math.sin(a) * 8, a, i]); }
    const lab = label(m.name, null); lab.position.set(m.x, ground(m.x, m.y) + 8, -m.y); scene.add(lab);
    items.push({ kind: "market", data: m, x: m.x, y: m.y, r: 16, lab });
    crowd.push(...planCrowd(m.x, m.y, phone ? 8 : 14, 14, 100 + k));
  });
  const lv1 = (n) => getAsset(`${n}@1`) || getAsset(n); // (LOD1: a market is one mesh, and LOD0 would only pay off within ~10 m of these small things)
  const cart = lv1("stall_cart"), stools = lv1("stools_set");
  if (stalls.length && cart && stools) { // the kit: a street-food cart and, beside it, a low table with plastic stools
    const cm = instanced(cart.geometry, cart.material, stalls.length), tm = instanced(stools.geometry, stools.material, stalls.length);
    stalls.forEach(([x, y, a, i], k) => {
      const yaw = Math.PI / 2 - a; // facing out of the market's ring
      tmpQ.setFromAxisAngle(UP, yaw);
      tmpM.compose(tmpP.set(x, ground(x, y), -y), tmpQ, tmpS.set(1, 1, 1)); cm.setMatrixAt(k, tmpM);
      const sx = x + Math.cos(a) * 2.2 - Math.sin(a) * 1.2, sy = y + Math.sin(a) * 2.2 + Math.cos(a) * 1.2;
      tmpM.compose(tmpP.set(sx, ground(sx, sy), -sy), tmpQ, tmpS); tm.setMatrixAt(k, tmpM);
      paint(cm, k, ["#c0392b", "#e67e22", "#2e86c1", "#27ae60", "#f4f1e8"][i % 5]); paint(tm, k, "#d8483a", ["#2e86c1", "#c0392b", "#e9c547", "#3d9a5b"][k % 4]);
    });
    scene.add(cm, tm);
  } else if (stalls.length) { // a table under a striped umbrella
    const sm = instanced(merge([[box(1.8, 0.8, 1.2), "#c9a46a", M(0, 0.4, 0)], [new CylinderGeometry(0.04, 0.04, 2.4, 5), "#5f5a52", M(0, 1.2, 0)], [new ConeGeometry(1.5, 0.6, 8), "#ffffff", M(0, 2.5, 0), 1], [box(1.4, 0.25, 0.9), "#ffffff", M(0, 0.92, 0), 2]]), tinted(), stalls.length);
    stalls.forEach(([x, y, a, i], k) => { tmpM.compose(tmpP.set(x, ground(x, y), -y), tmpQ.setFromAxisAngle(UP, a), tmpS.set(1, 1, 1)); sm.setMatrixAt(k, tmpM); paint(sm, k, ["#c0392b", "#e67e22", "#2e86c1", "#27ae60", "#f4f1e8"][i % 5], ["#e8c35a", "#7bbf6a", "#d8483a", "#f2efe6"][k % 4]); });
    scene.add(sm);
    farSet(cm, 0.3); farSet(tm, 0.3); farSet(sm, 0.3);
  }
  farSet(lampM); // (the lamp heads and their light pools stay: the night's lights far off)
  for (const s of C.stations || []) {
    const g = ground(s.x, s.y);
    const sign = new Mesh(merge([[new CylinderGeometry(0.1, 0.1, 3.3, 6), "#555a60", M(0, 1.65, 0)], [box(1.4, 1.4, 0.3), s.kind === "metro" ? "#c0392b" : "#2e5e8e", M(0, 4, 0)], [box(0.9, 0.2, 0.32), "#ffffff", M(0, 4, 0)]]), new MeshLambertMaterial({ vertexColors: true }));
    sign.position.set(s.x, g, -s.y); sign.castShadow = true; scene.add(sign);
    const lab = label(s.name, null, { color: "#d6ecff" }); lab.position.set(s.x, g + 7, -s.y); scene.add(lab);
    items.push({ kind: "station", data: s, x: s.x, y: s.y, r: 18, lab });
  }
  for (const l of C.landmarks || []) crowd.push(...planCrowd(l.x, l.y, phone ? 4 : 8, 20, 300 + crowd.length));
  // nobody walks on water or through walls: a circling walker whose loop touches either is left out
  const okLoop = (o) => { for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.2832; for (const f of [0.85, 1.15]) { const x = o.x + Math.cos(a) * o.rad * f, y = o.y + Math.sin(a) * o.rad * f; if (wet(x, y) || block.hit(x, y, 0.3)) return false; } } return true; };
  for (let i = crowd.length - 1; i >= 0; i--) if (!okLoop(crowd[i])) crowd.splice(i, 1);
  // sidewalk walkers near the player: back and forth along the streets, on the sidewalk side of the travel direction
  const sideAt = crowd.length;
  const localW = (x, y, seed) => {
    const rr = rng(seed), rows = nearRows(x, y, 260, 4), out = [];
    if (!rows.length) return out;
    for (let k = 0; k < LOCAL_W * 3 && out.length < LOCAL_W; k++) {
      const row = rows[Math.floor(rr() * rows.length)], p = pathOf(row, 1), lane = ROAD[row[0]].w / 2 + 1.0 + rr() * 1.4;
      if (p.len < 20) continue;
      const o = { p, off: rr() * p.len, v: (rr() < 0.5 ? -1 : 1) * (1.0 + rr() * 0.6), lane, ph: rr() * 6.283 };
      const q = along(p, o.off, [0, 0, 0]), sx = q[0] + Math.sin(q[2]) * lane, sy = q[1] - Math.cos(q[2]) * lane;
      if (Math.hypot(sx - x, sy - y) > 260 || wet(sx, sy)) continue;
      out.push(o);
    }
    return out;
  };
  const sw = localW(start.x, start.y, 29);
  for (let i = 0; i < LOCAL_W; i++) crowd.push(sw.length ? { ...sw[i % sw.length], off: sw[i % sw.length].off + (i >= sw.length ? 11 * i : 0) } : { x: 1e5, y: 1e5, a: 0, rad: 0, w: 0, ph: 0 });
  let lifeAt = [start.x, start.y], lifeN = 0;
  /** Re-plan the local vehicles and sidewalk walkers around (x, y) once the player is 250 m from where they were planned. */
  function relife(x, y) {
    if (Math.hypot(x - lifeAt[0], y - lifeAt[1]) < 250) return;
    lifeAt = [x, y]; lifeN++;
    const nv = localV(x, y, 17 + lifeN * 13), nw = localW(x, y, 29 + lifeN * 7);
    let i = 0;
    for (const v of vehicles) if (v.local && nv.length) { const o = nv[i++ % nv.length]; Object.assign(v, { p: o.p, off: o.off + 41 * i, v: o.v, lane: o.lane }); relane(v); }
    for (let k = 0; k < LOCAL_W; k++) Object.assign(crowd[sideAt + k], nw.length ? { ...nw[k % nw.length], off: nw[k % nw.length].off + 13 * k } : { p: null, x: 1e5, y: 1e5, rad: 0, w: 0, a: 0 });
    if (apool.size) animals = planAnimals(x, y, 41 + lifeN);
  }
  // walkers: instanced chibi figures (shirt and trousers as paints), some with a nón lá; tapping near one = a local's line
  const walkerGeo = merge([
    [new CapsuleGeometry(0.17, 0.22, 2, 7), "#ffffff", M(0, 0.78, 0, 0, 0, 0, 1, 1, 0.82), 1],
    [box(0.13, 0.5, 0.14), "#ffffff", M(0.08, 0.3, 0), 2], [box(0.13, 0.5, 0.14), "#ffffff", M(-0.08, 0.3, 0), 2],
    [new SphereGeometry(0.25, 9, 7), "#e2b48c", M(0, 1.22, 0)], [new SphereGeometry(0.262, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.55), HAIR, M(0, 1.24, -0.02, -0.25)],
    [new SphereGeometry(0.035, 6, 5), "#241c18", M(0.09, 1.22, 0.23)], [new SphereGeometry(0.035, 6, 5), "#241c18", M(-0.09, 1.22, 0.23)],
  ]);
  // far: the procedural figures (every fourth with a nón lá); near: the kit's walkers by kind (nón lá, áo dài, áo bà ba…)
  const body = pool(walkerGeo, tinted(), crowd.length), hats = pool(new ConeGeometry(0.46, 0.28, 14), new MeshLambertMaterial({ color: "#e9d8a6" }), crowd.length);
  const WK = ["walker_base", "walker_nonla", "walker_office", "walker_aodai", "walker_base", "walker_school", "walker_aobaba", "walker_nonla", "walker_elderly", "walker_hivis"];
  const wpool = new Map(); // (kitLife())
  const trou = ["#2f3a4f", "#3b4f74", "#24242a", "#f5f0e6", "#6b5a45"];
  const wpaint = crowd.map((_, i) => [hex3(LOOK.colour[i % LOOK.colour.length]), hex3(trou[(i * 3) % trou.length])]);

  // --- G1.6 animals where the land fits (illustrative, near the player): a dog in front of a shop now and then, chickens
  // by low houses (≤ 2 storeys), ducks on rivers and lakes, egrets at the water's edge, a buffalo with an egret on open
  // unbuilt ground of a town (< 6,000 buildings; no building within 40 m, no street within 30 m)
  const ANIM = { dog: phone ? 4 : 8, chicken: phone ? 8 : 18, duck: phone ? 8 : 18, egret: phone ? 4 : 10, buffalo: phone ? 2 : 4 };
  let animals = [];
  const apool = new Map();
  function planAnimals(x, y, seed) {
    const rr = rng(seed), out = [], cnt = {};
    const add = (kind, o) => { if ((cnt[kind] = (cnt[kind] || 0) + 1) <= ANIM[kind]) out.push({ kind, ...o }); };
    const circle = (cx, cy, rad, w) => ({ x: cx, y: cy, a: rr() * 6.283, rad, w, ph: rr() * 6.283 });
    for (const o of kitHouses) {
      if (Math.abs(o.x - x) > 140 || Math.abs(o.y - y) > 140) continue;
      const mx = (o.ax + o.bx) / 2 + Math.sin(o.yaw) * 1.6, my = (o.ay + o.by) / 2 - Math.cos(o.yaw) * 1.6;
      if (roadD(mx, my) < 3.4 || wet(mx, my)) continue;
      if (hk(o.k, 130) % 100 < 6) add("dog", circle(mx, my, 0.8 + rr(), (rr() < 0.5 ? -1 : 1) * 0.25));
      if (o.h <= 7.5 && hk(o.k, 131) % 100 < 18) for (let i = 0; i < 3; i++) add("chicken", circle(mx, my, 0.5 + rr(), (rr() < 0.5 ? -1 : 1) * (0.1 + rr() * 0.2)));
    }
    for (const row of C.rivers || []) { // ducks paddle along a river near its bank
      if (row[0] <= 6) continue;
      let close = false;
      for (let i = 1; i + 1 < row.length; i += 2) if (Math.abs(row[i] - x) < 220 && Math.abs(row[i + 1] - y) < 220) { close = true; break; }
      if (!close) continue;
      const p = pathOf(row, 1), lane = Math.min(row[0], 400) / 2 - 4;
      for (let i = 0; i < 4; i++) add("duck", { p, off: rr() * p.len, v: (i % 2 ? 1 : -1) * 0.35, lane, w: 0 });
    }
    for (const w of C.water || []) { // lakes: ducks a few metres in, egrets on the dry edge
      for (let i = 0; i + 1 < w.length; i += 2) {
        const vx = w[i], vy = w[i + 1];
        if (Math.abs(vx - x) > 200 || Math.abs(vy - y) > 200 || rr() > 0.12) continue;
        let cx = 0, cy = 0; for (let j = 0; j + 1 < w.length; j += 2) { cx += w[j]; cy += w[j + 1]; } cx /= w.length / 2; cy /= w.length / 2;
        const L = Math.hypot(cx - vx, cy - vy) || 1, ix = vx + ((cx - vx) / L) * 6, iy = vy + ((cy - vy) / L) * 6, ox = vx - ((cx - vx) / L) * 1.5, oy = vy - ((cy - vy) / L) * 1.5;
        if (wet(ix, iy)) for (let k = 0; k < 3; k++) add("duck", circle(ix, iy, 1.5 + rr() * 2, 0.12));
        if (!wet(ox, oy) && roadD(ox, oy) > 5 && !block.hit(ox, oy, 0.5)) add("egret", circle(ox, oy, 0.1, 0));
      }
    }
    for (let i = 0; i < 60 && allB.length < 6000 && (cnt.buffalo || 0) < ANIM.buffalo; i++) { // open ground, in towns (not the big cities' parks)
      const bx = x + (rr() - 0.5) * 500, by = y + (rr() - 0.5) * 500;
      if (Math.abs(bx) > half - 20 || Math.abs(by) > half - 20 || wet(bx, by) || roadD(bx, by) < 30 || block.hit(bx, by, 40)) continue;
      add("buffalo", circle(bx, by, 2.5, 0.03)); add("egret", circle(bx + 2, by + 1, 0.4, 0.05));
    }
    return out;
  }
  let lastView = null;
  /** The late kit packs (assets.js LATE: trees, vehicles, people, boats, animals arrive after the first frame): swap
   * them in where they belong; until then the procedural shapes stand in. Safe to call again. */
  function kitLife() {
    if (disposed) return;
    for (const k of vmesh) if (!k.near) { const a = getAsset(`veh_${k.id}`); if (a) k.near = pool(a.geometry, a.material, Math.min(k.list.length, phone ? 18 : 64)); }
    for (const n of WK) if (!wpool.has(n)) { const a = getAsset(n); if (a) wpool.set(n, pool(a.geometry, a.material, phone ? 10 : 32)); }
    for (const tt of treeTiles) {
      const a = !tt.near && (getAsset(`${TREEK[tt.k]}@1`) || getAsset(TREEK[tt.k])); // (LOD1: these tiles reach ~240 m, past LOD0's band)
      if (!a) continue;
      const f = tt.far, m = new InstancedMesh(a.geometry, tmat, f.count);
      m.instanceMatrix.array.set(f.instanceMatrix.array);
      if (f.instanceColor) m.instanceColor = f.instanceColor.clone();
      m.castShadow = true; m.computeBoundingSphere(); m.visible = false; tt.near = m; scene.add(m);
    }
    if (!boatKitM && boats.length && BOATK.every((n) => getAsset(n))) {
      boatKitM = BOATK.map((n, j) => { const a = getAsset(n), m = instanced(a.geometry, a.material, Math.max(1, boats.filter((_, i) => i % 4 === j).length)); m.frustumCulled = false; scene.add(m); return m; });
      boats.forEach((_, i) => paint(boatKitM[i % 4], i >> 2, boatC(i), boatC(i)));
      boatM.count = 0;
    }
    for (const kind of Object.keys(ANIM)) if (!apool.has(kind)) { const a = getAsset(kind); if (a) apool.set(kind, pool(a.geometry, a.material, ANIM[kind])); }
    if (apool.size && !animals.length) animals = planAnimals(pl[0], pl[1], 41);
    if (gpu) scene.traverse((o) => { if (o.material?.userData?.gm?.kit) o.material = gpu.nodeOf(o.material, o); }); // (the kit's paints on the WebGPU path; no textures to wait for)
    tbAt[0] = Infinity;
    if (lastView) view(...lastView, true);
  }
  const water = wmat.uniforms;
  // G5d: the shared traffic sim (drive/traffic.js) owns the streets within `ext.r` of the player: its agents are drawn
  // here (scaled in and out with their alpha), and the planned f(t) vehicles shrink away inside that ring (no pop)
  let ext = null;
  const tpools = new Map(); // VEH index → {far, near}
  const tpool = (k) => {
    let p = tpools.get(k);
    if (!p) { const id = VEH[k].id, a = getAsset(`veh_${id}`); p = { far: pool(vehicleGeo(id), vmat, phone ? 40 : 90), near: a ? pool(a.geometry, a.material, phone ? 24 : 60) : null }; tpools.set(k, p); }
    return p;
  };
  const tpaint = (a) => { const c = VEH[a.kind].cls, id = VEH[a.kind].id; return [hex3(c === "car" ? (id === "taxi" ? "#f4f1e8" : CAR_PAINT[a.id % CAR_PAINT.length]) : c === "big" ? (id === "bus" ? "#2f7f8f" : "#f4f1e8") : BIKE_PAINT[a.id % BIKE_PAINT.length]), hex3(SHIRT[(a.id * 3) % SHIRT.length])]; };
  /** setTraffic(agents | null, r): agents [{id, kind, x, y, h, alpha}] each frame; r = the sim's radius (m). */
  function setTraffic(agents, r = 250) { ext = agents ? { agents, r } : null; if (!agents) for (const p of tpools.values()) { p.far.reset(); p.far.done(); p.near?.reset(); p.near?.done(); } }
  let cutR = 0; // G5d: walkers within cutR of the player are the rigged crowd's (chars.js Crowd); these shrink away there
  function tick(t) {
    water.t.value = t % 3600;
    const R = ext ? ext.r : 0;
    for (const k of vmesh) {
      k.far.reset(); k.near?.reset();
      k.list.forEach((v, i) => {
        vehicleAt(v, t, out3);
        let sc = 1;
        if (R) { const d = Math.hypot(out3[0] - pl[0], out3[1] - pl[1]); if (d < R) return; sc = Math.min(1, (d - R) / (R * 0.2)); }
        tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2); // path heading (x east, y north) → yaw of a +z-facing model
        tmpM.compose(tmpP.set(out3[0], ground(out3[0], out3[1]) + 0.2, -out3[1]), tmpQ, tmpS.set(sc, sc, sc));
        (k.near?.ok() && near(out3[0], out3[1], NEAR_V) ? k.near : k.far).put(tmpM, k.paints[i]);
      });
      k.far.done(); k.near?.done();
    }
    if (ext) {
      for (const p of tpools.values()) { p.far.reset(); p.near?.reset(); }
      for (const a of ext.agents) {
        const p = tpool(a.kind), f = a.alpha < 1 ? a.alpha * a.alpha * (3 - 2 * a.alpha) : 1;
        if (f <= 0.01) continue;
        tmpQ.setFromAxisAngle(UP, a.h + Math.PI / 2);
        tmpM.compose(tmpP.set(a.x, ground(a.x, a.y) + 0.2 - (1 - f) * 0.6, -a.y), tmpQ, tmpS.set(f, f, f));
        const use = p.near?.ok() && near(a.x, a.y, NEAR_V) ? p.near : p.far;
        if (use.ok()) use.put(tmpM, tpaint(a));
      }
      for (const p of tpools.values()) { p.far.done(); p.near?.done(); }
    }
    boats.forEach((b, i) => {
      vehicleAt(b, t, out3);
      tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2);
      tmpM.compose(tmpP.set(out3[0], ground(out3[0], out3[1]) + 0.1 + Math.sin(t * 1.3 + i) * 0.08, -out3[1]), tmpQ, tmpS.set(1, 1, 1));
      if (boatKitM) boatKitM[i % 4].setMatrixAt(i >> 2, tmpM); else boatM.setMatrixAt(i, tmpM);
    });
    for (const m of boatKitM || [boatM]) m.instanceMatrix.needsUpdate = true;
    const tmpO = { off: 0 };
    trains.forEach((o, i) => {
      for (let c = 0; c < 3; c++) {
        tmpO.p = o.p; tmpO.v = o.v; tmpO.lane = 0; tmpO.off = o.off - c * 19 * Math.sign(o.v);
        vehicleAt(tmpO, t, out3);
        tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2);
        tmpM.compose(tmpP.set(out3[0], ground(out3[0], out3[1]) + 0.35, -out3[1]), tmpQ, tmpS.set(1, 1, 1));
        carM.setMatrixAt(i * 3 + c, tmpM);
      }
    });
    carM.instanceMatrix.needsUpdate = true;
    body.reset(); hats.reset(); for (const p of wpool.values()) p.reset();
    crowd.forEach((o, i) => {
      if (o.p) vehicleAt(o, t, out3); else walkerAt(o, t, out3);
      let sc = 1;
      if (cutR) { const d = Math.hypot(out3[0] - pl[0], out3[1] - pl[1]); if (d < cutR * 0.9) return; sc = Math.min(1, (d - cutR * 0.9) / (cutR * 0.1)); }
      const g = ground(out3[0], out3[1]), bob = Math.abs(Math.sin(t * 6 + o.ph)) * 0.06;
      tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2);
      tmpM.compose(tmpP.set(out3[0], g + 0.2 + bob, -out3[1]), tmpQ, tmpS.set(sc, sc, sc));
      const kp = wpool.get(WK[i % WK.length]);
      if (kp?.ok() && near(out3[0], out3[1], NEAR_W)) { kp.put(tmpM, wpaint[i]); return; }
      body.put(tmpM, wpaint[i]);
      if (i % 4 === 1) { tmpM.compose(tmpP.set(out3[0], g + 1.62 + bob, -out3[1]), tmpQ, tmpS); hats.put(tmpM); }
    });
    body.done(); hats.done(); for (const p of wpool.values()) p.done();
    if (animals.length) {
      for (const p of apool.values()) p.reset();
      for (const o of animals) {
        const ap = apool.get(o.kind);
        if (!ap?.ok()) continue;
        if (o.p) vehicleAt(o, t, out3); else walkerAt(o, t, out3);
        const peck = o.kind === "chicken" ? Math.max(0, Math.sin(t * 3 + o.ph)) * 0.35 : 0;
        tmpQ.setFromEuler(aE.set(peck, out3[2] + Math.PI / 2, 0));
        tmpM.compose(tmpP.set(out3[0], ground(out3[0], out3[1]) + (o.kind === "duck" ? 0.08 : 0.16), -out3[1]), tmpQ, tmpS.set(1, 1, 1));
        ap.put(tmpM);
      }
      for (const p of apool.values()) p.done();
    }
    for (const mk of markers) mk.rotation.y = t * 0.8;
  }
  /** Follow the player: the shadow box (snapped to its texels, so edges do not shimmer), the sky, the see-through hole. */
  const sunDir = new Vector3(0.4, 0.8, 0.3);
  function view(x, y, z, force = false) {
    lastView = [x, y, z];
    if (force) kitAt = null;
    const tex = (2 * SH) / sun.shadow.mapSize.x, sx = Math.round(x / tex) * tex, sz = Math.round(-y / tex) * tex;
    sun.target.position.set(sx, z, sz);
    sun.position.set(sx + sunDir.x * 600, z + sunDir.y * 600, sz + sunDir.z * 600);
    dome.position.copy(camera.position);
    HOLE.uEye.value.copy(camera.position); HOLE.uFocus.value.set(x, z + 0.9, -y);
    relife(x, y);
    relay(x, y);
    pl[0] = x; pl[1] = y;
    for (const tt of treeTiles) {
      const n = !!tt.near && Math.hypot(tt.x - x, tt.y - y) < tile * 0.95;
      if (tt.near) tt.near.visible = n;
      if (n !== tt.nearOn) { tt.nearOn = n; tbAt[0] = Infinity; }
    }
  }
  /** Where walker i is now (for "talk to a local"). */
  const walkers = (t) => crowd.map((o, i) => { if (o.p) vehicleAt(o, t, out3); else walkerAt(o, t, out3); return { kind: "local", i, x: out3[0], y: out3[1], h: out3[2], v: o.p ? Math.abs(o.v) : Math.abs(o.w * o.rad) }; });
  /** G5d: follow a point without re-planning the local life (a ride or a cruise far from the player's spot). */
  function follow(x, y, z) {
    const tex = (2 * SH) / sun.shadow.mapSize.x, sx = Math.round(x / tex) * tex, sz = Math.round(-y / tex) * tex;
    sun.target.position.set(sx, z, sz);
    sun.position.set(sx + sunDir.x * 600, z + sunDir.y * 600, sz + sunDir.z * 600);
    dome.position.copy(camera.position);
    HOLE.uEye.value.copy(camera.position); HOLE.uFocus.value.set(x, z + 0.9, -y);
  }

  // light by the hour in Vietnam (UTC+7): the sun's arc, a warm dusk, a blue night; windows, lamps and stars at night
  const C3 = (h) => new Color(h);
  const SKY = { night: [C3("#0e1830"), C3("#26324c")], dusk: [C3("#5a78a8"), C3("#f0b48a")], noon: [C3("#6fa6dc"), C3("#dfe9ee")] };
  const lerp2 = (a, b, f) => a.clone().lerp(b, f);
  function setDay(hour) {
    const a = ((hour - 6) / 12) * Math.PI, el = Math.sin(a);
    const day = Math.max(0, Math.min(1, el * 2.2 + 0.25)), night = 1 - Math.min(1, day * 2.5);
    sunDir.set(Math.cos(a) * 0.75, Math.max(0.18, el), -0.45).normalize();
    if (el < 0) sunDir.set(-0.35, 0.8, 0.45).normalize(); // the moon
    const lo = Math.max(0, 1 - Math.abs(el) * 2.2); // a low sun: warm light
    sun.color.set(el < 0 ? "#9fb4e8" : "#fff1d6").lerp(new Color("#ffb070"), el < 0 ? 0 : lo * 0.7);
    sun.intensity = el < 0 ? 0.3 : 0.45 + 1.55 * day;
    hemi.intensity = 0.75 + 0.25 * day;
    hemi.color.set(el < 0 ? "#7d90c0" : "#dfeaff"); hemi.groundColor.set(el < 0 ? "#3a3440" : "#b49a78");
    const [top, hor] = day < 0.5 ? [lerp2(SKY.night[0], SKY.dusk[0], day * 2), lerp2(SKY.night[1], SKY.dusk[1], day * 2)] : [lerp2(SKY.dusk[0], SKY.noon[0], (day - 0.5) * 2), lerp2(SKY.dusk[1], SKY.noon[1], (day - 0.5) * 2)];
    const du = domeU;
    du.top.value.copy(top); du.hor.value.copy(hor); du.sun.value.copy(sunDir); du.sunC.value.copy(sun.color); du.night.value = night;
    sky.copy(hor); scene.fog.color.copy(hor);
    for (const m of facadeMats) if (m.emissiveMap) m.emissiveIntensity = night * 1.15;
    if (lampHeadM) lampHeadM.material.color.set(night > 0.3 ? "#ffe2a8" : "#d8d4c8");
    if (glow) glow.material.opacity = night * (chain ? 0.4 : 1); // (the bloom adds its own halo)
    if (pools) { pools.visible = night > 0.05; pools.material.opacity = night * 0.85; }
    NIGHT.uLamps.value = night;
    water.sky.value.copy(hor); water.skyTop.value.copy(top); water.refl.value.set(el < 0 ? "#141a20" : "#3d5a3c"); water.sun.value.copy(sunDir); water.sunC.value.copy(sun.color).multiplyScalar(el < 0 ? 0.3 : 1); water.glow.value = night;
    water.deep.value.set(el < 0 ? "#0c2433" : "#2a6f8f"); water.shallow.value.set(el < 0 ? "#173f48" : "#5fae9f");
    renderer.toneMappingExposure = 1.0 + night * 0.45;
    chain?.setNight(night);
    sky3 = night;
    if (pmrem) { // the glass towers reflect this hour's sky
      envRT?.dispose(); envRT = pmrem.fromScene(envScene, 0, 1, 1200);
      facadeMats[MAT.GLASS].envMap = envRT.texture; facadeMats[MAT.GLASS].envMapIntensity = 0.9 - night * 0.6;
    }
    return day;
  }
  // the KTX2 detail textures arrive after the first frame (no wait for them): then set on their materials
  const inited = gpu ? renderer.init() : Promise.resolve();
  let openGate = null; // late(): after the first frame (the WebGPU path waits for the textures before it, so no gate)
  const gate = new Promise((r) => { openGate = r; });
  if (gpu) openGate();
  const ready = inited.then(() => gate).then(() => loadTextures(renderer, phone)).then((T) => {
    if (disposed) return;
    for (const [m, name, mode] of texUse) {
      const t = T[name];
      if (!t?.albedo) continue;
      const own = (x, rep2) => { const c = keep(x.clone()); if (rep2) c.repeat.set(rep2, rep2); return c; };
      if (mode === 1) { m.map = own(t.albedo); if (t.normal) { m.normalMap = own(t.normal); m.normalScale.set(0.8, 0.8); } }
      else if (mode === 2 && t.normal) { m.normalMap = own(t.normal, 13); m.normalScale.set(0.6, 0.6); } // facade uv: one unit ≈ 26 m
      else if (mode === 3) m.roughnessMap = own(t.albedo, 4.4);
      m.needsUpdate = true;
    }
    for (const t of Object.values(T)) for (const x of Object.values(t)) x.dispose();
  }).catch((e) => console.warn("game: textures", e)).then(() => { if (gpu && !disposed) gpu.nodeify(scene); });
  // G4 surroundings (desktop): the country layer's tiles around the scene (country.js), outside the scene's own ground;
  // trees and houses on the nearest tiles. Loaded after the first frame; a failure leaves the plain haze.
  // (G5d: opts.stream = the session streams the country layer itself, stream.js, on every device)
  const countryReady = opts.stream || phone || !C.map ? Promise.resolve(null) : gate.then(() => import("./country.js")).then(async (K) => {
    const man = await K.loadManifest(), { tiles } = await K.around(C.map.x, C.map.y, C.map, { far: 40, split5: 25, split7: 9, treeRange: 10, houseRange: 10 });
    if (disposed) return null;
    const edge = half + 580, mat = new MeshLambertMaterial({ vertexColors: true }), tr = [], hs = [];
    for (const t of tiles) {
      const m = new Mesh(terrainGeo(t, base, edge), mat); m.receiveShadow = false; scene.add(m);
      const out = (X, Y) => Math.abs(X) > edge || Math.abs(Y) > edge;
      for (let i = 0; i + 4 < t.trees.length; i += 5) if (out(t.trees[i], t.trees[i + 1])) tr.push(t.trees[i], t.trees[i + 1], t.trees[i + 2] - base, t.trees[i + 3]);
      for (let i = 0; i + 4 < t.houses.length; i += 5) if (out(t.houses[i], t.houses[i + 1])) hs.push(t.houses[i], t.houses[i + 1], t.houses[i + 2] - base, t.houses[i + 3], t.houses[i + 4]);
    }
    const put = (geo, m0, list, k, f) => { const n = list.length / k; if (!n) return; const im = new InstancedMesh(geo, m0, n); for (let i = 0; i < n; i++) { f(list, i * k); im.setMatrixAt(i, tmpM); } im.computeBoundingSphere(); scene.add(im); };
    const far = merge([[new CylinderGeometry(0.2, 0.3, 2.4, 4, 1, true), "#6b4f35", M(0, 1.2, 0)], [new ConeGeometry(2.6, 5.5, 6), "#5a9442", M(0, 4.6, 0)]]); // (8 m, 16 triangles: far off, in the haze)
    put(far, new MeshLambertMaterial({ vertexColors: true }), tr.slice(0, 4 * 15000), 4, (a, o) => tmpM.compose(tmpP.set(a[o], a[o + 2], -a[o + 1]), tmpQ.setFromAxisAngle(UP, o), tmpS.set(a[o + 3], a[o + 3], a[o + 3])));
    put(merge([[box(1, 1, 1), "#efe3cc", M(0, 0.5, 0)], [new ConeGeometry(0.78, 0.45, 4), "#b4502e", M(0, 1.2, 0, 0, Math.PI / 4)]]), new MeshLambertMaterial({ vertexColors: true }), hs.slice(0, 5 * 30000), 5,
      (a, o) => tmpM.compose(tmpP.set(a[o], a[o + 2], -a[o + 1]), tmpQ.setFromAxisAngle(UP, -a[o + 4]), tmpS.set(Math.min(a[o + 3], 14), 4 + (o % 3) * 2, Math.min(a[o + 3], 14) * 0.8)));
    stats.country = { tiles: tiles.length, trees: Math.min(tr.length / 4, 15000), houses: Math.min(hs.length / 5, 30000) };
    return man.attribution;
  }).catch((e) => { console.warn("game: country layer", e); return null; });

  // the post chain (G1.5): on unless the player turned it off; the light variant on phones
  let chain = null, sky3 = 0, disposed = false;
  const pmrem = phone || gpu ? null : new PMREMGenerator(renderer), envScene = new Scene();
  let envRT = null;
  if (pmrem) envScene.add(new Mesh(dome.geometry, dome.material));
  function setPost(on) {
    if (!on && chain) { chain.dispose(); chain = null; }
    if (on && !chain && !gpu) { chain = postChain(renderer, { phone }); const v = renderer.getSize(new Vector2()); chain.setSize(v.x, v.y); chain.setNight(sky3); }
  }
  setPost(opts.post !== false);
  const lodCfg = { fovY: 0, viewH: 0, tier: "", key: "" };
  /** The look's tier for the LOD levels and the kit's ranges (look/shade.js): "real" | "clean". */
  function setLodTier(t) {
    if (t === lodTier) return;
    lodTier = t; ranges(); kitAt = null;
    // clean: only the buildings and landmarks cast shadows (the small instanced things do not)
    scene.traverse((o) => { if (!o.isInstancedMesh) return; o.userData.cast0 ??= o.castShadow; o.castShadow = o.userData.cast0 && t !== "clean"; });
    if (lastView) view(...lastView, true);
  }
  /** Draw a frame; focus = the camera's distance to the player (the tilt-shift's sharp zone). */
  function draw(focus = 16) {
    kbucket(); tbucket(); tilesLod();
    if (lodObjs.length) {
      const fovY = (camera.fov * Math.PI) / 180, viewH = renderer.domElement.clientHeight || 900;
      if (lodCfg.fovY !== fovY || lodCfg.viewH !== viewH || lodCfg.tier !== lodTier) Object.assign(lodCfg, { fovY, viewH, tier: lodTier, minD: 30, key: `${fovY}|${viewH}|${lodTier}` });
      for (const o of lodObjs) lodUpdate(o, camera, lodCfg);
    }
    if (chain) chain.render(scene, camera, focus); else renderer.render(scene, camera); }
  function resize(w, h) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); chain?.setSize(w, h); }
  const stats = { bakeMs: Math.round(bakeMs), aoMs: Math.round(aoMs), buildings: bgeo.n, styles: bgeo.styles, vehicles: vehicles.length, boats: boats.length, trains: trains.length, walkers: crowd.length, trees: treeAt.reduce((s, a) => s + a.length, 0), poles: poles.length, lamps: lamps.length, kitHouses: kitHouses.length, kit: kitStats, buildMs: Math.round(performance.now() - t0) };
  function dispose(keepRenderer = false) { // (G5d: keepRenderer = the session moves the renderer to the next scene)
    disposed = true;
    chain?.dispose(); envRT?.dispose(); pmrem?.dispose();
    scene.traverse((o) => { o.geometry?.dispose?.(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach((x) => { x.map?.dispose?.(); x.emissiveMap?.dispose?.(); x.dispose?.(); }); });
    for (const d of disposables) d.dispose?.();
    if (!shared && !keepRenderer) renderer.dispose();
  }
  // the player's collision: buildings, and water away from a street (a bridge's deck stays walkable)
  const walk = { ...block, hit: (x, y, r) => block.hit(x, y, r) || (wet(x, y) && roadD(x, y) > 9) };
  // the look (look/shade.js) reads these: the two lights, this hour's sky environment, the post chain
  const look = { sun, hemi, env: () => envRT?.texture || null, chain: () => chain, facadeMats };
  return { look, setLodTier, base, follow, setTraffic, cutCrowd: (r) => { cutR = r; }, scene, camera, renderer, tick, view, ground, items, walkers, setDay, dispose, stats, along, block: walk, start, draw, resize, setPost, post: () => !!chain, ready, inited, gpu: !!gpu, countryReady, kitLife, late: () => openGate(), kitHouses, kitBlocks, life: () => ({ vehicles, crowd, animals }) };
}

/** A copy of a line row [cls, x0, y0, …] shifted o metres to its left (rails either side of a track). */
function offsetRow(row, o) {
  const out = [row[0]];
  for (let i = 1; i + 1 < row.length; i += 2) {
    const a = i > 1 ? i - 2 : i, b = i + 2 < row.length ? i + 2 : i;
    const dx = row[b] - row[a], dy = row[b + 1] - row[a + 1], L = Math.hypot(dx, dy) || 1;
    out.push(row[i] - (dy / L) * o, row[i + 1] + (dx / L) * o);
  }
  return out;
}
/** Dashed centre lines along rows [cls, x0, y0, …]: style(cls) → {w, c, dash, gap (0 = solid)}. */
export function dashes(rows, style, ground = () => 0) {
  const out = [];
  for (const row of rows) {
    const s = style(row[0]);
    if (!s) continue;
    const p = pathOf(row, 1);
    if (!s.gap) { out.push([row[0], ...row.slice(1)]); continue; }
    for (let d = 2; d + s.dash < p.len; d += s.dash + s.gap) {
      const a = along(p, d, [0, 0, 0]), b = along(p, d + s.dash, [0, 0, 0]);
      out.push([row[0], a[0], a[1], b[0], b[1]]);
    }
  }
  return ribbons(out, (c) => ({ ...style(c), lift: 0.24 }), ground);
}


/** A country.js tile's mesh in three space (x east, y up, z south), heights less `base`; inside ±edge (the scene's own
 * ground) pushed under it. */
export function terrainGeo(t, base = 0, edge = 0) {
  const P = t.mesh.positions, n = P.length / 3, pos = new Float32Array(P.length), nor = new Float32Array(P.length), N = t.mesh.normals;
  for (let i = 0; i < n; i++) {
    const X = P[3 * i], Y = P[3 * i + 1], inSq = Math.abs(X) < edge && Math.abs(Y) < edge;
    pos[3 * i] = X; pos[3 * i + 1] = inSq ? Math.min(P[3 * i + 2] - base, -4) : P[3 * i + 2] - base; pos[3 * i + 2] = -Y;
    nor[3 * i] = N[3 * i]; nor[3 * i + 1] = N[3 * i + 2]; nor[3 * i + 2] = -N[3 * i + 1];
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3)); g.setAttribute("normal", new BufferAttribute(nor, 3)); g.setAttribute("color", new BufferAttribute(t.mesh.colors, 3));
  g.setIndex(new BufferAttribute(t.mesh.indices, 1));
  return g;
}
export { vehicleGeo, skyDome };
