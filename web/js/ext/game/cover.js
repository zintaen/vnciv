// real3: ground cover near the camera on the country layer: rice by stage on paddies and northern terraces, grass,
// weeds and reeds, GPU-instanced (one InstancedMesh per model and level). What grows where is data: spawn.json
// country.cover (classes, stage, slope, region → catalog ids, density, radius); the models are the catalog's
// (visualOf → the kit's "cover" pack, foliage material with wind). Deterministic: the plants of a world cell come
// from its hash, so the same ground grows the same plants when you come back. The ground shader's paddies read as
// canopy past `uCover` (ground.js), so the field goes on where the instances stop.
//
//   const cv = createCover(world, stream);  cv.update(px, py) every frame;  cv.setStage("ripe");  cv.dispose()
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, InstancedMesh, Mesh, MeshLambertMaterial, Vector3 } from "../../vendor/three/three.module.js";
import { countryRules, loadCatalog, loadDomain, visualOf } from "../../core/entities.js";
import { getAsset, levelsOf, loadPack, needLevel, WIND, windPatch } from "./assets.js";
import { GROUND, groundAttrs, groundMaterial } from "./ground.js";
import { MATTE, MATTE_DRY, SHADE, track, wear } from "./look/shade.js";
import { free } from "../../core/util.js";
import { BACKLIT, SKYU } from "./look/sky.js";

// --- Procedural Sunwind meadow grass, diverse Vietnamese wildflowers, sunflowers, reeds & lotus (GPU-instanced) ---
const FLOWER_PALETTE = [
  new Color("#fffdf5"), // xuyến chi (snow-white daisy)
  new Color("#ffd420"), // cúc vàng (vibrant marigold)
  new Color("#ffe96b"), // cúc bơ vàng sáng (sunlit buttercup)
  new Color("#ff8a3d"), // hoa đồng nội cam (warm tangerine wildflower)
  new Color("#ff708c"), // hoa hồng bụi (soft rose-coral wildflower)
];
const SUNFLOWER_TINTS = [
  new Color("#ffffff"),
  new Color("#fff5cc"),
  new Color("#ffea9e"),
  new Color("#ffe078"),
];
const GRASS_TINTS = ["#ffffff", "#eef0b8", "#dfeec4", "#f4e6b0", "#cfe6b4"].map((c) => new Color(c)); // (chosen by eye)
const STEM_TINTS = [
  new Color("#ffffff"),
  new Color("#dff6a4"),
  new Color("#c8ee88"),
  new Color("#edf9bc"),
];
const REED_TINTS = [
  new Color("#ffffff"),
  new Color("#e8ecb8"),
  new Color("#d1e2a8"),
];
const LOTUS_TINTS = [
  new Color("#ffffff"),
  new Color("#f4fff4"),
  new Color("#fff8f0"),
];
// Unscaled peak heights (m) of each procedural geometry; used in emitMeadow() to enforce EYE clearance (<= 0.96 m within 6 m)
export const MEADOW_MAX_H = [0.54, 0.45, 0.80, 0.92, 0.24, 0.40, 0.56, 0.54];

function buildRibbonBuffer(tris) {
  // tris: array of [x, y, z, nx, ny, nz, r, g, b, wx, wy] vertices (3 per triangle)
  const n = tris.length;
  const pos = new Float32Array(n * 3);
  const norm = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const wind = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const v = tris[i];
    pos[i * 3] = v[0]; pos[i * 3 + 1] = v[1]; pos[i * 3 + 2] = v[2];
    const nl = Math.hypot(v[3], v[4], v[5]) || 1;
    norm[i * 3] = v[3] / nl; norm[i * 3 + 1] = v[4] / nl; norm[i * 3 + 2] = v[5] / nl;
    col[i * 3] = v[6]; col[i * 3 + 1] = v[7]; col[i * 3 + 2] = v[8];
    wind[i * 2] = v[9]; wind[i * 2 + 1] = v[10];
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("normal", new BufferAttribute(norm, 3));
  g.setAttribute("color", new BufferAttribute(col, 3));
  g.setAttribute("wind", new BufferAttribute(wind, 2));
  g.computeBoundingSphere();
  return g;
}

/** A clump of meadow grass: n slender blades over its width; far off few broad ones (a blade under a pixel only flickers). */
function makeGrassGeo(n, w, spread) {
  const verts = [], c0 = [0.10, 0.25, 0.07], c1 = [0.27, 0.52, 0.14], c2 = [0.56, 0.72, 0.27];
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996, r = spread * Math.sqrt((i + 0.5) / n), h = 0.24 + 0.3 * h2(i, 1, 5), lean = 0.08 + 0.2 * h2(i, 2, 5), y = h2(i, 3, 5) * 6.2832, ca = Math.cos(y), sa = Math.sin(y), v = 0.8 + 0.4 * h2(i, 4, 5);
    const pt = (s, up, f, c, wx, wy) => [Math.cos(a) * r + ca * s + sa * f, up, Math.sin(a) * r - sa * s + ca * f, sa * 0.3, 0.95, ca * 0.3, c[0] * v, c[1] * v, c[2] * v, wx, wy];
    const A = pt(-w / 2, 0, 0, c0, 0, 0), B = pt(w / 2, 0, 0, c0, 0, 0), D = pt(-w * 0.4, h * 0.55, lean * 0.3, c1, 0.14, 0.08), E = pt(w * 0.4, h * 0.55, lean * 0.3, c1, 0.14, 0.08), T = pt(0, h, lean, c2, 0.36, 0.24);
    verts.push(A, B, E, A, E, D, D, E, T);
  }
  return buildRibbonBuffer(verts);
}

/** A piece of mown lawn: fine upright blades, one triangle each, as high as makeGrassGeo's before pushLawn sets them down to LAWN_M. */
function makeLawnGeo(n = 90, spread = 0.5) {
  const verts = [];
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996, r = spread * Math.sqrt((i + 0.5) / n), h = 0.24 + 0.3 * h2(i, 1, 6), lean = 0.012 + 0.03 * h2(i, 2, 6), y = h2(i, 3, 6) * 6.2832, ca = Math.cos(y), sa = Math.sin(y), v = 0.85 + 0.3 * h2(i, 4, 6), w = 0.005;
    const pt = (s, up, f, c, w1) => [Math.cos(a) * r + ca * s + sa * f, up, Math.sin(a) * r - sa * s + ca * f, sa * 0.3, 0.95, ca * 0.3, c[0] * v, c[1] * v, c[2] * v, w1, w1];
    verts.push(pt(-w, 0, 0, [0.13, 0.30, 0.08], 0), pt(w, 0, 0, [0.13, 0.30, 0.08], 0), pt(0, h, lean, [0.33, 0.57, 0.18], 0.03));
  }
  return buildRibbonBuffer(verts);
}

function pushBlossom(verts, bx, by, bz, rad, petals, petalCol, ctrCol, tiltX = 0.28, tiltYaw = 0, wBend = 0.40, wFlut = 0.28) {
  const cy = Math.cos(tiltYaw), sy = Math.sin(tiltYaw);
  const ct = Math.cos(tiltX), st = Math.sin(tiltX);
  const xform = (lx, ly, lz) => {
    const ty = ly * ct - lz * st, tz = ly * st + lz * ct;
    return [bx + lx * cy + tz * sy, by + ty, bz - lx * sy + tz * cy];
  };
  const n = xform(0, 1, 0);
  const nx = n[0] - bx, ny = n[1] - by, nz = n[2] - bz;
  const cPt = xform(0, 0.012, 0);
  const ctr = [cPt[0], cPt[1], cPt[2], nx, ny, nz, ctrCol[0], ctrCol[1], ctrCol[2], wBend, wFlut];
  for (let i = 0; i < petals; i++) {
    const a0 = (i * Math.PI * 2) / petals;
    const a1 = ((i + 0.42) * Math.PI * 2) / petals;
    const a2 = ((i - 0.42) * Math.PI * 2) / petals;
    const p1 = xform(Math.cos(a2) * rad * 0.44, 0.012, Math.sin(a2) * rad * 0.44);
    const tp = xform(Math.cos(a0) * rad, 0.028, Math.sin(a0) * rad);
    const p2 = xform(Math.cos(a1) * rad * 0.44, 0.012, Math.sin(a1) * rad * 0.44);
    verts.push(
      ctr,
      [p1[0], p1[1], p1[2], nx, ny, nz, petalCol[0], petalCol[1], petalCol[2], wBend + 0.02, wFlut + 0.02],
      [tp[0], tp[1], tp[2], nx, ny, nz, petalCol[0], petalCol[1], petalCol[2], wBend + 0.04, wFlut + 0.04],
      ctr,
      [tp[0], tp[1], tp[2], nx, ny, nz, petalCol[0], petalCol[1], petalCol[2], wBend + 0.04, wFlut + 0.04],
      [p2[0], p2[1], p2[2], nx, ny, nz, petalCol[0], petalCol[1], petalCol[2], wBend + 0.02, wFlut + 0.02],
    );
  }
}

// Blossom heads ONLY, 7 to 9 cm wide (stems & leaves live in non-flower-tinted makeFlowerStemGeo() so pink/coral tints never dye foliage)
const WILDFLOWER_STEMS = [
  [0.00, 0.00, 0.00, 0.40, 0.05, 0.045, 0.22, 0.2],
  [-0.08, 0.04, 1.8, 0.33, 0.05, 0.041, -0.28, 1.9],
  [0.07, -0.05, 3.7, 0.27, 0.04, 0.036, 0.30, 3.8],
  [-0.04, -0.08, 5.1, 0.36, 0.05, 0.040, 0.24, 5.2],
];

const SUN_STEM = [1.15, 1.68]; // a wild sunflower's stem against a meadow flower's: wider, higher

function makeWildflowerGeo() {
  const verts = [];
  for (const [ox, oz, , h, lean, rad, tiltX, tiltYaw] of WILDFLOWER_STEMS) {
    const tipX = ox + Math.cos(tiltYaw) * lean, tipZ = oz + Math.sin(tiltYaw) * lean;
    pushBlossom(verts, tipX, h, tipZ, rad, 8, [0.99, 0.99, 0.98], [1.00, 0.80, 0.16], tiltX, tiltYaw, h * 1.05, h * 0.72);
  }
  return buildRibbonBuffer(verts);
}

// Non-flower-tinted lush emerald stems & basal leaves paired cleanly under wildflowers & sunflowers
function makeFlowerStemGeo() {
  const verts = [];
  const cs0 = [0.16, 0.42, 0.11], cs1 = [0.34, 0.68, 0.19];
  for (const [ox, oz, ang, h, lean, , , tiltYaw] of WILDFLOWER_STEMS) {
    const ca = Math.cos(ang), sa = Math.sin(ang), w = 0.007;
    const tipX = ox + Math.cos(tiltYaw) * lean, tipZ = oz + Math.sin(tiltYaw) * lean;
    const p = (u, y, bx, bz, c, wx, wy) => [bx + ca * u, y, bz - sa * u, sa * 0.3, 0.92, ca * 0.3, c[0], c[1], c[2], wx, wy];
    const a = p(-w, 0, ox, oz, cs0, 0, 0), b = p(w, 0, ox, oz, cs0, 0, 0);
    const c = p(w * 0.7, h, tipX, tipZ, cs1, h * 1.0, h * 0.6), d = p(-w * 0.7, h, tipX, tipZ, cs1, h * 1.0, h * 0.6);
    verts.push(a, b, c, a, c, d);
    // Crossed stalk face so stems never vanish edge-on
    const c2 = Math.cos(ang + Math.PI / 2), s2 = Math.sin(ang + Math.PI / 2);
    const p2 = (u, y, bx, bz, cCol, wx, wy) => [bx + c2 * u, y, bz - s2 * u, s2 * 0.3, 0.92, c2 * 0.3, cCol[0], cCol[1], cCol[2], wx, wy];
    const a2 = p2(-w, 0, ox, oz, cs0, 0, 0), b2 = p2(w, 0, ox, oz, cs0, 0, 0);
    const c2v = p2(w * 0.7, h, tipX, tipZ, cs1, h * 1.0, h * 0.6), d2 = p2(-w * 0.7, h, tipX, tipZ, cs1, h * 1.0, h * 0.6);
    verts.push(a2, b2, c2v, a2, c2v, d2);
  }
  // Lush basal green leaf rosette around stem bases (peak y = 0.22m <= 0.44m)
  for (let i = 0; i < 6; i++) {
    const la = (i / 6) * Math.PI * 2 + 0.3;
    const ca = Math.cos(la), sa = Math.sin(la);
    const b0 = [ca * 0.01, 0.03, sa * 0.01, sa * 0.22, 0.95, ca * 0.22, cs0[0], cs0[1], cs0[2], 0.03, 0.02];
    const m1 = [ca * 0.07 - sa * 0.032, 0.13, sa * 0.07 + ca * 0.032, sa * 0.22, 0.95, ca * 0.22, cs1[0], cs1[1], cs1[2], 0.09, 0.06];
    const m2 = [ca * 0.07 + sa * 0.032, 0.13, sa * 0.07 - ca * 0.032, sa * 0.22, 0.95, ca * 0.22, cs1[0], cs1[1], cs1[2], 0.09, 0.06];
    const tp = [ca * 0.16, 0.19, sa * 0.16, sa * 0.22, 0.92, ca * 0.22, cs1[0], cs1[1], cs1[2], 0.16, 0.11];
    verts.push(b0, m1, tp, b0, tp, m2);
  }
  return buildRibbonBuffer(verts);
}

function makeSunflowerGeo() {
  const verts = [];
  // wild sunflowers (dã quỳ, 9 to 14 cm wide), each on the tip of a stem of makeFlowerStemGeo() as buildMeadowChunk scales it for them
  const stalks = WILDFLOWER_STEMS.map(([ox, oz, , h, lean, , , yaw], i) => [(ox + Math.cos(yaw) * lean) * SUN_STEM[0], (oz + Math.sin(yaw) * lean) * SUN_STEM[0], h * SUN_STEM[1], 0, 0, [0.07, 0.058, 0.046, 0.054][i], 0.62 - i * 0.04, yaw]);
  for (const [ox, oz, h, lx, lz, rad, tiltX, tiltYaw] of stalks) {
    // Tilted 12-petal golden sunflower head with deep chocolate seed disk
    const bx = ox + lx, by = h, bz = oz + lz;
    const cy = Math.cos(tiltYaw), sy = Math.sin(tiltYaw), ct = Math.cos(tiltX), st = Math.sin(tiltX);
    const xf = (x, y, z) => {
      const ty = y * ct - z * st, tz = y * st + z * ct;
      return [bx + x * cy + tz * sy, by + ty, bz - x * sy + tz * cy];
    };
    const nv = xf(0, 1, 0);
    const nx = nv[0] - bx, ny = nv[1] - by, nz = nv[2] - bz;
    const cTip = xf(0, 0.025, 0);
    const ctrV = [cTip[0], cTip[1], cTip[2], nx, ny, nz, 0.24, 0.12, 0.04, 0.38, 0.24];
    const petals = 12, dr = rad * 0.44;
    for (let i = 0; i < petals; i++) {
      const a0 = (i * Math.PI * 2) / petals;
      const a1 = ((i + 0.5) * Math.PI * 2) / petals;
      const a2 = ((i - 0.5) * Math.PI * 2) / petals;
      const d1 = xf(Math.cos(a2) * dr, 0.012, Math.sin(a2) * dr);
      const d2 = xf(Math.cos(a1) * dr, 0.012, Math.sin(a1) * dr);
      const p1 = xf(Math.cos(a2) * rad * 0.58, 0.004, Math.sin(a2) * rad * 0.58);
      const p2 = xf(Math.cos(a1) * rad * 0.58, 0.004, Math.sin(a1) * rad * 0.58);
      const tip = xf(Math.cos(a0) * rad, 0.018, Math.sin(a0) * rad);
      verts.push(
        ctrV,
        [d1[0], d1[1], d1[2], nx, ny, nz, 0.42, 0.20, 0.06, 0.38, 0.24],
        [d2[0], d2[1], d2[2], nx, ny, nz, 0.42, 0.20, 0.06, 0.38, 0.24],
      );
      verts.push(
        [d1[0], d1[1], d1[2], nx, ny, nz, 0.98, 0.74, 0.10, 0.40, 0.26],
        [p1[0], p1[1], p1[2], nx, ny, nz, 1.00, 0.82, 0.16, 0.42, 0.28],
        [tip[0], tip[1], tip[2], nx, ny, nz, 1.00, 0.94, 0.36, 0.44, 0.32],
        [d1[0], d1[1], d1[2], nx, ny, nz, 0.98, 0.74, 0.10, 0.40, 0.26],
        [tip[0], tip[1], tip[2], nx, ny, nz, 1.00, 0.94, 0.36, 0.44, 0.32],
        [d2[0], d2[1], d2[2], nx, ny, nz, 0.98, 0.74, 0.10, 0.40, 0.26],
        [d2[0], d2[1], d2[2], nx, ny, nz, 0.98, 0.74, 0.10, 0.40, 0.26],
        [tip[0], tip[1], tip[2], nx, ny, nz, 1.00, 0.94, 0.36, 0.44, 0.32],
        [p2[0], p2[1], p2[2], nx, ny, nz, 1.00, 0.82, 0.16, 0.42, 0.28],
      );
    }
  }
  return buildRibbonBuffer(verts);
}

function makeShoreReedGeo() {
  const verts = [];
  const stalks = [
    [0.1, 0.00, 0.00, 0.84, 0.042, 0.16, true],
    [1.6, 0.05, -0.03, 0.72, 0.038, 0.18, false],
    [3.1, -0.04, 0.04, 0.88, 0.044, 0.15, true],
    [4.4, 0.03, 0.05, 0.66, 0.036, 0.15, false],
    [5.5, -0.05, -0.04, 0.78, 0.038, 0.17, false],
  ];
  const c0 = [0.20, 0.41, 0.16], c1 = [0.38, 0.59, 0.23], c2 = [0.76, 0.72, 0.42];
  for (const [ang, ox, oz, h, w0, arch, hasPlume] of stalks) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const pt = (r, up, fwd, c, wx, wy) => [
      ox + ca * r + sa * fwd, up, oz - sa * r + ca * fwd,
      sa * 0.25, 0.96, ca * 0.25, c[0], c[1], c[2], wx, wy,
    ];
    const bL = pt(-w0 * 0.5, 0, 0, c0, 0, 0), bR = pt(w0 * 0.5, 0, 0, c0, 0, 0);
    const mL = pt(-w0 * 0.32, h * 0.56, arch * 0.4, c1, 0.24, 0.10), mR = pt(w0 * 0.32, h * 0.56, arch * 0.4, c1, 0.24, 0.10);
    const tL = pt(-w0 * 0.14, h, arch, c2, 0.52, 0.26), tR = pt(w0 * 0.14, h, arch, c2, 0.52, 0.26);
    verts.push(bL, bR, mR, bL, mR, mL, mL, mR, tR, mL, tR, tL);
    if (hasPlume) {
      // Soft cream-tan cỏ lau reed plume head
      const p0 = [0.88, 0.82, 0.62], p1 = [0.96, 0.92, 0.78];
      const q0 = pt(0, h - 0.14, arch * 0.84, p0, 0.46, 0.20);
      const qL = pt(-0.048, h - 0.04, arch * 0.96, p1, 0.52, 0.26);
      const qR = pt(0.048, h - 0.04, arch * 0.96, p1, 0.52, 0.26);
      const qT = pt(0, h + 0.03, arch * 1.04, p1, 0.56, 0.30);
      verts.push(q0, qL, qT, q0, qT, qR);
    }
  }
  return buildRibbonBuffer(verts);
}

function makeLotusGeo() {
  const verts = [];
  // 3 notched circular lotus/lily pads floating on water (y ~ 0.015..0.03)
  const pads = [
    [0.00, 0.00, 0.18, 0.4],
    [-0.24, 0.14, 0.14, 2.2],
    [0.21, 0.16, 0.12, 4.1],
  ];
  const pIn = [0.16, 0.44, 0.17], pOut = [0.34, 0.64, 0.26];
  for (const [px, pz, rad, rot] of pads) {
    const ctr = [px, 0.016, pz, 0, 1, 0, pIn[0], pIn[1], pIn[2], 0.02, 0.01];
    const segs = 7;
    for (let i = 0; i < segs; i++) {
      const a0 = rot + 0.25 + (i / segs) * (Math.PI * 2 - 0.5);
      const a1 = rot + 0.25 + ((i + 1) / segs) * (Math.PI * 2 - 0.5);
      const v0 = [px + Math.cos(a0) * rad, 0.022, pz + Math.sin(a0) * rad, 0, 1, 0, pOut[0], pOut[1], pOut[2], 0.04, 0.02];
      const v1 = [px + Math.cos(a1) * rad, 0.022, pz + Math.sin(a1) * rad, 0, 1, 0, pOut[0], pOut[1], pOut[2], 0.04, 0.02];
      verts.push(ctr, v0, v1);
    }
  }
  // Delicate pink/cream cupped lotus blossom rising above the main pad
  const bx = 0.04, by = 0.02, bz = -0.03, sh = 0.17;
  verts.push(
    [bx - 0.01, by, bz, 0, 0.9, 0.3, 0.22, 0.48, 0.18, 0.02, 0.01],
    [bx + 0.01, by, bz, 0, 0.9, 0.3, 0.22, 0.48, 0.18, 0.02, 0.01],
    [bx, by + sh, bz, 0, 0.9, 0.3, 0.36, 0.64, 0.26, 0.12, 0.08],
  );
  pushBlossom(verts, bx, by + sh, bz, 0.095, 6, [0.99, 0.72, 0.83], [0.98, 0.85, 0.32], 0.15, 0.3, 0.14, 0.10);
  return buildRibbonBuffer(verts);
}

/** Where people stand near the player: scene x, z and the reach of their feet (update() below). */
const FEET_N = 12, FEET = { uFeet: { value: Array.from({ length: FEET_N }, () => new Vector3(1e6, 1e6, 0)) } };
const WHITE = new Color("#ffffff");
function makeMeadowMat(key, rough = 0.85) {
  const m = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  m.userData.pbr = { roughness: rough, metalness: 0, env: 0.42 }; m.defines = { ...MATTE };
  m.userData.gm = { wind: WIND };
  m.onBeforeCompile = (s) => { windPatch(s); Object.assign(s.uniforms, { skSun: SKYU.skSun, skNight: SKYU.skNight }); s.uniforms.uBlades = SHADE.uBlades;
    s.fragmentShader = "uniform float uBlades;\n" + BACKLIT(s.fragmentShader).replace("#include <aomap_fragment>", "#include <aomap_fragment>\n#ifdef SHEEN\nreflectedLight.directDiffuse *= uBlades; reflectedLight.indirectDiffuse *= uBlades;\n#endif");
    // far blades draw together in light, each keeps its hue: a dark foot and a pale tip under a pixel apart only flicker
    if (key.includes("grass")) { // (trodden down where somebody stands: no blade through a foot)
      Object.assign(s.uniforms, FEET);
      s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\nuniform vec3 uFeet[${FEET_N}];`).replace("#include <project_vertex>", `#ifdef USE_INSTANCING
{ vec3 fp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz; float fk = 1.0; for (int i = 0; i < ${FEET_N}; i++) fk = min(fk, smoothstep(uFeet[i].z, uFeet[i].z + 0.12, distance(fp.xz, uFeet[i].xy))); transformed.y *= fk; }
#endif
#include <project_vertex>`);
    }
    if (key.includes("grass")) s.fragmentShader = s.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= mix(1.0, 0.36 / max(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.05), 0.75 * smoothstep(10.0, 40.0, length(vViewPosition)));"); };
  m.customProgramCacheKey = () => key;
  return track(m);
}

/**
 * What grass stands on a piece of land, one rule for the squares and the street tiles round them: "lawn" (mown: a park, a garden, a
 * traffic island, a pitch, a graveyard, and in a town every green the map says nothing of), "wild" (the country, and in a town its marshes and
 * banks) or null (paving, a court, a track, bare earth, a mapped water: none). mapped: OpenStreetMap's area there (detail/groundpaint.js KINDS) or null.
 */
export function grassOn(mapped, cls, town) {
  if (mapped === "paved" || mapped === "court" || mapped === "track" || mapped === "bare" || mapped === "water") return null;
  if (mapped === "park" || mapped === "pitch" || mapped === "cemetery") return "lawn";
  return town && cls !== 11 && cls !== 12 ? "lawn" : "wild";
}
/** Mown grass, m: the shortest and the tallest blade (Vietnam's parks: a finger to a hand's breadth). */
export const LAWN_M = [0.03, 0.08];
const BLADE_M = [0.24, 0.54]; // (makeGrassGeo's shortest and tallest)

/** Around the player: no plants within `clear` m, heights scaled from `low` at r0 to full at r1 (cover.test.mjs: within
 * 6 m no plant taller than 0.6 × a 1.6 m eye). */
/** The country class a city park's lawn counts as (country.json classes: 6 grass; spawn.json cover: the grass kind). */
export const PARK_CLS = 6;
export const EYE = { clear: 1.5, low: 0.4, r0: 3, r1: 10 };
/** A stable draw 0..1 of an integer cell and a salt. */
export const h2 = (i, j, s = 0) => {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(j + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(s + 0x165667b1, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
};
/** A weighted pick from [[id, w]…] by u in 0..1 (null = none). */
export const pickW = (list, u) => {
  let s = 0; for (const [, w] of list || []) s += w;
  let t = u * s; for (const [id, w] of list || []) { if ((t -= w) < 0) return id; }
  return null;
};

/**
 * Plan the cover around (px, py) (scene metres, x east, y north). probe: {cls(x, y) → class id | null, h(x, y) →
 * ground m | null, region(x, y) → vehmix region | null}. → Map(model → [[x, y, z, yaw, height scale]…]). Pure; node-tested.
 */
export function planCover(rules, probe, px, py, { stage = "grow", model = (id) => id } = {}) {
  const out = new Map(), R0 = rules.radius_m?.desk ?? 30, h0 = probe.h(px, py), zp = h0 == null ? null : h0 + (probe.dz ? probe.dz(px, py) : 0);
  const add = (m, x, y, z, yaw, sy = 1) => { if (!m) return; (out.get(m) || out.set(m, []).get(m)).push([x, y, z, yaw, sy]); };
  for (const k of rules.kinds || []) {
    const R = k.radius_m?.desk ?? R0, cls = new Set(k.classes || []);
    const fit = (x, y) => {
      if (probe.off?.(x, y) || !cls.has(probe.cls(x, y)) || (probe.grass && probe.grass(x, y) !== "wild")) return null; // (a mown lawn: no tufts, no weeds)
      const z = probe.h(x, y); if (z == null) return null;
      if (k.slope_min) { const zx = probe.h(x + 3, y), zy = probe.h(x, y + 3); if (zx == null || zy == null || Math.hypot(zx - z, zy - z) / 3 < k.slope_min) return null; }
      if (k.regions && !k.regions.includes(probe.region(x, y))) return null;
      return z + (probe.dz ? probe.dz(x, y) : 0); // (real3: on a terrace's tread)
    };
    if (k.layout === "grid") {
      const g = k.grid_m || 2, list = k.by_stage?.[stage] || [];
      if (!list.length) continue;
      for (let j = Math.floor((py - R) / g); j <= Math.ceil((py + R) / g); j++) for (let i = Math.floor((px - R) / g); i <= Math.ceil((px + R) / g); i++) {
        const x = (i + 0.5) * g, y = (j + 0.5) * g;
        if ((x - px) ** 2 + (y - py) ** 2 > R * R) continue;
        const z = fit(x, y); if (z == null) continue;
        // a plot of ~24 × 16 m shares one pick (a cut plot next to a standing one, as in a harvest)
        // (shorter towards the ring's edge: the field runs on into the ground's painted canopy, no wall of plants)
        // and lower around the player (EYE: never a wall of blades in front of the eye; none within 1.5 m: a bund)
        const r = Math.hypot(x - px, y - py);
        if (r < EYE.clear) continue;
        const up = r < EYE.r1 && zp != null ? Math.min(1, Math.max(0.25, 1 - (z - zp) / 1.6)) : 1; // (a tread above the feet, uphill: lower still, its blades are nearer the eye)
        add(model(pickW(list, h2(Math.floor(x / 24), Math.floor(y / 16), 7))), x, y, z, 0, up * Math.max(0.3, Math.min(1, (R - r) / (0.3 * R), EYE.low + (1 - EYE.low) * Math.min(1, Math.max(0, (r - EYE.r0) / (EYE.r1 - EYE.r0))))));
      }
    } else {
      const c = k.cell_m || 1.5, d = k.density ?? 0.5;
      for (let j = Math.floor((py - R) / c); j <= Math.ceil((py + R) / c); j++) for (let i = Math.floor((px - R) / c); i <= Math.ceil((px + R) / c); i++) {
        const x = (i + h2(i, j, 1)) * c, y = (j + h2(i, j, 2)) * c, r = Math.hypot(x - px, y - py);
        if (r > R || h2(i, j, 3) > d * (1 - (r / R) ** 2)) continue; // (thinning out towards the edge: no hard ring)
        const z = fit(x, y); if (z == null) continue;
        add(model(pickW(k.pick, h2(i, j, 4))), x, y, z, h2(i, j, 5) * 6.283);
      }
    }
  }
  return out;
}

/**
 * real3: the terraces as ground (the cover kind with `steps`: its classes, regions and slope_min say where): the ground
 * rises to the next step_m contour, a level tread then a riser, never below the tiles' ground (dz 0..step_m), faded out
 * towards radius (r0, r1: no ledge at the edge). probe as planCover's (h: the tiles' ground). → m. Pure; node-tested.
 */
export function terraceDz(k, probe, x, y, r = 0, R = Infinity) {
  if (!k?.steps || r >= R) return 0;
  const z = probe.h(x, y); if (z == null || probe.off?.(x, y) || !k.classes.includes(probe.cls(x, y))) return 0;
  const zx = probe.h(x + 3, y), zy = probe.h(x, y + 3);
  if (zx == null || zy == null || Math.hypot(zx - z, zy - z) / 3 < k.slope_min) return 0;
  if (k.regions && !k.regions.includes(probe.region(x, y))) return 0;
  const s = k.steps.step_m, f = R === Infinity ? 1 : 1 - Math.min(1, Math.max(0, (r - 0.75 * R) / (0.25 * R)));
  return (Math.ceil(z / s) * s - z) * f;
}

export function createCover(world, stream, { half = () => 0, kick = null, budgetMs = 2.5 } = {}) {
  const root = new Group(); root.name = "cover"; world.scene.add(root);
  let rules = null, stage = "grow", want = null, dead = false, ready = false, lod1 = 12;
  let lastEmit = null, lastTier = null, emitDirty = false;
  const CHUNK_M = 12, TERR_CHUNK_M = 24;
  const meshes = new Map(); // key (model@level) → InstancedMesh
  const coverChunks = new Map(); // "ci,cj" → { ci, cj, dirty, stage, count, mIdx, data }
  const terrChunks = new Map(); // "ti,tj" → { ti, tj, dirty, mesh }
  const R = () => rules?.radius_m?.desk ?? 30;
  const Rmax = () => { let m = R(); for (const k of rules?.kinds || []) m = Math.max(m, k.radius_m?.desk ?? R()); return m; };
  const M = 200, base = new URL("data/catalog/", document.baseURI).href;
  let kindCls = [], kindR = [], kindDens = [];
  const models = [], modelMap = new Map(); // model string → index in models
  const modelIdx = (id) => {
    const name = id ? visualOf(id)?.model || null : null;
    if (!name) return -1;
    let i = modelMap.get(name);
    if (i === undefined) {
      i = models.length;
      models.push({ name, name1: `${name}@1`, hasLod1: levelsOf(name).includes(1) });
      modelMap.set(name, i);
    }
    return i;
  };
  Promise.all([loadCatalog({ base }), loadDomain("flora", { base }), loadPack("cover")]).then(([, , pack]) => {
    if (dead) return;
    rules = countryRules()?.cover || null; ready = !!rules && pack.size > 0; // (no pack: no plants, the paddies stay canopy)
    lod1 = rules?.lod1_m ?? 12;
    if (ready) {
      kindCls = (rules.kinds || []).map((k) => new Set(k.classes || []));
      kindR = (rules.kinds || []).map((k) => k.radius_m?.desk ?? R());
      kindDens = (rules.kinds || []).map((k) => k.density ?? 0.5);
      GROUND.uCover.value = R(); lastEmit = null; emitDirty = true;
      if (want) api.update(...want);
      kick?.(); // (the player may stand still: no update comes)
    }
  }).catch((e) => console.warn("game: cover", e));
  // scene metres → map units (stream.F.toM inlined, one coordinate each: no array per probe, thousands a re-plan)
  const mX = (x, y) => { const f = stream.F; return stream.frame.x + (f.a * x + f.b * y + f.tx) / M; };
  const mY = (x, y) => { const f = stream.F; return stream.frame.y - (f.c * x + f.d * y + f.ty) / M; };
  // inside the scene square: a city park's lawn grows the grass kind (PARK_CLS) on the diorama's ground
  const inSq = (x, y) => { const hf = half(); return Math.abs(x) < hf && Math.abs(y) < hf; }, park = stream.inPark;
  const memo = new Map();
  const probe = {
    cls: (x, y) => (inSq(x, y) ? (park && park(x, y) != null ? PARK_CLS : null) : stream.classAt(mX(x, y), mY(x, y))),
    h: (x, y) => (inSq(x, y) ? (park ? park(x, y) : null) : (stream.heightRaw || stream.heightAt)(x, y)), // (the tiles' ground: the terraces' steps are added where planted)
    region: (x, y) => stream.regionAt?.(mX(x, y), mY(x, y)) ?? null,
    // inside the scene square (the diorama's own ground) or on a street tile's road or building: none (4 m cells, memo)
    off: (x, y) => {
      if (inSq(x, y)) return !park; // (a desktop's parks: cls and h above)
      if (stream.pondAt?.(x, y) > 0) return true; // (a ring of meadow flowers stood in the water, cut along the land cover's cells)
      const b = stream.bankAt?.(mX(x, y), mY(x, y)); if (b != null && b < 8 && (b < 0.5 || probe.h(x, y) > 7)) return true; // (nor in a lake, nor on a reservoir's bare rim: ground.js)
      const d = stream.detail; if (!d) return false;
      const k = Math.floor(x / 4) * 65536 + Math.floor(y / 4);
      if (!memo.has(k)) memo.set(k, !!(d.hit(x, y, 2) || d.nearRoad(x, y, 4) || d.rim?.(x, y)));
      return memo.get(k);
    },
  };
  probe.dz = (x, y) => api.dz(x, y);
  const towns = new Map();
  /** Most of the land within 400 m is built on (64 m cells, kept). */
  const inTown = (x, y) => {
    const k = `${Math.floor(x / 64)},${Math.floor(y / 64)}`; if (towns.has(k)) return towns.get(k);
    let n = 0, all = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const c = stream.classAt(mX(x, y) + i, mY(x, y) + j); if (c > 1) { all++; if (c === 7 || c === 8) n++; } }
    if (!all) return false; // (its tiles are not in yet)
    towns.set(k, n / all >= 0.4); return towns.get(k);
  };
  /** The sea's shore: nothing grows in it nor on its sand, and within 60 m of it no meadow flowers. */
  const byTheSea = (x, y) => { const s = stream.seaAt?.(mX(x, y), mY(x, y)); return !s || s.d >= 60 ? "" : s.d < 3 || (s.sand + s.mud + s.rock > 0.5 && s.d < 40) ? "bare" : "short"; };
  probe.grass = (x, y) => { if (inSq(x, y)) return "lawn"; const g = grassAt(x, y), s = g && byTheSea(x, y); return s === "bare" ? null : s === "short" ? "lawn" : g; };
  const grassAt = (x, y) => (grassOn(stream.detail?.ground?.(x, y) ?? null, probe.cls(x, y), inTown(x, y)));
  /** Room for a clump that reaches r m on a lawn: nothing of it hangs over paving, a house or a thing. */
  const lawnRoom = (x, y, r) => {
    if (inSq(x, y)) return !(world.block?.hit?.(x, y, r) || world.space?.occ?.hit?.(x, y, r, null, 0.05, true) || (world.space?.clear?.(x, y) ?? 9) < r);
    const d = stream.detail; if (!d?.ground) return true;
    return !d.solid?.(x, y, r) && [[r, 0], [-r, 0], [0, r], [0, -r]].every(([a, b]) => grassOn(d.ground(x + a, y + b) ?? null, 6, true));
  };
  /** The street tile there came in (or left) since the chunk was laid: its land is read again. */
  const landIn = (ch, m) => { const x = (ch.ci + 0.5) * m, y = (ch.cj + 0.5) * m; return `${!!stream.detail?.ground && stream.detail.ground(x, y) !== undefined && (stream.cutBy?.(x, y) || true)}|${stream.bornAt?.(mX(x, y), mY(x, y))}`; }; // (the country's tile too: what grew before its fine one was in stood in its ponds, squares of 12 m)
  function mesh(name, n) {
    let m = meshes.get(name);
    if (m && m.instanceMatrix.count >= n) return m;
    const a = getAsset(name);
    if (!a) return null;
    if (m) { root.remove(m); m.dispose(); }
    m = new InstancedMesh(a.geometry, a.material, Math.max(64, Math.ceil(n * 1.3)));
    if (a.depth) m.customDepthMaterial = a.depth;
    m.setColorAt(0, WHITE); m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; m.count = 0; m.name = name;
    meshes.set(name, m); root.add(track(m));
    return m;
  }

  // --- spatially chunked cover cells (incremental dirty ring with per-frame budget) ------------------------------
  const scratchM = [], scratchD = [];
  function buildCoverChunk(ch) {
    scratchM.length = 0; scratchD.length = 0;
    const xMin = ch.ci * CHUNK_M, xMax = xMin + CHUNK_M, yMin = ch.cj * CHUNK_M, yMax = yMin + CHUNK_M;
    const kinds = rules.kinds || [];
    for (let ki = 0; ki < kinds.length; ki++) {
      const k = kinds[ki], cls = kindCls[ki];
      const fit = (x, y) => {
        if (probe.off?.(x, y) || !cls.has(probe.cls(x, y)) || (probe.grass && probe.grass(x, y) !== "wild")) return null; // (a mown lawn: no tufts, no weeds)
        const z = probe.h(x, y); if (z == null) return null;
        if (k.slope_min) { const zx = probe.h(x + 3, y), zy = probe.h(x, y + 3); if (zx == null || zy == null || Math.hypot(zx - z, zy - z) / 3 < k.slope_min) return null; }
        if (k.regions && !k.regions.includes(probe.region(x, y))) return null;
        return z + (probe.dz ? probe.dz(x, y) : 0);
      };
      if (k.layout === "grid") {
        const g = k.grid_m || 2, list = k.by_stage?.[stage] || [];
        if (!list.length) continue;
        const i0 = Math.floor(xMin / g - 0.5), i1 = Math.ceil(xMax / g - 0.5);
        const j0 = Math.floor(yMin / g - 0.5), j1 = Math.ceil(yMax / g - 0.5);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = (i + 0.5) * g, y = (j + 0.5) * g;
          if (x < xMin || x >= xMax || y < yMin || y >= yMax) continue;
          const z = fit(x, y); if (z == null) continue;
          const mi = modelIdx(pickW(list, h2(Math.floor(x / 24), Math.floor(y / 16), 7)));
          if (mi < 0) continue;
          scratchM.push(mi);
          scratchD.push(x, y, z, 0, -1, ki);
        }
      } else {
        const c = k.cell_m || 1.5, d = kindDens[ki];
        const i0 = Math.floor(xMin / c), i1 = Math.floor((xMax - 1e-9) / c);
        const j0 = Math.floor(yMin / c), j1 = Math.floor((yMax - 1e-9) / c);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = (i + h2(i, j, 1)) * c, y = (j + h2(i, j, 2)) * c;
          if (x < xMin || x >= xMax || y < yMin || y >= yMax) continue;
          const u3 = h2(i, j, 3);
          if (u3 > d) continue;
          const z = fit(x, y); if (z == null) continue;
          const mi = modelIdx(pickW(k.pick, h2(i, j, 4)));
          if (mi < 0) continue;
          scratchM.push(mi);
          scratchD.push(x, y, z, h2(i, j, 5) * 6.283, u3, ki);
        }
      }
    }
    ch.count = scratchM.length;
    ch.mIdx = ch.count ? new Int16Array(scratchM) : null;
    ch.data = ch.count ? new Float64Array(scratchD) : null;
    ch.stage = stage;
    ch.dirty = false;
  }

  function stepCover(px, py, deadline, allowOne = true) {
    const Rm = Rmax(), evictR = Rm + CHUNK_M * 1.5;
    const ci0 = Math.floor((px - Rm) / CHUNK_M), ci1 = Math.floor((px + Rm) / CHUNK_M);
    const cj0 = Math.floor((py - Rm) / CHUNK_M), cj1 = Math.floor((py + Rm) / CHUNK_M);
    for (const [key, ch] of coverChunks) {
      const x0 = ch.ci * CHUNK_M, y0 = ch.cj * CHUNK_M;
      const dx = Math.max(x0 - px, 0, px - (x0 + CHUNK_M)), dy = Math.max(y0 - py, 0, py - (y0 + CHUNK_M));
      if (Math.abs((ch.ci + 0.5) * CHUNK_M - px) > evictR || Math.abs((ch.cj + 0.5) * CHUNK_M - py) > evictR || (ch.dirty && dx * dx + dy * dy > Rm * Rm)) {
        coverChunks.delete(key);
      }
    }
    const dirty = [];
    for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) {
      const x0 = ci * CHUNK_M, y0 = cj * CHUNK_M;
      const dx = Math.max(x0 - px, 0, px - (x0 + CHUNK_M)), dy = Math.max(y0 - py, 0, py - (y0 + CHUNK_M));
      if (dx * dx + dy * dy > Rm * Rm) continue;
      const key = `${ci},${cj}`;
      let ch = coverChunks.get(key);
      if (!ch) { ch = { ci, cj, dirty: true, stage: null, count: 0, mIdx: null, data: null }; coverChunks.set(key, ch); }
      else if (ch.stage !== stage) ch.dirty = true;
      const land = landIn(ch, CHUNK_M); if (ch.land !== land) { ch.land = land; ch.dirty = true; }
      if (ch.dirty) dirty.push({ ch, d2: dx * dx + dy * dy });
    }
    if (!dirty.length) return { built: 0, remaining: 0 };
    dirty.sort((a, b) => a.d2 - b.d2);
    memo.clear();
    let built = 0;
    for (let i = 0; i < dirty.length; i++) {
      if (i > 0 && performance.now() >= deadline) break;
      if (i === 0 && !allowOne && performance.now() >= deadline) break;
      buildCoverChunk(dirty[i].ch);
      built++;
    }
    return { built, remaining: dirty.length - built };
  }

  // Reusable per-model-name typed buffers (5 floats per instance: x, z, -y, yaw, sy)
  const buckets = new Map();
  const bucket = (name) => {
    let b = buckets.get(name);
    if (!b) { b = { arr: new Float32Array(256 * 5), len: 0 }; buckets.set(name, b); }
    return b;
  };
  function emitInstances(px, py) {
    const Rm = Rmax();
    const h0 = probe.h(px, py), zp = h0 == null ? null : h0 + (probe.dz ? probe.dz(px, py) : 0);
    for (const b of buckets.values()) b.len = 0;
    const needLod1 = models.map((m) => m.hasLod1 && needLevel(m.name, 1));
    const ci0 = Math.floor((px - Rm) / CHUNK_M), ci1 = Math.floor((px + Rm) / CHUNK_M);
    const cj0 = Math.floor((py - Rm) / CHUNK_M), cj1 = Math.floor((py + Rm) / CHUNK_M);
    for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) {
      const ch = coverChunks.get(`${ci},${cj}`);
      if (!ch || ch.dirty || !ch.count) continue;
      const x0 = ci * CHUNK_M, y0 = cj * CHUNK_M;
      const dxC = Math.max(x0 - px, 0, px - (x0 + CHUNK_M)), dyC = Math.max(y0 - py, 0, py - (y0 + CHUNK_M));
      if (dxC * dxC + dyC * dyC > Rm * Rm) continue;
      const d = ch.data, mIdx = ch.mIdx, n = ch.count;
      for (let q = 0, o = 0; q < n; q++, o += 6) {
        const x = d[o], y = d[o + 1], z = d[o + 2], yaw = d[o + 3], u3 = d[o + 4], ki = d[o + 5];
        const Rk = kindR[ki], Rk2 = Rk * Rk, dx = x - px, dy = y - py, r2 = dx * dx + dy * dy;
        if (r2 > Rk2) continue;
        const r = Math.sqrt(r2);
        let sy;
        if (u3 < 0) {
          if (r < EYE.clear) continue;
          const up = r < EYE.r1 && zp != null ? Math.min(1, Math.max(0.25, 1 - (z - zp) / 1.6)) : 1;
          sy = up * Math.max(0.3, Math.min(1, (Rk - r) / (0.3 * Rk), EYE.low + (1 - EYE.low) * Math.min(1, Math.max(0, (r - EYE.r0) / (EYE.r1 - EYE.r0)))));
        } else {
          if (u3 > kindDens[ki] * (1 - r2 / Rk2)) continue;
          sy = 1;
        }
        const mi = mIdx[q], mod = models[mi];
        const name = needLod1[mi] && r > lod1 ? mod.name1 : mod.name;
        const b = bucket(name), idx = b.len * 5;
        if (idx + 5 > b.arr.length) {
          const next = new Float32Array(b.arr.length * 2);
          next.set(b.arr);
          b.arr = next;
        }
        b.arr[idx] = x; b.arr[idx + 1] = z; b.arr[idx + 2] = -y; b.arr[idx + 3] = yaw; b.arr[idx + 4] = sy;
        b.len++;
      }
    }
    for (const m of meshes.values()) m.count = 0;
    for (const [name, b] of buckets) {
      if (!b.len) continue;
      const m = mesh(name, b.len); if (!m) continue;
      const arr = m.instanceMatrix.array, src = b.arr;
      for (let i = 0, s = 0, o = 0; i < b.len; i++, s += 5, o += 16) {
        const yaw = src[s + 3], c = Math.cos(yaw), sn = Math.sin(yaw);
        arr[o] = c; arr[o + 1] = 0; arr[o + 2] = -sn; arr[o + 3] = 0;
        arr[o + 4] = 0; arr[o + 5] = src[s + 4]; arr[o + 6] = 0; arr[o + 7] = 0;
        arr[o + 8] = sn; arr[o + 9] = 0; arr[o + 10] = c; arr[o + 11] = 0;
        arr[o + 12] = src[s]; arr[o + 13] = src[s + 1]; arr[o + 14] = src[s + 2]; arr[o + 15] = 1;
      }
      const f = lastTier === "clean" ? SHADE.tuft : 1; // (look/shade.js SHADE)
      m.instanceColor.array.fill(f); m.instanceColor.needsUpdate = true;
      m.count = b.len;
      m.instanceMatrix.needsUpdate = true;
    }
  }

  // real3: the terraced ground near the player (terraceDz), spatially chunked within radius_m (rebuilt incrementally)
  let tAt = null, tmat = null, pal = null;
  const tk = () => rules?.kinds?.find((k) => k.steps) || null, tR = () => tk()?.steps.radius_m.desk ?? 0;
  function buildTerraceChunk(ch, k, R, g, N, TC, paint) {
    const x0 = ch.ti * TC, y0 = ch.tj * TC, P = N + 1, A = N + 2, PA = A + 1;
    const zA = new Float32Array(PA * PA), upA = new Uint8Array(PA * PA);
    for (let vj = 0; vj < PA; vj++) for (let vi = 0; vi < PA; vi++) {
      const x = x0 + (vi - 1) * g, y = y0 + (vj - 1) * g, v = vj * PA + vi;
      const z = stream.heightRaw(x, y) ?? 0, dz = terraceDz(k, probe, x, y, Math.hypot(x - tAt[0], y - tAt[1]), R);
      zA[v] = z + dz + 0.05;
      upA[v] = dz > 0.01 ? 1 : 0;
    }
    const idx = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const aA = (j + 1) * PA + (i + 1), bA = aA + 1, cA = aA + PA, dA = cA + 1;
      if (upA[aA] | upA[bA] | upA[cA] | upA[dA]) {
        const a = j * P + i, b = a + 1, c = a + P, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    if (ch.mesh) { root.remove(ch.mesh); ch.mesh.geometry.dispose(); ch.mesh = null; }
    ch.dirty = false;
    if (!idx.length) return;
    const clsA = new Uint8Array(A * A);
    for (let cj = 0; cj < A; cj++) for (let ci = 0; ci < A; ci++) {
      clsA[cj * A + ci] = probe.cls(x0 + (ci - 0.5) * g, y0 + (cj - 0.5) * g) ?? 15;
    }
    const at = groundAttrs(clsA, A, 0, paint.W, paint.water);
    // Compute vertex normals over the A×A apron cells so chunk boundaries match the full mesh seamlessly
    const normA = new Float32Array(3 * PA * PA);
    const triN = (a, b, c) => {
      const ax = (a % PA) * g, ay = zA[a], az = -Math.floor(a / PA) * g;
      const bx = (b % PA) * g, by = zA[b], bz = -Math.floor(b / PA) * g;
      const cx = (c % PA) * g, cy = zA[c], cz = -Math.floor(c / PA) * g;
      const cbx = cx - bx, cby = cy - by, cbz = cz - bz;
      const abx = ax - bx, aby = ay - by, abz = az - bz;
      const nx = cby * abz - cbz * aby, ny = cbz * abx - cbx * abz, nz = cbx * aby - cby * abx;
      normA[3 * a] += nx; normA[3 * a + 1] += ny; normA[3 * a + 2] += nz;
      normA[3 * b] += nx; normA[3 * b + 1] += ny; normA[3 * b + 2] += nz;
      normA[3 * c] += nx; normA[3 * c + 1] += ny; normA[3 * c + 2] += nz;
    };
    for (let cj = 0; cj < A; cj++) for (let ci = 0; ci < A; ci++) {
      const a = cj * PA + ci, b = a + 1, c = a + PA, d = c + 1;
      if (upA[a] | upA[b] | upA[c] | upA[d]) { triN(a, b, c); triN(b, d, c); }
    }
    const pos = new Float32Array(3 * P * P), col = new Float32Array(3 * P * P), norm = new Float32Array(3 * P * P);
    const lu = new Uint8Array(4 * P * P), gw0 = new Uint8Array(4 * P * P), gw1 = new Uint8Array(4 * P * P), pd = new Uint8Array(2 * P * P);
    for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
      const v = j * P + i, v3 = 3 * v, v4 = 4 * v;
      const vA = (j + 1) * PA + (i + 1), vA3 = 3 * vA, vA4 = 4 * vA;
      pos[v3] = x0 + i * g; pos[v3 + 1] = zA[vA]; pos[v3 + 2] = -(y0 + j * g);
      const c3 = 3 * clsA[(j + 1) * A + (i + 1)];
      col[v3] = pal[c3]; col[v3 + 1] = pal[c3 + 1]; col[v3 + 2] = pal[c3 + 2];
      const nx = normA[vA3], ny = normA[vA3 + 1], nz = normA[vA3 + 2], nl = Math.hypot(nx, ny, nz);
      if (nl > 0) { norm[v3] = nx / nl; norm[v3 + 1] = ny / nl; norm[v3 + 2] = nz / nl; } else norm[v3 + 1] = 1;
      for (let q = 0; q < 4; q++) { lu[v4 + q] = at.lu[vA4 + q]; gw0[v4 + q] = at.w0[vA4 + q]; gw1[v4 + q] = at.w1[vA4 + q]; }
      pd[2 * v + 1] = at.pd[2 * vA + 1];
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    geo.setAttribute("color", new BufferAttribute(col, 3));
    geo.setAttribute("normal", new BufferAttribute(norm, 3));
    geo.setAttribute("lu", new BufferAttribute(lu, 4, true));
    geo.setAttribute("gw0", new BufferAttribute(gw0, 4, true));
    geo.setAttribute("gw1", new BufferAttribute(gw1, 4, true)); geo.setAttribute("pd", new BufferAttribute(pd, 2, true));
    geo.setIndex(idx);
    tmat ??= groundMaterial(new MeshLambertMaterial({ vertexColors: true }), paint.W.rows, true, paint.color(4)); tmat.defines = { ...tmat.defines, ...MATTE_DRY };
    const m = new Mesh(geo, tmat); m.receiveShadow = true; m.name = "terraces"; root.add(track(m));
    ch.mesh = m;
  }

  function stepTerraces(px, py, deadline) {
    const k = tk(), R = tR();
    if (!k || !R) return { built: 0, remaining: 0 };
    const g = k.steps.grid_m.desk, N = Math.max(1, Math.round(TERR_CHUNK_M / g)), TC = N * g;
    const cx = Math.round(px / g) * g, cy = Math.round(py / g) * g;
    const paint = stream.groundPaint?.(mX(cx, cy), mY(cx, cy));
    if (!paint) return { built: 0, remaining: 0 };
    if (!pal) {
      const c3 = new Color();
      pal = new Float32Array(3 * 256);
      for (let c = 0; c < 256; c++) { c3.set(paint.color(c)); pal[3 * c] = c3.r; pal[3 * c + 1] = c3.g; pal[3 * c + 2] = c3.b; }
    }
    if (!tAt || Math.hypot(px - tAt[0], py - tAt[1]) >= R / 4 || tAt[2] !== stage) {
      const wasNull = !tAt;
      tAt = [cx, cy, stage];
      if (wasNull) { for (const ch of coverChunks.values()) ch.dirty = true; emitDirty = true; }
      for (const ch of terrChunks.values()) {
        const x0 = ch.ti * TC, y0 = ch.tj * TC;
        const fx = Math.max(Math.abs(x0 - cx), Math.abs(x0 + TC - cx)), fy = Math.max(Math.abs(y0 - cy), Math.abs(y0 + TC - cy));
        if (Math.hypot(fx, fy) > 0.75 * R) ch.dirty = true;
      }
    }
    for (const [key, ch] of terrChunks) {
      const x0 = ch.ti * TC, y0 = ch.tj * TC;
      const dx = Math.max(x0 - tAt[0], 0, tAt[0] - (x0 + TC)), dy = Math.max(y0 - tAt[1], 0, tAt[1] - (y0 + TC));
      if (dx * dx + dy * dy >= R * R) {
        if (ch.mesh) { root.remove(ch.mesh); ch.mesh.geometry.dispose(); }
        terrChunks.delete(key);
      }
    }
    const ti0 = Math.floor((tAt[0] - R) / TC), ti1 = Math.floor((tAt[0] + R) / TC);
    const tj0 = Math.floor((tAt[1] - R) / TC), tj1 = Math.floor((tAt[1] + R) / TC);
    const dirty = [];
    for (let tj = tj0; tj <= tj1; tj++) for (let ti = ti0; ti <= ti1; ti++) {
      const x0 = ti * TC, y0 = tj * TC;
      const dxT = Math.max(x0 - tAt[0], 0, tAt[0] - (x0 + TC)), dyT = Math.max(y0 - tAt[1], 0, tAt[1] - (y0 + TC));
      if (dxT * dxT + dyT * dyT >= R * R) continue;
      const key = `${ti},${tj}`;
      let ch = terrChunks.get(key);
      if (!ch) { ch = { ti, tj, dirty: true, mesh: null }; terrChunks.set(key, ch); }
      if (ch.dirty) {
        const dx = Math.max(x0 - px, 0, px - (x0 + TC)), dy = Math.max(y0 - py, 0, py - (y0 + TC));
        dirty.push({ ch, d2: dx * dx + dy * dy });
      }
    }
    if (!dirty.length) return { built: 0, remaining: 0 };
    dirty.sort((a, b) => a.d2 - b.d2);
    let built = 0;
    for (let i = 0; i < dirty.length; i++) {
      if (i > 0 && performance.now() >= deadline) break;
      buildTerraceChunk(dirty[i].ch, k, R, g, N, TC, paint);
      built++;
    }
    return { built, remaining: dirty.length - built };
  }

  // --- Procedural Sunwind meadow, sunflower & shoreline GPU-instanced cover (active immediately without waiting for kit) ---
  const MEADOW_CHUNK = 12;
  const MEADOW_KINDS = 6, GRASS_FAR = 6, LAWN = 7, LAWN_R = 24; // (kinds planted; grass past NEAR_G metres is drawn as the kind GRASS_FAR, mown grass as LAWN and past LAWN_R m by the ground's own colour alone)
  const NEAR_G = { real: 17, clean: 10 };
  const meadowChunks = new Map();
  const freeBins = (ch) => { if (ch?.bins) { for (const b of ch.bins) if (b) free(b); ch.bins = null; } };
  let lastMeadowEmit = null, lastMeadowTier = null;
  const meadowRes = {
    geos: [makeGrassGeo(44, 0.021, 0.46), makeWildflowerGeo(), makeSunflowerGeo(), makeShoreReedGeo(), makeLotusGeo(), makeFlowerStemGeo(), makeGrassGeo(9, 0.075, 0.48), makeLawnGeo()],
    mats: [
      makeMeadowMat("meadow_grass", 0.86),
      makeMeadowMat("meadow_flower", 0.78),
      makeMeadowMat("meadow_sunflower", 0.76),
      makeMeadowMat("shore_reed", 0.84),
      makeMeadowMat("water_lotus", 0.72),
      makeMeadowMat("meadow_stems", 0.85),
      makeMeadowMat("meadow_grass_far", 0.86),
      makeMeadowMat("meadow_grass_lawn", 0.86),
    ],
    meshes: new Array(MEADOW_KINDS + 2).fill(null),
  };
  const MEADOW_CAPS = {
    real: [8400, 1800, 720, 420, 280, 2520, 16000, 4000],
    clean: [1000, 640, 250, 150, 100, 880, 6500, 1600], // (a lawn's share as the far grass's)
  };
  const MEADOW_PALETTES = [GRASS_TINTS, FLOWER_PALETTE, SUNFLOWER_TINTS, REED_TINTS, LOTUS_TINTS, STEM_TINTS, GRASS_TINTS, GRASS_TINTS];
  const MEADOW_NAMES = ["meadow_grass", "meadow_flower", "meadow_sunflower", "shore_reed", "water_lotus", "meadow_stems", "meadow_grass_far", "meadow_grass_lawn"];
  function ensureMeadowMesh(kindIdx, maxCap) {
    let im = meadowRes.meshes[kindIdx];
    const m = wear(meadowRes.mats[kindIdx]);
    if (im && im.instanceMatrix.count >= maxCap) {
      if (im.material !== m) im.material = m;
      return im;
    }
    if (im) { root.remove(im); im.dispose(); }
    im = new InstancedMesh(meadowRes.geos[kindIdx], m, maxCap);
    im.frustumCulled = false;
    im.castShadow = false;
    im.receiveShadow = true;
    im.count = 0;
    im.visible = false;
    im.name = MEADOW_NAMES[kindIdx];
    im.setColorAt(0, MEADOW_PALETTES[kindIdx][0]);
    meadowRes.meshes[kindIdx] = im;
    root.add(im);
    return im;
  }
  const MEADOW_OUT_CLS = new Set([3, 4, 5, 6, 9, 11, 13, 14, 15]); // (between the ponds, 9, too: their water itself is probe.off)
  function buildMeadowChunk(ch) {
    const xMin = ch.ci * MEADOW_CHUNK, xMax = xMin + MEADOW_CHUNK;
    const yMin = ch.cj * MEADOW_CHUNK, yMax = yMin + MEADOW_CHUNK;
    const wet = world.space?.wet;
    const hit = world.block?.hit;
    const occHit = world.space?.occ?.hit;
    const clearFn = world.space?.clear;
    const gKind = world.groundKind;
    const surf = world.surface;
    const waterH = world.water;
    const arrs = Array.from({ length: MEADOW_KINDS }, () => []); // [x, y, z, yaw, sx, sy, colorIdx]
    const pushItem = (kindIdx, x, y, z, yaw, sx, sy, cIdx) => {
      arrs[kindIdx].push(x, y, z, yaw, sx, sy, cIdx);
    };
    const pushLawn = (i, j, x, y, z, u) => { // (mown: short, close, no wild flowers in it)
      const sx = 0.9 + h2(i, j, 35) * 0.4; if (z == null || u > 0.92 || !lawnRoom(x, y, 0.6 * sx)) return;
      pushItem(0, x, y, z, h2(i, j, 34) * 6.2832, sx, (LAWN_M[1] / BLADE_M[1]) * (0.85 + 0.15 * h2(i, j, 37)), Math.floor(h2(i, j, 36) * GRASS_TINTS.length));
    };

    // 1. Lush Sunwind grass, wildflower & sunflower clusters on city parks, waterbanks, and countryside meadows (step = 0.66m on every level: a light level that planted a quarter left bare ground at the player's feet)
    const step = 0.66;
    const i0 = Math.floor(xMin / step), i1 = Math.floor((xMax - 1e-6) / step);
    const j0 = Math.floor(yMin / step), j1 = Math.floor((yMax - 1e-6) / step);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = (i + 0.12 + h2(i, j, 31) * 0.76) * step;
      const y = (j + 0.12 + h2(i, j, 32) * 0.76) * step;
      if (x < xMin || x >= xMax || y < yMin || y >= yMax) continue;
      const u = h2(i, j, 33);
      if (inSq(x, y)) {
        const pH = park ? park(x, y) : null;
        const inParkSpot = pH != null;
        if (!inParkSpot) {
          if (!wet) continue;
          const nearPark = !!(park && (park(x + 3.5, y) != null || park(x - 3.5, y) != null || park(x, y + 3.5) != null || park(x, y - 3.5) != null));
          if (!nearPark) continue;
          if (!(wet(x + 3.2, y) || wet(x - 3.2, y) || wet(x, y + 3.2) || wet(x, y - 3.2))) continue;
        }
        if (wet?.(x, y) || hit?.(x, y, 0.55) || occHit?.(x, y, 0.4, null, 0.05, true) || (clearFn && clearFn(x, y) < 0.35)) continue;
        if (inParkSpot) { if (gKind?.(x, y) !== "pave") pushLawn(i, j, x, y, surf ? surf(x, y) : pH, u); continue; }
        const z = surf ? surf(x, y) : 0;
        if (z == null) continue;
        const yaw = h2(i, j, 34) * 6.2832;
        if (u < 0.58) {
          const sc = 0.76 + h2(i, j, 35) * 0.52;
          const ci = Math.floor(h2(i, j, 36) * GRASS_TINTS.length);
          pushItem(0, x, y, z, yaw, sc * (0.94 + h2(i, j, 37) * 0.24), sc, ci);
        }
        const stemCi = Math.floor(h2(i, j, 49) * STEM_TINTS.length);
        if (u > 0.58 && h2(i, j, 44) < 0.68) {
          const sc = 0.86 + h2(i, j, 45) * 0.34;
          const ci = Math.floor(h2(i, j, 46) * SUNFLOWER_TINTS.length);
          pushItem(2, x, y, z, yaw, sc, sc, ci);
          pushItem(5, x, y, z, yaw, sc * SUN_STEM[0], sc * SUN_STEM[1], stemCi);
        } else if (u > 0.34 && h2(i, j, 38) < 0.74) {
          const sc = 0.86 + h2(i, j, 39) * 0.42;
          const ci = Math.floor(h2(Math.floor(x / 8), Math.floor(y / 8), 40) * FLOWER_PALETTE.length * 0.85 + h2(i, j, 41) * FLOWER_PALETTE.length * 0.35) % FLOWER_PALETTE.length;
          pushItem(1, x, y, z, yaw, sc, sc, ci);
          pushItem(5, x, y, z, yaw, sc, sc, stemCi);
        }
      } else {
        if (probe.off?.(x, y)) continue;
        const cls = probe.cls(x, y);
        const green = stream.detail?.ground?.(x, y) ?? null; // (a small park in a built-up cell of the class grid is a lawn too)
        if (!MEADOW_OUT_CLS.has(cls) && !(green === "park" || green === "grass" || green === "pitch")) continue;
        const grass = probe.grass(x, y); if (!grass) continue;
        const z0 = probe.h(x, y);
        if (z0 == null) continue;
        const z = z0 + (probe.dz ? probe.dz(x, y) : 0);
        if (grass === "lawn") { pushLawn(i, j, x, y, z, u); continue; }
        const yaw = h2(i, j, 34) * 6.2832;
        const stemCi = Math.floor(h2(i, j, 49) * STEM_TINTS.length);
        if (u < 0.66) {
          const sc = 0.82 + h2(i, j, 35) * 0.52;
          pushItem(0, x, y, z, yaw, sc, sc, Math.floor(h2(i, j, 36) * GRASS_TINTS.length));
        }
        if (u > 0.46 && u < 0.76) {
          const sc = 0.86 + h2(i, j, 39) * 0.38;
          pushItem(1, x, y, z, yaw, sc, sc, Math.floor(h2(i, j, 41) * FLOWER_PALETTE.length));
          pushItem(5, x, y, z, yaw, sc, sc, stemCi);
        } else if (u >= 0.76 && u < 0.86 && (cls === 6 || cls === 14 || cls === 15) && h2(Math.floor(x / 9), Math.floor(y / 9), 47) > 0.48) {
          const sc = 0.85 + h2(i, j, 45) * 0.34;
          pushItem(2, x, y, z, yaw, sc, sc, Math.floor(h2(i, j, 46) * SUNFLOWER_TINTS.length));
          pushItem(5, x, y, z, yaw, sc * SUN_STEM[0], sc * SUN_STEM[1], stemCi);
        }
      }
    }

    // 2. Lakeshore & riverside reeds + floating lotus pads along non-paved city edges (1.45m step)
    if (wet) {
      const rs = 1.45;
      const ri0 = Math.floor(xMin / rs), ri1 = Math.floor((xMax - 1e-6) / rs);
      const rj0 = Math.floor(yMin / rs), rj1 = Math.floor((yMax - 1e-6) / rs);
      for (let j = rj0; j <= rj1; j++) for (let i = ri0; i <= ri1; i++) {
        const x = (i + 0.2 + h2(i, j, 51) * 0.6) * rs;
        const y = (j + 0.2 + h2(i, j, 52) * 0.6) * rs;
        if (x < xMin || x >= xMax || y < yMin || y >= yMax || !inSq(x, y)) continue;
        if (wet(x, y)) {
          // Shallow water lotus pads within 1.2..3.4m of dry park bank, well clear of bridges/roads
          if (!waterH || h2(i, j, 61) > 0.34) continue;
          if ((clearFn?.(x, y) ?? 9) <= 3.5) continue;
          const wh = waterH(x, y);
          if (wh == null) continue;
          const nearBank = !!(park && (park(x + 2.8, y) != null || park(x - 2.8, y) != null || park(x, y + 2.8) != null || park(x, y - 2.8) != null));
          if (!nearBank) continue;
          const sc = 0.85 + h2(i, j, 62) * 0.40;
          pushItem(4, x, y, wh + 0.015, h2(i, j, 63) * 6.2832, sc, sc, Math.floor(h2(i, j, 64) * LOTUS_TINTS.length));
          continue;
        }
        if (h2(i, j, 53) > 0.58) continue;
        if (!park || park(x, y) == null) continue;
        if (hit?.(x, y, 0.5) || occHit?.(x, y, 0.4, null, 0.05, true)) continue;
        if (gKind && gKind(x, y) === "pave") continue;
        if ((clearFn?.(x, y) ?? 9) <= 1.2) continue;
        if (!(wet(x + 1.6, y) || wet(x - 1.6, y) || wet(x, y + 1.6) || wet(x, y - 1.6))) continue;
        const z = surf ? surf(x, y) : 0;
        const sc = 0.78 + h2(i, j, 54) * 0.42;
        pushItem(3, x, y, z, h2(i, j, 55) * 6.2832, sc, sc, Math.floor(h2(i, j, 56) * REED_TINTS.length));
      }
    }

    freeBins(ch);
    ch.bins = arrs.map((a) => (a.length ? new Float32Array(a) : null));
    ch.dirty = false;
  }

  function stepMeadow(px, py, deadline) {
    const tier = world.lodTier === "clean" ? "clean" : "real";
    const Rm = tier === "clean" ? 32 : 58;
    const evictR = Rm + MEADOW_CHUNK * 1.5;
    for (const [key, ch] of meadowChunks) {
      const x0 = ch.ci * MEADOW_CHUNK, y0 = ch.cj * MEADOW_CHUNK;
      if (Math.abs(x0 + MEADOW_CHUNK / 2 - px) > evictR || Math.abs(y0 + MEADOW_CHUNK / 2 - py) > evictR || (ch.dirty && Math.hypot(Math.max(x0 - px, 0, px - x0 - MEADOW_CHUNK), Math.max(y0 - py, 0, py - y0 - MEADOW_CHUNK)) > Rm)) {
        freeBins(ch);
        meadowChunks.delete(key);
      }
    }
    const ci0 = Math.floor((px - Rm) / MEADOW_CHUNK), ci1 = Math.floor((px + Rm) / MEADOW_CHUNK);
    const cj0 = Math.floor((py - Rm) / MEADOW_CHUNK), cj1 = Math.floor((py + Rm) / MEADOW_CHUNK);
    const dirty = [];
    for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) {
      const x0 = ci * MEADOW_CHUNK, y0 = cj * MEADOW_CHUNK;
      const dx = Math.max(x0 - px, 0, px - (x0 + MEADOW_CHUNK)), dy = Math.max(y0 - py, 0, py - (y0 + MEADOW_CHUNK));
      if (dx * dx + dy * dy > Rm * Rm) continue;
      const key = `${ci},${cj}`;
      let ch = meadowChunks.get(key);
      if (!ch) { ch = { ci, cj, dirty: true, bins: null }; meadowChunks.set(key, ch); }
      const land = landIn(ch, MEADOW_CHUNK); if (ch.land !== land) { ch.land = land; ch.dirty = true; }
      if (ch.dirty) dirty.push({ ch, d2: dx * dx + dy * dy });
    }
    if (!dirty.length) return { built: 0, tier, Rm };
    dirty.sort((a, b) => a.d2 - b.d2);
    let built = 0;
    for (let i = 0; i < dirty.length; i++) {
      if (i > 0 && performance.now() >= deadline) break;
      buildMeadowChunk(dirty[i].ch);
      built++;
    }
    return { built, tier, Rm };
  }

  function emitMeadow(px, py, tier, Rm) {
    const caps = MEADOW_CAPS[tier];
    const Rm2 = Rm * Rm;
    const nk = meadowRes.geos.length, counts = new Array(nk).fill(0);
    const ims = Array.from({ length: nk }, (_, k) => ensureMeadowMesh(k, caps[k]));
    const ci0 = Math.floor((px - Rm) / MEADOW_CHUNK), ci1 = Math.floor((px + Rm) / MEADOW_CHUNK);
    const cj0 = Math.floor((py - Rm) / MEADOW_CHUNK), cj1 = Math.floor((py + Rm) / MEADOW_CHUNK);
    const near = []; for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) { const ch = meadowChunks.get(`${ci},${cj}`); if (ch && !ch.dirty && ch.bins) near.push([((ci + 0.5) * MEADOW_CHUNK - px) ** 2 + ((cj + 0.5) * MEADOW_CHUNK - py) ** 2, ch]); }
    near.sort((a, b) => a[0] - b[0]); // (the nearest first: from a corner on, the caps were full before the player's feet, and the flowers there floated without stems)
    for (const [, ch] of near) {
      for (let k = 0; k < MEADOW_KINDS; k++) {
        const buf = ch.bins[k];
        if (!buf) continue;
        const k0 = k, pal = MEADOW_PALETTES[k], maxH = MEADOW_MAX_H[k];
        for (let q = 0; q < buf.length; q += 7) {
          const x = buf[q], y = buf[q + 1], z = buf[q + 2], yaw = buf[q + 3], sx = buf[q + 4], sy0 = buf[q + 5], cIdx = buf[q + 6] | 0;
          const r2 = (x - px) ** 2 + (y - py) ** 2;
          if (r2 > Rm2 || r2 < EYE.clear * EYE.clear) continue;
          const r = Math.sqrt(r2), lawn = k0 === 0 && sy0 * BLADE_M[1] <= LAWN_M[1] + 1e-6, k = lawn ? LAWN : k0 === 0 && r > NEAR_G[tier] ? GRASS_FAR : k0; if (lawn && r > LAWN_R) continue; if (counts[k] >= caps[k] || ((k === 1 || k === 2) && counts[5] >= caps[5])) continue; // (no head without its stem)
          const mArr = ims[k].instanceMatrix.array, cArr = ims[k].instanceColor.array;
          const nearFade = r < 3.2 ? 0.55 + 0.45 * ((r - EYE.clear) / (3.2 - EYE.clear)) : 1.0;
          const farFade = lawn ? Math.min(1, 0.3 + (LAWN_R - r) / 8) : r > Rm * 0.72 ? Math.max(0.35, (Rm - r) / (Rm * 0.28)) : 1.0;
          let sy = sy0 * nearFade * farFade;
          if (r < 6.0 && maxH * sy > 0.92) sy = 0.92 / maxH;
          const c = Math.cos(yaw), sn = Math.sin(yaw), o = counts[k] * 16;
          mArr[o] = c * sx; mArr[o + 1] = 0; mArr[o + 2] = -sn * sx; mArr[o + 3] = 0;
          mArr[o + 4] = 0; mArr[o + 5] = sy; mArr[o + 6] = 0; mArr[o + 7] = 0;
          mArr[o + 8] = sn * sx; mArr[o + 9] = 0; mArr[o + 10] = c * sx; mArr[o + 11] = 0;
          mArr[o + 12] = x; mArr[o + 13] = z; mArr[o + 14] = -y; mArr[o + 15] = 1;
          const tint = pal[cIdx % pal.length], co = counts[k] * 3;
          cArr[co] = tint.r; cArr[co + 1] = tint.g; cArr[co + 2] = tint.b;
          counts[k]++;
        }
      }
    }
    for (let k = 0; k < nk; k++) {
      ims[k].count = counts[k];
      ims[k].visible = counts[k] > 0;
      ims[k].instanceMatrix.needsUpdate = true;
      ims[k].instanceColor.needsUpdate = true;
      if (counts[k] > 0) ims[k].computeBoundingSphere();
    }
  }

  const api = {
    root,
    /** The terraces' rise at scene metres (x, y) near the player (0 elsewhere): stream.heightAt adds it. */
    dz(x, y) { return tAt ? terraceDz(tk(), probe, x, y, Math.hypot(x - tAt[0], y - tAt[1]), tR()) : 0; },
    /** Every frame with the player's scene metres: incrementally updates dirty chunks within per-frame budget. */
    update(px, py) {
      want = [px, py];
      if (dead) return;
      const near = (world.bodies?.(px, py, 14) || []).filter((b) => b.cls === "person" || b.cls === "animal").map((b) => [b, (b.x - px) ** 2 + (b.y - py) ** 2]).sort((a, b) => a[1] - b[1]);
      FEET.uFeet.value.forEach((v, i) => { const b = near[i]?.[0]; if (b) v.set(b.x, -b.y, b.cls === "person" ? 0.24 : 0.4); else v.set(1e6, 1e6, 0); });
      const deadline = performance.now() + budgetMs;
      const md = stepMeadow(px, py, deadline);
      if (md.built > 0 || !lastMeadowEmit || lastMeadowTier !== md.tier || Math.hypot(px - lastMeadowEmit[0], py - lastMeadowEmit[1]) >= 2.5) {
        emitMeadow(px, py, md.tier, md.Rm);
        lastMeadowEmit = [px, py];
        lastMeadowTier = md.tier;
      }
      if (!ready) return;
      const terr = stepTerraces(px, py, deadline);
      const cov = stepCover(px, py, deadline, terr.built === 0);
      if (cov.built > 0 || !lastEmit || lastTier !== world.lodTier || Math.hypot(px - lastEmit[0], py - lastEmit[1]) >= 3 || emitDirty) {
        lastTier = world.lodTier;
        emitInstances(px, py);
        lastEmit = [px, py];
        emitDirty = false;
      }
    },
    /** A finer ground tile came in (stream.js build; map units x0, y0, side): mark overlapping chunks dirty where the
     *  player stands (an idle game sends no update), only when it lies under the plants' or the terraces' ring. */
    again(x0, y0, side) {
      if (dead) return;
      if (!want) {
        if (side == null) {
          for (const ch of meadowChunks.values()) ch.dirty = true;
          lastMeadowEmit = null;
        }
        return;
      }
      const pxW = want[0], pyW = want[1];
      if (side != null) {
        const px = mX(pxW, pyW), py = mY(pxW, pyW), r = (Math.max(R(), tR(), 36) + 50) / M;
        if (px < x0 - r || px > x0 + side + r || py < y0 - r || py > y0 + side + r) return;
      }
      const mPad = MEADOW_CHUNK / M;
      let mDirty = false;
      for (const ch of meadowChunks.values()) {
        if (side == null) { ch.dirty = true; mDirty = true; continue; }
        const cx = mX((ch.ci + 0.5) * MEADOW_CHUNK, (ch.cj + 0.5) * MEADOW_CHUNK);
        const cy = mY((ch.ci + 0.5) * MEADOW_CHUNK, (ch.cj + 0.5) * MEADOW_CHUNK);
        if (cx >= x0 - mPad && cx <= x0 + side + mPad && cy >= y0 - mPad && cy <= y0 + side + mPad) {
          ch.dirty = true;
          mDirty = true;
        }
      }
      if (mDirty) lastMeadowEmit = null;
      if (!ready) {
        if (mDirty) { api.update(...want); kick?.(); }
        return;
      }
      memo.clear();
      tAt = null;
      const Rm = Rmax();
      for (const [key, ch] of coverChunks) {
        if (side == null) {
          const x0 = ch.ci * CHUNK_M, y0 = ch.cj * CHUNK_M;
          const dx = Math.max(x0 - pxW, 0, pxW - (x0 + CHUNK_M)), dy = Math.max(y0 - pyW, 0, pyW - (y0 + CHUNK_M));
          if (dx * dx + dy * dy <= Rm * Rm) ch.dirty = true;
          else { if (ch.data) { free(ch.data); ch.data = null; } coverChunks.delete(key); }
          continue;
        }
        const cx = mX((ch.ci + 0.5) * CHUNK_M, (ch.cj + 0.5) * CHUNK_M);
        const cy = mY((ch.ci + 0.5) * CHUNK_M, (ch.cj + 0.5) * CHUNK_M);
        const pad = CHUNK_M / M;
        if (cx >= x0 - pad && cx <= x0 + side + pad && cy >= y0 - pad && cy <= y0 + side + pad) {
          const x1 = ch.ci * CHUNK_M, y1 = ch.cj * CHUNK_M;
          const dx = Math.max(x1 - pxW, 0, pxW - (x1 + CHUNK_M)), dy = Math.max(y1 - pyW, 0, pyW - (y1 + CHUNK_M));
          if (dx * dx + dy * dy <= Rm * Rm) ch.dirty = true;
          else { if (ch.data) { free(ch.data); ch.data = null; } coverChunks.delete(key); }
        }
      }
      for (const ch of terrChunks.values()) {
        if (side == null) { ch.dirty = true; continue; }
        const cx = mX((ch.ti + 0.5) * TERR_CHUNK_M, (ch.tj + 0.5) * TERR_CHUNK_M);
        const cy = mY((ch.ti + 0.5) * TERR_CHUNK_M, (ch.tj + 0.5) * TERR_CHUNK_M);
        const pad = TERR_CHUNK_M / M;
        if (cx >= x0 - pad && cx <= x0 + side + pad && cy >= y0 - pad && cy <= y0 + side + pad) ch.dirty = true;
      }
      emitDirty = true;
      api.update(...want);
      kick?.();
    },
    /** A new scene (another frame): clear cached chunks and re-plan incrementally on the next update. */
    /** Everything anew, in the world w (stream.js attach; null: the one left is let go, no other yet): its houses, water and people are asked from now on. */
    reset(w = null) {
      world = w || {}; memo.clear(); towns.clear(); lastEmit = null; tAt = null; emitDirty = true;
      for (const ch of coverChunks.values()) if (ch.data) { free(ch.data); ch.data = null; }
      coverChunks.clear();
      for (const ch of meadowChunks.values()) freeBins(ch);
      meadowChunks.clear(); lastMeadowEmit = null;
      for (const im of meadowRes.meshes) if (im) im.count = 0;
      for (const ch of terrChunks.values()) {
        if (ch.mesh) {
          root.remove(ch.mesh);
          const g = ch.mesh.geometry;
          free(g.index?.array);
          for (const k in g.attributes) free(g.attributes[k].array);
          g.dispose();
        }
      }
      terrChunks.clear();
      for (const m of meshes.values()) m.count = 0;
    },
    setStage(s) {
      if (s && s !== stage) {
        stage = s;
        const Rm = want ? Rmax() : -1;
        for (const [key, ch] of coverChunks) {
          if (!want) { coverChunks.delete(key); continue; }
          const x0 = ch.ci * CHUNK_M, y0 = ch.cj * CHUNK_M;
          const dx = Math.max(x0 - want[0], 0, want[0] - (x0 + CHUNK_M)), dy = Math.max(y0 - want[1], 0, want[1] - (y0 + CHUNK_M));
          if (dx * dx + dy * dy <= Rm * Rm) ch.dirty = true;
          else coverChunks.delete(key);
        }
        emitDirty = true;
      }
    },
    stats: () => {
      let dirty = 0;
      for (const ch of coverChunks.values()) if (ch.dirty) dirty++;
      for (const ch of terrChunks.values()) if (ch.dirty) dirty++;
      for (const ch of meadowChunks.values()) if (ch.dirty) dirty++;
      const meadowInstances = meadowRes.meshes.reduce((s, m) => s + (m ? m.count : 0), 0);
      return {
        meshes: meshes.size + meadowRes.meshes.filter(Boolean).length,
        instances: [...meshes.values()].reduce((s, m) => s + m.count, 0) + meadowInstances,
        chunks: coverChunks.size,
        terraceChunks: terrChunks.size,
        dirty,
      };
    },
    dispose() {
      dead = true; GROUND.uCover.value = 0;
      for (const ch of meadowChunks.values()) freeBins(ch);
      meadowChunks.clear();
      for (const im of meadowRes.meshes) if (im) {
        root.remove(im);
        free(im.instanceMatrix?.array, im.instanceColor?.array);
        im.dispose();
      }
      for (const g of meadowRes.geos) {
        free(g.index?.array);
        for (const k in g.attributes) free(g.attributes[k].array);
        g.dispose();
      }
      for (const m of meadowRes.mats) m.dispose();
      meadowRes.meshes.fill(null);
      for (const ch of terrChunks.values()) {
        const g = ch.mesh?.geometry;
        if (g) {
          free(g.index?.array);
          for (const k in g.attributes) free(g.attributes[k].array);
          g.dispose();
        }
      }
      for (const ch of coverChunks.values()) if (ch.data) { free(ch.data); ch.data = null; }
      terrChunks.clear(); coverChunks.clear(); buckets.clear();
      tmat?.dispose();
      for (const m of meshes.values()) {
        free(m.instanceMatrix?.array, m.instanceColor?.array);
        m.dispose();
      }
      root.removeFromParent(); meshes.clear();
    },
  };
  return api;
}
