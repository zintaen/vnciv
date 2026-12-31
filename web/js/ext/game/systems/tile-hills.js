// The country's wild slopes (z9 near; stream.js build; registry "tile"): a closed canopy of crowns where the land data says
// forest, rock faces where the ground stands steeper than soil holds (limestone's cliffs with green ledges between them).
// Everything is one shared set of shapes made here from noise: nothing downloaded. Drawn in cells of 533 m by distance.
import { BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, LOD, Matrix4, MeshDepthMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3 } from "../../../vendor/three/three.module.js";
import { reflectance } from "../../../core/util.js";
import { hgrid, tileHeight, vertexCls, M_PER_UNIT } from "../country.js";
import { COVERED, masked } from "../detail/mask.js";
import { MATTE } from "../look/shade.js";
import { leafAtlas } from "../measured/trees.js";
import { register } from "../registry.js";
import { stoneTop } from "../shore.js";
import { wander, woodEdge } from "../woodedge.js";

const STEP = 25, CELL = 6400 / 12, PART = CELL / 3, NEAR = [0, 240, 900, 4200]; // m: a patch of canopy; a drawing cell; its ninth, by which the two near levels are drawn and left out under street squares; where each level starts and the last ends (the second past half a cell's diagonal: where one stands is always the first)
const STEEP = 0.72, SHEER = 1.5; // rise over run between grid points 25 m apart: rock shows from STEEP on, no trees past SHEER
const WOOD = { 4: 1, 12: 0.55, 5: 0.42 }; // the land classes with a canopy, and its height (forest, mangrove, shrubs)
const rnd = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
/** Where the patch (i, j) of a wild wood stands, m from the middle of its square (counted over the whole country, so that a wood goes on over a tile's edge):
 *  anywhere in the square, and drawn together or apart in stretches of some 120 m: dense stands and thin ones, the same number of trees. Pure. */
export function stray(i, j) {
  const R = (a, b, k) => rnd((a % 4096) * 1.37 + (b % 4096) * 57.31 + k), f = (t) => t * t * (3 - 2 * t), a = i / 4.7, b = j / 4.7, p = Math.floor(a), q = Math.floor(b), u = f(a - p), v = f(b - q);
  const soft = (k) => (R(p, q, k) * (1 - u) + R(p + 1, q, k) * u) * (1 - v) + (R(p, q + 1, k) * (1 - u) + R(p + 1, q + 1, k) * u) * v - 0.5;
  return [STEP * (0.95 * (R(i, j, 5) - 0.5) + 3 * soft(11)), STEP * (0.95 * (R(i, j, 7) - 0.5) + 3 * soft(13))];
}
/** Steepness of the ground at (i, j) of the 25 m grid: [rise over run, downhill x, downhill z]; h(x, z) in m. Pure. */
export function slope(h, x, z) {
  const gx = (h(x + STEP / 2, z) - h(x - STEP / 2, z)) / STEP, gz = (h(x, z + STEP / 2) - h(x, z - STEP / 2)) / STEP, s = Math.hypot(gx, gz);
  return [s, s ? -gx / s : 0, s ? -gz / s : 1];
}
/** The plane a clump of crowns stands on, by the ground at nine places under it: [its height at (x, z), its rise per metre along x and z]. On a fold it lies as high as the ground stands out of it: the trunks go on under their feet (ROOT), none is buried. Pure. */
export function plane(h, x, z, r = STEP * 0.36) {
  let m = 0, gx = 0, gz = 0, up = 0; const V = NINE; for (let b = -1, k = 0; b <= 1; b++) for (let a = -1; a <= 1; a++, k++) { const v = (V[k] = h(x + a * r, z + b * r)); m += v / 9; gx += (a * v) / 6; gz += (b * v) / 6; }
  for (let b = -1, k = 0; b <= 1; b++) for (let a = -1; a <= 1; a++, k++) up = Math.max(up, V[k] - m - a * gx - b * gz);
  return [m + up, gx / r, gz / r];
}
const NINE = new Float64Array(9), ROOT = 6; // m a trunk goes on under its foot: where the ground falls away under a clump no cut end hangs in the air
function crown(x, z, r, y, detail, tint) {
  const g = new IcosahedronGeometry(1, detail), p = g.attributes.position, n = g.attributes.normal, v = new Vector3(), c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const k = 0.86 + 0.28 * rnd(Math.round(v.x * 97) + Math.round(v.y * 89) * 7 + Math.round(v.z * 83) * 13 + x);
    p.setXYZ(i, x + v.x * r * k, y + v.y * r * 0.72 * k, z + v.z * r * k); n.setXYZ(i, v.x, v.y * 1.2 + 0.25, v.z);
    const a = tint * (0.3 + 0.78 * Math.max(0, v.y * 0.62 + 0.42)); c.set([a, a, a], 3 * i); // (dark under the crown)
  }
  g.setAttribute("color", new BufferAttribute(c, 3)); g.deleteAttribute("uv"); g.normalizeNormals(); return g;
}
/** The same crown near: a dark core in a coat of leafy boughs (cards out of the street trees' atlas; lf: the place in it, 0 = none), lit as one round thing. */
function leafy(x, z, r, y, tint) {
  const N = 40, core = crown(x, z, r * 0.78, y, 0, tint * 0.8), hue = 0.8 + 0.45 * rnd(x * 1.7 + z), p = [], n = [], c = [], lf = [], q = new Quaternion(), d = new Vector3(), v = new Vector3();
  for (let i = 0; i < N; i++) {
    const u = 1 - (1.75 * (i + 0.5)) / N, a = i * 2.39996 + x, h = Math.sqrt(1 - u * u), w = r * (0.42 + 0.2 * rnd(x + i * 1.9)), u0 = x * 7 + i & 3 ? 1 / 3 : 0, k = 0.82 + 0.26 * rnd(z + i * 4.7);
    d.set(h * Math.cos(a), u, h * Math.sin(a)); q.setFromUnitVectors(Zp, v.set(d.x + 0.9 * (rnd(x + i * 3.3) - 0.5), d.y + 0.9 * (rnd(z + i * 2.1) - 0.5), d.z + 0.9 * (rnd(x + i * 6.1) - 0.5)).normalize());
    const l = 1.25 * tint * (0.3 + 0.78 * Math.max(0, u * 0.62 + 0.42)) * (0.75 + 0.5 * rnd(x + z + i * 8.3));
    for (const [e, f] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { v.set(e * w, f * w, 0).applyQuaternion(q); p.push(x + d.x * r * k + v.x, y + d.y * r * 0.72 * k + v.y, z + d.z * r * k + v.z); n.push(d.x, d.y * 1.2 + 0.25, d.z); c.push(l * hue, l, l * (0.75 + 0.4 * rnd(z))); lf.push(u0 + 0.006 + 0.1605 * (e + 1), 0.01 + 0.49 * (f + 1)); }
  }
  for (let i = 0; i < 4; i++) { const t = r * 0.055 + 0.06, P = (k, w, h) => [x + Math.cos(k * 1.571) * w, h, z + Math.sin(k * 1.571) * w], b = tint * 0.55; // (its trunk)
    for (const [k, w, h] of [[i, t * 1.4, -ROOT], [i + 1, t, y], [i, t, y], [i, t * 1.4, -ROOT], [i + 1, t * 1.4, -ROOT], [i + 1, t, y]]) { p.push(...P(k, w, h)); n.push(Math.cos((i + 0.5) * 1.571), 0.2, Math.sin((i + 0.5) * 1.571)); c.push(b * 1.7, b * 1.05, b * 1.35); lf.push(0, 0); } }
  const g = new BufferGeometry(); for (const [key, a, m] of [["position", p, 3], ["normal", n, 3], ["color", c, 3], ["lf", lf, 2]]) g.setAttribute(key, new BufferAttribute(new Float32Array(a), m));
  core.setAttribute("lf", new BufferAttribute(new Float32Array(core.attributes.position.count * 2), 2)); g.normalizeNormals(); return join([core, g]);
}
/** n crowns over a square of side s m. */
const clump = (n, s, r, detail, seed) => join(Array.from({ length: n }, (_, i) => { const q = Math.ceil(Math.sqrt(n)), a = i % q, b = Math.floor(i / q), k = r * (0.55 + 0.95 * rnd(seed + i) ** 1.6); return (detail ? leafy : crown)(((a + 0.5 + 0.7 * (rnd(seed + i * 3.1) - 0.5)) / q - 0.5) * s, ((b + 0.5 + 0.7 * (rnd(seed + i * 5.3) - 0.5)) / q - 0.5) * s, k, k * 0.8 + 1.4 + 3.5 * rnd(seed + i * 7.7) ** 2, ...(detail ? [] : [0]), 0.62 + 0.7 * rnd(seed + i * 9.1)); }));
function join(gs) { const a = {}; for (const k of Object.keys(gs[0].attributes)) { const L = gs.reduce((s, g) => s + g.attributes[k].array.length, 0), A = new Float32Array(L); let o = 0; for (const g of gs) { A.set(g.attributes[k].array, o); o += g.attributes[k].array.length; } a[k] = new BufferAttribute(A, gs[0].attributes[k].itemSize); } const g = gs[0].clone(); for (const k in a) g.setAttribute(k, a[k]); g.setIndex(null); gs.forEach((x) => x.dispose()); return g; }
/** Reeds over 9 m: n blades in tufts, w times as wide as they are. */
function reeds(n, w, seed) {
  const p = [], nn = [], c = [], R = (k) => rnd(seed + k);
  for (let i = 0; i < n; i++) {
    const tx = 9 * (R(Math.floor(i / 9) * 3.1) - 0.5), tz = 9 * (R(Math.floor(i / 9) * 5.3) - 0.5), x = tx + 1.5 * (R(i * 7.1) - 0.5), z = tz + 1.5 * (R(i * 8.3) - 0.5), a = R(i * 9.7) * 6.283, h = 1.5 + 1.5 * R(i * 2.9), b = 0.05 * w, L = 0.5 * h * (R(i * 4.1) - 0.5), k = 0.8 + 0.8 * R(i * 6.7);
    p.push(x - Math.cos(a) * b, -0.3, z - Math.sin(a) * b, x + Math.cos(a) * b, -0.3, z + Math.sin(a) * b, x + Math.cos(a + 1) * L, h, z + Math.sin(a + 1) * L);
    for (const g of [0.35, 0.35, 1.25]) { nn.push(0.3 * Math.cos(a), 1, 0.3 * Math.sin(a)); c.push(1.75 * k * g, 1.45 * k * g, 0.9 * k * g); }
  }
  const g = new BufferGeometry(); for (const [key, a, m] of [["position", p, 3], ["normal", nn, 3], ["color", c, 3], ["lf", new Array((p.length / 3) * 2).fill(0), 2]]) g.setAttribute(key, new BufferAttribute(new Float32Array(a), m));
  g.normalizeNormals(); return g;
}
/** Undergrowth over 13 m: n leafy boughs that stand out of the ground, in bushes of six. */
function brush(n, seed) {
  const p = [], nn = [], c = [], lf = [], R = (k) => rnd(seed + k);
  for (let i = 0; i < n; i++) {
    const b = Math.floor(i / 6), a = i * 1.05 + R(i) * 0.6, k = (0.6 + 0.9 * R(b * 2.3)) * (0.8 + 0.4 * R(i * 3.7)), x = 13 * (R(b * 3.1) - 0.5), z = 13 * (R(b * 5.3) - 0.5), ux = -Math.sin(a) * k * 0.6, uz = Math.cos(a) * k * 0.6, ox = Math.cos(a) * k * 0.7, oz = Math.sin(a) * k * 0.7, t = 0.8 + 0.5 * R(b * 7.1);
    for (const [e, f] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) { p.push(x + e * ux + f * ox, f * k - 0.1, z + e * uz + f * oz); nn.push(0.4 * ox, 1, 0.4 * oz); const l = t * (0.3 + 0.75 * f); c.push(l, l, l * 0.8); lf.push(1 / 3 + 0.006 + 0.1605 * (e + 1), 0.01 + 0.98 * f); }
  }
  const g = new BufferGeometry(); for (const [key, a, m] of [["position", p, 3], ["normal", nn, 3], ["color", c, 3], ["lf", lf, 2]]) g.setAttribute(key, new BufferAttribute(new Float32Array(a), m));
  g.normalizeNormals(); return g;
}
/** A face of rock 1 × 1 m (scaled to its place), looking to +z: flutes down it, ledges across, its rim ragged and its edges turned back into the hill. */
function face(seed, w, h) {
  const g = new PlaneGeometry(1, 1, w, h), p = g.attributes.position, c = new Float32Array(p.count * 3).fill(1);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), e = Math.max(0, Math.abs(x) - 0.32) / 0.18, t = Math.max(0, y - 0.3) / 0.2;
    const n = rnd(seed + Math.round(x * w) * 3.3) * 0.16 + rnd(seed + Math.round(x * w) * 5.1 + Math.round(y * h) * 11.7) * 0.13 + 0.1 * Math.sin(y * 9 + seed + x * 3);
    p.setXYZ(i, x * 1.15 + 0.04 * (rnd(seed + i) - 0.5), y + (t > 0 ? 0.22 * (rnd(seed + Math.round(x * w) * 2.7) - 0.6) : 0), n - 0.55 * e * e - 0.3 * t * t);
  }
  g.setAttribute("color", new BufferAttribute(c, 3)); g.deleteAttribute("uv"); const f = g.toNonIndexed(); f.computeVertexNormals(); g.dispose(); return f;
}
const NOISE = `varying vec3 vHp; varying vec2 vLf; uniform vec3 uWood; uniform sampler2D uLeaf;
float hlH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float hlN(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(hlH(i), hlH(i + vec3(1,0,0)), f.x), mix(hlH(i + vec3(0,1,0)), hlH(i + vec3(1,1,0)), f.x), f.y), mix(mix(hlH(i + vec3(0,0,1)), hlH(i + vec3(1,0,1)), f.x), mix(hlH(i + vec3(0,1,1)), hlH(i + vec3(1,1,1)), f.x), f.y), f.z); }
`;
// colours: the canopy's is the region's wood of the month (ground.js landPalette: satellite), raised from a stand's with its
// gaps to a lit crown's; the rock's (chosen by eye)
const LOOK = {
  wood: `float hd = length(vViewPosition), hf = 1.0 - smoothstep(120.0, 700.0, hd), hs = hlN(vHp / 34.0), hl = hlN(vHp * 1.7) * 0.6 + hlN(vHp * 4.1) * 0.4;
    diffuseColor.rgb *= uWood * 1.8 * mix(vec3(0.82, 0.9, 0.9), vec3(1.25, 1.12, 0.8), hs) * mix(1.0, 0.3 + 1.4 * hl, hf) * mix(1.0, 0.35 + 1.3 * smoothstep(0.25, 0.75, hlN(vHp * 0.75)), smoothstep(150.0, 450.0, hd) * (1.0 - smoothstep(1000.0, 2400.0, hd)));
if (hd < (vHp.y < cameraPosition.y + 1.5 ? 4.5 : 1.2) + 2.5 * hlN(vHp * 6.0)) discard;
if (vLf.x > 0.001) { vec4 bough = texture2D(uLeaf, vLf); if (bough.a < mix(0.38, 0.16, smoothstep(30.0, 200.0, hd))) discard; diffuseColor.rgb *= bough.rgb * 1.9; }`, // (what is right before the eye gives way: the low boughs of shrubs and mangrove farther out, he stood in black leaves)
  rock: `float hd = length(vViewPosition), hv = hlN(vec3(vHp.x * 0.55, vHp.y * 0.045, vHp.z * 0.55)), hb = hlN(vHp / 7.0), hg = hlN(vHp / 3.1 + 9.0) * 0.45 + hlN(vHp * 0.9) * 0.3 + hlN(vHp * 5.0) * 0.25;
    vec3 stone = mix(vec3(0.20, 0.205, 0.20), vec3(0.50, 0.485, 0.45), smoothstep(0.25, 0.7, hv * 0.6 + hb * 0.4)) * (0.8 + 0.4 * hlN(vHp * 2.3)); stone = mix(stone, vec3(0.42, 0.31, 0.20), 0.35 * smoothstep(0.62, 0.8, hb));
    vec3 hn = normalize(cross(dFdx(vHp), dFdy(vHp)) + vec3(0.0, 1e-9, 0.0)); diffuseColor.rgb *= mix(stone, uWood * (0.6 + 0.8 * hg), 0.85 * smoothstep(0.50, 0.70, hg + 0.35 * abs(hn.y) - 0.05));`,
};
function material(kind, wood, leaf, all = false) { // (all: it stands in the street squares too)
  const raw = new MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0, side: kind === "wood" ? DoubleSide : 0 }), m = all ? raw : masked(raw, kind === "wood" ? "wood" : "inst"), was = m.onBeforeCompile; if (kind !== "rock") m.defines = { ...m.defines, ...MATTE };
  m.onBeforeCompile = (s) => {
    was.call(m, s); s.uniforms.uWood = { value: new Vector3(...reflectance(wood)) }; s.uniforms.uLeaf = { value: leaf };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 lf; varying vec3 vHp; varying vec2 vLf;").replace("#include <project_vertex>", "#include <project_vertex>\nvLf = lf; vHp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\n" + NOISE).replace("#include <color_fragment>", "#include <color_fragment>\n{ " + LOOK[kind] + " }");
    if (kind === "wood") s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal);"); // (a card is lit as its crown is round, from both sides)
  };
  m.customProgramCacheKey = () => `hills-${kind}${all ? "-all" : ""}`; return m;
}
/** A rock in the sea as its ground is (shore.js stoneTop): cells of 2 to 4 m, darker where the waves reach. */
function boulders({ b, S }) {
  const p = [], c = [], x0 = b[0] - 14, z0 = b[1] - 14, W = b[2] - b[0] + 28, D = b[3] - b[1] + 28, s = Math.max(2, Math.max(W, D) / 32), at = (i, j) => { const x = x0 + i * s, z = z0 + j * s, y = stoneTop(S, x, z); return [x, y || -1.5, z]; };
  for (let j = 0; j * s < D; j++) for (let i = 0; i * s < W; i++) { const q = [at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1)]; if (q.every((v) => v[1] < 0)) continue; for (const k of [0, 1, 2, 2, 1, 3]) { p.push(...q[k]); const l = 0.45 + 0.75 * Math.min(1, Math.max(0, q[k][1]) / 1.6); c.push(l, l, l); } }
  const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(new Float32Array(p), 3)); g.setAttribute("color", new BufferAttribute(new Float32Array(c), 3)); g.computeVertexNormals(); return g;
}
/** The canopy's shadow: leafy where its boughs are. */
function shadow(leaf) {
  const m = masked(new MeshDepthMaterial(), "shade"), cut = m.onBeforeCompile; // (no shadow of a wood that a street's square has replaced)
  m.onBeforeCompile = (s) => { cut(s); s.uniforms.uLeaf = { value: leaf };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 lf; varying vec2 vLf;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLf = lf;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vLf; uniform sampler2D uLeaf;").replace("#include <map_fragment>", "if (vLf.x > 0.001 && texture2D(uLeaf, vLf).a < 0.38) discard;"); };
  m.customProgramCacheKey = () => "hills-shadow"; return m;
}
const M4 = new Matrix4(), Q = new Quaternion(), S = new Vector3(), P = new Vector3(), UP = new Vector3(0, 1, 0), Zp = new Vector3(0, 0, 1), D = new Vector3(), PALE = new Color(1.4, 1.38, 1.32), PLAIN = new Color(1, 1, 1), TINT = new Color();

register("tile", {
  id: "hills", order: 45,
  init(st) {
    if (globalThis.document) { const A = leafAtlas(), t = (st.leaf = new DataTexture(A.data, A.w, A.h)); t.colorSpace = SRGBColorSpace; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; }
    st.shadow = shadow(st.leaf);
    st.wood = [[clump(16, STEP, 3.5, 1, 1), clump(16, STEP, 3.5, 1, 40)], [clump(12, STEP, 4.1, 0, 9), clump(12, STEP, 4.1, 0, 77)], [clump(9, 2 * STEP, 8.8, 0, 5)]];
    st.rock = [[face(3, 9, 9), face(17, 9, 9), face(31, 9, 9)], [face(3, 4, 4), face(17, 4, 4), face(31, 4, 4)], [face(3, 2, 3)]];
    st.reed = [[reeds(170, 1, 3), reeds(170, 1, 71)], [reeds(45, 3.2, 3), reeds(45, 3.2, 71)], []];
    st.fern = [[brush(72, 5), brush(72, 33)], [], []]; // (what grows between the trunks)
    for (const l of [...st.wood, ...st.rock, ...st.reed, ...st.fern]) for (const g of l) st.keep.add(g);
  },
  *build(tile, st) { // (in slices: stream.js finishBuild)
    const { t, g, mats, x0, y0 } = tile; const rocks = t.z === 9 && t.rocks?.filter(({ b }) => b[0] + b[2] >= 0 && b[1] + b[3] >= 0 && b[0] + b[2] < 12800 && b[1] + b[3] < 12800); // (each in the tile that has its middle)
    if (rocks?.length) { const gs = rocks.map(boulders).filter((q) => q.attributes.position.count); if (gs.length) { const geo = join(gs), m = material("rock", tile.wild || "#526449", st.leaf, true), im = new InstancedMesh(geo, m, 1); im.setMatrixAt(0, M4.identity()); im.computeBoundingSphere(); im.name = "rocks"; im.castShadow = im.receiveShadow = true; geo.userData.own = true; mats.push(m); g.add(im); } yield; }
    if (t.z !== 9 || !tile.opts.trees || !tile.wild) return;
    const n = Math.round(6400 / STEP), cls = vertexCls(t), CG = hgrid(t)[1], h = (x, z) => tileHeight(t, x0 + x / M_PER_UNIT, y0 + z / M_PER_UNIT), cells = new Map(), at = (i, j) => (i < 0 || j < 0 || i >= n || j >= n ? -1 : cls[Math.floor((j * CG) / n) * CG + Math.floor((i * CG) / n)]), wet = (i, j) => { const c = at(i, j); return c === 1 || c === 9; }; let mw = null, mr = null;
    const lived = new Uint8Array(n * n), H = t.houses; for (let k = 0; k < (H?.x.length || 0); k++) lived[Math.min(n - 1, Math.floor((H.y[k] / 65535) * n)) * n + Math.min(n - 1, Math.floor((H.x[k] / 65535) * n))] = 1; // (no roof under the crowns)
    const add = (x, z, kind, lv, v) => { const c = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`; if (!cells.has(c)) cells.set(c, { wood: [[], [], []], rock: [[], [], []], reed: [[], [], []], fern: [[], [], []] }); cells.get(c)[kind][lv].push(v); };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      if (!i && !(j & 7)) yield;
      const own = cls[Math.floor((j * CG) / n) * CG + Math.floor((i * CG) / n)], [ex, ez] = wander((t.x * n + i + 0.5) * STEP, (t.y * n + j + 0.5) * STEP), hold = (v) => Math.max(0, Math.min(n - 1, v)), c = CG === n ? own : woodEdge(own, at(hold(i + Math.round(ex / STEP)), hold(j + Math.round(ez / STEP)))), k = WOOD[c];
      const r = rnd(i * 1.37 + j * 57.31 + t.x * 3 + t.y), x = (i + 0.5) * STEP, z = (j + 0.5) * STEP;
      // the bank: ground at a water's edge up to 2.5 m over it wears reeds
      const near = (d) => [[d, 0], [-d, 0], [0, d], [0, -d]].filter(([p, q]) => wet(i + p, j + q)), edge = [...near(1), ...near(2)];
      if (edge.length && r < 0.85 && c > 1 && c !== 9) { const low = Math.min(...edge.map(([p, q]) => h(x + p * STEP, z + q * STEP))), y = h(x, z) - low;
        if (y > 0.25 && y < 2.6 && tile.open(x, -z) && tile.dry(x, -z)) for (let q = 0; q < 6; q++) { const a = rnd(r * 91 + q), b = rnd(r * 57 + q * 3), px = x + STEP * (a - 0.5), pz = z + STEP * (b - 0.5); for (const lv of [0, 1]) add(x, z, "reed", lv, [px, h(px, pz), pz, a * 6.283, 0.7 + 0.6 * b, 0, 0, 0, q]); } }
      if (c === 0 || c === 1 || c === 9) continue; // (water)
      const [s, dx, dz] = slope(h, x, z);
      if ((!k && s < STEEP) || !(tile.open(x, -z) && tile.dry(x, -z))) continue;
      const y = h(x, z), wild = k || (s > 0.45 ? 0.6 : 0); // (a steep slope is wooded whatever its 100 m cell's most common class)
      if (wild && !lived[j * n + i] && s < SHEER * (0.7 + 0.5 * r)) {
        // (not on the 25 m squares themselves: seen from above every wood was an orchard. It stays in its row only where the place beside is none for it)
        let [X, Z] = stray(t.x * n + i, t.y * n + j), W = [s, dx, dz]; X += x; Z += z; const sq = (v) => Math.max(0, Math.min(n - 1, Math.floor(v / STEP))), I = sq(X), J = sq(Z), c1 = at(I, J);
        if ((WOOD[c1] || c1 === c || c1 === own || c1 === 6 || c1 === 15) && !lived[J * n + I] && tile.open(X, -Z) && tile.dry(X, -Z)) W = slope(h, X, Z); else { X = x + 8 * (r - 0.5); Z = z; }
        const [w] = W, [, sx, sz] = plane(h, X, Z), lean = [-sx, -sz], put = (px, pz, sc, q) => { if (!tile.dry(px, -pz, c === 12 ? 0 : 4 + 14 * sc)) return; /* (a clump's outer trunks stand 14 m from its middle: they stood in the lakes. Mangrove may) */ const [y0, ax, az] = plane(h, px, pz, STEP * 0.4 * sc); for (const lv of [0, 1]) add((I + 0.5) * STEP, (J + 0.5) * STEP, "wood", lv, [px, y0, pz, q * 6.283, sc, 0, -ax, -az, Math.floor(q * 97)]); }, k1 = wild * (0.65 + 0.7 * r);
        if (wild > 0.7) put(X, Z, k1, r); else for (let q = 0; q < 4; q++) put(X + (q & 1 ? 6 : -6), Z + (q & 2 ? 6 : -6), k1, (r * 7.3 + q * 0.37) % 1); // (shrubs: the same crowns, small and four to a patch)
        if (w < 0.5) for (let q = 0; q < 4; q++) { const px = X + (q & 1 ? 6 : -6), pz = Z + (q & 2 ? 6 : -6); if (tile.dry(px, -pz)) add((I + 0.5) * STEP, (J + 0.5) * STEP, "fern", 0, [px, h(px, pz) - 0.1, pz, (r * 9.1 + q * 1.7) % 6.283, 0.9 + 0.35 * r, 0, ...lean, q]); }
        if (!(i & 1) && !(j & 1)) { const u = X + STEP / 2, v = Z + STEP / 2; add((I + 0.5) * STEP, (J + 0.5) * STEP, "wood", 2, [u, plane(h, u, v, STEP * 0.7)[0] - 2 - 4 * w, v, r * 6.283, 1, wild, ...lean, 0]); }
      }
      if (s > STEEP * (0.85 + 0.35 * r)) { const sea = wet(i + Math.round(3 * dx), j + Math.round(3 * dz)) || wet(i + Math.round(5 * dx), j + Math.round(5 * dz)), H = Math.min(60, STEP * s * (0.75 + 0.5 * r) + 5) * (sea ? 1.35 : 1), v = [x + dx * 2, y + 1.5, z + dz * 2, Math.atan2(dx, dz) + 0.5 * (r - 0.5), STEP * (1.05 + 0.35 * r), H, 0, sea ? 1 : 0, Math.floor(r * 97)]; for (let l = 0; l < 3; l++) add(x, z, "rock", l, v); }
    }
    for (const [key, c] of cells) {
      yield;
      const [ci, cj] = key.split(",").map(Number), cx = (ci + 0.5) * CELL, cz = (cj + 0.5) * CELL, cy = h(cx, cz), lod = new LOD(); lod.position.set(cx, cy, cz);
      const draw = (l, mine = () => true, ox = 0, oz = 0) => {
        const G = new Group();
        for (const kind of ["wood", "rock", "reed", "fern"]) {
          const all = c[kind][l].filter(mine), geos = st[kind][l]; if (!all.length) continue;
          const mat = kind !== "rock" ? (mw ||= material("wood", tile.wild, st.leaf)) : (mr ||= material("rock", tile.wild, st.leaf));
          geos.forEach((geo, gi) => {
            const list = all.filter((v) => v[8] % geos.length === gi); if (!list.length) return;
            const im = new InstancedMesh(geo, mat, list.length), W = kind !== "rock" && tile.woods?.map((w) => reflectance(w)), of = W && reflectance(tile.wild);
            list.forEach((v, q) => {
              P.set(v[0] - cx - ox, v[1] - cy, v[2] - cz - oz);
              if (kind !== "rock") { Q.setFromAxisAngle(UP, v[3]); M4.compose(P, Q, S.set(v[4], v[5] || v[4], v[4])); const e = M4.elements; for (const o of [0, 8]) e[o + 1] -= v[6] * e[o] + v[7] * e[o + 2]; } // (sheared to lie along the slope: the trunks stay upright)
              else { D.set(Math.sin(v[3]), 0.12, Math.cos(v[3])).normalize(); Q.setFromUnitVectors(Zp, D); Q.setFromAxisAngle(UP, v[3]); M4.compose(P, Q, S.set(v[4], v[5], 11)); }
              if (W) { const u = Math.min(1, Math.max(0, v[0] / 6400)), k = Math.min(1, Math.max(0, v[2] / 6400)); im.setColorAt(q, TINT.setRGB(...of.map((c, i) => ((W[0][i] * (1 - u) + W[1][i] * u) * (1 - k) + (W[2][i] * (1 - u) + W[3][i] * u) * k) / c))); } // (between two regions: from the one's green to the other's, as the ground)
              im.setMatrixAt(q, M4); if (kind === "rock") im.setColorAt(q, v[7] ? PALE : PLAIN); // (a wall that falls into the water is washed pale)
            });
            im.computeBoundingSphere(); im.instanceMatrix.onUpload(st.gone); im.castShadow = l === 0 && kind !== "fern"; if (kind !== "rock") im.customDepthMaterial = st.shadow; im.receiveShadow = l === 0; im.userData.part = "trees"; G.add(im);
          });
        }
        return G;
      };
      const nine = new Group(), third = (d) => Math.max(-1, Math.min(1, Math.round(d / PART)));
      for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) {
        const p = new LOD(), ox = a * PART, oz = b * PART, mine = (v) => third(v[0] - cx) === a && third(v[2] - cz) === b;
        p.position.set(ox, 0, oz); for (const l of [0, 1]) { p.addLevel(draw(l, mine, ox, oz), NEAR[l]); if (l) yield; }
        if (p.levels.some((x) => x.object.children.length)) { p.userData.half = PART / 2; COVERED.add(p); nine.add(p); }
      }
      lod.addLevel(nine, 0); lod.addLevel(draw(2), NEAR[2]);
      lod.addLevel(new Group(), NEAR[3]); lod.userData.end = lod.levels.at(-1); lod.userData.end.near = NEAR[3]; lod.userData.half = CELL / 2; COVERED.add(lod); g.add(lod);
    }
    for (const m of [mw, mr]) if (m) mats.push(m);
  },
  dispose(st) { st.leaf?.dispose(); st.shadow.dispose(); for (const l of [...st.wood, ...st.rock, ...st.reed, ...st.fern]) for (const x of l) x.dispose(); },
});
