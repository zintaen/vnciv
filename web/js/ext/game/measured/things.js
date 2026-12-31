// What stands in a measured street, at its measured places: trees, lamps, signs, parked motorbikes, tables, bins, boxes,
// verge plants. Kit models where the kit has them, else small shapes drawn here.
import { Mesh3, col, mul } from "./mesh.js";
import { SIDES, sgn, lin } from "./frame.js";
import { Face, FONTS } from "./fronts.js";
import { yard } from "./parts.js";
import { lines } from "./form.js";
import { rng } from "../logic.js";
import { cell } from "./art.js";
import { signInfo } from "../../../core/roads.js";
import { ROAD, noted } from "../../../core/signs.js";

const GREY = col("#9a9fa0"), IRON = "#3b3c3e";

/** → {trees [{x, y, z: the ground, sp, h}] (trees.js), lamps [x, y, heading, side] (systems/lamps.js), signs (world/signs.js spots: those
 *  without a measured height),
 *  props [kit name, x, y, height, yaw, scale, paint] (systems/kit.js), solids [x, y, r], mesh, plants,
 *  glow (the light the lamps throw on the ground, black by day),
 *  plates (uv: art.js signAtlas, through boards), grime (uv: art.js decals), lit: Mesh3}. */
export function things(st, base, boards = []) {
  const { f, doc, KW } = st, r = rng(4242), mesh = new Mesh3(), plants = new Mesh3(), plates = new Mesh3(), nos = new Mesh3(), glow = new Mesh3(), grime = new Mesh3(), lit = new Mesh3(), heads = [], out = { trees: [], lamps: [], signs: [], law: [], props: [], solids: [], loose: [], rooted: [], mesh, plants, plates, nos, glow, grime, lit, heads };
  const rooted = (id, x, y, r, name, more) => out.rooted.some((q) => q.id === id && Math.hypot(q.x - x, q.y - y) < 0.3) || out.rooted.push({ id, x, y, r, name, ...more }); // (posts a hard blow bends or fells: rooted.js; several plates on one post are one)
  const marks = new Map(), mark = (k, a) => { const id = `${k}@${a}`, n = marks.get(id) || 0; marks.set(id, n + 1); return n ? `${id}/${n}` : id; }; // (what stands at the same mark, across the street or on the same post, is a run of its own)
  const side = (o, a) => (o > st.mid(a) ? "left" : "right"), at = (a, o) => { const [x, y] = f.at(a, o); return [x, y, base(x, y) + st.height(a, o)]; };
  const heading = (a) => { const [x, y] = f.dir(a); return Math.atan2(y, x); };
  /** A face at (a, o) that looks at the road, for the shapes drawn here. */
  const face = (a, o) => { const s = sgn(side(o, a)), [dx, dy] = f.dir(a); return new Face(at(a, o), [dx * s, dy * s], [dy * s, -dx * s]); };
  /** The kit's yaw (its front, +z) towards the road; turn: more, anticlockwise. */
  const yaw = (a, o, turn = 0) => { const s = sgn(side(o, a)), [dx, dy] = f.dir(a); return Math.atan2(dy * s, dx * s) + turn; };
  /** A face at (a, o) that looks to the compass bearing deg. */
  const facing = (a, o, deg) => { const n = [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)]; return new Face(at(a, o), [-n[1], n[0]], n); };
  /** A round post r0 → r1 thick from y0 to y1, at (u, d) of a face; cap: its flat top. */
  const tube = (F, r0, r1, y0, y1, c, k = 9, { n = 8, u = 0, d = 0, cap = false } = {}) => { const P = (i, R, y) => F.p(u + Math.cos((i * 6.28319) / n) * R, y, d - Math.sin((i * 6.28319) / n) * R); for (let i = 0; i < n; i++) { mesh.quad(P(i + 1, r0, y0), P(i, r0, y0), P(i, r1, y1), P(i + 1, r1, y1), c, k); if (cap) mesh.quad(P(i + 1, r1, y1), P(i, r1, y1), F.p(u, y1, d), F.p(u, y1, d), c, k, null, [0, 0, 1]); } };
  /** A round flat spot R wide at height y, d out of a face. */
  const eye = (F, R, y, d, c) => { for (let i = 0; i < 12; i++) mesh.quad(F.p(0, y, d), F.p(Math.cos(i * 0.5236) * R, y + Math.sin(i * 0.5236) * R, d), F.p(Math.cos((i + 1) * 0.5236) * R, y + Math.sin((i + 1) * 0.5236) * R, d), F.p(0, y, d), c, 0, null, [F.n[0], F.n[1], 0]); };
  /** A plate drawn into the signs' atlas, its middle at height y, its grey back behind it (two: lettered on both sides). */
  const plate = (F, w, h, y, d, spec, two) => {
    boards.push({ ...spec, w, h, fine: 2.4, mesh: plates, at: plates.count, f: F, u0: -w / 2, y0: y - h / 2, d }); F.rect(plates, -w / 2, w / 2, y - h / 2, y + h / 2, d, [1, 1, 1], 0, [0, 0, 1, 1]);
    const B = new Face(F.p(0, 0, d - 0.006), [-F.e[0], -F.e[1]], [-F.n[0], -F.n[1]]);
    if (two) { boards.push({ ...spec, w, h, fine: 2.4, mesh: plates, at: plates.count, f: B, u0: -w / 2, y0: y - h / 2, d: 0 }); B.rect(plates, -w / 2, w / 2, y - h / 2, y + h / 2, 0, [1, 1, 1], 0, [0, 0, 1, 1]); }
    else if (/^P|R\.[34]0/.test(spec.code)) for (let i = 0, n = 16; i < n; i++) { const q = (j) => B.p((Math.cos((j * 6.28319) / n) * w) / 2, y + (Math.sin((j * 6.28319) / n) * h) / 2); mesh.quad(B.p(0, y), q(i), q(i + 1), B.p(0, y), GREY, 9, null, [B.n[0], B.n[1], 0]); }
    else B.rect(mesh, -w / 2, w / 2, y - h / 2, y + h / 2, 0, GREY, 9);
  };
  (doc.trees || (doc.tree_pits || []).map(([a, o]) => ({ a, o }))).forEach((t) => { const id = mark("tree", t.a); for (const m of [mesh, nos]) m.tag(id);
    const [x, y, z] = at(t.a, t.o), F = face(t.a, t.o), [mx, my] = at(t.a, st.mid(t.a)), over = (t.h || 9) > 7 && (t.h || 9) < 16 && Math.abs(t.o - st.mid(t.a)) < 7, k = 0.08 / (Math.hypot(mx - x, my - y) || 1); out.trees.push({ id, x, y, z, sp: t.sp || "dipterocarp", h: t.h || 9, r: t.r && t.r * (over ? 1.15 : 1), base: t.base && t.base / (t.h || 9), lean: over && [(mx - x) * k, (my - y) * k] }); out.solids.push([x, y, (t.d || 0.4) / 2 + 0.1]);
    if (t.no) { const d = Math.max((t.d || 0.25) / 2, 0.017 * (t.h || 9)) + 0.012; boards.push({ bare: true, art: [{ text: String(t.no), x: 0.5, y: 0.5, h: 0.8, w: 0.9, col: "#e9e6da" }], w: 0.2, h: 0.17, fine: 3, mesh: nos, at: nos.count }); F.rect(nos, -0.1, 0.1, 1.42, 1.59, d, [1, 1, 1], 0, [0, 0, 1, 1]); } // (its number, painted on the bark towards the road)
    if (t.staked) for (let k = 0; k < 3; k++) { const a = k * 2.094, P = (R, h, e) => F.p(Math.cos(a) * R + e * Math.sin(a), h, Math.sin(a) * R - e * Math.cos(a)); for (const e of [1, -1]) mesh.quad(P(0.45, 0, -0.02 * e), P(0.45, 0, 0.02 * e), P(0.06, 1.7, 0.02 * e), P(0.06, 1.7, -0.02 * e), col("#a58c62"), 6); } // (that it is staked was read; three stakes: INVENTED)
    if (t.pot) { F.box(mesh, -0.4, 0.4, 0, 0.55, -0.4, 0.4, col("#8f8b82"), 5, "b"); }
  });
  for (const l of doc.lamps || []) { const id = mark("lamp", l.a); for (const m of [mesh, lit]) m.tag(id);
    if (st.root && (l.kind || "street") === "street") { // (a tapered steel mast, its arm curving out over the road, a flat head of LEDs; in the scene square: systems/lamps.js)
      const F = face(l.a, l.o), H = l.h || 9, arm = l.arm ?? 1.9, [x, y] = f.at(l.a, l.o), c = col(l.col || "#8f9596"), h = H - 0.9; out.solids.push([x, y, 0.2]); rooted(id, x, y, 0.1, "lamp"); F.box(mesh, -0.18, 0.18, 0, 0.03, -0.18, 0.18, mul(c, 0.7), 9); tube(F, 0.1, 0.05, 0, h, c); F.box(mesh, -0.06, 0.06, 0.6, 1.0, 0.08, 0.1, mul(c, 0.7), 9);
      const B = Array.from({ length: 7 }, (_, i) => { const t = i / 6; return [h + 0.85 * Math.sin((t * Math.PI) / 2), arm * t ** 1.6]; });
      for (const A of l.n === 2 ? [F, new Face(F.p(0, 0, 0), F.e.map((v) => -v), F.n.map((v) => -v))] : [F]) { // (n 2: one over each roadway)
        for (let i = 0; i < 6; i++) { const [y0, d0] = B[i], [y1, d1] = B[i + 1]; for (const e of [-0.03, 0.03]) mesh.quad(...(e > 0 ? [A.p(e, y0 - 0.03, d0), A.p(e, y1 - 0.03, d1), A.p(e, y1 + 0.03, d1), A.p(e, y0 + 0.03, d0)] : [A.p(e, y1 - 0.03, d1), A.p(e, y0 - 0.03, d0), A.p(e, y0 + 0.03, d0), A.p(e, y1 + 0.03, d1)]), c, 9); for (const [k, q] of [[0.03, 1], [-0.03, -1]]) mesh.quad(A.p(-0.03 * q, y0 + k, d0), A.p(0.03 * q, y0 + k, d0), A.p(0.03 * q, y1 + k, d1), A.p(-0.03 * q, y1 + k, d1), c, 9); }
        A.box(mesh, -0.14, 0.14, H - 0.1, H, arm - 0.1, arm + 0.55, mul(c, 0.8), 9); const q = [A.p(0.11, H - 0.105, arm), A.p(-0.11, H - 0.105, arm), A.p(-0.11, H - 0.105, arm + 0.5), A.p(0.11, H - 0.105, arm + 0.5)]; for (const Q of [q, [...q].reverse()]) lit.quad(...Q, col("#ffe9c4"), 0, null, [0, 0, -1]);
      }
      const s = l.o > st.mid(l.a) ? -1 : 1; for (const k of l.n === 2 ? [1, -1] : [1]) heads.push([l.a, l.o + k * s * (arm + 0.25), H]); continue;
    }
    const [x, y] = f.at(l.a, l.o), h = l.h || 5, c = col(l.col || "#dfe2e0"), kind = l.kind || "street"; out.solids.push([x, y, 0.2]);
    { const v = l.along || [0, l.o > st.mid(l.a) ? -1 : 1], e = l.arm ?? 0.8; heads.push([l.a + v[0] * e, l.o + v[1] * e, Math.min(h, 9)]); }
    if (kind === "street") { const v = l.along, [dx, dy] = f.dir(l.a); out.lamps.push([x, y, v ? Math.atan2(-(dx * v[0] - dy * v[1]), dy * v[0] + dx * v[1]) : heading(l.a), v ? 1 : l.o > st.mid(l.a) ? -1 : 1, l.h ? l.h / 7.3 : 1]); continue; } // (the kit's lamp, its head at 7.3 m)
    const F = face(l.a, l.o), arm = l.arm ?? 0.8, low = l.foot_h || 1.3; rooted(id, x, y, 0.1, "lamp");
    if (kind === "mast") { tube(F, 0.16, 0.09, 0, h, c); for (const e of [-1, 1]) { F.box(mesh, -0.7, 0.7, h - 0.5 - (e > 0 ? 0 : 0.8), h - 0.42 - (e > 0 ? 0 : 0.8), e * 0.12 - 0.04, e * 0.12 + 0.04, c); for (const u of [-0.5, 0.15]) F.box(mesh, u, u + 0.35, h - 0.45 - (e > 0 ? 0 : 0.8), h - 0.1 - (e > 0 ? 0 : 0.8), e * 0.16 - 0.08, e * 0.16 + 0.08, mul(c, 0.5), 9); } continue; }
    if (kind === "disc") { tube(F, 0.07, 0.05, 0, h - 0.12, c); tube(F, 0.12, 0.42, h - 0.14, h - 0.06, c, 9, { n: 14 }); tube(F, 0.42, 0.3, h - 0.06, h, c, 9, { n: 14, cap: true }); continue; }
    tube(F, 0.07, 0.065, 0, low, col(l.foot || "#2f7a4c")); tube(F, 0.055, 0.045, low, h, c); // (a post with a flat head on one side)
    F.box(mesh, -0.09, 0.09, h - 0.04, h + 0.03, Math.min(-0.08, arm), Math.max(0.08, arm), c, 9);
  }
  lit.tag(""); // (what comes after belongs to no lamp)
  // their light on road and footpath, summed at the corners of a grid: 1 under a lamp, quickly less beside it: a pool under each, dark between
  const E = (a, o) => { let e = 0; for (const [p, q, h] of heads) { const c = (h * h) / (h * h + (a - p) ** 2 + (o - q) ** 2); e += c ** 3; } return Math.min(1.3, e) * Math.min(1, Math.min(a - st.a0, st.a1 - a) / 6); };
  if (heads.length) {
    const across = (a) => { const [l, r] = SIDES.map((s) => { const k = lin(st.kerb[s], a), g = sgn(s), d = Math.max(KW, (lin(st.edge[s], a) - k) * g); return [d, KW + (d - KW) * 0.6, KW + (d - KW) * 0.25, KW, 0.01, -0.01].map((t) => k + g * t); }), m = (l[5] + r[5]) / 2; return [...l, (l[5] + m) / 2, m, (r[5] + m) / 2, ...r.reverse()]; };
    const row = (a) => across(a).map((o) => { const p = at(a, o), e = E(a, o) * 0.075; return [[p[0], p[1], p[2] + 0.02], [e, e * 0.7, e * 0.38]]; });
    for (let a = st.a0, p = row(a); a < st.a1; a += 2) { const n = row(Math.min(a + 2, st.a1)); for (let i = 0; i + 1 < p.length; i++) glow.quad(p[i + 1][0], n[i + 1][0], n[i][0], p[i][0], [p[i + 1][1], n[i + 1][1], n[i][1], p[i][1]], 0, null, [0, 0, 1]); p = n; }
  }
  for (const s of doc.signs || []) { const id = mark("signpost", s.a); for (const m of [mesh, plates]) m.tag(id);
    if (!s.code) continue;
    const [x, y] = f.at(s.a, s.o), [dx, dy] = f.dir(s.a), k = (s.face ?? 1) > 0 ? 1 : -1; // (read by who drives along k: it looks back at them)
    if (s.y != null) { // (measured with its height: post and plate as they are)
      const deg = s.deg ?? (Math.atan2(-dx * k, -dy * k) * 180) / Math.PI, F = facing(s.a, s.o, deg), d = s.d, on = out.law.find((q) => q.x === x && q.y === y && q.deg === deg), word = [s.code, s.text ?? null];
      if (on) on.codes.push(word); else out.law.push({ x, y, deg, yaw: Math.PI - (deg * Math.PI) / 180, codes: [word] }); // (what the traffic reads: core/law.js; the plates of one post together, for the hours below)
      if (s.pole) { tube(F, 0.04, 0.04, 0, s.pole, col("#a3a8a8"), 9, { cap: true }); out.solids.push([x, y, 0.12]); rooted(id, x, y, 0.06, "sign"); }
      plate(F, d || s.w || 0.6, d || s.h || 0.3, s.y, s.on === "lamp" ? 0.1 : 0.055, s.art ? { art: s.art, bare: s.bare, bg: s.col } : { code: s.code, text: s.text || "", bg: s.code === "text" ? s.col : null, ink: s.ink }, s.back); continue;
    }
    const i = signInfo(s.code), codes = [[noted({ ...s, code: i.code })?.[0] || i.code, i.value ?? s.text ?? null]];
    out.signs.push({ kind: "sign", codes, code: codes[0][0], road: ROAD.town, x, y, yaw: Math.atan2(-dx * k, dy * k), measured: true }); out.solids.push([x, y, 0.15]);
  }
  for (const l of doc.lights || []) { const id = mark("signal", l.a); mesh.tag(id); // traffic lights: a post, a head with its lamps, smaller heads under it
    const F = facing(l.a, l.o, l.deg ?? (Math.atan2(...f.dir(l.a).map((v) => (l.o > st.mid(l.a) ? v : -v))) * 180) / Math.PI), [x, y] = F.O, c = col(l.col || "#8d9396"), man = l.t === "pedestrian"; out.solids.push([x, y, 0.15]); rooted(id, x, y, 0.06, "signal");
    tube(F, 0.06, 0.055, 0, l.h || 3, c, 9, { cap: true }); if (l.lamp) tube(F, 0.03, 0.03, (l.h || 3) - 0.1, l.lamp, c);
    [l.y ?? 2.6, ...(l.lower || [])].forEach((m, i) => { const L = man ? ["#c8322a", "#2f8a4c"] : ["#c8322a", "#8a6a1c", "#1f5a34"], R = i ? 0.06 : 0.12, H = R * 1.25; F.box(mesh, -H, H, m - L.length * H, m + L.length * H, 0.05, 0.17, col("#222426"), 9); L.forEach((v, j) => eye(F, R * 0.85, m + (L.length / 2 - j - 0.5) * 2 * H, 0.175, col(v))); });
  }
  const HELD = { bin: 0.35, planter: 0.35, board: 0.3, aboard: 0.3 }; // what one can push over (loose.js): the ground it holds (m)
  for (const t of doc.furniture || []) { for (const m of [mesh, grime, plates]) m.tag(`${t.t}@${t.a}`);
    if (t.t === "parasol" && t.text) { const b = { bare: true, art: [{ text: t.text, x: 0.5, y: 0.5, h: 0.8, w: 0.92, col: t.ink || "#3a3a3a", font: `bold|${FONTS[t.font] || FONTS.sans}` }], w: 0.8, h: 0.3, fine: 2, mesh: new Mesh3(), at: 0 }; boards.push(b); (st.names ||= new Map()).set(t, b); } // (its name, drawn with it: semi.js)
    if (["motorbikes", "cars", "chairs", "parasol"].includes(t.t)) continue; // (semi.js, life.js: they come and go)
    if (t.t === "billboard") { // (a screen or a board from one point to another, on its pillar)
      const A = at(t.a, t.o), B = at(t.a1, t.o1), w = Math.hypot(B[0] - A[0], B[1] - A[1]), e = [(B[0] - A[0]) / w, (B[1] - A[1]) / w], G = new Face(A, e, [e[1], -e[0]]), d = (t.dp || 0.4) / 2, c = col(t.col || "#1c2a33"), q = t.pillar;
      G.box(mesh, 0, w, t.y0, t.y1, -d, d, c, 9); const R = new Face(B, [-e[0], -e[1]], [-e[1], e[0]]); R.rect(mesh, 0, w, t.y0, t.y1, d, c, 9); for (const Q of [G, R]) for (const y of [t.y0, t.y1 - 0.2]) Q.box(mesh, 0, w, y, y + 0.2, d, d + 0.06, mul(c, 1.8), 9);
      if (q) { const P = at(q.a, q.o), h = q.w / 2; new Face(P, e, [e[1], -e[0]]).box(mesh, -h, h, -0.1, t.y0, -(q.dp || q.w) / 2, (q.dp || q.w) / 2, col(q.col || "#3a4148"), 9, "b"); out.solids.push([P[0], P[1], h]); }
      continue;
    }
    const n = t.a1 != null ? Math.max(1, Math.round(Math.abs(t.a1 - t.a) / (STEP[t.t] || 1.5))) : 1;
    for (let i = 0; i < n; i++) { if (n > 1) mesh.tag(`${t.t}@${t.a}/${i}`); // (each of a row is a thing of its own)
      const a = t.a1 != null ? t.a + ((t.a1 - t.a) * (i + 0.5)) / n : t.a, o = t.o1 != null ? t.o + ((t.o1 - t.o) * (i + 0.5)) / n : t.o, [x, y, h] = at(a, o), j = (r() - 0.5) * 0.2, F = face(a, o);
      const prop = (name, dx = 0, turn = 0, k = 1, paint = null) => out.props.push([name, x + F.e[0] * dx, y + F.e[1] * dx, h, yaw(a, o, turn), k, paint && col(paint)]);
      const box = (w, H, d, k, s = 9) => { F.box(mesh, -w / 2, w / 2, 0, H, -d / 2, d / 2, col(t.col || k), s, "b"); F.box(mesh, -w / 2 - 0.02, w / 2 + 0.02, H - 0.04, H, -d / 2 - 0.02, d / 2 + 0.02, mul(col(t.col || k), 0.8), s); };
      let R = 0.3;
      let kit = null, fast = false;
      if (t.t === "planter" && st.root && t.h > 1.6) { const w = (t.w || 0.6) * 0.35; F.box(mesh, -w, w, 0, 0.5, -w, w, col(t.col || "#8f8b82"), 5, "b"); out.trees.push({ x, y, z: h + 0.4, sp: "bush", h: t.h - 0.4, r: (t.w || 0.6) * 0.6 }); fast = true; R = 0.35; } // (a shrub in a pot)
      else if (t.t === "planter") { prop(r() < 0.5 ? "pot_plant" : "pot_tall", 0, r() * 6, (t.h || 1.1) / 1.4); kit = out.props.at(-1); }
      else if (t.t === "aboard") { // (two leaves that lean on each other, lettered on both)
        const w = (t.w || 0.5) / 2, H = t.h || 0.9; for (const G of [F, new Face(F.O, F.e.map((v) => -v), F.n.map((v) => -v))]) {
          const L = Object.assign(Object.create(G), { p: (u, y, d = 0) => G.p(u, y, d + 0.02 + 0.22 * (1 - y / H)) }); L.rect(mesh, -w, w, 0.03, H, 0, col(t.col || "#dfe4e0"), 9); L.rect(mesh, w, -w, 0.03, H, -0.015, col("#5a4a3a"), 9);
          if (t.text) { boards.push({ code: "board", text: t.text, bg: t.col, ink: t.ink, w: 2 * w - 0.06, h: H - 0.2, fine: 2.4, mesh: plates, at: plates.count }); L.rect(plates, -w + 0.03, w - 0.03, 0.15, H - 0.05, 0.006, [1, 1, 1], 0, [0, 0, 1, 1]); } }
      }
      else if (t.t === "bollard") { const c = col(t.col || "#8f9295"), H = t.h || 0.8; R = (t.w || 0.16) / 2; if (t.shape === "round") { tube(F, R, R, 0, H - 0.16, c, 5, { n: 12 }); tube(F, R * 0.86, R * 0.86, H - 0.16, H - 0.12, mul(c, 0.6), 5, { n: 12 }); tube(F, R, R * 0.96, H - 0.12, H, c, 5, { n: 12, cap: true }); } else box(2 * R, H, 2 * R, "#8f9295", 5); }
      else if (t.t === "bin") { // (tubs with a domed lid, one or two on a post)
        const n = t.n || 1, w = (t.w || 0.5) / n, H = t.h || 0.95, c = col(t.col || "#c4512c"); if (n > 1) tube(F, 0.03, 0.03, 0, H * 0.9, col(IRON)); R = 0.35;
        for (let k = 0; k < n; k++) { const u = (k - (n - 1) / 2) * (w + 0.02), hw = w * 0.42; for (const [y0, y1, a, b] of [[0.28, H * 0.74, 0.8, 1], [H * 0.74, H * 0.79, 1.08, 1.08], [H * 0.79, H, 1, 0.6]]) { const Q = (e, v, i) => F.p(u + e * hw * (i ? b : a), v, 0), P = (sx, sz, i) => F.p(u + sx * hw * (i ? b : a), i ? y1 : y0, sz * hw * (i ? b : a)); [[-1, 1, 1, 1], [1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1]].forEach(([p, q, v, z]) => mesh.quad(P(p, q, 0), P(v, z, 0), P(v, z, 1), P(p, q, 1), mul(c, 0.9 + 0.2 * r()), 0)); if (y1 === H) mesh.quad(P(-1, 1, 1), P(1, 1, 1), P(1, -1, 1), P(-1, -1, 1), c, 0); } F.rect(mesh, u - hw * 0.6, u + hw * 0.6, H * 0.82, H * 0.93, hw * 0.92, [0.01, 0.01, 0.01]); }
      }
      else if (t.t === "transformer" && !t.z0) { // (the power company's: a concrete column, a stepped platform, a ribbed box on it)
        const w = (t.w || 1) / 2, H = t.h || 5, [pw, py] = t.plat || [1.9, 3], p = pw / 2, c = col(t.col || "#6f7678"), k = mul(c, 0.8); R = w;
        F.box(mesh, -w, w, 0, py - 0.3, -w, w, k, 5, "tb"); F.box(mesh, -w * 0.75 - p * 0.25, w * 0.75 + p * 0.25, py - 0.45, py - 0.2, -w * 0.75 - p * 0.25, w * 0.75 + p * 0.25, c, 5); F.box(mesh, -p, p, py - 0.2, py + 0.12, -p, p, c, 5); F.box(mesh, -p * 0.85, p * 0.85, py + 0.12, py + 0.24, -p * 0.85, p * 0.85, c, 5);
        F.box(mesh, -p * 0.6, p * 0.6, py + 0.24, H - 0.35, -p * 0.6, p * 0.6, mul(c, 0.55), 9); for (let u = -p * 0.55; u < p * 0.55; u += 0.12) for (const e of [-1, 1]) { F.box(mesh, u, u + 0.03, py + 0.35, H - 0.5, e > 0 ? p * 0.6 : -p * 0.72, e > 0 ? p * 0.72 : -p * 0.6, c, 9); F.box(mesh, e > 0 ? p * 0.6 : -p * 0.72, e > 0 ? p * 0.72 : -p * 0.6, py + 0.35, H - 0.5, u, u + 0.03, c, 9); }
        F.box(mesh, -p * 0.8, p * 0.8, H - 0.35, H - 0.12, -p * 0.8, p * 0.8, c, 5); F.box(mesh, -p * 0.55, p * 0.55, H - 0.12, H, -p * 0.55, p * 0.55, k, 5); F.box(mesh, -w * 0.7, w * 0.7, 0.3, 1.9, w, w + 0.03, mul(c, 1.25), 9); // (its door)
      }
      else if (t.t === "lattice") { const w = (t.w || 0.45) / 2, H = t.h || 6, c = col(t.col || "#6b4a36"); R = w; for (const u of [-w, w]) for (const d of [-w, w]) F.box(mesh, u - 0.025, u + 0.025, 0, H, d - 0.025, d + 0.025, c, 9); for (let y = 0.1, k = 0; y < H - 0.5; y += 0.5, k++) for (const d of [-w, w]) for (const e of [1, -1]) { const s = e * (k & 1 ? 1 : -1), P = (u, v) => F.p(u, v, d), Z = (u, v) => F.p(d, v, u); for (const q of [P, Z]) { const A = [q(-w * s, y), q(-w * s, y + 0.04), q(w * s, y + 0.54), q(w * s, y + 0.5)]; mesh.quad(...A, c, 9); mesh.quad(A[3], A[2], A[1], A[0], c, 9); } } }
      else if (t.t === "board") { const w = t.w || 1, z = t.z0 || 0.4, H = t.h || 1.2, B = facing(t.a, t.o, (Math.atan2(...f.dir(t.a).map((v) => -v)) * 180) / Math.PI); R = 0.3; for (const u of st.root ? [-w / 2 - 0.04, w / 2] : [-w / 2 + 0.04, w / 2 - 0.08]) { B.box(mesh, u, u + 0.04, 0, z + H, -0.03, 0.01, col("#8f9295"), 9); B.box(mesh, u, u + 0.04, 0, 0.04, -0.27, 0.25, col("#8f9295"), 9, "K"); } const said = () => { const sum = t.lines.reduce((s, l) => s + l[2], 0), k = Math.min(1, 0.94 / sum), gap = (1 - sum * k) / (t.lines.length + 1); let y = 0; return [t.head && { rect: [0, 0, 1, gap * 1.5 + t.lines[0][2] * k], col: t.head }, ...t.lines.map(([text, c, s]) => ({ text, x: 0.5, y: (y += gap + s * k) - (s * k) / 2, h: s * k, col: c, font: "800|Helvetica, Arial, sans-serif" })), t.frame && { rect: [0, 0, 1, 1], col: t.frame, line: 0.022 }].filter(Boolean); }; // (as read: line by line, its colour and share of the height)
        const says = (text) => ({ code: null, bg: t.col || "#e4e4e0", art: t.lines ? said() : lines(text, w, H).map((l) => ({ text: l.t, x: 0.5, y: 1 - l.y, h: l.size, w: 0.94, col: t.ink || "#b02a26", font: "800|Helvetica, Arial, sans-serif" })) }), at = boards.length; plate(B, w, H, z + H / 2, 0.03, t.lines || / \/ /.test(t.text || "") || t.light || st.root ? says(t.text || "") : { code: "board", text: t.text || "", bg: t.col, ink: t.ink || "#b02a26" }, true); if (t.light) for (const b of boards.slice(at)) b.light = t.light; } // (read along the street, from both ways)
      else if (t.t === "folded") { tube(F, 0.02, 0.02, 0, t.h || 2.4, col("#c9ccce")); tube(F, 0.16, 0.05, (t.h || 2.4) * 0.38, t.h || 2.4, col(t.col || "#a8b8a8"), 27, { cap: true }); }
      else if (t.t === "cart") { // (a stall on two wheels: a box with its words, a glass case on it, over a tall one a roof)
        const w = (t.w || 1.4) / 2, d = (t.dp || 0.7) / 2, H = t.h || 1.3, c = col(t.col || "#b4b8b8"), top = H > 1.6 ? 0.9 : H * 0.62, st2 = col("#c4c8c8"); R = Math.min(w, d + 0.2); F.box(mesh, -w, w, 0.28, top, -d, d, c, 9, "K"); F.box(mesh, -w - 0.03, w + 0.03, top, top + 0.04, -d - 0.03, d + 0.03, st2, 9);
        for (const u of [-w * 0.6, w * 0.6]) for (const e of [-1, 1]) for (let k = 0; k < 10; k++) { const P = (j, r2) => F.p(u + Math.cos(j * 0.6283) * r2, 0.24 + Math.sin(j * 0.6283) * r2, e * (d + 0.01)), g = [P(k, 0.2), P(k + 1, 0.2), P(k + 1, 0.24), P(k, 0.24)]; mesh.quad(...(e > 0 ? g : g.reverse()), col("#232426"), 9); }
        const hi = Math.min(H, 1.45); for (const u of [-w, w - 0.03]) for (const e of [-d, d - 0.03]) F.box(mesh, u, u + 0.03, top, H, e, e + 0.03, st2, 9, "tb"); F.box(mesh, -w, w, hi - 0.03, hi, -d, d, st2, 9); F.box(mesh, -w + 0.05, w - 0.05, top + 0.05, top + 0.2, -d + 0.06, d * 0.6, col("#c79a5a"), 0); if (H > 1.6) F.box(mesh, -w - 0.12, w + 0.12, H, H + 0.05, -d - 0.15, d + 0.15, mul(c, 0.9), 9);
        if (t.text) plate(F, 2 * w - 0.1, top - 0.36, (top + 0.28) / 2, d + 0.012, { bg: t.col, art: lines(t.text, 2 * w - 0.1, top - 0.36).map((l) => ({ text: l.t, x: 0.5, y: 1 - l.y, h: l.size, w: 0.94, col: t.ink || "#a8261e", font: "800|Helvetica, Arial, sans-serif" })) });
      }
      else if (t.t === "cooler") { box(t.w || 1, t.h || 0.8, t.dp || 0.55, "#d8dadc"); const w = (t.w || 1) / 2, d = (t.dp || 0.55) / 2; F.box(mesh, -w, w, (t.h || 0.8) * 0.86, (t.h || 0.8) * 0.88, d, d + 0.008, col("#2b2c2e"), 9); R = w; }
      else if (t.t === "rack") { const w = (t.w || 1) / 2, d = (t.dp || 0.4) / 2, H = t.h || 1.6, c = col(t.col || "#8f9295"); R = w; for (const u of [-w, w - 0.03]) for (const e of [-d, d - 0.03]) F.box(mesh, u, u + 0.03, 0, H, e, e + 0.03, c, 9, "tb"); for (let k = 0; k < 4; k++) { const y = 0.1 + (k * (H - 0.15)) / 4; F.box(mesh, -w, w, y, y + 0.03, -d, d, c, 9); for (let u = -w + 0.12; u < w - 0.08; u += 0.23) { const G = new Face(F.p(u, y + 0.03, 0), F.e, F.n); tube(G, 0.09, 0.09, 0, 0.2, col(["#e8e6df", "#d9d4c4", "#c8342c", "#2f5fa8", "#e0c040"][(r() * 5) | 0]), 9, { cap: true }); } } if (t.text) plate(F, 2 * w, 0.22, H + 0.1, d, { bg: t.col, art: [{ text: t.text, x: 0.5, y: 0.5, h: 0.7, w: 0.9, col: "#f4f0e4", font: "800|Helvetica, Arial, sans-serif" }] }, true); }
      else if (t.t === "ramp") { const w = (t.w || 1) / 2, H = t.h || 0.3, L = Math.max(0.8, H * 2.4), c = col(t.col || "#c0c4c8"); mesh.quad(F.p(-w, 0.01, L), F.p(w, 0.01, L), F.p(w, H, 0), F.p(-w, H, 0), c, 9); for (let k = 1; k < 8; k++) F.box(mesh, -w, w, H * (1 - k / 8), H * (1 - k / 8) + 0.015, (L * k) / 8, (L * k) / 8 + 0.03, mul(c, 0.8), 9); continue; }
      else if (t.t === "transformer" && t.z0) { // (on a platform between two poles)
        const w = (t.w || 1.1) / 2, z = t.z0, H = t.h || 1.2, c = col(t.col || "#5c6266"); F.box(mesh, -w - 0.5, w + 0.5, z - 0.16, z, -0.5, 0.5, col("#8d9396"), 9, "K"); F.box(mesh, -w, w, z, z + H * 0.8, -w * 0.7, w * 0.7, c, 9, "K"); for (let u = -w; u < w - 0.04; u += 0.14) for (const e of [-1, 1]) F.box(mesh, u, u + 0.04, z + 0.1, z + H * 0.7, e > 0 ? w * 0.7 : -w * 0.7 - 0.12, e > 0 ? w * 0.7 + 0.12 : -w * 0.7, mul(c, 1.1), 9, "K"); for (const u of [-w * 0.6, 0, w * 0.6]) { const G = new Face(F.p(u, z + H * 0.8, 0), F.e, F.n); tube(G, 0.06, 0.03, 0, H * 0.35, col("#7a3a2a"), 5, { cap: true }); } R = 0.05;
      }
      else if (t.t === "bush") { out.trees.push({ x, y, z: h, sp: "bush", h: t.h || 1.5, r: (t.w || 1.5) / 2 }); R = 0.4; }
      else if (t.t === "stand") { box(t.w || 0.8, t.h || 1.2, t.dp || 0.6, "#e4e4e2"); R = (t.w || 0.8) / 2; }
      else if (t.t === "bench") { box(t.w || 1.5, 0.45, 0.45, "#8f8b84", 5); R = 0.5; }
      else if (t.t === "hydrant") { box(0.22, 0.7, 0.22, "#b3261e"); R = 0.18; }
      else if (t.t === "pole") { tube(F, (t.w || 0.24) * 0.6, (t.w || 0.24) * 0.4, 0, t.h || 7, col(t.col || "#b3aea4"), 5, { cap: true }); R = 0.15; }
      else { // (a cabinet of the power or the telephone company: a plinth, doors, vents, a lock)
        const w = t.w || 0.8, H = t.h || 1.4, D = (t.dp || 0.4) / 2, n = t.doors || Math.max(1, Math.round(w / 0.55)), low = t.foot?.h || t.plinth || 0.12, c = col(t.col || "#9ea6a2"), dark = mul(c, 0.35); R = Math.min(w, 2 * D + 0.4) / 2;
        F.box(mesh, -w / 2, w / 2, low, H, -D, D, c, 9, "b"); F.box(mesh, -w / 2 - 0.05, w / 2 + 0.05, H - 0.02, H + (t.lid?.h || 0.03), -D - 0.05, D + 0.05, t.lid ? col(t.lid.col) : mul(c, 0.85), 9); F.box(mesh, -w / 2 - 0.03, w / 2 + 0.03, 0, low, -D - 0.03, D + 0.03, col(t.foot?.col || "#7d7970"), 5, "b"); for (let u = R; u < w / 2; u += R) for (const e of [-1, 1]) out.solids.push([x + F.e[0] * e * u, y + F.e[1] * e * u, R, null, `${doc.id}:${x},${y}`]); // (one cabinet, a row of discs)

        for (let k = 0; k < n; k++) { const u = -w / 2 + (k * w) / n, v = u + w / n; F.rect(mesh, u + 0.02, u + 0.028, low + 0.05, H - 0.08, D + 0.003, dark); F.rect(mesh, u + 0.02, v - 0.02, H - 0.09, H - 0.082, D + 0.003, dark); F.rect(mesh, v - 0.09, v - 0.06, H * 0.55, H * 0.55 + 0.12, D + 0.004, dark); for (let z = low + 0.12; z < low + 0.34; z += 0.045) { F.rect(mesh, u + 0.12, v - 0.12, z, z + 0.018, D + 0.003, dark); F.box(mesh, u + 0.12, v - 0.12, z + 0.018, z + 0.03, D, D + 0.018, mul(c, 1.05), 9, "lr"); }
          F.box(mesh, u + 0.05, v - 0.05, low + 0.42, H - 0.14, D, D + 0.012, mul(c, 0.96 + r() * 0.08), 9); F.box(mesh, v - 0.1, v - 0.06, H * 0.55, H * 0.55 + 0.14, D + 0.012, D + 0.04, dark, 9); for (const z of [low + 0.5, H - 0.24]) F.box(mesh, u + 0.012, u + 0.045, z, z + 0.09, D, D + 0.02, dark, 9);
          if (k === 0 && !t.tags) F.rect(mesh, u + w / n / 2 - 0.08, u + w / n / 2 + 0.08, H * 0.7, H * 0.7 + 0.15, D + 0.016, col("#e2b21c")); }
        for (const [k, p0, p1, y0, y1] of [["damp", -w / 2, w / 2, 0, H * 0.45], ["drip", -w / 2, w / 2, H * 0.4, H], ...(!t.tags && r() < 0.7 ? [["tag", -w * 0.42, w * 0.3, H * 0.35, H * 0.7]] : [])]) { const [a0, b0, a1, b1] = cell(k); F.rect(grime, p0, p1, y0, y1, D + 0.022, [1, 1, 1], 0, [a0, b0, a1, b1]); }
        const [g0, h0, g1, h1] = cell("tag"); for (const q of (t.tags || []).flatMap((q) => (q.t === "stickers" ? Array.from({ length: q.n || 4 }, () => ({ t: "sticker", x: 0.08 + r() * 0.84, y: (Array.isArray(q.y) ? q.y[0] : q.y ?? H * 0.5) + (r() - 0.5) * 0.4, w: 0.09 + r() * 0.06, h: 0.05 + r() * 0.05, col: r() < 0.5 ? q.col : "#e8e4d8" })) : [q]))) { const u = (q.x - 0.5) * w, y0 = q.y - q.h / 2, y1 = q.y + q.h / 2, a = Math.max(-w / 2, u - q.w / 2), b = Math.min(w / 2, u + q.w / 2); if (q.t === "graffiti") { if (/white|pale|big/.test(q.shape || "")) F.rect(mesh, a, b, y0, y1, D + 0.024, mul(col(q.col), 0.55)); F.rect(grime, a, b, y0, y1, D + 0.03, [1, 1, 1], 0, [g0, h0, g1, h1]); } else { F.rect(mesh, a, b, y0, y1, D + 0.026, col(q.col || "#dcdcd6")); F.rect(mesh, a + 0.02, b - 0.02, y0 + 0.02, y0 + (y1 - y0) * 0.5, D + 0.029, col(q.col2 || "#e6e4dc")); } }
        for (const e of [-1, 1]) { const E = new Face(F.p((e * w) / 2, 0, 0), [-F.n[0] * e, -F.n[1] * e], [F.e[0] * e, F.e[1] * e]); E.rect(grime, -D, D, 0.1, H, 0.012, [1, 1, 1], 0, cell("drip")); if (r() < 0.75) E.rect(grime, -D * 0.95, D * 0.95, H * 0.3, H * 0.75, 0.016, [1, 1, 1], 0, [g0, h0, g1, h1]); for (let z = H - 0.4; z < H - 0.15; z += 0.05) E.rect(mesh, -D * 0.6, D * 0.6, z, z + 0.02, 0.006, dark); }
      }
      if (HELD[t.t] && !fast && n === 1 && (t.n || 1) === 1) { // (loose.js)
        const e = t.t === "board" ? facing(t.a, t.o, (Math.atan2(...f.dir(t.a).map((v) => -v)) * 180) / Math.PI).e : F.e, w = t.w || 0.5;
        out.loose.push({ kind: t.t, id: `${t.t}@${t.a}`, x, y, z: h, yaw: Math.atan2(e[1], e[0]), w, h: t.t === "board" ? (t.z0 || 0.4) + (t.h || 1.2) : t.h || 0.95, d: t.t === "board" ? 0.52 : t.t === "aboard" ? 0.48 : w, z0: t.z0, r: HELD[t.t], ...(kit && { kit: kit[0], k: kit[5], yaw: kit[4] }) });
      }
      else { out.solids.push([x, y, R, null, `${doc.id}:${x},${y}`]); const id = `${t.t}@${t.a}${n > 1 ? `/${i}` : ""}`; if (["bollard", "hydrant", "pole", "lattice"].includes(t.t)) rooted(id, x, y, R, t.t); else if (!["bush", "planter"].includes(t.t) && !t.z0) rooted(id, x, y, R, t.t === "transformer" ? "concrete transformer" : t.t, { cls: "box", yaw: Math.atan2(F.e[1], F.e[0]), kg: { transformer: 6000, cooler: 80, rack: 60, cart: 90, stand: 60, bench: 90 }[t.t] || Math.max(30, 250 * (t.w || 0.8) * (t.h || 1.4) * (t.dp || 0.4)) }); } // (what is not a post is a box; kg: chosen, a street cabinet by its size)
    }
  }
  for (const [i, y] of (doc.yards || []).entries()) { for (const m of [mesh, grime, plates]) m.tag(`yard@${i}`); yard(y, at, mesh, { lit }, plate, (a, o) => face(a, o), (kind, id, F, [w, h, d], draw) => { mesh.tag(id); draw(); mesh.tag(`yard@${i}`); out.loose.push({ kind, id, x: F.O[0], y: F.O[1], z: F.O[2], yaw: Math.atan2(F.e[1], F.e[0]), w, h, d }); }); } for (const m of [mesh, grime, plates]) m.tag("street");
  // the gate tower over a temple's gate
  for (const q of doc.fronts || []) for (const g of q.gate || []) if (g.t === "gopuram") { const a = (g.a0 + g.a1) / 2, o = lin(st.edge[q.side], a), [x, y, h] = at(a, o - sgn(q.side) * 0.3), k = (g.w || (g.a1 - g.a0) * 1.15) / 6.36; out.props.push(["hindu_gopuram", x, y, h + (g.y ?? 0), yaw(a, o), k, null]); }
  // cables: bundles from point to point [a, o, height], sagging, each a thin cross
  for (const q of doc.cables || []) for (let k = 0; k < (q.n || 1); k++) for (let i = 0; i + 1 < q.line.length; i++) {
    const [A, B] = [q.line[i], q.line[i + 1]].map(([a, o, y]) => { const p = at(a, o); return [p[0], p[1], p[2] + y - k * 0.06]; }), g = (q.sag ?? 0.2) * (0.6 + r() * 0.9), N = g ? 5 : 1, w = (q.d || 0.03) / 2, P = (j, up, sd) => { const t = j / N, L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1; return [A[0] + (B[0] - A[0]) * t - ((B[1] - A[1]) / L) * sd, A[1] + (B[1] - A[1]) * t + ((B[0] - A[0]) / L) * sd, A[2] + (B[2] - A[2]) * t - g * 4 * t * (1 - t) + up]; };
    for (let j = 0; j < N; j++) for (const [u, d] of [[w, 0], [0, w]]) { const Q = [P(j, -u, -d), P(j + 1, -u, -d), P(j + 1, u, d), P(j, u, d)]; plants.quad(...Q, col("#1e1e20")); }
  }
  for (const p of doc.pits || []) if (p.t === "planted") for (const [u, v] of [[-0.3, -0.3], [0.3, 0.3], [-0.3, 0.3], [0.3, -0.3]]) { const [x, y, z] = at(p.a + u * p.l, p.o + v * p.w); out.trees.push({ x, y, z, sp: "bush", h: 0.6 + r() * 0.3, r: Math.min(p.l, p.w) * 0.24 }); }
  // verges: clumps of strap leaves, knee-high
  for (const v of doc.verges || []) {
    const s = sgn(v.side), green = [["#1f3d18", "#3f6a2a"], ["#29491c", "#557f36"]];
    const wide = v.o0 != null && v.o1 != null, lo = wide ? 0.15 : KW + 0.25, hi = wide ? Math.abs(v.o1 - v.o0) - 0.1 : (v.width || 1.1) + KW - 0.1, near = wide && (s > 0 ? Math.min(v.o0, v.o1) : Math.max(v.o0, v.o1)); // (o0, o1: a bed that lies away from the kerb)
    for (let a = v.a0 + 0.2; a < v.a1 - 0.15; a += 0.25) for (let d = lo; d < hi; d += 0.25) {
      const o = (wide ? near : lin(st.kerb[v.side], a)) + s * d; if ((doc.furniture || []).some((t) => t.t === "board" && Math.hypot(t.a - a, t.o - o) < 1.4)) continue; // (trodden down before a board)
      const [x, y, h] = at(a + (r() - 0.5) * 0.15, o + (r() - 0.5) * 0.12), H = (v.h || 0.55) * (0.7 + r() * 0.6), [g0, g1] = green[(r() * 2) | 0].map(col);
      for (let i = 0; i < 7; i++) { // (a blade: three bends, narrowing to its tip)
        const w = r() * 6.283, cx = Math.cos(w), cy = Math.sin(w), l = H * (0.25 + r() * 0.75), t = 0.017 + r() * 0.012, up = H * (0.75 + r() * 0.35), P = (u, z, q) => [x + cx * u - cy * q, y + cy * u + cx * q, h + 0.05 + z], B = [[0, 0, 0.7], [0.22, 0.62, 1], [0.58, 0.95, 0.8], [1, 0.86, 0]];
        for (let k = 0; k < 3; k++) { const [a0, z0, w0] = B[k], [a1, z1, w1] = B[k + 1], c0 = mix(g0, g1, z0), c1 = mix(g0, g1, z1); plants.quad(P(a0 * l, z0 * up, -w0 * t), P(a0 * l, z0 * up, w0 * t), P(a1 * l, z1 * up, w1 * t), P(a1 * l, z1 * up, -w1 * t), [c0, c0, c1, c1], 0, null, [cx * 0.35, cy * 0.35, 0.85]); }
      }
      if (v.flower && r() < 0.6) { const u = (r() - 0.5) * 0.3, q = (r() - 0.5) * 0.3, z = h + H * (0.8 + r() * 0.3), k = 0.03 + r() * 0.02, c = col(v.flower); plants.quad([x + u - k, y + q, z], [x + u, y + q - k, z + 0.01], [x + u + k, y + q, z], [x + u, y + q + k, z - 0.01], [c, c, c, c], 0, null, [0, 0, 1]); }
    }
  }
  return out;
}
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const STEP = { bollard: 1.5, planter: 1 };
