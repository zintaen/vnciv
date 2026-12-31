// Landmarks in three.js (landmarks.json rows; landmarks.js shapes them): a row's kit model (tools/blender/vnkit_lm.py)
// or its parametric form as a Mesh with its own material, so a crossfade can set its opacity; at night the model's
// kit.json `night` (landmarks.js nightSpec) lights it without shadow-casting lights: a floodlight and lit windows are
// emissive terms in its material, and accent anchors share a small pool of point lights near the eye (none in the
// clean look). The scene's diorama (world.js) and the country layer (stream.js) both draw with it.
import { BufferAttribute, BufferGeometry, DoubleSide, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, MeshStandardMaterial, PointLight, Quaternion, SRGBColorSpace, TextureLoader, Vector3 } from "../../vendor/three/three.module.js";
import { shapes, nightSpec } from "./landmarks.js";
import { ktxOK, loadKTX2, releaseTexCpu, disposeTexCpu, onKtxRendererChange } from "./world/ktx2.js";
import { NIGHT, RAINU, WORLD_PBR } from "./world/materials.js";
import { SKYU } from "./look/sky.js";
import { packOf, getAsset, assetInfo, assetURL, loadPack, lodPatch, kitInfo, LODU, RMU, perMesh, rmBind } from "./assets.js";
import { preserveGm } from "./detail/mask.js";
import { SHADE, original, track } from "./look/shade.js";
import { isSoftwareGpu, rendererName } from "./look/tier.js";

/** Night 0..1, set by world.setDay from the day–night clock: every landmark material and the accent lights read it. */
export const LM_NIGHT = { value: 0 };
/** Calibration: floodlight strength (× the surface colour), accent pool size, candela, reach (m), eye range (m). */
// floodlit from the ground: brightest low, fading up the walls, next to nothing on what faces up (seen from the air a roof
// lit as its walls read as a model without light)
const FLOOD = "float lmFl(float h, float up) { return (0.12 + exp(-3.2 * h)) * (1.0 - 0.9 * smoothstep(0.2, 0.7, up)); }\n";
export const NIGHT_LM = { flood: 0.8, lights: 3, cd: 40, reach: 45, range: 400 };

// --- surface detail: one code table (tools/blender/vnkit_lm.py SURF; the lma packs' vertex alpha, assets.js "surf") --
// 0 plain, 1 plaster, 2 clay tiles, 3 yin-yang tiles, 4 brick, 5 stone, 6 wood, 7 paving, 8 moss, 9 metal, 10 glass,
// 11 lacquer, 12 gilt, 13 slate / zinc, 14 trim, 15 grass; the street scene's own surfaces (SURF: no landmark wears
// them) 16 asphalt, 17 soil, 18 roof tiles (ngói tây), 19 tôn sheet, 20 stone slabs. Class k > 0 lays tile k - 1 of the
// detail atlas (web/assets/game/tex/lm_detail_{albedo,normal}.{ktx2,webp}, tools/lm_textures.py: 4 columns × 5 rows;
// plaster, paving, grass and 16–20 are CC0 photo scans, the rest procedural; the normal map's B is the roughness
// variation) world-space triplanar, LM_TILE[k] metres a tile, with the class's roughness / metalness; porous
// classes (plaster, brick, stone, trim) also get rain stains and a darker damp foot (procedural, world space).
// The WebGL path only: gpu.js leaves an unhinted material as it is, so the WebGPU path draws the plain vertex colours.
export const LM_TILE = [1, 1.5, 1.6, 1.6, 1.0, 2.4, 1.5, 1.6, 3.0, 2.0, 3.0, 1.5, 1.0, 2.0, 2.0, 3.0, 4.0, 3.0, 2.6, 2.0, 2.0]; // (lm_textures.py TILE_M)
const LM_ROUGH = [0.85, 0.88, 0.7, 0.72, 0.9, 0.85, 0.75, 0.88, 0.95, 0.4, 0.08, 0.3, 0.3, 0.55, 0.8, 0.95, 0.9, 0.95, 0.7, 0.4, 0.8];
const LM_METAL = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.35, 0, 0, 0.5, 0.15, 0, 0, 0, 0, 0, 0.5, 0];
/** The street scene's surface classes (the codes above). */
export const SURF = { plaster: 1, tiles: 2, paving: 7, grass: 15, asphalt: 16, soil: 17, rooftile: 18, ton: 19, slab: 20 };
const TEX = { lmAlb: { value: null }, lmNrm: { value: null }, lmOn: { value: 0 } }; // shared by every landmark and street material
let texP = null, texSeq = 0;
onKtxRendererChange(() => {
  texSeq++;
  texP = null;
  disposeTexCpu(TEX.lmAlb.value); disposeTexCpu(TEX.lmNrm.value);
  TEX.lmAlb.value = TEX.lmNrm.value = null;
  TEX.lmOn.value = 0;
});
/** The atlas (lazy: the scene asks for it after its first frame, world.js; until then the materials draw their plain
 *  colours, lmOn 0). Only in the look's real tier: the clean one (weak GPUs, software renderers) draws the small
 *  detail maps instead and skips the download, the transcode and the upload (CI's software GL: the 2048 × 2560 atlas
 *  slowed every 3D check). */
export function loadDetail(real = true) {
  if (texP || !globalThis.document || !real) return texP;
  const seq = texSeq;
  const ld = new TextureLoader(), ktx = ktxOK(); // (KTX2 where the transcoder may run: world/ktx2.js; rows stored as flipY reads the WebP)
  const webp = (k) => ld.loadAsync(assetURL(`tex/lm_detail_${k}.webp`)).then((t) => { if (k === "albedo") t.colorSpace = SRGBColorSpace; return t; });
  texP = Promise.all(["albedo", "normal"].map((k) => (ktx ? loadKTX2(assetURL(`tex/lm_detail_${k}.ktx2`), { priority: 2 }).catch(() => webp(k)) : webp(k)))).then(([a, n]) => {
    if (texSeq !== seq) { disposeTexCpu(a); disposeTexCpu(n); return; }
    a.anisotropy = n.anisotropy = 8;
    // on the GPU: the CPU copy goes (2 × 7 MB of transcoded mip levels, or the decoded WebP twins)
    for (const t of [a, n]) { t.userData = { ...t.userData, shared: true }; releaseTexCpu(t, true); }
    TEX.lmAlb.value = a; TEX.lmNrm.value = n; TEX.lmOn.value = 1;
  }).catch((e) => console.warn("game: landmark textures", e));
  return texP;
}
const DETAIL_V = ["#include <common>\nattribute float surf;\nvarying float vSurf;\nvarying vec3 vLmP;\nvarying vec3 vLmN;",
  `#include <project_vertex>
vSurf = surf;
#ifdef USE_BATCHING
{ mat4 lmM = modelMatrix * batchingMatrix; vLmP = (lmM * vec4(transformed, 1.0)).xyz; vLmN = normalize(mat3(lmM) * objectNormal); }
#elif defined(USE_INSTANCING)
{ mat4 lmM = modelMatrix * instanceMatrix; vLmP = (lmM * vec4(transformed, 1.0)).xyz; vLmN = normalize(mat3(lmM) * objectNormal); }
#else
vLmP = (modelMatrix * vec4(transformed, 1.0)).xyz; vLmN = normalize(mat3(modelMatrix) * objectNormal);
#endif`];
const DETAIL_F = `uniform sampler2D lmAlb; uniform sampler2D lmNrm; uniform float lmOn; uniform float lmTile[21]; uniform float lmRough[21]; uniform float lmMetal[21];
varying float vSurf; varying vec3 vLmP; varying vec3 vLmN;
vec3 lmTex(sampler2D t, vec2 p, float k) { vec2 sc = vec2(0.25, 0.2); return textureGrad(t, (vec2(mod(k, 4.0), floor(k / 4.0)) + clamp(fract(p), 0.002, 0.998)) * sc, dFdx(p) * sc, dFdy(p) * sc).rgb; } // (4 columns × 5 rows)
float lmH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lmN2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lmH(i), lmH(i + vec2(1.0, 0.0)), f.x), mix(lmH(i + vec2(0.0, 1.0)), lmH(i + vec2(1.0, 1.0)), f.x), f.y); }
float lmFbm(vec2 p) { return lmN2(p) * 0.55 + lmN2(p * 2.07 + 3.1) * 0.3 + lmN2(p * 4.3 + 7.7) * 0.15; }`;
const DETAIL_COLOR = `#include <color_fragment>
int lmS = clamp(int(vSurf + 0.5), 0, 20); bool lmT = lmOn > 0.5 && lmS >= 1; float lmR = 0.5;
vec3 lmW = pow(abs(normalize(vLmN)), vec3(4.0)); lmW /= lmW.x + lmW.y + lmW.z;
vec3 lmP = vLmP / lmTile[lmS]; float lmK = float(lmS - 1);
if (lmT) diffuseColor.rgb *= (lmTex(lmAlb, lmP.zy, lmK) * lmW.x + lmTex(lmAlb, lmP.xz, lmK) * lmW.y + lmTex(lmAlb, lmP.xy, lmK) * lmW.z) / 0.925;
if (lmS == 1 || lmS == 4 || lmS == 5 || lmS == 14) { // weathering: rain stains under ledges, a darker damp foot
  vec3 n = normalize(vLmN); vec2 nh = length(n.xz) > 1e-3 ? normalize(n.xz) : vec2(0.0, 1.0);
  float u = dot(vLmP, vec3(-nh.y, 0.0, nh.x));
  float k = 0.95 + 0.08 * lmFbm(vec2(u * 0.35, vLmP.y * 0.12)) - 0.1 * smoothstep(0.55, 0.85, lmFbm(vec2(u * 1.3, vLmP.y * 0.08)));
  diffuseColor.rgb *= k * mix(0.8, 1.0, smoothstep(0.3, 1.6, vLmH));
}`;
const DETAIL_N = `#include <normal_fragment_maps>
if (lmT) {
  vec3 nx = lmTex(lmNrm, lmP.zy, lmK), ny = lmTex(lmNrm, lmP.xz, lmK), nz = lmTex(lmNrm, lmP.xy, lmK);
  lmR = nx.b * lmW.x + ny.b * lmW.y + nz.b * lmW.z;
  nx.xy = nx.xy * 2.0 - 1.0; ny.xy = ny.xy * 2.0 - 1.0; nz.xy = nz.xy * 2.0 - 1.0;
  vec3 nW = normalize(normalize(vLmN) + 0.8 * (lmW.x * vec3(0.0, nx.y, nx.x) + lmW.y * vec3(ny.x, 0.0, ny.y) + lmW.z * vec3(nz.x, nz.y, 0.0)));
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}
#ifdef STANDARD
roughnessFactor = clamp(lmRough[lmS] * (0.4 + 1.2 * lmR), 0.04, 1.0); metalnessFactor = lmMetal[lmS];
#endif
`; // (the look's clean tier wears a Lambert twin: no roughness there, look/shade.js)

/**
 * The landmark material: vertex colours (baked AO) and, with spec.flood (linear rgb) and/or spec.windows (the kit's dark
 * blue glass, as world.js lights it), their emission at night (top = the model's height, m). surf: the geometry has
 * the "surf" attribute (a kit model of an lma pack): a MeshStandardMaterial with the surface detail above; else Lambert.
 */
export function lmMaterial(spec = nightSpec(null), top = 20, o = {}, surf = false) {
  const night = !!(spec.flood || spec.windows);
  const m = surf ? new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, ...o }) : new MeshLambertMaterial({ vertexColors: true, ...o });
  if (!night && !surf) return m;
  const f = spec.flood || [0, 0, 0], u = { uLmN: LM_NIGHT, uLmF: { value: new Vector3(f[0], f[1], f[2]).multiplyScalar(NIGHT_LM.flood) }, uLmTop: { value: Math.max(1, top) }, uLmW: { value: +(spec.windows || 0) }, uLmBatch: { value: m.userData?.uLmBatch || m.userData?.lmBatch || null }, uLodRest: LODU.uLodRest };
  const prevRender = m.onBeforeRender;
  m.onBeforeRender = function (...a) {
    const bt = this.userData?.uLmBatch ?? this.userData?.lmBatch;
    if (bt !== undefined) u.uLmBatch.value = bt;
    prevRender?.apply(this, a);
  };
  m.onBeforeCompile = (s) => {
    if (s.batching) s.fragmentShader = `#define USE_BATCHING\n${s.fragmentShader}`; // (three defines it for the vertex shader only: every landmark of the batch took the material's white light instead of its own)
    const bt = m.userData?.uLmBatch ?? m.userData?.lmBatch;
    if (bt) u.uLmBatch.value = bt;
    Object.assign(s.uniforms, u);
    const hasLodRest = s.vertexShader.includes("uLodRest");
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>
varying float vLmH;
#ifdef USE_BATCHING
uniform highp sampler2D uLmBatch;
uniform float uLmTop;
uniform float uLmW;
uniform vec3 uLmF;
${hasLodRest ? "" : "uniform float uLodRest;\n"}varying vec3 vLmF;
varying float vLmTop;
varying float vLmW;
varying float vLmFade;
varying float vLmLodT;
#endif`).replace("#include <begin_vertex>", `#include <begin_vertex>
vLmH = position.y;
#ifdef USE_BATCHING
{
  int bIdx = int(getIndirectIndex(gl_DrawID));
  ivec2 bSz = textureSize(uLmBatch, 0);
  if (bSz.x > 1) {
    int bx = (bIdx & 511) * 8, by = bIdx >> 9;
    vLmF = texelFetch(uLmBatch, ivec2(bx, by), 0).rgb;
    vLmTop = max(1.0, texelFetch(uLmBatch, ivec2(bx + 1, by), 0).x);
    vLmW = texelFetch(uLmBatch, ivec2(bx + 2, by), 0).x;
    vec4 bLod = texelFetch(uLmBatch, ivec2(bx + 3, by), 0);
    vLmFade = texelFetch(uLmBatch, ivec2(bx + 4, by), 0).x;
    bool pv = bLod.y < -1.5 || bLod.w < -1.5;
    vec4 lf = abs(bLod);
    vec3 lo = (modelMatrix * batchingMatrix * vec4(pv ? transformed : vec3(0.0), 1.0)).xyz;
    float d = distance(cameraPosition, lo);
    float fi = lf.y > 1.5 ? clamp((d - lf.x) / (lf.y - lf.x), 0.0, 1.0) : 1.0;
    float fo = lf.w > 1.5 ? clamp((d - lf.z) / (lf.w - lf.z), 0.0, 1.0) : 0.0;
    fi = mix(fi, step(0.5, fi), uLodRest); fo = mix(fo, step(0.5, fo), uLodRest);
    vLmLodT = fo > 0.0 ? -fo : fi;
  } else {
    vLmF = uLmF; vLmTop = uLmTop; vLmW = uLmW; vLmFade = 1.0; vLmLodT = 1.0;
  }
}
#endif`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
varying float vLmH;
uniform float uLmN;
uniform float uLmTop;
uniform float uLmW;
uniform vec3 uLmF;
#ifdef USE_BATCHING
varying vec3 vLmF;
varying float vLmTop;
varying float vLmW;
varying float vLmFade;
varying float vLmLodT;
#endif`).replace("void main() {", `${FLOOD}void main() {
#ifdef USE_BATCHING
{
  vec2 lp = mod(floor(gl_FragCoord.xy), 4.0);
  float g = ((mod(lp.x + lp.y * 2.0, 4.0) * 4.0 + mod(lp.y, 2.0) * 2.0 + mod(lp.x, 2.0)) + 0.5) / 16.0;
  if (vLmFade < 1.0 - g) discard;
  if (vLmLodT < 0.0 ? -vLmLodT >= 1.0 - g : vLmLodT < 1.0 - g) discard;
}
#endif`);
    if (night) s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
{
#ifdef USE_BATCHING
  float lh = clamp(vLmH / vLmTop, 0.0, 1.0);
  totalEmissiveRadiance += vLmF * diffuseColor.rgb * uLmN * lmFl(lh, dot(normal, viewMatrix[1].xyz));
  vec3 kc = pow(max(vColor.rgb, 0.0), vec3(0.4545)); float kl = dot(kc, vec3(0.3, 0.59, 0.11));
  totalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * 0.9 * uLmN * min(vLmW, 1.0) * step(kl, 0.16) * step(kc.r + 0.04, kc.b);
#else
  float lh = clamp(vLmH / uLmTop, 0.0, 1.0); 
  totalEmissiveRadiance += uLmF * diffuseColor.rgb * uLmN * lmFl(lh, dot(normal, viewMatrix[1].xyz));
  vec3 kc = pow(max(vColor.rgb, 0.0), vec3(0.4545)); float kl = dot(kc, vec3(0.3, 0.59, 0.11));
  totalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * 0.9 * uLmN * min(uLmW, 1.0) * step(kl, 0.16) * step(kc.r + 0.04, kc.b);
#endif
}`);
    if (!surf) return;
    // a glass tower (windows: "grid", as 2): lit rooms by floor and bay, seeded, on what stands upright
    s.fragmentShader = s.fragmentShader.replace("#include <lights_fragment_begin>", `
#ifdef USE_BATCHING
if (vLmW > 1.5) {
#else
if (uLmW > 1.5) {
#endif
  vec3 gn = normalize(vLmN); vec2 gc = vec2((abs(gn.x) > abs(gn.z) ? vLmP.z : vLmP.x) / 3.0, vLmH / 3.9), gi = floor(gc), gf = fract(gc);
  float gw = max(fwidth(gc.x), fwidth(gc.y)), on = step(0.62, lmH(gi)) * step(0.3, lmH(vec2(gi.y, 7.0))) * step(0.08, gf.x) * step(gf.x, 0.92) * step(0.25, gf.y) * step(gf.y, 0.85);
  totalEmissiveRadiance += mix(vec3(1.0, 0.76, 0.48), vec3(0.8, 0.9, 1.0), step(0.75, lmH(gi + 3.0))) * uLmN * (1.0 - smoothstep(0.3, 0.6, abs(gn.y))) * mix(on, 0.1, smoothstep(0.45, 1.1, gw)) * (0.4 + 0.7 * lmH(gi + 11.0));
}
#include <lights_fragment_begin>`);
    Object.assign(s.uniforms, TEX, { lmTile: { value: LM_TILE }, lmRough: { value: LM_ROUGH }, lmMetal: { value: LM_METAL } });
    s.vertexShader = s.vertexShader.replace("#include <common>", DETAIL_V[0]).replace("#include <project_vertex>", DETAIL_V[1]);
    s.fragmentShader = s.fragmentShader.replace("uniform vec3 uLmF;", "uniform vec3 uLmF;\n" + DETAIL_F)
      .replace("#include <color_fragment>", DETAIL_COLOR).replace("#include <normal_fragment_maps>", (s.shaderID === "standard" || s.shaderID === "physical") ? DETAIL_N : "#include <normal_fragment_maps>");
  };
  m.customProgramCacheKey = () => `lm${night ? 1 : 0}${surf ? 1 : 0}`;
  m.userData.gm = {
    ...m.userData.gm,
    lm: {
      night, uLmN: LM_NIGHT, uLmF: u.uLmF, uLmTop: u.uLmTop, uLmW: u.uLmW,
      uLmBatch: u.uLmBatch, uLodRest: LODU.uLodRest,
      getBatchTex: () => m.userData?.uLmBatch ?? m.userData?.lmBatch ?? u.uLmBatch.value,
    },
    ...(surf ? { surface: { kind: "lm", tex: TEX, tile: LM_TILE, rough: LM_ROUGH, metal: LM_METAL } } : {}),
  };
  return track(preserveGm(m));
}

/** Trim-sheet PBR landmark material: keeps glTF PBR maps (map, normalMap, roughnessMap, metalnessMap, aoMap, alphaTest,
 *  side) and shares lmMaterial's night floodlight / window glow / BatchedMesh LOD & fade uniforms. */
export function lmTrimMaterial(src, spec = nightSpec(null), top = 20, o = {}) {
  const night = !!(spec.flood || spec.windows);
  const m = new MeshStandardMaterial({
    name: src?.name || "",
    vertexColors: true,
    map: src?.map || null,
    normalMap: src?.normalMap || null,
    roughnessMap: src?.roughnessMap || null,
    metalnessMap: src?.metalnessMap || null,
    aoMap: src?.aoMap || null,
    aoMapIntensity: src?.aoMapIntensity ?? 1,
    alphaTest: src?.alphaTest || 0,
    side: src?.side || 0,
    roughness: src?.roughness ?? 0.8,
    metalness: src?.metalness ?? 0.0,
    ...o,
  });
  if (src?.color) m.color.copy(src.color);
  if (src?.normalScale) m.normalScale.copy(src.normalScale);
  const f = spec.flood || [0, 0, 0], u = { uLmN: LM_NIGHT, uLmF: { value: new Vector3(f[0], f[1], f[2]).multiplyScalar(NIGHT_LM.flood) }, uLmTop: { value: Math.max(1, top) }, uLmW: { value: +(spec.windows || 0) }, uLmBatch: { value: m.userData?.uLmBatch || m.userData?.lmBatch || null }, uLodRest: LODU.uLodRest };
  const prevRender = m.onBeforeRender;
  m.onBeforeRender = function (r, sc, c, g, obj, grp) {
    RMU.uHasRm.value = g?.attributes?.rm ? 1 : 0;
    const bt = this.userData?.uLmBatch ?? this.userData?.lmBatch ?? obj?.userData?.uLmBatch ?? obj?.userData?.lmBatch;
    if (bt !== undefined && bt !== null) u.uLmBatch.value = bt;
    prevRender?.call(this, r, sc, c, g, obj, grp); perMesh(r, this, RMU);
  };
  m.onBeforeCompile = (s) => {
    if (s.batching) s.fragmentShader = `#define USE_BATCHING\n${s.fragmentShader}`; // (three defines it for the vertex shader only: every landmark of the batch took the material's white light instead of its own)
    const bt = m.userData?.uLmBatch ?? m.userData?.lmBatch;
    if (bt) u.uLmBatch.value = bt;
    Object.assign(s.uniforms, u, RMU);
    const hasLodRest = s.vertexShader.includes("uLodRest");
    const hasRmAttr = s.vertexShader.includes("attribute vec2 rm;");
    const hasVRmV = s.vertexShader.includes("varying vec2 vRm;");
    const hasUHasRm = s.vertexShader.includes("uniform float uHasRm;");
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>
${hasRmAttr ? "" : "attribute vec2 rm;\n"}${hasVRmV ? "" : "varying vec2 vRm;\n"}${hasUHasRm ? "" : "uniform float uHasRm;\n"}varying float vLmH;
#ifdef USE_BATCHING
uniform highp sampler2D uLmBatch;
uniform float uLmTop;
uniform float uLmW;
uniform vec3 uLmF;
${hasLodRest ? "" : "uniform float uLodRest;\n"}varying vec3 vLmF;
varying float vLmTop;
varying float vLmW;
varying float vLmFade;
varying float vLmLodT;
#endif`).replace("#include <begin_vertex>", `#include <begin_vertex>
vRm = uHasRm > 0.5 ? rm : vec2(0.8, 0.0);
vLmH = position.y;
#ifdef USE_BATCHING
{
  int bIdx = int(getIndirectIndex(gl_DrawID));
  ivec2 bSz = textureSize(uLmBatch, 0);
  if (bSz.x > 1) {
    int bx = (bIdx & 511) * 8, by = bIdx >> 9;
    vLmF = texelFetch(uLmBatch, ivec2(bx, by), 0).rgb;
    vLmTop = max(1.0, texelFetch(uLmBatch, ivec2(bx + 1, by), 0).x);
    vLmW = texelFetch(uLmBatch, ivec2(bx + 2, by), 0).x;
    vec4 bLod = texelFetch(uLmBatch, ivec2(bx + 3, by), 0);
    vLmFade = texelFetch(uLmBatch, ivec2(bx + 4, by), 0).x;
    bool pv = bLod.y < -1.5 || bLod.w < -1.5;
    vec4 lf = abs(bLod);
    vec3 lo = (modelMatrix * batchingMatrix * vec4(pv ? transformed : vec3(0.0), 1.0)).xyz;
    float d = distance(cameraPosition, lo);
    float fi = lf.y > 1.5 ? clamp((d - lf.x) / (lf.y - lf.x), 0.0, 1.0) : 1.0;
    float fo = lf.w > 1.5 ? clamp((d - lf.z) / (lf.w - lf.z), 0.0, 1.0) : 0.0;
    fi = mix(fi, step(0.5, fi), uLodRest); fo = mix(fo, step(0.5, fo), uLodRest);
    vLmLodT = fo > 0.0 ? -fo : fi;
  } else {
    vLmF = uLmF; vLmTop = uLmTop; vLmW = uLmW; vLmFade = 1.0; vLmLodT = 1.0;
  }
}
#endif`);
    const hasVRmF = s.fragmentShader.includes("varying vec2 vRm;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
${hasVRmF ? "" : "varying vec2 vRm;\n"}varying float vLmH;
uniform float uLmN;
uniform float uLmTop;
uniform float uLmW;
uniform vec3 uLmF;
#ifdef USE_BATCHING
varying vec3 vLmF;
varying float vLmTop;
varying float vLmW;
varying float vLmFade;
varying float vLmLodT;
#endif`).replace("void main() {", `${FLOOD}void main() {
#ifdef USE_BATCHING
{
  vec2 lp = mod(floor(gl_FragCoord.xy), 4.0);
  float g = ((mod(lp.x + lp.y * 2.0, 4.0) * 4.0 + mod(lp.y, 2.0) * 2.0 + mod(lp.x, 2.0)) + 0.5) / 16.0;
  if (vLmFade < 1.0 - g) discard;
  if (vLmLodT < 0.0 ? -vLmLodT >= 1.0 - g : vLmLodT < 1.0 - g) discard;
}
#endif`).replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>
#ifdef STANDARD
#ifndef USE_ROUGHNESSMAP
roughnessFactor = clamp(vRm.x, 0.04, 1.0);
#endif
#ifndef USE_METALNESSMAP
metalnessFactor = clamp(vRm.y, 0.0, 1.0);
#endif
#endif`);
    if (night) s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
{
#ifdef USE_BATCHING
  float lh = clamp(vLmH / vLmTop, 0.0, 1.0);
  totalEmissiveRadiance += vLmF * diffuseColor.rgb * uLmN * lmFl(lh, dot(normal, viewMatrix[1].xyz));
  vec3 kc = pow(max(vColor.rgb, 0.0), vec3(0.4545)); float kl = dot(kc, vec3(0.3, 0.59, 0.11));
  totalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * 0.9 * uLmN * min(vLmW, 1.0) * step(kl, 0.16) * step(kc.r + 0.04, kc.b);
#else
  float lh = clamp(vLmH / uLmTop, 0.0, 1.0);
  totalEmissiveRadiance += uLmF * diffuseColor.rgb * uLmN * lmFl(lh, dot(normal, viewMatrix[1].xyz));
  vec3 kc = pow(max(vColor.rgb, 0.0), vec3(0.4545)); float kl = dot(kc, vec3(0.3, 0.59, 0.11));
  totalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * 0.9 * uLmN * min(uLmW, 1.0) * step(kl, 0.16) * step(kc.r + 0.04, kc.b);
#endif
}`);
  };
  m.customProgramCacheKey = () => `lmTrim${night ? 1 : 0}${m.alphaTest ? "a" : ""}${m.side ? "d" : ""}`;
  m.userData.pbr = { roughness: m.roughness, metalness: m.metalness };
  m.userData.gm = {
    ...m.userData.gm,
    rm: RMU,
    lm: {
      night, uLmN: LM_NIGHT, uLmF: u.uLmF, uLmTop: u.uLmTop, uLmW: u.uLmW,
      uLmBatch: u.uLmBatch, uLodRest: LODU.uLodRest,
      getBatchTex: () => m.userData?.uLmBatch ?? m.userData?.lmBatch ?? u.uLmBatch.value,
    },
  };
  return track(preserveGm(m));
}

// --- the street scene's surfaces (3D phase 2, owner 2026-12-09): the same atlas on the scene's own materials, one class
// a material (SURF), laid in world metres. kind "flat": ground layers (world x, z); "wall": facades (along the wall,
// up), the atlas only where the facade texel is light (plaster, not windows or doors); "roof": pitched roofs by their
// own uv (metres along the eave and up the slope, geom.js), tôn sheets (u + 1000 there) take class 19 with their
// ridges down the slope. The detail is near-neutral (mean 0.925): the scene's paints keep their colour. A grass patch
// of a grounded() layer (SF_GRASS) gets the grass tile and a band of bare soil at its edge.
const SF_V = ["#include <common>\nvarying vec3 vSfP;\nvarying vec3 vSfN;\nvarying vec2 vSfU;",
  `#include <project_vertex>
#ifdef USE_BATCHING
{ mat4 sfM = modelMatrix * batchingMatrix; vSfP = (sfM * vec4(transformed, 1.0)).xyz; vSfN = mat3(sfM) * objectNormal; }
#elif defined(USE_INSTANCING)
{ mat4 sfM = modelMatrix * instanceMatrix; vSfP = (sfM * vec4(transformed, 1.0)).xyz; vSfN = mat3(sfM) * objectNormal; }
#else
vSfP = (modelMatrix * vec4(transformed, 1.0)).xyz; vSfN = mat3(modelMatrix) * objectNormal;
#endif
vSfU = uv;`];
const SF_FN = (cls, kind) => {
  const T = (k) => LM_TILE[k].toFixed(2), K = (k) => (k - 1).toFixed(1);
  const uvp = kind === "roof" ? `bool sfCem = vSfU.x > 2000.0, sfTon = vSfU.x > 500.0 && !sfCem; float sfK = sfCem ? ${K(SURF.plaster)} : sfTon ? ${K(SURF.ton)} : ${K(cls)};
  vec2 sfQ = sfCem ? vec2(vSfP.x, -vSfP.z) / ${T(SURF.plaster)} : sfTon ? vec2(vSfU.y, vSfU.x - 1000.0) / ${T(SURF.ton)} : vSfU / ${T(cls)};`
    : kind === "wall" ? `float sfK = ${K(cls)}; vec3 sfF = normalize(cross(dFdx(vSfP), dFdy(vSfP))); vec2 sfH = sfF.xz; float sfL = length(sfH); // (the face's own normal: a vertex normal shared with a roof leans up)
  vec2 sfQ = (sfL > 0.5 ? vec2(dot(vSfP.xz, vec2(-sfH.y, sfH.x) / sfL), vSfP.y) : vSfP.xz) / ${T(cls)};`
      : `float sfK = ${K(cls)}; vec2 sfQ = (vec2(vSfP.x, -vSfP.z)${cls === SURF.slab ? " + vSfP.y" : " + (abs(vSfN.y) < 0.5 ? vSfP.y : 0.0)"}) / ${T(cls)};`; // (+ y: no smear down a pavement's side faces, or a road's down a hillside)
  const mask = kind === "wall" ? "smoothstep(0.45, 0.7, dot(texture2D(map, vMapUv).rgb, vec3(0.3, 0.59, 0.11)))" : "1.0";
  const flatBreak = kind === "flat"
    ? `float sfMac = lmFbm(vSfP.xz * 0.075) * 0.65 + lmFbm(vSfP.xz * 0.23 + 4.1) * 0.35;
  float sfDist = length(cameraPosition - vSfP);
  float sfNear = 1.0 - smoothstep(14.0, 42.0, sfDist);
  ${cls === SURF.slab ? `vec2 sfQ2 = vec2(sfQ.x * 0.61 - sfQ.y * 0.39, sfQ.x * 0.39 + sfQ.y * 0.61) * 0.63 + 1.7;
  float sfWBlend = smoothstep(0.25, 0.75, lmFbm(vSfP.xz * 0.14 + 2.3)) * (1.0 - sfNear) * 0.72 * sfNotGrass;
  sfA = mix(sfA, sfTex(lmAlb, sfQ2, sfK, sfGb) / 0.925, sfWBlend);
  sfB = mix(sfB, sfTex(lmNrm, sfQ2, sfK, sfGb), sfWBlend);` : ""}
  float sfTileJit = (lmH(floor(sfQ)) - 0.5) * 0.08;
  ${cls === SURF.slab ? "float sfAlbStr = mix(mix(0.60, 1.0, sfNear), 1.0, 1.0 - sfNotGrass);" : "float sfAlbStr = 1.0;"}
  float sfNStr = 0.80 * mix(0.42, 1.0, sfNear);`
    : "float sfAlbStr = 1.0; float sfNStr = 0.8;";
  return `#include <normal_fragment_maps>
if (lmOn > 0.5) {
  vec3 sfN = normalize(vSfN) * faceDirection;
  ${uvp}
  float sfM = ${mask};
  float sfNotGrass = 1.0;
#ifdef STANDARD
  float sfGb = 0.85, sfStr = 0.88;
#else
  float sfGb = 2.0, sfStr = 0.6;
#endif
  vec3 sfA = sfTex(lmAlb, sfQ, sfK, sfGb) / 0.925, sfB = sfTex(lmNrm, sfQ, sfK, sfGb);
#ifdef SF_GRASS
  { vec2 sfG = vec2(vSfP.x, -vSfP.z); // (grounded: sfGr, the grass patch's weight)
    vec3 sfS = sfTex(lmAlb, sfG / ${T(SURF.soil)}, ${K(SURF.soil)}, sfGb) / 0.925, sfC = sfTex(lmAlb, sfG / ${T(SURF.grass)}, ${K(SURF.grass)}, sfGb) / 0.925;
    float soil = smoothstep(0.0, 0.35, sfGr) * (1.0 - smoothstep(0.35, 0.8, sfGr)) * 0.75;
    sfA = mix(mix(sfA, sfC, smoothstep(0.2, 0.6, sfGr)), sfS, sfSea); // (the floor of a sea or a lake is sand: paved, its joints showed through the shallows as a net)
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.33, 0.24) * sfS, soil);
    sfB = mix(sfB, vec3(0.5, 0.5, 0.5), max(sfGr, sfSea));
    sfNotGrass = 1.0 - max(sfGr, sfSea); }
#endif
  ${flatBreak}
  diffuseColor.rgb *= mix(vec3(1.0), sfA, sfM * sfStr * sfAlbStr); // (real MSAA 4x: 0.85 bias / 0.88 strength; non-MSAA clean: 2.0 / 0.6)
  ${kind === "flat" ? "diffuseColor.rgb *= mix(vec3(1.0), vec3(0.91 + sfMac * 0.18 + sfTileJit * sfNotGrass), sfM);" : ""}
  // the tile's normal in a frame from the screen derivatives of the position and the tile's coordinates
  vec3 dp1 = dFdx(vSfP), dp2 = dFdy(vSfP); vec2 du1 = dFdx(sfQ), du2 = dFdy(sfQ);
  vec3 c2 = cross(dp2, sfN), c1 = cross(sfN, dp1), sfT = c2 * du1.x + c1 * du2.x, sfB2 = c2 * du1.y + c1 * du2.y;
  float sfI = inversesqrt(max(max(dot(sfT, sfT), dot(sfB2, sfB2)), 1e-12));
  vec3 sfW = normalize(sfN + sfNStr * sfM * ((sfB.x * 2.0 - 1.0) * sfT * sfI + (sfB.y * 2.0 - 1.0) * sfB2 * sfI));
  normal = normalize((viewMatrix * vec4(sfW, 0.0)).xyz);
#ifdef STANDARD
  roughnessFactor = clamp(roughnessFactor * mix(1.0, 0.4 + 1.2 * sfB.b, sfM), 0.04, 1.0);
  ${kind === "roof" ? "if (sfTon) { roughnessFactor = clamp(0.40 * (0.4 + 1.2 * sfB.b), 0.04, 1.0); metalnessFactor = 0.50; }" : ""}
#endif
}`;
};
const PBR_SLOT = { [SURF.tiles]: "tiles", [SURF.paving]: "paving", [SURF.grass]: "grass", [SURF.asphalt]: "asphalt", [SURF.plaster]: "roof_flat" };
const lmNoiseDecls = (s) => [
  !s.fragmentShader.includes("float lmH(") && "float lmH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }",
  !s.fragmentShader.includes("float lmN2(") && "float lmN2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(lmH(i), lmH(i + vec2(1.0, 0.0)), f.x), mix(lmH(i + vec2(0.0, 1.0)), lmH(i + vec2(1.0, 1.0)), f.x), f.y); }",
  !s.fragmentShader.includes("float lmFbm(") && "float lmFbm(vec2 p) { return lmN2(p) * 0.55 + lmN2(p * 2.07 + 3.1) * 0.3 + lmN2(p * 4.3 + 7.7) * 0.15; }",
].filter(Boolean).join("\n");
const SF_PBR_FN = (slot, alt, isRoad = false, isGrass = false, isWall = false) => {
  const t0 = slot.tile.toFixed(2);
  if (alt) {
    const t1 = alt.tile.toFixed(2);
    return `#include <normal_fragment_maps>
if (uSfOn > 0.5) {
  vec3 sfN = normalize(vSfN) * faceDirection;
  bool sfCem = vSfU.x > 2000.0, sfTon = vSfU.x > 500.0 && !sfCem; // (a flat cement roof among them: geom.js CEM)
  vec2 sfQ = sfCem ? vec2(vSfP.x, -vSfP.z) / ${WORLD_PBR.roof_flat.tile.toFixed(2)} : sfTon ? vec2(vSfU.y, vSfU.x - 1000.0) / ${t1} : vSfU / ${t0};
  vec2 dqX = dFdx(sfQ), dqY = dFdy(sfQ);
  vec3 sfB = sfCem ? textureGrad(uSfCemNrm, sfQ, dqX, dqY).rgb : sfTon ? textureGrad(uSfAltNrm, sfQ, dqX, dqY).rgb : textureGrad(uSfNrm, sfQ, dqX, dqY).rgb;
  vec3 sfOrm = sfCem ? textureGrad(uSfCemOrm, sfQ, dqX, dqY).rgb : sfTon ? textureGrad(uSfAltOrm, sfQ, dqX, dqY).rgb : textureGrad(uSfOrm, sfQ, dqX, dqY).rgb;
  float sfFar = sfTon ? smoothstep(0.007, 0.016, max(length(dqX), length(dqY))) : 0.0; sfB = mix(sfB, vec3(0.5, 0.5, 1.0), sfFar); // (ribs a few pixels wide gleamed in stripes at night: their relief goes into the roughness)
  bool sfSlab = vSfU.x > 3500.0; if (sfSlab) { sfB = vec3(0.5, 0.5, 1.0); sfOrm.r = 1.0; } // (a balcony or a step: geom.js outworks)
#ifdef USE_MAP
  diffuseColor.rgb *= mix(1.0, sfOrm.r, 0.25);
#else
  vec3 sfA = (sfCem ? textureGrad(uSfCemAlb, sfQ, dqX, dqY).rgb : sfTon ? textureGrad(uSfAltAlb, sfQ, dqX, dqY).rgb : textureGrad(uSfAlb, sfQ, dqX, dqY).rgb) / 0.842; if (sfSlab) sfA = vec3(1.0);
  diffuseColor.rgb *= mix(vec3(1.0), sfA * mix(1.0, sfOrm.r, 0.35), 0.90);
#endif
  vec3 dp1 = dFdx(vSfP), dp2 = dFdy(vSfP);
  vec3 c2 = cross(dp2, sfN), c1 = cross(sfN, dp1), sfT = c2 * dqX.x + c1 * dqY.x, sfB2 = c2 * dqX.y + c1 * dqY.y;
  float sfI = inversesqrt(max(max(dot(sfT, sfT), dot(sfB2, sfB2)), 1e-12));
  vec3 sfW = normalize(sfN + 0.85 * ((sfB.x * 2.0 - 1.0) * sfT * sfI + (sfB.y * 2.0 - 1.0) * sfB2 * sfI));
  normal = normalize((viewMatrix * vec4(sfW, 0.0)).xyz);
#ifdef STANDARD
  roughnessFactor = clamp(mix(sfOrm.g, max(sfOrm.g, 0.6), sfFar), 0.04, 1.0);
  metalnessFactor = clamp(sfOrm.b, 0.0, 1.0);
#endif
}`;
  }
  if (isWall) {
    return `#include <normal_fragment_maps>
if (uSfOn > 0.5) {
  vec3 sfN = normalize(vSfN) * faceDirection;
  vec3 sfCr = cross(dFdx(vSfP), dFdy(vSfP));
  float sfCrL = length(sfCr);
  vec3 sfF = sfCrL > 1e-9 ? sfCr / sfCrL : sfN; // (the face's own normal: a vertex normal shared with a roof leans up)
  vec2 sfH = sfF.xz; float sfL = length(sfH);
  vec2 sfQ = (sfL > 0.5 ? vec2(dot(vSfP.xz, vec2(-sfH.y, sfH.x) / sfL), vSfP.y) : vec2(vSfP.x, -vSfP.z)) / ${t0};
  vec2 dqX = dFdx(sfQ), dqY = dFdy(sfQ);
  vec3 sfB = textureGrad(uSfNrm, sfQ, dqX, dqY).rgb;
  vec3 sfOrm = textureGrad(uSfOrm, sfQ, dqX, dqY).rgb;
  vec3 sfA = textureGrad(uSfAlb, sfQ, dqX, dqY).rgb / 0.842;
#ifdef USE_MAP
  float sfM = smoothstep(0.45, 0.7, dot(texture2D(map, vMapUv).rgb, vec3(0.3, 0.59, 0.11)));
#else
  float sfM = 1.0;
#endif
  diffuseColor.rgb *= mix(vec3(1.0), sfA * mix(1.0, sfOrm.r, 0.35), sfM * 0.88);
  vec3 dp1 = dFdx(vSfP), dp2 = dFdy(vSfP);
  vec3 c2 = cross(dp2, sfN), c1 = cross(sfN, dp1), sfT = c2 * dqX.x + c1 * dqY.x, sfB2 = c2 * dqX.y + c1 * dqY.y;
  float sfI = inversesqrt(max(max(dot(sfT, sfT), dot(sfB2, sfB2)), 1e-12));
  float sfNear = 1.0 - smoothstep(16.0, 56.0, length(cameraPosition - vSfP));
  float sfNStr = 0.82 * mix(0.45, 1.0, sfNear);
  vec3 sfW = normalize(sfN + sfNStr * sfM * ((sfB.x * 2.0 - 1.0) * sfT * sfI + (sfB.y * 2.0 - 1.0) * sfB2 * sfI));
  normal = normalize((viewMatrix * vec4(sfW, 0.0)).xyz);
#ifdef STANDARD
  roughnessFactor = clamp(mix(roughnessFactor, sfOrm.g, sfM), 0.04, 1.0);
  metalnessFactor = clamp(mix(metalnessFactor, sfOrm.b, sfM), 0.0, 1.0);
#endif
}`;
  }
  return `#include <normal_fragment_maps>
${isRoad ? "float sfPud = 0.0; vec2 sfPudRip = vec2(0.0);\n" : ""}if (uSfOn > 0.5) {
  vec3 sfN = normalize(vSfN) * faceDirection;
  vec2 sfQ = (vec2(vSfP.x, -vSfP.z) + (abs(vSfN.y) < 0.5 ? vSfP.y : 0.0)) / ${t0};
  vec3 sfB = texture2D(uSfNrm, sfQ).rgb;
  vec3 sfOrm = texture2D(uSfOrm, sfQ).rgb;
#ifdef USE_MAP
  diffuseColor.rgb *= mix(1.0, sfOrm.r, 0.25);
#else
  vec3 sfA = texture2D(uSfAlb, sfQ).rgb / 0.842;
  diffuseColor.rgb *= mix(vec3(1.0), sfA * mix(1.0, sfOrm.r, 0.35), 0.88);
#endif
  float sfMac = lmFbm(vSfP.xz * 0.085) * 0.65 + lmFbm(vSfP.xz * 0.26 + 3.7) * 0.35;
  ${isGrass ? "diffuseColor.rgb *= mix(vec3(0.76, 0.86, 0.68), vec3(1.00, 1.02, 0.82), sfMac);" : isRoad ? "diffuseColor.rgb *= (0.95 + sfMac * 0.10);" : ""}
  vec3 dp1 = dFdx(vSfP), dp2 = dFdy(vSfP); vec2 du1 = dFdx(sfQ), du2 = dFdy(sfQ);
  vec3 c2 = cross(dp2, sfN), c1 = cross(sfN, dp1), sfT = c2 * du1.x + c1 * du2.x, sfB2 = c2 * du1.y + c1 * du2.y;
  float sfI = inversesqrt(max(max(dot(sfT, sfT), dot(sfB2, sfB2)), 1e-12));
  float sfNear = 1.0 - smoothstep(16.0, 56.0, length(cameraPosition - vSfP));
  float sfNStr = ${isRoad ? "0.82 * mix(0.45, 1.0, sfNear)" : isGrass ? "0.80 * mix(0.45, 1.0, sfNear)" : "0.82"};
  vec3 sfW = normalize(sfN + sfNStr * ((sfB.x * 2.0 - 1.0) * sfT * sfI + (sfB.y * 2.0 - 1.0) * sfB2 * sfI));
  float sfR = ${isRoad ? "mix(0.86, 0.96, clamp((sfOrm.g - 0.55) / 0.40, 0.0, 1.0))" : isGrass ? "sfOrm.g * mix(1.08, 0.90, sfMac)" : "sfOrm.g"};
  ${isRoad ? `if (uWet > 0.005) {
    float sfPn = lmFbm(vSfP.xz * 0.16) * 0.65 + lmFbm(vSfP.xz * 0.47 + 5.3) * 0.35;
    float sfDamp = smoothstep(0.0, 0.35, uWet); // (a wet road wears a dull dark film; water stands in its hollows, about a fifth of it after long rain, and on a measured street along the kerb and in its true low spots: measured/surfaces.js)
    sfPud = smoothstep(0.65 - 0.06 * uWet, 0.73 - 0.06 * uWet, sfPn + (1.0 - sfOrm.r) * 0.20) * smoothstep(0.02, 0.18, uWet);
    diffuseColor.rgb *= mix(1.0, 0.55, max(sfDamp * 0.85, sfPud));
    sfW = normalize(mix(sfW, sfN, sfPud * 0.88));
    if (uRain > 0.02 && sfPud > 0.05) {
      float ripFade = 1.0 - smoothstep(18.0, 65.0, length(cameraPosition - vSfP));
      vec2 rq1 = vSfP.xz * 1.45, ri1 = floor(rq1), rf1 = fract(rq1) - 0.5;
      float rh1 = lmH(ri1), rph1 = fract(uRainTime * 1.2 + rh1);
      vec2 rdv1 = rf1 - (vec2(rh1, fract(rh1 * 13.7)) - 0.5) * 0.5;
      float rd1 = length(rdv1), rrad1 = rph1 * 0.44;
      float rrng1 = sin((rd1 - rrad1) * 42.0) * exp(-abs(rd1 - rrad1) * 14.0) * (1.0 - rph1) * smoothstep(0.0, 0.06, rph1) * (1.0 - smoothstep(0.08, 0.45, rd1));
      vec2 rq2 = vSfP.xz * 2.35 + vec2(3.7, 7.1), ri2 = floor(rq2), rf2 = fract(rq2) - 0.5;
      float rh2 = lmH(ri2), rph2 = fract(uRainTime * 1.45 + rh2);
      vec2 rdv2 = rf2 - (vec2(rh2, fract(rh2 * 17.3)) - 0.5) * 0.48;
      float rd2 = length(rdv2), rrad2 = rph2 * 0.42;
      float rrng2 = sin((rd2 - rrad2) * 38.0) * exp(-abs(rd2 - rrad2) * 13.0) * (1.0 - rph2) * smoothstep(0.0, 0.06, rph2) * (1.0 - smoothstep(0.08, 0.44, rd2));
      vec2 rg = ((rdv1 / max(rd1, 1e-4)) * rrng1 * 0.65 + (rdv2 / max(rd2, 1e-4)) * rrng2 * 0.45) * 0.25 * uRain * sfPud * ripFade;
      sfPudRip = rg;
      sfW = normalize(sfW + vec3(rg.x, 0.0, rg.y));
    }
    sfR = mix(mix(sfR, sfR * 0.55, sfDamp), 0.10, sfPud);
  }` : ""}
  normal = normalize((viewMatrix * vec4(sfW, 0.0)).xyz);
#ifdef STANDARD
  roughnessFactor = clamp(sfR, 0.04, 1.0);
  metalnessFactor = clamp(sfOrm.b, 0.0, 1.0);
#endif
}`;
};
/** The atlas or dedicated PBR triplet on a street material m (its own patches kept: they run first), class cls of SURF, kind flat|wall|roof. */
export function surfaced(m, cls, kind = "flat") {
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey;
  const pbrKey = kind === "roof" ? "roof_ngoi" : kind === "wall" ? "facade_wall" : kind === "flat" ? PBR_SLOT[cls] : null;
  const slot = pbrKey ? WORLD_PBR[pbrKey] : null;
  const alt = kind === "roof" ? WORLD_PBR.roof_ton : null;
  const isWall = kind === "wall";
  const isRoad = !alt && !isWall && (cls === SURF.asphalt || cls === SURF.paving);
  const isGrass = !alt && !isWall && cls === SURF.grass;
  m.onBeforeCompile = (s, r) => {
    prev?.call(m, s, r);
    if (kind === "roof") s.fragmentShader = s.fragmentShader.replace("#include <map_fragment>", "#ifdef USE_MAP\nif (vMapUv.x < 2000.0) {\n#include <map_fragment>\n}\n#endif"); // (no tiles on a flat roof)
    if (s.shaderID !== "standard" && s.shaderID !== "physical" && isSoftwareGpu(rendererName(r))) return; // (the light level on a software renderer: small pre-atlas maps, the atlas's samples slowed every frame; on a chip its Lambert twin wears the same surface)
    if (slot) {
      Object.assign(s.uniforms, { uSfOn: WORLD_PBR.on, uSfAlb: slot.albedo, uSfNrm: slot.normal, uSfOrm: slot.orm });
      if (alt) Object.assign(s.uniforms, { uSfAltAlb: alt.albedo, uSfAltNrm: alt.normal, uSfAltOrm: alt.orm, uSfCemAlb: WORLD_PBR.roof_flat.albedo, uSfCemNrm: WORLD_PBR.roof_flat.normal, uSfCemOrm: WORLD_PBR.roof_flat.orm });
      if (isRoad) {
        s.uniforms.uWet ??= RAINU.uWet;
        s.uniforms.uRain ??= RAINU.uRain;
        s.uniforms.uRainTime ??= RAINU.uTime;
        s.uniforms.uLamps ??= NIGHT.uLamps; s.uniforms.skMask = SKYU.skMask;
      }
      s.vertexShader = s.vertexShader.replace("#include <common>", SF_V[0]).replace("#include <project_vertex>", SF_V[1]);
      const pbrDecls = [
        isRoad && !s.fragmentShader.includes("uniform float uWet;") && "uniform float uWet;",
        isRoad && !s.fragmentShader.includes("uniform float uRain;") && "uniform float uRain;",
        isRoad && !s.fragmentShader.includes("uniform float uRainTime;") && "uniform float uRainTime;",
        isRoad && !s.fragmentShader.includes("uniform float skMask;") && "uniform float skMask;",
        isRoad && !s.fragmentShader.includes("uniform float uLamps;") && "uniform float uLamps;",
        !alt && !isWall && lmNoiseDecls(s),
      ].filter(Boolean).join("\n");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vSfP; varying vec3 vSfN; varying vec2 vSfU;
uniform float uSfOn; uniform sampler2D uSfAlb; uniform sampler2D uSfNrm; uniform sampler2D uSfOrm;
${pbrDecls}
${alt ? "uniform sampler2D uSfAltAlb; uniform sampler2D uSfAltNrm; uniform sampler2D uSfAltOrm; uniform sampler2D uSfCemAlb; uniform sampler2D uSfCemNrm; uniform sampler2D uSfCemOrm;" : ""}`)
        .replace("#include <normal_fragment_maps>", SF_PBR_FN(slot, alt, isRoad, isGrass, isWall));
      if (isGrass) { s.uniforms.uLawn = SHADE.uLawn; s.fragmentShader = "uniform float uLawn;\n" + s.fragmentShader.replace("#include <aomap_fragment>", "#include <aomap_fragment>\n#ifdef SHEEN\nreflectedLight.directDiffuse *= uLawn; reflectedLight.indirectDiffuse *= uLawn;\n#endif"); }
      if (isRoad) {
        s.fragmentShader = s.fragmentShader.replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>
#if defined( USE_ENVMAP ) && defined( STANDARD )
if (uWet > 0.005) { vec3 wR = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix); radiance *= mix(1.0, mix(1.0, 0.12, smoothstep(0.03, 0.35, wR.y)), smoothstep(0.0, 0.35, uWet)); } // (over a street the open sky stands in the wet ground at flat angles only; houses and trees come from the frame, post.js SSR)
{ float gz = pow(1.0 - clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0), 5.0); reflectedLight.indirectSpecular += getIBLRadiance(geometryViewDir, geometryNormal, 0.45) * 0.2 * gz * (1.0 - smoothstep(0.0, 0.35, uWet)); } // (rough stone at a flat angle throws back the low sky: without it a dry road was half as bright as in the photos of 17:00, and blue)
#endif`).replace("#include <opaque_fragment>", `#include <opaque_fragment>
#ifdef OPAQUE
if (uWet > 0.02) { float wF = 0.03 + 0.97 * pow(1.0 - max(dot(normalize(normalize(vSfN) * faceDirection), normalize(cameraPosition - vSfP)), 0.0), 4.0); gl_FragColor.a *= 1.0 - skMask * min(1.0, wF * 1.4) * max(sfPud, mix(0.08, 0.45, uLamps) * smoothstep(0.0, 0.35, uWet)); } // (by night the whole wet film stands full of lamps, signs and lit fronts; by day it is only dull)
#endif`);
      }
      return;
    }
    Object.assign(s.uniforms, TEX);
    s.vertexShader = s.vertexShader.replace("#include <common>", SF_V[0]).replace("#include <project_vertex>", SF_V[1]);
    const sfNoise = lmNoiseDecls(s);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vSfP;\nvarying vec3 vSfN;\nvarying vec2 vSfU;\nuniform sampler2D lmAlb; uniform sampler2D lmNrm; uniform float lmOn;\n${sfNoise ? sfNoise + "\n" : ""}vec3 sfTex(sampler2D t, vec2 p, float k, float g) { vec2 sc = vec2(0.25, 0.2); return textureGrad(t, (vec2(mod(k, 4.0), floor(k / 4.0)) + clamp(fract(p), 0.002, 0.998)) * sc, dFdx(p) * sc * g, dFdy(p) * sc * g).rgb; } // (lmTex with its mip footprint × g)`)
      .replace("#include <normal_fragment_maps>", SF_FN(cls, kind));
  };
  m.customProgramCacheKey = () => `${key ? key.call(m) : ""}|sf${cls}${kind}${slot ? "p" : ""}`;
  m.userData.surf = cls;
  m.userData.gm = {
    ...m.userData.gm,
    surface: slot
      ? { kind, cls, pbr: WORLD_PBR, slot, alt, ...(isRoad && { wet: RAINU, lamps: NIGHT }) }
      : { kind, cls, tex: TEX, tile: LM_TILE, rough: LM_ROUGH, metal: LM_METAL },
  };
  preserveGm(m);
  return m.userData.look !== false ? track(m) : m;
}

const ACC = new Set(); // meshes with accent anchors (userData.accent)

/** A landmark's kit model (its pack loaded) as a Mesh at the origin, lit by its kit.json `night`; null when not loaded.
 * name may be "<asset>@<level>" (a coarser level, assets.js). o: material options, plus lod: true (the LOD crossfade,
 * assets.js lodPatch: world.js sets the mesh's "lodF") and bare: true (no accents or trees: the caller's group has them,
 * modelExtras). */
export function modelMesh(name, o = {}) {
  const a = getAsset(name);
  if (!a) return null;
  const { lod, bare, ...mo } = o, info = assetInfo(name) || {}, spec = nightSpec(info.night);
  const wrapLod = (mat) => {
    if (lod) {
      const f = mat.onBeforeCompile, k = mat.customProgramCacheKey;
      mat.onBeforeCompile = (s, r) => { lodPatch(s); f.call(mat, s, r); };
      mat.customProgramCacheKey = () => `${k.call(mat)}L`;
      mat.userData.gm = { ...mat.userData.gm, lod: LODU };
    }
    return mat;
  };
  const isTexMat = (x) => !!(x && (x.map || x.normalMap || x.roughnessMap || x.metalnessMap || x.aoMap || x.alphaTest || x.side));
  let mat;
  if (a.geometry.groups?.length && Array.isArray(a.material)) {
    mat = a.material.map((sm) => wrapLod(isTexMat(sm)
      ? lmTrimMaterial(sm, spec, info.size?.[1], mo)
      : lmMaterial(spec, info.size?.[1], mo, !!a.geometry.attributes.surf)));
  } else {
    mat = wrapLod(lmMaterial(spec, info.size?.[1], mo, !!a.geometry.attributes.surf));
  }
  const m = new Mesh(a.geometry, mat);
  m.name = name; m.castShadow = m.receiveShadow = true; m.userData.shared = true; // (the kit's buffers: not disposed)
  if (!bare) modelExtras(m, name);
  return m;
}

/** One empty triangle in a landmark's material: its program, the largest of the game (a second to build), is drawn once
 * behind the loading screen (world.js warm), not when the first landmark arrives in play. */
export function lmStandIn() {
  const g = new BufferGeometry();
  for (const [k, n] of [["position", 3], ["normal", 3], ["color", 3], ["surf", 1]]) g.setAttribute(k, new BufferAttribute(new Float32Array(3 * n), n));
  const m = new Mesh(g, lmMaterial(undefined, 20, {}, true));
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** A landmark's accents (night anchors) and the kit trees standing in it (kit.json landmark.trees) on obj (its mesh, or
 * the Group holding its LOD levels), once. */
export function modelExtras(obj, name) {
  const info = kitInfo(name.split("@")[0]) || {}, spec = nightSpec(info.night);
  if (spec.accent.length) addAccents(obj, spec.accent);
  const T = info.landmark?.trees;
  if (T?.length) Promise.all([...new Set(T.map((t) => packOf(t[3]) || "trees"))].map((p) => loadPack(p))).then(() => { // kit trees standing in the model (kit.json landmark.trees: [x, y, z, asset, height m])
    if (obj.userData.dropped) return;
    for (const k of new Set(T.map((t) => t[3]))) {
      const t = getAsset(k), list = T.filter((q) => q[3] === k);
      if (!t) continue;
      const im = new InstancedMesh(t.geometry, t.material, list.length), h0 = assetInfo(k)?.size?.[1] || 10;
      list.forEach(([x, y, z, , h], i) => im.setMatrixAt(i, tM.compose(tP.set(x, y, z), tQ.setFromAxisAngle(UP, i * 2.4), tS.setScalar(h / h0))));
      im.castShadow = true; im.userData.shared = true; im.computeBoundingSphere(); obj.add(im);
    }
  });
}
const tM = new Matrix4(), tP = new Vector3(), tQ = new Quaternion(), tS = new Vector3(), UP = new Vector3(0, 1, 0);

/** Give a mesh accent anchors (nightSpec accent: [x, y, z, [r, g, b], intensity] in its frame) for lightTick. */
export function addAccents(m, list) { m.userData.accent = list; ACC.add(m); }

/** The parametric form of rows (landmarks.js shapes) → BufferGeometry, or null when there is nothing to draw. */
export function shapeGeometry(rows, ground, modelled) {
  const s = shapes(rows, ground, modelled);
  if (!s.index.length) return null;
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(s.position, 3)); g.setAttribute("color", new BufferAttribute(s.color, 3)); g.setIndex(new BufferAttribute(s.index, 1));
  g.computeVertexNormals();
  return g;
}

/** …as a Mesh (flat-shaded, both sides), or null. */
export function shapeMesh(rows, ground, modelled, o = {}) {
  const g = shapeGeometry(rows, ground, modelled);
  if (!g) return null;
  const m = new Mesh(g, lmMaterial(undefined, 20, { side: DoubleSide, ...o }));
  m.name = "landmarks"; m.castShadow = m.receiveShadow = true;
  return m;
}

/** How much of a plain block (landmarks.js standIn) is still there, 0..1: its material and what that was made from (look/shade.js copies the one's opacity over the other's). */
export const fadeBlock = (m, f) => { m.material.opacity = original(m.material).opacity = f; };

/** Remove a landmark mesh and free what it owns. */
export function dropMesh(m) {
  m.removeFromParent(); ACC.delete(m); m.userData.dropped = true;
  for (const mat of Array.isArray(m.material) ? m.material : [m.material]) { original(mat)?.dispose?.(); mat?.dispose?.(); } // (the light's twin and what it was made from: look/shade.js)
  if (!m.userData.shared) m.geometry.dispose();
}

const pools = new WeakMap(), tv = new Vector3();
/**
 * Per frame: the accent anchors nearest the eye (scene space) in this scene take the pool's point lights at night.
 * The pool is made the first time an anchor is near (a one-off shader recompile), hidden while `on` is false (the
 * clean look: no per-fragment lights), and costs nothing in a scene without anchors.
 */
export function lightTick(scene, eye, on) {
  const near = [], N = LM_NIGHT.value;
  if (on && N > 0.02) for (const m of ACC) {
    if (!m.parent) { ACC.delete(m); continue; } // (a disposed world's)
    let r = m, vis = true;
    while (r.parent) { vis &&= r.visible; r = r.parent; }
    if (r !== scene || !vis) continue;
    const op = m.material?.transparent ? m.material.opacity : 1; // (a Group of LOD levels: no material of its own)
    for (const a of m.userData.accent) {
      tv.set(a[0], a[1], a[2]); m.localToWorld(tv);
      const d = tv.distanceTo(eye);
      if (d < NIGHT_LM.range) near.push([d, tv.clone(), a[3], a[4] * op]);
    }
  }
  let pool = pools.get(scene);
  if (!pool && !near.length) return;
  if (!pool) { pool = [...Array(NIGHT_LM.lights)].map(() => { const l = new PointLight("#ffd9a0", 0, NIGHT_LM.reach, 2); scene.add(l); return l; }); pools.set(scene, pool); }
  near.sort((a, b) => a[0] - b[0]);
  pool.forEach((l, i) => {
    const n = near[i];
    l.visible = on;
    if (n) { l.position.copy(n[1]); l.color.setRGB(n[2][0], n[2][1], n[2][2]); l.intensity = NIGHT_LM.cd * n[3] * N; } else l.intensity = 0;
  });
}
