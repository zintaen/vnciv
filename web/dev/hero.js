// The two heroes for the test page (web/dev/hero.html): a hero_<id>.glb on a chars.js figure's skeleton, its materials'
// close-up detail, the poses, and the cloth (cape, áo dài panels). Not part of the game yet.
import * as THREE from "../js/vendor/three/three.module.js";
import { GLTFLoader } from "../js/vendor/three/addons/loaders/GLTFLoader.js";
const V3 = THREE.Vector3, Q4 = THREE.Quaternion, D = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// --- close-up detail: small tiles made here (no download), laid on by the place on the resting body, so without seams
function tile(kind) {
  const n = 128, h = new Float32Array(n * n), rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const at = (x, y) => h[((y + n) % n) * n + ((x + n) % n)];
  if (kind === "twill" || kind === "silk" || kind === "bunting") { // threads over and under: 16 × 16 of them a tile
    const T = 16, w = n / T, over = kind === "twill" ? (i, j) => ((i + j) & 3) < 2 : kind === "silk" ? (i, j) => (i * 3 + j) % 8 !== 0 : (i, j) => (i + j) & 1;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = Math.floor(x / w), j = Math.floor(y / w), u = (x / w) % 1 - 0.5, v = (y / w) % 1 - 0.5, o = over(i, j);
      h[y * n + x] = (o ? Math.sqrt(1 - 3.4 * u * u) * (0.75 + 0.25 * Math.cos(v * 3)) : Math.sqrt(1 - 3.4 * v * v) * (0.55 + 0.25 * Math.cos(u * 3))) + rnd() * 0.05;
    }
  } else { // cells (leather's grain, the skin's fine lines): distance to scattered points, wrapped
    const m = kind === "leather" ? 90 : 220, P = Array.from({ length: m }, () => [rnd() * n, rnd() * n]);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let a = 1e9, b = 1e9;
      for (const p of P) { let dx = Math.abs(x - p[0]), dy = Math.abs(y - p[1]); dx = Math.min(dx, n - dx); dy = Math.min(dy, n - dy); const d = dx * dx + dy * dy; if (d < a) { b = a; a = d; } else if (d < b) b = d; }
      h[y * n + x] = Math.min(1, (Math.sqrt(b) - Math.sqrt(a)) / (kind === "leather" ? 4.5 : 3)) ** 0.6;
    }
  }
  const px = new Uint8Array(n * n * 4), k = kind === "silk" ? 0.9 : 1.6;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * k, dy = (at(x, y + 1) - at(x, y - 1)) * k, l = Math.hypot(dx, dy, 1), i = (y * n + x) * 4;
    px[i] = 127.5 - 127 * dx / l; px[i + 1] = 127.5 - 127 * dy / l; px[i + 2] = 255 * h[y * n + x]; px[i + 3] = 255;
  }
  const t = new THREE.DataTexture(px, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
// per material: tile, its size on the body (m), strength, where metal is no detail; the rest: MeshPhysicalMaterial settings
const LOOK = {
  head: { tile: "skin", size: 0.018, k: 0.09, skin: 1, fill: 1.9 }, limb: { tile: "skin", size: 0.026, k: 0.22, skin: 1 },
  suit: { tile: "twill", size: 0.0125, k: 0.5, phys: { sheen: 0.35, sheenRoughness: 0.55, sheenColor: "#3f6a70" } },
  silk: { tile: "silk", size: 0.009, k: 0.22, phys: { sheen: 0.5, sheenRoughness: 0.35, sheenColor: "#fff4e4" } },
  armour: { tile: "leather", size: 0.03, k: 0.45 }, gold: {}, hat: {},
  cape: { tile: "bunting", size: 0.011, k: 0.30, uv: 1, flag: 1 },
  eye: { fill: 1.9, glint: 1, phys: { clearcoat: 1, clearcoatRoughness: 0.03 } }, lash: {}, hair: { env: 0.25, phys: { specularIntensity: 0.4 } },
};
/** Small creases for cloth pushed together: long soft ridges, mostly along v, none alike. A normal map, made once. */
let creased = null; const WET = { value: 0 };
function crease() {
  if (creased) return creased; const n = 256, h = new Float32Array(n * n), T = 2 * Math.PI / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const q = x + 9 * Math.sin(T * y) + 5 * Math.sin(T * (2 * y + x) + 1); h[y * n + x] = Math.abs(Math.sin(T * q * 3.5 + 0.8 * Math.sin(T * 3 * y))) ** 0.7 * 5 + 2.2 * Math.sin(T * (8 * q + 2 * y) + 2) * (0.5 + 0.5 * Math.sin(T * (y + 2 * x))) + 1.1 * Math.sin(T * (15 * q - 3 * y)) * (0.5 + 0.5 * Math.sin(T * (3 * y - x) + 2)); }
  const px = new Uint8Array(n * n * 4), at = (x, y) => h[((y + n) % n) * n + ((x + n) % n)]; for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) { const dx = (at(x + 1, y) - at(x - 1, y)) * 0.7, dy = (at(x, y + 1) - at(x, y - 1)) * 0.7, l = Math.hypot(dx, dy, 1); px[i] = 127.5 - 127 * dx / l; px[i + 1] = 127.5 - 127 * dy / l; px[i + 2] = px[i + 3] = 255; }
  const t = creased = new THREE.DataTexture(px, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
const tiles = new Map(), tileOf = (k) => tiles.get(k) || tiles.set(k, tile(k)).get(k);

// the cape lies over everything: drawn 2 cm nearer the eye, seen from outside and below the shoulders up to 9 cm, so sleeves and panels under it cannot poke through
const PULL = "float far = length(mvPosition.xyz), pull = 0.02 + 0.07 * smoothstep(0.15, 0.35, uv.y) * smoothstep(0.1, 0.4, dot(normalize(normalMatrix * normal), -mvPosition.xyz / far)); mvPosition.xyz *= 1.0 - pull / max(far, 0.3);";

/** The change of clothes: a line of light climbs the figure, toothed like the rim of a bronze drum (14 teeth, as its star has
 * rays); a material shows only below it (side 1) or above it (−1). cut: {y, at} uniforms (m, world). */
export function cutAt(m, cut, side) {
  const f0 = m.onBeforeCompile, k0 = m.customProgramCacheKey?.() || "";
  m.onBeforeCompile = (s, r) => {
    f0?.call(m, s, r); s.uniforms.uCut = cut.y; s.uniforms.uAt = cut.at; s.uniforms.uLine = cut.light;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vCut;").replace("#include <project_vertex>", "#include <project_vertex>\n vCut = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vCut; uniform float uCut; uniform vec3 uAt, uLine;
      float cutD() { float a = fract(atan(vCut.x - uAt.x, vCut.z - uAt.z) * ${(14 / 2 / Math.PI).toFixed(5)}); return (uCut + 0.07 * abs(a * 2.0 - 1.0) - vCut.y) * ${side.toFixed(1)}; }`)
      .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\n float dCut = cutD(); if (dCut < 0.0) discard;")
      .replace("#include <tonemapping_fragment>", "gl_FragColor.rgb += uLine * exp(-dCut * 38.0);\n#include <tonemapping_fragment>");
  };
  m.customProgramCacheKey = () => k0 + "-cut" + side; return m;
}

const GAZE = { M: { value: new THREE.Vector2() }, F: { value: new THREE.Vector2() } }; // where the eyes look: the iris slides over the ball (its map is drawn straight down the axis)
function dress(src, name, id) {
  const L = LOOK[name] || {}, m = L.phys ? new THREE.MeshPhysicalMaterial() : new THREE.MeshStandardMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(m, src);
  if (L.phys) for (const [k, v] of Object.entries(L.phys)) if (m[k]?.isColor) m[k].set(v); else m[k] = v;
  if (L.phys) m.defines = { STANDARD: "", PHYSICAL: "" };
  for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 8;
  if (L.env) m.envMapIntensity = L.env;
  if (name === "hair") { m.alphaToCoverage = true; m.alphaTest = 0.22; }
  if (name === "lash") { m.transparent = true; m.depthWrite = false; m.alphaTest = 0.02; } // (fine hairs: blended, not cut out)
  m.onBeforeCompile = (s) => {
    if (name === "eye") { s.uniforms.uGaze = GAZE[id]; s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform vec2 uGaze;").replace("#include <uv_vertex>", "#include <uv_vertex>\n vMapUv -= uGaze;"); }
    if (L.fill) s.fragmentShader = s.fragmentShader.replace("#include <aomap_fragment>", `#include <aomap_fragment>\n reflectedLight.indirectDiffuse *= ${L.fill.toFixed(2)};`); // (what the pale inside of the hat, the collar and the cape throw back on the face)
    if (L.glint) s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      #if NUM_HEMI_LIGHTS > 0
      { vec3 r = reflect(-normalize(vViewPosition), normal); float a = smoothstep(0.955, 0.985, dot(r, normalize(vec3(-0.32, 0.50, 0.80)))), b = smoothstep(0.90, 0.99, dot(r, normalize(vec3(0.40, -0.35, 0.85)))); totalEmissiveRadiance += hemisphereLights[0].skyColor * (0.55 * a + 0.05 * b); } // the open sky mirrored in a wet eye: under the hat nothing else gives this light
      #endif`);
    if (!L.tile) return;
    s.uniforms.tDet = { value: tileOf(L.tile) }; const f = (1 / L.size).toFixed(3), K = L.k.toFixed(3);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vRest; varying vec3 vRestN; varying mat3 vR2V; varying vec2 vDuv;")
      .replace("#include <skinning_vertex>", `#include <skinning_vertex>
        vRest = position; vRestN = normal; vDuv = uv;
        #ifdef USE_SKINNING
          vR2V = normalMatrix * mat3(skinMatrix);
        #else
          vR2V = normalMatrix;
        #endif`);
    if (L.flag) s.vertexShader = s.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>\n ${PULL} gl_Position = projectionMatrix * mvPosition;`)
      .replace("#include <common>", "#include <common>\nattribute vec3 aFold; varying vec3 vFold;").replace("#include <begin_vertex>", "#include <begin_vertex>\n vFold = aFold;")
      .replace("#include <shadowmap_vertex>", THREE.ShaderChunk.shadowmap_vertex.replace("#if defined( USE_SHADOWMAP )", "#if defined( USE_SHADOWMAP )\n#if NUM_DIR_LIGHTS > 0\n if (dot(transformedNormal, directionalLights[0].direction) < 0.0) shadowWorldNormal = -shadowWorldNormal;\n#endif")).replace("#include <shadowmap_pars_vertex>", "#include <shadowmap_pars_vertex>\n#if NUM_DIR_LIGHTS > 0\n struct DirectionalLight { vec3 direction; vec3 color; }; uniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];\n#endif"); // (the sheet's lit side decides whether light can come through it)
    if (L.flag) { s.uniforms.tCrease = { value: crease() }; s.uniforms.uWet = WET; }
    let frag = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D tDet; varying vec3 vRest; varying vec3 vRestN; varying mat3 vR2V; varying vec2 vDuv;")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        { ${L.uv ? `vec3 t = texture2D(tDet, vDuv * ${f}).xyz; vec2 e = t.xy * 2.0 - 1.0; normal = normalize(normal + ${K} * (tbn[0] * e.x + tbn[1] * e.y)); roughnessFactor = clamp(roughnessFactor + (0.5 - t.z) * 0.12, 0.05, 1.0);` : `
          vec3 w = pow(abs(normalize(vRestN)), vec3(4.0)); w /= w.x + w.y + w.z; vec3 p = vRest * ${f};
          vec3 a = texture2D(tDet, p.zy).xyz, b = texture2D(tDet, p.xz).xyz, c = texture2D(tDet, p.xy).xyz;
          vec3 d = vec3(0.0, a.y * 2.0 - 1.0, a.x * 2.0 - 1.0) * w.x + vec3(b.x * 2.0 - 1.0, 0.0, b.y * 2.0 - 1.0) * w.y + vec3(c.x * 2.0 - 1.0, c.y * 2.0 - 1.0, 0.0) * w.z;
          float kd = ${K} * (1.0 - metalnessFactor); normal = normalize(normal + kd * normalize(vR2V[0] + vec3(1e-6)) * d.x + kd * normalize(vR2V[1] + vec3(1e-6)) * d.y + kd * normalize(vR2V[2] + vec3(1e-6)) * d.z);`} }`);
    if (L.skin) { // light bleeds under skin: the terminator is soft and red (wrapped diffuse per colour)
      const pars = THREE.ShaderChunk.lights_physical_pars_fragment, i = pars.indexOf("void RE_Direct_Physical");
      const body = pars.slice(i).replace("reflectedLight.directDiffuse += irradiance *", "vec3 sw = vec3(0.19, 0.09, 0.06); reflectedLight.directDiffuse += directLight.color * clamp((dot(geometryNormal, directLight.direction) + sw) / ((1.0 + sw) * (1.0 + sw)), 0.0, 1.0) *");
      frag = frag.replace("#include <lights_physical_pars_fragment>", pars.slice(0, i) + body);
    }
    if (L.flag) frag = frag.replace("#include <opaque_fragment>", `#include <opaque_fragment>
      vec3 cw = vFold; float hol = (gl_FrontFacing ? 1.0 : -1.0) * cw.z, dusk = clamp(1.0 - 0.62 * max(hol, 0.0), 0.45, 1.0);
      float lv = min((reflectedLight.directDiffuse.r + reflectedLight.indirectDiffuse.r) / max(diffuseColor.r, 0.01), 4.0) * dusk * (1.0 - 0.34 * uWet) + 0.002; // (how much light falls here; Flag draws the colour from it)
      gl_FragColor.rgb = lv * mix(vec3(0.42, 0.0, 0.0), vec3(1.0, 0.95, 0.0), smoothstep(0.25, 0.55, diffuseColor.g));`);
    if (L.flag) { const pars = THREE.ShaderChunk.lights_physical_pars_fragment, i = pars.indexOf("void RE_Direct_Physical"); // light through the weave: the far side's sun, a third of it, more where the cloth is single and thin
      frag = frag.replace("#include <common>", "#include <common>\nvarying vec3 vFold; uniform sampler2D tCrease; uniform float uWet;")
        .replace("#include <lights_physical_pars_fragment>", pars.slice(0, i) + pars.slice(i).replace("reflectedLight.directDiffuse += irradiance *", "reflectedLight.directDiffuse += directLight.color * clamp(-dot(geometryNormal, directLight.direction), 0.0, 1.0) * 0.36 * (1.0 - 0.5 * uWet) * BRDF_Lambert(material.diffuseColor); reflectedLight.directDiffuse += irradiance *"))
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        { vec2 c = texture2D(tCrease, vDuv * vec2(2.1, 1.3)).xy * 2.0 - 1.0, e = texture2D(tCrease, vDuv.yx * vec2(2.3, 1.7) + 0.37).yx * 2.0 - 1.0; vec2 w = c * smoothstep(0.10, 0.75, vFold.x) * 0.75 + e * smoothstep(0.10, 0.70, vFold.y) * 0.65; normal = normalize(normal + tbn[0] * w.x + tbn[1] * w.y); }`); }
    s.fragmentShader = frag;
  };
  m.customProgramCacheKey = () => "hero-" + name;
  return m;
}

// --- the flag's true colours: the film curve (AgX) cannot give #da251d and #ffff00 (sunlit red turns coral, yellow khaki).
// The scene pass writes "red or yellow, this much light" (blue stays 0, which no other material does); a copy of the cape
// among the labels (layer 1, after the chain) reads that back and draws the flag's own colour, lighter or darker with the
// light, its hue untouched. On silhouettes the scene pass's pixel stays, so edges stay smooth.
// ponytail: only where the post chain runs; the "clean" look without it would need the same line at the end of the cape's own shader
export function flagTwin(mesh, chain, R, cut) {
  const T = chain.target, m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, toneMapped: false, uniforms: { tS: { value: T.texture }, tD: { value: T.depthTexture }, nf: { value: new THREE.Vector2() }, ex: { value: 1 }, px: { value: new THREE.Vector2() }, uCut: cut.y },
    vertexShader: "varying float vZ, vY; void main() { vY = (modelMatrix * vec4(position, 1.0)).y; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); " + PULL + " vZ = -mvPosition.z; gl_Position = projectionMatrix * mvPosition; }",
    fragmentShader: `uniform sampler2D tS, tD; uniform vec2 nf, px; uniform float ex, uCut; varying float vZ, vY;
      void main() {
        vec2 uv = gl_FragCoord.xy / px; float d = texture2D(tD, uv).x, z = nf.x * nf.y / (nf.y - d * (nf.y - nf.x)); vec3 c = texture2D(tS, uv).rgb;
        if (vY > uCut + 0.07 || abs(vZ - z) > 0.006 + 0.0008 * z || c.b > 0.004 + 0.012 * c.r || c.r < 0.0005) discard;
        float y = smoothstep(0.2, 0.75, c.g / c.r), lv = c.r / mix(0.42, 1.0, y) * ex, k = 1.5 * (1.0 - exp(-0.62 * lv - 0.04));
        gl_FragColor = linearToOutputTexel(vec4(mix(vec3(0.7011, 0.0185, 0.0123), vec3(1.0, 1.0, 0.0), y) * k, 1.0));
      }` });
  const t = new THREE.Mesh(mesh.geometry, m); t.layers.set(1); t.frustumCulled = false;
  t.onBeforeRender = (_, __, cam) => { m.uniforms.nf.value.set(cam.near, cam.far); m.uniforms.ex.value = R.toneMappingExposure; R.getDrawingBufferSize(m.uniforms.px.value); m.uniformsNeedUpdate = true; };
  mesh.add(t); return t;
}

// --- cloth: a coarse sheet (every 2nd thread of the drawn one, 418 points the cape; 77 a panel) is the particles;
// the drawn sheet follows it as a smooth surface and keeps its sewn gathers near the pins. Position-based dynamics in small
// steps at a fixed 60 Hz, from the drape that Blender's solver made; rest lengths from the flat cut, so the star stays a
// true star. It lives in the hero's own moving frame (at 50 m/s nothing lags) and sleeps when still.
// Air: each piece is pushed by its angle and the square of the wind on it, ½ρ v² over the cloth's weight (0.53 kg/m²: lined heavy silk, about a wool coat);
// gusts are frozen eddies carried along by the wind (Taylor's hypothesis); behind the body the air is slow and swings from side
// to side (0.2 v / width, a cylinder's street of eddies); a loose edge flutters in waves that run down the cloth with the wind.
const LEAN = [0.05, 0.035, 0.02], SUB = 12, STEP = 1 / 60, PRESS = 1.35 /* 1/m: ½ · 1.2 · Cn 1.2 / 0.53 */, RUB = 0.05;
function spread(n, s) { // the fine sheet's thread k lies between coarse threads: 4 of them with Catmull-Rom weights (straight on past the edge)
  const m = (n - 1) / s + 1, I = new Int32Array(n * 4), W = new Float32Array(n * 4);
  for (let k = 0; k < n; k++) {
    const a = Math.min(Math.floor(k / s), m - 2), t = k / s - a, w = [-t / 2 + t * t - t ** 3 / 2, 1 - 2.5 * t * t + 1.5 * t ** 3, t / 2 + 2 * t * t - 1.5 * t ** 3, (t ** 3 - t * t) / 2];
    if (a === 0) { w[1] += 2 * w[0]; w[2] -= w[0]; w[0] = 0; } if (a === m - 2) { w[2] += 2 * w[3]; w[1] -= w[3]; w[3] = 0; }
    for (let j = 0; j < 4; j++) { I[k * 4 + j] = clamp(a - 1 + j, 0, m - 1); W[k * 4 + j] = w[j]; }
  }
  return { m, I, W };
}
export class Cloth {
  constructor(hero, mesh, slack = 0) {
    const g = mesh.geometry, c = g.attributes._cloth, N = this.N = c.count, S = hero.scale, F = (k) => new Float32Array(k), q = new V3(); this.hero = hero;
    const rows = new Map(); for (let i = 0; i < N; i++) { const v = Math.round(c.getY(i) * 2000); (rows.get(v) || rows.set(v, []).get(v)).push(i); } // (the exporter reordered the vertices: rows by v, columns by u)
    const ord = [...rows.keys()].sort((a, b) => a - b).flatMap((k) => rows.get(k).sort((a, b) => c.getX(a) - c.getX(b))), NV = this.NV = rows.size, NU = this.NU = N / NV;
    this.cape = mesh.userData.mat === "cape"; const su = this.cape ? 2 : 3, sv = this.cape ? 2 : (NV - 1) % 3 ? 4 : 3; this.U = spread(NU, su); this.Vv = spread(NV, sv); const nu = this.nu = this.U.m, nv = this.nv = this.Vv.m, n = this.n = nu * nv;
    const bindOf = (i) => { const b = []; for (let j = 0; j < 4; j++) { const w = g.attributes.skinWeight.getComponent(i, j); if (w > 0) b.push([g.attributes.skinIndex.getComponent(i, j), w]); } return [q.fromBufferAttribute(g.attributes.position, i).clone(), b]; };
    this.rest = F(n * 2); this.bind = []; for (let k = 0; k < n; k++) { const i = ord[Math.floor(k / nu) * sv * NU + (k % nu) * su]; this.rest[k * 2] = c.getX(i) * S; this.rest[k * 2 + 1] = c.getY(i) * S; this.bind.push(bindOf(i)); }
    this.fine = ord.map(bindOf); this.sew = F(N); for (let k = 0; k < N; k++) { const t = clamp((c.getY(ord[k]) - 0.01) / (this.cape ? 0.05 : 0.10), 0, 1); this.sew[k] = 1 - t * t * (3 - 2 * t); }
    this.fold = F(N); this.amp = 0; for (let k = 0; k < N; k++) { const u = (k % NU) / (NU - 1), v = Math.floor(k / NU) / (NV - 1), s = clamp((v - 0.08) / 0.6, 0, 1), cape = mesh.userData.mat === "cape"; // a few long folds from the gathers to the hem, no two alike
      this.fold[k] = s * s * (3 - 2 * s) * (cape ? 0.040 * (0.62 + 0.38 * Math.sin(9 * u + 2)) : 0.013) * (0.5 + 0.5 * Math.sin(2 * Math.PI * (cape ? 5.3 : 2.6) * (u + 0.035 * Math.sin(8 * u + 1) + 0.03 * Math.sin(3 * v + 5 * u)) + 0.6)); }
    for (const k of ["x", "p", "v", "x0", "nrm"]) this[k] = F(n * 3); this.air = F(n * 3); this.near = new Int32Array(n); this.P0 = F(nu * 3); this.P1 = F(nu * 3); this.mid = F(nv * NU * 3);
    this.sets = []; const add = (di, dj, i0, i1, j1, k) => { const e = []; for (let j = 0; j < j1; j++) for (let i = i0; i < i1; i++) e.push(j * nu + i, (j + dj) * nu + i + di); const l = F(e.length / 2), r = this.rest; for (let s = 0; s < l.length; s++) l[s] = Math.hypot(r[2 * e[2 * s]] - r[2 * e[2 * s + 1]], r[2 * e[2 * s] + 1] - r[2 * e[2 * s + 1] + 1]); this.sets.push({ e: new Int32Array(e), l, k }); };
    add(1, 0, 0, nu - 1, nv, 1); add(0, 1, 0, nu, nv - 1, 1); const sh = this.cape ? 0.22 : 0.5, bd = this.cape ? 0.02 : 0.06; add(1, 1, 0, nu - 1, nv - 1, sh); add(-1, 1, 1, nu, nv - 1, sh); add(2, 0, 0, nu - 2, nv, bd); add(0, 2, 0, nu, nv - 2, bd); // (shear gives, bending hardly resists: that is what makes folds)
    this.im = F(n).fill(1); this.im.fill(0, 0, nu); this.im.fill(0.45, n - nu); // (a hem turned twice is heavier)
    const inv = new Int32Array(N); ord.forEach((o, k) => (inv[o] = k)); const tri = Array.from(g.index.array, (i) => inv[i]);
    const geo = this.geo = new THREE.BufferGeometry(); this.X = F(N * 3); this.Nn = F(N * 3); this.fx = F(N * 3); geo.setAttribute("aFold", new THREE.BufferAttribute(this.fx, 3).setUsage(THREE.DynamicDrawUsage)); for (const [k, a] of [["position", this.X], ["normal", this.Nn]]) geo.setAttribute(k, new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage));
    const uv = F(N * 2); ord.forEach((o, k) => { uv[k * 2] = g.attributes.uv.getX(o); uv[k * 2 + 1] = g.attributes.uv.getY(o); }); geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); geo.setIndex(tri);
    this.mesh = new THREE.Mesh(geo, mesh.material); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.wind = new V3(); this.t = 0; this.floor = this.cape ? 0.115 : 0.04; this.slack = slack; this.top = 9;
    this.reset(); { const [a, b, d] = tri, X = this.X, e1 = new V3().fromArray(X, b * 3).sub(q.fromArray(X, a * 3)), e2 = new V3().fromArray(X, d * 3).sub(q), nn = e1.cross(e2); this.flip = nn.dot(q.fromArray(this.Nn, a * 3)) < 0 ? -1 : 1; } this.draw(1);
  }
  /** Where a vertex would be if it were sewn to the skeleton (from the hero's feet). */
  sewn([p, b], out) { out.set(0, 0, 0); for (const [j, w] of b) out.addScaledVector(_t.copy(p).applyMatrix4(this.hero.boneM[j]), w); return out.sub(this.hero.root.position); }
  pins(P) { for (let k = 0; k < this.nu; k++) this.sewn(this.bind[k], _a).toArray(P, k * 3); }
  reset() { if (!this.cape) this.hero.char.hang(1 / 60); this.hero.bones(); for (let k = 0; k < this.n; k++) this.sewn(this.bind[k], _a).toArray(this.x, k * 3); if (this.cape) this.yoke(); this.p.set(this.x); this.x0.set(this.x); this.v.fill(0); this.pins(this.P1); this.acc = 0; this.calm = 0; this.amp = 1; this.caps0 = null; this.squeeze?.fill(0); this.draw(1); }
  /** The cape's cut over the shoulders: where rows 1 and 2 (7 and 14 cm down) lie on the figure at rest. They lean there,
   * the arms may push them off; the rest starts hanging straight below. */
  yoke() {
    const { nu, n, x, rest } = this, sp = this.hero.skel.bones.findIndex((b) => b.name === "spine"), S = this.hero.scale, rows = LEAN.length, turn = Math.sign(this.bind[nu - 1][0].x);
    this.lean = LEAN.flatMap((_, r) => { const d = rest[(r + 1) * nu * 2 + 1] / S, wide = (rest[(r + 2) * nu * 2 - 2] - rest[(r + 1) * nu * 2]) / S, e = (d - 0.07) / 0.07, rx = 0.165 + 0.07 * e, rz = 0.105 + 0.023 * e, y = 1.335 - 0.05 * e, at = (f) => [rx * Math.sin(f), y - 0.85, -rz * Math.cos(f) * (Math.cos(f) < 0 ? 2.4 : 1)];
      const T = [[0, 0]]; for (let f = 0.02, a = at(0), l = 0; f < 2.2; f += 0.02) { const b = at(f); l += Math.hypot(b[0] - a[0], b[2] - a[2]); a = b; T.push([l, f]); } // arc length → turn round the body
      return Array.from({ length: nu }, (_, k) => { const u = (k / (nu - 1) * 2 - 1), l = Math.abs(u) * wide / 2 * 0.985, q = T.findIndex((t) => t[0] >= l); return [new V3(...at((q < 0 ? 2.2 : T[q][1]) * Math.sign(u) * turn)), [[sp, 1]]]; }); });
    this.lean.forEach((b, k) => this.sewn(b, _a).toArray(x, (nu + k) * 3));
    for (let k = nu * (rows + 1); k < n; k++) { const i = k * 3, o = i - nu * 3, d = rest[k * 2 + 1] - rest[(k - nu) * 2 + 1]; x[i] = x[o] * 1.01; x[i + 1] = x[o + 1] - d * 0.98; x[i + 2] = x[o + 2] - 0.008; }
  }
  /** The air at every point, as the moving cloth's frame feels it: gusts, the body's lee, flutter, pushes from outside. */
  blow() {
    const { n, nu, nv, x, rest, air: A, wind: w, t, hero: h } = this, o = h.root.position, W = h.wind || _z, sp = w.length(), ws = W.length(), q = Math.hypot(w.x, w.z) + 1e-6, ex = w.x / q, ez = w.z / q, body = this.cape ? h.B.spine.getWorldPosition(_a).sub(o) : null, g0 = h.gust ?? 0.35;
    this.ph = (this.ph || 0) + STEP * 2 * Math.PI * Math.min(0.2 * q / 0.42, 5); this.run = (this.run || 0) + STEP * 0.6 * sp; const G = this.gone ||= new V3(); G.addScaledVector(W, STEP);
    for (let k = 0; k < n; k++) {
      const i = k * 3, X = x[i] + o.x - G.x, Y = x[i + 1] + o.y - G.y, Z = x[i + 2] + o.z - G.z; // (the eddies' own place: they drift with the wind)
      const a = Math.sin(X * 1.3 + Z * 0.7 + 0.5 * t) + 0.6 * Math.sin(Z * 2.9 - X * 1.7 + Y * 1.1 + 1.3 * t), b = Math.sin(Z * 1.5 - X * 0.9 + 2.1 + 0.6 * t) + 0.6 * Math.sin(X * 3.1 + Z * 2.3 - Y * 1.9 + 1.1 * t), c = Math.sin(Y * 3.3 + X * 2.2 - Z * 1.4 + 0.9 * t), m = g0 * ws * 0.6;
      let ax = w.x + a * m, ay = w.y + c * m * 0.5, az = w.z + b * m;
      if (body) { // behind the body along the wind: slow air, swinging
        const rx = x[i] - body.x, rz = x[i + 2] - body.z, down = rx * ex + rz * ez, side = rx * ez - rz * ex; if (down > 0) { const lee = Math.exp(-((side / 0.24) ** 2)) * Math.min(1, down / 0.12) * Math.exp(-down / 1.2), s = 1 - 0.55 * lee, y = 0.42 * q * lee * Math.sin(this.ph - down * 6 - x[i + 1] * 1.6); ax = ax * s + ez * y; ay *= s; az = az * s - ex * y; }
        const v = Math.floor(k / nu) / (nv - 1), u = (k % nu) / (nu - 1) - 0.5, r = rest[k * 2 + 1], fl = sp * v * v * (0.20 + 0.22 * Math.abs(u)) * Math.sin((r - this.run) * 11 + 5 * u + 1.5 * Math.sin(3 * u + t)), N = this.nrm; ax += N[i] * fl; ay += N[i + 1] * fl; az += N[i + 2] * fl; } // (about 0.57 m from crest to crest)
      if (h.puffs?.length) for (const p of h.puffs) { const dx = x[i] + o.x - p.at.x, dy = x[i + 1] + o.y - p.at.y, dz = x[i + 2] + o.z - p.at.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 0.05, f = (p.push || p.v) * Math.exp(-((d / p.r) ** 2)) * p.k; if (p.vel) { ax += p.vel.x * f; ay += p.vel.y * f; az += p.vel.z * f; } else { ax += dx / d * f; ay += dy / d * f; az += dz / d * f; } }
      if (!this.cape) { const c = clamp((Math.floor(k / nu) / (this.nv - 1) - 0.12) / 0.6, 0, 1), up = c * c * (3 - 2 * c); ax *= up; ay *= up; az *= up; } // (a panel lies on belly and hips: the wind lifts it from the hem)
      A[i] = ax; A[i + 1] = ay; A[i + 2] = az;
    }
  }
  /** The limbs as the panels feel them: as thick as what is worn there, on their own side (the cape's are rounder and wider). */
  tight(C) {
    const T = this.own ||= new Float32Array(C.length), s = this.hero.scale, W = this.hero.thick[this.first ? 0 : 1]; T.set(C);
    for (let i = 0; i < W.length; i++) { const k = i * 10, a = W[i][0] * s, b = W[i][1] * s; T[k + 6] = a; T[k + 7] = b - a; T[k + 9] = (Math.sqrt(C[k + 3] ** 2 + C[k + 4] ** 2 + C[k + 5] ** 2) / 2 + Math.max(a, b) + 0.02) ** 2; }
    return T;
  }
  /** One frame; this.wind = the wind as the cloth feels it (the air's own, less the hero's speed). False while asleep. */
  update(dt, caps, still) {
    if (!this.cape) caps = this.tight(caps); this.quiet = still; this.calm = still && this.top < 0.08 ? this.calm + dt : 0; if (this.calm > 0.7) return false;
    this.acc = Math.min(this.acc + dt, 2.01 * STEP); while (this.acc >= STEP - 1e-6) { this.step(caps); this.acc -= STEP; } this.draw(this.acc > 1e-5 ? clamp(this.acc / STEP, 0, 1) : 1); return true;
  }
  step(C1) {
    const caps = this.capsT ||= new Float32Array(C1);
    const { n, nu, x, p, v, air: A, P0, P1, rest, nrm: N, im, near } = this, h = STEP / SUB, floor = this.floor - this.hero.root.position.y, ncap = caps.length, C0 = this.caps0 ||= new Float32Array(C1), slack = this.slack, cape = this.cape, i0 = nu * 3, i1 = n * 3, wet = this.hero.wet || 0, sp0 = this.wind.length(), pace = cape ? 0 : clamp(sp0 - 0.2, 0, 1) * clamp((4 - sp0) / 2, 0, 1), press = PRESS * (cape ? 1 : 0.5 + 1.5 * clamp((sp0 - 2) / 4, 0, 1) - 0.25 * pace) / (1 + 0.8 * wet) /* (walking, the air goes along with the legs: the dress falls plumb from the lifted knee; a wind has all of it) */, kick = this.kick, G = 9.81 * (1 + 1.2 * pace) /* (at a walk as if the hem were weighted: it is plumb again before the next step) */; this.t += STEP;
    this.x0.set(x); P0.set(P1); this.pins(P1); normals(x, N, nu, this.nv, this.flip); this.blow();
    if (kick) { for (let i = i0; i < i1; i += 3) { v[i] -= kick.x; v[i + 1] -= kick.y; v[i + 2] -= kick.z; } kick.set(0, 0, 0); } // the frame rides on the hero: when he speeds up or stops, the cloth does not
    for (let k = nu; k < n; k++) { let b = 0; const i = k * 3; for (let j = 0; j < ncap; j += 10) { if (!cape && ARM[j / 10]) continue; const r = Math.sqrt(C1[j + 9]) + 0.12, cx = x[i] - C1[j] - C1[j + 3] * 0.5, cy = x[i + 1] - C1[j + 1] - C1[j + 4] * 0.5, cz = x[i + 2] - C1[j + 2] - C1[j + 5] * 0.5; if (cx * cx + cy * cy + cz * cz < r * r) b |= 1 << (j / 10); } near[k] = b; } // (which limbs can matter in this step)
    const push = this.under && (this.push ||= new Float32Array(i1)); if (push) { const keep = this.quiet ? 0.9 : 0; for (let c = 0; c < i1; c++) push[c] *= keep; }
    if (this.under) { const o = this.under, O = o.nrm, y = o.x, k1 = o.n * 3; // this sheet hangs over another: its points stay on the outer side
      for (let i = i0; i < i1; i += 3) for (let a = o.nu * 3; a < k1; a += 3) { const dx = x[i] - y[a], dy = x[i + 1] - y[a + 1], dz = x[i + 2] - y[a + 2]; if (dx * dx + dy * dy + dz * dz > 0.0064) continue; const s = 0.034 - (dx * O[a] + dy * O[a + 1] + dz * O[a + 2]); if (s > 0) { const m = Math.min(s, 0.03) * (this.quiet ? 0.3 : 0.6) / SUB; if (m * m > push[i] ** 2 + push[i + 1] ** 2 + push[i + 2] ** 2) { push[i] = O[a] * m; push[i + 1] = O[a + 1] * m; push[i + 2] = O[a + 2] * m; } } } } // (the strongest of its neighbours, spread over the small steps)
    const lean = this.lean, Y1 = lean && (this.Y1 ||= new Float32Array(lean.length * 3)); if (lean) lean.forEach((b, k) => this.sewn(b, _a).toArray(Y1, k * 3));
    const lap = this.first && !this.gather ? this.hero.char.lap || 0 : 0; if (lap) { this.lay ||= new Float32Array(i1); this.bind.forEach((b, k) => this.sewn(b, _a).toArray(this.lay, k * 3)); }
    const face = cape ? null : this.hero.faces(), side = this.first ? 1 : -1, brim = cape && this.hero.brim; if (brim) { this.sewn([brim.c, brim.b], _a); this.sewn([brim.up, brim.b], _u).sub(_a).normalize(); }
    for (let s = 0; s < SUB; s++) {
      const f = (s + 1) / SUB; for (let j = 0; j < ncap; j++) caps[j] = C0[j] + (C1[j] - C0[j]) * f; // (a quick limb sweeps through, it does not jump)
      for (let i = 0; i < i0; i++) x[i] = P0[i] + (P1[i] - P0[i]) * f;
      for (let i = i0; i < i1; i += 3) {
        const rx = A[i] - v[i], ry = A[i + 1] - v[i + 1], rz = A[i + 2] - v[i + 2], sp = Math.sqrt(rx * rx + ry * ry + rz * rz), m = im[i / 3] * h * press * sp, dn = (N[i] * rx + N[i + 1] * ry + N[i + 2] * rz) * m / (1 + m), q = m * RUB; // (pressure along the normal, a little friction along the cloth; never past the air's own speed)
        v[i] += N[i] * dn + rx * q; v[i + 1] += N[i + 1] * dn + ry * q - G * h; v[i + 2] += N[i + 2] * dn + rz * q;
        for (let c = i; c < i + 3; c++) { p[c] = x[c]; x[c] += h * v[c]; }
      }
      if (push) for (let c = i0; c < i1; c++) { x[c] += push[c]; p[c] += push[c] * 0.9; }
      if (lap) for (let i = i0; i < i1; i += 3) { const L = this.lay, d = ((L[i] - x[i]) * N[i] + (L[i + 1] - x[i + 1]) * N[i + 1] + (L[i + 2] - x[i + 2]) * N[i + 2]) * lap * 0.06; if (d > 0) for (let c = 0; c < 3; c++) { x[i + c] += N[i + c] * d; p[i + c] += N[i + c] * d * 0.9; } } // (over raised thighs the dress lies as in a lap: held up, it does not fall between them)
      if (this.gather) for (let c = nu * 6; c < i1; c++) { const d = (this.goal[c] - x[c]) * this.gather * 0.05; x[c] += d; p[c] += d * 0.9; }
      if (lean) for (let c = 0; c < Y1.length; c++) { const g = LEAN[Math.floor(c / nu / 3)], d = (Y1[c] - x[i0 + c]) * g; x[i0 + c] += d; p[i0 + c] += d * 0.9; } // (a little each small step, without a kick)
      for (const { e, l, k: K, m: many } of this.pass ||= [...this.sets, ...(cape ? [this.sets[1], this.sets[1], this.sets[1]].map((s) => ({ ...s, m: nu * 6 })) : [])]) for (let q = 0, qn = many || l.length; q < qn; q++) { // (the shoulders carry the whole cape: their threads three times more)
        const ka = e[2 * q], kb = e[2 * q + 1], a = ka * 3, b = kb * 3, wa = im[ka], wb = im[kb]; if (wa + wb === 0) continue;
        const dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9, c = d - l[q]; if (K < 0.3 && c > 0) continue; // (the long ones only resist folding)
        const m = K * c / d / (wa + wb); x[a] += dx * m * wa; x[a + 1] += dy * m * wa; x[a + 2] += dz * m * wa; x[b] -= dx * m * wb; x[b + 1] -= dy * m * wb; x[b + 2] -= dz * m * wb;
      }
      for (let k = nu; k < n; k++) {
        const i = k * 3, bits = near[k];
        let hit = 0;
        if (bits) for (let j = 0; j < ncap; j += 10) { if (!(bits & (1 << (j / 10)))) continue; // capsules: from, along, radius, its change, 1/length², reach² about the middle
          const ax = x[i] - caps[j], ay = x[i + 1] - caps[j + 1], az = x[i + 2] - caps[j + 2], ux = caps[j + 3], uy = caps[j + 4], uz = caps[j + 5], cx = ax - ux * 0.5, cy = ay - uy * 0.5, cz = az - uz * 0.5; if (cx * cx + cy * cy + cz * cz > caps[j + 9]) continue;
          let q = (ax * ux + ay * uy + az * uz) * caps[j + 8]; q = q < 0 ? 0 : q > 1 ? 1 : q; const r = caps[j + 6] + caps[j + 7] * q + slack; let dx = ax - ux * q, dy = ay - uy * q, dz = az - uz * q; if (face) { const e = j / 10 * 3, s = dx * face[e] + dy * face[e + 1] + dz * face[e + 2], m = r * 0.3 - s * side; if (m > 0 && dx * dx + dy * dy + dz * dz < r * r) { dx += face[e] * side * m; dy += face[e + 1] * side * m; dz += face[e + 2] * side * m; const l = Math.sqrt(dx * dx + dy * dy + dz * dz), k = (r - 0.012) / l; dx *= k; dy *= k; dz *= k; } } /* (a panel that a quick limb went past comes back on its own side of it) */ const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < r * r) { const d = Math.sqrt(d2) + 1e-9, m = Math.min(r - d, 0.012) / d; x[i] += dx * m; x[i + 1] += dy * m; x[i + 2] += dz * m; p[i] += dx * m * 0.9; p[i + 1] += dy * m * 0.9; p[i + 2] += dz * m * 0.9; hit = 1; } // (eased out, and without a kick)
        }
        if (brim) { const dx = x[i] - _a.x, dy = x[i + 1] - _a.y, dz = x[i + 2] - _a.z, u = dx * _u.x + dy * _u.y + dz * _u.z + 0.025; if (u > 0 && u < 0.2 && dx * dx + dy * dy + dz * dz < brim.r2) { const m = Math.min(u, 0.02); x[i] -= _u.x * m; x[i + 1] -= _u.y * m; x[i + 2] -= _u.z * m; p[i] -= _u.x * m * 0.9; p[i + 1] -= _u.y * m * 0.9; p[i + 2] -= _u.z * m * 0.9; hit = 1; } } // under the hat, not through it
        if (!cape && x[i + 1] > x[1] + 0.02) { x[i + 1] = x[1] + 0.02; hit = 1; } // (the dress never flies over the belt)
        if (x[i + 1] < floor) { x[i + 1] = floor; hit = 1; }
        if (hit) for (let c = i; c < i + 3; c++) p[c] += (x[c] - p[c]) * (cape ? 0.05 + 0.2 * wet : 0.35); // friction (silk slides; wet it sticks)
      }
      const dm = (1 - (this.quiet ? 12 : 0.35 + 1.2 * pace + 1.5 * wet) * h) / h; // (no wind and standing still: it comes to rest)
      for (let i = i0; i < i1; i++) { const q = (x[i] - p[i]) * dm; v[i] = q > 25 ? 25 : q < -25 ? -25 : q; }
    }
    C0.set(C1); let top = 0; for (let i = i0; i < i1; i++) { const d = Math.abs(x[i] - this.x0[i]); if (d > top) top = d; } this.top = top / STEP;
  }
  /** The drawn sheet, f of the way from the last step's places to this one's. */
  draw(f) {
    const { nu, nv, NU, NV, x, x0, mid, X, U: { I, W }, Vv: { I: J, W: Y }, sew, fine } = this;
    for (let j = 0, o = 0; j < nv; j++) for (let i = 0; i < NU; i++) { let sx = 0, sy = 0, sz = 0; for (let k = i * 4; k < i * 4 + 4; k++) { const a = (j * nu + I[k]) * 3, w = W[k]; sx += w * (x0[a] + (x[a] - x0[a]) * f); sy += w * (x0[a + 1] + (x[a + 1] - x0[a + 1]) * f); sz += w * (x0[a + 2] + (x[a + 2] - x0[a + 2]) * f); } mid[o++] = sx; mid[o++] = sy; mid[o++] = sz; }
    for (let j = 0, o = 0; j < NV; j++) { const a = J[j * 4] * NU * 3, b = J[j * 4 + 1] * NU * 3, c = J[j * 4 + 2] * NU * 3, d = J[j * 4 + 3] * NU * 3, wa = Y[j * 4], wb = Y[j * 4 + 1], wc = Y[j * 4 + 2], wd = Y[j * 4 + 3]; for (let i = 0; i < NU * 3; i++) X[o++] = wa * mid[a + i] + wb * mid[b + i] + wc * mid[c + i] + wd * mid[d + i]; }
    for (let k = 0; k < this.N && sew[k] > 0; k++) { this.sewn(fine[k], _a); const w = sew[k], i = k * 3; X[i] += (_a.x - X[i]) * w; X[i + 1] += (_a.y - X[i + 1]) * w; X[i + 2] += (_a.z - X[i + 2]) * w; }
    const N = this.Nn, Q = this.squeeze ||= new Float32Array(this.n * 2), fx = this.fx, r = this.rest, wetK = 1 - 0.55 * (this.hero.wet || 0), flat = this.amp = 0.1 / (1 + (this.wind.length() / 9) ** 2) + this.amp * 0.9; normals(X, N, NU, NV, this.flip);
    for (let j = 0, k = 0; j < nv; j++) for (let i = 0; i < nu; i++, k++) { // how far the cloth is pushed together here, across and along (0 flat … 1)
      const sq = (a, b) => { const c = 1 - Math.hypot(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1], x[a * 3 + 2] - x[b * 3 + 2]) / (Math.hypot(r[a * 2] - r[b * 2], r[a * 2 + 1] - r[b * 2 + 1]) + 1e-9); return c < 0.004 ? 0 : Math.min(1, Math.sqrt(c - 0.004) * 1.9); };
      Q[k * 2] += (sq(k - (i ? 1 : 0), k + (i < nu - 1 ? 1 : 0)) - Q[k * 2]) * 0.2; Q[k * 2 + 1] += (sq(j ? k - nu : k, j < nv - 1 ? k + nu : k) - Q[k * 2 + 1]) * 0.2; }
    for (let j = 0, k = 0, i = 0; j < NV; j++) for (let e = 0; e < NU; e++, k++, i += 3) { let a = 0, b = 0; for (let y = 0; y < 4; y++) { const wy = Y[j * 4 + y]; if (wy) for (let z = 0; z < 4; z++) { const w = wy * W[e * 4 + z], o = (J[j * 4 + y] * nu + I[e * 4 + z]) * 2; a += w * Q[o]; b += w * Q[o + 1]; } }
      const d = this.fold[k] * Math.max(flat * 0.8, Math.min(1.25, a * 1.3)) * wetK; X[i] += N[i] * d; X[i + 1] += N[i + 1] * d; X[i + 2] += N[i + 2] * d; fx[i] = a; fx[i + 1] = b; } // (strong wind pulls the gathers flat, slack brings them back)
    for (let j = 0, i = 0; j < NV; j++) for (let e = 0; e < NU; e++, i += 3) { const a = i - Math.min(e, 2) * 3, b = i + Math.min(NU - 1 - e, 2) * 3, c = i - Math.min(j, 2) * NU * 3, d = i + Math.min(NV - 1 - j, 2) * NU * 3, L = (o) => X[a + o] + X[b + o] + X[c + o] + X[d + o] - 4 * X[i + o]; fx[i + 2] = (e && j && e < NU - 1 && j < NV - 1 ? L(0) * N[i] + L(1) * N[i + 1] + L(2) * N[i + 2] : 0) * 34; } // (how deep in a fold: + a hollow seen from outside)
    this.geo.attributes.aFold.needsUpdate = true;
    normals(X, this.Nn, NU, NV, this.flip); this.mesh.position.copy(this.hero.root.position); this.geo.attributes.position.needsUpdate = this.geo.attributes.normal.needsUpdate = true;
  }
  /** Largest stretch of the weave below the gathers now (0.02 = 2 %), and the lowest point above the ground: what the page checks. */
  state() { let s = 0, y = 9; const { x, X } = this; for (const { e, l } of this.sets.slice(0, 2)) for (let q = 0; q < l.length; q++) { if (e[2 * q] < this.nu * 2) continue; const a = e[2 * q] * 3, b = e[2 * q + 1] * 3; s = Math.max(s, Math.abs(Math.hypot(x[a] - x[b], x[a + 1] - x[b + 1], x[a + 2] - x[b + 2]) / l[q] - 1)); } for (let k = 1; k < X.length; k += 3) y = Math.min(y, X[k]); return { stretch: +s.toFixed(3), low: +(y + this.hero.root.position.y).toFixed(3) }; }
}
/** Normals of a sheet of nu × nv points: across its neighbours (sg: which side is out). */
function normals(x, N, nu, nv, sg = 1) {
  for (let j = 0, i = 0; j < nv; j++) for (let k = 0; k < nu; k++, i += 3) {
    const a = k < nu - 1 ? i + 3 : i, b = k ? i - 3 : i, c = j < nv - 1 ? i + nu * 3 : i, d = j ? i - nu * 3 : i, ux = x[a] - x[b], uy = x[a + 1] - x[b + 1], uz = x[a + 2] - x[b + 2], vx = x[c] - x[d], vy = x[c + 1] - x[d + 1], vz = x[c + 2] - x[d + 2], nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux, l = sg / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    N[i] = nx * l; N[i + 1] = ny * l; N[i + 2] = nz * l;
  }
}
const _k = new V3(), _z = new V3(), _t = new V3(), _a = new V3(), _u = new V3();

// the body as capsules for the cloth: [bone, from, bone, to, radius, radius] in the resting pose (m, reference size)
const CAPS = [["hips", [0.045, 0.86, 0.02], "spine", [0.05, 1.14, 0.015], 0.098, 0.105], ["hips", [-0.045, 0.86, 0.02], "spine", [-0.05, 1.14, 0.015], 0.098, 0.105], ["spine", [-0.07, 1.225, 0.0], "spine", [0.07, 1.225, 0.0], 0.09, 0.09],
  ["spine", [-0.115, 1.262, -0.006], "spine", [0.115, 1.262, -0.006], 0.058, 0.058], ["spine", [0, 1.29, -0.004], "head", [0, 1.36, 0.012], 0.066, 0.06], ["head", [0, 1.44, 0.035], "head", [0, 1.49, 0.03], 0.1, 0.1]];
for (const [s, k] of [["L", 1], ["R", -1]]) CAPS.push(["upperarm_" + s, [0.155 * k, 1.245, 0.01], "forearm_" + s, [0.16 * k, 1.01, 0.012], 0.066, 0.056], ["upperarm_" + s, [0.150 * k, 1.2701, -0.002], "upperarm_" + s, [0.170 * k, 1.225, 0.004], 0.060, 0.064], ["forearm_" + s, [0.16 * k, 1.01, 0.015], "hand_" + s, [0.16 * k, 0.79, 0.015], 0.058, 0.05], ["hand_" + s, [0.155 * k, 0.77, 0.02], "hand_" + s, [0.15 * k, 0.69, 0.025], 0.045, 0.04],
  ["thigh_" + s, [0.085 * k, 0.79, 0.01], "shin_" + s, [0.095 * k, 0.44, 0.008], 0.1, 0.075], ["shin_" + s, [0.095 * k, 0.44, 0.005], "foot_" + s, [0.095 * k, 0.09, -0.005], 0.075, 0.062], ["foot_" + s, [0.095 * k, 0.05, -0.03], "foot_" + s, [0.1 * k, 0.045, 0.14], 0.055, 0.045]);

CAPS.push(["hips", [-0.05, 0.795, 0.01], "hips", [0.05, 0.795, 0.01], 0.09, 0.09]); // (from thigh to thigh: the dress lies flat across, nothing below shows through it)
const ARM = CAPS.map((c) => /arm|hand/.test(c[0])); // (the panels of the dress pass the arms by)

// --- poses: turns about the figure's own axes, in order, from the resting pose (degrees); fist: [left, right] 0..1
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
export const POSES = {
  "nghi": { t: [["upperarm_L", Z, 7], ["upperarm_R", Z, -7], ["forearm_L", X, -10], ["forearm_R", X, -10]], fist: [0.2, 0.2], rear: [0, 0, 2.5] },
  "chong-hong": { t: [["thigh_L", Z, 7], ["foot_L", Z, -7], ["thigh_R", Z, -7], ["foot_R", Z, 7], ["thigh_L", Y, 12], ["thigh_R", Y, -12], ["spine", X, -3], ["head", X, 2],
    ["upperarm_L", Z, 46], ["upperarm_L", X, 12], ["forearm_L", Z, -100], ["hand_L", Z, 30], ["upperarm_R", Z, -46], ["upperarm_R", X, 12], ["forearm_R", Z, 100], ["hand_R", Z, -30]], fist: [0.95, 0.95], rear: [0, 0, 2.5] },
  "nhun": { t: [["hips", X, 22], ["thigh_L", X, -92], ["thigh_R", X, -92], ["thigh_L", Z, 8], ["thigh_R", Z, -8], ["shin_L", X, 102], ["shin_R", X, 102], ["foot_L", X, -32], ["foot_R", X, -32], ["spine", X, 18], ["head", X, -42],
    ["upperarm_L", X, 32], ["upperarm_R", X, 32], ["upperarm_L", Z, 26], ["upperarm_R", Z, -26], ["forearm_L", X, -52], ["forearm_R", X, -52]], fist: [1, 1], wind: [0, 0.4, -3.2], lee: 1.3 },
  "bay": { t: [["hips", X, 80], ["thigh_L", X, 3], ["thigh_R", X, 0], ["thigh_L", Z, -3], ["thigh_R", Z, 3], ["shin_L", X, 3], ["shin_R", X, 9], ["foot_L", X, 58], ["foot_R", X, 55], ["spine", X, -14], ["head", X, -50],
    ["upperarm_R", X, -166], ["upperarm_R", Z, 6], ["forearm_R", X, -3], ["upperarm_L", X, 12], ["upperarm_L", Z, 9], ["forearm_L", X, -10]], fist: [1, 1], up: 1.35, wind: [0.4, 4.2, -17], lee: 0.4, rear: [0, -7, 0] },
  "dap-dat": { t: [["thigh_L", X, -120], ["shin_L", X, 118], ["thigh_R", X, 57], ["shin_R", X, 55.5], ["foot_R", X, -38.5], ["thigh_L", Y, 14], ["spine", X, 50], ["head", X, -42],
    ["upperarm_R", X, -49], ["upperarm_R", Z, -10], ["forearm_R", X, 5], ["upperarm_L", X, 28], ["upperarm_L", Z, 72], ["forearm_L", Z, 14]], fist: [0.25, 1], spread: [0.6, 0], wind: [0.5, 5.5, -7], lee: 0.7, front: [-4, -9, 3] /* (her front panel falls beside the front knee and lies out flat, the back one trails behind) */ },
};

// where the thumb's two joints point (left hand hanging, palm inward): at rest beside the forefinger, in a fist across the fingers
const THUMB = [[[-0.35, -0.80, 0.48], [-0.25, -0.93, 0.25]], [[-0.55, -0.80, 0.15], [-0.15, -0.45, -0.88]]];

const glbs = new Map();
async function parse(base, id) {
  if (!glbs.has(id)) glbs.set(id, fetch(new URL(`assets/game/chars/${id.length > 1 ? id : "hero_" + id.toLowerCase()}.glb.gz`, base)).then(async (r) => { const b = await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(); return new GLTFLoader().parseAsync(b, ""); }));
  return glbs.get(id);
}

export const OWN = new Set(["head", "eye", "lash", "hair"]); // (hers or his before the change of clothes too)
let table = null; const heroes = (base) => (table ||= fetch(new URL("assets/game/chars/heroes.json", base)).then((r) => r.json())); // every value that may be tuned
/** A hero on a chars.js figure (its skeleton, mixer and clips): {root, char, cloths, setPose(name), update(dt, wind)}. */
export async function hero(C, id, { base, lod = 0, face } = {}) {
  const data = await heroes(base), fig = data.figures[id], gl = await parse(base, fig.file), rigId = fig.rig; await C.loadChar(rigId);
  const info = gl.parser.json.asset.extras, c = C.character(rigId, { hat: null, cards: false, skin: fig.skin }), h = { id, data, fig, info, char: c, root: c.object, scale: info.scale, cloths: [], boneM: [], cut: { y: { value: 99 }, at: { value: null }, light: { value: new V3(...data.light.line) } } }; h.cut.at.value = h.root.position;
  c.object.traverse((o) => { if (o.isMesh) o.visible = false; }); c.spec = { ...c.spec, scale: info.scale }; c.object.scale.setScalar(info.scale);
  const B = h.B = {}; c.object.traverse((o) => { if (o.isBone) B[o.name] = o; }); let skel = null; h.meshes = [];
  gl.scene.updateMatrixWorld(true);
  let list = gl.scene.children.filter((o) => o.isSkinnedMesh); if (face) { const f = (await parse(base, `face_${id}_${face}`)).scene.children.filter((o) => o.isSkinnedMesh), own = new Set(f.map((o) => o.userData.mat)); list = [...list.filter((o) => !own.has(o.userData.mat)), ...f]; } // (another head, for the sheets of faces)
  c.dress = list.some((o) => /^panel/.test(o.name)); // (chars.js hang(): far away the panels ride the shared flap bones)
  for (const o of list) {
    if (o.userData.lod !== (o.userData.mat === "cape" ? 0 : lod)) continue; // (the flag is cloth at any distance: stiff and thinned, its star was skewed)
    if (!skel) { skel = h.skel = C.sided(new THREE.Skeleton(o.skeleton.bones.map((b) => B[b.name]), o.skeleton.boneInverses)); h.rest = skel.bones.map((b) => o.skeleton.bones.find((e) => e.name === b.name.replace(/^(flap.*)R$/, "$1")).position.clone()); }
    C.splitSides(o.geometry, skel);
    const m = new THREE.SkinnedMesh(o.geometry, OWN.has(o.userData.mat) ? dress(o.material, o.userData.mat, id) : cutAt(dress(o.material, o.userData.mat, id), h.cut, 1)); m.name = o.name; m.userData = o.userData; m.bind(skel, new THREE.Matrix4()); m.frustumCulled = false; m.castShadow = m.receiveShadow = true;
    if (o.morphTargetDictionary) { m.morphTargetDictionary = o.morphTargetDictionary; m.morphTargetInfluences = o.morphTargetInfluences.map(() => 0); for (const [k, w] of [["blink", fig.lids], ["smile", 0.08]]) if (k in m.morphTargetDictionary) m.morphTargetInfluences[m.morphTargetDictionary[k]] = w; } // (a calm look)
    c.object.add(m); h.meshes.push(m); if (o.geometry.attributes._cloth) m.material.side = m.material.shadowSide = THREE.DoubleSide, h.sheet = [...(h.sheet || []), m];
  }
  if (!lod) { const own = h.meshes.find((m) => m.userData.mat === "hair"), o = (await parse(base, fig.hair)).scene.getObjectByProperty("isSkinnedMesh", true); // the whole hair, worn until the hat is on
    const w = h.wig = new THREE.SkinnedMesh(o.geometry, cutAt(dress(own.material, "hair"), h.cut, -1)); w.bind(skel, new THREE.Matrix4()); w.frustumCulled = w.visible = false; w.castShadow = w.receiveShadow = true; c.object.add(w); }
  const eye = { x: 0, y: 0, tx: 0, ty: 0, next: 0, blink: 1.5, seed: id === "M" ? 7 : 3 }, rnd = () => (eye.seed = (eye.seed * 16807) % 2147483647) / 2147483647, ev = new V3(), eq = new Q4();
  /** The eyes: small jumps of the gaze round `at` (world; null: straight ahead), a blink now and then and with every long jump; the lids go with the gaze. */
  h.eyes = (dt, at) => {
    if ((eye.next -= dt) < 0) { const far = rnd() < 0.3; eye.next = 0.4 + rnd() * 1.8; eye.tx = (rnd() - 0.5) * (far ? 0.5 : 0.10); eye.ty = (rnd() - 0.6) * (far ? 0.16 : 0.05); if (far && eye.blink > 0.3) eye.blink = 0.15; }
    let x = eye.tx, y = eye.ty; if (at) { B.head.getWorldPosition(ev).negate().add(at); ev.applyQuaternion(B.head.getWorldQuaternion(eq).invert()); const a = Math.atan2(ev.x, ev.z); if (Math.abs(a) < 0.9) { x = a + x * 0.3; y = Math.atan2(ev.y - 0.1, Math.hypot(ev.x, ev.z)) + y * 0.3; } }
    const k = Math.min(1, dt * 28); eye.x += (clamp(x, -0.34, 0.34) - eye.x) * k; eye.y += (clamp(y, -0.22, 0.18) - eye.y) * k; GAZE[id].value.set(eye.x * 0.39, -eye.y * 0.39);
    eye.blink -= dt; const b = eye.blink < 0.15 ? Math.sin(clamp(eye.blink / 0.15, 0, 1) * Math.PI) : 0; if (eye.blink < 0) eye.blink = 1.8 + rnd() * 3.4; const w = Math.max(clamp(fig.lids - eye.y * 0.8, 0.04, 0.4), b);
    for (const m of h.meshes) { const j = m.morphTargetDictionary?.blink; if (j != null) m.morphTargetInfluences[j] = w; } };
  h.knees = () => { for (const s of ["L", "R"]) for (const m of h.meshes) { const j = m.morphTargetDictionary?.["knee_" + s]; if (j != null) m.morphTargetInfluences[j] = clamp(2 * Math.acos(Math.min(1, Math.abs(B["shin_" + s].quaternion.w))) / (110 * D), 0, 1.1); } };
  h.bones = () => { h.knees(); h.root.updateMatrixWorld(true); skel.bones.forEach((b, i) => (h.boneM[i] = (h.boneM[i] || new THREE.Matrix4()).multiplyMatrices(b.matrixWorld, skel.boneInverses[i]))); };
  const caps = new Float32Array(CAPS.length * 10), idx = CAPS.map((c) => [c[0], c[2]].map((b) => skel.bones.indexOf(B[b]))), pu = new V3(), pv = new V3();
  const FW = new Float32Array(CAPS.length * 3); h.faces = () => { CAPS.forEach((c, i) => { const e = skel.bones[idx[i][0]].matrixWorld.elements, l = Math.hypot(e[8], e[9], e[10]); for (let k = 0; k < 3; k++) FW[i * 3 + k] = e[8 + k] / l; }); return FW; }; // (which way the front of every limb looks)
  h.capsules = () => { const s = h.scale, o = h.root.position; let moved = 0; // in the hero's frame: from, along, radius, its change, 1/length², reach²
    CAPS.forEach(([, p, , q, r1, r2], i) => { const [a, b] = idx[i], k = i * 10; pu.set(...p).sub(h.restW[a]).applyMatrix4(skel.bones[a].matrixWorld).sub(o); pv.set(...q).sub(h.restW[b]).applyMatrix4(skel.bones[b].matrixWorld).sub(o).sub(pu); moved = Math.max(moved, Math.abs(caps[k] - pu.x), Math.abs(caps[k + 1] - pu.y), Math.abs(caps[k + 2] - pu.z));
      const w = h.wide[i] + 0.006, ra = (r1 + w) * s, rb = (r2 + w) * s, L = pv.lengthSq(); pu.toArray(caps, k); pv.toArray(caps, k + 3); caps[k + 6] = ra; caps[k + 7] = rb - ra; caps[k + 8] = 1 / (L + 1e-9); caps[k + 9] = (Math.sqrt(L) / 2 + Math.max(ra, rb) + 0.02) ** 2; });
    h.still = moved < 2e-4; return caps; };
  h.fit = () => { // (bake.py keeps places about y = 0.85)
    { const P = h.meshes.find((m) => m.userData.mat === "hat").geometry.attributes.position, pts = Array.from({ length: P.count }, (_, i) => new V3().fromBufferAttribute(P, i)), tip = pts.reduce((s, e) => (e.y > s.y ? e : s)), far = pts.filter((e) => Math.hypot(e.x - tip.x, e.z - tip.z) > 0.15), top = Math.max(...far.map((e) => e.distanceTo(tip))), rim = far.filter((e) => e.distanceTo(tip) > top * 0.94), box = new THREE.Box3().setFromPoints(rim), c = box.getCenter(new V3()); // the hat's brim: its middle, its axis, its reach
      if (!(c.y > 0.4)) throw new Error("hero: no brim found on the hat");
      h.brim = { c, up: tip, b: [[skel.bones.indexOf(B.head), 1]], r2: ((box.max.x - box.min.x) / 2 * h.scale * 1.03) ** 2 }; }
    // widen the capsules to what the figure wears there (its front needs none: the cloth hangs behind)
    const ex = CAPS.map(() => []), p = new V3(), a = new V3(), d = new V3(), q = new V3(), par = (b) => { while (b && !CAPS.some((c) => c[0] === b.name)) b = b.parent; return b?.name; }, own = skel.bones.map(par);
    for (const m of h.meshes) if (["suit", "silk", "armour", "limb"].includes(m.userData.mat) && !m.geometry.attributes._cloth) { const { position: P, normal: N, skinIndex: J } = m.geometry.attributes;
      for (let i = 0; i < P.count; i += 2) { const b = own[J.getX(i)]; if ((b === "spine" || b === "hips") && N.getZ(i) > 0.2) continue; p.fromBufferAttribute(P, i); p.y += 0.85; let best = 9, k = -1;
        CAPS.forEach(([c, u, , v, r1, r2], j) => { if (c !== b || j === CAPS.length - 1) return; a.set(...u); d.set(...v).sub(a); const t = clamp(q.copy(p).sub(a).dot(d) / d.lengthSq(), 0, 1), e = q.copy(a).addScaledVector(d, t).distanceTo(p) - r1 - (r2 - r1) * t; if (e < best) { best = e; k = j; } }); if (k >= 0) ex[k].push(best); } }
    // the same for the dress's panels, front and back apart, exactly: a body is not round
    h.thick = [1, -1].map((side) => { const at = CAPS.map(() => [[], []]);
      for (const m of h.meshes) if (["silk", "limb"].includes(m.userData.mat) && m.userData.lod === 0 && !m.geometry.attributes._cloth) { const { position: P, normal: N, skinIndex: J } = m.geometry.attributes;
        for (let i = 0; i < P.count; i++) { if (N.getZ(i) * side < 0.5) continue; const b = own[J.getX(i)]; p.fromBufferAttribute(P, i); p.y += 0.85; let best = 9, k = -1, f = 0;
          CAPS.forEach(([c, u, , v, r1, r2], j) => { if (c !== b || j === CAPS.length - 1) return; a.set(...u); d.set(...v).sub(a); const t = clamp(q.copy(p).sub(a).dot(d) / d.lengthSq(), 0, 1), e = q.copy(a).addScaledVector(d, t).distanceTo(p); if (e - r1 - (r2 - r1) * t < best) { best = e - r1 - (r2 - r1) * t; k = j; f = t; } }); if (k >= 0) at[k][f < 0.5 ? 0 : 1].push(a.set(...CAPS[k][1]).lerp(d.set(...CAPS[k][3]), f).distanceTo(p)); } }
      const top = (e, r) => (e.length > 5 ? e.sort((x, y) => x - y)[Math.floor(e.length * 0.75)] : r), T = CAPS.map((c, k) => [top(at[k][0], c[4]), top(at[k][1], c[5])]), th = CAPS.findIndex((c) => c[0] === "thigh_L"); T[T.length - 1] = [T[th][0], T[th][0]]; return T; });
    h.wide = ex.map((e, k) => (e.length ? clamp(e.sort((x, y) => x - y)[Math.floor(e.length * 0.995)] + 0.006, 0, CAPS[k][0] === "spine" || CAPS[k][0] === "hips" ? 0.03 : CAPS[k][1][1] > 1.27 ? 0.022 : 0.06) : 0));
  };
  /** A hand: g = 0 flat, 0.2 at rest (each finger a little more bent than the one before), 1 a closed fist, thumb across. */
  h.hand = (s, g, spread = 0) => {
    const sx = s === "L" ? 1 : -1, q = clamp((g - 0.2) / 0.8, 0, 1), E = (x, z) => new Q4().setFromEuler(new THREE.Euler(x, 0, -z * sx, "ZYX")), mix = (a, b) => (g < 0.2 ? a * g * 5 : a + (b - a) * q), at = (b) => h.restW[skel.bones.indexOf(B[b])], dir = (a, b) => at(b).clone().sub(at(a)).normalize();
    ["index", "middle", "ring", "pinky"].forEach((f, k) => { const d = dir(`${f}_1_${s}`, `${f}_2_${s}`), fan = Math.atan2(d.z, -d.y); /* (at rest they stand a little apart; closing, they come together) */
      B[`${f}_1_${s}`].quaternion.copy(E(fan * mix(0.35, 1) + spread * (k - 1.5) * 0.17, mix(0.16 + 0.07 * k, 1.42))); B[`${f}_2_${s}`].quaternion.copy(E(mix(0, [0.42, 0.12, -0.10, -0.35][k]), mix(0.30 + 0.06 * k, 1.62))); });
    const d = dir("thumb_1_" + s, "thumb_2_" + s), turn = ([x, y, z], [u, v, w]) => { const a = new Q4().setFromUnitVectors(d, new V3(x * sx, y, z).normalize()), b = new Q4().setFromUnitVectors(d, new V3(u * sx, v, w).normalize().applyQuaternion(a.clone().invert())); return [a, b]; };
    const T = h.thumb || THUMB, r = turn(...T[0]), c = turn(...T[1]), o = new Q4(); [1, 2].forEach((n, i) => (g < 0.2 ? o.identity().slerp(r[i], g * 5) : o.copy(r[i]).slerp(c[i], q), B[`thumb_${n}_${s}`].quaternion.copy(o)));
    for (const m of h.meshes) { const j = m.morphTargetDictionary?.["curl_" + s]; if (j != null) m.morphTargetInfluences[j] = mix(0.22, 1); }
  };
  h.setPose = (name, k = 1) => { // static: the mixer rests; k: the way there from standing
    const P = POSES[name]; c.mixer.stopAllAction(); skel.bones.forEach((b, i) => { b.quaternion.identity(); b.position.copy(h.rest[i]); }); h.root.position.y = 0; h.root.updateMatrixWorld(true);
    const rootQ = h.root.getWorldQuaternion(new Q4());
    for (const [b, ax, deg] of P.t) { const o = B[b], pw = o.parent.getWorldQuaternion(new Q4()), w = o.getWorldQuaternion(new Q4()), r = new Q4().setFromAxisAngle(new V3(...ax).applyQuaternion(rootQ), deg * D * k); o.quaternion.copy(pw.invert().multiply(r).multiply(w)); o.updateMatrixWorld(true); }
    ["L", "R"].forEach((s, i) => h.hand(s, P.fist?.[i] ?? 0.2, P.spread?.[i] || 0));
    h.root.updateMatrixWorld(true); h.ground((P.up || 0) * k); h.pose = name; h.lee = P.lee ?? 0.45; for (const k of ["front", "rear"]) h[k] = P[k] && new V3(...P[k]).applyQuaternion(rootQ);
  };
  h.ground = (up = 0) => { // stand on the lowest shoe (or hand, or knee)
    h.bones(); let lo = 9; const q = new V3(); for (const m of h.meshes) { if (m.userData.mat === "cape" || m.userData.mat === "silk" || m.userData.mat === "hat") continue; const p = m.geometry.attributes.position, J = m.geometry.attributes.skinIndex, W = m.geometry.attributes.skinWeight; for (let i = 0; i < p.count; i += 3) { let y = 0; for (let j = 0; j < 4; j++) { const w = W.getComponent(i, j); if (w) y += w * q.fromBufferAttribute(p, i).applyMatrix4(h.boneM[J.getComponent(i, j)]).y; } lo = Math.min(lo, y); } }
    h.root.position.y += up - lo; h.root.updateMatrixWorld(true);
  };
  h.root.updateMatrixWorld(true); h.restW = skel.boneInverses.map((_, i) => { let v = h.rest[i].clone(), b = skel.bones[i].parent; while (b?.isBone) { v.add(h.rest[skel.bones.indexOf(b)]); b = b.parent; } return v; });
  h.fit();
  h.cloth = (scene, chain, R) => { for (const m of h.sheet || []) { const cl = new Cloth(h, m, m.userData.mat === "cape" ? 0 : 0.005); cl.first = m.name.startsWith("panel_F"); m.visible = false; scene.add(cl.mesh); h.cloths.push(cl); if (chain && m.userData.mat === "cape") flagTwin(cl.mesh, chain, R, h.cut); if (m.name.startsWith("panel_B")) h.back = cl; if (m.userData.mat === "cape") cl.under = h.back; } };
  h.lee = 0.45; h.wet = 0; h.gust = 0.35; h.puffs = []; const last = new V3(), rel = new V3(), vel = new V3(), vel0 = new V3(); let had = false;
  /** A push of air from outside: {at (world), v (m/s at its heart), r (m), T (s)}; vel: a passing vehicle's way as a unit vector (`at` drives along it at v; push: its slipstream, m/s), else it blows outward (a landing). */
  h.puff = (p) => h.puffs.push({ t: 0, k: 1, T: 0.5, r: 1.5, ...p });
  /** wind: the air's own (m/s); the hero's own speed is taken off here (h.posing: he is being put somewhere, not moving). */
  h.update = (dt, wind) => {
    if (!h.pose) for (const s of ["L", "R"]) h.hand(s, 0.3); // (the shared clips were made for flat mitten hands)
    if (c.dress) c.hang(dt); h.bones(); WET.value = h.wet; const cs = h.capsules(); vel.copy(h.root.position).sub(last).divideScalar(Math.max(dt, 1e-3)); last.copy(h.root.position); const calm = !had || h.posing; if (calm) vel.set(0, 0, 0); had = true; h.wind = wind;
    const kick = _k.copy(vel).sub(vel0).clampLength(0, 7).multiplyScalar(0.55); kick.y *= 0.25; if (calm) kick.set(0, 0, 0); vel0.copy(vel); rel.copy(wind).sub(vel); rel.y *= 0.3; rel.clampLength(0, 26); // (a cape thrown straight up over the head reads badly)
    for (const p of h.puffs) { p.t += dt; p.k = Math.max(0, 1 - p.t / p.T); if (p.vel) p.at.addScaledVector(p.vel, p.v * dt); } h.puffs = h.puffs.filter((p) => p.k > 0);
    for (const cl of h.cloths) { cl.wind.copy(rel).multiplyScalar(cl === h.cloths[h.cloths.length - 1] ? 1 : h.lee); if (!cl.cape) cl.wind.y *= 0.3; if (h.front && cl.first) cl.wind.add(h.front); if (h.rear && cl === h.back) cl.wind.add(h.rear); /* (the panels are fastened lower and lie in the body's lee; the cape is last) */ (cl.kick ||= new V3()).add(kick); cl.update(dt, cs, h.still && rel.lengthSq() < 0.1 && !h.puffs.length && kick.lengthSq() < 1e-3); }
  };
  h.dispose = () => { for (const cl of h.cloths) { cl.mesh.removeFromParent(); cl.geo.dispose(); cl.mesh.children.forEach((t) => t.material.dispose()); } for (const m of [...h.meshes, h.wig]) m?.material.dispose(); h.cloths.length = 0; h.root.removeFromParent(); c.dispose(); }; // (the GLB's own geometry stays for the next one)
  return h;
}
