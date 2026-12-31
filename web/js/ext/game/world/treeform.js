// No two trees alike: each copy of a tree model takes its own height, girth, lean, bend, crown and leaf colour from where
// it stands, the same tree every time. The numbers are written once, here: the vertex shader (FORM_V, assets.js windPatch)
// and whoever needs them on the CPU (the trunk's collision, the number plate) read the same table. A place is the
// instance's own x and z (scene metres, of its tile or scene: not the moving frame's).
// ponytail: smooth waves over the ground, not a hash: 32-bit places give the same tree on every GPU, and trees a street's
// spacing apart fall on unrelated phases (treeform.test.mjs measures it).

/** name: [mean, how far to each side, waves along x, along z, phase]. */
export const FORM = {
  tall: [1.1, 0.1, 1.31, 0.93, 0.4], // the stem and all on it; never under 1: what keeps clear of a truck stays clear (assets.js clearStem)
  girth: [1.02, 0.17, 0.87, 1.57, 1.9], // of the stem, with a share of tall
  leanX: [0, 0.035, 1.13, -0.71, 2.7], leanZ: [0, 0.035, -0.67, 1.21, 0.9], // m sideways a metre up
  bendX: [0, 0.35, 0.59, 1.43, 3.8], bendZ: [0, 0.35, 1.49, -0.53, 5.1], // m sideways 10 m up, less below and above
  spread: [1.02, 0.15, 1.73, 0.41, 1.2], // of the crown, across
  oval: [0.1, 0.06, 0.47, 1.69, 4.4], ovalAt: [3, 3, 0.77, 1.03, 0.2], // longer one way
  lobe: [0.12, 0.06, 1.37, 1.19, 2.2], lobeAt: [3, 3, 1.01, -0.83, 5.7], // boughs longer on some sides
  light: [1, 0.13, 1.61, 0.73, 3.1], warm: [0, 0.07, 0.69, 1.33, 1.5], // of the leaves
};
const wave = ([m, d, a, b, c], x, z) => m + d * Math.sin(x * a + z * b + c);
/** The numbers of the tree that stands at (x, z). */
export function treeForm(x, z) {
  const f = {}; for (const k in FORM) f[k] = wave(FORM[k], x, z);
  f.girth *= 0.5 + 0.5 * f.tall; return f;
}
const bow = (y) => (y > 0 ? (y * y * Math.exp(2 - y / 5)) / 100 : 0);
/** Where the stem's middle is `y` m up (model metres), [dx, dz] from its foot. */
export const stemAt = (f, y) => { const Y = Math.max(0, y * f.tall); return [f.leanX * Y + f.bendX * bow(Y), f.leanZ * Y + f.bendZ * bow(Y)]; };
/** Which of n shapes of its species stands at (x, z). */
export const shapeAt = (x, z, n) => Math.min(n - 1, Math.floor(n * (0.5 + Math.asin(Math.sin(x * 0.97 + z * 1.27 + 0.6)) / Math.PI)));

const g = (v) => { const s = String(v); return /[.e]/.test(s) ? s : s + ".0"; };
/** GLSL: float tf_<name>(vec2 at) for each number, and treeShape(p, at): where the model's point p stands in that copy. */
export const FORM_V = Object.entries(FORM).map(([k, [m, d, a, b, c]]) => `float tf_${k}(vec2 q) { return ${g(m)} + ${g(d)} * sin(q.x * ${g(a)} + q.y * ${g(b)} + ${g(c)}); }`).join("\n") + `
vec3 treeShape(vec3 p, vec2 q) {
  float tall = tf_tall(q), r = length(p.xz), a = r > 0.0 ? atan(p.z, p.x) : 0.0, y = p.y * tall, up = max(y, 0.0);
  float leafy = smoothstep(1.8, 4.5, p.y) * smoothstep(0.5, 1.6, r); // (0: the stem, 1: the crown)
  float k = mix(tf_girth(q) * (0.5 + 0.5 * tall), tf_spread(q), leafy);
  k *= 1.0 + leafy * (tf_oval(q) * cos(2.0 * a + tf_ovalAt(q)) + tf_lobe(q) * sin(3.0 * a + tf_lobeAt(q)));
  float bow = up * up * exp(2.0 - up / 5.0) / 100.0;
  return vec3(p.x * k + tf_leanX(q) * up + tf_bendX(q) * bow, y, p.z * k + tf_leanZ(q) * up + tf_bendZ(q) * bow);
}
vec3 treeCut(vec3 p, vec3 c) {
  if (c.x <= 1.5) return vec3(-1.0, -1.0, -1.0);
  float a = fract(c.z) * 6.2831853, b = fract(c.y) * 6.2831853;
  return vec3(p.y - c.x, floor(c.z) / 16.0 - 32.0 - p.x * cos(a) - p.z * sin(a), c.y > 0.0 ? p.x * cos(b) + p.z * sin(b) - floor(c.y) / 16.0 : -1.0);
}
vec3 treeLeaf(vec2 q) { float l = tf_light(q), w = tf_warm(q); return l * vec3(1.0 + w, 1.0, 1.0 - w); }`;

/* A grown tree by a power line is pruned round the wires, as the power company does it in a town (Circular 07/2001/TT-BCN, II.5a: tall trees in a city are only pruned to
 * keep the distance; an old text, taken for the practice). Nothing is bent or shrunk for it: what stands in the wires' room is taken away, leaf and bough, to the very line of
 * the cut (the fragments are left out: CUT_F), and the rest is the tree as it grew. The room is all that is higher than T, but for SLOPE m up a metre on the side
 * that is turned away from the line; and all beyond the nearest pole. The cut travels as the instance's paintB, which no tree's own paints use
 * (materials have no attribute left for one more; anything else puts [1, 1, 1] there: no cut). All in the model's own metres and directions.
 * [T, m of the pole's side ×16 + its direction, (m of the wires' side + 32) ×16 + its direction]. */
export const SLOPE = 12;
const TAU = 2 * Math.PI, turn = (a) => { const f = (((a / TAU) % 1) + 1) % 1; return Math.min(0.9995, f); }, fract = (v) => v - Math.floor(v);
/** GLSL: a fragment of a pruned tree that the cut took. vCut = treeCut(): above T, beside the line, beyond the pole; all linear, so it is exact on a face. */
export const CUT_F = `if (vCut.z > 0.0 || vCut.x > ${g(SLOPE)} * max(0.0, vCut.y)) discard;`;
/** Where the saw went one looks at the inside of the bough (its far wall): that is the cut face, in the colour of end grain. vCut.w: a leaf. */
export const GRAIN_F = "if (!gl_FrontFacing && vCut.w < 0.5 && abs(vCut.y + 1.0) > 0.001) diffuseColor.rgb = vec3(0.42, 0.30, 0.18);";
export const cutCode = (T, { wire, pole = null } = {}) => [T, pole ? Math.floor(pole[0] * 16) + turn(pole[1]) : 0, Math.floor((wire[0] + 32) * 16) + turn(wire[1])];
/** How high the crown may be at (x, z) from the foot. */
export function cutTop(c, x, z) { const a = fract(c[2]) * TAU; return c[0] + SLOPE * Math.max(0, Math.floor(c[2]) / 16 - 32 - x * Math.cos(a) - z * Math.sin(a)); }
/** Did the cut take the point [x, y, z]? */
export function cutOff(c, [x, y, z]) {
  if (!c || c[0] <= 1.5) return false;
  if (c[1] > 0) { const a = fract(c[1]) * TAU; if (x * Math.cos(a) + z * Math.sin(a) > Math.floor(c[1]) / 16) return true; }
  return y > cutTop(c, x, z);
}
/** A tree's geometry `g` (a new one over the model's buffers) made the copy that stands at (x, z): for a mesh of its own, whose place is its owner's. */
export function ownShape(g, x, z, cut = null) {
  const f = treeForm(x, z), P = g.attributes.position, C = g.attributes.color, W = g.attributes.wind, p = P.clone(), c = C.clone(), leaf = [f.light * (1 + f.warm), f.light, f.light * (1 - f.warm)];
  for (let i = 0; i < P.count; i++) { p.setXYZ(i, ...shapeOf(f, [P.getX(i), P.getY(i), P.getZ(i)])); if (W?.getY(i) > 0.01) for (let k = 0; k < 3; k++) c.setComponent(i, k, Math.min(1, C.getComponent(i, k) * leaf[k])); }
  if (cut && cut[0] > 1.5 && g.index) { // (pruned: without the faces whose middle the cut took; a face stays in its material's group)
    const I = g.index.array, G = g.groups.length ? g.groups : [{ start: 0, count: I.length }], out = [], at = (i) => [p.getX(i), p.getY(i), p.getZ(i)];
    const gs = G.map((q) => { const s0 = out.length; for (let i = q.start; i < q.start + q.count; i += 3) { const [a, b, d] = [at(I[i]), at(I[i + 1]), at(I[i + 2])]; if (!cutOff(cut, a.map((v, k) => (v + b[k] + d[k]) / 3))) out.push(I[i], I[i + 1], I[i + 2]); } return { ...q, start: s0, count: out.length - s0 }; });
    g.setIndex(out); if (g.groups.length) g.groups = gs;
  }
  g.setAttribute("position", p); g.setAttribute("color", c); return g;
}
/** How far the crown of a model (its kit.json entry) reaches from its foot towards the model's angle `a`, m (tree f: treeForm); its lean counts whole. */
export function crownAt(f, { size, reach = Math.hypot(size[0], size[2]) / 2 }, a) {
  const [dx, dz] = stemAt(f, 0.85 * size[1]); return reach * Math.max(f.girth, f.spread * (1 + f.oval * Math.cos(2 * a + f.ovalAt) + f.lobe * Math.sin(3 * a + f.lobeAt))) + Math.hypot(dx, dz);
}
const step = (a, b, v) => { const u = Math.min(1, Math.max(0, (v - a) / (b - a))); return u * u * (3 - 2 * u); };
/** treeShape for one point [x, y, z] (tree f: treeForm), for a tree that leaves its place: felled, it keeps the shape it had. */
export function shapeOf(f, [x, y, z]) {
  const r = Math.hypot(x, z), a = Math.atan2(z, x), leafy = step(1.8, 4.5, y) * step(0.5, 1.6, r);
  const k = (f.girth + (f.spread - f.girth) * leafy) * (1 + leafy * (f.oval * Math.cos(2 * a + f.ovalAt) + f.lobe * Math.sin(3 * a + f.lobeAt))), [dx, dz] = stemAt(f, y);
  return [x * k + dx, y * f.tall, z * k + dz];
}
