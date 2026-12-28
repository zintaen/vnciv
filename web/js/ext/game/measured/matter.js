// The measured streets' materials by class: what a front, a part or a sign of the file is made of (`mat`, `age`, `tile`:
// docs/DATA_CONTRACTS.md), its scan (CC0, tools/street_textures.py --matter: colour, relief and roughness in two texture
// arrays), and how it ages: runs, damp, washed-out paint, dirt at the foot, all from the house's own seed, never a pattern
// that two houses share. WebGPU runs no patched shader: plain colours there.
import { onKtxRendererChange } from "../world/ktx2.js";
import { DataArrayTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, Vector3, Vector4 } from "../../../vendor/three/three.module.js";
import { assetURL } from "../assets.js";

/** The arrays' layers (tools/street_textures.py MATTER, the same order). */
const LAYERS = ["render", "old", "peel", "concrete", "ceramic", "granite", "brick", "washed", "corrugated", "shutter", "sheet", "wood", "canvas"], P = 512;
/** The classes as data (web/data/game/measured/classes.json: values with their units and ranges, ids that stay): set before a street is built. */
export const KIT = { materials: {}, ages: {}, signs: {}, glow: {} };
export function setClasses(doc) { Object.assign(KIT, doc); for (const c of Object.values(KIT.materials)) { U.uMa.value[c.code].set(LAYERS.indexOf(c.scan), c.tile, c.rough, c.relief); U.uMb.value[c.code].set(c.colour, c.metal, c.weather); } }
/** `mat` of the file → its class (render by its age). */
const ALIAS = { panel: "alu", timber: "wood", plastic: "film", old: "render-worn", render: "render" }, CELL = { 22: [0.075, 0.127], 23: [0.46, 0.46], 4: [0.23, 0.0875] }; // (m of one tile or brick of the scan)
export const codeOf = (id) => KIT.materials[id]?.code;
export const matOf = (q, or = "render") => { const n = ALIAS[q.mat || or] || q.mat || or; return codeOf((n === "render" && { peeling: "render-peeling", flaking: "render-peeling", worn: "render-worn" }[q.age]) || n) ?? 14; };
/** The meshes of `m` wear what q says from here on: its own seed, age and tile size. → its class */
export function dress(m, q, seed, or) {
  const k = matOf(q, or), age = KIT.ages[q.age] ?? 0.25 + (((seed * 7919) % 97) / 97) * 0.3, c = CELL[k], t = q.tile && c ? q.tile.map((v, i) => Math.max(1, Math.min(255, Math.round((v / c[i]) * 32)))) : [0, 0], look = [((seed * 53) % 251) + 2, Math.round(age * 255), ...t];
  for (const g of Object.values(m)) if (g.i) g.look = look;
  return k;
}

/** Draws one part or sign that has an age of its own (its house's wear is not its own), then the meshes wear the house's again. */
export function apart(m, q, seed, draw) { const was = Object.values(m).map((g) => g.look), age = q.age || "new"; dress(m, { ...q, age }, seed); draw(); Object.values(m).forEach((g, i) => { g.look = was[i]; }); }

const array = (srgb, v) => { const n = LAYERS.length, t = new DataArrayTexture(new Uint8Array(4 * n).fill(v), 1, 1, n); if (srgb) t.colorSpace = SRGBColorSpace; t.wrapS = t.wrapT = RepeatWrapping; t.needsUpdate = true; return t; };
const U = { mCol: { value: array(true, 188) }, mNrm: { value: array(false, 128) }, mNoi: { value: null }, uMa: { value: Array.from({ length: 32 }, () => new Vector4(0, 1, 0.7, 0)) }, uMb: { value: Array.from({ length: 32 }, () => new Vector3()) } };
export const NIGHT = { value: 0 }, FOOT = { value: 0 }; // (how far the signs are on; the height of the street, m)
let asked = null;
// (a new renderer: the pictures were given away to the old one's GPU, so they are loaded again; without it every wall of the street came out nearly black the second time down)
onKtxRendererChange(() => { if (!asked) return; asked = null; for (const [u, srgb, v] of [["mCol", true, 188], ["mNrm", false, 128]]) { U[u].value.dispose(); U[u].value = array(srgb, v); } });
/** Loads the scans once (1.2 MB); until then the plain colours show. */
export function loadMatter(aniso) {
  if (asked || !globalThis.document) return asked;
  if (!U.mNoi.value) { const t = U.mNoi.value = new DataTexture(noise(), NP, NP); t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; }
  const pixels = async (name) => { const c = document.createElement("canvas"); c.width = c.height = P; const x = c.getContext("2d", { willReadFrequently: true }), im = new Image(); im.crossOrigin = "anonymous"; im.src = assetURL(`tex/street_m_${name}.webp`); await im.decode(); x.translate(0, P); x.scale(1, -1); x.drawImage(im, 0, 0); return x.getImageData(0, 0, P, P).data; };
  return (asked = Promise.all([["mCol", "c", true], ["mNrm", "n", false]].map(async ([u, k, srgb]) => {
    const all = new Uint8Array(4 * P * P * LAYERS.length); let i = 0;
    for (const n of LAYERS) all.set(await pixels(`${n}_${k}`), 4 * P * P * i++); // (one after the other: no long pause)
    const t = new DataArrayTexture(all, P, P, LAYERS.length); if (srgb) t.colorSpace = SRGBColorSpace;
    t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.onUpdate = () => { t.image.data = null; t.onUpdate = null; }; t.needsUpdate = true; U[u].value.dispose(); U[u].value = t;
  })).catch((e) => { asked = null; console.warn("street materials:", e); }));
}

const HEAD = "varying vec4 vLook; uniform sampler2DArray mCol; uniform sampler2DArray mNrm; uniform vec4 uMa[32]; uniform vec3 uMb[32]; uniform float uNight; uniform float uFoot; uniform sampler2D mNoi; float mPx;\nfloat mFbm(vec2 p) { return textureLod(mNoi, p / 32.0, mPx).r; }\nfloat mN2(vec2 p) { return textureLod(mNoi, p / 32.0, mPx).g; }\nvoid main() {";
/** The ageing's noise, reckoned once into a picture that repeats after 32 cells (a pixel read it anew ten times over): red three layers of it, green one. */
const CELLS = 32, NP = 512;
export function noise() {
  const h = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); }, n2 = (x, y, m) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), at = (a, b) => h(((a % m) + m) % m, ((b % m) + m) % m); return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v; };
  const d = new Uint8Array(4 * NP * NP); for (let j = 0, k = 0; j < NP; j++) for (let i = 0; i < NP; i++, k += 4) { const x = (i + 0.5) * CELLS / NP, y = (j + 0.5) * CELLS / NP, a = n2(x, y, CELLS); d[k] = 255 * (a * 0.55 + n2(x * 2 + 3.1, y * 2 + 3.1, CELLS * 2) * 0.3 + n2(x * 4 + 7.7, y * 4 + 7.7, CELLS * 4) * 0.15); d[k + 1] = 255 * a; d[k + 3] = 255; } return d;
}
const COLOR = `
int mK = clamp(int(vSurf + 0.5), 0, 31); vec4 mA = uMa[mK]; vec3 mB = uMb[mK], mN = normalize(vLmN); bool mUp = abs(mN.y) > 0.7;
vec2 mH = mUp ? vec2(0.0, 1.0) : normalize(mN.xz + 1e-5); vec3 mT = vec3(mH.y, 0.0, -mH.x), mV = mUp ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
float mSeed = vLook.x * 255.0, mAge = vLook.y; vec2 mQ = vec2(dot(mT, vLmP), mUp ? -vLmP.z : vLmP.y);
mPx = max(0.0, log2(max(fwidth(mQ.x), fwidth(mQ.y)) * 16.0 + 1e-6));
vec2 mU = mQ / (mA.y * mix(vec2(1.0), vLook.zw * 7.97, step(0.001, vLook.z))) + mSeed * vec2(0.37, 0.21), mW = mat2(0.8, -0.6, 0.6, 0.8) * mQ / 6.5 + mSeed * 0.13;
{ float big = dot(texture(mCol, vec3(mW, 1.0)).rgb, vec3(0.3333)) * 2.0;
  diffuseColor.rgb *= mix(vec3(1.0), texture(mCol, vec3(mU, mA.x), -0.4).rgb * 2.0, mB.x) * mix(1.0, big, mB.z * (0.15 + 0.5 * mAge));
  float a = mAge * mB.z;
  if (!mUp && a > 0.04) { float x = mQ.x + 0.4 * mFbm(mQ * 0.55 + mSeed), zone = smoothstep(0.46, 0.7, mFbm(vec2(x * 0.37 + mSeed * 3.1, mQ.y * 0.09)));
    float run = smoothstep(0.5, 0.82, 0.6 * mN2(vec2(x * 3.7, mQ.y * 0.15 + mSeed)) + 0.4 * mN2(vec2(x * 13.0, mQ.y * 0.33))), wash = smoothstep(0.42, 0.72, mFbm(mQ * 0.31 + mSeed * 1.7)), damp = smoothstep(0.52, 0.8, mFbm(mQ * vec2(0.8, 0.55) + mSeed * 0.9));
    float l = dot(diffuseColor.rgb, vec3(0.21, 0.72, 0.07)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(l * 1.3) * vec3(1.05, 0.98, 0.84), 0.62 * a * wash);
    diffuseColor.rgb *= (1.0 - 0.45 * a * zone * run) * mix(vec3(1.0), vec3(0.68, 0.66, 0.6), 0.75 * a * damp);
    diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.55, 0.52, 0.47), vec3(1.0), smoothstep(0.0, 0.5, mQ.y - uFoot - 0.22 - 0.5 * mFbm(vec2(mQ.x * 1.7, 3.0)))), min(1.0, 0.5 + a)); } }
{ float a = smoothstep(0.42, 0.95, mAge * mB.z);
  if (a > 0.02 && !mUp) { float w = 0.42 * mFbm(mQ * 0.6 + mSeed * 2.3) + 0.26 * mFbm(mQ * vec2(3.4, 1.9) + mSeed) + 0.32 * mFbm(mQ * vec2(12.0, 8.0) + mSeed), hi = 0.655 - 0.15 * a, off = smoothstep(hi, hi + 0.012, w), rim = off * (1.0 - smoothstep(hi + 0.012, hi + 0.05, w)); // (0.3 to 2 m: where the paint came off, an older coat, bare render in its middle; a shadow along its edge)
  float l = dot(diffuseColor.rgb, vec3(0.21, 0.72, 0.07)); vec3 bare = mix(vec3(l * 1.25 + 0.03) * vec3(1.05, 0.99, 0.86), vec3(0.27, 0.245, 0.21) * (0.6 + l), smoothstep(hi + 0.05, hi + 0.09, w)); diffuseColor.rgb = mix(diffuseColor.rgb, bare, off * 0.85) * (1.0 - 0.45 * rim); }
  float l = dot(diffuseColor.rgb, vec3(0.21, 0.72, 0.07)); vec2 g = mQ / vec2(2.3, 1.7) + mSeed, c = floor(g), e = fract(g); float h = lmH(c), box = step(0.8, h) * step(0.12, e.x) * step(e.x, 0.3 + 0.6 * lmH(c + 3.0)) * step(0.15, e.y) * step(e.y, 0.4 + 0.5 * lmH(c + 7.0)); if (!mUp) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(l) * (0.75 + 0.6 * lmH(c + 11.0)), 0.4 * box * min(1.0, mAge * mB.z * 1.6)); } // (a repair, painted over in another tone)
float mDash = 0.0;
if (mK == 31) { vec2 g = mQ / 0.016, f = fract(g) - 0.5; float w = max(fwidth(g.x), fwidth(g.y)); diffuseColor.rgb *= mix(1.0 - 0.6 * smoothstep(0.32, 0.24, length(f)), 0.85, clamp(w * 1.4, 0.0, 1.0)); // (a punched sheet; rows of lamps behind it)
  vec2 d = mQ / vec2(0.05, 0.06), c = floor(d); float on = step(0.66, 0.6 * lmH(c) + 0.55 * mN2(d * vec2(0.12, 0.2))) * smoothstep(0.42, 0.2, length((fract(d) - 0.5) * vec2(0.8, 1.6))); mDash = mix(on, 0.08, clamp(max(fwidth(d.x), fwidth(d.y)) * 1.6 - 0.6, 0.0, 1.0)); }`;
const NORMAL = `
{ vec3 n1 = texture(mNrm, vec3(mU, mA.x), -0.4).rgb, n2 = texture(mNrm, vec3(mW * 1.7, 1.0)).rgb; vec2 b = (n1.xy * 2.0 - 1.0) * mA.w + (n2.xy * 2.0 - 1.0) * 0.5 * mB.z;
  if (mK == 28 || mK == 27) b += (mK == 28 ? 0.09 : 0.16) * vec2(mN2(mQ * vec2(1.1, 3.7) + mSeed) - 0.5, mN2(mQ * vec2(3.1, 1.3) - mSeed) - 0.5); // (creases of a stretched print, folds of cloth: no scan has them)
  normal = normalize((viewMatrix * vec4(normalize(mN + mT * b.x + mV * b.y), 0.0)).xyz);
#ifdef STANDARD
  roughnessFactor = clamp(mA.z * (0.45 + 1.1 * n1.b) + 0.25 * mAge * mB.z, 0.05, 1.0); metalnessFactor = mB.y;
#endif
}`;
/** Puts the classes into the shader s of an lmMaterial (lmdraw.js; its own detail atlas is not read then). */
export function matter(s) {
  Object.assign(s.uniforms, U, { uNight: NIGHT, uFoot: FOOT });
  const f = (a, b) => { if (!s.fragmentShader.includes(a)) console.warn("street material: lmdraw.js changed:", a.slice(0, 40)); s.fragmentShader = s.fragmentShader.replace(a, b); };
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 look; varying vec4 vLook;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLook = look;");
  f("void main() {", HEAD); f("bool lmT = lmOn > 0.5 && lmS >= 1;", "const bool lmT = false;"); f("if (lmS == 1 || lmS == 4 || lmS == 5 || lmS == 14) {", `${COLOR}\nif (false) {`);
  if (s.shaderID === "standard" || s.shaderID === "physical") f("roughnessFactor = clamp(lmRough[lmS] * (0.4 + 1.2 * lmR), 0.04, 1.0); metalnessFactor = lmMetal[lmS];\n#endif", `#endif${NORMAL}`); // (the clean tier's Lambert twin has neither)
  f("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.9, 1.9, 2.0) * mDash * uNight; if (mK == 31) diffuseColor.rgb *= 1.0 - 0.9 * uNight; // (a sheet of holes: it throws little back beside its own lamps)");
  f("#include <lights_fragment_end>", "#include <lights_fragment_end>\nif (mK == 27 && mN.y < 0.3) reflectedLight.directDiffuse += diffuseColor.rgb * 0.2 * uDay;"); // (the sun through a parasol, an awning)
}
