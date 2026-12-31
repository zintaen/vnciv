// The head of a culvert out of its models (pack "drains", tools/blender/vnkit_d_drain.py): a mouth in, every part at its place
// out. culvertOf(), headParts() and headBoxes() are pure; drawCulverts() makes one instanced mesh a model, near and far levels by assets.js spread().
import { BackSide, BufferAttribute, BoxGeometry, Group, Matrix4, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, InstancedMesh } from "../../../vendor/three/three.module.js";
import { getAsset, loadPack, spread } from "../assets.js";
import { instanced } from "./materials.js";

const at = (x = 0, y = 0, z = 0) => new Matrix4().makeTranslation(x, y, z), turn = (a) => new Matrix4().makeRotationY(a), size = (x, y = 1, z = 1) => new Matrix4().makeScale(x, y, z);
const mul = (...m) => m.reduce((a, b) => a.multiply(b), new Matrix4());
// [name, clear width, width of its piece of the wall, height of the piece over the culvert's floor, clear height]
const PIPES = [0.6, 1, 1.5].map((d) => [`cv_pipe_${String(Math.round(d * 10)).padStart(2, "0")}`, d, d + 0.7, d + 0.25, d]);
const BOXES = [[1.6, 0.16], [2, 0.2], [2.5, 0.25], [3, 0.3]].map(([w, t]) => [`cv_box_${Math.round(w * 10)}`, w, w + 2 * t, w + t, w]);
const SLABS = [[1.5, 0.2], [2, 0.24], [3, 0.3], [4, 0.36]].map(([w, t]) => [`cv_slab_${Math.round(w * 10)}`, w, w + 0.8, 1.5 + t, 1.5]);
const LEAST = 0.45, FLARE = Math.PI / 6, WING = 0.3, RUN = 1.2, COPING = 0.1, DEPTH = 1.8; // m of the mouth that stays over the bed; how far the wings open; m a wing's end is high; m a piece of the barrel; m; m one sees into a mouth without a barrel

/** Which culvert goes through at mouth m: {w: the bed's width, rise: the road over the bed, m; stone?}. The map says none of it, so it is assumed: the nearest that has room. A mouth taller than there is room for stands deeper, its floor under the silt.
 *  → {n, wide, high (of its piece of wall), clear: [w, h], cells, sunk: m its floor lies under the bed, stone, assumed: true} */
export function culvertOf({ w, rise, stone = false }) {
  const room = Math.max(LEAST + 0.15, rise - 0.05), sunk = (c) => Math.max(0, c[3] - room), fits = (c) => c[4] - sunk(c) >= Math.min(LEAST, 0.7 * c[4]);
  const L = (w <= 1.7 ? PIPES : rise >= 1.75 ? BOXES : SLABS).filter(fits); let best = null;
  for (const c of L.length ? L : [PIPES[0]]) { const cells = Math.max(1, Math.min(3, Math.round(w / c[1]))), miss = Math.abs(w - cells * c[1]) + 0.25 * (cells - 1) + 0.3 * sunk(c) / c[4]; if (!best || miss < best.miss) best = { c, cells, miss }; }
  const [n, cw, wide, high, ch] = best.c, pipe = best.c[0].startsWith("cv_pipe");
  return { n: pipe && stone ? `${n}_s` : n, run: `${n}_run`, wide, high, clear: [cw, ch], cells: best.cells, sunk: sunk(best.c), stone: stone || n.startsWith("cv_slab"), assumed: true };
}

/** The mouths of detail/streams.js layStreams ({x, y, ux, uy: out along the bed, w, z}) as the list drawCulverts() takes. top(x, y): the road's height; way(x, y) → {h: its heading, busy: cars drive on it, town} or null.
 *  Assumed, nobody measured it: a low wall on the road's edge where cars drive; stones outside a town for a bed of up to 3 m, by its place, about two in five.
 *  back: m from the wall's face to the road's edge (way()'s off: m from there to it; 0: no slab): the bed's cut goes on so far in cells of 2 m, and one looked down into it: a slab lies over it. tilt, fall: it follows the road.
 *  land(x, y): the ground beside the road: the barrel stays under it (it lay bare behind its wall as dark slabs where the ground is lower than the road). */
export const mouthsOf = (mouths, top, way = () => null, land = top) => mouths.map(({ x, y, ux, uy, w, z }) => {
  const r = way(x - ux * 0.6, y - uy * 0.6), h = Math.atan2(uy, ux); let skew = r ? r.h + Math.PI / 2 - h : 0; skew -= Math.PI * Math.round(skew / Math.PI);
  const sk = Math.max(-0.77, Math.min(0.77, skew)), up = Math.max(z + 0.6, top(x - ux * 0.6, y - uy * 0.6)), back = r?.off != null ? Math.max(0.6, Math.min(3, r.off + 0.6 * Math.cos(sk) + 0.15)) : 0;
  const [l, q] = [-1, 1].map((s) => top(x - Math.cos(h + sk) * back - (Math.sin(h + sk) * s * w) / 2, y - Math.sin(h + sk) * back + (Math.cos(h + sk) * s * w) / 2) - up), lim = (v, a, b) => Math.max(a, Math.min(b, v)); // (the road's height at the slab's two inner corners)
  return { x, y, z, h, w, top: up, back, tilt: lim((q - l) / w, -0.1, 0.1), fall: lim((l + q) / 2, -0.3, 0.1), skew: sk, guard: !!r?.busy, cover: Math.min(...[0, 1, -1].flatMap((k) => [1, 2.2].map((d) => land(x - ux * d - (uy * k * w) / 2, y - uy * d + (ux * k * w) / 2)))) - 0.05, stone: !r?.town && w <= 3 && Math.abs(Math.round(x * 7 + y * 13)) % 5 < 2 };
});

/** The parts of the head at mouth m → [{n, m: Matrix4}]. m: {x, y, z (the bed), h: heading out of the culvert along the water, w, top: height of the road over it, skew: how far the road is turned against square to the water, rad (0),
 *  long: m to the other mouth (0: dark behind), stone, guard: a low wall on the road's edge, screen: bars before it}. */
export function headParts(m) {
  const C = culvertOf({ w: m.w, rise: Math.min(m.top, m.cover ?? m.top) - m.z, stone: m.stone }), P = [], e = C.stone ? "_s" : "", y0 = -C.sunk, W = C.cells * C.wide, H = Math.max(y0 + C.high, m.top - m.z);
  const base = mul(at(m.x, m.z, -m.y), turn(m.h + Math.PI / 2 + (m.skew || 0))), put = (n, k) => P.push({ n, m: mul(base, k) }); // (a model's +z goes out along the water)
  const bare = !m.long && m.cover != null && m.cover - m.z - y0 - C.high < 0.5; // (too little earth over it: the ground is drawn up to half a metre lower beside a bed, and the barrel's top lay bare behind the wall. Dark close behind the mouth then)
  const lean = new Matrix4(); lean.elements[8] = -Math.tan(m.skew || 0); // (a barrel askew: its ends stay in the wall, its length leans)
  for (let i = 0; i < C.cells; i++) {
    const x = -W / 2 + (i + 0.5) * C.wide; put(C.n, at(x, y0));
    if (!bare) for (let k = 0, n = Math.min(12, Math.max(2, Math.round((m.long || 0) / 2 / RUN))); k < n; k++) put(C.run, mul(at(x, y0), lean, at(0, 0, -k * RUN)));
    if (bare) { const fall = new Matrix4(), drop = Math.max(0, Math.min(C.clear[1], y0 + C.clear[1] - (m.cover - 0.5 - m.z))); fall.elements[9] = drop / DEPTH; put("inside", mul(at(x, y0, -0.28), lean, fall, size(C.clear[0] + 0.1, C.clear[1] + 0.05, DEPTH))); } // (seen from inside only, its far end under the ground: a flat black sheet stood close behind the mouth)
    else if (!m.long) put("dark", mul(at(x, y0 + C.clear[1] / 2), lean, at(0, 0, -0.3 - 2 * RUN + 0.02), size(C.clear[0] + 0.1, C.clear[1] + 0.1)));
    if (m.screen) for (let k = 0, n = Math.ceil(C.clear[0] / 0.5); k < n; k++) put("cv_grate", mul(at(x + (k - n / 2) * 0.5, 0, 0.12), size(1, Math.max(0.5, C.clear[1] - C.sunk + 0.1) * 1.05)));
  }
  for (let i = 0, n = m.back ? Math.max(1, Math.round(W)) : 0, k = Math.ceil((m.back || 0) / 0.5); i < n; i++) for (let j = 0; j < k; j++) { const lie = new Matrix4(); lie.elements[1] = m.tilt; lie.elements[9] = -m.fall / m.back; put("cv_wall", mul(at(0, H - 0.03), lie, at(-W / 2 + (i * W) / n, 0, (-j * m.back) / k), new Matrix4().makeRotationX(-Math.PI / 2), size(W / n, m.back / k / 0.5))); }
  const up = y0 + C.high, rows = Math.round((H - up) / 0.5), n = Math.max(1, Math.round(W)), d = W / n;
  const plain = (H - up) / Math.max(1, rows) < 0.3 ? "" : e; // (no stones in a strip lower than a stone)
  for (let r = 0, R = H - up > 0.04 ? Math.max(1, rows) : 0; r < R; r++) for (let i = 0; i < n; i++) put(`cv_wall${plain}`, mul(at(-W / 2 + i * d, up + (r * (H - up)) / R), size(d, (H - up) / R / 0.5)));
  for (let i = 0; i < n; i++) { put(m.guard ? "cv_guard" : "cv_coping", mul(at(-W / 2 + i * d, H), size(d))); if (C.sunk <= 0.2) put(`cv_floor${e}`, mul(at(-W / 2 + i * d, y0 + 0.03), size(d))); }
  if (m.guard) for (const s of [1, -1]) put("cv_guard_end", s > 0 ? at(W / 2, H) : mul(at(-W / 2, H, -0.3), turn(Math.PI)));
  for (const s of [1, -1]) { // (as long as the bank is: it rises 1.5 m a metre there; the model's 1.5 m high end is brought to the wall's)
    const L = Math.max(0.7, (H - WING) / 1.5 + 0.35) / Math.cos(FLARE), k = L > 1.4 ? 2 : 1, h = (H + 0.02) / 1.5, a = s > 0 ? -FLARE : FLARE - Math.PI;
    put(`cv_wing${k}${e}`, mul(at((s * W) / 2, 0), turn(a), at(0, 0, s > 0 ? 0 : 0.3), size(L / k, h)));
  }
  return P;
}
/** What of it is in the way, as boxes {x, y, h: along its length, L, W, z0, z1}: the wall over the mouth, and the wings. */
export function headBoxes(m) {
  const C = culvertOf({ w: m.w, rise: Math.min(m.top, m.cover ?? m.top) - m.z, stone: m.stone }), W = C.cells * C.wide, h = m.h + Math.PI / 2 + (m.skew || 0), H = Math.max(C.high - C.sunk, m.top - m.z), out = [];
  const box = (x, z, a, L, w, z0, z1) => out.push({ x: m.x + Math.cos(h) * x + Math.sin(h) * z, y: m.y + Math.sin(h) * x - Math.cos(h) * z, h: h + a, L, W: w, z0: m.z + z0, z1: m.z + z1 });
  box(0, -0.15, 0, W, 0.3, C.clear[1] - C.sunk, H + (m.guard ? 0.51 : COPING));
  const L = Math.max(0.7, (H - WING) / 1.5 + 0.35) / Math.cos(FLARE);
  for (const s of [1, -1]) box(s * (W / 2 + (Math.cos(FLARE) * L) / 2 - 0.05), (Math.sin(FLARE) * L) / 2 - 0.13, -s * FLARE, L, 0.36, -0.5, H * 0.65);
  return out;
}

/** Height of the slab behind mouth m's wall at (x, y), where one stands on it, or -Infinity. */
export function lidAt(m, x, y) {
  const dx = x - m.x, dy = y - m.y; if (!m.back || dx * dx + dy * dy > (m.w + 4) ** 2) return -Infinity;
  const a = m.h + m.skew, z = dx * Math.cos(a) + dy * Math.sin(a), s = dy * Math.cos(a) - dx * Math.sin(a), C = culvertOf({ w: m.w, rise: Math.min(m.top, m.cover ?? m.top) - m.z, stone: m.stone });
  return z > 0 || z < -m.back || Math.abs(s) > (C.cells * C.wide) / 2 ? -Infinity : m.z + Math.max(C.high - C.sunk, m.top - m.z) - 0.03 + s * m.tilt - (z / m.back) * m.fall;
}

/** The inside of a mouth without a barrel: a box 1 x 1 x 1 from z = 0 back, its walls seen from within, from wet concrete at the mouth to black at the end. */
export function insideGeometry() {
  const g = new BoxGeometry(1, 1, 1, 1, 1, 6).translate(0, 0.5, -0.5), p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const k = (1 + p.getZ(i)) ** 2, y = 0.75 + 0.25 * p.getY(i); [0.24, 0.22, 0.18].forEach((v, q) => { c[3 * i + q] = v * k * y; }); }
  g.setAttribute("color", new BufferAttribute(c, 3)); const ix = [...g.index.array], keep = []; for (let i = 0; i < ix.length; i += 3) if (!ix.slice(i, i + 3).every((v) => p.getZ(v) > -1e-6)) keep.push(...ix.slice(i, i + 3)); g.setIndex(keep); return g; // (open in front)
}
/** Draws the heads of all mouths into a group. */
export async function drawCulverts(list) {
  await loadPack("drains"); if (!getAsset("cv_coping")) return null;
  const group = new Group(), by = new Map(); group.name = "culverts";
  for (const m of list) for (const p of headParts(m)) by.set(p.n, [...(by.get(p.n) || []), p.m]);
  for (const [n, l] of by) {
    const g = getAsset(n), own = n === "dark" || n === "inside", im = n === "inside" ? new InstancedMesh(insideGeometry(), new MeshLambertMaterial({ vertexColors: true, side: BackSide }), l.length) : n === "dark" ? new InstancedMesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ color: 0x060606 }), l.length) : instanced(g.geometry, g.material, l.length);
    l.forEach((m, i) => im.setMatrixAt(i, m)); im.name = n; im.receiveShadow = n !== "inside"; group.add(im); if (!own) { im.userData.model = n; spread(im); }
  }
  return group;
}
