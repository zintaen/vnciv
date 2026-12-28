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
vec3 treeLeaf(vec2 q) { float l = tf_light(q), w = tf_warm(q); return l * vec3(1.0 + w, 1.0, 1.0 - w); }`;

/** A tree's geometry `g` (a new one over the model's buffers) made the copy that stands at (x, z): for a mesh of its own, whose place is its owner's. */
export function ownShape(g, x, z) {
  const f = treeForm(x, z), P = g.attributes.position, C = g.attributes.color, W = g.attributes.wind, p = P.clone(), c = C.clone(), leaf = [f.light * (1 + f.warm), f.light, f.light * (1 - f.warm)];
  for (let i = 0; i < P.count; i++) { p.setXYZ(i, ...shapeOf(f, [P.getX(i), P.getY(i), P.getZ(i)])); if (W?.getY(i) > 0.01) for (let k = 0; k < 3; k++) c.setComponent(i, k, Math.min(1, C.getComponent(i, k) * leaf[k])); }
  g.setAttribute("position", p); g.setAttribute("color", c); return g;
}
const step = (a, b, v) => { const u = Math.min(1, Math.max(0, (v - a) / (b - a))); return u * u * (3 - 2 * u); };
/** treeShape for one point [x, y, z] (tree f: treeForm), for a tree that leaves its place: felled, it keeps the shape it had. */
export function shapeOf(f, [x, y, z]) {
  const r = Math.hypot(x, z), a = Math.atan2(z, x), leafy = step(1.8, 4.5, y) * step(0.5, 1.6, r);
  const k = (f.girth + (f.spread - f.girth) * leafy) * (1 + leafy * (f.oval * Math.cos(2 * a + f.ovalAt) + f.lobe * Math.sin(3 * a + f.lobeAt))), [dx, dz] = stemAt(f, y);
  return [x * k + dx, y * f.tall, z * k + dz];
}
