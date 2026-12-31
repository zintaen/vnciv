// divworld + real3: the country layer's ground painted by its land use (the terrain's own material, no props).
// Far: paddy mosaics with bunds and canals at the rice stage's colour, terraces and tea-like rows along the contours on
// slopes, field patchworks, a mottled canopy over forest (procedural, in world metres, fading out where it would alias).
// Near (real3): CC0 photo-scanned PBR layers (web/data/game/ground.json: soil, red basalt, mud, sand, grass, asphalt,
// concrete, leaf litter; tools/ground_textures.py → a WebGL2 texture array of albedo+roughness and one of normals)
// blended per vertex by the touching 100 m cells' classes and the region's soil; paddy water and ponds that mirror the
// hour's sky with ripples. The real look (MeshStandardMaterial twin) reads albedo, normals and roughness; the clean look
// (Lambert) reads the albedo only: the same data, albedo-forward. Illustrative surface over the measured land use.
import { ktxOK, loadKTX2, releaseTexCpu, disposeTexCpu, onKtxRendererChange } from "./world/ktx2.js";
import { preserveGm } from "./detail/mask.js";
import { Color, DataArrayTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace, Vector2, Vector3, Vector4 } from "../../vendor/three/three.module.js";
import { reflectance, screenCode } from "../../core/util.js";
import { W as SHORE_W } from "./shore.js";
import { SKYU, SKY_GLSL, OPEN_WATER, skClock } from "./look/sky.js";

const NL = 8; // layers in the arrays (ground.json layers, in order)
export const GROUND = {
  uMirror: { value: 0 }, uStubble: { value: 0 }, uTime: { value: 0 }, uTex: { value: 0 }, uCover: { value: 0 },
  uGA: { value: null }, uGN: { value: null }, uNear: { value: new Vector2(260, 420) }, uTile: { value: new Array(NL).fill(3) },
  uSkyTop: SKYU.skTop, uSkyHor: SKYU.skHor, uSun: SKYU.skSun, uSunC: SKYU.skSunC, uNight: SKYU.skNight, // (the four before: gpu.js)
};
const RICE = new Set([2]), FIELD = new Set([3, 6, 13, 15]), CROPS = new Set([3]), FOREST = new Set([4, 5, 12]);

/** Rice / field / forest shares per vertex of a (G+1)² grid (plus `extra` zero vertices: the skirt). */
export function landUse(cls, G, extra = 0) {
  const P = G + 1, lu = new Float32Array(3 * (P * P + extra));
  for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
    let r = 0, f = 0, w = 0, n = 0;
    for (let cj = j - 1; cj <= j; cj++) for (let ci = i - 1; ci <= i; ci++) {
      if (ci < 0 || cj < 0 || ci >= G || cj >= G) continue;
      const c = cls[cj * G + ci]; n++;
      if (RICE.has(c)) r++; else if (FIELD.has(c)) f++; else if (FOREST.has(c)) w++;
    }
    const o = 3 * (j * P + i); lu[o] = r / n; lu[o + 1] = f / n; lu[o + 2] = w / n;
  }
  return lu;
}

/**
 * The class → layer weights of ground.json for one region's soil: Float32Array(16 × NL) (rows = class ids 0..15),
 * each row normalised (a class with no row: none). Pure; node-tested.
 */
export function classWeights(doc, region) {
  const keys = doc.layers.map((l) => l.key), soil = doc.soils?.[region] || doc.soils?.default || "soil", W = new Float32Array(16 * NL), canopy = new Float32Array(16);
  const over = doc.regions?.[region]?.classes || {};
  for (let c = 0; c < 16; c++) {
    const row = over[c] || doc.classes?.[c];
    canopy[c] = row?.canopy ?? (FOREST.has(c) ? 1 : 0); // (how much of the class reads as a tree canopy from afar: ground.js forest)
    if (!row || typeof row !== "object") continue;
    let s = 0;
    for (const [k, w] of Object.entries(row)) { if (k === "canopy") continue; const i = keys.indexOf(k === "soil" ? soil : k); if (i >= 0 && i < NL) { W[c * NL + i] += w; s += w; } }
    if (s > 0) for (let i = 0; i < NL; i++) W[c * NL + i] /= s;
  }
  W.canopy = canopy; W.rows = doc.regions?.[region]?.rows || null; // (real3: a tree-crop canopy in rows over bare soil)
  return W;
}
/**
 * Per vertex of a (G+1)² grid (+ `extra` zero vertices): lu = rice, field, forest, water shares; w0/w1 = the 8 layer
 * weights (the touching cells' rows of classWeights averaged); pd = the shares of ponds (class 9, in water too) and of plots (CROPS: the rest of the fields' share is wild grass, bare ground); all Uint8 (normalised attributes). rim: how many more cells than G cls has on every side (255: not known). Pure; node-tested.
 */
export function groundAttrs(cls, G, extra, W, water = [1, 9], rim = 0) {
  const P = G + 1, N = P * P + extra, lu = new Uint8Array(4 * N), w0 = new Uint8Array(4 * N), w1 = new Uint8Array(4 * N), pd = new Uint8Array(2 * N), acc = new Float32Array(NL), WAT = new Set(water);
  for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
    let r = 0, f = 0, w = 0, q = 0, n = 0, d = 0, s = 0;
    acc.fill(0);
    for (let cj = j - 1; cj <= j; cj++) for (let ci = i - 1; ci <= i; ci++) {
      if (ci < -rim || cj < -rim || ci >= G + rim || cj >= G + rim) continue;
      const c = cls[(cj + rim) * (G + 2 * rim) + ci + rim]; if (c === 255) continue;
      n++; if (c === 9) d++; if (CROPS.has(c)) s++;
      if (RICE.has(c)) r++; else if (FIELD.has(c)) f++;
      w += W.canopy ? W.canopy[c] ?? 0 : FOREST.has(c) ? 1 : 0;
      if (WAT.has(c)) q++;
      if (c < 16) for (let k = 0; k < NL; k++) acc[k] += W[c * NL + k];
    }
    const o = 4 * (j * P + i), b = (x) => Math.round((x / n) * 255);
    lu[o] = b(r); lu[o + 1] = b(f); lu[o + 2] = b(w); lu[o + 3] = b(q); pd[o / 2] = b(d); pd[o / 2 + 1] = b(s);
    for (let k = 0; k < 4; k++) { w0[o + k] = b(acc[k]); w1[o + k] = b(acc[k + 4]); }
  }
  return { lu, w0, w1, pd };
}

let docP = null;
/** ground.json + vehmix.json (the soils' regions), once; null when either cannot be read. */
export function loadGroundDoc(base = "data/") {
  const get = (u) => fetch(new URL(base + u, document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return (docP ??= Promise.all([get("game/ground.json"), get("vehmix.json")]).then(([doc, vehmix]) => (doc ? { doc, vehmix, memo: new Map() } : null)));
}
/** The vehmix region at map point (mx, my): the nearest former provincial seat's (vehmix.json's rule), or null. */
export function regionOf(G, mx, my) {
  let best = null, bd = Infinity;
  for (const f of G.vehmix?.former_provinces || []) { const d = (f.x - mx) ** 2 + (f.y - my) ** 2; if (d < bd) { bd = d; best = f.region; } }
  return best;
}
/** The class weights for a region. */
export function weightsOf(G, k = "default") {
  if (!G.memo.has(k)) G.memo.set(k, classWeights(G.doc, k));
  return G.memo.get(k);
}

/** The PBR layer arrays (lazy, after the first tiles): the size of the device's tier (ground.json sizes). */
let texP = null, texSeq = 0;
onKtxRendererChange(() => {
  texSeq++;
  texP = null;
  GROUND.uGA.value && disposeTexCpu(GROUND.uGA.value);
  GROUND.uGN.value && disposeTexCpu(GROUND.uGN.value);
  GROUND.uGA.value = GROUND.uGN.value = null;
  GROUND.uTex.value = 0;
});
export function loadGroundTextures(G) {
  const seq = texSeq;
  return (texP ??= (async () => {
    const N = G.doc.sizes.desk, base = new URL("assets/game/tex/ground/", document.baseURI).href;
    const half = async (f) => {
      const r = await fetch(base + f);
      if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
      return createImageBitmap(await r.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    };
    const one = (k, srgb) => (ktxOK() ? loadKTX2(base + `${k}_${N}.ktx2`, { priority: 1 }).then((t) => { // (one 8-layer array, GPU-compressed)
      if (texSeq !== seq) { disposeTexCpu(t); return null; }
      t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8;
      t.userData = { ...t.userData, shared: true };
      return releaseTexCpu(t, true);
    }) : Promise.reject(new Error("no KTX2"))).catch(() => webp(k, srgb));
    const webp = async (k, srgb) => { // (two files of 4 layers each, stacked into one strip: one bitmap, sliced by texImage3D)
      const [a, b] = await Promise.all([half(`${k}_${N}_a.webp`), half(`${k}_${N}_b.webp`)]);
      const cv = new OffscreenCanvas(N, N * NL), x = cv.getContext("2d");
      x.drawImage(a, 0, 0); x.drawImage(b, 0, N * 4); a.close(); b.close();
      const bmp = await createImageBitmap(cv, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
      if (texSeq !== seq) { bmp.close?.(); return null; }
      const t = new DataArrayTexture(bmp, N, N, NL); // (texImage3D slices the strip: one layer per N rows)
      t.image = { data: bmp, width: N, height: N, depth: NL };
      t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
      if (srgb) t.colorSpace = SRGBColorSpace;
      t.needsUpdate = true;
      t.onUpdate = () => { bmp.close?.(); t.image = { data: null, width: N, height: N, depth: NL }; }; // (on the GPU: the bitmap goes)
      return t;
    };
    const [a, n] = await Promise.all([one("albedo", true), one("normal", false)]);
    if (texSeq !== seq || !a || !n) { disposeTexCpu(a); disposeTexCpu(n); return false; }
    GROUND.uGA.value = a; GROUND.uGN.value = n;
    G.doc.layers.slice(0, NL).forEach((l, i) => { GROUND.uTile.value[i] = l.tile_m || 3; });
    const near = G.doc.near_m?.desk; if (near) GROUND.uNear.value.set(near[0], near[1]);
    GROUND.uTex.value = 1;
    return true;
  })().catch((e) => { console.warn("game: ground textures", e); return false; }));
}

const V = "attribute vec2 pd;\nvarying float vPd; varying float vPl;\nattribute vec4 lu;\nattribute vec4 gw0;\nattribute vec4 gw1;\nvarying vec4 vLu;\nvarying vec4 vW0;\nvarying vec4 vW1;\nvarying vec3 vWP;\nvarying vec3 vWN;\nvarying vec3 vEP; varying vec3 vTP;";
const FR = `varying float vPd; varying float vPl;\nvarying vec4 vLu;\nvarying vec4 vW0;\nvarying vec4 vW1;\nvarying vec3 vWP;\nvarying vec3 vWN;\nvarying vec3 vEP; varying vec3 vTP;
uniform sampler2D uShore; uniform float uShoreOn, uBankOn;
uniform float uMirror; uniform float uStubble; uniform float uTime; uniform float uTex; uniform float uCover;
uniform highp sampler2DArray uGA; uniform highp sampler2DArray uGN; uniform vec2 uNear; uniform float uTile[${NL}];
${SKY_GLSL}${OPEN_WATER}
uniform float uNight;
uniform float uRows; uniform vec3 uRowSoil; uniform float uGeo; uniform float uLand; uniform vec4 uWoodC[4]; uniform float uWoodS; vec3 uWood; float rowsAt; /* (the wood's colour here and how far the region has tree crops in rows, between the tile's corners) */ const vec3 uSeaC = vec3(${reflectance("#3f7fa6").map((v) => v.toFixed(4)).join(", ")}); // (country.json's sea)
vec3 gN; float gR; vec3 gE; float gWet; float gMir = 0.0; float gOpen = 0.0; float gShore = 0.0; float gBare = 0.0;
float gh(vec2 p) { uvec2 q = uvec2(ivec2(floor(p * 8.0 + 0.5))) * uvec2(0x9E3779B1u, 0x85EBCA77u); uint h = q.x ^ q.y; h ^= h >> 15; h *= 0xC2B2AE3Du; h ^= h >> 13; return float(h >> 8) / 16777216.0; } // (whole numbers, the same on every graphics chip and in pondAt below: the feet and the plants ask where the drawn water is)
float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gh(i), gh(i + vec2(1.0, 0.0)), f.x), mix(gh(i + vec2(0.0, 1.0)), gh(i + vec2(1.0, 1.0)), f.x), f.y); }
// one layer, two scales blended by a noise (no visible tiling), albedo+roughness; normals in the real look only
void layer(int i, float w, vec2 p, vec2 gx, vec2 gy, float mixv, inout vec4 A, inout vec3 N) {
  if (w < 0.02) return;
  float t = 1.0 / uTile[i]; vec2 u1 = p * t, u2 = vec2(p.y, -p.x) * t * 0.37 + 0.31;
  vec4 a = mix(textureGrad(uGA, vec3(u1, float(i)), gx * t, gy * t), textureGrad(uGA, vec3(u2, float(i)), gx * t * 0.37, gy * t * 0.37), mixv);
  A += w * a;
#ifdef STANDARD
  vec3 n = textureGrad(uGN, vec3(u1, float(i)), gx * t, gy * t).xyz * 2.0 - 1.0;
  N += w * vec3(n.x, n.z, -n.y); // (tangent x = east, y up in the image = north: world y up)
#endif
}
vec3 paint(vec3 base) {
  { vec2 wq = clamp(vTP.xz * uWoodS, 0.0, 1.0); vec4 w = mix(mix(uWoodC[0], uWoodC[1], wq.x), mix(uWoodC[2], uWoodC[3], wq.x), wq.y); uWood = w.rgb; rowsAt = w.a; }
  // the shore of the sea (shore.js): d m from its line, over it land. There the sea's cells colour no land and the land's no water (rivers and ponds keep their own rule)
  float sd0 = 999.0, sandy = 0.0, muddy = 0.0, rocky = 0.0;
  if (uShoreOn > 0.5) { vec4 s = texture2D(uShore, (vTP.xz * 256.0 + 1.0) / vec2(258.0, 516.0)); if (s.b < (s.r < 0.5 ? 0.5 : 0.01)) { /* (sea up to half way into a river: shore.js shoreAt) */ sd0 = s.r * 255.0 - 128.0; rocky = max(0.0, s.g + s.a - 1.0); sandy = s.g - rocky; muddy = s.a - rocky; gShore = 1.0 - smoothstep(112.0, 124.0, sd0); /* (as far inland as a cell of sea tints the ground) */ } }
  float seaW = gShore * smoothstep(1.5, -1.5, sd0) * (1.0 - smoothstep(uShoreOn > 1.5 ? 8.0 : 0.5, uShoreOn > 1.5 ? 10.0 : 1.0, vTP.y));
  if (gShore > 0.0 && vLu.w > 0.01) base = mix(base, vLu.w < 0.9 ? clamp((base - uSeaC * vLu.w) / (1.0 - vLu.w), uWood * 0.6, vec3(0.6)) : uWood, gShore * (1.0 - seaW));
  // ponds and rivers colour their own ground only: what lies beside them keeps its colour up to the bank
  { float o = max(vLu.w - vPd, 0.0) * (1.0 - gShore), s = o + vPd; if (s > 0.01) base = s < 0.9 ? clamp((base - vec3(${reflectance("#4a8fb8").map((v) => v.toFixed(4)).join(", ")}) * o - vec3(${reflectance("#5e9fa0").map((v) => v.toFixed(4)).join(", ")}) * vPd) / (1.0 - s), uWood * 0.6, vec3(0.6)) : uWood; }
  // a lake or a wide river by its own bank (shore.js bankOf), where no sea is near: the class's cells of 100 m made its shore a stair
  float bankOn = 0.0, bm = 0.0, cw = vLu.w; if (uBankOn > 0.5) { vec2 b = texture2D(uShore, (vTP.xz * 256.0 + vec2(1.0, 259.0)) / vec2(258.0, 516.0)).rg; bankOn = b.g * (1.0 - gShore); bm = b.r * 255.0 - 128.0; cw = mix(cw, smoothstep(1.5, -1.5, bm), bankOn); }
  float drawn = bankOn * smoothstep(5.0, 9.0, vTP.y); // (by a reservoir, not in the deltas: its level rises and falls, so no field is laid out there, and a rim of bare ground runs along it)
  gN = normalize(vWN); gR = 0.92; gE = vec3(0.0); gWet = 0.0;
  vec2 p = vWP.xz; float far = clamp(1.0 - length(fwidth(p)) / 3.0, 0.0, 1.0);
  float dist = length(cameraPosition - vWP);
  float near = uTex * (1.0 - smoothstep(uNear.x, uNear.y, dist));
  if ((far <= 0.0 || vLu.x + vLu.y + vLu.z < 0.02) && near <= 0.0 && max(vLu.w, cw) < 0.02 && gShore <= 0.0) return base;
  float slope = 1.0 - clamp(vWN.y, 0.0, 1.0);
  // what is laid on as a picture (crowns, soil, grass) comes from the side where the ground is steeper than ~45°: from above it was drawn out into streaks down a cliff. (The change runs along a ragged line)
  vec3 fN = abs(normalize(cross(dFdx(vEP), dFdy(vEP)) + vec3(0.0, 0.0, 1e-12)) * mat3(viewMatrix)); // (the face's own: the smooth one is a slope's, not its cliff's; from the eye: 122 km from the origin a place in the world is known to 8 mm, two pixels had the same one and no normal: dark dots on Phú Quốc's sand)
  vec2 pc = fN.y < 0.7 + 0.12 * (gn((vWP.xz + vWP.y) / 2.0) - 0.5) ? vec2(fN.x > fN.z ? vWP.z : vWP.x, vWP.y) : p;
  vec2 pb = p + 14.0 * sin(p.yx / 53.0) + 5.0 * sin(p.yx / 17.0), blk = floor(pb / 190.0); /* (the blocks' borders wind a little: ruled lines 190 m long lay over the fields. gpu.js has the same) */ float a = gh(blk) * 1.57; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a)); vec2 q = R * p;
  // flat fields: plots in blocks (each block turned its own way), bunds between them, a canal along each block's edge
  vec2 sz = vec2(24.0 + 10.0 * gh(blk + 3.0), 15.0 + 6.0 * gh(blk + 7.0)), cell = floor(q / sz), f = fract(q / sz) * sz;
  float h = gh(cell + blk * 17.0), bund = 1.0 - smoothstep(0.12, 0.45 + 0.6 * uMirror * min(length(fwidth(p)), 2.5), min(min(f.x, sz.x - f.x), min(f.y, sz.y - f.y))); // (bunds ~0.4 m: thin)
  vec2 e = abs(fract(pb / 190.0) - 0.5) * 190.0; float canal = smoothstep(93.0, 94.2, max(e.x, e.y));
  // slopes: contour terraces (bands of ~1.6 m height), segments along each band
  float band = vWP.y / 1.6, bf = fract(band) , seg = gh(vec2(floor(band), floor(dot(p, vec2(0.7, 0.7)) / 30.0)));
  float terr = smoothstep(0.015, 0.05, slope) * (1.0 - uGeo), tb = 1.0 - smoothstep(0.0, 0.14, min(bf, 1.0 - bf) * 1.6);
  h = mix(h, seg, terr); bund = mix(bund, tb, terr); canal *= (1.0 - terr) * (1.0 - drawn); bund *= 1.0 - drawn; /* (nor the bunds of plots that are not there: two dark lines ran to a lake's shore) */
  // ponds (class 9): each some 40 × 70 m behind banks of earth and grass, a ditch along each block's edge; one in eight is drained
  float pxl = length(fwidth(p)), pondW = vPd <= 0.0 ? 0.0 : smoothstep(0.42, 0.5, vPd + (gn(p / 37.0) + 0.4 * gn(p / 11.0) - 0.7) * 1.8 * vPd * (1.0 - vPd)), pondIn = 0.0, pondH = 0.0;
  if (pondW > 0.0) {
    vec2 ps = vec2(36.0 + 20.0 * gh(blk + 23.0), 60.0 + 34.0 * gh(blk + 29.0)), pf = fract(q / ps) * ps; pondH = gh(floor(q / ps) + blk * 5.0);
    float wide = 1.5 + 0.7 * gn(p / 5.0), aa = 0.4 + 0.7 * pxl, me = max(e.x, e.y), in1 = smoothstep(wide, wide + aa, min(min(pf.x, ps.x - pf.x), min(pf.y, ps.y - pf.y))) * (1.0 - smoothstep(86.0 - aa, 86.0, me + 0.8 * gn(p / 4.0))), ditch = smoothstep(89.5, 89.5 + aa, me + 0.8 * gn(p / 6.0));
    pondIn = max(in1 * max(step(pondH, 0.875), smoothstep(0.62, 0.66, gn(p / 7.0) * 0.7 + gn(p / 2.6) * 0.3)), ditch); vec3 earth = mix(vec3(0.21, 0.165, 0.105) * (0.8 + 0.4 * gn(p / 3.0)), uWood * 1.15, smoothstep(0.35, 0.65, gn(p / 8.0) * 0.7 + gn(p / 2.0) * 0.3) * (1.0 - in1));
    base = mix(base, mix(earth, mix(vec3(0.23, 0.2, 0.155), vec3(0.3, 0.27, 0.215), gn(p / 5.0)) * (0.85 + 0.3 * gn(p / 1.3)), in1), pondW); // (a drained one: pale wet mud with puddles, not its banks' grass and earth)
  }
  vec3 water = vec3(0.55, 0.68, 0.72), bundC = vec3(0.36, 0.45, 0.22);
  float flood = uMirror * step(0.35, h) * (1.0 - drawn), cut = uStubble * step(0.5, h);
  float h2 = gh(cell * 2.7 + blk * 5.0 + 11.0);
  vec3 riceB = base * (0.84 + 0.3 * h) * mix(vec3(1.0), vec3(0.9, 1.05, 0.86), h2 * h2); // (plot to plot: each farmer's own day and seed: lighter, darker, a touch greener)
  // a standing crop: rows along the plot's own axis, and the wind's sheen running over it (brighter where the
  // panicles bend towards the sun), fading out where they would alias
  float rows = gn(vec2(q.x * 0.06, q.y * 1.6)) - 0.5, sheen = smoothstep(0.5, 0.9, gn(p / 16.0 + vec2(uTime * 0.7, uTime * 0.25)));
  riceB *= 1.0 + (0.07 * rows + 0.13 * sheen) * far * (1.0 - uMirror);
  vec3 rice = riceB;
  rice = mix(rice, water * (0.9 + 0.2 * h), flood);                          // flooded plots mirror the sky
  rice = mix(rice, vec3(0.62, 0.52, 0.34) * (0.78 + 0.4 * h2), cut);     // cut plots: straw and mud, wetter or drier
  float bw = 0.18 + 0.5 * max(uMirror, uStubble); // (a standing crop hides its bunds: only a line of darker green shows)
  rice = mix(mix(rice, bundC, bund * bw), water * 0.8, canal); rice = mix(rice, base, drawn);
  vec3 field = base * (0.78 + 0.44 * gh(cell * 1.3 + 5.0));
  field = mix(field, field * (0.72 + 0.28 * step(0.5, fract(vWP.y / 0.9))), terr);             // rows along the contours
  field = mix(field, bundC, bund * 0.5);
  field = mix(base * (0.8 + 0.4 * (gn(p / 19.0) * 0.6 + gn(p / 6.0) * 0.4)), field, clamp(vPl / max(vLu.y, 0.01), 0.0, 1.0) * (1.0 - drawn)); // (plots only where the land cover saw crops: a ruled grid lay over every grassy hill and rocky island)
  // forest: a canopy of crowns (~6 m) with darker gaps between them, lit by its own relief (the crowns' normals)
  float cr0 = gn(pc / 6.0) * 0.65 + gn(pc / 2.6) * 0.35, crx = gn((pc + vec2(1.2, 0.0)) / 6.0) * 0.65 + gn((pc + vec2(1.2, 0.0)) / 2.6) * 0.35, crz = gn((pc + vec2(0.0, 1.2)) / 6.0) * 0.65 + gn((pc + vec2(0.0, 1.2)) / 2.6) * 0.35;
  vec3 forest = base * (0.55 + 0.75 * smoothstep(0.25, 0.75, cr0)) * (0.85 + 0.3 * gn(pc / 23.0));
  vec3 crownN = normalize(vec3(-(crx - cr0) * 6.0, 1.0, -(crz - cr0) * 6.0));
  float rowsW = uRows > 0.0 ? rowsAt * (1.0 - smoothstep(0.012, 0.035, slope)) : 0.0; // (the crops on the plateaus' gentle ground; the ranges' steep forest stays a canopy)
  if (rowsW > 0.0) { // (a region's tree crops, ground.json rows: coffee in rows uRows m apart, bare soil between, along each block's axis)
    vec2 rq = q / uRows; float row = floor(rq.y), ay = abs(fract(rq.y) - 0.5);
    float w = 0.3 + 0.13 * gn(vec2(rq.x * 2.2, row * 3.1)) - 0.25 * step(0.95, gh(vec2(floor(rq.x * 0.7), row))); // (a lumpy hedge of bushes, a gap now and then)
    float crown = 1.0 - smoothstep(w, w + 0.07, ay), aa = clamp(1.6 - length(fwidth(rq)) * 2.0, 0.0, 1.0);
    vec3 bushC = base * (0.34 + 0.26 * gn(vec2(rq.x * 3.0, row)) + 0.22 * (1.0 - ay / max(w, 0.05))); // (rounded: lighter along the hedge's top)
    vec3 rowsC = mix(uRowSoil * (0.8 + 0.3 * gn(p / 7.0)), bushC, mix(0.6, crown, aa));
    rowsC = mix(rowsC, uRowSoil * (0.85 + 0.2 * gn(p / 5.0)), 0.75 * (1.0 - drawn) * smoothstep(93.4, 94.0, max(e.x, e.y))); // (a farm track along each block's edge: the rows turn there)
    forest = mix(forest, rowsC, rowsW);
    crownN = normalize(mix(crownN, mix(vec3(0.0, 1.0, 0.0), crownN, crown * aa), rowsW));
  }
  // terraces on slopes: each band's lower part is its riser (steep, earth), the rest its tread (level, the crop)
  vec2 sd = length(vWN.xz) > 1e-3 ? normalize(vWN.xz) : vec2(0.0);
  float riser = (1.0 - smoothstep(0.0, 0.22, bf)) * terr;
  vec3 stepN = normalize(mix(vec3(0.0, 1.0, 0.0), vec3(sd.x * 1.6, 0.35, sd.y * 1.6), riser));
  vec3 c = base * (1.0 - vLu.x - vLu.y - vLu.z) + rice * vLu.x + field * vLu.y + forest * vLu.z;
  vec3 col = mix(base, c, far);
  // forest past the crowns' detail (a pixel over ~1 m): stands and gaps of ~30 m, then their mean, a shade darker than
  // the palette (a closed canopy, not a lawn under scattered trees)
  float px = length(fwidth(p)), farF = smoothstep(0.6, 3.0, px), aa2 = 1.0 - smoothstep(12.0, 45.0, px);
  float st = gn(pc / 30.0) * 0.7 + gn(pc / 11.0) * 0.3, stx = gn((pc + vec2(6.0, 0.0)) / 30.0) * 0.7 + gn((pc + vec2(6.0, 0.0)) / 11.0) * 0.3, stz = gn((pc + vec2(0.0, 6.0)) / 30.0) * 0.7 + gn((pc + vec2(0.0, 6.0)) / 11.0) * 0.3;
  vec3 forFar = mix(base * mix(0.66, 0.42 + 0.5 * st, aa2), mix(uRowSoil, base * 0.6, 0.6), rowsW);
  col = mix(col, forFar, vLu.z * farF);
  gN = normalize(mix(gN, normalize(gN + vec3(-(stx - st), 0.0, -(stz - st)) * 3.0), vLu.z * farF * aa2));
  // relief in the lighting (both looks): the crowns of a forest, the risers and treads of a terrace
  gN = normalize(mix(gN, mix(gN, crownN, 0.85), vLu.z * far));
  gN = normalize(mix(gN, stepN, (vLu.x + vPl) * terr * far));
  col *= 1.0 - 0.18 * riser * (vLu.x + vPl) * far; // (a riser's bare earth, a shade darker than the crop above it)
  // water: the class's (rivers, ponds) + flooded paddies + canals, near the camera (the far paint stands for it)
  float open = max(cw - vPd * (1.0 - bankOn), 0.0), lie = max(1.0 - smoothstep(0.012, 0.022, slope), bankOn * smoothstep(0.0, 0.35, open)); /* (the lake's own water, not the fields' canals: one ran up its bank as a blue strip) */ open += (gn(p / 37.0) + 0.4 * gn(p / 11.0) - 0.7) * open * (1.0 - open); // (its edge winds: the cells' own were right angles)
  float wet = clamp(open + vLu.x * max(flood * (1.0 - 0.9 * bund), canal), 0.0, 1.0);
  wet = max(smoothstep(0.35, 0.6, wet), pondW * pondIn) * lie; // (level, with a shore: the land data's 100 m cells of water ran up the hillsides)
  gOpen = uLand > 0.5 ? smoothstep(0.35, 0.6, open) * lie : 0.0; // (the class's own water is open water like the sheet and the rivers: two shades lay side by side)
  if (gShore > 0.0) {
    wet = mix(wet, max(seaW, max(pondW * pondIn, smoothstep(0.35, 0.6, vLu.x * max(flood * (1.0 - 0.9 * bund), canal))) * (1.0 - smoothstep(0.012, 0.022, slope))), gShore); gOpen = uLand > 0.5 ? mix(gOpen, seaW, gShore) : 0.0;
  }
  if (near > 0.0) {
    vec2 gx = dFdx(pc), gy = dFdy(pc); vec4 A = vec4(0.0); vec3 N = vec3(0.0); float mv = smoothstep(0.3, 0.7, gn(pc / 9.0));
    layer(0, vW0.x, pc, gx, gy, mv, A, N); layer(1, vW0.y, pc, gx, gy, mv, A, N); layer(2, vW0.z, pc, gx, gy, mv, A, N); layer(3, vW0.w, pc, gx, gy, mv, A, N);
    layer(4, vW1.x, pc, gx, gy, mv, A, N); layer(5, vW1.y, pc, gx, gy, mv, A, N); layer(6, vW1.z, pc, gx, gy, mv, A, N); layer(7, vW1.w, pc, gx, gy, mv, A, N);
    float sw = vW0.x + vW0.y + vW0.z + vW0.w + vW1.x + vW1.y + vW1.z + vW1.w;
    if (sw > 0.05) {
      A /= sw; vec3 alb = A.rgb * (0.88 + 0.24 * gn(pc / 13.0));            // (a slow mottle over the tiles)
      // a paddy reads as its canopy past the cover plants' ring (cover.js uCover; 0 = no plants: the canopy all along):
      // the grass layer's blades at the stage's colour; inside it mud with the plants on it, straw on cut plots; the
      // bunds grassed (flooded plots: the water below)
      vec3 riceN = alb, forN = alb, gr = alb, grM = vec3(0.1);
      if (vLu.x + vLu.z > 0.02) { float tg = 1.0 / uTile[4]; gr = textureGrad(uGA, vec3(pc * tg, 4.0), gx * tg, gy * tg).rgb; grM = textureLod(uGA, vec3(0.5, 0.5, 4.0), 20.0).rgb; }
      // a forest is its canopy seen from afar (the far paint, with the grass layer's grain); the floor only under it
      if (vLu.z > 0.02) forN = mix(alb, forest * gr / max(grM, vec3(0.005)), smoothstep(35.0, 90.0, dist));
      if (vLu.x > 0.02) {
        float canopy = uCover > 0.0 ? smoothstep(uCover * 0.7, uCover, dist) : 1.0;
        riceN = mix(alb, riceB * gr / max(grM, vec3(0.005)), canopy * (1.0 - cut));
        riceN = mix(riceN, riceB * vec3(0.95, 0.85, 0.62) * (0.7 + 0.45 * gr / max(grM, vec3(0.005))), cut * 0.85); // (cut plots: straw stubble over the mud, near the stage's colour: no checkerboard of bare mud)
        riceN = mix(riceN, gr * 0.9, bund * bw);
      }
      // fields keep the far paint's pattern (plots, rows along the contours, terrace bands, bunds) over the texture
      vec3 fieldN = alb * clamp(dot(field, vec3(0.333)) / max(dot(base, vec3(0.333)), 0.01), 0.55, 1.35);
      vec3 nearC = mix(mix(mix(alb, fieldN, vLu.y), forN, vLu.z / max(1.0 - vLu.x, 0.01)), riceN, vLu.x);
      nearC = mix(nearC, base * clamp(dot(alb, vec3(3.3)), 0.6, 1.5), pondW); // (a pond's banks keep their earth and grass)
      col = mix(col, nearC, near);
#ifdef STANDARD
      gN = normalize(mix(gN, normalize(gN + vec3(N.x, 0.0, N.z) / sw * 1.2), near));
#endif
      gR = mix(gR, A.a, near);
    }
  }
  if (gShore > 0.0 && seaW < 1.0) { // sand or mud by what the shore is made of (shore.js), darker where the waves reach; rock where it is steep
    float n1 = gn(p / 9.0), n2 = gn(p / 2.3), low = 1.0 - smoothstep(4.0, 7.0, vTP.y);
    float strip = low * (1.0 - smoothstep(30.0, 44.0, sd0 + (n1 - 0.5) * 16.0)) * smoothstep(0.75, 0.9, fN.y), rk = smoothstep(0.35, 0.65, rocky * 1.6 + n1 * 0.5 - 0.3), left = (1.0 - rk) / max(1.0 - rocky, 0.05), sandW = min(1.0, sandy * left) * strip, mudW = min(1.0, muddy * left) * strip; // (a shore partly of rock: rocks here and there, sand or mud between them)
    float rockW = max(rk * low * (1.0 - smoothstep(9.0, 20.0, sd0 + (n1 - 0.5) * 14.0)), (1.0 - smoothstep(0.72, 0.86, fN.y)) * (1.0 - smoothstep(25.0, 45.0, sd0)) * (1.0 - smoothstep(12.0, 25.0, vTP.y)));
    vec3 grain = vec3(1.0); if (near > 0.0) { float ts = 1.0 / uTile[3]; grain = mix(grain, textureGrad(uGA, vec3(pc * ts, 3.0), dFdx(pc) * ts, dFdy(pc) * ts).rgb / max(textureLod(uGA, vec3(0.5, 0.5, 3.0), 20.0).rgb, vec3(0.02)), near); }
    col = mix(col, vec3(0.52, 0.44, 0.30) * (0.9 + 0.12 * n1 + 0.08 * n2) * grain * mix(0.62, 1.0, smoothstep(1.0, 9.0, sd0 + (n2 - 0.5) * 3.0)), sandW);
    col = mix(col, vec3(0.13, 0.11, 0.085) * (0.75 + 0.3 * n1 + 0.2 * n2) * mix(0.6, 1.0, smoothstep(1.0, 14.0, sd0)), mudW);
    col = mix(col, vec3(0.17, 0.16, 0.14) * (0.6 + 0.5 * gn(pc / 1.7) + 0.3 * gn(pc / 6.0)) * mix(1.0, mix(0.55, 1.0, smoothstep(0.5, 6.0, sd0 + (n2 - 0.5) * 3.0)), rk), rockW);
    gBare = max(max(sandW, mudW), rockW);
  }
  if (drawn > 0.01) {
    float n1 = gn(p / 9.0), rim = drawn * (1.0 - smoothstep(4.0, 10.0, bm + (n1 - 0.5) * 7.0)) * 0.9;
    col = mix(col, vec3(0.33, 0.26, 0.175) * (0.8 + 0.25 * n1 + 0.12 * gn(p / 1.9)) * mix(0.6, 1.0, smoothstep(0.0, 5.0, bm)), rim); gBare = max(gBare, rim);
  }
  if (wet > 0.01) {
    float fade = clamp(1.0 - dist / 260.0, 0.0, 1.0);
    float t = uTime;
    float dx = cos(p.x * 0.9 + t * 1.3) * 0.5 + cos((p.x + p.y) * 2.3 + t * 2.1) * 0.35 + cos((p.x - p.y) * 4.1 - t * 2.9) * 0.2;
    float dz = cos(p.y * 0.8 - t * 1.1) * 0.5 + cos((p.x + p.y) * 2.3 + t * 2.1) * 0.35 - cos((p.x - p.y) * 4.1 - t * 2.9) * 0.2;
    vec3 n = normalize(vec3(-dx * 0.05 * fade, 1.0, -dz * 0.05 * fade)), v = normalize(cameraPosition - vWP);
    float fr = mix(0.06, 0.13, pondW * (1.0 - gOpen)); fr += (1.0 - fr) * pow(1.0 - max(dot(n, v), 0.0), 3.2); gMir = fr * wet; // (steeper than bare Fresnel: small waves turn their faces to the eye)
    vec3 r = reflect(-v, n), deep = mix(vec3(0.035, 0.105, 0.085), vec3(0.02, 0.035, 0.04), uNight);
    float still = clamp(max(pondW, vLu.x) * (1.0 - gOpen), 0.0, 1.0); deep = mix(deep, mix(vec3(0.05, 0.078, 0.058), vec3(0.088, 0.11, 0.076), mix(h, pondH, pondW)), still * (1.0 - 0.85 * uNight)); /* (still water over mud, full of algae: grey-green, no river's blue; brown under the sky's blue was violet) */
    vec3 under = mix(deep, col * 0.3, 0.35); // (muddy shallow water: some of the bottom shows)
    col = mix(col, under, wet);
    gE = lookSky(r) * fr * wet * mix(1.0, 0.35, uNight);
    gR = mix(gR, 1.0, wet); gN = mix(gN, n, wet); gWet = wet;
  }
  return col;
}`;

// the land from afar, in the role-play (its colours: landPalette): it differs from slope to slope and plot to plot, a closed canopy on wooded hills
const LAND = `
if (uLand > 0.5) {
  vec2 p = vWP.xz + vWP.y * vec2(0.6, 0.35); float dist = length(cameraPosition - vWP), px = length(fwidth(p)), v = gn(p / 140.0) * 0.6 + gn(p / 47.0) * 0.4, up = 1.0 - clamp(vWN.y, 0.0, 1.0);
  float dry = vLu.w * (1.0 - gWet) * (1.0 - gShore), wood = clamp(vLu.z + dry * smoothstep(0.012, 0.03, up), 0.0, 1.0), k = clamp(vLu.x + vLu.y + wood, 0.0, 1.0) * smoothstep(20.0, 60.0, dist) * (1.0 - gWet) * (1.0 - gBare);
  vec3 land = mix(diffuseColor.rgb, uWood, dry);
  float cr = mix(0.5, gn(p / 11.0) * 0.6 + gn(p / 4.7) * 0.4, clamp(1.7 - px * 0.35, 0.0, 1.0)), st = gn(p / 38.0); // (crowns and stands, as long as a pixel can hold them)
  land *= mix(vec3(1.0), mix(vec3(0.76, 0.84, 0.92), vec3(1.24, 1.16, 1.08), v), k);
  land *= mix(1.0, mix(0.5, 1.5, smoothstep(0.2, 0.8, cr * 0.7 + st * 0.3)), wood * k);
  float turf = max((vLu.z + vLu.y) * (1.0 - smoothstep(45.0, 75.0, dist)), wood) * (1.0 - gWet) * (1.0 - gBare); // (between the blades: turf, not bare earth)
  diffuseColor.rgb = mix(land, uWood * (0.7 + 0.7 * gn(p * 1.7)) , 0.72 * turf * smoothstep(0.25, 0.6, gn(p / 3.1) * 0.5 + 0.35));
}`;
/** The land's colours in a region (vehmix's) this month (1 … 12): {class: "#rrggbb"}, linear shares as the vertex colours are, from the
 *  satellite's (ground.json land), the red by the month's NDVI. LIFT and DEEP are chosen by eye: a sunlit slope is brighter and
 *  clearer than the year's median seen through the air from above. Rice keeps its stage's colour. Pure. */
const LIFT = 1.5, DEEP = 1.7;
export function landPalette(doc, region, month) {
  const R = doc.land?.regions, L = R?.[region] || R?.red_river; if (!L) return {};
  const of = (c) => L.classes[c] || (c === 5 && L.classes[4] ? L.classes[4].map((v, i) => (v + (L.classes[6] || L.classes[4])[i]) / 2) : c === 15 ? L.classes[6] : null), out = {};
  for (const c of [3, 4, 5, 6, 11, 12, 13, 15]) {
    const e = of(c); if (!e) continue;
    const l = 0.2126 * e[0] + 0.7152 * e[1] + 0.0722 * e[2], red = c === 13 ? 1 : 1 + (L.red[month - 1] - 1) * (c === 4 || c === 12 ? 0.2 : 0.4); // (the month's share is tempered: its NDVI has the fallow paddies in it)
    out[c] = screenCode(e.map((v, i) => l * (v / l) ** DEEP * LIFT * (i ? 1 : red)));
  }
  return out;
}

/** Patch a terrain material (MeshLambertMaterial with vertexColors) to paint the ground; geometry needs lu, gw0, gw1 (and pd, where ponds lie);
 *  rows: the region's tree-crop rows ({m, soil}, classWeights W.rows) or null; geo: the terraces are geometry here
 *  (cover.js), no painted bands; wood: the role-play's wooded slope, "#rrggbb" (landPalette), without it the 2.5D map's plain land; corners: {s: tiles of 6.4 km a side, woods: four such colours,
 *  rows: has each of the four regions rows} where they differ. */
export function groundMaterial(m, rows = null, geo = false, wood = null, shore = null, coarse = false, corners = null, bank = null) {
  let tex = null; if (shore || bank) { const Q = SHORE_W * SHORE_W, d = new Uint8Array(8 * Q); if (shore) for (let i = 0; i < Q; i++) { d[4 * i] = shore.d[i]; d[4 * i + 1] = shore.sand[i]; d[4 * i + 2] = shore.river[i]; d[4 * i + 3] = shore.mud[i]; } if (bank) for (let i = 0; i < Q; i++) { d[4 * (Q + i)] = bank.d[i]; d[4 * (Q + i) + 1] = bank.on[i]; } tex = new DataTexture(d, SHORE_W, 2 * SHORE_W, RGBAFormat); /* (the sea's shore, under it the lakes' banks: one texture unit) */ tex.magFilter = tex.minFilter = LinearFilter; tex.needsUpdate = true; m.addEventListener("dispose", () => tex.dispose()); }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, GROUND, SKYU, { skClock, uShore: { value: tex }, uBankOn: { value: bank ? 1 : 0 }, uShoreOn: { value: !shore ? 0 : coarse ? 2 : 1 /* (far off, in cells of 100 m, the ground rises from the line at once: the sea lies on it) */ }, uRows: { value: rows?.m || 0 }, uRowSoil: { value: new Color(rows?.soil || "#000000") }, uGeo: { value: geo ? 1 : 0 }, uLand: { value: wood ? 1 : 0 }, uWoodS: { value: 1 / (corners?.s || 1) }, uWoodC: { value: [0, 1, 2, 3].map((q) => new Vector4(...reflectance(corners?.woods[q] || wood || "#5a7147"), corners ? +corners.rows[q] : 1)) } }); // (rows: the tile's region's, classWeights)
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\n" + V)
      .replace("#include <project_vertex>", "#include <project_vertex>\nvEP = mvPosition.xyz; vLu = lu; vPd = pd.x; vPl = pd.y; vW0 = gw0; vW1 = gw1; vWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal); vTP = vec3(transformed.x / 6400.0, transformed.y, transformed.z / 6400.0);");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\n" + FR)
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = paint(diffuseColor.rgb);" + LAND)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = gR;")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += gE;");
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", "if (gOpen > 0.0) { float m; vec3 e = vWP - cameraPosition; outgoingLight = mix(outgoingLight, openWater(vWP, normalize(e), length(e), m), gOpen); gMir = mix(gMir, m, gOpen); }\n#include <opaque_fragment>\ngl_FragColor.a *= 1.0 - gMir * skMask;"); // (post.js SSR: the water's mask)
  };
  m.customProgramCacheKey = () => "ground12";
  m.userData.gm = { ...m.userData.gm, ground: { uni: GROUND, rows: rows?.m || 0, rowSoil: rows?.soil || "#000000", geo: !!geo, corners } };
  return preserveGm(m);
}
/** The rice stage of the moment (core/clock.js riceStage): flooded plots while planting, stubble at harvest and fallow. */
const fr = (v) => v - Math.floor(v), ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const gh = (x, y) => { let h = Math.imul(Math.floor(x * 8 + 0.5), 0x9e3779b1) ^ Math.imul(Math.floor(y * 8 + 0.5), 0x85ebca77); h ^= h >>> 15; h = Math.imul(h, 0xc2b2ae3d); h ^= h >>> 13; return (h >>> 8) / 16777216; };
const gn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = ss(0, 1, x - i), g = ss(0, 1, y - j); return (gh(i, j) * (1 - f) + gh(i + 1, j) * f) * (1 - g) + (gh(i, j + 1) * (1 - f) + gh(i + 1, j + 1) * f) * g; };
/** How deep the painted ponds are (m; 0: bank, drained, or none) at the world's x, z where their share is pd (groundAttrs): the shader's own ponds, term by term. A basin 1 m, a ditch 0.8 m, both with a sloping edge. Pure. */
export function pondAt(x, z, pd) {
  if (!(pd > 0) || pd + (gn(x / 37, z / 37) + 0.4 * gn(x / 11, z / 11) - 0.7) * 1.8 * pd * (1 - pd) < 0.46) return 0;
  const u = (x + 14 * Math.sin(z / 53) + 5 * Math.sin(z / 17)) / 190, v = (z + 14 * Math.sin(x / 53) + 5 * Math.sin(x / 17)) / 190, bx = Math.floor(u), by = Math.floor(v), me = Math.max(Math.abs(fr(u) - 0.5), Math.abs(fr(v) - 0.5)) * 190;
  const ditch = me + 0.8 * gn(x / 6, z / 6) - 89.5; if (ditch > 0) return 0.8 * Math.min(1, ditch / 1.2);
  const a = gh(bx, by) * 1.57, c = Math.cos(a), s = Math.sin(a), pw = 36 + 20 * gh(bx + 23, by + 23), pl = 60 + 34 * gh(bx + 29, by + 29), qx = (c * x + s * z) / pw, qy = (c * z - s * x) / pl, e = fr(qx) * pw, f = fr(qy) * pl;
  if (gh(Math.floor(qx) + bx * 5, Math.floor(qy) + by * 5) > 0.875) return 0;
  return Math.max(0, Math.min(1, (Math.min(e, pw - e, f, pl - f) - 1.5 - 0.7 * gn(x / 5, z / 5)) / 2, (86 - me - 0.8 * gn(x / 4, z / 4)) / 2));
}
export function setStage(stage) { GROUND.uMirror.value = stage === "plant" ? 1 : 0; GROUND.uStubble.value = stage === "harvest" ? 0.5 : stage === "fallow" ? 1 : 0; }
