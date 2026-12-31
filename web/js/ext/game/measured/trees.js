// Street trees grown from a few numbers for each species: a trunk that leans and forks, limbs that split and droop, and
// sprays of leaves on the twigs (cards out of leafAtlas). A tree is 1 m high; whoever draws it scales it.
import { Mesh3, col, mul } from "./mesh.js";
import { rng } from "../logic.js";

/** fork: where the trunk ends; reach: the crown's radius; flat: how level the limbs go; n: limbs at the fork; deep: splits;
 *  card: size of a spray; k: sprays a joint of a twig; spray: its picture; droop; thick: the trunk's radius; lean. All
 *  lengths in shares of the height. */
const KIND = {
  // (leaf: as crowns marked by hand in seven photos of the streets themselves: in the sun hue 74 to 117 and saturation 0.3 to 0.5, in the shade hue 98 to 140; a mask over whole photos caught panes and walls and made them grey)
  tamarind: { fork: 0.33, reach: 0.48, flat: 0.5, n: 4, deep: 4, card: 0.148, k: 10, spray: 0, droop: 1.5, gaps: 0.15, leaf: "#425c3b", bark: "#4d443c", thick: 0.017, lean: 0.1 },
  dipterocarp: { fork: 0.44, reach: 0.22, flat: 0.35, n: 5, deep: 4, card: 0.046, k: 20, spray: 1, droop: 0.3, leaf: "#43583a", bark: "#7d7264", thick: 0.0125, lean: 0.05 },
  khaya: { fork: 0.34, reach: 0.27, flat: 0.45, n: 5, deep: 4, card: 0.052, k: 20, spray: 1, droop: 0.3, leaf: "#3a4f34", bark: "#6a5f52", thick: 0.013, lean: 0.12 },
  terminalia: { fork: 0.52, reach: 0.36, flat: 1, n: 6, deep: 2, card: 0.06, k: 12, spray: 1, droop: 0.05, leaf: "#5a7d58", bark: "#8a8175", thick: 0.009, lean: 0.04, tiers: 3 },
  ficus: { dense: 3.4, fork: 0.3, reach: 0.4, flat: 0.7, n: 5, deep: 4, card: 0.066, k: 20, spray: 1, droop: 0.2, leaf: "#2b452d", bark: "#6e675d", thick: 0.02, lean: 0.08 },
  breadfruit: { dense: 3.2, fork: 0.3, reach: 0.42, flat: 0.55, n: 5, deep: 3, card: 0.17, k: 9, spray: 1, droop: 0.5, leaf: "#335035", bark: "#837a6c", thick: 0.016, lean: 0.06 },
  barringtonia: { dense: 2.4, fork: 0.32, reach: 0.4, flat: 0.6, n: 5, deep: 4, card: 0.075, k: 16, spray: 1, droop: 0.6, leaf: "#3c5235", bark: "#75695a", thick: 0.016, lean: 0.08 },
  mango: { dense: 2.4, fork: 0.24, reach: 0.42, flat: 0.6, n: 5, deep: 4, card: 0.09, k: 16, spray: 1, droop: 0.9, leaf: "#335035", bark: "#5f574c", thick: 0.018, lean: 0.06 },
  casuarina: { dense: 2.2, fork: 0.24, reach: 0.26, flat: 0.4, n: 7, deep: 4, card: 0.085, k: 12, spray: 0, droop: 0.6, leaf: "#2b3a2c", bark: "#594e45", thick: 0.012, lean: 0.05 },
  bottlebrush: { fork: 0.26, reach: 0.5, flat: 1, n: 5, deep: 4, card: 0.13, k: 11, spray: 0, droop: 1.6, gaps: 0.15, leaf: "#475a3a", bark: "#6b5e50", thick: 0.02, lean: 0.16 },
  bougainvillea: { dense: 1.6, fork: 0.3, reach: 0.55, flat: 1, n: 7, deep: 3, card: 0.1, k: 12, spray: 1, droop: 1.3, leaf: "#3c5b34", bark: "#8a8175", thick: 0.018, lean: 0.08, bloom: "#c2477f" },
  clipped: { ball: 1500, fork: 0.5, reach: 0.5, card: 0.13, spray: 1, leaf: "#3a4d33", bark: "#5a4f45", thick: 0.045, lean: 0.02 }, // (a shrub cut round on its stem)
  coconut: { palm: 24, blades: 26, frond: 0.4, blade: 0.085, sag: 1.15, reach: 0.36, leaf: "#4d6a35", bark: "#8b8272", thick: 0.014, lean: 0.12 },
  youngpalm: { palm: 9, blades: 14, frond: 0.75, blade: 0.26, sag: 0.8, reach: 0.5, leaf: "#5c7a38", bark: "#a59b86", thick: 0.05, lean: 0.03 }, // (planted low: a swollen foot, few fronds)
  fanpalm: { palm: 26, fan: 11, frond: 0.13, blade: 0.085, sag: 0.9, skirt: 14, reach: 0.17, leaf: "#48623a", bark: "#7a6a58", thick: 0.016, lean: 0.02 },
  bush: { fork: 0.05, reach: 0.4, flat: 1.6, n: 7, deep: 3, card: 0.13, k: 6, spray: 1, droop: 0.6, leaf: "#335537", bark: "#5a4f45", thick: 0.012, lean: 0.1 },
};
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
/** Of the three shapes of a species, the one that carries its first leaves nearest to `base` (a share of the height). */
export const shapeOf = (sp, base, i) => (base ? (base < 0.36 ? 0 : base < 0.43 ? 1 : 2) : i % 3);
export const reachOf = (sp) => (KIND[sp] || KIND.dipterocarp).reach;

/** One tree of a species 1 m high, its foot at (0, 0, 0), as one mesh (uv: leafAtlas): the leaves and the wood under
 *  them fade together. mesh.leaf: the vertices from there on are leaves. far: the same limbs with fewer, larger sprays. */
export function treeMesh(sp, seed, far = false) {
  const K0 = KIND[sp] || KIND.dipterocarp, K = { ...K0, fork: K0.fork * [0.78, 1, 1.24][seed] }, r = rng(9000 + seed * 131), m = new Mesh3(), bark = col(K.bark), green = col(K.leaf).map((v) => v + 0.02) /* (the waxy skin's own reflection, grey) */, twigs = [];
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], unit = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  /** A limb of n joints from p along d, l long, tapering t0 → t1; its joints. */
  const limb = (p, d, l, t0, t1, n, sides, bend, lift, foot = 1) => { // (foot: how much wider it leaves the ground)
    const P = [[p, d, t0 * foot]]; let q = p, e = d;
    for (let i = 1; i <= n; i++) { e = unit([e[0] + (r() - 0.5) * bend, e[1] + (r() - 0.5) * bend, e[2] + (r() - 0.5) * bend + lift]); q = add(q, e, l / n); P.push([q, e, t0 + ((t1 - t0) * i) / n]); }
    if (!sides) return P;
    const s = unit(cross(d, Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])), long = l * 7.8, v0 = r(), R = P.map(([o, k, t], i) => { const u = unit(cross(cross(k, s), k)), w = cross(k, u); return Array.from({ length: sides + 1 }, (_, j) => { const a = (j / sides) * 6.28319, N = add([u[0] * Math.cos(a), u[1] * Math.cos(a), u[2] * Math.cos(a)], w, Math.sin(a)); return m.v(add(o, N, t), N, mul(bark, 0.85 + 0.25 * r()), 0, [0.675 + 0.316 * (j / sides) * Math.min(1, t0 * 60), v0 + (long * i) / n]); }); });
    for (let i = 0; i < n; i++) for (let j = 0; j < sides; j++) { m.tri(R[i][j], R[i][j + 1], R[i + 1][j + 1]); m.tri(R[i][j], R[i + 1][j + 1], R[i + 1][j]); }
    return P;
  };
  if (K.ball) { // a dome of leaves over a short stem, flat below, its shade darker towards the inside
    limb([0, 0, -0.02], [0, 0, 1], K.fork, K.thick, K.thick * 0.8, 3, 8, 0.05, 0, 1.3); m.leaf = m.count; const u0 = K.spray / 3;
    for (let i = 0, n = far ? K.ball / 4 : K.ball; i < n; i++) {
      const w = i * 2.39996, z = 1 - (1.35 * (i + 0.5)) / n, q = Math.sqrt(Math.max(0, 1 - z * z)), N = unit([Math.cos(w) * q, Math.sin(w) * q, z]), k = r() < 0.3 ? 0.86 : 0.98, p = [N[0] * 0.46 * k, N[1] * 0.46 * k, 0.58 + N[2] * 0.4 * k], s0 = unit(cross(N, [0.3, 0.1, 1])), a = r() * 6.28, s = add(s0.map((v) => v * Math.cos(a)), cross(N, s0), Math.sin(a)), d = unit(add(cross(N, s), N, 0.45)), h = K.card * (far ? 1 : 0.5), c = mul(green, (k < 0.9 ? 0.5 : 0.95) * (0.75 + r() * 0.45) * (0.62 + 0.38 * Math.max(0, z)));
      m.quad(add(p, s, -h), add(p, s, h), add(add(p, d, h * 1.6), s, h), add(add(p, d, h * 1.6), s, -h), c, 0, [[u0 + 0.004, 0.01], [u0 + 0.329, 0.01], [u0 + 0.329, 0.99], [u0 + 0.004, 0.99]], N);
    }
    return m;
  }
  if (K.palm) return palm();
  /** A palm: one stem, no limbs; its fronds spring from the top, each a rib that bends under its weight, with a row of narrow blades on both sides (coconut) or a fan of them at the end; skirt: the dead ones that hang on the stem. */
  function palm() {
    const lean = unit([K.lean * [0.2, 1, 0.55][seed], 0, 1]), reach = K.fan ? K.frond + K.blade * 1.3 : K.frond, T = limb([0, 0, -0.02], lean, 1 - reach * 0.55, K.thick, K.thick * 0.7, 7, 10, K.lean * 0.15, 0.06, 1.7), [top] = T[7], dead = col("#7d6a4c"), n = K.palm + (K.skirt || 0); m.leaf = m.count;
    const leafy = (p, d, l, w, c, up) => { const s = unit(cross(d, up)), q = add(p, d, l * 0.5), e = add(add(p, d, l), [0, 0, -l * 0.22]), U = [0.7, 0.72], N = unit(add(up, [0, 0, 1], 0.6)); m.quad(p, add(q, s, w), e, add(q, s, -w), [mul(c, 0.8), c, mul(c, 1.15), c], 0, [[U[0], 0.1], [U[1], 0.2], [U[0], 0.3], [U[1], 0.4]], N); m.quad(p, add(q, s, -w), e, add(q, s, w), [mul(c, 0.7), mul(c, 0.85), c, mul(c, 0.85)], 0, [[U[0], 0.1], [U[1], 0.2], [U[0], 0.3], [U[1], 0.4]], N); };
    for (let i = 0; i < n; i++) {
      const old = i >= K.palm, k = old ? 1 : i / K.palm, w = i * 2.39996 + r() * 0.3, el = old ? -1.1 - r() * 0.3 : 1.35 - 1.75 * k + (r() - 0.5) * 0.2, c = mul(old ? dead : mix(green, dead, k > 0.9 ? 0.45 : 0), 0.75 + r() * 0.4), L = K.frond * (old ? 0.75 : 0.8 + r() * 0.25), J = 7;
      let p = old ? add(top, lean, -0.05 - r() * 0.12) : top, d = unit([Math.cos(w) * Math.cos(el), Math.sin(w) * Math.cos(el), Math.sin(el)]); const P = [[p, d]];
      for (let j = 1; j <= J; j++) { p = add(p, d, L / J); d = unit(add(d, [0, 0, -K.sag * 0.14 * (0.4 + j / J)])); P.push([p, d]); }
      const side = unit(cross(P[0][1], [0, 0, 1])), rib = K.thick * 0.16;
      for (let j = 0; j < J; j++) { const [a, da] = P[j], [b] = P[j + 1], o = rib * (1 - j / J), up = cross(side, da), cc = mul(c, 1.2); for (const f of [1, -1]) m.quad(add(a, side, -o * f), add(a, side, o * f), add(b, side, o * f * 0.8), add(b, side, -o * f * 0.8), cc, 0, [[0.7, 0], [0.72, 0], [0.72, 0.1], [0.7, 0.1]], up); }
      if (K.fan) { const [e, de] = P[J], up = cross(side, de), F = far ? 7 : K.fan; for (let j = 0; j < F; j++) { const a = (j / (F - 1) - 0.5) * 4.2, v = unit(add(de.map((x) => x * Math.cos(a)), side, Math.sin(a))); leafy(e, v, K.blade * (0.8 + 0.4 * Math.cos(a * 0.7)), K.blade * (far ? 0.2 : 0.13), c, up); } continue; }
      const B = far ? 12 : K.blades; for (let j = 0; j < B; j++) { const t = 0.16 + (0.84 * j) / B, g = t * J, i0 = Math.min(J - 1, g | 0), a = add(P[i0][0], P[i0][1], (L / J) * (g - i0)), de = P[i0][1], up = cross(side, de), l = K.blade * (0.55 + 0.75 * Math.sin(Math.PI * Math.min(1, 0.22 + 0.72 * t))); for (const s of [1, -1]) leafy(a, unit(add(add(side.map((x) => x * s), de, 0.75), [0, 0, -0.35 - 0.3 * r()])), l, l * (far ? 0.12 : 0.065), mul(c, 0.85 + r() * 0.3), up); }
    }
    let H = 0; for (let i = 1; i < m.p.length; i += 3) H = Math.max(H, m.p[i]);
    for (let i = 0; i < m.p.length; i++) m.p[i] /= H;
    return m;
  }
  const split = (p, d, l, t, depth) => {
    const P = limb(p, d, l, t, t * 0.64, 3, depth > 2 ? (far ? 4 : 6) : far && depth < 2 ? 0 : 3, 0.4, 0.07 * (1 - K.flat) - (depth ? 0 : K.droop * 0.25)), [q, e] = P[3];
    if (depth <= 1) twigs.push(...P.slice(1));
    if (!depth) return;
    const n = 2 + (r() < 0.4 ? 1 : 0), s = unit(cross(e, [0.3, 0.2, 1])), u = cross(s, e), w = r() * 6.28;
    for (let i = 0; i < n; i++) { const a = w + (i * 6.28) / n + r() * 0.7, o = 0.42 + r() * 0.35; split(q, unit([0, 1, 2].map((j) => e[j] + (s[j] * Math.cos(a) + u[j] * Math.sin(a)) * o)), l * (0.66 + r() * 0.2), t * 0.62, depth - 1); }
  };
  const w0 = r() * 6.28, lean = unit([Math.cos(w0) * K.lean, Math.sin(w0) * K.lean, 1]);
  for (let i = 0; i < 7; i++) r(); // (keeps the shapes the seeds gave)
  const T = limb([0, 0, -0.02], lean, K.tiers ? 0.86 : K.fork, K.thick, K.thick * (K.tiers ? 0.3 : 0.74), 5, 10, K.lean, 0.05, 1.5), top = T[5];
  if (K.tiers) for (let k = 0; k < K.tiers; k++) { const h = K.fork + ((0.82 - K.fork) * k) / (K.tiers - 1), j = Math.min(4, Math.floor((h / 0.86) * 5)), f = (h / 0.86) * 5 - j, p = T[j][0].map((v, i) => v + (T[j + 1][0][i] - v) * f), w = r() * 6; for (let i = 0; i < K.n; i++) { const a = w + (i * 6.28) / K.n; split(p, unit([Math.cos(a), Math.sin(a), 0.16]), K.reach * (0.42 - 0.08 * k), K.thick * 0.42, K.deep - 1); } }
  else for (let i = 0; i < K.n; i++) { const a = (i * 6.28) / K.n + r() * 0.8, o = i ? 0.35 + K.flat * (0.4 + r() * 0.6) : 0.15; split(top[0], unit([Math.cos(a) * o, Math.sin(a) * o, 1]), (1 - K.fork) * (0.24 + r() * 0.08), K.thick * 0.56, K.deep); }
  // sprays round the twigs, lit as one rounded crown: their normals point out of it
  m.leaf = m.count;
  const lo = Math.min(...twigs.map((v) => v[0][2])), hi = Math.max(...twigs.map((v) => v[0][2])), mid = [0, 1].map((i) => twigs.reduce((s, v) => s + v[0][i], 0) / twigs.length), wide = twigs.map((v) => Math.hypot(v[0][0] - mid[0], v[0][1] - mid[1])).sort((a, b) => a - b)[Math.floor(twigs.length * 0.97)], C = [mid[0], mid[1], lo + (hi - lo) * 0.35], u0 = K.spray / 3;
  const want = (K.gaps ? 1250 : K.deep > 3 ? 4200 : 1900) * (K.dense || 1) * (far ? (K.gaps ? 0.4 : 0.24) : 1), big = far ? (K.gaps ? 1.25 : 1.6) : 0.95, k = Math.max(far ? 0 : 1, Math.min(K.k * (K.dense || 1), want / twigs.length)); // (as many cards whatever the splits gave)
  for (const [p, e] of twigs) { const hang = Math.min(1, Math.hypot(p[0] - C[0], p[1] - C[1]) / wide), thin = r() < (K.gaps || 0), tone = K.gaps ? 0.62 + 0.62 * r() : 1; for (let i = 0; i < Math.floor((thin ? 0.15 * k : k) + r()); i++) { // (gaps: the share of twigs that are nearly bare: the sky shows)
    const a = r() * 6.28, side = unit([Math.cos(a), Math.sin(a), 0]), d = unit(add(add([e[0] * 0.8, e[1] * 0.8, e[2] * 0.4], side, 0.9), [0, 0, -K.droop * (0.3 + r()) * (K.gaps ? 0.7 + 0.8 * hang : 1)])), s0 = unit(cross(d, [0, 0, 1])), up = cross(s0, d), t = (r() - 0.5) * 1.7, s = add(s0.map((v) => v * Math.cos(t)), up, Math.sin(t));
    const rim = Math.min(1, Math.hypot((p[0] - C[0]) / wide, (p[1] - C[1]) / wide, (p[2] - C[2]) / (hi - lo + 0.01) / 0.7)), c = big * K.card * (0.75 + r() * 0.55) * (1.15 - 0.4 * rim), h = c * 0.5, q = add([p[0] + (r() - 0.5) * 0.07, p[1] + (r() - 0.5) * 0.07, p[2] + (r() - 0.5) * 0.06], d, -c * 0.3), out = unit(add([p[0] - C[0], p[1] - C[1], (p[2] - C[2]) * 1.2], [0, 0, 0.12])), g = mul(K.bloom && r() < 0.1 ? col(K.bloom) : green, tone * (0.3 + 0.62 * rim) * (0.78 + r() * 0.44)), warm = r() * 0.12, cc = [g[0] * (1 + warm), g[1], g[2] * (1 - warm * 0.5)], tip = mul(cc, 1.18), N = unit(add(out, up, 0.35));
    if (K.gaps && !far) { // (a frond bends under its own weight: its outer half hangs)
      const half = add(q, d, c * 0.5), d2 = unit(add(d, [0, 0, -1.1])), end = add(half, d2, c * 0.55), md = mul(cc, 1.09), uv = (v0, v1) => [[u0 + 0.004, v0], [u0 + 0.329, v0], [u0 + 0.329, v1], [u0 + 0.004, v1]];
      m.quad(add(q, s, -h), add(q, s, h), add(half, s, h), add(half, s, -h), [cc, cc, md, md], 0, uv(0.01, 0.5), N); m.quad(add(half, s, -h), add(half, s, h), add(end, s, h), add(end, s, -h), [md, md, tip, tip], 0, uv(0.5, 0.99), N); continue;
    }
    m.quad(add(q, s, -h), add(q, s, h), add(add(q, d, c), s, h), add(add(q, d, c), s, -h), [cc, cc, tip, tip], 0, [[u0 + 0.004, 0.01], [u0 + 0.329, 0.01], [u0 + 0.329, 0.99], [u0 + 0.004, 0.99]], N);
  } }
  // to size: 1 m high, the crown as wide as the species'
  const H = hi + K.card * 0.3, S = K.reach / (wide + K.card * 0.4), V = m.p;
  for (let i = 0; i < V.length; i += 3) { const y = V[i + 1] / H, z = 1 + (S - 1) * Math.max(0, Math.min(1, (V[i + 1] - K.fork * 0.75) / (K.fork * 0.5))); V[i] *= z; V[i + 2] *= z; V[i + 1] = y; }
  return m;
}

/** Three pictures side by side, drawn: a spray of a tamarind (leaflets in pairs), a bough of broad leaves (their stems at
 *  the bottom), bark. → {data, w, h}: rgba rows from the bottom up; clear pixels keep a leaf's colour (no dark rims in
 *  the mip levels). */
export function leafAtlas() {
  const N = 512, c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true }), r = rng(77); c.width = 3 * N; c.height = N;
  const shade = () => { const v = 165 + r() * 90; return `rgb(${v | 0},${v | 0},${v | 0})`; }, at = (X, Y, a, f) => { x.save(); x.translate(X, Y); x.rotate(a); f(); x.restore(); };
  const line = (l, w, v = "rgb(120,110,86)") => { x.strokeStyle = v; x.lineWidth = w; x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -l); x.stroke(); };
  const feather = (l) => { line(l, 0.9); for (let y = 3; y < l; y += 3.6) { x.fillStyle = shade(); const s = 8.5 * Math.sin(Math.PI * Math.min(0.94, 0.2 + (0.76 * y) / l)); for (const k of [-1, 1]) at(0, -y, k * 1.2, () => { x.beginPath(); x.ellipse(0, -s / 2, 1.35, s / 2, 0, 0, 7); x.fill(); }); } };
  const blade = (l, w) => { x.fillStyle = shade(); x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(w, -l * 0.25, w, -l * 0.7, 0, -l); x.bezierCurveTo(-w, -l * 0.7, -w, -l * 0.25, 0, 0); x.fill(); x.strokeStyle = "rgba(110,115,82,0.5)"; x.lineWidth = 1.2; x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -l * 0.92); x.stroke(); };
  at(N / 2, N - 4, 0, () => { line(N - 70, 3.5); for (const [y0, a0, l0] of [[0, 0, N - 70], [40, -0.85, 215], [95, 0.8, 225], [165, -0.72, 225], [235, 0.7, 205], [305, -0.6, 150], [350, 0.55, 120]]) at(0, -y0, a0, () => { if (y0) line(l0, 2); for (let y = y0 ? 26 : 60, i = 0; y < l0; y += y0 ? 13 : 17, i++) at(0, -y, (i & 1 ? 1 : -1) * (0.75 + r() * 0.45), () => feather(46 + r() * 24)); at(0, -l0, 0, () => feather(58)); }); });
  at(N * 1.5, N - 4, 0, () => { line(N - 130, 4); for (const [y0, l0, a0] of [[90, 210, -0.8], [140, 220, 0.75], [250, 150, -0.65]]) at(0, -y0, a0, () => line(l0, 2.5)); for (let i = 0; i < 78; i++) { const y = 70 + r() * (N - 165), k = i % 2 ? 1 : -1, wid = 170 * Math.sin(Math.PI * Math.min(1, 0.18 + (0.8 * y) / N)); at(k * r() * wid, -y, k * (0.2 + r() * 1.2), () => blade(40 + r() * 26, 11 + r() * 7)); } for (let i = 0; i < 6; i++) at(0, -(N - 120), (i - 2.5) * 0.42, () => blade(52 + r() * 18, 14)); });
  x.fillStyle = "rgb(205,205,205)"; x.fillRect(2 * N, 0, N, N);
  for (let i = 0; i < 520; i++) { const X = 2 * N + r() * N, Y = r() * N, l = 14 + r() * 70; x.strokeStyle = r() < 0.6 ? `rgba(60,54,48,${0.25 + r() * 0.5})` : `rgba(255,250,238,${0.15 + r() * 0.3})`; x.lineWidth = 1 + r() * 3.4; x.beginPath(); x.moveTo(X, Y); x.quadraticCurveTo(X + (r() - 0.5) * 14, Y + l / 2, X + (r() - 0.5) * 9, Y + l); x.stroke(); }
  const W = 3 * N, d = x.getImageData(0, 0, W, N).data, out = new Uint8Array(d.length);
  for (let j = 0; j < N; j++) for (let i = 0; i < W; i++) { const p = ((N - 1 - j) * W + i) * 4, q = (j * W + i) * 4, a = i >= 2 * N ? 255 : d[p + 3]; out[q] = a > 40 ? d[p] : 205; out[q + 1] = a > 40 ? d[p + 1] : 205; out[q + 2] = a > 40 ? d[p + 2] : 205; out[q + 3] = a; }
  return { data: out, w: W, h: N };
}
/** The bark's third of the atlas out of a photo scan, once it is here: A = leafAtlas(). */
export async function scanBark(A, url) {
  const N = A.h, im = await createImageBitmap(await (await fetch(url)).blob(), { resizeWidth: N / 2, resizeHeight: N / 2 }), x = Object.assign(document.createElement("canvas"), { width: N / 2, height: N / 2 }).getContext("2d");
  const H = N / 2; x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, H, H).data, l = (p) => d[p] * 0.3 + d[p + 1] * 0.59 + d[p + 2] * 0.11; let mean = 0; for (let p = 0; p < d.length; p += 4) mean += l(p) / (H * H);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = (j * A.w + 2 * N + i) * 4, v = Math.max(28, Math.min(255, 175 + (l(((j % H) * H + (i % H)) * 4) - mean) * 2.2)); A.data[q] = v; A.data[q + 1] = v * 0.985; A.data[q + 2] = v * 0.95; }
}
