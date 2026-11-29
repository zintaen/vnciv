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
  ACESFilmicToneMapping, AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, DynamicDrawUsage, Fog, Group, HemisphereLight, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, OctahedronGeometry, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Points, PointsMaterial, Quaternion, RepeatWrapping, SRGBColorSpace, Scene, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, TubeGeometry, UniformsLib, UniformsUtils, Vector3, WebGLRenderer, Euler,
} from "../../vendor/three/three.module.js"; // named imports: the build keeps only what is used
import { buildings, polygons, ribbons, scatter, hex3, MAT, roadIndex, oldFabric, inside } from "./geom.js";
import { rng, pathOf, planVehicles, vehicleAt, planCrowd, walkerAt, heightAt, decodeLook, LOOK, along, blocker } from "./logic.js";
import { VEH, PAL, SHIRTS, mixFor, pick } from "../street/mix.js";

const ROAD = [{ w: 16, c: "#303338" }, { w: 12, c: "#33363b" }, { w: 10, c: "#383a3e" }, { w: 8, c: "#3c3e42" }, { w: 5.5, c: "#45474a" }, { w: 4, c: "#a89a80" }];
const GROUND = "#c9c1af", WATER = "#3f8ea6", PARK = "#86b45e", WALK = "#cfc6b4", KERB = "#ece5d6";
const tmpM = new Matrix4(), tmpQ = new Quaternion(), tmpS = new Vector3(1, 1, 1), tmpP = new Vector3(), UP = new Vector3(0, 1, 0), tmpE = new Euler();
const out3 = [0, 0, 0];

function geo({ position, color, index, uv }) {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(position, 3));
  g.setAttribute("color", new BufferAttribute(color, 3));
  if (uv) g.setAttribute("uv", new BufferAttribute(uv, 2));
  g.setIndex(new BufferAttribute(index, 1));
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
/** A Lambert material whose vertex colours can take per-instance paints (instance attributes paintA, paintB). */
function tinted(o = {}) {
  const m = new MeshLambertMaterial({ vertexColors: true, ...o });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float tint;\nattribute vec3 paintA;\nattribute vec3 paintB;")
      .replace("#include <color_vertex>", "#include <color_vertex>\n#ifdef USE_INSTANCING\nvColor.rgb = tint < 0.5 ? vColor.rgb : tint < 1.5 ? paintA : paintB;\n#endif");
  };
  m.customProgramCacheKey = () => "tinted";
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

// --- building materials: a see-through hole between the camera and the player (dithered) ----------------------------
const HOLE = { uEye: { value: new Vector3() }, uFocus: { value: new Vector3() }, uHole: { value: 1 } };
function holed(m) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, HOLE);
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
  m.customProgramCacheKey = () => "holed";
  return m;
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
  const s = new Mesh(new SphereGeometry(900, 32, 16), m);
  s.frustumCulled = false; s.renderOrder = -1;
  return s;
}
function waterMat() {
  return new ShaderMaterial({
    fog: true, transparent: false,
    uniforms: UniformsUtils.merge([UniformsLib.fog, { t: { value: 0 }, deep: { value: new Color("#2f7f99") }, shallow: { value: new Color("#5fb3bf") }, sky: { value: new Color("#cfe3ee") }, sun: { value: new Vector3(0.3, 0.8, 0.2) }, sunC: { value: new Color("#fff1d6") }, glow: { value: 0 } }]),
    vertexShader: `varying vec3 vW;
      #include <fog_pars_vertex>
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: `uniform float t; uniform vec3 deep; uniform vec3 shallow; uniform vec3 sky; uniform vec3 sun; uniform vec3 sunC; uniform float glow; varying vec3 vW;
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
        float fr = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        vec3 c = mix(mix(deep, shallow, 0.35 + 0.06 * w1 * fade), sky, 0.18 + fr * 0.5);
        vec3 r = reflect(-v, n);
        c += sunC * pow(max(dot(r, normalize(sun)), 0.0), 90.0) * 1.4;
        c += vec3(1.0, 0.75, 0.45) * glow * 0.04 * fr; // a faint warm sheen of the city lights at night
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
    p.push([box(0.3, 0.12, 0.05), "#fff3c4", M(W * 0.32, h0 + body * 0.7, L / 2)], [box(0.3, 0.12, 0.05), "#fff3c4", M(-W * 0.32, h0 + body * 0.7, L / 2)]);
    p.push([box(0.3, 0.1, 0.05), "#b8322a", M(W * 0.34, h0 + body * 0.75, -L / 2)], [box(0.3, 0.1, 0.05), "#b8322a", M(-W * 0.34, h0 + body * 0.75, -L / 2)]);
    if (id === "taxi") p.push([box(0.5, 0.18, 0.25), "#ffd85a", M(0, h0 + body + ch + 0.09, cz)]);
    if (id === "pickup") p.push([box(W * 0.9, 0.3, L * 0.38), "#3a3530", M(0, h0 + body + 0.02, -L * 0.28)]);
  } else {
    for (const [sx, sz] of [[1, 0.36], [-1, 0.36], [1, -0.3], [-1, -0.3]]) p.push([wheel(0.5, 0.35), "#22201e", M(sx * (W / 2 - 0.2), 0.5, sz * L)]);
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

// --- trees (bàng: tiered flat crowns; sao/dầu: tall straight trunks; round crowns), poles, lamps --------------------
function treeGeos() {
  const trunk = "#6b4f35";
  return [
    merge([[new CylinderGeometry(0.16, 0.24, 3.4, 5, 1, true), trunk, M(0, 1.7, 0)], [new CylinderGeometry(2.6, 2.8, 0.5, 7), "#5f9a45", M(0, 3.3, 0)], [new CylinderGeometry(2, 2.2, 0.45, 7), "#6aa64c", M(0.2, 4.1, 0.1, 0, 0.4)], [new CylinderGeometry(1.2, 1.4, 0.4, 6), "#76b055", M(-0.1, 4.8, 0)]]),
    merge([[new CylinderGeometry(0.2, 0.3, 9, 5, 1, true), "#7a6450", M(0, 4.5, 0)], [new IcosahedronGeometry(2, 0), "#4f8a3c", M(0, 10.4, 0, 0, 0, 0, 1, 1.6, 1)], [new IcosahedronGeometry(1.3, 0), "#5c9845", M(0.6, 12.2, 0.3)]]),
    merge([[new CylinderGeometry(0.18, 0.28, 2.6, 5, 1, true), trunk, M(0, 1.3, 0)], [new IcosahedronGeometry(2.2, 0), "#58963f", M(0, 3.9, 0, 0, 0.5, 0, 1, 0.85, 1)], [new IcosahedronGeometry(1.5, 0), "#66a64a", M(1.1, 4.6, 0.4)], [new IcosahedronGeometry(1.3, 0), "#52903c", M(-1, 4.3, -0.5)]]),
  ];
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
function landmarkModels(C, ground) {
  const parts = [], by = (re) => (C.landmarks || []).find((l) => re.test(l.name));
  const at = (l, list) => { const g = ground(l.x, l.y); for (const [geom, c, m] of list) parts.push([geom, c, new Matrix4().makeTranslation(l.x, g, -l.y).multiply(m || new Matrix4())]); };
  const tower = (stone, roof) => [ // a small three-tier tower on a round islet
    [new CylinderGeometry(7, 8, 0.8, 18), "#7f8f62", M(0, 0.3, 0)],
    [box(4.4, 3.2, 4.4), stone, M(0, 2.3, 0)], [box(3.6, 2.6, 3.6), stone, M(0, 5.2, 0)], [box(2.6, 2.2, 2.6), stone, M(0, 7.6, 0)],
    [new ConeGeometry(2.4, 1.4, 4), roof, M(0, 9.4, 0, 0, Math.PI / 4)], [box(1.2, 1.6, 4.5), "#3c3a34", M(0, 1.6, 0)], [box(4.5, 1.6, 1.2), "#3c3a34", M(0, 1.6, 0)],
  ];
  const tr = by(/^Tháp Rùa$/); if (tr) at(tr, tower("#d9cfb4", "#8e8a78"));
  const bt = by(/^Chợ Bến Thành$/); if (bt) at(bt, [ // the market's clock tower
    [box(6, 14, 6), "#efe2bc", M(0, 7, 0)], [box(7, 1, 7), "#d9c690", M(0, 14.4, 0)], [box(4.6, 4.5, 4.6), "#efe2bc", M(0, 17, 0)],
    ...[0, 1, 2, 3].map((k) => [new CylinderGeometry(1.4, 1.4, 0.2, 18).rotateX(Math.PI / 2), "#fbfbf2", M(Math.sin((k * Math.PI) / 2) * 2.35, 17, Math.cos((k * Math.PI) / 2) * 2.35, 0, (k * Math.PI) / 2)]),
    [new ConeGeometry(3.6, 2.4, 4), "#a8462a", M(0, 20.4, 0, 0, Math.PI / 4)],
  ]);
  for (const re of [/^Nhà thờ Đức Bà/, /^Nhà thờ Lớn$/]) { // twin bell towers of the cathedrals
    const c = by(re);
    if (c) at(c, [-1, 1].flatMap((s) => [[box(6, 30, 6), re.source.includes("Đức") ? "#b8644a" : "#9a958a", M(s * 9, 15, 0)], [new ConeGeometry(4.3, 13, 4), "#4f5a62", M(s * 9, 36.5, 0, 0, Math.PI / 4)]]).concat([[box(12, 18, 7), re.source.includes("Đức") ? "#b8644a" : "#9a958a", M(0, 9, 0)]]));
  }
  // Cầu Rồng: a golden dragon arching from the data's "Dragon's Tail" point to its "Dragon's Head" point
  const head = by(/^Dragon's Head$/), tail = by(/^Dragon's Tail$/);
  if (head && tail) {
    const pts = [];
    for (let k = 0; k <= 60; k++) {
      const f = k / 60, x = tail.x + (head.x - tail.x) * f, y = tail.y + (head.y - tail.y) * f;
      pts.push(new Vector3(x, ground(x, y) + 9 + Math.abs(Math.sin(f * Math.PI * 4.5)) * 16 * Math.sin(f * Math.PI * 0.95 + 0.1), -y));
    }
    parts.push([new TubeGeometry(new CatmullRomCurve3(pts), 160, 1.6, 8), "#d9a521"]);
    const hd = new Vector3(head.x, ground(head.x, head.y) + 14, -head.y), dir = Math.atan2(head.x - tail.x, -(head.y - tail.y));
    parts.push([new SphereGeometry(3.2, 12, 10), "#d9a521", M(hd.x, hd.y, hd.z, 0, dir, 0, 1, 0.8, 1.5)], [new ConeGeometry(0.8, 3, 6), "#b3801a", M(hd.x, hd.y + 3, hd.z, -0.5, dir)]);
  }
  return parts.length ? merge(parts) : null;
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
  const renderer = new WebGLRenderer({ canvas: opts.canvas, antialias: !phone, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, phone ? 1.25 : 1.75));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap; // (this three.js build folds PCFSoft into PCF; shadow.radius softens it)
  const aniso = Math.min(phone ? 2 : 8, renderer.capabilities.getMaxAnisotropy());
  const scene = new Scene();
  const sky = new Color("#cfe0ea");
  scene.background = sky;
  scene.fog = new Fog(sky, 160, phone ? 950 : 1500);
  const camera = new PerspectiveCamera(50, 1, 0.5, (phone ? 950 : 1500) + 150); // nothing past the haze is drawn
  const hemi = new HemisphereLight("#dfeaff", "#b49a78", 1.2);
  const sun = new DirectionalLight("#fff1d6", 2.4);
  const SH = phone ? 70 : 120;
  sun.castShadow = true;
  sun.shadow.mapSize.set(phone ? 512 : 1024, phone ? 512 : 1024);
  Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 10, far: 1400 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.5; sun.shadow.radius = phone ? 2 : 3;
  scene.add(hemi, sun, sun.target);
  const dome = skyDome(); scene.add(dome);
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
  const groundM = new Mesh(gg, new MeshLambertMaterial({ color: GROUND, map: gtex }));
  groundM.receiveShadow = true; scene.add(groundM);
  const wmat = waterMat();
  if (sea) { groundM.material.dispose(); groundM.material = wmat; groundM.receiveShadow = false; }

  const flat = (c, o = {}) => new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: c, ...o });
  const add = (g, m, recv = true) => { const x = new Mesh(g, m); x.receiveShadow = recv; scene.add(x); return x; };
  if (C.parks?.length) {
    const pg = geo(polygons(C.parks, PARK, 0.05, ground)), col = pg.attributes.color, r0 = rng(5);
    for (let i = 0; i < col.count; i++) { const k = 0.9 + r0() * 0.18; col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k); }
    add(pg, flat(-1));
  }
  if (C.water?.length) add(geo(polygons(C.water, WATER, 0.12, ground)), Object.assign(wmat, { side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), false);
  if (C.land?.length) add(geo(polygons(C.land, GROUND, 0.16, ground)), flat(-3));
  if (C.reefs?.length) add(geo(polygons(C.reefs, "#8fd3c8", 0.14, ground)), flat(-3, { transparent: true, opacity: 0.6 }), false);
  const riverRows = (C.rivers || []).filter((r) => r[0] > 0);
  if (riverRows.length) add(geo(ribbons(riverRows.map((r) => [Math.min(r[0], 400), ...r.slice(1)]), (w) => ({ w, c: WATER, lift: 0.11 }), ground)), wmat, false);
  // streets: sidewalk band, kerb line, carriageway, markings (each a merged ribbon; later ones drawn on top)
  if (C.roads?.length) {
    const st = (c, f) => (ROAD[c] ? f(ROAD[c], c) : null);
    add(geo(ribbons(C.roads, (c) => st(c, (s) => (c >= 5 ? null : { w: s.w + (c <= 1 ? 7 : 4.5), c: WALK, lift: 0.14 })), ground)), flat(-2));
    add(geo(ribbons(C.roads, (c) => st(c, (s) => (c >= 5 ? null : { w: s.w + 0.7, c: KERB, lift: 0.16 })), ground)), flat(-3));
    add(geo(ribbons(C.roads, (c) => st(c, (s) => ({ ...s, lift: 0.2 + (5 - c) * 0.004 })), ground)), flat(-4));
    add(geo(dashes(C.roads.filter((r) => r[0] <= 3), (c) => (c <= 1 ? { w: 0.25, c: "#f3d36b", dash: 4, gap: 0 } : { w: 0.18, c: "#f1efe6", dash: 3, gap: 4 }), ground)), flat(-6));
  }
  if (C.rail?.length) {
    add(geo(ribbons(C.rail, (k) => ({ w: k ? 7 : 5, c: k ? "#9a8f84" : "#7d6e62", lift: 0.3 }), ground)), flat(-5));
    add(geo(ribbons(C.rail.flatMap((row) => [-0.75, 0.75].map((o) => offsetRow(row, o))), () => ({ w: 0.14, c: "#cfd3d6", lift: 0.36 }), ground)), flat(-7));
  }

  // buildings: one mesh, a material per group (facade atlases lit at night, roofs)
  // in tiles (about 500 m), so the camera and the shadow pass skip what they do not see
  const roadD = roadIndex(C.roads), tile = Math.max(500, (half * 2) / 6), tiles = new Map();
  for (const row of allB) { const k = `${Math.floor(row[2] / tile)},${Math.floor(row[3] / tile)}`; (tiles.get(k) || tiles.set(k, []).get(k)).push(row); }
  const bopt = { roadD, old: oldFabric(allB, C.zones), detail: !phone };
  const bgeo = { n: 0, styles: {}, tanks: [], tiles: [] };
  for (const rows of tiles.values()) {
    const b = buildings(rows, ground, bopt);
    bgeo.n += b.n; bgeo.tanks.push(...b.tanks); bgeo.tiles.push(b);
    for (const [k, v] of Object.entries(b.styles)) bgeo.styles[k] = (bgeo.styles[k] || 0) + v;
  }
  const px = phone ? 32 : 64;
  const kinds = [["shop", 11], ["plain", 12], ["house", 13], ["apt", 14], ["glass", 15]].map(([k, s]) => facade(k, px, s));
  for (const f of kinds) { f.map.anisotropy = f.lit.anisotropy = aniso; keep(f.map); keep(f.lit); }
  const bmats = [];
  bmats[MAT.SHOP] = kinds[0]; bmats[MAT.PLAIN] = kinds[1]; bmats[MAT.HOUSE] = kinds[2]; bmats[MAT.APT] = kinds[3]; bmats[MAT.GLASS] = kinds[4];
  const facadeMats = bmats.map((f) => holed(new MeshLambertMaterial({ vertexColors: true, map: f.map, emissiveMap: f.lit, emissive: new Color("#ffffff"), emissiveIntensity: 0 })));
  const rtex = keep(roofTex());
  facadeMats[MAT.ROOF] = holed(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
  facadeMats[MAT.PITCH] = holed(new MeshLambertMaterial({ vertexColors: true, map: rtex, side: DoubleSide }));
  for (const b of bgeo.tiles) {
    const bg = geo(b);
    for (const gr of b.groups) bg.addGroup(gr.start, gr.count, gr.mat);
    const bmesh = new Mesh(bg, facadeMats);
    bmesh.castShadow = bmesh.receiveShadow = true;
    scene.add(bmesh);
  }
  delete bgeo.tiles;
  const block = blocker(allB, half);
  // rooftop water tanks (stainless, on a small stand)
  const nt = bgeo.tanks.length / 3;
  if (nt) {
    const tg = merge([[new CylinderGeometry(0.55, 0.55, 1.3, 10), "#d9dde0", M(0, 1.15, 0, 0, 0, Math.PI / 2)], [box(1.2, 0.5, 0.9), "#8d8f90", M(0, 0.25, 0)]]);
    const tm = instanced(tg, new MeshLambertMaterial({ vertexColors: true }), nt);
    for (let i = 0; i < nt; i++) { tmpM.compose(tmpP.set(bgeo.tanks[i * 3], bgeo.tanks[i * 3 + 1], bgeo.tanks[i * 3 + 2]), tmpQ.setFromAxisAngle(UP, i * 1.7), tmpS.set(1, 1, 1)); tm.setMatrixAt(i, tmpM); }
    scene.add(tm);
  }
  const lmGeo = landmarkModels(C, ground);
  if (lmGeo) { const lm = new Mesh(lmGeo, new MeshLambertMaterial({ vertexColors: true })); lm.castShadow = lm.receiveShadow = true; scene.add(lm); }

  // trees: in parks (illustrative placement inside the mapped parks) and along streets, kept off buildings
  const r = rng(7), tgs = treeGeos(), treeAt = [[], [], []];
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
  along2([1, 2, 3, 4], phone ? 24 : 15, [1, -1], phone ? 700 : 2400, (x, y) => treeAt[r() < 0.45 ? 0 : r() < 0.6 ? 1 : 2].push([x, y]));
  const month = new Date().getMonth() + 1, redBang = month === 12 || month <= 2; // bàng leaves turn red in the cool months
  const leaf = ["#ffffff", "#f2f7ea", "#e6efd8", "#fff6e0"];
  const tmat = holed(new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  treeAt.forEach((all, k) => {
    const byTile = new Map();
    for (const p of all) { const key = `${Math.floor(p[0] / tile)},${Math.floor(p[1] / tile)}`; (byTile.get(key) || byTile.set(key, []).get(key)).push(p); }
    for (const list of byTile.values()) {
      const m = new InstancedMesh(tgs[k], tmat, list.length);
      m.castShadow = true;
      list.forEach(([x, y], i) => {
        const s = 0.62 + r() * 0.42;
        tmpM.compose(tmpP.set(x, ground(x, y), -y), tmpQ.setFromAxisAngle(UP, r() * 6.28), tmpS.set(s, s * (0.9 + r() * 0.25), s)); m.setMatrixAt(i, tmpM);
        m.setColorAt(i, new Color(k === 0 && redBang && r() < 0.35 ? "#f0a070" : leaf[i % 4]));
      });
      m.computeBoundingSphere();
      scene.add(m);
    }
  });
  // power poles with sagging wires (one side of secondary/tertiary/residential streets) and street lamps (main roads)
  const poles = [], wires = [], lamps = [];
  let prev = null;
  along2([2, 3, 4], 32, [1], phone ? 500 : 1600, (x, y, hd) => {
    poles.push([x, y, hd]);
    if (prev && Math.hypot(prev[0] - x, prev[1] - y) < 45) { // the next pole on (most likely) the same street
      for (const [hgt, sag] of [[7.7, 0.55], [7.35, 0.75], [6.9, 0.9]]) for (let k = 0; k < 4; k++) {
        const f0 = k / 4, f1 = (k + 1) / 4, z = (f) => hgt - sag * 4 * f * (1 - f);
        wires.push(prev[0] + (x - prev[0]) * f0, z(f0) + ground(x, y), -(prev[1] + (y - prev[1]) * f0), prev[0] + (x - prev[0]) * f1, z(f1) + ground(x, y), -(prev[1] + (y - prev[1]) * f1));
      }
    }
    prev = [x, y];
  });
  along2([0, 1, 2], 38, [-1], phone ? 300 : 900, (x, y, hd, sd) => lamps.push([x, y, hd, sd]), false);
  if (poles.length) {
    const pm = instanced(merge([[new CylinderGeometry(0.1, 0.17, 8.4, 6), "#b9b4aa", M(0, 4.2, 0)], [box(1.7, 0.12, 0.12), "#8f8a80", M(0, 7.7, 0)], [box(0.35, 0.5, 0.3), "#6f6a62", M(0.25, 6.3, 0)]]), new MeshLambertMaterial({ vertexColors: true }), poles.length);
    poles.forEach(([x, y, hd], i) => { tmpM.compose(tmpP.set(x, ground(x, y), -y), tmpQ.setFromAxisAngle(UP, hd - Math.PI / 2), tmpS.set(1, 1, 1)); pm.setMatrixAt(i, tmpM); });
    scene.add(pm);
    if (wires.length) { const wg = new BufferGeometry(); wg.setAttribute("position", new BufferAttribute(new Float32Array(wires), 3)); scene.add(new LineSegments(wg, new LineBasicMaterial({ color: "#2a2622" }))); }
  }
  const lampHeads = [];
  let lampM = null, lampHeadM = null, glow = null, pools = null;
  if (lamps.length) {
    lampM = instanced(merge([[new CylinderGeometry(0.07, 0.11, 7.5, 6), "#5f666b", M(0, 3.75, 0)], [box(0.08, 0.08, 2), "#5f666b", M(0, 7.4, 1)]]), new MeshLambertMaterial({ vertexColors: true }), lamps.length);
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
    glow = new Points(pg, new PointsMaterial({ size: 9, map: gtx, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0, sizeAttenuation: true }));
    scene.add(glow);
    // a warm pool of light on the street under each lamp (an additive disc, night only)
    pools = new InstancedMesh(new PlaneGeometry(16, 16).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: gtx, color: "#ffcf90", transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }), lamps.length);
    for (let i = 0; i < lamps.length; i++) { tmpM.compose(tmpP.set(lampHeads[i * 3], lampHeads[i * 3 + 1] - 6.85, lampHeads[i * 3 + 2]), tmpQ.identity(), tmpS.set(1, 1, 1)); pools.setMatrixAt(i, tmpM); }
    pools.computeBoundingSphere(); pools.visible = false;
    scene.add(pools);
  }

  // --- things that move: positions = f(t, seed) ---------------------------------------------------------------------
  const vehicles = planVehicles(C.roads || [], 11, phone ? 160 : 420);
  const cum = mixFor(null, { tourist: C.id === "hn" }), vr = rng(23);
  const byKind = VEH.map(() => []);
  for (const v of vehicles) {
    let k = pick(cum, vr());
    if (VEH[k].cls === "big" && (v.p.len < 120 || vehicles.indexOf(v) % 3)) k = pick(cum, vr() * 0.85); // fewer big ones in a small square (illustrative)
    v.kind = k; v.lane = Math.sign(v.lane || 1) * (VEH[k].cls === "bike" ? Math.abs(v.lane) + 0.9 : Math.abs(v.lane));
    byKind[k].push(v);
  }
  const vmat = tinted();
  const vmesh = byKind.map((list, k) => {
    if (!list.length) return null;
    const id = VEH[k].id, m = instanced(vehicleGeo(id), vmat, list.length);
    m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = false;
    list.forEach((_, i) => {
      const cls = VEH[k].cls, pa = cls === "car" ? (id === "taxi" ? "#f4f1e8" : CAR_PAINT[(i * 7) % CAR_PAINT.length]) : cls === "big" ? (id === "bus" ? "#2f7f8f" : id === "coach" ? "#f4f1e8" : "#5b5f66") : BIKE_PAINT[(i * 5) % BIKE_PAINT.length];
      paint(m, i, pa, id === "container" ? CONTAINER[i % 3] : SHIRT[(i * 3) % SHIRT.length]);
    });
    scene.add(m);
    return { m, list };
  }).filter(Boolean);
  // boats: a hull with a small cabin, on rivers and canals (illustrative)
  const boatPaths = (C.rivers || []).map((row) => pathOf(row, 1)).filter((p) => p.len > 200);
  const boats = [];
  boatPaths.forEach((p, k) => { const n = Math.min(6, Math.floor(p.len / 350)); for (let i = 0; i < n; i++) boats.push({ p, off: ((i + 0.5) / n) * p.len, v: (k + i) % 2 ? 2.4 : -2.4, lane: 0 }); });
  const boatM = instanced(merge([[box(2.6, 0.9, 8), "#ffffff", M(0, 0.45, 0), 1], [new ConeGeometry(1.3, 2.2, 4, 1).rotateX(Math.PI / 2).rotateZ(Math.PI / 4), "#ffffff", M(0, 0.45, 5.0, 0, 0, 0, 1.4, 0.7, 1), 1], [box(2.0, 1.3, 3), "#f4efe2", M(0, 1.5, -1.2)], [box(2.2, 0.15, 3.4), "#2f6a58", M(0, 2.2, -1.2)]]), tinted(), Math.max(1, boats.length));
  boatM.count = boats.length; boatM.frustumCulled = false; scene.add(boatM);
  boats.forEach((_, i) => paint(boatM, i, ["#7a4e2d", "#2e5e8e", "#3d7a52", "#8e2f2a"][i % 4]));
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
  if (stalls.length) { // a table under a striped umbrella
    const sm = instanced(merge([[box(1.8, 0.8, 1.2), "#c9a46a", M(0, 0.4, 0)], [new CylinderGeometry(0.04, 0.04, 2.4, 5), "#5f5a52", M(0, 1.2, 0)], [new ConeGeometry(1.5, 0.6, 8), "#ffffff", M(0, 2.5, 0), 1], [box(1.4, 0.25, 0.9), "#ffffff", M(0, 0.92, 0), 2]]), tinted(), stalls.length);
    stalls.forEach(([x, y, a, i], k) => { tmpM.compose(tmpP.set(x, ground(x, y), -y), tmpQ.setFromAxisAngle(UP, a), tmpS.set(1, 1, 1)); sm.setMatrixAt(k, tmpM); paint(sm, k, ["#c0392b", "#e67e22", "#2e86c1", "#27ae60", "#f4f1e8"][i % 5], ["#e8c35a", "#7bbf6a", "#d8483a", "#f2efe6"][k % 4]); });
    scene.add(sm);
  }
  for (const s of C.stations || []) {
    const g = ground(s.x, s.y);
    const sign = new Mesh(merge([[new CylinderGeometry(0.1, 0.1, 3.3, 6), "#555a60", M(0, 1.65, 0)], [box(1.4, 1.4, 0.3), s.kind === "metro" ? "#c0392b" : "#2e5e8e", M(0, 4, 0)], [box(0.9, 0.2, 0.32), "#ffffff", M(0, 4, 0)]]), new MeshLambertMaterial({ vertexColors: true }));
    sign.position.set(s.x, g, -s.y); sign.castShadow = true; scene.add(sign);
    const lab = label(s.name, null, { color: "#d6ecff" }); lab.position.set(s.x, g + 7, -s.y); scene.add(lab);
    items.push({ kind: "station", data: s, x: s.x, y: s.y, r: 18, lab });
  }
  for (const l of C.landmarks || []) crowd.push(...planCrowd(l.x, l.y, phone ? 4 : 8, 20, 300 + crowd.length));
  // walkers: instanced chibi figures (shirt and trousers as paints), some with a nón lá; tapping near one = a local's line
  const walkerGeo = merge([
    [new CapsuleGeometry(0.17, 0.22, 2, 7), "#ffffff", M(0, 0.78, 0, 0, 0, 0, 1, 1, 0.82), 1],
    [box(0.13, 0.5, 0.14), "#ffffff", M(0.08, 0.3, 0), 2], [box(0.13, 0.5, 0.14), "#ffffff", M(-0.08, 0.3, 0), 2],
    [new SphereGeometry(0.25, 9, 7), "#e2b48c", M(0, 1.22, 0)], [new SphereGeometry(0.262, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.55), HAIR, M(0, 1.24, -0.02, -0.25)],
    [new SphereGeometry(0.035, 6, 5), "#241c18", M(0.09, 1.22, 0.23)], [new SphereGeometry(0.035, 6, 5), "#241c18", M(-0.09, 1.22, 0.23)],
  ]);
  const bodyM = instanced(walkerGeo, tinted(), crowd.length);
  const hatIdx = crowd.map((_, i) => i).filter((i) => i % 4 === 1);
  const hatM = new InstancedMesh(new ConeGeometry(0.46, 0.28, 14), new MeshLambertMaterial({ color: "#e9d8a6" }), Math.max(1, hatIdx.length));
  hatM.count = hatIdx.length;
  bodyM.frustumCulled = hatM.frustumCulled = false;
  const trou = ["#2f3a4f", "#3b4f74", "#24242a", "#f5f0e6", "#6b5a45"];
  crowd.forEach((_, i) => paint(bodyM, i, LOOK.colour[i % LOOK.colour.length], trou[(i * 3) % trou.length]));
  scene.add(bodyM, hatM);

  const water = wmat.uniforms;
  function tick(t) {
    water.t.value = t % 3600;
    for (const k of vmesh) {
      k.list.forEach((v, i) => {
        vehicleAt(v, t, out3);
        tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2); // path heading (x east, y north) → yaw of a +z-facing model
        tmpM.compose(tmpP.set(out3[0], ground(out3[0], out3[1]) + 0.2, -out3[1]), tmpQ, tmpS.set(1, 1, 1));
        k.m.setMatrixAt(i, tmpM);
      });
      k.m.instanceMatrix.needsUpdate = true;
    }
    boats.forEach((b, i) => {
      vehicleAt(b, t, out3);
      tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2);
      tmpM.compose(tmpP.set(out3[0], ground(out3[0], out3[1]) + 0.1 + Math.sin(t * 1.3 + i) * 0.08, -out3[1]), tmpQ, tmpS.set(1, 1, 1));
      boatM.setMatrixAt(i, tmpM);
    });
    boatM.instanceMatrix.needsUpdate = true;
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
    let h = 0;
    crowd.forEach((o, i) => {
      walkerAt(o, t, out3);
      const g = ground(out3[0], out3[1]), bob = Math.abs(Math.sin(t * 6 + o.ph)) * 0.06;
      tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2);
      tmpM.compose(tmpP.set(out3[0], g + 0.2 + bob, -out3[1]), tmpQ, tmpS.set(1, 1, 1)); bodyM.setMatrixAt(i, tmpM);
      if (hatIdx[h] === i) { tmpM.compose(tmpP.set(out3[0], g + 1.62 + bob, -out3[1]), tmpQ, tmpS); hatM.setMatrixAt(h++, tmpM); }
    });
    bodyM.instanceMatrix.needsUpdate = hatM.instanceMatrix.needsUpdate = true;
    for (const mk of markers) mk.rotation.y = t * 0.8;
  }
  /** Follow the player: the shadow box (snapped to its texels, so edges do not shimmer), the sky, the see-through hole. */
  const sunDir = new Vector3(0.4, 0.8, 0.3);
  function view(x, y, z) {
    const tex = (2 * SH) / sun.shadow.mapSize.x, sx = Math.round(x / tex) * tex, sz = Math.round(-y / tex) * tex;
    sun.target.position.set(sx, z, sz);
    sun.position.set(sx + sunDir.x * 600, z + sunDir.y * 600, sz + sunDir.z * 600);
    dome.position.copy(camera.position);
    HOLE.uEye.value.copy(camera.position); HOLE.uFocus.value.set(x, z + 0.9, -y);
  }
  /** Where walker i is now (for "talk to a local"). */
  const walkers = (t) => crowd.map((o, i) => { walkerAt(o, t, out3); return { kind: "local", i, x: out3[0], y: out3[1] }; });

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
    hemi.intensity = 0.55 + 0.45 * day;
    hemi.color.set(el < 0 ? "#7d90c0" : "#dfeaff"); hemi.groundColor.set(el < 0 ? "#3a3440" : "#b49a78");
    const [top, hor] = day < 0.5 ? [lerp2(SKY.night[0], SKY.dusk[0], day * 2), lerp2(SKY.night[1], SKY.dusk[1], day * 2)] : [lerp2(SKY.dusk[0], SKY.noon[0], (day - 0.5) * 2), lerp2(SKY.dusk[1], SKY.noon[1], (day - 0.5) * 2)];
    const du = dome.material.uniforms;
    du.top.value.copy(top); du.hor.value.copy(hor); du.sun.value.copy(sunDir); du.sunC.value.copy(sun.color); du.night.value = night;
    sky.copy(hor); scene.fog.color.copy(hor);
    for (const m of facadeMats) if (m.emissiveMap) m.emissiveIntensity = night * 1.15;
    if (lampHeadM) lampHeadM.material.color.set(night > 0.3 ? "#ffe2a8" : "#d8d4c8");
    if (glow) glow.material.opacity = night;
    if (pools) { pools.visible = night > 0.05; pools.material.opacity = night * 0.85; }
    water.sky.value.copy(hor); water.sun.value.copy(sunDir); water.sunC.value.copy(sun.color).multiplyScalar(el < 0 ? 0.3 : 1); water.glow.value = night;
    water.deep.value.set(el < 0 ? "#0f2a3a" : "#2f7f99"); water.shallow.value.set(el < 0 ? "#1e4a5a" : "#5fb3bf");
    renderer.toneMappingExposure = 1.0 + night * 0.25;
    return day;
  }
  const stats = { buildings: bgeo.n, styles: bgeo.styles, vehicles: vehicles.length, boats: boats.length, trains: trains.length, walkers: crowd.length, trees: treeAt.reduce((s, a) => s + a.length, 0), poles: poles.length, lamps: lamps.length, buildMs: Math.round(performance.now() - t0) };
  function dispose() {
    scene.traverse((o) => { o.geometry?.dispose?.(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach((x) => { x.map?.dispose?.(); x.emissiveMap?.dispose?.(); x.dispose?.(); }); });
    for (const d of disposables) d.dispose?.();
    renderer.dispose();
  }
  return { scene, camera, renderer, tick, view, ground, items, walkers, setDay, dispose, stats, along, block };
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
