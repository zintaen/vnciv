// The fronts of a measured street from a grammar with real depth: storeys of windows in their reveals, loggias,
// balconies, arcades, shop fronts with a room behind the glass, boards, awnings, outdoor units, pipes and cables,
// parapets and roofs, closed sides and backs. A front is one row of doc.fronts (docs/DATA_CONTRACTS.md); what a row does
// not say comes from its kind and a fixed seed, so a street always looks the same.
import { tag, Mesh3, seen as col, mul } from "./mesh.js";
import { DEEP, STEP, lin, sgn, sideAt, topOf, yardAt } from "./frame.js";
import { rng } from "../logic.js";
import { cell } from "./art.js";
import { hang, sideFronts } from "./parts.js";
import { dress, matOf } from "./matter.js";
import { built, under } from "./signs.js";

/** Surface classes a mesh names itself (matter.js has them all, and what the file calls them). */
export const S = { plaster: 14, old: 1, clay: 2, brick: 4, stone: 5, wood: 6, metal: 9, glass: 10, trim: 14, tile: 18, ton: 19, slab: 20, concrete: 21, shutter: 25, alu: 26, cloth: 27, film: 28 };
const TIMBER = "#6b4a30", IRON = "#3b3c3e", WHITE = "#e6e3da";
/** What a kind of front has where its row says nothing. */
const KIND = {
  house: { wall: "#d9cfb8", bay: 2.6, roof: "parapet", win: [1.3, 1.6, 0.9], up: "window" },
  block: { wall: "#d8cba6", bay: 4, roof: "flat", win: [1.4, 1.5, 0.9], up: "loggia" },
  villa: { wall: "#d3b25e", bay: 3, roof: "balustrade", win: [1.2, 2.2, 0.2], up: "arcade", arch: true },
  tower: { wall: "#43444a", bay: 4.5, roof: "flat", win: [3.3, 2.9, 0.4], up: "grid", mat: "stone" },
};
const GOODS = ["#c9c2b0", "#8a3b30", "#d8b25a", "#4a5f78", "#6f5a42", "#e6e2d6", "#54704e", "#3a3836"].map(col);
/** Rooms by trade: [walls, floor, furniture, a second colour of it]. */
const ROOM = { bar: ["#4a2f35", "#3a3230", "#5a3a28", "#8c2f3a"], pub: ["#4a3a2c", "#3a3230", "#5a3a28", "#a8752f"], cafe: ["#8a7458", "#5e4a38", "#6b4a30", "#c9b48a"], restaurant: ["#a8906c", "#6a5140", "#5e3c26", "#8a2f28"], noodle: ["#c9b894", "#8a7d6c", "#7a5634", "#b8322c"], banh: ["#d8cdb4", "#9a8f80", "#8d9296", "#c8862f"], massage: ["#8a6a5c", "#4e3a30", "#6b4a38", "#c9a88a"], salon: ["#dcd8d2", "#8f8a84", "#3a3836", "#b56a7a"], nail: ["#e4d2d0", "#a89a94", "#d8c8c0", "#b56a7a"], pharmacy: ["#dfe6e2", "#b8bdb8", "#e8ecea", "#3f9a6a"], convenience: ["#e4e6e4", "#c4c6c4", "#d8dadc", "#c8452f"], supermarket: ["#e0e2dc", "#bcbeba", "#cfd2d2", "#3f8a4a"], clothes: ["#e2dcd4", "#a08a70", "#c9c4bc", "#4a4a52"], tailor: ["#cbb99c", "#6e5440", "#6b4a30", "#2f3f5a"], souvenirs: ["#b89a72", "#7a5c40", "#8a5a34", "#b5504a"], gifts: ["#d8c4a8", "#8a7058", "#a87a50", "#c9704a"], handicrafts: ["#b89a72", "#7a5c40", "#8a5a34", "#3f6a5a"], camera: ["#5a5a5c", "#4a4846", "#8a8c8e", "#c9a03a"], bank: ["#d8d8d4", "#8b8b88", "#8a6a48", "#2f4f8a"], empty: ["#8a867e", "#6f6b64", "#6b665e", "#6b665e"], shop: ["#c9c2b4", "#a39c90", "#9a7f5c", "#b5504a"] };

/** A front's face: corner O (world x, y, ground height), unit vectors e (to the right as seen from the street) and n
 *  (towards it). Everything below is in its metres: u to the right, y up, d out. */
export class Face {
  constructor(O, e, n, k = 0) { this.O = O; this.e = e; this.n = n; this.k = k; } // (k: how much the ground under a long front rises per metre)
  p(u, y, d = 0) { const { O, e, n } = this; return [O[0] + e[0] * u + n[0] * d, O[1] + e[1] * u + n[1] * d, O[2] + y + this.k * u]; }
  rect(m, u0, u1, y0, y1, d, c, s = 0, uv = null) { m.quad(this.p(u0, y0, d), this.p(u1, y0, d), this.p(u1, y1, d), this.p(u0, y1, d), c, s, uv && [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]]); }
  /** A box d0 (back) – d1 (front) without its back (K: with it, seen from all round); open: letters of faces left out (f l r t b). */
  box(m, u0, u1, y0, y1, d0, d1, c, s = 0, open = "") {
    const p = (u, y, d) => this.p(u, y, d), side = mul(c, 0.9), under = mul(c, 0.9);
    if (!open.includes("f")) m.quad(p(u0, y0, d1), p(u1, y0, d1), p(u1, y1, d1), p(u0, y1, d1), c, s);
    if (!open.includes("l")) m.quad(p(u0, y0, d0), p(u0, y0, d1), p(u0, y1, d1), p(u0, y1, d0), side, s);
    if (!open.includes("r")) m.quad(p(u1, y0, d1), p(u1, y0, d0), p(u1, y1, d0), p(u1, y1, d1), side, s);
    if (!open.includes("t")) m.quad(p(u0, y1, d1), p(u1, y1, d1), p(u1, y1, d0), p(u0, y1, d0), c, s);
    if (!open.includes("b")) m.quad(p(u0, y0, d0), p(u1, y0, d0), p(u1, y0, d1), p(u0, y0, d1), under, s);
    if (open.includes("K")) m.quad(p(u1, y0, d0), p(u0, y0, d0), p(u0, y1, d0), p(u1, y1, d0), side, s);
  }
  /** The inside of a room or a recess: floor, ceiling, sides and back between d1 (front) and d0 (back). */
  room(m, u0, u1, y0, y1, d0, d1, w, floor = w, s = 0) {
    const p = (u, y, d) => this.p(u, y, d), a = (k) => [mul(w, 0.55 * k), mul(w, 0.55 * k), mul(w, 1.1 * k), mul(w, 1.1 * k)], sw = a(0.8); // (lamps hang from the ceiling)
    m.quad(p(u0, y0, d1), p(u1, y0, d1), p(u1, y0, d0), p(u0, y0, d0), floor, s);
    m.quad(p(u0, y1, d0), p(u1, y1, d0), p(u1, y1, d1), p(u0, y1, d1), mul(w, 0.72), s);
    m.quad(p(u0, y0, d1), p(u0, y0, d0), p(u0, y1, d0), p(u0, y1, d1), sw, s);
    m.quad(p(u1, y0, d0), p(u1, y0, d1), p(u1, y1, d1), p(u1, y1, d0), sw, s);
    m.quad(p(u0, y0, d0), p(u1, y0, d0), p(u1, y1, d0), p(u0, y1, d0), a(1), s);
  }
  /** A wall with holes {u0, u1, y0, y1, r: depth of the reveal, arch}; the reveals are drawn, what is in them is not. */
  wall(m, u0, u1, y0, y1, d, c, s, holes = []) {
    const H = holes.filter((h) => h.u1 > u0 && h.u0 < u1 && h.y1 > y0 && h.y0 < y1), cut = (a, b, k0, k1) => [...new Set([a, b, ...H.flatMap((h) => [h[k0], h[k1]]).filter((v) => v > a && v < b)])].sort((p, q) => p - q);
    const U = cut(u0, u1, "u0", "u1"), Y = cut(y0, y1, "y0", "y1");
    for (let j = 0; j + 1 < Y.length; j++) {
      const ym = (Y[j] + Y[j + 1]) / 2; let from = null;
      for (let i = 0; i < U.length; i++) {
        const um = (U[i] + U[i + 1]) / 2, solid = i + 1 < U.length && !H.some((h) => um > h.u0 && um < h.u1 && ym > h.y0 && ym < h.y1);
        if (solid && from == null) from = U[i];
        if (!solid && from != null) { this.rect(m, from, U[i], Y[j], Y[j + 1], d, c, s); from = null; }
      }
    }
    const k = mul(c, 0.8);
    for (const h of H) {
      const p = (u, y, z) => this.p(u, y, z), b = d - h.r, R = h.arch ? Math.min((h.u1 - h.u0) / 2, (h.y1 - h.y0) * 0.6) : 0, ys = h.y1 - R, cu = (h.u0 + h.u1) / 2, hw = (h.u1 - h.u0) / 2;
      const kb = mul(k, h.open ? 0.95 : 0.55), kd = mul(k, h.open ? 0.85 : 0.45); // (a reveal is darker the deeper in)
      m.quad(p(h.u0, h.y0, d), p(h.u0, h.y0, b), p(h.u0, ys, b), p(h.u0, ys, d), [k, kb, kd, mul(k, 0.8)], s);
      m.quad(p(h.u1, h.y0, b), p(h.u1, h.y0, d), p(h.u1, ys, d), p(h.u1, ys, b), [kb, k, mul(k, 0.8), kd], s);
      m.quad(p(h.u0, h.y0, d), p(h.u1, h.y0, d), p(h.u1, h.y0, b), p(h.u0, h.y0, b), [c, c, mul(c, 0.7), mul(c, 0.7)], s);
      if (!R) { m.quad(p(h.u0, h.y1, b), p(h.u1, h.y1, b), p(h.u1, h.y1, d), p(h.u0, h.y1, d), mul(c, h.open ? 1.05 : 0.55), s); continue; }
      const A = Array.from({ length: 9 }, (_, i) => { const t = Math.PI * (1 - i / 8); return [cu + hw * Math.cos(t), ys + R * Math.sin(t)]; });
      for (let i = 0; i < 8; i++) { const [a, ya] = A[i], [q, yq] = A[i + 1]; m.quad(p(a, ya, d), p(q, yq, d), p(q, h.y1, d), p(a, h.y1, d), c, s); m.quad(p(a, ya, b), p(q, yq, b), p(q, yq, d), p(a, ya, d), mul(c, 0.6), s); }
    }
  }
}

/** The meshes of all fronts of a street, in chunks of about 60 m: [{mass (always drawn), fine (near only), near (what one sees from a few steps: sashes, handles, guides, conduits), lit (glows
 *  at night), glass (mirrors), clear (seen through), board (signs; uv: art.js signAtlas; what they shine with at night: semi.js), grime (uv:
 *  art.js decals), edge (the sides of letters that stand off), ao (shade in corners: what is behind times its colour), spill (light on the ground before an open shop, black by day)}]. base(x, y): the scene's ground;
 *  boards: signAtlas's request list, filled here: board k's quad gets its uv from uvOf(k) when the atlas is drawn. */
export function frontMeshes(...a) { const g = frontSteps(...a); for (;;) { const q = g.next(); if (q.done) return q.value; } }
/** The same, a front a step. */
export function* frontSteps(st, base, boards, doors = []) {
  const chunks = new Map(), F = (st.doc.fronts || []);
  const chunk = (key) => chunks.get(key) || chunks.set(key, Object.fromEntries(["mass", "fine", "near", "lit", "glass", "clear", "board", "edge", "ao", "grime", "spill"].map((k) => [k, new Mesh3()]))).get(key);
  for (const [i, q00] of F.entries()) {
    if (yardAt(st.doc, q00)) continue; yield; const q0 = q00.set && q00.steps ? sunk(q00, STEP.h * q00.steps) : q00;
    const P = q0.parts || [], q = P.some((p) => p.t === "ac") ? { ...q0, ac: 0 } : q0, key = `${q.side}${Math.floor((q.a0 + q.a1) / 120)}`, m = chunk(key);
    const s = sgn(q.side), [aL, aR] = s > 0 ? [q.a0, q.a1] : [q.a1, q.a0], o = lin(st.edge[q.side], (q.a0 + q.a1) / 2), O = (a) => (q.line ? lin(q.line, a) + s * (q.set || 0) : o), A = st.f.at(aL, O(aL)), B = st.f.at(aR, O(aR)), W = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const e = [(B[0] - A[0]) / W, (B[1] - A[1]) / W], n = [e[1], -e[0]], foot = (a, P) => { const v = a + (a === q.a0 ? 1 : -1) * Math.min(2.5, (q.a1 - q.a0) / 3); return base(...P) + st.height(v, O(v) - s * 0.05, true); }, h = foot(aL, A), hR = foot(aR, B);
    const lift = q.set ? STEP.h * (q.steps || 0) : 0, face = new Face([A[0], A[1], h + lift], e, n, (hR - h) / W), ctx = { q, i, W, m, r: rng(1000 + i * 77 + Math.round(q.a0 * 10)), boards, seed: i + 1, own: !st.doc.cables, told: F.some((p) => p.shops?.some((s) => s.sign?.text)), uv: (p) => st.f.inv(p[0], p[1]), U: (a) => (Math.abs(a - aL) / (q.a1 - q.a0)) * W, read: P.length > 8, joined: (side) => sideAt(st.doc, side ? aR : aL, q) || F.some((p) => p !== q0 && p.side === q.side && !["wall", "fence", "hoarding"].includes(p.kind) && Math.abs((side ? aR : aL) - (((side ? 1 : -1) * s > 0) ? p.a0 : p.a1)) < 0.6 && topOf(p) >= topOf(q) - 0.5 && (p.set || 0) <= (q.set || 0)) };
    (st.faces ||= []).push([q, face, W, lift]); tag(m, (ctx.id = `${q.side}@${q.a0}`));
    (q.waiting ? plain : q.kind === "wall" ? masonry : q.kind === "fence" ? fence : q.kind === "hoarding" ? hoarding : building)(face, ctx); doors.push(...(ctx.doors || [])); if (q.no && ["wall", "fence", "hoarding"].includes(q.kind)) houseNo(face, ctx, q.no, q.gate?.[0] ? Math.min(ctx.U(q.gate[0].a0), ctx.U(q.gate[0].a1)) - 0.3 : W / 2, 0.125); hang(face, ctx, P, (p) => [ctx.U(p.a0), ctx.U(p.a1)]);
    tag(m, ctx.id); if (q.set) forecourt(face, ctx, lift);
  }
  (st.doc.across || []).forEach((q, i) => {
    let [A, B] = q.line.map(([a, o]) => st.f.at(a, o)); const M = st.f.at(st.f.length / 2, 0), turn = (B[1] - A[1]) * (M[0] - A[0]) - (B[0] - A[0]) * (M[1] - A[1]) < 0; if (turn) [A, B] = [B, A];
    const W = Math.hypot(B[0] - A[0], B[1] - A[1]), e = [(B[0] - A[0]) / W, (B[1] - A[1]) / W], [o0, o1] = q.line.map((v) => v[1]);
    tag(chunk("across"), `across@${i}`); facade(new Face([A[0], A[1], base(...A) + 0.15], e, [e[1], -e[0]]), { q, i: `x${i}`, W, m: chunk("across"), boards, U: (o) => { const t = (o - o0) / (o1 - o0); return W * (turn ? 1 - t : t); } });
  });
  yield; sideFronts(st, base, boards, chunk);
  return [...chunks.values()];
}

/** A front that stands on steps, its heights (the file: over the footpath) reckoned from its own floor. */
const HIGH = new Set(["y0", "y1", "h0", "top", "behind"]), sunk = (o, k) => (Array.isArray(o) ? o.map((v) => sunk(v, k)) : o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([n, v]) => [n, HIGH.has(n) && typeof v === "number" ? v - k : n === "awn" ? { ...v, y: v.y - k } : n === "at" && v[0]?.length ? v.map((a) => [a[0], a[1], a[2] - k, a[3] - k]) : ["parts", "shops", "sign", "blade", "ledges", "up"].includes(n) ? sunk(v, k) : v])) : o);

/** The front of a building over the street's end (doc.across), seen down the whole street: one wall from `base` m up to
 *  `top` with fins or strips of windows (`bay`, `strip` m apart), its `parts` {o0, o1, y0, y1, t}: glass (a glazed box
 *  `out` m before the wall), board (a sign: lines, art), void (a deep dark opening); under `base` an open dark hall with piers. */
function facade(f, x) {
  const { q, W, m, boards, U } = x, c = q.col || {}, wall = col(c.wall || "#e6e8e8"), T = q.top, b0 = q.base || 0, seen = (p) => [U(p.o0), U(p.o1)].sort((i, j) => i - j), P = (q.parts || []).map((p) => ({ ...p, u: seen(p) })), voids = P.filter((p) => p.t === "void").map((p) => ({ u0: p.u[0], u1: p.u[1], y0: p.y0, y1: p.y1, r: 6 }));
  f.wall(m.mass, 0, W, b0, T, 0, wall, S.metal, voids); f.box(m.mass, 0, W, b0, T, -DEEP, 0, wall, S.metal, "fb"); f.box(m.mass, 0, W, T, T + 0.5, -0.4, 0.25, mul(wall, 0.9), S.metal);
  for (const v of voids) f.room(m.mass, v.u0, v.u1, v.y0, v.y1, -6, 0, col("#26282b"), col("#3a3c3e"), S.metal);
  if (b0) { f.room(m.mass, 0, W, 0, b0, -6, 0, col(c.base || "#1d1e21"), col("#6b6a66"), S.stone); for (let u = 0.4, k = 0; u < W; u += 7.4, k++) { f.box(m.mass, u, Math.min(W, u + 1.2), 0, b0, -1.2, 0.02, col(c.pier || "#26272a"), S.stone, "tb"); if (k % 3 !== 1 && u + 6.6 < W) f.rect(m.lit, u + 1.7, u + 6.6, 0.3, b0 - 1.2, -5.8, col(["#8d7a5a", "#5b6a72", "#a08a68"][k % 3])); } }
  if (q.bay) for (let u = 0.2; u < W - 0.2; u += q.bay) { // (each fin a pair of blades, cut where a part stands)
    const cuts = [b0, T, ...P.filter((p) => p.t !== "band" && u > p.u[0] - 0.1 && u < p.u[1] + 0.1).flatMap((p) => [p.y0, p.y1])].sort((i, j) => i - j);
    for (let k = 0; k + 1 < cuts.length; k++) if (cuts[k + 1] - cuts[k] > 0.2 && !P.some((p) => p.t !== "band" && u > p.u[0] - 0.1 && u < p.u[1] + 0.1 && (cuts[k] + cuts[k + 1]) / 2 > p.y0 && (cuts[k] + cuts[k + 1]) / 2 < p.y1)) for (const d of [0, 0.32]) f.box(m.mass, u + d, u + d + 0.09, cuts[k], cuts[k + 1], 0, 0.3, col(c.fin || "#8b8a90"), S.metal, "tb");
  }
  if (q.joint) for (let y = b0 + q.joint; y < T; y += q.joint) f.rect(m.mass, 0, W, y, y + 0.05, 0.012, mul(wall, 0.6), S.metal);
  if (q.strip) for (let y = b0 + 0.6; y < T - 1.5; y += q.strip) for (let u = 0; u < W - 1; u += q.unit || 9) { const v = Math.min(W, u + (q.unit || 9)) - 0.7; f.rect(m.mass, u + 0.7, v, y, y + q.strip * 0.42, 0.02, col(c.glass || "#23272c"), S.metal); f.box(m.mass, u + 0.7, v, y - 0.16, y, 0, 0.35, mul(wall, 1.15), S.stone, "lr"); }
  for (const p of P) {
    const [a, b] = p.u, z = p.out || 0.06;
    if (p.t === "board") { if (p.col) f.box(m.mass, a, b, p.y0, p.y1, 0, z, col(p.col), S.metal); board(f, m, boards, a, b, p.y0, p.y1, z + 0.02, { ...says(p), bg: p.col, bare: !p.col || !!p.raised }, p.light || (p.lit ? "box" : null)); }
    if (p.t === "glass" || p.t === "band") { if (z > 0.1) f.box(m.mass, a, b, p.y0, p.y1, 0, z, col(p.col || "#7e9196"), S.metal, "f"); f.rect(p.lit ? m.lit : m.mass, a, b, p.y0, p.y1, z, col(p.col || "#9fb3b4"), p.lit ? 0 : S.metal); if (!p.lit) f.rect(m.clear, a, b, p.y0, p.y1, z + 0.01, [1, 1, 1]); const n = Math.max(1, Math.round((b - a) / (q.bay || 2))), fr = col(c.fin || "#8b8a90"); for (let i = 0; i <= n; i++) { const u = a + ((b - a) * i) / n; f.box(m.mass, u - 0.04, u + 0.04, p.y0, p.y1, z, z + 0.08, fr, S.metal, "tb"); } for (const y of [p.y0, p.y1 - 0.1]) f.box(m.mass, a, b, y, y + 0.1, z, z + 0.1, mul(fr, 0.6), S.metal); }
  }
}

/** Before a set-back front: steps up to it, a parapet along the footpath (`fore`), a deep canopy over it (`over`: m thick). */
function forecourt(f, { q, W, m, U }, lift) {
  const c = q.col || {}, stone = col(c.steps || "#6a6a6b"), n = q.steps || 0;
  for (let i = 0; i < n; i++) f.box(m.mass, 0, W, i ? STEP.h * i - lift - 0.02 : -lift - 0.3, STEP.h * (i + 1) - lift, 0, q.set - i * STEP.d, i === n - 1 ? stone : mul(stone, 0.92), S.stone, "b");
  if (q.over) { const y = q.h0 ?? 4.2; f.box(m.mass, 0, W, y, y + q.over, 0, q.set, col(c.over || c.wall || "#2a2b2e"), S.metal); for (const u of [0, W - 0.5]) f.box(m.mass, u, u + 0.5, -lift - 0.3, y, q.set - 0.7, q.set - 0.1, col(c.over || c.wall || "#2a2b2e"), S.stone, "tb"); }
  if (q.fore) { const gap = Math.min(1.8, W * 0.3), ends = [0.1, ...(q.way ? q.way.flat().map(U).sort((a, b) => a - b) : [W / 2 - gap / 2, W / 2 + gap / 2]), W - 0.1], t = col(c.trim || WHITE); for (let i = 0; i < ends.length; i += 2) { const a = ends[i], b = ends[i + 1]; if (b - a > 0.6) { rail(f, { m }, q.fore, a, b, -lift, q.set - 0.1, t, 0.95); for (const u of [a, b - 0.3]) f.box(m.mass, u, u + 0.3, -lift - 0.1, 1.05 - lift, q.set - 0.4, q.set - 0.02, t, S.trim, "b"); } } for (const [v, H, w = 0.42] of q.posts || []) { const u = U(v); f.box(m.mass, u - w / 2, u + w / 2, -lift - 0.1, H - lift, q.set - 0.2 - w / 2, q.set - 0.2 + w / 2, t, S.trim, "b"); f.box(m.mass, u - w * 0.65, u + w * 0.65, H - lift, H - lift + 0.1, q.set - 0.2 - w * 0.65, q.set - 0.2 + w * 0.65, t, S.trim, ""); } }
}

/** What a board of the file says: {text, sub} or, as it is in the street, {art}: its shapes, then its `lines` {t, x, y (from
 *  the bottom), size, col, font, bold, italic, caps}; read: false is a board nobody could read: it stays without words. */
export const FONTS = { sans: "Be Vietnam Pro, Helvetica, Arial, sans-serif", serif: "AtlasVN Serif, Georgia, serif", slab: "Rockwell, Rockwell Extra Bold, Roboto Slab, Georgia, serif", script: "Snell Roundhand, Segoe Script, Brush Script MT, URW Chancery L, cursive", hand: "Bradley Hand, Segoe Print, Comic Sans MS, cursive", round: "Arial Rounded MT Bold, Hiragino Maru Gothic ProN, Nunito, Be Vietnam Pro, sans-serif", blackletter: "UnifrakturCook, Old English Text MT, Luminari, Lucida Blackletter, serif", cjk: "Hiragino Sans, Noto Sans CJK SC, PingFang SC, Microsoft YaHei, sans-serif" };
export const says = (s) => (s.lines || s.art || s.read === false ? { art: [...(s.art || []), ...(s.lines || []).map((l) => ({ text: l.caps ? l.t.toLocaleUpperCase("vi") : l.t, x: l.x ?? 0.5, y: 1 - (l.y ?? 0.5), h: l.size || 0.5, w: l.w, rot: l.rot, col: l.col || s.ink, font: `${l.italic ? "italic " : ""}${l.bold ? 800 : 400}|${FONTS[l.font] || FONTS.sans}` }))] } : { text: s.text, sub: s.sub });
/** A board (a sign, a poster) on a rectangle; spec: what signAtlas draws; light: how it shines at night (lightOf) while the shop `by` is open (none: all night). */
export function board(f, m, boards, u0, u1, y0, y1, d, spec, light = null, by = null) { boards.push({ ...spec, w: u1 - u0, h: y1 - y0, mesh: m.board, at: m.board.count, light: light === "none" ? null : light, by, f, u0, y0, d }); f.rect(m.board, u0, u1, y0, y1, d, [1, 1, 1], spec.surf || 0, [0, 0, 1, 1]); }
/** How a sign shines: box (from inside), front (its letters), halo (from behind them), neon (tubes), spot (lamps over it) or none:
 *  the file's `light`, else by its look and the trade, (INVENTED where nobody saw it at night); a sign no photo shows is unlit. */
export const lightOf = (s, trade) => s.light || (!s.look || /to let|empty|passage|entrance/.test(trade) || s.look === "slats" ? null : s.glow === false || s.read === false ? "spot" : s.look === "box" ? "box" : s.look === "script" ? (/bar|pub/.test(trade) ? "neon" : "halo") : s.look === "letters" ? "front" : "spot");
/** A house number `no` ("56" or {t, a, y, w, h, col, ink, on}) at u, d out: white on blue, as the city hands them out, unless the file says otherwise. */
export function houseNo(f, { m, boards, U }, no, u, d, y = 2.05) {
  const n = typeof no === "object" ? no : { t: String(no) }, w = (n.w || Math.max(0.2, 0.05 + String(n.t).length * 0.045)) / 2, h = (n.h || 0.15) / 2; if (n.a != null) u = U(n.a); y = n.y ?? y;
  f.box(m.fine, u - w, u + w, y - h, y + h, d, d + 0.012, col("#8d9193"), S.metal, "f"); board(f, m, boards, u - w, u + w, y - h, y + h, d + 0.012, { code: "no", text: String(n.t), bg: n.col || "#1f4a90", ink: n.ink || "#ffffff", fine: 5 });
}
/** Dirt out of the decals' atlas over u0–u1 × y0–y1, in pieces of about w m, each its own part of the picture's width. */
export function smear(f, { m, r }, kind, u0, u1, y0, y1, d = 0, w = 2.4) {
  let [a, b, c, e] = cell(kind); if (kind === "tag" || kind === "stencil") { const i = (r() * 4) | 0, U = (c - a) / 2, V = (e - b) / 2; [a, b] = [a + U * (i >> 1), b + V * (i & 1)]; [c, e] = [a + U, b + V]; } // (one of its four)
  const n = Math.max(1, Math.round((u1 - u0) / w)), L = (u1 - u0) / n, k = Math.min(1, L / w); if (L < 0.12) return;
  for (let i = 0; i < n; i++) { const x = a + (c - a) * r() * (1 - k), z = x + (c - a) * k, [p, q] = kind === "stencil" || r() < 0.5 ? [x, z] : [z, x]; f.rect(m.grime, u0 + i * L, u0 + (i + 1) * L, y0, y1, d + 0.008, [1, 1, 1], 0, [p, b, q, e]); }
}
/** Trades that hang out a menu. */
export const FOOD = /\b(bar|pub|cafe|restaurant|noodle|banh)\b/;
const LOOK = { letters: "letters", script: "letters", box: "box" };
/** The sign of a shop over u0–u1: a flat board, letters set off the wall (on a panel if it has a colour), or a box lit
 *  from inside. What no photo shows is a plain board, unlit, never the showy build; one standing out over the footpath only where it was seen. sg.look: board, letters, box; sg.blade: that one. */
function sign(f, x, p, sg, a, b) {
  const { m, r, boards, q } = x, seed = Math.round((p.a0 ?? q.a0) * 10), look = LOOK[sg.look] || "board", o = Math.max(look === "box" ? 0.24 : 0.05, sg.out || 0.12), light = lightOf({ ...sg, look: sg.look }, String(p.trade)), u0 = a + 0.06, u1 = b - 0.06, spec = { id: `s${x.i}_${seed}`, trade: p.trade, ...says(sg), bg: sg.col, ink: sg.ink, shine: sg.shine, hand: sg.hand ?? (sg.look === "script" ? 3 : undefined), seed }, deep = o > 0.8; // (deep: the edge of a canopy)
  if (deep) f.box(m.mass, a, b, sg.y0 - 0.1, sg.y0, 0, o, col("#77756f"), S.old);
  const lamps = (n) => { const c = col(IRON); for (let i = 0; i < n; i++) { const u = u0 + ((i + 0.5) * (u1 - u0)) / n; f.box(m.fine, u - 0.012, u + 0.012, sg.y1 + 0.1, sg.y1 + 0.124, o - 0.1, o + 0.42, c, S.metal); f.box(m.fine, u - 0.012, u + 0.012, sg.y1 - 0.02, sg.y1 + 0.12, o - 0.12, o - 0.096, c, S.metal); f.box(m.fine, u - 0.08, u + 0.08, sg.y1 + 0.04, sg.y1 + 0.11, o + 0.36, o + 0.5, c, S.metal); } };
  if (sg.make) { built(f, x, sg, [u0, u1, sg.y0, sg.y1], o, spec, light, p); if (sg.spots || light === "spot") lamps(sg.spots || Math.max(1, Math.round((u1 - u0) / 1.4))); }
  else if (sg.ink && sg.ink === sg.col) return f.box(m.mass, u0, u1, sg.y0, sg.y1, 0, o, col(sg.col), S.metal);
  else if (look === "letters") { if (sg.col) f.box(m.mass, u0, u1, sg.y0, sg.y1, deep ? o - 0.15 : 0, o, col(sg.col), S.metal); board(f, m, boards, u0 + 0.1, u1 - 0.1, sg.y0 + 0.08, sg.y1 - 0.08, (sg.col ? o : 0) + 0.05, { ...spec, bare: true, back: sg.col, ink: sg.ink || (sg.col ? null : "#2c2a29") }, light, p); }
  else { const arch = sg.look === "arched" && !!sg.lines; if (arch) spec.arch = true; f.box(m.mass, u0, u1, sg.y0, arch ? sg.y0 + (sg.y1 - sg.y0) * 0.58 : sg.y1, deep ? o - 0.25 : 0, o - (arch ? 0.02 : 0), col(look === "box" ? "#8f9295" : sg.col || "#33302e"), S.metal, "f"); board(f, m, boards, u0, u1, sg.y0, sg.y1, o, spec, light, p); } // (a board nobody could read stays blank)
  if (light === "spot" && !sg.make) lamps(Math.max(1, Math.round((u1 - u0) / 1.4)));
  const bl = p.blade;
  if (bl) {
    const w = bl.w || 0.7, h = bl.y1 - bl.y0, y = bl.y0, v = x.U(bl.a), d = (sg.out || 0.12) + 0.12, same = { ...spec, id: `${spec.id}b`, ...(bl.art || bl.lines || bl.text ? { ...says(bl), bg: bl.col, ink: bl.ink } : {}) };
    const L = new Face(f.p(v - 0.07, 0, d), f.n, [-f.e[0], -f.e[1]]), R = new Face(f.p(v + 0.07, 0, d + w), [-f.n[0], -f.n[1]], f.e); // (its two sides)
    f.box(m.mass, v - 0.07, v + 0.07, y, y + h, d, d + w, col("#2b2c2e"), S.metal, "lr"); for (const s of [L, R]) board(s, m, boards, 0, w, y, y + h, 0, same, bl.light || "box", p);
    for (const z of [y + 0.12, y + h - 0.12]) f.box(m.fine, v - 0.02, v + 0.02, z, z + 0.04, 0, d, col(IRON), S.metal);
  }
}

/** A house that is new since the last photos (`waiting`): a plain block of its true place and size, with the plate "not measured yet" of the stand-in blocks (geom.js massing). */
function plain(f, { q, W, m }) {
  const T = topOf(q), D = q.depth || 10, c = col(KIND.house.wall), n = Math.max(1, q.storeys || 1), S0 = S.plaster;
  f.box(m.mass, 0, W, -0.3, T, -D, 0, c, S0, "bK");
  for (let k = 1; k < n; k++) f.rect(m.mass, 0, W, (T * k) / n - 0.05, (T * k) / n + 0.02, 0.012, mul(c, 0.62), S0);
  f.rect(m.mass, 0.05, 0.27, 0.42, 0.57, 0.012, [0.42, 0.41, 0.37], S0); for (const u of [0.05, 0.09, 0.13]) m.mass.quad(f.p(u, 0.42, 0.018), f.p(u + 0.02, 0.42, 0.018), f.p(u + 0.14, 0.57, 0.018), f.p(u + 0.12, 0.57, 0.018), [0.12, 0.12, 0.11], S0);
}
function building(f, x) {
  const { q, W, m, r } = x, K = KIND[q.kind] || KIND.house, T = topOf(q), n = Math.max(1, q.storeys || 1), D = Math.max(3, q.depth || 10);
  const c = q.col || {}, wall = col(c.wall || K.wall), trim = col(c.trim || (q.kind === "tower" ? "#9b9c9e" : WHITE)), s = dress(m, q, x.seed, K.mat), h0 = q.h0 ?? (n > 1 ? 4.2 : T - 0.6);
  const ys = q.ys, floor = (k) => (ys ? ys[Math.min(k, ys.length - 1)] : h0 + up * k), jut = (k) => q.jut?.[k] || 0, at = (k) => (jut(k) ? new Face(f.p(0, 0, jut(k)), f.e, f.n) : f);
  const up = n > 1 ? (q.h ?? (T - h0 - (q.roof === "hip" || q.roof === "gable" ? 0 : 0.9)) / (n - 1)) : 0;
  // the body: sides, back and roof
  const roofY = Math.min(T, floor(n - 1) + (ys ? 0 : 0.12)), jr = jut(n - 1), sideC = mul(wall, 0.92);
  if (q.kind !== "tower") {
    f.wall(m.mass, 0, 0, 0, 0, 0, wall, s);
    for (const k of [0, 1]) if (!x.joined(k)) { const g = new Face(f.p(k ? W : 0, 0, k ? 0 : -D), k ? [-f.n[0], -f.n[1]] : f.n, k ? f.e : [-f.e[0], -f.e[1]]); flank(g, x, D, T, roofY, sideC, k); }
    flank(new Face(f.p(W, 0, -D), [-f.e[0], -f.e[1]], [-f.n[0], -f.n[1]]), { ...x, r: rng(5000 + x.seed) }, W, T, roofY, mul(wall, 0.62), 0); // (its rear: seen from the street behind; dice of its own, so its front stays as it was)
    m.mass.quad(f.p(0, roofY, jr), f.p(W, roofY, jr), f.p(W, roofY, -D), f.p(0, roofY, -D), col(c.roof || "#8b857b"), S.slab);
  }
  if (q.kind === "tower") {
    const k = q.crown; if (!k) return tower(f, x, { K, T, n, D, wall, trim, s, h0, up });
    const z = k.set, c2 = col(k.col || c.wall || K.wall), F = (k.y1 - k.y0) / k.storeys; // (its top floors stand back all round, in bands of glass)
    for (const [g, L] of [[f, W], [new Face(f.p(W, 0, 0), [-f.n[0], -f.n[1]], f.e), D], [new Face(f.p(0, 0, -D), f.n, [-f.e[0], -f.e[1]]), D]]) for (let i = 0; i < k.storeys; i++) { g.rect(m.mass, z, L - z, k.y0 + i * F, k.y0 + (i + 1) * F, -z, i ? c2 : wall, S.metal); g.rect(m.glass, z + 0.4, L - z - 0.4, k.y0 + i * F + 0.8, k.y0 + (i + 1) * F - 0.35, 0.03 - z, [0.8, 0.8, 0.8]); }
    m.mass.quad(f.p(z, k.y1, -z), f.p(W - z, k.y1, -z), f.p(W - z, k.y1, z - D), f.p(z, k.y1, z - D), mul(wall, 0.8), S.slab);
    return tower(f, x, { K, T: k.y0, n: n - k.storeys, D, wall, trim, s, h0, up: Math.min(up, (k.y0 - h0) / Math.max(1, n - k.storeys - 1)) });
  }
  ground(f, x, { wall, trim, s, h0, K, D });
  const U = q.up?.length ? q.up : [{ t: K.up }];
  for (let k = 1; k < n; k++) { if (jut(k) > jut(k - 1)) { const y0 = floor(k - 1), y1 = floor(k), z = jut(k); f.box(m.mass, 0, W, y0 - 0.12, y0, 0, z, trim, S.trim); for (const u of [0, W - 0.02]) f.box(m.mass, u, u + 0.02, y0, y1, 0, z, sideC, S.old, "ftb"); } storey(at(k), x, { ...U[Math.min(k - 1, U.length - 1)] }, floor(k - 1), k === n - 1 ? Math.max(0.5, roofY - floor(k - 1)) : floor(k) - floor(k - 1), { wall, trim, s, K, D, k, n }); }
  if (n > 1) f.box(m.mass, 0, W, h0 - 0.09, h0 + 0.09, 0, 0.07, trim, S.trim, "lr");
  for (const u of [0, W - 0.025]) f.rect(m.mass, u, u + 0.025, 0, roofY, 0.004, mul(wall, 0.3), S.old); // (where one house's paint ends and the next one's begins)
  roof(at(n - 1), x, { wall, trim, s, T, roofY, D, K });
  if (q.stair) f.box(m.mass, W * 0.15, W * 0.85, roofY, q.stair, -D * 0.6, -D * 0.6 + 3, sideC, S.old, "b");
  if (q.band) { const b = q.band, z = b.out || 0.3, t = col(b.col || TIMBER); f.box(m.mass, 0, W, b.y0, b.y0 + 0.1, 0, z, t, S.wood); f.box(m.mass, 0, W, b.y1 - 0.1, b.y1, 0, z, t, S.wood); f.rect(m.mass, 0, W, b.y0, b.y1, z - 0.12, mul(t, 0.35), S.wood); for (let u = 0; u < W; u += 0.14) f.box(m.fine, u, u + 0.05, b.y0 + 0.1, b.y1 - 0.1, z - 0.08, z, t, S.wood, "tb"); }
  if (q.canopy?.y1) { const z = Math.abs(q.canopy.o - q.o); f.box(m.mass, 0, W, q.canopy.y0, q.canopy.y1, 0, z, col(q.canopy.col || c.wall || K.wall), S.plaster); under(f, m, 0, W, q.canopy.y0, 0, 0.6); }
  if (q.panel) { const p = q.panel, [a, b] = [x.U(p.a0), x.U(p.a1)].sort((i, j) => i - j), g = col(c.trim || WHITE); for (const [u, v, y, z] of [[a - 0.25, a, 0, p.y1 + 0.25], [b, b + 0.25, 0, p.y1 + 0.25], [a - 0.25, b + 0.25, p.y1, p.y1 + 0.25]]) f.box(m.mass, u, v, y, z, 0, 0.3, g, S.metal, "b"); }
  for (const [a0, a1, y0, y1, bg, ink, say] of q.boards || []) { const [a, b] = [x.U(a0), x.U(a1)].sort((i, j) => i - j); const z = Math.max(0.12, say?.out || 0), bare = /no board/.test(say?.note || ""); if (say?.make) { built(f, x, { col: bg, ink, ...say }, [a, b, y0, y1], z, { id: `b${x.i}_${Math.round(y0 * 10)}`, bg, ink, ...says({ ink, ...say }) }, say.light, q.shops?.[0]); continue; } if (!bare) f.box(m.mass, a, b, y0, y1, z - 0.12, z, col(bg), S.metal, "f"); board(f, m, x.boards, a, b, y0, y1, z, { bare, trade: q.shops?.[0]?.trade, bg, ink, seed: Math.round(y0 * 10), ...(say && says({ ink, ...say })) }, say?.light, q.shops?.[0]); }
  if (q.roofsign) board(f, m, x.boards, W * 0.1, W * 0.9, q.roofsign.y0, q.roofsign.y1, -0.05, { id: `s${x.i}_${Math.round((q.shops?.[0]?.a0 ?? q.a0) * 10)}`, trade: q.shops?.[0]?.trade, bare: true, ink: q.roofsign.col, seed: 1, ...(q.roofsign.lines || q.roofsign.art || q.roofsign.text ? { ...says({ ink: q.roofsign.col, ...q.roofsign }), id: null } : {}) }, q.roofsign.light || "front", q.shops?.[0]);
  for (const c of [q.corner?.sign && { ...q.corner.sign, a: q.corner.a, y: 5.2, w: 2, h: 1.1 }, q.roundsign && { ...q.roundsign, w: q.roundsign.d, h: q.roundsign.d, art: [{ disc: [0.5, 0.5, 0.5], col: "#1b1a18" }, { disc: [0.5, 0.5, 0.44], col: q.roundsign.col }, ...(q.roundsign.art || [])] }]) if (c) { const u = Math.max(0.1, Math.min(W - c.w - 0.1, x.U(c.a) - c.w / 2)); board(f, m, x.boards, u, u + c.w, c.y - c.h / 2, c.y + c.h / 2, 0.12, { ...says(c), bare: true }, lightOf(c, String(q.shops?.[0]?.trade)), q.shops?.[0]); }
  for (const l of [...(q.ledges || []), ...(q.cornice ? [{ y0: roofY - q.cornice[1], y1: roofY, out: q.cornice[0] }] : [])]) { const out = l.out || 0.1; f.box(m.mass, 0, W, l.y0, l.y1, 0, out, col(l.col || c.trim || WHITE), S.old); under(f, m, 0, W, l.y0, 0, Math.min(0.8, 0.25 + out * 0.6), 0.55); if (l.edge) f.rect(m.mass, 0, W, (l.y0 + l.y1) / 2, l.y1, out + 0.004, col(l.edge), 30); }
  // what hangs on it: pipes down the edges, a bundle of cables along the first floor
  const pipe = mul(col("#8d8a84"), 0.8 + r() * 0.4);
  for (let u = W; u > 1; u -= 8.2) if (r() < 0.8 && (u === W || !q.parts?.length)) { // (what was read has no pipe across an opening)
    f.box(m.mass, u - 0.28, u - 0.18, 0, roofY, 0, 0.1, pipe, S.plaster, "b"); for (let y = 1.2; y < roofY; y += 2.4) f.box(m.fine, u - 0.31, u - 0.15, y, y + 0.05, 0, 0.115, mul(pipe, 0.6), S.metal); }
  if (q.cables ?? (x.own && n > 1)) cables(f, x, h0 + 0.05 + r() * 0.3);
}

/** A side of a house that stands free: old plaster with a joint at each floor, small windows, pipes, outdoor units, dirt. */
export function flank(g, x, D, T, roofY, c, k) {
  const { q, m, r } = x, h0 = q.h0 ?? 4.2, H = Math.max(2.6, (roofY - h0) / Math.max(1, (q.storeys || 1) - 1)), holes = [], plain = q.flank?.plain;
  if (!plain) for (let y = h0; y < roofY - 1.6; y += H) for (let u = 1.2 + r() * 2; u < D - 1.4; u += 2.6 + r() * 3.4) { const w = r() < 0.6 ? 0.6 : 1.1, z = y + (w < 1 ? 1.5 : 1); holes.push({ u0: u, u1: u + w, y0: z, y1: z + (w < 1 ? 0.6 : 1.2), r: 0.12 }); }
  const F = q.flank || {}, fs = q.flank ? matOf({ mat: "render", ...F }) : S.old; if (F.col) c = col(F.col); g.wall(m.mass, 0, D, -0.6, T, 0, c, fs, holes);
  for (const h of holes) { glazing(g, x, h, 0, { frame: "#8a8c8e" }); g.box(m.fine, h.u0 - 0.06, h.u1 + 0.06, h.y0 - 0.06, h.y0, 0, 0.07, mul(c, 0.85), S.plaster); smear(g, x, "drip", h.u0 - 0.1, h.u1 + 0.1, h.y0 - 1.3 - r(), h.y0 - 0.05); }
  for (let y = h0; y < T - 1; y += H) g.rect(m.fine, 0, D, y - 0.012, y + 0.012, 0.006, mul(c, 0.45), S.old);
  smear(g, x, "damp", 0, D, -0.1, 1 + r() * 0.8); if (plain) return;
  const at = D * (0.25 + r() * 0.5); for (const [u, w] of [[at, 0.06], [at + 0.24, 0.045]]) g.box(m.fine, u - w, u + w, 0, roofY - r() * 1.5, 0, 2 * w, mul(col("#9a958b"), 0.8 + r() * 0.3), S.plaster, "b");
  for (let i = 0; i < 1 + r() * 2.5; i++) acUnit(g, x, 0.4 + r() * (D - 1.6), h0 - 0.8 + ((r() * Math.max(1, (q.storeys || 1) - 1)) | 0) * H, 0.02);
  const s0 = k ? 0.6 : D - 2.4; smear(g, x, r() < 0.5 ? "tag" : "stencil", s0, s0 + 1.8, 0.6, 2, 0.004);
}

/** Thin black cables sagging between brackets 3–5 m apart. */
function cables(f, { W, m, r }, y) {
  const dark = col("#1e1e20");
  for (let k = 0; k < 3; k++) { let u = 0; const y0 = y + k * 0.07; while (u < W - 0.1) { const v = Math.min(W, u + 2.8 + r() * 2.4), sag = 0.05 + r() * 0.22, N = 5; let A = [u, y0]; for (let i = 1; i <= N; i++) { const t = i / N, B = [u + (v - u) * t, y0 - sag * 4 * t * (1 - t)], w = 0.012 + k * 0.004; m.fine.quad(f.p(A[0], A[1] - w, 0.1), f.p(B[0], B[1] - w, 0.1), f.p(B[0], B[1] + w, 0.1), f.p(A[0], A[1] + w, 0.1), dark, 0); A = B; } u = v; } }
}

/** A window or a glazed door in a hole: frame, panes, and behind them a curtain that may be lit at night. */
export function glazing(f, x, h, d, { frame = WHITE, lit = 0.35, mull = 0.75, panes = 0 } = {}) {
  const { m, r } = x, b = d - h.r, w = h.u1 - h.u0, c = col(frame), n = Math.max(1, Math.round(w / mull)), t = 0.05, v = r();
  const on = r() < lit, back = on ? m.lit : m.mass, cur = mul(col(["#b9ab90", "#8e9aa0", "#a89478", "#6f6a62", "#7a4640", "#50685e", "#cfc8b8"][(r() * 7) | 0]), 0.2 + r() * 0.35), k = r() < 0.5 ? h.u0 : h.u0 + w * r() * 0.6;
  f.rect(back, h.u0, h.u1, h.y0, h.y1, b - 0.18, mul(col("#33302c"), on ? 1.6 : 0.5));
  if (v < 0.14) { f.rect(m.mass, h.u0, h.u1, h.y0, h.y1, b + 0.01, mul(c, 0.8), S.wood); for (let y = h.y0 + 0.1; y < h.y1 - 0.08; y += 0.1) f.rect(m.fine, h.u0 + 0.07, h.u1 - 0.07, y, y + 0.035, b + 0.016, mul(c, 0.42)); } // (closed louvres)
  else if (v < 0.24) f.rect(m.mass, h.u0, h.u1, h.y0, h.y1, b - 0.03, mul(col(["#a9b4b8", "#b9b19c", "#6d7a80"][(r() * 3) | 0]), 0.75)); // (film stuck on the panes)
  else if (v < 0.44) { const y0 = h.y0 + (h.y1 - h.y0) * r() * 0.7; f.rect(back, h.u0, h.u1, y0, h.y1, b - 0.08, mul(cur, 1.3)); for (let y = y0; y < h.y1; y += 0.09) f.rect(m.fine, h.u0, h.u1, y, y + 0.025, b - 0.075, mul(cur, 0.7)); } // (blinds)
  else if (v < 0.8) f.rect(back, k, Math.min(h.u1, k + w * (0.3 + r() * 0.5)), h.y0, h.y1, b - 0.12, cur);
  if (panes) { for (let u = h.u0 + panes; u < h.u1 - 0.1; u += panes) f.rect(m.fine, u - 0.014, u + 0.014, h.y0, h.y1, b + 0.03, c); for (let y = h.y0 + panes, i = 0; y < h.y1 - 0.2; y += (i++ < 3 ? 1 : 1.8) * panes) f.rect(m.fine, h.u0, h.u1, y - 0.014, y + 0.014, b + 0.03, c); } // (glazing bars, the lower panes smaller)
  m.clear.look = [9, 0, (r() * 255) | 0, (r() * 255) | 0]; f.rect(m.clear, h.u0, h.u1, h.y0, h.y1, b, [1, 1, 1]);
  for (const [a, e] of [[h.u0, h.u0 + t], [h.u1 - t, h.u1]]) f.box(m.fine, a, e, h.y0, h.y1, b - 0.02, b + 0.05, c, 0, "tb");
  for (const [a, e] of [[h.y0, h.y0 + t], [h.y1 - t, h.y1]]) f.box(m.fine, h.u0, h.u1, a, e, b - 0.02, b + 0.05, c, 0, "lr");
  for (let i = 1; i < n; i++) { const u = h.u0 + (w * i) / n; f.box(m.fine, u - 0.025, u + 0.025, h.y0, h.y1, b - 0.02, b + 0.04, c, 0, "tb"); }
  if (h.y1 - h.y0 > 1.9) f.box(m.fine, h.u0, h.u1, h.y1 - 0.55, h.y1 - 0.5, b - 0.02, b + 0.04, c, 0, "lr");
  if (v >= 0.14) for (let i = 0; i < n; i++) { const p = h.u0 + (w * i) / n + (i ? 0.025 : t), q = h.u0 + (w * (i + 1)) / n - (i < n - 1 ? 0.025 : t); sash(f, m.near, p, q, h.y0 + t, h.y1 - t, b + 0.004 + (i & 1) * 0.012, c); f.box(m.near, i & 1 ? p + 0.008 : q - 0.03, i & 1 ? p + 0.03 : q - 0.008, h.y0 + (h.y1 - h.y0) * 0.45, h.y0 + (h.y1 - h.y0) * 0.45 + 0.13, b + 0.02, b + 0.06, mul(c, 0.5), S.metal); }
}
/** The frame of one casement and the dark rubber round its pane. */
function sash(f, m, u0, u1, y0, y1, d, c) { const w = 0.035; for (const [a, e, j, k] of [[u0, u0 + w, y0, y1], [u1 - w, u1, y0, y1], [u0 + w, u1 - w, y0, y0 + w], [u0 + w, u1 - w, y1 - w, y1]]) f.box(m, a, e, j, k, d, d + 0.022, c); const g = [0.02, 0.02, 0.022]; for (const [a, e, j, k] of [[u0 + w, u0 + w + 0.008, y0, y1], [u1 - w - 0.008, u1 - w, y0, y1], [u0, u1, y0 + w, y0 + w + 0.008], [u0, u1, y1 - w - 0.008, y1 - w]]) f.rect(m, a, e, j, k, d + 0.002, g); }
/** Louvred shutters folded back on both sides of a hole. */
function shutters(f, { m }, h, d, colour) { const c = col(colour), w = (h.u1 - h.u0) / 2 - 0.02; for (const u of [h.u0 - w - 0.03, h.u1 + 0.03]) { f.box(m.mass, u, u + w, h.y0, h.y1, d, d + 0.05, c, S.wood, "b"); for (let y = h.y0 + 0.12; y < h.y1 - 0.1; y += 0.11) f.rect(m.fine, u + 0.06, u + w - 0.06, y, y + 0.035, d + 0.054, mul(c, 0.5)); } }

/** Railings, lattices and balustrades along u0–u1 (or a side, from d0 to d1 at u0). */
export function rail(f, { m }, kind, u0, u1, y, d, c, h = 0.95, post = c) {
  if (kind === "none") return;
  if (kind === "solid") return f.box(m.mass, u0, u1, y, y + h, d - 0.12, d, c, S.plaster);
  if (kind === "glass") { f.rect(m.clear, u0, u1, y + 0.06, y + h, d - 0.03, [1, 1, 1]); return f.box(m.fine, u0, u1, y + h - 0.04, y + h, d - 0.06, d, col("#a9acae"), S.metal); }
  if (kind === "lattice") { // (pierced concrete blocks)
    f.box(m.mass, u0, u1, y, y + 0.1, d - 0.12, d, c, S.plaster); f.box(m.mass, u0, u1, y + h - 0.1, y + h, d - 0.14, d + 0.02, c, S.plaster);
    f.rect(m.mass, u0, u1, y + 0.1, y + h - 0.1, d - 0.11, mul(c, 0.4), S.plaster);
    const w = 0.24, n = Math.round((u1 - u0) / w), k = Math.round((h - 0.2) / w), W = (u1 - u0) / n, H = (h - 0.2) / k, t = 0.035;
    for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) { const a = u0 + i * W, b = y + 0.1 + j * H, bar = (p, q, s, v) => m.fine.quad(f.p(p, q, d - 0.02), f.p(p + t, q, d - 0.02), f.p(s + t, v, d - 0.02), f.p(s, v, d - 0.02), c, S.plaster); bar(a, b, a + W - t, b + H); bar(a + W - t, b, a, b + H); }
    for (let i = 0; i <= n; i++) f.rect(m.fine, u0 + i * W - 0.015, u0 + i * W + 0.015, y + 0.1, y + h - 0.1, d - 0.015, c, S.plaster);
    return;
  }
  if (kind === "balusters") { f.box(m.mass, u0, u1, y, y + 0.1, d - 0.18, d, c, S.trim); f.box(m.mass, u0, u1, y + h - 0.1, y + h, d - 0.22, d + 0.04, c, S.trim); const n = Math.max(1, Math.round((u1 - u0) / 0.24)); for (let i = 0; i < n; i++) { const u = u0 + ((i + 0.5) * (u1 - u0)) / n; f.box(m.mass, u - 0.05, u + 0.05, y + 0.1, y + h - 0.1, d - 0.14, d - 0.04, post, S.trim, "tb"); f.box(m.fine, u - 0.075, u + 0.075, y + 0.22, y + h * 0.5, d - 0.165, d - 0.015, post, S.trim); } return; }
  const iron = c; // bars
  f.box(m.fine, u0, u1, y + h - 0.04, y + h, d - 0.05, d, iron, S.metal); f.box(m.fine, u0, u1, y + 0.07, y + 0.1, d - 0.04, d - 0.01, iron, S.metal);
  const n = Math.max(1, Math.round((u1 - u0) / 0.13)); for (let i = 0; i <= n; i++) { const u = u0 + ((u1 - u0) * i) / n; f.box(m.fine, u - 0.008, u + 0.008, y, y + h, d - 0.033, d - 0.017, iron, S.metal, "tb"); }
}
/** The outdoor unit of an air conditioner. */
export function acUnit(f, { m, r }, u, y, d) { const c = mul(col("#d5d3cb"), 0.8 + r() * 0.25), g = mul(c, 0.35); f.box(m.fine, u, u + 0.82, y, y + 0.56, d, d + 0.3, c, S.metal); const cx = u + 0.3, cy = y + 0.28; for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2, b = ((k + 1) / 8) * Math.PI * 2; const p = f.p(cx, cy, d + 0.305); m.fine.quad(p, f.p(cx + 0.22 * Math.cos(a), cy + 0.22 * Math.sin(a), d + 0.305), f.p(cx + 0.22 * Math.cos(b), cy + 0.22 * Math.sin(b), d + 0.305), p, g, 0, null, [f.n[0], f.n[1], 0]); } f.box(m.fine, u + 0.1, u + 0.14, y - 0.12, y, d - 0.05, d + 0.28, col(IRON), S.metal); f.box(m.fine, u + 0.66, u + 0.7, y - 0.12, y, d - 0.05, d + 0.28, col(IRON), S.metal);
  for (let k = 0; k < 9; k++) f.box(m.near, cx - 0.23, cx + 0.23, cy - 0.23 + k * 0.055, cy - 0.222 + k * 0.055, d + 0.305, d + 0.318, c, S.metal); for (let k = 0; k < 6; k++) f.box(m.near, u + 0.62, u + 0.78, y + 0.12 + k * 0.05, y + 0.14 + k * 0.05, d + 0.3, d + 0.306, g, S.metal); f.box(m.near, u + 0.02, u + 0.05, y - 0.7, y + 0.12, d, d + 0.035, mul(c, 0.9)); f.box(m.near, u - 0.03, u + 0.05, y + 0.1, y + 0.14, d, d + 0.2, mul(c, 0.9)); } // (its grille, slots and the lagged pipe)
/** A sloping awning over u0–u1 at height y: cloth that hangs a little between its frame's bars, sewn in strips, its edge
 *  scalloped; look: {stripes: [colours], sheet: corrugated steel, straight}. */
export function awning(f, { m }, u0, u1, y, out, colour, d = 0, { stripes, sheet = false } = {}) {
  const sf = sheet ? S.ton : S.cloth, c = col(colour), lo = y - out * 0.35, n = Math.max(2, Math.round((u1 - u0) / (stripes ? 0.2 : 0.3))), w = (u1 - u0) / n, pale = c[0] * 0.21 + c[1] * 0.72 + c[2] * 0.07 > 0.45, C = stripes?.map(col) || (sheet ? [c, mul(c, 0.8)] : [c, pale ? [c[0] * 0.66, c[1] * 0.8, c[2] * 0.76] : mul(c, 0.9)]), p = (u, v, z) => f.p(u, v, d + z);
  for (let i = 0; i < n; i++) {
    const a = u0 + i * w, b = a + w, k = C[i % C.length], q = out * 0.55, my = y - (y - lo) * 0.55 - (sheet ? 0 : 0.05);
    for (const [z0, y0, z1, y1, g] of [[out, lo, q, my, 1], [q, my, 0, y, 0.88]]) { m.mass.quad(p(a, y0, z0), p(b, y0, z0), p(b, y1, z1), p(a, y1, z1), [k, k, mul(k, g), mul(k, g)], sf); m.mass.quad(p(a, y1 - 0.02, z1), p(b, y1 - 0.02, z1), p(b, y0 - 0.02, z0), p(a, y0 - 0.02, z0), mul(k, sheet ? 0.5 : 0.8), sf); }
    if (sheet) continue;
    for (let j = 0; j < 4; j++) { const e = (t) => lo - 0.13 - 0.09 * Math.sin((Math.PI * t) / 4), [v0, v1] = [a + (w * j) / 4, a + (w * (j + 1)) / 4]; m.mass.quad(p(v0, e(j), out), p(v1, e(j + 1), out), p(v1, lo, out), p(v0, lo, out), mul(k, 0.92), sf); m.mass.quad(p(v1, e(j + 1), out - 0.01), p(v0, e(j), out - 0.01), p(v0, lo, out - 0.01), p(v1, lo, out - 0.01), mul(k, 0.75), sf); }
  }
  for (const u of [u0 + 0.05, u1 - 0.07]) f.box(m.fine, u, u + 0.025, lo - 0.02, lo, d, d + out, col(IRON), S.metal);
}
/** A parasol at u, d out: eight panels of cloth that sag between its ribs, a hanging edge, ribs and a pole; y0: its foot, y1: its rim. */
export function parasol(f, m, u, y0, y1, d, R, c, H = R * 0.42) {
  const at = (k, q, y) => { const a = (k * Math.PI) / 4 + 0.2; return f.p(u + Math.cos(a) * R * q, y, d + Math.sin(a) * R * q); }, T = f.p(u, y1 + H, d), ym = y1 + H * 0.42;
  f.box(m.fine, u - 0.02, u + 0.02, y0, y1 + H, d - 0.02, d + 0.02, col("#c9ccce"), S.metal, "tb");
  for (let k = 0; k < 8; k++) {
    const c1 = k & 1 ? mul(c, 0.94) : c, M0 = at(k, 0.55, ym), M1 = at(k + 1, 0.55, ym), E0 = at(k, 1, y1), E1 = at(k + 1, 1, y1), Em = at(k + 0.5, 0.9, y1 - 0.02), Mm = at(k + 0.5, 0.49, ym - 0.05);
    for (const [A, B, C] of [[T, Mm, M0], [T, M1, Mm], [M0, Em, E0], [M0, Mm, Em], [Mm, M1, Em], [M1, E1, Em]]) { m.mass.quad(A, A, B, C, c1, S.cloth); m.mass.quad(A, A, C, B, mul(c1, 0.8), S.cloth); }
    for (const [A, B, a, b] of [[E0, Em, k, k + 0.5], [Em, E1, k + 0.5, k + 1]]) { const lo = (P) => [P[0], P[1], P[2] - 0.13]; m.mass.quad(lo(B), lo(A), A, B, c1, S.cloth); m.mass.quad(lo(A), lo(B), B, A, mul(c1, 0.75), S.cloth); }
    const q = 0.012, side = (P, s) => [P[0] - Math.sin(k * 0.785) * q * s, P[1] + Math.cos(k * 0.785) * q * s, P[2] - 0.015]; for (const [A, B] of [[T, M0], [M0, E0]]) { m.near.quad(side(A, 1), side(B, 1), side(B, -1), side(A, -1), [0.5, 0.5, 0.5], S.metal); m.near.quad(side(A, -1), side(B, -1), side(B, 1), side(A, 1), [0.5, 0.5, 0.5], S.metal); } // (a rib)
  }
}
/** A raised moulding round an arched hole and, pillar given, a round pillar at each of its sides. */
function moulding(f, m, h, c, pillar) {
  const R = (h.u1 - h.u0) / 2, cu = (h.u0 + h.u1) / 2, ys = h.y1 - Math.min(R, (h.y1 - h.y0) * 0.6), N = 10, at = (i, r, z) => { const t = Math.PI * (1 - i / N); return f.p(cu + Math.cos(t) * r, ys + Math.sin(t) * r, z); };
  for (const [r0, r1, z] of [[R, R + 0.09, 0.08], [R + 0.09, R + 0.2, 0.045]]) for (let i = 0; i < N; i++) { m.mass.quad(at(i, r0, z), at(i + 1, r0, z), at(i + 1, r1, z), at(i, r1, z), c, S.old); m.mass.quad(at(i, r1, z), at(i + 1, r1, z), at(i + 1, r1, 0), at(i, r1, 0), mul(c, 0.9), S.old); m.mass.quad(at(i, r0, 0), at(i + 1, r0, 0), at(i + 1, r0, z), at(i, r0, z), mul(c, 0.5), S.old); }
  if (pillar) for (const u of [h.u0 - 0.07, h.u1 + 0.07]) { column(f, m, u, h.y0, ys - 0.14, 0.02, 0.085, pillar); f.box(m.mass, u - 0.13, u + 0.13, ys - 0.14, ys, -0.1, 0.13, c, S.old); f.box(m.mass, u - 0.12, u + 0.12, h.y0, h.y0 + 0.12, -0.1, 0.12, c, S.old); }
}
/** The front half of a round pillar of radius R at u, its middle d out. */
export function column(f, m, u, y0, y1, d, R, c, s = 30) { for (let i = 0; i < 8; i++) { const [a, b] = [i, i + 1].map((k) => Math.PI * (1 - k / 8)), P = (t, y) => f.p(u + Math.cos(t) * R, y, d + Math.sin(t) * R), k = 0.78 + 0.22 * Math.sin((a + b) / 2); m.mass.quad(P(a, y0), P(b, y0), P(b, y1), P(a, y1), mul(c, k), s); } }
/** A pot with a plant: a few crossed leaves. */
export function pot(f, { m, r }, u, y, d, s = 1, green = "#4d7a3a") { f.box(m.fine, u - 0.12 * s, u + 0.12 * s, y, y + 0.22 * s, d - 0.24 * s, d, col(r() < 0.5 ? "#9a5a3c" : "#cfcac0"), S.plaster); const g = mul(col(green), 0.7 + r() * 0.6); for (let k = 0; k < 20; k++) { const a = r() * 6.3, w = 0.026 * s, l = (0.25 + r() * 0.35) * s, dx = Math.cos(a) * l * 0.7, dz = Math.sin(a) * l * 0.5, b = y + 0.2 * s, P = [u, b, d - 0.12 * s]; for (const o of [1, -1]) m.fine.quad(f.p(P[0] - w * o, P[1], P[2]), f.p(P[0] + w * o, P[1], P[2]), f.p(P[0] + dx + w * 0.2 * o, P[1] + l, P[2] + dz), f.p(P[0] + dx - w * 0.2 * o, P[1] + l * 0.95, P[2] + dz), g, 0); } }

/** One upper storey, y0 its floor, H its height. */
function storey(f, x, u, y0, H, { wall, trim, s, K, D, k, n }) {
  const { q, W, m, r } = x, c = q.col || {}, bay = u.bay || q.bay || K.bay, B = Math.max(1, Math.round(W / bay)), b = W / B, [ww, wh, sill] = u.win || q.win || K.win, frame = c.frame || WHITE, railC = col(c.rail || (u.rail === "bars" || !u.rail ? IRON : c.trim || c.wall || K.wall)), arch = u.arch ?? q.arch ?? K.arch, y1 = y0 + H;
  const w = Math.min(ww, b - 0.4), top = Math.min(y0 + sill + wh, y1 - 0.25), holes = [], own = u.col ? col(u.col) : wall;
  const each = (g) => { for (let i = 0; i < B; i++) g(i * b, (i + 1) * b, i); };
  const units = (d, y) => { const N = Math.min(B, Math.round((q.ac || 0) / Math.max(1, n - 1))); for (let i = 0; i < N; i++) { const at = ((i + 0.5) / N) * W; acUnit(f, x, Math.min(W - 0.95, at + (r() - 0.5) * 0.8), y, d); } };
  const t = u.t || "window", bare = u.bare?.map(x.U).sort((p, z) => p - z), gone = (h) => bare && (h.u0 + h.u1) / 2 > bare[0] && (h.u0 + h.u1) / 2 < bare[1]; // (bare: from … to its windows are out, a building site)
  if (t === "loggia" || t === "arcade") {
    const dep = Math.min(u.deep || 1.4, D - 0.5), pier = Math.min(0.32, b * 0.12), hh = u.head && u.head > y0 + 1.8 && u.head < y1 - 0.1 ? u.head : y1 - (t === "arcade" ? 0.35 : 0.3), out = u.out || 0, ledge = d0(out);
    each((a, e) => holes.push({ u0: a + pier / 2, u1: e - pier / 2, y0: y0 + 0.08, y1: hh, r: dep, arch: t === "arcade", open: !!u.at }));
    const pane = ([a, b, lo, hi, o = {}]) => { const [e, g] = [x.U(a), x.U(b)].sort((i, j) => i - j); return { u0: e, u1: g, y0: Math.max(y0 + 0.08, lo), y1: Math.min(y1 - 0.1, hi), r: q.reveal || 0.12, o }; };
    if (u.span) { const [a, b] = u.span.map(x.U).sort((i, j) => i - j); holes[0].u0 = Math.max(pier / 2, a); holes[0].u1 = Math.min(W - pier / 2, b); holes.length = 1; } // (only part of the front lies back; the rest has its windows in the front wall)
    const flush = (u.front || []).map(pane); f.wall(m.mass, 0, W, y0, y1, 0, own, s, holes.concat(flush).sort((p, g) => p.u0 - g.u0)); for (const g of flush) { glazing(f, x, g, 0, { frame: g.o.col || frame, panes: g.o.n }); f.box(m.mass, g.u0 - 0.08, g.u1 + 0.08, g.y0 - 0.08, g.y0, 0, 0.1, trim, S.trim); }
    const inner = mul(own, 0.85);
    for (const h of holes) {
      if (u.at) { // (what was seen in its back wall, and nothing else)
        const G = u.at.map(([a, b, lo, hi, o = {}]) => { const [e, g] = [x.U(a), x.U(b)].sort((i, j) => i - j); return { u0: Math.max(h.u0 + 0.05, e), u1: Math.min(h.u1 - 0.05, g), y0: Math.max(h.y0, lo), y1: Math.min(h.y1 - 0.05, hi), r: 0.1, o }; }).filter((g) => g.u1 - g.u0 > 0.2 && g.y1 - g.y0 > 0.2).sort((p, q) => p.u0 - q.u0);
        f.wall(m.mass, h.u0, h.u1, h.y0, h.y1, -dep, mul(own, 1.12), S.plaster, G); for (const g of G) glazing(f, x, g, -dep, { frame: g.o.col || frame, panes: g.o.n, lit: 0.45 }); if (u.rail !== "none") rail(f, x, u.rail || "bars", h.u0, h.u1, h.y0, ledge, railC); continue;
      }
      const dw = { u0: h.u0 + 0.25, u1: h.u0 + 1.15, y0: h.y0, y1: h.y0 + 2.15, r: 0.1 }, wn = { u0: h.u0 + 1.4, u1: h.u1 - 0.3, y0: h.y0 + 0.95, y1: h.y0 + 2.15, r: 0.1 }, H2 = wn.u1 - wn.u0 > 0.5 ? [dw, wn] : [dw];
      f.wall(m.mass, h.u0, h.u1, h.y0, h.y1, -dep, mul(inner, 0.75 + r() * 0.35), S.plaster, H2);
      f.rect(m.mass, dw.u0, dw.u1, dw.y0, dw.y1, -dep - 0.08, mul(col(["#55707a", "#6b4a30", "#5c7a5c", "#8a8478"][(r() * 4) | 0]), 0.8), S.wood);
      if (H2[1]) glazing(f, x, wn, -dep, { frame, lit: 0.45 });
      rail(f, x, u.rail === "mix" ? (r() < 0.45 ? "lattice" : "solid") : u.rail || (t === "arcade" ? "balusters" : "lattice"), h.u0, h.u1, h.y0, ledge, u.rail === "bars" ? railC : own);
      if (!x.read && r() < 0.45) pot(f, x, h.u0 + 0.4 + r() * (h.u1 - h.u0 - 0.8), h.y0 + 0.95, ledge + 0.02, 0.9);
      if (!x.read && r() < 0.3) { let p = h.u0 + 0.3; while (p < h.u1 - 0.7) { const g = 0.35 + r() * 0.3; f.rect(m.fine, p, p + g, h.y1 - 0.9 - r() * 0.3, h.y1 - 0.25, -0.35, mul(col(["#8a9db0", "#b06a5a", "#d6d0c4", "#4f5d73"][(r() * 4) | 0]), 0.8)); p += g + 0.1; } }
    }
    if (out) f.box(m.mass, 0, W, y0 - 0.12, y0 + 0.08, 0, out, trim, S.trim);
    if (u.scallop) for (let a = 0.1, i = 0; a < W - 0.5; a += 0.52, i++) { const c = col(typeof u.scallop === "string" ? u.scallop : "#d9b98a"), y = y1 - 0.5, P = (p, q, z = 0.03) => f.p(a + p, y + (i & 1 ? 0.36 - q : q), z), L = [P(0, 0), P(0.42, 0.2), P(0.5, 0.36), P(0.08, 0.17)]; m.fine.quad(...(i & 1 ? L.reverse() : L), c, S.plaster); } // (a frieze of slanting tiles, one up, one down)
    for (let i = 0; i < (x.read ? 0 : u.parasols || 0); i++) { parasol(f, m, ((i + 0.3 + r() * 0.5) / u.parasols) * W, y0, y0 + 1.7 + r() * 0.35, 0.35 + r() * 0.25, 0.95, col(["#2f7a4c", "#e8e4da", "#3a4a78", "#4a4a4c", "#d8b23a"][(r() * 5) | 0])); }
    units(ledge + 0.02, y0 + 0.4);
  } else if (t === "gallery") { // (an open passage behind a parapet: thin posts, no wall over them; each flat painted its own back wall)
    const dep = u.deep || 1.6, ph = u.sill || 0.95, yb = y0 + 0.08, tints = (u.tints || []).map(col), post = col(u.post || c.trim || WHITE), hi = y1 - 0.02; let tint = own;
    m.mass.quad(f.p(0, yb, 0), f.p(W, yb, 0), f.p(W, yb, -dep), f.p(0, yb, -dep), mul(own, 0.6), S.slab); m.mass.quad(f.p(0, hi, -dep), f.p(W, hi, -dep), f.p(W, hi, 0), f.p(0, hi, 0), mul(own, 0.95), S.plaster);
    each((a, e, i) => {
      if (i % 2 === 0 || r() < 0.4) tint = tints.length ? tints[(r() * tints.length) | 0] : own;
      const dw = { u0: a + 0.5, u1: a + 1.35, y0: yb, y1: yb + 2.1, r: 0.12 }, wn = { u0: a + 1.75, u1: e - 0.5, y0: yb + 0.95, y1: yb + 2.1, r: 0.12 }; f.wall(m.mass, a, e, yb, hi, -dep, tint, S.plaster, [dw, wn]);
      f.rect(m.mass, dw.u0, dw.u1, dw.y0, dw.y1, -dep - 0.1, mul(col(["#55707a", "#6b4a30", "#5c7a5c", "#8a8478"][(r() * 4) | 0]), 0.8), S.wood); glazing(f, x, wn, -dep, { frame, lit: 0.4 });
      if (i && r() < 0.45) for (const [g, o] of [[new Face(f.p(a - 0.05, 0, -dep), f.n, [-f.e[0], -f.e[1]]), 1], [new Face(f.p(a + 0.05, 0, 0), [-f.n[0], -f.n[1]], f.e), 1]]) g.rect(m.mass, 0, dep, yb, hi, 0, mul(tint, 0.8), S.old); // (a wall between two flats)
      rail(f, x, u.rail === "mix" ? (i % 5 === 1 || i % 7 === 3 ? "lattice" : "solid") : u.rail || "solid", a, e, y0, 0, own, ph);
      for (const v of i === B - 1 ? [a + 0.07, e - 0.07] : [a + 0.07]) { f.box(m.mass, v - 0.07, v + 0.07, y0 + ph, hi, -0.16, -0.02, post, 30, "tb"); under(f, m, v - 0.2, v + 0.2, hi, -dep, 0.3, 0.3); }
    });
    under(f, m, 0, W, hi, -dep, 0.7, 0.5); f.box(m.mass, 0, W, y0 + ph, y0 + ph + 0.06, -0.15, 0.03, mul(own, 0.9), S.old);
  } else if (t === "balcony") {
    const out = u.out || 0.9; each((a, e) => { const wd = Math.min(b - 0.5, 1.8); holes.push({ u0: (a + e - wd) / 2, u1: (a + e + wd) / 2, y0: y0 + 0.1, y1: Math.min(y1 - 0.35, y0 + 2.5), r: 0.15, arch }); });
    f.wall(m.mass, 0, W, y0, y1, 0, own, s, holes);
    for (const h of holes) glazing(f, x, h, 0, { frame, mull: 0.9 });
    f.box(m.mass, 0.05, W - 0.05, y0 - 0.12, y0 + 0.06, 0, out, trim, S.trim);
    rail(f, x, u.rail || "bars", 0.08, W - 0.08, y0 + 0.06, out - 0.03, railC);
    for (const [k2, a] of [[0, 0.08], [1, W - 0.08]]) { const g = new Face(f.p(a, 0, k2 ? out : 0), k2 ? [-f.n[0], -f.n[1]] : f.n, k2 ? f.e : [-f.e[0], -f.e[1]]); rail(g, x, u.rail || "bars", 0, out - 0.03, y0 + 0.06, 0, railC); }
    for (let i = 0; i < W / 1.6; i++) if (r() < 0.6) pot(f, x, 0.4 + r() * (W - 0.8), y0 + 0.06, out - 0.2, 0.8 + r() * 0.5);
    units(0.02, y0 + 1.9);
  } else if (t === "glass" || t === "slats") {
    const lo = y0 + (u.sill ?? (u.band ? 1.3 : 0.35)), hi = Math.min(y1 - 0.25, u.win ? lo + u.win[1] : y1 - 0.4), h = { u0: 0.25, u1: W - 0.25, y0: lo, y1: hi, r: 0.18 }, H2 = u.a0 != null ? [span(h)] : u.win && B > 1 ? Array.from({ length: B }, (_, i) => ({ ...h, u0: (i + 0.5) * b - w / 2, u1: (i + 0.5) * b + w / 2 })) : [h]; if (bare) for (const q of [...H2]) if (q.u0 < bare[1] && q.u1 > bare[0]) H2.splice(H2.indexOf(q), 1, ...[[q.u0, bare[0]], bare, [bare[1], q.u1]].map(([a, e]) => ({ ...q, u0: Math.max(a, q.u0), u1: Math.min(e, q.u1) })).filter((z) => z.u1 - z.u0 > 0.3)); f.wall(m.mass, 0, W, y0, y1, 0, own, s, H2); for (const q of H2) if (gone(q)) f.room(m.mass, q.u0, q.u1, q.y0, q.y1, -4.5, -q.r, col("#8f8a80"), col("#77736b"), S.concrete); else glazing(f, x, q, 0, { frame: c.frame || "#4a4c50", mull: 1.3 });
    if (u.band) for (let y = y0 + 0.12; y < h.y0 - 0.1; y += 0.17) for (const [a, e] of bare ? [[0.05, bare[0]], [bare[1], W - 0.05]] : [[0.05, W - 0.05]]) if (e > a + 0.1) f.box(m.mass, a, e, y, y + 0.09, 0, 0.12, col(u.slat || c.trim || TIMBER), S.wood); // (boards under the windows)
    if (t === "slats") for (let y = h.y0; y < h.y1; y += 0.16) f.box(m.mass, 0.1, W - 0.1, y, y + 0.05, 0.05, 0.2, col(u.slat || c.trim || TIMBER), S.wood, "lr");
  } else if (t === "blank" || t === "panel") {
    f.wall(m.mass, 0, W, y0, y1, 0, own, s);
    if (t === "panel") for (let i = 1; i < W / 1.2; i++) f.rect(m.fine, i * 1.2 - 0.01, i * 1.2 + 0.01, y0, y1, 0.004, mul(own, 0.4)); else for (let i = 1, g = u.joints || 3; i < W / g; i++) f.rect(m.fine, i * g - 0.008, i * g + 0.008, y0, y1, 0.004, mul(own, 0.55));
    if (!u.joints) for (let u = 0.8 + r() * 2; u < W - 1; u += 3 + r() * 4) { const h = { u0: u, u1: u + 0.7, y0: y1 - 1, y1: y1 - 0.55 }; f.rect(m.mass, h.u0, h.u1, h.y0, h.y1, 0.005, mul(own, 0.25)); for (let y = h.y0; y < h.y1; y += 0.09) f.box(m.fine, h.u0, h.u1, y, y + 0.03, 0, 0.05, mul(own, 0.7), S.metal, "lr"); } // (vents)
    units(0.02, y0 + 0.6);
  } else {
    const N = u.n || 1, rv = q.reveal || 0.16, sl = q.sill || [0.1, 0.08]; if (u.a0 != null) holes.push(span({ y0: y0 + sill, y1: top, r: rv, arch })); else if (u.at) for (const v of u.at) { if (v[1]) { const [a, b] = [x.U(v[0]), x.U(v[1])].sort((i, j) => i - j); holes.push({ u0: a, u1: b, y0: v[2], y1: v[3], r: rv, arch }); continue; } const hw = (w / 2) * (u.wide?.includes(v) ? 1.3 : 1); holes.push({ u0: x.U(v) - hw, u1: x.U(v) + hw, y0: y0 + sill, y1: top, r: rv, arch }); } else each((a, e) => { for (let j = 0; j < N; j++) { const mid = a + ((e - a) * (j + 0.5)) / N, hw = Math.min(w, (e - a) / N - 0.3) / 2; holes.push({ u0: mid - hw, u1: mid + hw, y0: y0 + sill, y1: top, r: rv, arch }); } });
    holes.sort((p, q) => p.u0 - q.u0); f.wall(m.mass, 0, W, y0, y1, 0, own, s, holes);
    for (const h of holes) { glazing(f, x, h, 0, { frame, panes: u.panes }); f.box(m.mass, h.u0 - 0.08, h.u1 + 0.08, h.y0 - sl[1], h.y0, 0, sl[0], trim, S.trim); under(f, m, h.u0 - 0.08, h.u1 + 0.08, h.y0 - sl[1], 0, 0.22); if (arch && u.mould) moulding(f, m, h, col(u.mould), u.pillar && col(u.pillar)); if (!arch) f.box(m.fine, h.u0 - 0.08, h.u1 + 0.08, h.y1, h.y1 + 0.1, 0, 0.08, trim, S.trim); f.rect(m.near, h.u0 - 0.08, h.u1 + 0.08, h.y0 - 0.095, h.y0 - 0.08, 0.004, mul(own, 0.35)); f.box(m.near, h.u0 - 0.1, h.u1 + 0.1, h.y0 - 0.018, h.y0 + 0.004, 0, 0.13, mul(trim, 0.94), S.trim); if (r() < 0.75) smear(f, x, "drip", h.u0 - 0.12, h.u1 + 0.12, h.y0 - 0.5 - r() * 0.9, h.y0 - 0.08); if (u.shut) shutters(f, x, h, 0, u.shutCol || c.frame || "#4f6b5c"); if (u.awn) awning(f, x, h.u0 - 0.15, h.u1 + 0.15, h.y1 + 0.15, 0.7, u.awn); }
    units(0.02, y0 + 0.2);
  }
  if (u.awn && t !== "window") awning(f, x, 0.1, W - 0.1, y1 - 0.15, u.awnOut || 1, u.awn, d0(u.out || 0));
  if (k < n - 1) f.box(m.mass, 0, W, y1 - 0.06, y1 + 0.06, 0, 0.05, trim, S.trim, "lr");
  if (u.sign) board(f, m, x.boards, W * 0.2, W * 0.8, y0 + 0.15, y0 + 0.85, d0(u.out || 0) + 0.06, u.sign);
  function span(h) { const [a, b] = [x.U(u.a0), x.U(u.a1)].sort((i, j) => i - j); return { ...h, u0: a, u1: b }; }
  function d0(o) { return o > 0 ? o : 0; }
}

/** The ground storey: its shops side by side, each with a board, an opening and what is behind it. */
function ground(f, x, { wall, trim, s, h0, K, D }) {
  const { q, W, m, r, boards } = x, c = q.col || {};
  let list = (q.shops || []).map((p, i, L) => (typeof p === "string" ? { a0: q.a0 + ((q.a1 - q.a0) * i) / L.length, a1: q.a0 + ((q.a1 - q.a0) * (i + 1)) / L.length, trade: p.replace(/\s*\d+$/, "") } : { trade: "shop", ...p }));
  if (q.lobby) list = [{ a0: q.a0 + (q.a1 - q.a0) * 0.12, a1: q.a1 - (q.a1 - q.a0) * 0.12, trade: "bank", sign: null, top: q.lobby.y1 }];
  if (!list.length) { const n = Math.max(1, Math.round(W / 5.5)); for (let i = 0; i < n; i++) list.push({ a0: q.a0 + ((q.a1 - q.a0) * i) / n, a1: q.a0 + ((q.a1 - q.a0) * (i + 1)) / n, trade: q.trade || "shop", ...(q.kind === "villa" ? { t: "arcade" } : {}) }); }
  const holes = [], U = list.map((p) => { const a = x.U(p.a0 ?? q.a0), b = x.U(p.a1 ?? q.a1); return [Math.max(0, Math.min(a, b)), Math.min(W, Math.max(a, b))]; });
  const parts = list.map((p, i) => {
    const [a, b] = U[i], sg = p.sign === null || (x.told && !p.sign) ? null : { y0: h0 - 0.85 - r() * 0.4, y1: h0 - 0.08 - r() * 0.2, out: 0.08 + r() * 0.2, ...(p.sign || {}) }, solid = p.t === "wall";
    const pier = Math.min(0.22, (b - a) * 0.08), top = Math.max(2.2, Math.min(h0 - 0.2, p.top ?? (sg ? sg.y0 - 0.04 : Math.min(3.4, h0 - 0.45)))), dep = p.deep ? Math.min(p.deep, D - 2) : p.t === "arcade" ? 2.4 : p.t === "glass" || !p.t ? 0.16 : p.t === "open" ? 0.12 : 0.14;
    const h = solid ? null : p.t === "door" ? { ...(p.door ? { u0: Math.min(x.U(p.door[0]), x.U(p.door[1])), u1: Math.max(x.U(p.door[0]), x.U(p.door[1])) } : { u0: (a + b) / 2 - 0.65, u1: (a + b) / 2 + 0.65 }), y0: 0.05, y1: p.door?.[2] || 2.35, r: 0.15 } : { u0: a + pier, u1: b - pier, y0: 0.04, y1: top, r: dep, arch: p.arch || (p.t === "arcade" && !p.columns && (q.arch ?? K.arch)) };
    if (h && h.u1 - h.u0 > 0.3) holes.push(h);
    return { p, a, b, sg, h: h && h.u1 - h.u0 > 0.3 ? h : null };
  });
  const low = q.low ? lows(f, x, W) : []; f.wall(m.mass, 0, W, -0.3, h0, 0, q.kind === "tower" && c.base ? col(c.base) : wall, s, holes.concat(low));
  if (c.base && q.kind !== "tower") { const bh = q.base_h || 0.6; let u = 0; for (const h of [...holes].sort((p, t) => p.u0 - t.u0).concat({ u0: W, u1: W })) { if (h.u0 - u > 0.05) f.box(m.mass, u, h.u0, -0.3, bh, 0, 0.03, col(c.base), S.stone, "b"); u = h.u1; } }
  { let u = 0; for (const h of [...holes].sort((p, t) => p.u0 - t.u0).concat({ u0: W, u1: W })) { smear(f, x, "damp", u, h.u0, -0.05, 0.9, 0.03); u = h.u1; } }
  // the conduit that brings a shop its power, with its box and clamps; the shutter's guides and housing (INVENTED: where they are, not that they are)
  for (const [i, [a]] of U.entries()) if ((x.i + i) % 3) { const u = a + 0.05, y0 = 1.25 + (i % 2) * 0.3, g = mul(col("#b9b6ad"), 0.9); f.box(m.near, u, u + 0.022, y0, h0 - 0.1, 0, 0.024, g, 0, "tb"); f.box(m.near, u - 0.04, u + 0.07, y0 - 0.15, y0, 0, 0.055, mul(g, 0.95)); for (let y = y0 + 0.3; y < h0 - 0.2; y += 0.6) f.box(m.near, u - 0.012, u + 0.034, y, y + 0.015, 0, 0.03, mul(g, 0.6)); }
  for (const { h, p } of parts) if (h && !["gate", "door", "wall", "arcade"].includes(p.t || "glass") && q.kind !== "tower") { const g = col("#83817a"), z = 0.05 - h.r; for (const u of [h.u0, h.u1 - 0.05]) { f.box(m.fine, u, u + 0.012, h.y0, h.y1, z, z + 0.04, g, S.metal, "tb"); f.box(m.fine, u + 0.038, u + 0.05, h.y0, h.y1, z, z + 0.04, g, S.metal, "tb"); } f.box(m.near, h.u0, h.u1, h.y1 - 0.09, h.y1, z, z + 0.05, mul(g, 0.8), S.metal, "tlr"); }
  // (told: somebody read this street's boards: a shop without one gets no invented name)
  const main = Math.max(0, list.findIndex((p) => p.t === "door"));
  for (const [i, { p, a, b, sg, h }] of parts.entries()) {
    const no = p.no ?? (i === main ? q.no : null), seen = (t) => /^number/.test(t.t) && x.U((t.a0 + t.a1) / 2) > a - 0.5 && x.U((t.a0 + t.a1) / 2) < b + 0.5;
    if (no && (no.a != null || !(q.parts || []).some(seen))) no.on === "board" && sg ? houseNo(f, x, no, b - 0.25, Math.max(LOOK[sg.look] === "box" ? 0.24 : 0.05, sg.out) + 0.004, sg.y0 + 0.14) : houseNo(f, x, no, h ? (p.t === "door" ? h.u1 + 0.25 : b - 0.12) : (a + b) / 2, 0.012);
    let panes = null, room = null; if (h) {
      const t = p.t || "glass", R = ROOM[Object.keys(ROOM).find((k) => String(p.trade).includes(k))] || ROOM.shop, back = Math.max(-D + 0.4, -h.r - (t === "arcade" ? 3 : 4.2));
      if (t === "gate") { f.rect(m.mass, h.u0, h.u1, h.y0, h.y1, -h.r - 0.5, mul(col("#2c2b2a"), 0.5)); const g = col(p.col || "#7f8b92"); for (let u = h.u0; u < h.u1; u += 0.11) f.box(m.fine, u, u + 0.03, h.y0, h.y1, -h.r, -h.r + 0.03, g, S.metal, "tb"); const w = 0.44; for (let u = h.u0; u + w < h.u1 + 0.01; u += w) for (let y = h.y0; y < h.y1 - 0.6; y += 0.7) for (const [p0, p1] of [[u, u + w], [u + w, u]]) m.fine.quad(f.p(p0, y, 0.035 - h.r), f.p(p0 + 0.03, y, 0.035 - h.r), f.p(p1 + 0.03, y + 0.7, 0.035 - h.r), f.p(p1, y + 0.7, 0.035 - h.r), mul(g, 0.9), S.metal); }
      else if (t === "door") f.rect(m.mass, h.u0, h.u1, h.y0, h.y1, -h.r, col(p.col || TIMBER), S.wood);
      else {
        room = shopRoom(f, x, h, back, R, p.trade); if (p.doors || p.piers || p.columns) room = null; // (something of the house's own stands in the way)
        if (p.doors) f.wall(m.mass, h.u0, h.u1, h.y0, h.y1, -h.r, mul(wall, 0.16), s, p.doors.map(([a, w, y]) => ({ u0: x.U(a) - w / 2, u1: x.U(a) + w / 2, y0: h.y0, y1: y, r: 0.35, arch: true }))); // (the house's own wall behind its porch)
        for (const a of p.columns || []) { const u = x.U(a), k = col(p.column || "#b08a78"); column(f, m, u, h.y0 + 0.25, h.y1 - 0.2, -0.22, 0.13, k); for (const [y, w] of [[h.y0, 0.19], [h.y1 - 0.2, 0.19]]) f.box(m.mass, u - w, u + w, y, y + (y > 1 ? 0.2 : 0.25), -0.4, -0.03, mul(wall, 0.95), s); }
        for (const [a, w] of p.piers || []) { const u = x.U(a); f.box(m.mass, u - w / 2, u + w / 2, h.y0, h.y1, -0.42, -0.02, wall, s); for (const [y, e, k] of [[h.y0, 0.05, 0.3], [h.y1 - 0.42, 0.04, 0.1], [h.y1 - 0.26, 0.08, 0.26]]) f.box(m.mass, u - w / 2 - e, u + w / 2 + e, y, y + k, -0.42 - e, e, wall, s); }
        if (t !== "open" && t !== "shutter" && !p.columns) panes = glassFront(f, x, h, p.frame || c.frame || (r() < 0.5 ? "#2e2f31" : "#8d8f90"), p.leaves);
      }
    }
    if (h && p.t !== "wall") outside(f, x, p, h);
    if (sg) { tag(m, `${x.id}/sign@${p.a0 ?? q.a0}`); const [u, v] = sg.a0 != null ? [x.U(sg.a0), x.U(sg.a1)].sort((i, j) => i - j) : [a, b]; sign(f, x, p, sg, u, v); tag(m, x.id); }
    // light from an open shop on the footpath; posters; dirt on what stands closed
    if (h && ["glass", "open", "arcade", "shutter"].includes(p.t || "glass")) (x.doors ||= []).push({ f, h, p, id: `${x.id}/shop${x.doors.length}`, panes, room, tint: tint(p.trade, r), col: p.col || c.shutter, uv: x.uv, bars: q.kind === "tower" }); // (semi.js: open or shut, by the hour)
    if (h && (p.t || "glass") === "glass" && FOOD.test(p.trade) && r() < 0.6) { const u = h.u0 + 0.3 + r() * Math.max(0, h.u1 - h.u0 - 1.2), w = 0.3 + r() * 0.15; board(f, m, boards, u, u + w, 1.3, 1.3 + w * 1.41, 0.012 - h.r, { picture: "poster", seed: 20 + Math.round(p.a0 * 10) }); } // (a menu on the pane of a place to eat, a sheet or two of paper large)
    const aw = p.awn; if (aw) awning(f, x, a + 0.05, b - 0.05, aw.y ?? (sg ? sg.y0 : h0 - 0.4), aw.out ?? 1.2, aw.col || "#5b6f62", sg?.out > 0.8 ? sg.out - 0.2 : 0);
  }
}
/** What stands before a shop's door, by its trade: a menu on a stand, a potted plant (nobody measured it: seeded). */
function outside(f, x, p, h) {
  if (x.read) return;
  const { m, r, q } = x, food = FOOD.test(p.trade) && !p.gone, d = 0.35 + r() * 0.25; if (q.kind === "tower" || h.u1 - h.u0 < 1.4) return;
  if (food && r() < 0.65) { const u = h.u0 + 0.15 + r() * 0.3, t = col("#2a2622"); for (const [e, lean] of [[0, 0.16], [0.02, -0.16]]) f.box(m.mass, u, u + 0.62, 0, 1.05, d + e + (lean > 0 ? 0.1 : 0), d + e + (lean > 0 ? 0.13 : 0.03), t, S.wood, "b"); board(f, m, x.boards, u + 0.04, u + 0.58, 0.14, 1.0, d + 0.14, { picture: "poster", seed: 21 + Math.round(p.a0 * 10) }); }
  if (r() < 0.6) pot(f, x, h.u1 - 0.3, 0, d + 0.2, 1 + r() * 0.5); if (r() < 0.35) pot(f, x, h.u1 - 0.85, 0, d + 0.15, 0.8 + r() * 0.4);
}
/** The tall panes over the shops of a tower and the visors over them (q.low). */
function lows(f, { q, m }, W) {
  const L = q.low, n = Math.max(1, Math.round(W / (q.bay || 4.5))), b = W / n, w = q.win?.[0] || b * 0.72, dark = col(q.col?.frame || "#2b2d31");
  return Array.from({ length: n }, (_, i) => { const h = { u0: (i + 0.5) * b - w / 2, u1: (i + 0.5) * b + w / 2, y0: L.glass[0] + 0.45, y1: L.glass[1], r: 0.25 }; f.rect(m.glass, h.u0, h.u1, h.y0, h.y1, -h.r, [1, 1, 1]); for (let k = 1; k < 3; k++) f.box(m.fine, h.u0, h.u1, h.y0 + ((h.y1 - h.y0) * k) / 3 - 0.03, h.y0 + ((h.y1 - h.y0) * k) / 3 + 0.03, -h.r, 0.05 - h.r, dark, S.metal, "lr"); f.box(m.fine, (i + 0.5) * b - 0.03, (i + 0.5) * b + 0.03, h.y0, h.y1, -h.r, 0.05 - h.r, dark, S.metal, "tb");
    const c = col(L.col || "#33363c"), o = L.out || 1.2, [y0, y1] = L.visor, P = (u, y, d) => f.p(u, y, d), A = [P(h.u0 - 0.2, y0, o), P(h.u1 + 0.2, y0, o), P(h.u1 + 0.2, y1, 0.02), P(h.u0 - 0.2, y1, 0.02)]; m.mass.quad(...A, c, S.metal); m.mass.quad(A[3], A[2], A[1], A[0], mul(c, 0.5), S.metal); return h; });
}
/** A shop front: panes 1–1.6 m wide, a door, a low plinth. */
function glassFront(f, x, h, frame, leaves) {
  const { m, r } = x, c = col(frame), b = -h.r, w = h.u1 - h.u0, n = leaves || Math.max(1, Math.round(w / 1.35)), door = (r() * n) | 0, id = `${x.id}/shop${x.doors?.length || 0}`, panes = []; tag(m, id);
  for (let i = 0; i < n; i++) { const u0 = h.u0 + (w * i) / n, u1 = h.u0 + (w * (i + 1)) / n; panes.push({ id: `${id}/pane${i}`, u0, u1, y0: i === door ? h.y0 : 0.28, y1: h.y1 }); m.clear.tag(panes[i].id); f.rect(m.clear, u0, u1, h.y0, h.y1, b, [1, 1, 1]); } m.clear.tag(x.id);
  for (let i = 0; i <= n; i++) { const u = h.u0 + ((w - 0.06) * i) / n; f.box(m.fine, u, u + 0.06, h.y0, h.y1, b - 0.04, b + 0.05, c, S.metal, "tb"); }
  f.box(m.fine, h.u0, h.u1, h.y1 - 0.06, h.y1, b - 0.04, b + 0.05, c, S.metal, "lr"); f.box(m.fine, h.u0, h.u1, 2.25, 2.3, b - 0.04, b + 0.05, c, S.metal, "lr");
  for (let i = 0; i < n; i++) { const u = h.u0 + (w * i) / n, v = h.u0 + (w * (i + 1)) / n; if (i === door) f.box(m.fine, v - 0.16, v - 0.13, 0.9, 1.4, b, b + 0.08, col("#b9bcbe"), S.metal); else f.box(m.mass, u, v, h.y0 - 0.04, 0.28, b - 0.05, b + 0.06, mul(c, 0.9), S.stone, "b"); }
  tag(m, x.id); return panes;
}
/** The colour of a trade's lamps. */
const tint = (trade, r) => (/bar|pub|massage/.test(String(trade)) ? [[1, 0.42, 0.55], [1, 0.62, 0.3], [0.62, 0.5, 1.5], [1.1, 0.35, 0.3]][(r() * 4) | 0] : /cafe|restaurant|noodle|banh|inn/.test(String(trade)) ? [1, 0.82, 0.55] : [[0.8, 1, 1.35], [0.95, 1, 1], [0.72, 0.95, 1.5]][(r() * 3) | 0]);
export const GRID = 0.1; // m: the cells of what stands in a shop
/** The room behind a shop front: it glows at night. What stands in it follows its trade. → {back: its far wall's d, n: cells along it, top: how high what one could bump into stands in each cell, dm (from the shop's left front corner on)}: for who steps in (shopfront.js). */
function shopRoom(f, x, h, back, R, trade) {
  const { r } = x, m = x.m.lit, t = String(trade), is = (e) => e.test(t), bare = is(/empty|to let/), k = (bare ? 0.1 : is(/bar|pub|massage/) ? 0.26 : is(/bank|pharm|conven|market/) ? 0.62 : 0.42) * (0.75 + r() * 0.5), T = tint(trade, r).map((v, i, A) => v * 0.55 + (A[0] + A[1] + A[2]) * 0.15), shade = (c, q = 1) => c.map((v, i) => v * k * T[i] * q), [w, fl, a, b] = R.map((c) => shade(col(c))), d1 = -h.r - 0.02, W = h.u1 - h.u0, y1 = h.y1 + 0.02, y = h.y0, far = back + 0.05;
  const room = { back, n: Math.ceil(W / GRID), top: null }, rows = Math.ceil((d1 - back) / GRID); room.top = new Uint8Array(room.n * rows);
  const mark = (u0, u1, v1, z0, z1) => { for (let j = Math.max(0, Math.floor((d1 - z1) / GRID)); j < Math.min(rows, Math.ceil((d1 - z0) / GRID)); j++) for (let i = Math.max(0, Math.floor((u0 - h.u0) / GRID)); i < Math.min(room.n, Math.ceil((u1 - h.u0) / GRID)); i++) room.top[j * room.n + i] = Math.max(room.top[j * room.n + i], Math.round(v1 * 10)); };
  const good = (q = 1) => shade(GOODS[(r() * 8) | 0], q * (0.6 + r() * 0.7)), box = (u0, u1, v0, v1, z0, z1, c, open = "") => { if (u1 - u0 > 0.01 && u1 <= h.u1 + 0.02 && z0 >= back - 0.01) { f.box(m, u0, u1, v0, v1, z0, Math.min(z1, d1 - 0.03), c, 0, open); if (v0 < 1.75) mark(u0, u1, v1, z0, z1); } };
  f.room(m, h.u0 - 0.05, h.u1 + 0.05, h.y0, y1, back, d1, w, fl); if (bare) return room;
  // lamps: tubes in rows, or shades hanging over the tables
  const n = Math.max(1, Math.round(W / 1.6)), hang = is(/bar|pub|cafe|restaurant|tailor/);
  for (let i = 0; i < n; i++) for (let z = d1 - 0.8; z > back + 0.4; z -= hang ? 1.5 : 1.3) { const u = h.u0 + ((i + 0.5) * W) / n; if (hang) { const l = Math.min(y1 - 0.4, 2.1 + r() * 0.2); box(u - 0.1, u + 0.1, l, l + 0.14, z - 0.1, z + 0.1, [T[0], T[1] * 0.9, T[2] * 0.75]); box(u - 0.008, u + 0.008, l + 0.14, y1, z, z + 0.016, shade(col("#22201e")), "tb"); } else m.quad(f.p(u - 0.12, y1 - 0.03, z - 0.45), f.p(u + 0.12, y1 - 0.03, z - 0.45), f.p(u + 0.12, y1 - 0.03, z + 0.45), f.p(u - 0.12, y1 - 0.03, z + 0.45), [1, 0.96, 0.88]); }
  const shelf = (u0, u1, z0, z1, top, step, q = 1) => { for (let v = y + 0.15; v < top; v += step) { box(u0, u1, v, v + 0.03, z0, z1, a); const L = u1 - u0 > z1 - z0; for (let e = 0.03; e < (L ? u1 - u0 : z1 - z0) - 0.12;) { const g = 0.08 + r() * 0.16, H = step * (0.35 + r() * 0.45); if (r() < 0.9) L ? box(u0 + e, u0 + e + g, v + 0.03, v + 0.03 + H, z0 + 0.03, z1 - 0.03, good(q), "b") : box(u0 + 0.03, u1 - 0.03, v + 0.03, v + 0.03 + H, z0 + e, z0 + e + g, good(q), "b"); e += g + 0.02; } } };
  const chair = (u, z, c, H = 0.45, tall = 0.9) => { box(u - 0.19, u + 0.19, y + H - 0.04, y + H, z - 0.19, z + 0.19, c); for (const e of [-0.17, 0.14]) for (const g of [-0.17, 0.14]) box(u + e, u + e + 0.03, y, y + H, z + g, z + g + 0.03, mul(c, 0.6), "tb"); if (tall) box(u - 0.19, u + 0.19, y + H + 0.12, y + tall, z - 0.21, z - 0.17, c); };
  const picturesOn = (N) => { for (let i = 0; i < N; i++) { const u = h.u0 + W * r() * 0.8, g = 0.35 + r() * 0.5; box(u, u + g, 1.4, 1.4 + g * (0.6 + r() * 0.6), far, far + 0.03, mul(b, 0.5)); box(u + 0.04, u + g - 0.04, 1.45, 1.35 + g * 0.6, far + 0.03, far + 0.035, good(1.2)); } };
  if (is(/bar|pub/)) { // bottles behind a long counter, high stools, a screen
    box(h.u0 + W * 0.08, h.u0 + W * 0.8, y, y + 1.1, back + 0.75, back + 1.25, a); box(h.u0 + W * 0.06, h.u0 + W * 0.82, y + 1.1, y + 1.15, back + 0.7, back + 1.32, mul(b, 1.2));
    for (let j = 0; j < 3; j++) { box(h.u0 + W * 0.1, h.u0 + W * 0.78, 1.42 + j * 0.38, 1.45 + j * 0.38, far, far + 0.2, [T[0] * 0.5, T[1] * 0.4, T[2] * 0.4]); for (let u = h.u0 + W * 0.1; u < h.u0 + W * 0.78; u += 0.11 + r() * 0.05) box(u, u + 0.065, 1.45 + j * 0.38, 1.45 + j * 0.38 + 0.18 + r() * 0.12, far + 0.05, far + 0.13, good(1.3), "b"); }
    for (let u = h.u0 + W * 0.14; u < h.u0 + W * 0.78; u += 0.7) chair(u, back + 1.65, b, 0.75, 0);
    for (let u = h.u0 + 0.6; u < h.u1 - 0.5; u += 1.7 + r() * 0.7) { const z = d1 - 0.8 - r() * 0.3; box(u - 0.28, u + 0.28, 1.0, 1.04, z - 0.28, z + 0.28, a); box(u - 0.03, u + 0.03, y, 1, z - 0.03, z + 0.03, mul(a, 0.5), "tb"); chair(u - 0.5, z, b, 0.7, 0); if (r() < 0.7) chair(u + 0.5, z, b, 0.7, 0); }
    if (r() < 0.6) { const u = h.u0 + W * (0.55 + r() * 0.15); box(u, u + 1, 2.1, 2.66, back + 0.3, back + 0.36, [0.25, 0.4, 0.7]); }
  } else if (is(/cafe|restaurant|noodle|banh/)) { // tables for two and four, not in line; a serving counter; pictures
    const low = is(/noodle|banh/), H = low ? 0.72 : 0.75, u9 = h.u0 + W * (r() < 0.5 ? 0.05 : 0.45); box(u9, u9 + W * 0.45, y, y + 1.05, back + 0.7, back + 1.2, a); box(u9 - 0.03, u9 + W * 0.45 + 0.03, y + 1.05, y + 1.09, back + 0.66, back + 1.26, mul(w, 1.1)); shelf(u9, u9 + W * 0.45, far, far + 0.25, 2.2, 0.42); picturesOn(2 + r() * 3);
    if (low) box(u9 + 0.1, u9 + 0.9, y + 1.09, y + 1.5, back + 0.75, back + 1.15, [0.6, 0.55, 0.42]);
    for (let u = h.u0 + 0.75; u < h.u1 - 0.6;) { const long = r() < 0.4, g = long ? 0.6 : 0.36, cloth = !low && r() < 0.45 ? mul(w, 1.3) : a; for (let z = d1 - 0.75 - r() * 0.3; z > back + 1.9; z -= 1.5 + r() * 0.3) { box(u - g, u + g, H, H + 0.04, z - 0.35, z + 0.35, cloth); box(u - 0.04, u + 0.04, y, H, z - 0.04, z + 0.04, mul(a, 0.5), "tb"); if (cloth !== a) box(u - g, u + g, H - 0.2, H, z + 0.33, z + 0.35, mul(cloth, 0.85)); for (const e of long ? [-g + 0.15, g - 0.15] : [0]) { if (r() < 0.9) chair(u + e, z - 0.6, b, 0.45, low ? 0 : 0.9); if (r() < 0.8) chair(u + e, z + 0.55, b, 0.45, 0); } if (r() < 0.7) box(u - 0.04, u + 0.04, H + 0.04, H + 0.2, z - 0.04, z + 0.04, good(1.4)); } u += g * 2 + 0.75 + r() * 0.5; }
  } else if (is(/bank|clinic|dentist|law|school/)) { // a long desk with panes, seats in rows, a coloured wall
    box(h.u0, h.u1, 1.9, 2.7, far, far + 0.04, b); box(h.u0 + W * 0.1, h.u1 - W * 0.1, y, y + 1.05, back + 0.9, back + 1.4, a); for (let u = h.u0 + W * 0.1; u < h.u1 - W * 0.1 - 1; u += 1.3) { box(u, u + 0.03, y + 1.05, y + 1.6, back + 0.9, back + 1.35, mul(w, 1.2)); box(u + 0.4, u + 0.85, y + 1.12, y + 1.42, back + 1.0, back + 1.04, [0.06, 0.08, 0.12]); }
    for (let u = h.u0 + 0.8; u < h.u1 - 0.8; u += 0.55) if (r() < 0.85) chair(u, d1 - 1.1, b, 0.45, 0.9); if (W > 3) { const u = h.u1 - 0.8; box(u, u + 0.4, y, 1.3, d1 - 0.7, d1 - 0.35, mul(w, 0.7)); }
  } else if (is(/conven|market|pharm/)) { // shelves in rows, a cold cabinet along the back, a till
    const g = is(/pharm/); if (g) { box(h.u0 + 0.1, h.u1 - 0.1, y, y + 1, back + 1.2, back + 1.7, mul(w, 1.1)); shelf(h.u0, h.u1, far, far + 0.3, 2.3, 0.3, 1.3); } else { box(h.u0, h.u1, y, 2.1, far, far + 0.5, [0.55, 0.62, 0.66]); shelf(h.u0 + 0.05, h.u1 - 0.05, far + 0.5, far + 0.62, 1.95, 0.36, 1.5); box(h.u0, h.u1, 2.12, 2.4, far, far + 0.55, mul(b, 1.3)); }
    for (let u = h.u0 + 0.9; u < h.u1 - 0.9; u += 1.5) shelf(u - 0.22, u + 0.22, back + (g ? 2.1 : 1.3), d1 - 0.5, g ? 1.1 : 1.45, 0.34, 1.2); shelf(h.u0 + 0.05, h.u0 + 0.35, back + 0.8, d1 - 0.4, 2, 0.36, 1.2);
    box(h.u1 - 1, h.u1 - 0.3, y, 0.95, d1 - 1.4, d1 - 0.7, b); box(h.u1 - 0.8, h.u1 - 0.5, 0.95, 1.25, d1 - 1.15, d1 - 1.1, [0.1, 0.14, 0.2]);
  } else if (is(/clothes|tailor/)) { // figures in the window, rails of clothes, rolls of cloth
    for (let u = h.u0 + 0.5; u < h.u1 - 0.4; u += 0.85) { const c = good(1.3), z = d1 - 0.5; box(u - 0.13, u + 0.13, 0.85, 1.42, z - 0.08, z + 0.08, c); box(u - 0.2, u + 0.2, 0.5, 0.86, z - 0.12, z + 0.12, r() < 0.5 ? c : good()); box(u - 0.06, u + 0.06, 1.48, 1.7, z - 0.07, z + 0.07, mul(w, 1.1)); box(u - 0.02, u + 0.02, y, 0.5, z - 0.02, z + 0.02, mul(a, 0.6)); }
    for (const [z, u0, u1] of [[back + 0.4, h.u0 + 0.15, h.u1 - 0.15], [(back + d1) / 2, h.u0 + W * 0.5, h.u1 - 0.2]]) { box(u0, u1, 1.62, 1.65, z, z + 0.03, a); for (let u = u0 + 0.05; u < u1 - 0.06; u += 0.07) box(u, u + 0.05, 0.75 + r() * 0.35, 1.6, z - 0.2, z + 0.2, good(1.1), "tb"); }
    if (is(/tailor/)) shelf(h.u0, h.u0 + W * 0.45, far, far + 0.35, 2.2, 0.4, 1.1);
  } else if (is(/salon|nail|massage/)) { // chairs before mirrors; lounge chairs with towels
    if (is(/massage/)) for (let u = h.u0 + 0.5; u < h.u1 - 0.5; u += 0.95) { box(u - 0.32, u + 0.32, y, 0.42, back + 1, back + 2.3, a); box(u - 0.32, u + 0.32, 0.42, 1.05, back + 0.9, back + 1.15, a); box(u - 0.25, u + 0.25, 0.42, 0.5, back + 1.6, back + 2.2, mul(w, 1.6)); } else for (let u = h.u0 + 0.6; u < h.u1 - 0.4; u += 1.1) { box(u - 0.35, u + 0.35, 0.95, 1.95, far, far + 0.04, [0.42 * T[0], 0.46 * T[1], 0.48 * T[2]]); box(u - 0.4, u + 0.4, 0.8, 0.85, far, far + 0.35, a); chair(u, back + 1, b, 0.5, 1.05); }
    box(h.u0 + 0.15, h.u0 + 1.15, y, 1, d1 - 1.3, d1 - 0.85, b); picturesOn(2);
  } else { // small goods: on the walls, on a table in the window, a till
    shelf(h.u0, h.u0 + 0.32, back + 0.1, d1 - 0.5, 2.1, 0.42, 1.2); shelf(h.u0 + 0.4, h.u1 - 0.1, far, far + 0.28, 2.2, 0.38, 1.2); shelf(h.u0 + W * 0.45, h.u1 - 0.25, d1 - 0.75, d1 - 0.35, 0.95, 0.4, 1.4);
    box(h.u1 - 1.1, h.u1 - 0.25, y, 0.95, back + 1, back + 1.45, b); if (is(/souv|gift|handi/)) for (let u = h.u0 + 0.5; u < h.u1 - 0.3; u += 0.42) { const v = y1 - 0.75 - r() * 0.35; box(u - 0.1, u + 0.1, v, v + 0.24, d1 - 0.5, d1 - 0.32, [T[0] * 0.8, T[1] * 0.3 * (0.6 + r()), T[2] * 0.12]); }
  }
  return room;
}

function roof(f, x, { wall, trim, s, T, roofY, D }) {
  const { q, W, m, r } = x, kind = q.roof || KIND[q.kind]?.roof || "parapet", c = q.col || {}, h = Math.max(0, T - roofY);
  if (kind === "hip" || kind === "gable") {
    const t = col(c.roof || "#9a4f38"), o = 0.45, H = Math.min(W, D) * 0.28, i = kind === "hip" ? Math.min(W / 2 - 0.2, D / 2 + o) : 0, A = f.p(-o, T, o), B = f.p(W + o, T, o), C = f.p(W + o, T, -D - o), E = f.p(-o, T, -D - o), R0 = f.p(i - (kind === "gable" ? o : 0), T + H, -D / 2), R1 = f.p(W - i + (kind === "gable" ? o : 0), T + H, -D / 2);
    m.mass.quad(A, B, R1, R0, t, S.tile); m.mass.quad(C, E, R0, R1, t, S.tile); m.mass.quad(B, C, R1, R1, kind === "hip" ? t : wall, kind === "hip" ? S.tile : S.plaster); m.mass.quad(E, A, R0, R0, kind === "hip" ? t : wall, kind === "hip" ? S.tile : S.plaster);
    m.mass.quad(E, C, B, A, mul(trim, 0.5), S.trim); f.box(m.mass, 0, W, roofY - 0.2, T, -D, 0, wall, s, "b");
    return;
  }
  if (h > 0.05) {
    if (kind === "balustrade") { rail(f, x, "balusters", 0, W, roofY, 0, trim, Math.max(0.7, h)); }
    else { f.box(m.mass, 0, W, roofY - 0.12, T, -0.16, 0, wall, s, "b"); m.mass.quad(f.p(W, roofY, -0.16), f.p(0, roofY, -0.16), f.p(0, T, -0.16), f.p(W, T, -0.16), mul(wall, 0.85), s); f.box(m.mass, -0.02, W + 0.02, T - 0.02, T + 0.08, -0.2, 0.08, trim, S.trim); }
  } else f.box(m.mass, 0, W, T - 0.22, T, -0.2, q.eave ?? 0.35, trim, S.trim); // (a projecting roof edge)
  if (kind === "pergola" || kind === "terrace") { const t = col(c.frame || TIMBER), y = q.pergola || roofY + 2.5; for (const u of [0.3, W - 0.4]) for (const d of [-0.5, -3]) f.box(m.mass, u, u + 0.12, roofY, y, d - 0.12, d, t, S.wood); for (let u = 0.1; u < W - 0.1; u += 0.5) f.box(m.mass, u, u + 0.07, y, y + 0.14, -3.4, 0.2, t, S.wood); }
  if (q.tank ?? (q.kind !== "block" && r() < 0.5)) { const u = 0.8 + r() * Math.max(0.1, W - 1.8), y = roofY + 0.5, R = 0.55, t = col("#c3c8cc"); for (let k = 0; k < 10; k++) { const a = (k / 10) * 6.2832, b = ((k + 1) / 10) * 6.2832, P = (g, z, w = R) => f.p(u + Math.cos(g) * w, z, -D * 0.6 + Math.sin(g) * w); m.mass.quad(P(b, y), P(a, y), P(a, y + 1.3), P(b, y + 1.3), t, S.metal); m.mass.quad(P(b, y + 1.3), P(a, y + 1.3), P(a, y + 1.45, 0.1), P(b, y + 1.45, 0.1), t, S.metal); } f.box(m.mass, u - 0.6, u + 0.6, roofY, y, -D * 0.6 - 0.6, -D * 0.6 + 0.6, mul(wall, 0.7), S.plaster); }
}

/** A tower: a grid of square windows, a light square where its piers and bands cross, all four sides. */
function tower(f, x, { K, T, n, D, wall, trim, s, h0, up }) {
  const { q, W, m, r } = x, bay = q.bay || K.bay, set = [0, W, D], b2 = [-f.e[0], -f.e[1]], n2 = [-f.n[0], -f.n[1]];
  const sides = [[f, W, true], [new Face(f.p(W, 0, 0), n2, f.e), D, false], [new Face(f.p(W, 0, -D), b2, n2), W, false], [new Face(f.p(0, 0, -D), f.n, b2), D, false]];
  if (q.screen) { const p = q.screen, [a, b] = [x.U(p.a0), x.U(p.a1)].sort((i, j) => i - j); f.box(m.mass, a, b, p.y0, p.y1, 0, 0.5, col("#1c1d20"), S.metal, "f"); board(f, m, x.boards, a, b, p.y0, p.y1, 0.5, { picture: 2, bg: p.col, seed: 3, fine: 0.4 }, "box"); }
  const H = up || (T - h0) / Math.max(1, n - 1);
  m.mass.quad(f.p(0, T, 0), f.p(set[1], T, 0), f.p(W, T, -D), f.p(0, T, -D), mul(wall, 0.8), S.slab);
  for (const [g, L, front] of sides) {
    const B = Math.max(1, Math.round(L / bay)), b = L / B, near = Math.min(n, 6);
    if (front) ground(g, x, { wall, trim, s, h0, K, D }); else g.wall(m.mass, 0, L, -0.6, h0, 0, q.col?.base ? col(q.col.base) : wall, s, q.low ? lows(g, x, L) : []);
    for (let k = 1; k < n; k++) {
      const y0 = h0 + H * (k - 1), y1 = y0 + H, u = q.up?.[Math.min(k - 1, q.up.length - 1)] || {}, [ww, wh, sill] = u.win || q.win || K.win, w = Math.min(ww, b - 0.5), hh = Math.min(wh, H - 0.5), holes = [];
      for (let i = 0; i < B; i++) holes.push({ u0: (i + 0.5) * b - w / 2, u1: (i + 0.5) * b + w / 2, y0: y0 + Math.min(sill, H - hh - 0.2), y1: y0 + Math.min(sill, H - hh - 0.2) + hh, r: k < near ? 0.35 : 0.2 });
      g.wall(m.mass, 0, L, y0, y1, 0, wall, s, holes);
      for (let i = 0; i <= B; i++) { const a = Math.max(0, i * b - (b - w) / 2), e = Math.min(L, i * b + (b - w) / 2); g.rect(m.mass, a, e, y0 - 0.3, y0 + holes[0].y0 - y0, 0.02, trim, s); }
      for (const h of holes) {
        if (front && k === 1 && u.louvres ? u.louvres.some((a) => { const v = x.U(a) + 0.4; return v > h.u0 - 0.7 && v < h.u1; }) : r() < (u.louvre || 0)) { g.rect(m.mass, h.u0, h.u1, h.y0, h.y1, -0.06, col("#77746e"), S.metal); if (k < near) for (let y = h.y0; y < h.y1; y += 0.12) g.rect(m.fine, h.u0, h.u1, y, y + 0.05, -0.05, col("#4c4a47"), S.metal); continue; }
        if (k < near) for (const [a, b2, e, i2] of [[h.u0, h.u0 + 0.07, h.y0, h.y1], [h.u1 - 0.07, h.u1, h.y0, h.y1], [h.u0, h.u1, h.y0, h.y0 + 0.07], [h.u0, h.u1, h.y1 - 0.07, h.y1]]) g.rect(m.fine, a, b2, e, i2, 0.04 - h.r, col(q.col?.frame || "#a9adb0"), S.metal);
        const lit = r() < 0.3; g.rect(m.glass, h.u0, h.u1, h.y0, h.y1, -h.r, lit ? [1, 1, 1] : [0.8, 0.8, 0.8]);
        if (k < near) { const c = col("#2b2d31"), mu = (h.u0 + h.u1) / 2, my = (h.y0 + h.y1) / 2; g.box(m.fine, mu - 0.03, mu + 0.03, h.y0, h.y1, -h.r, 0.06 - h.r, c, S.metal, "tb"); g.box(m.fine, h.u0, h.u1, my - 0.03, my + 0.03, -h.r, 0.06 - h.r, c, S.metal, "lr"); }
        if (u.canopy || (q.canopy === k)) g.box(m.mass, h.u0 - 0.2, h.u1 + 0.2, h.y1 + 0.02, h.y1 + 0.14, 0, 1.3, mul(wall, 0.8), S.metal);
      }
    }
    if (h0 + H * (n - 1) < T) g.wall(m.mass, 0, L, h0 + H * (n - 1), T, 0, wall, s);
  }
}

/** A masonry wall: a darker foot, pilasters, a coping, a balustrade or not, and its gates. */
function masonry(f, x) {
  const { q, W, m } = x, c = q.col || {}, T = topOf(q), wall = col(c.wall || "#c9713c"), base = col(c.base || "#7c2f26"), trim = col(c.trim || c.wall || "#c9713c"), bh = q.base_h ?? 0.9, bal = q.roof === "balustrade" ? 0.8 : 0, H = q.wall_top ?? T - bal, D = 0.35, s = dress(m, q, x.seed);
  const gates = (q.gate || []).filter((g) => g.t !== "gopuram").map((g) => { const a = x.U(g.a0), b = x.U(g.a1); return { ...g, u0: Math.min(a, b), u1: Math.max(a, b), y0: -0.3, y1: Math.min(g.h || 3.6, H - 0.2), r: D }; }).sort((p, t) => p.u0 - t.u0), wins = (q.windows || []).map((w) => { const [a, b] = [x.U(w.a0), x.U(w.a1)].sort((i, j) => i - j); return { u0: a, u1: b, y0: w.y0, y1: w.y1, r: 0.2 }; });
  for (const h of wins) { f.rect(m.mass, h.u0, h.u1, h.y0, h.y1, -0.2, col("#1c1b1a")); for (let u = h.u0 + 0.06; u < h.u1; u += 0.13) f.box(m.fine, u, u + 0.02, h.y0, h.y1, -0.1, -0.07, col(IRON), S.metal, "tb"); }
  f.wall(m.mass, 0, W, -0.3, H, 0, wall, s, gates.concat(wins));
  m.mass.quad(f.p(W, -0.3, -D), f.p(0, -0.3, -D), f.p(0, H, -D), f.p(W, H, -D), mul(wall, 0.9), s);
  const runs = []; let u = 0; for (const g of [...gates, { u0: W, u1: W }]) { if (g.u0 - u > 0.1) runs.push([u, g.u0]); u = g.u1; }
  for (const [a, b] of runs) { f.box(m.mass, a, b, -0.3, bh, 0, 0.06, base, S.stone, "b"); const p = q.pillars || 4, n = Math.max(1, Math.round((b - a) / p)); for (const v of q.pilasters ? q.pilasters.map((a) => x.U(a) - 0.2).filter((v) => v > a - 0.3 && v < b - 0.1) : Array.from({ length: n + 1 }, (_, i) => a + ((b - a - 0.4) * i) / n)) { f.box(m.mass, v, v + 0.4, -0.3, H, 0, 0.12, trim, s, "b"); f.box(m.mass, v - 0.04, v + 0.44, H - 0.3, H - 0.18, 0, 0.17, trim, S.trim); if (bal) f.box(m.mass, v, v + 0.4, H, T + 0.1, -0.33, 0.03, trim, S.trim); } }
  f.box(m.mass, 0, W, H - 0.02, H + 0.1, -D - 0.05, 0.14, trim, S.trim);
  for (const [a, b] of runs) { smear(f, x, "drip", a, b, H - 0.9 - x.r(), H, 0.004); smear(f, x, "damp", a, b, -0.05, bh + 0.5, 0.066); }
  if (bal) rail(f, x, "balusters", 0, W, H + 0.1, -0.05, trim, T - H - 0.1, q.balustrade?.col && col(q.balustrade.col));
  for (const g of gates) { if (g.t === "sheet") f.rect(m.mass, g.u0, g.u1, 0, g.y1, -0.2, col(g.col || "#4a6b7a"), S.metal); else { const i = col(g.col || IRON); rail(f, x, "bars", g.u0, g.u1, 0, -0.15, i, g.y1 - 0.1); } }
}
/** A fence of folded metal sheets: ribs, a cap, a painted foot. */
function fence(f, x) {
  const { q, W, m } = x, c = q.col || {}, T = topOf(q), sheet = col(c.wall || "#4f8a76"), cap = col(c.trim || "#3f6fa8"), bh = q.base_h ?? 0.8, w = 0.24;
  const gates = (q.gate || []).map((g) => [Math.min(x.U(g.a0), x.U(g.a1)), Math.max(x.U(g.a0), x.U(g.a1)), g]), at = (u) => gates.find(([a, b]) => u >= a && u < b);
  for (let u = 0; u < W - 0.01; u += w) { const v = Math.min(W, u + w), g = at(u + 0.01); if (g?.[2].t === "open") continue; const k = g ? col(g[2].col || "#6d8f9a") : sheet, lo = g ? 0.1 : bh, h = u + w * 0.6; f.rect(m.mass, u, h, lo, T, 0.03, k, S.ton); m.mass.quad(f.p(h, lo, 0.03), f.p(v, lo, 0), f.p(v, T, 0), f.p(h, T, 0.03), mul(k, 0.8), S.ton); }
  { let u = 0; for (const [a, b] of gates.filter((g) => g[2].t === "open").sort((p, t) => p[0] - t[0]).concat([[W, W]])) { if (a - u > 0.05) m.mass.quad(f.p(a, -0.3, -0.05), f.p(u, -0.3, -0.05), f.p(u, T, -0.05), f.p(a, T, -0.05), mul(sheet, 0.7), S.ton); if (b > a) f.room(m.mass, a, b, 0.02, T, -9, 0, col("#3a3c3a"), col("#5a5852"), S.ton); u = b; } }
  f.box(m.mass, 0, W, T - (q.cap ?? 0.02), T + 0.12, -0.08, 0.1, cap, S.metal);
  for (let u = 0; u < W - 2.6; u += 2.6) { smear(f, x, "drip", u, u + 2.6, T - 0.6 - x.r() * 1.6, T, 0.03); if (x.r() < 0.6 && !at(u) && !at(u + 2)) smear(f, x, "tag", u + 0.3, u + 1.9 + x.r() * 0.6, bh + 0.1, bh + 1.4, 0.034); }
  smear(f, x, "damp", 0, W, -0.05, bh + 0.7, 0.062);
  const base = [c.base || "#b8b2a6"].flat().map(col); let k = 0; // (a list: slanting stripes)
  if (base.length < 2) f.box(m.mass, 0, W, -0.3, bh, -0.05, 0.06, base[0], S.plaster, "b");
  else for (let u = 0; u < W; u += 0.4) { if (at(u)) continue; const v = Math.min(W, u + 0.4), e = 0.18; m.mass.quad(f.p(u, -0.1, 0.05), f.p(v, -0.1, 0.05), f.p(Math.min(W, v + e), bh, 0.05), f.p(Math.min(W, u + e), bh, 0.05), base[k++ % base.length], S.plaster); }
  for (let u = 0; u <= W; u += q.pillars || 3) if (!at(u)) f.box(m.mass, u, Math.min(W, u + 0.1), -0.3, T, 0, 0.12, mul(cap, 0.7), S.metal);
  if (q.truss) { const t = q.truss, c2 = col(t.col || c.trim || "#2a4f9c"), P = t.posts.map(x.U).sort((i, j) => i - j), [a, b] = [P[0], P[P.length - 1]]; for (const u of P) f.box(m.mass, u - 0.12, u + 0.12, -0.3, t.y1, -0.1, 0.14, c2, S.metal); for (const y of [t.y0, t.y1 - 0.12]) f.box(m.mass, a, b, y, y + 0.12, -0.06, 0.1, c2, S.metal); for (let u = a, k = 0; u < b - 0.6; u += 0.8, k++) { const [y, z] = k & 1 ? [t.y1 - 0.1, t.y0 + 0.1] : [t.y0 + 0.1, t.y1 - 0.1]; m.fine.quad(f.p(u, y, 0.02), f.p(u + 0.07, y, 0.02), f.p(u + 0.87, z, 0.02), f.p(u + 0.8, z, 0.02), c2, S.metal, null, [f.n[0], f.n[1], 0]); } if (t.board) { const [a0, a1, y0, y1, bg, ink] = t.board, [p, v] = [x.U(a0), x.U(a1)].sort((i, j) => i - j); board(f, m, x.boards, p, v, y0, y1, 0.16, { text: "BÃI GIỮ XE", bg, ink, seed: 1, ...(t.board[6] && says({ ink, ...t.board[6] })) }); } }
  else for (const [a, b] of gates.filter((g) => !g[2].h)) { for (const u of [a, b - 0.16]) f.box(m.mass, u, u + 0.16, -0.3, T + 0.9, -0.1, 0.14, cap, S.metal); f.box(m.mass, a, b, T + 0.72, T + 0.9, -0.06, 0.1, cap, S.metal); for (let u = a; u < b - 0.5; u += 0.9) m.fine.quad(f.p(u, T + 0.3, 0), f.p(u + 0.06, T + 0.3, 0), f.p(u + 0.5, T + 0.72, 0), f.p(u + 0.44, T + 0.72, 0), cap, S.metal); f.box(m.mass, a, b, T + 0.25, T + 0.33, -0.05, 0.05, cap, S.metal); }
}
/** A hoarding: printed pictures over a printed foot, in panels. */
function hoarding(f, x) {
  const { q, W, m, boards } = x, T = topOf(q), bh = q.base_h ?? 0.9, n = Math.max(1, Math.round(W / 6)), c = q.col || {};
  const P = q.panels ? q.panels.map(([a0, a1, c1]) => [...[x.U(a0), x.U(a1)].sort((i, j) => i - j), c1]) : Array.from({ length: n }, (_, i) => [(W * i) / n, (W * (i + 1)) / n]);
  if (q.skirt) f.rect(m.mass, 0, W, -0.05, q.skirt, 0.06, col(c.skirt || "#22201f"), S.plaster);
  for (const [i, [a, b, bg]] of P.entries()) { const say = q.panel_text?.[i]; board(f, m, boards, a, b, bh, T, 0.02, say ? { ...says(say), bg } : { picture: 1 + (i % 3), seed: i, bg }); board(f, m, boards, a, b, -0.05, bh, 0.05, { picture: "brick", bg: c.base }); }
  f.box(m.mass, 0, W, -0.3, T, -0.12, 0.01, col(c.wall || "#b8b4aa"), S.metal, "f"); f.box(m.mass, 0, W, T, T + 0.08, -0.14, 0.06, col(c.trim || "#8f9295"), S.metal);
}
