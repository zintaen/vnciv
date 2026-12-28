// The body of a road sign: a few flat plates (disc, triangle, octagon, square, board, cross) with thickness, rim, back, rails
// and clamps on a steel post, made once per shape, size and pair of colours; the figure is one of core/signs.js's faces laid
// on it (world/signs.js). There is no model per code. Heights and gaps: QCVN 41:2024/BGTVT, Articles 18 to 20.
import { BufferAttribute, BufferGeometry, Color, Shape, ShapeGeometry } from "../../../vendor/three/three.module.js";
import { faceOf, farColours, outline, plateOf, ROAD, seeThrough, signDoc, signOf } from "../../../core/signs.js";
import { assetInfo, putAsset } from "../assets.js";
import { THINGS } from "./knock.js";

const GAP = 0.05, POST = 0.04, FRONT = 0.058, BACK = 0.055; // m: between two signs, the post's radius, the plate's two sides off the post's axis
const FOOT = { town: 2.0, open: 1.8, low: 1.35 }; // the lowest plate's lower edge above the road (S.507 stands low)
/** The order on one post, from the top (Article 18): prohibition, mandatory, warning, guide; an additional plate goes under its sign. */
export const ORDER = { P: 0, R: 1, W: 2, I: 3, S: 4 };

/** [[code, value]] on one post by a road of type `road` → [{code, value, w, h, y (the plate's middle over the road)}], top first; empty where the table knows none. */
export function plates(codes, road = ROAD.town) {
  const L = codes.filter(([c]) => signOf(c)?.w).slice(0, 4).map(([code, value]) => ({ code, value, ...plateOf(code, road) }));
  if (signOf(L[0]?.code)?.d) { const q = L[0]; q.y = (signOf(q.code).up || 0) / 100 + q.h / 2; return [q]; } // (a kilometre post, a marker: its own body, not on a sign's post)
  let y = L[0]?.code === "S.507" ? FOOT.low : road === ROAD.town ? FOOT.town : FOOT.open;
  for (const q of L.slice().reverse()) { q.y = y + q.h / 2; y += q.h + GAP; }
  return L;
}

const lin = (hex) => { const c = new Color(hex); return [c.r, c.g, c.b]; }, STEEL = lin("#a9adb0"), DARK = lin("#8d9296"), RED = lin("#b3252c"), WHITE = lin("#e9e9e4");
class Body {
  p = []; n = []; c = []; rm = []; i = [];
  v(x, y, z, n, c, rm) { this.p.push(x, y, z); this.n.push(...n.map((q) => Math.round(q * 127))); this.c.push(...c.map((q) => Math.round(q * 255))); this.rm.push(...rm); return this.p.length / 3 - 1; }
  /** ring: [[x, y]] counter-clockwise from the front; a flat face at z towards s (+1 the front). */
  flat(ring, z, s, c, rm) {
    const at = ring.map(([x, y]) => this.v(x, y, z, [0, 0, s], c, rm));
    for (let k = 1; k + 1 < at.length; k++) this.i.push(at[0], ...(s > 0 ? [at[k], at[k + 1]] : [at[k + 1], at[k]]));
  }
  /** As flat(), for an outline that is not convex. */
  cap(ring, z, s, c, rm) {
    const g = new ShapeGeometry(new Shape(ring.map(([x, y]) => ({ x, y })))), p = g.attributes.position, I = g.index.array, at = [];
    for (let k = 0; k < p.count; k++) at.push(this.v(p.getX(k), p.getY(k), z, [0, 0, s], c, rm));
    for (let k = 0; k < I.length; k += 3) this.i.push(at[I[k]], ...(s > 0 ? [at[I[k + 1]], at[I[k + 2]]] : [at[I[k + 2]], at[I[k + 1]]]));
  }
  side(ring, z0, z1, c0, rm, by = null) {
    ring.forEach(([x, y], k) => { const [X, Y] = ring[(k + 1) % ring.length], c = by ? by([x, y], [X, Y]) : c0, l = Math.hypot(X - x, Y - y) || 1, n = [(Y - y) / l, (x - X) / l, 0], a = this.v(x, y, z0, n, c, rm), b = this.v(X, Y, z0, n, c, rm), d = this.v(X, Y, z1, n, c, rm), e = this.v(x, y, z1, n, c, rm); this.i.push(a, b, d, a, d, e); });
  }
  box(x0, x1, y0, y1, z0, z1, c, rm) { const r = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; this.flat(r, z1, 1, c, rm); this.flat(r, z0, -1, c, rm); this.side(r, z0, z1, c, rm); }
  post(x, top) { // (the red and white bands are what stands by the roads; the standard leaves the post's paint open)
    const N = 10, rm = [110, 40], R = (k) => { const a = (k * 2 * Math.PI) / N; return [Math.cos(a), Math.sin(a)]; };
    for (let y = -0.3, b = 0; y < top; b++) {
      const Y = Math.min(top, b ? y + 0.3 : 0.1), c = b % 2 ? RED : WHITE, at = [];
      for (let k = 0; k <= N; k++) { const [u, v] = R(k); at.push(this.v(x + u * POST, y, v * POST, [u, 0, v], c, rm), this.v(x + u * POST, Y, v * POST, [u, 0, v], c, rm)); }
      for (let k = 0; k < N; k++) { const q = 2 * k; this.i.push(at[q], at[q + 1], at[q + 3], at[q], at[q + 3], at[q + 2]); }
      y = Y;
    }
    const m = this.v(x, top, 0, [0, 1, 0], STEEL, rm), cap = []; for (let k = 0; k <= N; k++) { const [u, v] = R(k); cap.push(this.v(x + u * POST, top, v * POST, [0, 1, 0], STEEL, rm)); }
    for (let k = 0; k < N; k++) this.i.push(m, cap[k + 1], cap[k]);
  }
  done() {
    const g = new BufferGeometry(), n = this.p.length / 3;
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute("normal", new BufferAttribute(new Int8Array(this.n), 3, true));
    g.setAttribute("color", new BufferAttribute(new Uint8Array(this.c), 3, true)); g.setAttribute("tint", new BufferAttribute(new Float32Array(n), 1)); g.setAttribute("rm", new BufferAttribute(new Uint8Array(this.rm), 2, true));
    g.setIndex(new BufferAttribute(new Uint16Array(this.i), 1)); g.computeBoundingBox(); g.computeBoundingSphere(); g.userData = {};
    return g;
  }
}
/** The plate's outline in metres round its middle, counter-clockwise from the front, shrunk by k. */
const ringOf = (q, k = 1) => outline(signOf(q.code), tipOf(q.code)).map(([x, y]) => [(x - 0.5) * q.w * k, (0.5 - y) * q.h * k]).reverse();
const tipOf = (code) => faceOf(code)?.tip || 0;
/** Boards of a plate that is no simple outline: the crosses of W.242, the triangle over a board of W.245b. */
function boards(q) {
  if (q.code === "W.245b") return [ringOf({ ...q, code: "W.201a" }, 1).map(([x, y]) => [x, q.h / 2 - (q.h * 0.506) * (0.5 - y / q.h)]), [[-0.33, -0.32], [0.33, -0.32], [0.33, -0.06], [-0.33, -0.06]].map(([x, y]) => [x * q.w, y * q.h])];
  const out = [], s = signOf(q.code), k = q.w / (s.w * 100), H = s.h * 100, W = s.w * 100, cross = (y0, y1) => { for (const [a, b] of [[y0, y1], [y1, y0]]) { const L = Math.hypot(W, b - a), nx = (-(b - a) / L) * 90, ny = (W / L) * 90; out.push([[60 - nx, a - ny], [60 + nx, a + ny], [W - 60 + nx, b + ny], [W - 60 - nx, b - ny]].map(([x, y]) => [(x - W / 2) * k, (H / 2 - y) * k])); } };
  cross(110, 880); if (q.code === "W.242b") cross(505, 1275);
  return out.map((r) => (area(r) < 0 ? r.reverse() : r));
}
const area = (r) => r.reduce((s, [x, y], i) => { const [X, Y] = r[(i + 1) % r.length]; return s + x * Y - X * y; }, 0);

/** A post that is its own body (appendix I: kilometre posts, H posts, markers): its front's outline as deep as the table says, the coloured top all round. */
function stone(q) {
  const s = signOf(q.code), b = new Body(), rm = [200, 0], D = s.d / 100, z1 = FRONT, z0 = FRONT - D, ring = ringOf(q).map(([x, y]) => [x, y + q.y]), [hy, hc] = s.head || [0, "white"], C = signDoc().colours, top = lin(C[hc]), cut = q.y + q.h * (0.5 - hy);
  b.cap(ring, z1, 1, WHITE, rm); b.cap(ring, z0, -1, WHITE, rm); b.side(ring, z0, z1, WHITE, rm, ([, y], [, Y]) => ((y + Y) / 2 > cut ? top : WHITE));
  for (const x of s.legs || []) b.box(x / 100 - 0.03, x / 100 + 0.03, -0.3, q.y - q.h / 2, (z0 + z1) / 2 - 0.03, (z0 + z1) / 2 + 0.03, STEEL, [120, 90]);
  return b.done();
}

const made = new Map();
/** The kit model of a post with these signs: {name, plates} (made once), or null when the table knows none of the codes. */
export function signKit(codes, road = ROAD.town, hung = false) { // (hung: on a pole that stands there: no post, no clamps round one)
  const key = `${hung ? "hung|" : ""}${road}|${codes.map(([c, v]) => `${c}:${v ?? ""}`).join("|")}`; let m = made.get(key); if (m === null || (m && assetInfo(m.name))) return m;
  const L = plates(codes, road); if (!L.length) { made.set(key, null); return null; }
  const col = L.map((q) => farColours(q.code) || ["#ffffff", "#ffffff"]);
  const own = signOf(L[0].code).d, name = own ? `sign|${L[0].code}` : `sign|${L.map((q, i) => `${seeThrough(signOf(q.code)) ? q.code : signOf(q.code).shape}${Math.round(q.w * 100)}x${Math.round(q.h * 100)}@${Math.round(q.y * 100)}${col[i].join("")}`).join("|")}${hung ? "|hung" : ""}`;
  if (own && !assetInfo(name)) putAsset(name, stone(L[0])); // (no THINGS row: concrete in the ground does not fly off)
  if (!assetInfo(name)) {
    const b = new Body(), rm = [130, 0], steel = [120, 90], top = L[0].y + L[0].h * 0.42, wide = Math.max(...L.map((q) => q.w)), feet = wide > 1.6 ? [-wide * 0.3, wide * 0.3] : [0];
    if (!hung) for (const x of feet) b.post(x, top);
    L.forEach((q, i) => {
      const free = seeThrough(signOf(q.code)), up = (r) => r.map(([x, y]) => [x, y + q.y]), [field, rim] = col[i].map(lin);
      for (const r of (free ? boards(q) : [ringOf(q)]).map(up)) { b.flat(r, FRONT, 1, free ? WHITE : rim, rm); b.flat(r, BACK, -1, STEEL, steel); b.side(r, BACK, FRONT, STEEL, steel); }
      if (!free && field.join() !== rim.join()) b.flat(up(ringOf(q, 0.78)).map(([x, y]) => (signOf(q.code).shape === "tri" ? [x, y - q.h * 0.05] : [x, y])), FRONT + 0.003, 1, field, rm); // (from afar, where no figure is laid on: rim and field)
      for (const t of q.h > 0.45 ? [-0.24, 0.22] : [0]) { // the rails on the back and the clamps round the post
        const y = q.y + t * q.h, at = signOf(q.code).shape === "tri" ? 0.5 - t : 1, l = (feet.length > 1 ? 0.45 : 0.32) * q.w * Math.min(1, at + 0.2);
        b.box(-l, l, y - 0.015, y + 0.015, BACK - 0.014, BACK, DARK, steel);
        if (!hung) for (const x of feet) b.box(x - 0.055, x + 0.055, y - 0.02, y + 0.02, -0.048, 0.043, DARK, steel);
      }
    });
    putAsset(name, b.done()); if (!hung) THINGS[name] = { kg: 18 + 14 * L.reduce((s, q) => s + q.w * q.h, 0), v: 4, post: true };
  }
  made.set(key, (m = { name, plates: L })); return m;
}
/** The flat that carries plate q's figure: its outline with texture places (a cross: a rectangle, the figure cuts itself out). */
export function faceGeometry(q) {
  const s = signOf(q.code), r = seeThrough(s) ? [[-q.w / 2, -q.h / 2], [q.w / 2, -q.h / 2], [q.w / 2, q.h / 2], [-q.w / 2, q.h / 2]] : ringOf(q), g = new ShapeGeometry(new Shape(r.map(([x, y]) => ({ x, y })))), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / q.w + 0.5, p.getY(i) / q.h + 0.5);
  return g;
}
export const FACE_Z = FRONT + 0.006;
