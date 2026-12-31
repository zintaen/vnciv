// Landmarks of a role-play scene (web/data/game/landmarks.json, pipeline/build/game_landmarks.py): tier A places stand
// as kit models (tools/blender/vnkit_lm.py, packs lm-<scene>), tier B (and tier A without a model yet) are shaped here
// from their OpenStreetMap parts (outline, height or levels, roof tags) with a type template; either way the plain OSM
// blocks under them are dropped. Pure geometry (arrays like geom.js, no three.js), so node tests run it.
//
//   const rows = sceneRows(registry, "hcm");
//   const drop = hidden(rows, modelled);          // (building row) → true when a landmark replaces it
//   const g = shapes(rows, ground, modelled);     // {position, color, index} of the parametric ones (flat-shaded)
//   const S = sites(registry);                     // rows outside the scene squares (map: atlas map units), lmdraw.js
//   nightSpec(kitAsset.night)                      // kit.json `night` → {flood, windows, accent}
import { reflectance as hex } from "../../core/util.js";

/** Template look: wall and trim colours, roof colour, default wall height (m, when OSM has none), roof form. */
export const TEMPLATES = {
  pagoda: { wall: "#e9d7a6", trim: "#a3221c", roof: "#8a3c2a", h: 6, roof_shape: "vn" },
  temple: { wall: "#e2c48a", trim: "#a3221c", roof: "#7c4a36", h: 5.5, roof_shape: "vn" },
  dinh: { wall: "#c9a878", trim: "#7a2a1e", roof: "#7c4a36", h: 4.5, roof_shape: "vn" },
  chinese: { wall: "#d8b98a", trim: "#b3261e", roof: "#3f7a4e", h: 6, roof_shape: "vn" },
  citadel: { wall: "#c9a878", trim: "#7a2a1e", roof: "#7c4a36", h: 4.5, roof_shape: "vn" }, // (its temples, đình, pagodas)
  palace: { wall: "#d9c6a0", trim: "#a3221c", roof: "#d9a628", h: 8, roof_shape: "vn" },
  khmer: { wall: "#f0d98a", trim: "#d4a637", roof: "#c8562a", h: 7, roof_shape: "khmer" },
  cham_tower: { wall: "#a8553a", trim: "#8a4430", roof: "#a8553a", h: 14, roof_shape: "cham" },
  // (no roof:shape tag: the type's typical roof, a prior not a guess at detail: a church's pitched nave (no spire unless
  // a tower part is tagged; a tower-like part keeps a flat top), a colonial building's hipped tiles, a market hall's
  // gabled roof, a Cao Đài temple's hipped tiles; a mosque, a Hindu shrine and modern types keep a flat top (a dome
  // only where a part is tagged dome / onion))
  church: { wall: "#e8dfcc", trim: "#c9c1ad", roof: "#7a4636", h: 12, roof_shape: "gabled" },
  caodai: { wall: "#f2e7c4", trim: "#d98aa0", roof: "#a54a2c", h: 9, roof_shape: "hipped" },
  mosque: { wall: "#f1eee6", trim: "#3f8a5a", roof: "#3f8a5a", h: 8, roof_shape: "flat" },
  hindu: { wall: "#efe3c8", trim: "#c24a3a", roof: "#e0b84a", h: 8, roof_shape: "flat" },
  colonial: { wall: "#ecd9a0", trim: "#f4efe2", roof: "#a54a2c", h: 11, roof_shape: "hipped" },
  market: { wall: "#e6d8b4", trim: "#c9b98a", roof: "#8d969b", h: 8, roof_shape: "gabled" },
  tomb: { wall: "#9a958a", trim: "#6f6a60", roof: "#6f6a60", h: 3, roof_shape: "flat" },
  monument: { wall: "#c9c4b8", trim: "#a9a69c", roof: "#a9a69c", h: 4, roof_shape: "flat" },
  flag_tower: { wall: "#9a8f7a", trim: "#6f6a60", roof: "#6f6a60", h: 18, roof_shape: "flat" },
  tower: { wall: "#d9d6cf", trim: "#a9a69c", roof: "#a9a69c", h: 20, roof_shape: "flat" },
  tower_modern: { wall: "#8fa6b6", trim: "#c9d1d6", roof: "#9aa2a8", h: 60, roof_shape: "flat" },
  civic: { wall: "#e4dccb", trim: "#c9c1ad", roof: "#9a958a", h: 10, roof_shape: "flat" },
  bridge: { wall: "#8d969b", trim: "#5d646a", roof: "#8d969b", h: 0, roof_shape: "flat" },
};
/** OSM colour words (building:colour / roof:colour) → paint; the CSS names mappers use, toned for sunlit plaster. */
const OSM_COLOUR = {
  white: "#f2f0ea", ivory: "#f1ecd8", cream: "#efe4c4", beige: "#e3d4b0", wheat: "#e6d3a6", tan: "#c9ad84", khaki: "#cdbf86",
  yellow: "#e8c768", lightyellow: "#f1e5a6", gold: "#d4a637", orange: "#d97a3a", salmon: "#e0907a", pink: "#e3a9a0",
  red: "#a8432c", darkred: "#7e2a1e", maroon: "#6e2a22", brown: "#7c4a36", sienna: "#94533a", chocolate: "#8a4d2a",
  grey: "#9a9a94", gray: "#9a9a94", lightgrey: "#c8c8c2", lightgray: "#c8c8c2", silver: "#b9b9b4", darkgrey: "#6e6e6a",
  darkgray: "#6e6e6a", dimgray: "#5e5e5a", black: "#2a2a2a", green: "#4f7a52", darkgreen: "#2f5a36", olive: "#6f7040",
  teal: "#3a7a78", blue: "#4f6f9a", lightblue: "#a9c4d6", navy: "#2c3c64", purple: "#6a4a7a",
};
/** An OSM colour (#rgb, #rrggbb or a name) → "#rrggbb", else the fallback. */
export function colour(c, fallback) {
  const s = String(c || "").trim().toLowerCase().replace(/[\s_-]/g, "");
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return "#" + [...s.slice(1)].map((d) => d + d).join("");
  return OSM_COLOUR[s] || fallback;
}
const FLAT_TOP = "#a9a49a"; // a flat top with no roof:colour: concrete

/** Tier A and B rows of a scene (registry = landmarks.json). */
export function sceneRows(reg, id) {
  return (reg?.landmarks || []).filter((r) => r.scene === id && (r.tier === "A" || r.tier === "B"));
}

const ringOf = (flat) => { const r = []; for (let i = 0; i + 1 < flat.length; i += 2) r.push([flat[i], flat[i + 1]]); return r; };
const partsOf = (row) => (row.parts || []).map((p) => ({ h: p[0], min: p[1], roof: p[2], rh: p[3], col: p[4], rcol: p[5], ring: ringOf(p.slice(6)) }));
function within(ring, x, y) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/**
 * A test for scene building rows ([h_dm, src, x0, y0, …], game_city.py) that a landmark replaces: the row's vertex mean
 * lies inside one of the landmark's parts (or its own outline when that is a building). Only rows that draw something
 * (a model, or parts to shape) hide what is under them.
 */
export function hidden(rows) {
  const rings = [], pad = []; // pad: a modelled outline also drops blocks hugging it (a porch or frontispiece mapped as its own building)
  for (const r of rows) {
    for (const p of partsOf(r)) { rings.push(p.ring); pad.push(0); }
    if (r.ring && (r.asset || r.parts?.length)) { rings.push(ringOf(r.ring)); pad.push(r.asset ? PAD : 0); } // (the outline too: its parts may not cover every block under it)
  }
  const box = rings.map((g, k) => g.reduce((b, [x, y]) => [Math.min(b[0], x - pad[k]), Math.min(b[1], y - pad[k]), Math.max(b[2], x + pad[k]), Math.max(b[3], y + pad[k])], [Infinity, Infinity, -Infinity, -Infinity]));
  return (b) => {
    let x = 0, y = 0, n = 0;
    for (let i = 2; i + 1 < b.length; i += 2) { x += b[i]; y += b[i + 1]; n++; }
    x /= n; y /= n;
    for (let k = 0; k < rings.length; k++) {
      const q = box[k];
      if (x >= q[0] && x <= q[2] && y >= q[1] && y <= q[3] && (within(rings[k], x, y) || (pad[k] && edgeDist(rings[k], x, y) < pad[k]))) return true;
    }
    return false;
  };
}
const PAD = 3; // m
function edgeDist(ring, x, y) {
  let d = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j], [bx, by] = ring[i], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
    d = Math.min(d, Math.hypot(ax + dx * t - x, ay + dy * t - y));
  }
  return d;
}

// --- a tiny flat-shaded mesh builder (scene frame: three x = east, y up, z = -north) -----------------------------------
function builder() {
  const P = [], C = [], I = [];
  const v = (x, y, z, c) => { P.push(x, y, -z); C.push(c[0], c[1], c[2]); return P.length / 3 - 1; };
  return {
    P, C, I,
    /** a polygon (points [x, y(up), z(north)] in order, either winding: both sides are emitted by the material). */
    poly(pts, col) { const c = hex(col); const o = pts.map((p) => v(p[0], p[1], p[2], c)); for (let i = 1; i + 1 < o.length; i++) I.push(o[0], o[i], o[i + 1]); },
    tris(pts, idx, col) { const c = hex(col); const o = pts.map((p) => v(p[0], p[1], p[2], c)); for (const t of idx) I.push(o[t[0]], o[t[1]], o[t[2]]); },
    out() { return { position: new Float32Array(P), color: new Float32Array(C), index: (P.length / 3 > 65535 ? Uint32Array : Uint16Array).from(I) }; },
  };
}

/** Ear clipping of a simple polygon [[x, y]…] → triangles [[i, j, k]…]. */
export function earcut(r) {
  const n = r.length;
  if (n < 3) return [];
  let a = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  const idx = [...Array(n).keys()];
  if (a < 0) idx.reverse();
  const out = [], cross = (p, q, s) => (q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0]);
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n) {
    let cut = false;
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k + idx.length - 1) % idx.length], i1 = idx[k], i2 = idx[(k + 1) % idx.length];
      const p = r[i0], q = r[i1], s = r[i2];
      if (cross(p, q, s) <= 0) continue;
      let ear = true;
      for (const m of idx) {
        if (m === i0 || m === i1 || m === i2) continue;
        const t = r[m];
        if (cross(p, q, t) >= 0 && cross(q, s, t) >= 0 && cross(s, p, t) >= 0) { ear = false; break; }
      }
      if (!ear) continue;
      out.push([i0, i1, i2]); idx.splice(k, 1); cut = true; break;
    }
    if (!cut) break; // (a self-touching outline: give up on the rest)
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

/** Minimum-area rectangle → {a (bearing of the long side), L, W, cx, cy, fill (polygon area / rectangle area)}. */
export function obb(r) {
  let best = null, area = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) area += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  for (let i = 0; i < r.length; i++) {
    const [x0, y0] = r[(i + r.length - 1) % r.length], [x1, y1] = r[i];
    const a = Math.atan2(x1 - x0, y1 - y0), ca = Math.cos(a), sa = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of r) { const u = x * sa + y * ca, w = x * ca - y * sa; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, w); v1 = Math.max(v1, w); }
    const L = u1 - u0, W = v1 - v0;
    if (!best || L * W < best.LW) {
      const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
      best = { LW: L * W, a: L >= W ? a : a + Math.PI / 2, L: Math.max(L, W), W: Math.min(L, W), cx: uc * sa + vc * ca, cy: uc * ca - vc * sa };
    }
  }
  best.fill = Math.abs(area / 2) / Math.max(1e-6, best.LW);
  return best;
}

// a point of the rectangle frame (u along the long side, w across) → map x, y
const at = (o, u, w) => [o.cx + u * Math.sin(o.a) + w * Math.cos(o.a), o.cy + u * Math.cos(o.a) - w * Math.sin(o.a)];

function walls(B, ring, y0, y1, col) {
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
    B.poly([[x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0]], col);
  }
}
function cap(B, ring, y, col) { B.tris(ring.map(([x, z]) => [x, y, z]), earcut(ring), col); }
function band(B, ring, y, h, out, col) { // a projecting band (cornice / plinth) out metres beyond the walls
  const o = obb(ring), c = [o.cx, o.cy];
  const r2 = ring.map(([x, z]) => { const d = Math.hypot(x - c[0], z - c[1]) || 1; return [x + ((x - c[0]) / d) * out, z + ((z - c[1]) / d) * out]; });
  walls(B, r2, y, y + h, col); cap(B, r2, y + h, col);
}

/** OSM roof:shape values and their spellings → the forms drawn here (others: a flat top). */
const ROOF_ALIAS = { gable: "gabled", hip: "hipped", half_hipped: "half-hipped", halfhipped: "half-hipped", pyramid: "pyramidal", cone: "pyramidal", onion: "dome", round: "gabled", saltbox: "gabled" };
const PITCHED = { gabled: 1, hipped: 1, "half-hipped": 1, gambrel: 1, mansard: 1, skillion: 1, vn: 1, khmer: 1 }, POINTED = { pyramidal: 1, dome: 1 };
export const roofShape = (tag) => { const t = String(tag || "").trim().toLowerCase(); return ROOF_ALIAS[t] || t; };

/** A roof on the part's rectangle (or a flat / pyramidal cap when the outline is far from a rectangle). Ridges run
 * along the long side (OSM's default roof:orientation); a skillion falls across it. */
function roof(B, ring, y, shape, rh, col, T) {
  const o = obb(ring);
  // a form not drawn here, and a pitched roof over an outline far from a rectangle: a flat cap (no invented roof
  // over an irregular hall)
  if (!PITCHED[shape] && !POINTED[shape] || (PITCHED[shape] && o.fill < 0.78)) { cap(B, ring, y, col); return; }
  if (POINTED[shape]) {
    const h = rh || Math.min(o.W * (shape === "dome" ? 0.5 : 0.45), 18), c = [o.cx, o.cy];
    if (shape === "dome") { // a ring of bands closing to a point (a low-poly dome on the outline's centre)
      const r0 = o.W * 0.42, n = 12;
      let prev = null;
      for (let k = 0; k <= 4; k++) {
        const t = (k / 4) * Math.PI / 2, rr = r0 * Math.cos(t), yy = y + h * Math.sin(t);
        const pts = [...Array(n)].map((_, i) => [c[0] + rr * Math.sin((i / n) * 6.283), yy, c[1] + rr * Math.cos((i / n) * 6.283)]);
        if (prev) for (let i = 0; i < n; i++) B.poly([prev[i], prev[(i + 1) % n], pts[(i + 1) % n], pts[i]], col);
        prev = pts;
      }
      cap(B, ring, y, T.wall);
      return;
    }
    for (let i = 0; i < ring.length; i++) { const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length]; B.poly([[x0, y, z0], [x1, y, z1], [c[0], y + h, c[1]]], col); }
    return;
  }
  const L = o.L / 2, W = o.W / 2, e = shape === "vn" || shape === "khmer" ? 0.9 : 0.4; // eaves
  const k0 = { khmer: [0.75, 9], vn: [0.5, 9], gabled: [0.42, 6], gambrel: [0.5, 7], skillion: [0.25, 3], mansard: [0.4, 4] }[shape] || [0.35, 6];
  const h = rh || Math.min(o.W * k0[0], k0[1]); // (a wide hall keeps a plausible roof)
  const P = (u, w, yy) => { const [x, z] = at(o, u, w); return [x, yy, z]; };
  if (shape === "gabled" || shape === "khmer") {
    const tiers = shape === "khmer" ? 2 : 1;
    for (let k = 0; k < tiers; k++) {
      const s = 1 - k * 0.28, LL = L * s + e, WW = W + e, y0 = y + k * h * 0.45, hh = h * (k ? 0.75 : 1);
      B.poly([P(-LL, -WW, y0), P(LL, -WW, y0), P(LL, 0, y0 + hh), P(-LL, 0, y0 + hh)], col);
      B.poly([P(-LL, WW, y0), P(LL, WW, y0), P(LL, 0, y0 + hh), P(-LL, 0, y0 + hh)], col);
      for (const sg of [-1, 1]) B.poly([P(sg * L * s, -W, y0), P(sg * L * s, W, y0), P(sg * L * s, 0, y0 + hh)], T.wall);
      if (shape === "khmer") for (const sg of [-1, 1]) B.poly([P(sg * LL, 0, y0 + hh), P(sg * (LL + 0.3), 0, y0 + hh + 1.6), P(sg * LL, 0.25, y0 + hh)], T.trim); // golden finial blades
    }
    return;
  }
  if (shape === "gambrel") { // two pitches each side: steep below the knee, shallow above
    const kn = 0.55, hk = h * 0.65;
    for (const sg of [-1, 1]) {
      B.poly([P(-L - e, sg * (W + e), y), P(L + e, sg * (W + e), y), P(L + e, sg * W * kn, y + hk), P(-L - e, sg * W * kn, y + hk)], col);
      B.poly([P(-L - e, sg * W * kn, y + hk), P(L + e, sg * W * kn, y + hk), P(L + e, 0, y + h), P(-L - e, 0, y + h)], col);
      B.poly([P(sg * L, -W, y), P(sg * L, -W * kn, y + hk), P(sg * L, 0, y + h), P(sg * L, W * kn, y + hk), P(sg * L, W, y)], T.wall);
    }
    return;
  }
  if (shape === "skillion") { // one slope, high on one long side
    B.poly([P(-L - e, -W - e, y + h), P(L + e, -W - e, y + h), P(L + e, W + e, y), P(-L - e, W + e, y)], col);
    B.poly([P(-L, -W, y), P(L, -W, y), P(L, -W, y + h), P(-L, -W, y + h)], T.wall);
    for (const sg of [-1, 1]) B.poly([P(sg * L, -W, y), P(sg * L, -W, y + h), P(sg * L, W, y)], T.wall);
    return;
  }
  if (shape === "mansard") { // steep slopes all round to a flat top
    const d = W * 0.3, a = [[-L - e, -W - e], [L + e, -W - e], [L + e, W + e], [-L - e, W + e]], b = [[-L + d, -W + d], [L - d, -W + d], [L - d, W - d], [-L + d, W - d]];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; B.poly([P(a[i][0], a[i][1], y), P(a[j][0], a[j][1], y), P(b[j][0], b[j][1], y + h), P(b[i][0], b[i][1], y + h)], col); }
    B.poly(b.map(([u, w]) => P(u, w, y + h)), col);
    return;
  }
  // hipped (half-hipped: shorter hips at the ends), and the Vietnamese curved roof: hipped with up-turned corners, a
  // ridge and end ornaments
  const r = Math.max(0, L - W * (shape === "half-hipped" ? 0.45 : 1)), lift = shape === "vn" ? 0.7 : 0;
  const c = [P(-L - e, -W - e, y + lift), P(L + e, -W - e, y + lift), P(L + e, W + e, y + lift), P(-L - e, W + e, y + lift)];
  const m = [P(-L + W * 0.7, -W - e * 0.6, y), P(L - W * 0.7, -W - e * 0.6, y), P(L - W * 0.7, W + e * 0.6, y), P(-L + W * 0.7, W + e * 0.6, y)];
  const t = [P(-r, 0, y + h), P(r, 0, y + h)];
  if (shape === "vn") { // eave line sags between the lifted corners
    B.poly([c[0], m[0], m[1], c[1], t[1], t[0]], col); B.poly([c[2], m[2], m[3], c[3], t[0], t[1]], col);
  } else { B.poly([c[0], c[1], t[1], t[0]], col); B.poly([c[2], c[3], t[0], t[1]], col); }
  B.poly([c[1], c[2], t[1]], col); B.poly([c[3], c[0], t[0]], col);
  if (shape === "vn") { // ridge beam and its two end ornaments
    const rb = (u0, u1, w, y0, y1, cc) => { B.poly([P(u0, -w, y0), P(u1, -w, y0), P(u1, -w, y1), P(u0, -w, y1)], cc); B.poly([P(u0, w, y0), P(u1, w, y0), P(u1, w, y1), P(u0, w, y1)], cc); B.poly([P(u0, -w, y1), P(u1, -w, y1), P(u1, w, y1), P(u0, w, y1)], cc); };
    rb(-r - 0.3, r + 0.3, 0.25, y + h - 0.1, y + h + 0.45, col);
    for (const s of [-1, 1]) rb(s * r - 0.35, s * r + 0.35, 0.2, y + h, y + h + 1.1, T.trim);
  }
}

/** The row of a modelled place the registry has none for (kit.json "place": Hồ Con Rùa): its model's foot, as high as the model. */
export const placeRow = (name, a) => ({ id: name, asset: name, x: a.place.x, y: a.place.y, parts: [[a.size[1], 0, "flat", 0, "", "", ...a.foot.flatMap(([x, y]) => [x + a.place.x, y + a.place.y])]] });
const HOUSE = new Set(["temple", "pagoda", "khmer", "colonial", "caodai", "church", "mosque"]);
/** The plain block that stands where a modelled landmark goes until its file is in (never bare ground): the outline when that is a building, and the parts, each with a flat top at its
 *  height: OSM's, else the type's (no higher than the lowest part tagged), Wikidata's where the whole is one part.
 *  A building OSM gives no outline: its model's own (kit: the kit.json entry's foot). → a row for shapes(), or null: grounds, bridges, boats, a flagpole's terraces. */
export function standIn(r, kit = null) {
  const P = (r.parts || []).filter((p) => p.length >= 12), T = TEMPLATES[r.template] || TEMPLATES.civic, area = (q) => { let a = 0; for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) a += q[j] * q[i + 1] - q[i] * q[j + 1]; return Math.abs(a / 2); };
  const tagged = P.filter((p) => !p[1] && p[0]).map((p) => p[0]), h = tagged.length ? Math.min(...tagged, T.h) : (P.length < 2 && r.facts?.height_m?.[0]) || T.h;
  const parts = P.map((p) => [p[0] || h, p[1], "flat", 0, p[4], p[5], ...p.slice(6)]);
  if (r.ring?.length >= 6 && r.tags?.building && !P.some((p) => !p[1] && area(p.slice(6)) > 0.8 * area(r.ring))) parts.push([h, 0, "flat", 0, "", "", ...r.ring]);
  if (!parts.length && kit?.foot && (r.tags?.building || HOUSE.has(r.template))) parts.push([h, 0, "flat", 0, "", "", ...kit.foot.flatMap(([x, y]) => [x + r.x, y + r.y])]);
  return parts.length ? { ...r, asset: null, walls: null, lines: null, parts } : null;
}

/** Parametric geometry of the rows not drawn by a kit model (`modelled`: a Set of row ids). */
export function shapes(rows, ground = () => 0, modelled = new Set()) {
  const B = builder();
  for (const row of rows) {
    if (modelled.has(row.id)) continue;
    const T = TEMPLATES[row.template] || TEMPLATES.civic;
    for (const w of row.walls || []) rampart(B, ringOf(w.slice(1)), ground, w[0] === 1);
    if (row.lines && !row.parts?.length) { for (const ln of row.lines) bridge(B, ringOf(ln), ground, row.tags?.["bridge:structure"], T); continue; }
    const one = row.parts?.length === 1 && row.facts?.height_m?.[1] === "Q11573" ? row.facts.height_m[0] : 0; // Wikidata height (m) of a one-part place
    for (const p of partsOf(row)) {
      if (p.ring.length < 3) continue;
      // standing on the lowest ground under the outline (the uphill side sits in the slope, nothing floats)
      let g = Infinity;
      for (const [x, y] of p.ring) g = Math.min(g, ground(x, y));
      const h = p.h || one || T.h, y0 = g + (p.min || 0), y1 = g + h;
      const o = obb(p.ring), tower = h >= 2 * o.W && o.L < 1.6 * o.W; // (a tower-like part: no untagged roof on it)
      const shape = roofShape(p.roof) || (tower && T.roof_shape !== "cham" ? "flat" : T.roof_shape);
      const wall = colour(p.col, T.wall), rc = colour(p.rcol, shape === "flat" && !p.roof ? FLAT_TOP : T.roof);
      if (!p.min) band(B, p.ring, y0, 0.5, 0.07, T.trim); // plinth (not under a part raised on others; as far out as the houses', geom.js: who walks along the wall goes by the wall itself, and at 0.25 m his leg was in it)
      walls(B, p.ring, y0, y1, wall);
      if (h > 6 && T.roof_shape !== "cham") band(B, p.ring, y1 - 0.5, 0.5, 0.3, T.trim); // cornice
      if (T.roof_shape === "cham" && !p.roof) { // tiers of a Cham kalan: two receding storeys and a pointed top
        const o = obb(p.ring);
        let w = o.W, y = y1;
        for (let k = 0; k < 2; k++) { w *= 0.78; const hh = h * 0.22, sq = [[-w / 2, -w / 2], [w / 2, -w / 2], [w / 2, w / 2], [-w / 2, w / 2]].map(([u, v]) => at(o, u, v)); walls(B, sq, y, y + hh, wall); cap(B, sq, y + hh, wall); y += hh; }
        const sq = [[-w / 2, -w / 2], [w / 2, -w / 2], [w / 2, w / 2], [-w / 2, w / 2]].map(([u, v]) => at(o, u, v));
        roof(B, sq, y, "pyramidal", w * 1.1, rc, T);
        continue;
      }
      roof(B, p.ring, y1, shape, p.rh, rc, T);
    }
  }
  return B.out();
}

/** An OSM rampart (barrier=city_wall / historic=citywalls) along its line: an earthen bank (12 m at the foot, 4 m
 * on top, 5 m high, grassed) or, of stone / brick, a 2 m masonry wall 6 m high with a coping. */
function rampart(B, line, ground, masonry) {
  const [b, t, h, side, top] = masonry ? [1, 1, 6, "#8a7f6a", "#6f6a60"] : [6, 2, 5, "#8b7656", "#7f8a5e"];
  for (let i = 0; i + 1 < line.length; i++) {
    const [x0, y0] = line[i], [x1, y1] = line[i + 1], L = Math.hypot(x1 - x0, y1 - y0);
    if (L < 0.5) continue;
    const nx = -(y1 - y0) / L, ny = (x1 - x0) / L, g0 = ground(x0, y0), g1 = ground(x1, y1);
    const P = (x, y, g, w, up) => [x + nx * w, g + up, y + ny * w];
    for (const s of [-1, 1]) B.poly([P(x0, y0, g0, s * b, -0.5), P(x1, y1, g1, s * b, -0.5), P(x1, y1, g1, s * t, h), P(x0, y0, g0, s * t, h)], side);
    B.poly([P(x0, y0, g0, -t, h), P(x1, y1, g1, -t, h), P(x1, y1, g1, t, h), P(x0, y0, g0, t, h)], top);
  }
}

/** A bridge along its line: girders and railings both sides and piers every ~30 m; truss / arch sides by the tag. */
function bridge(B, line, ground, structure, T) {
  const w = 5, dy = 1.2;
  for (let i = 0; i + 1 < line.length; i++) {
    const [x0, y0] = line[i], [x1, y1] = line[i + 1], L = Math.hypot(x1 - x0, y1 - y0);
    if (L < 0.5) continue;
    const nx = -(y1 - y0) / L, ny = (x1 - x0) / L, g0 = ground(x0, y0) + dy, g1 = ground(x1, y1) + dy;
    for (const s of [-1, 1]) {
      const ax = x0 + nx * w * s, ay = y0 + ny * w * s, bx = x1 + nx * w * s, by = y1 + ny * w * s;
      B.poly([[ax, g0 - 1.4, ay], [bx, g1 - 1.4, by], [bx, g1, by], [ax, g0, ay]], T.wall); // girder face
      B.poly([[ax, g0 + 1.0, ay], [bx, g1 + 1.0, by], [bx, g1 + 1.1, by], [ax, g0 + 1.1, ay]], T.trim); // rail
      const n = Math.max(1, Math.round(L / 8));
      for (let k = 0; k < n; k++) {
        const f0 = k / n, f1 = (k + 1) / n, X = (f) => ax + (bx - ax) * f, Y = (f) => ay + (by - ay) * f, G = (f) => g0 + (g1 - g0) * f;
        if (structure === "truss") B.poly([[X(f0), G(f0), Y(f0)], [X(f0) + 0.3 * nx * s, G(f0), Y(f0) + 0.3 * ny * s], [X((f0 + f1) / 2), G(f0) + 8, Y((f0 + f1) / 2)]], T.trim);
        if (structure === "truss") B.poly([[X(f1), G(f1), Y(f1)], [X(f1) + 0.3 * nx * s, G(f1), Y(f1) + 0.3 * ny * s], [X((f0 + f1) / 2), G(f1) + 8, Y((f0 + f1) / 2)]], T.trim);
      }
      if (structure === "arch") for (let k = 0; k < 12; k++) {
        const f0 = k / 12, f1 = (k + 1) / 12, H = (f) => Math.sin(f * Math.PI) * Math.min(14, L * 0.18);
        B.poly([[ax + (bx - ax) * f0, g0 + H(f0), ay + (by - ay) * f0], [ax + (bx - ax) * f1, g1 + H(f1), ay + (by - ay) * f1], [ax + (bx - ax) * f1, g1 + H(f1) + 0.8, ay + (by - ay) * f1], [ax + (bx - ax) * f0, g0 + H(f0) + 0.8, ay + (by - ay) * f0]], T.trim);
      }
    }
    for (let s = 15; s < L; s += 30) { // piers
      const px = x0 + (x1 - x0) * (s / L), py = y0 + (y1 - y0) * (s / L), g = ground(px, py);
      const q = [[-1.2, -w * 0.8], [1.2, -w * 0.8], [1.2, w * 0.8], [-1.2, w * 0.8]].map(([a, b]) => [px + a * ny + b * nx, py - a * nx + b * ny]);
      walls(B, q, g - 4, g + dy - 1.4, T.trim);
    }
  }
}

// --- raised bridge decks (tier-A bridge models: kit.json landmark.deck, tools/blender/vnkit_lm.py set_deck) -----------
/** Deck height of prof [[u, h]…] at u: cosine-eased between the points (as vnkit_lm.py deck_h), the end values outside. */
export function deckH(prof, u) {
  if (u <= prof[0][0]) return prof[0][1];
  for (let i = 1; i < prof.length; i++) {
    const [u0, h0] = prof[i - 1], [u1, h1] = prof[i];
    if (u <= u1) return h0 + ((h1 - h0) * (1 - Math.cos((Math.PI * (u - u0)) / (u1 - u0)))) / 2;
  }
  return prof[prof.length - 1][1];
}

/**
 * The lift over the scene's ground where a modelled bridge's deck stands: (x, y) → metres (0 off every deck), or null
 * when no row has a deck. meta(asset) → the kit.json asset entry. The function's .boxes are the decks' bounding boxes.
 */
export function deckLift(rows, meta) {
  const decks = [];
  for (const r of rows) {
    const d = r.asset && meta(r.asset)?.landmark?.deck;
    if (!d) continue;
    const cx = r.x + d.cx, cy = r.y + d.cy, s = Math.sin(d.bearing), c = Math.cos(d.bearing), u0 = d.prof[0][0], u1 = d.prof[d.prof.length - 1][0];
    const ends = [u0, u1].flatMap((u) => [-1, 1].map((k) => [cx + s * u + c * d.half_w * k, cy + c * u - s * d.half_w * k]));
    decks.push({ cx, cy, s, c, w: d.half_w + 0.5, prof: d.prof, u0, u1,
      box: [Math.min(...ends.map((p) => p[0])), Math.min(...ends.map((p) => p[1])), Math.max(...ends.map((p) => p[0])), Math.max(...ends.map((p) => p[1]))] });
  }
  if (!decks.length) return null;
  const f = (x, y) => {
    let h = 0;
    for (const d of decks) {
      if (x < d.box[0] || x > d.box[2] || y < d.box[1] || y > d.box[3]) continue;
      const dx = x - d.cx, dy = y - d.cy, u = dx * d.s + dy * d.c, v = dx * d.c - dy * d.s;
      if (Math.abs(v) <= d.w && u >= d.u0 && u <= d.u1) h = Math.max(h, deckH(d.prof, u));
    }
    return h;
  };
  f.boxes = decks.map((d) => d.box);
  return f;
}

/** Road rows ([cls, x0, y0, …]) with the segments over a deck's box cut every ≤ step m, so ribbons and walkers that
 * sample the ground at the vertices follow the deck's profile (rows elsewhere are returned as they are). */
export function densify(roads, lift, step = 8, filter = null) {
  const hit = (boxes, x0, y0, x1, y1) => boxes.some((b) => Math.max(x0, x1) >= b[0] && Math.min(x0, x1) <= b[2] && Math.max(y0, y1) >= b[1] && Math.min(y0, y1) <= b[3]);
  return roads.map((r) => {
    const f = filter ? filter(r) : true;
    if (!f) return r;
    const boxes = f?.boxes || lift?.boxes;
    if (!boxes?.length) return r;
    let out = null, ws = null;
    for (let i = 3; i + 1 < r.length; i += 2) {
      const x0 = r[i - 2], y0 = r[i - 1], x1 = r[i], y1 = r[i + 1], L = Math.hypot(x1 - x0, y1 - y0);
      if (!out && hit(boxes, x0, y0, x1, y1) && L > step) { out = r.slice(0, i); ws = r.ws?.slice(0, (i - 1) / 2); }
      if (!out) continue;
      const n = hit(boxes, x0, y0, x1, y1) ? Math.ceil(L / step) : 1;
      for (let k = 1; k <= n; k++) { out.push(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n); if (ws) { const a = r.ws[(i - 3) / 2], b = r.ws[(i - 1) / 2]; ws.push(a + ((b - a) * k) / n); } }
    }
    if (out) {
      if (r.w != null) out.w = r.w;
      if (r.room != null) out.room = r.room;
      out.src = r.src ?? r;
      if (r.ln) out.ln = r.ln;
      if (r.cut) out.cut = r.cut;
      if (r.ws) out.ws = ws;
    }
    return out || r;
  });
}

// --- places outside the scene squares (landmarks.json rows with `map`), drawn on the streamed country layer -----------
/**
 * What stands outside the scene squares (tier A/B rows): one unit per kit model of a row (row.models: [{asset, map,
 * …}], each at its own anchor, the row's parametric form left out), else the row itself with map [x, y] (atlas map
 * units of its OSM centroid) and its outline / parts / lines / walls in metres around it. Units are rows (the
 * model's own: {...row, id: "<row id>/<asset>", map, asset, parts: [], lines: null, walls: null}).
 */
/** The tier-A models the world build reads (world.js `under`): rows given as a line or a point (no outline), whose low
 * parts drop the blocks under them; these load before the first frame, the rest stream after it. */
/** While the camera closes in on a tier-A place, its finer LOD level is fetched up to this factor farther than that
 * level's band (world.js lmLod): the crossfade starts 10 % out, so the file is in before the level shows, walking or
 * driving; a camera standing still fetches only the levels it draws. */
export const LM_PREFETCH = 1.15;

export const buildModels = (rows) => rows.filter((r) => r.asset && !r.ring).map((r) => r.asset);

export function sites(reg) {
  const out = [];
  for (const r of reg?.landmarks || []) {
    if (r.scene || (r.tier !== "A" && r.tier !== "B")) continue;
    const ms = (r.models || []).filter((m) => m.asset && m.map);
    if (ms.length) for (const m of ms) out.push({ ...r, id: `${r.id}/${m.asset}`, map: m.map, asset: m.asset, x: 0, y: 0, ring: null, parts: [], lines: null, walls: null });
    else if (r.map && (r.asset || r.parts?.length || r.lines?.length || r.walls?.length)) out.push(r);
  }
  return out;
}

/** A site's point in frame metres (X east, Y north) of a frame at map point {x, y} (stream.js frame). */
export const siteXY = (r, frame, M = 200) => [(r.map[0] - frame.x) * M, (frame.y - r.map[1]) * M];

let KEPT = null, STATE = null;
/** data/game/physics.json never: the templates and the names (as regular expressions) of what no blow breaks. The one list. */
export const setKept = ({ never }) => { KEPT = new Set(never.broken); STATE = new RegExp(never.names.join("|"), "i"); };
/** Heritage, houses of worship and state buildings: no blow breaks them (physics/blow.js, features/superhero.js). */
export const isKept = (r) => !KEPT /* (the list is not there: nothing known is broken) */ || KEPT.has(r.template) || !!r.flags?.some((f) => f !== "culture") && r.template !== "market" || STATE.test(r.name || "");
/** Is a place in one of these outlines, or within 0.5 m of one? (closer than a landmark's rough outline: a neighbour's front is not theirs) */
export function inOutlines(rings, d = 0.5) {
  const L = (rings || []).map((q) => { const ring = ringOf(q), X = ring.map((p) => p[0]), Y = ring.map((p) => p[1]); return { ring, b: [Math.min(...X) - d, Math.min(...Y) - d, Math.max(...X) + d, Math.max(...Y) + d] }; });
  return (x, y) => L.some(({ b, ring }) => x > b[0] && y > b[1] && x < b[2] && y < b[3] && near(ring, x, y, d));
}
/** → (x, y) → bool: a place of a frame's metres within 3 m of a kept building's outline (14 m of one known as a point only).
 *  ponytail: rows with neither scene metres nor a map point (country rows of tier C) are not known here. */
export function keeper(reg, id, frame, C = null, far = null) {
  const L = []; for (const r of reg?.landmarks || []) {
    if (!isKept(r)) continue; const [ox, oy] = r.scene === id ? [0, 0] : r.map && frame ? siteXY(r, frame) : [NaN, NaN]; if (!Number.isFinite(ox) || (r.scene === id && !Number.isFinite(r.x))) continue;
    const x = ox + (r.scene === id ? r.x : 0), y = oy + (r.scene === id ? r.y : 0), P = r.ring ? footprint(r).slice(1).concat(ringOf(r.ring)).map(([u, v]) => [u + ox, v + oy]) : []; let b = [x - 14, y - 14, x + 14, y + 14];
    if (P.length > 2) b = P.reduce((q, [u, v]) => [Math.min(q[0], u - 3), Math.min(q[1], v - 3), Math.max(q[2], u + 3), Math.max(q[3], v + 3)], [Infinity, Infinity, -Infinity, -Infinity]);
    L.push({ b, ring: P.length > 2 ? ringOf(r.ring).map(([u, v]) => [u + ox, v + oy]) : null, d: 3 });
  }
  const own = inOutlines(C?.kept?.rings), out = (x, y) => !!C?.half_m && Math.max(Math.abs(x), Math.abs(y)) > C.half_m; // (own: the scene's list)
  // far(x, y): the street tile's word past the square (detail/draw.js kept): true, false, or null where it has no list; knows: may a house break there at all (physics/breach.js; off the squares none does yet: it waits for its proof in the browser)
  return Object.assign((x, y) => own(x, y) || (out(x, y) && !!far?.(x, y)) || L.some(({ b, ring, d }) => x > b[0] && y > b[1] && x < b[2] && y < b[3] && (!ring || near(ring, x, y, d))), { knows: (x, y) => !out(x, y) });
}
function near(ring, x, y, d) {
  let inside = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j], [bx, by] = ring[i], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < d) return true; if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside; }
  return inside;
}

/** Points (the row's frame: scene metres, or metres around a site) where its base is sampled on the terrain: its x, y,
 * the corners of its parts, a kit model's footprint (kit.json min/size, around x, y) and its lines. */
export function footprint(r, model = null) {
  const pts = [[r.x, r.y]];
  for (const p of partsOf(r)) pts.push(...p.ring);
  if (model?.min && model.size) { const [x0, , z0] = model.min, [sx, , sz] = model.size; pts.push([r.x + x0, r.y - z0], [r.x + x0 + sx, r.y - z0], [r.x + x0 + sx, r.y - z0 - sz], [r.x + x0, r.y - z0 - sz]); }
  for (const ln of r.lines || []) pts.push(...ringOf(ln));
  return pts;
}

/**
 * A test for map points (atlas map units) inside what a site draws (its parts, its outline when that is a building,
 * a kit model's footprint, info(asset) → its kit.json entry): the country layer leaves its own houses and trees out
 * there. sites(reg) → (mx, my) → bool.
 */
export function cutter(list, M = 200, info = () => null) {
  // (called for every tree and house of every country tile built: a grid of 1 map unit cells holds the sites over it,
  // the rings are flat arrays; a point away from every site costs one Map lookup and allocates nothing)
  const grid = new Map(), key = (i, j) => i * 1e5 + j;
  for (const r of list) {
    const rings = partsOf(r).map((p) => p.ring), k = r.asset && info(r.asset);
    if (r.ring && r.tags?.building) rings.push(ringOf(r.ring));
    if (k?.min && k.size) rings.push(footprint({ x: 0, y: 0 }, k).slice(1)); // (a kit model's footprint)
    if (!rings.length) continue;
    const b = rings.flat().reduce((q, [x, y]) => [Math.min(q[0], x), Math.min(q[1], y), Math.max(q[2], x), Math.max(q[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
    const s = { m0: r.map[0], m1: r.map[1], b, rings: rings.map((g) => Float64Array.from(g.flat())) };
    for (let i = Math.floor(s.m0 + b[0] / M); i <= Math.floor(s.m0 + b[2] / M); i++) for (let j = Math.floor(s.m1 - b[3] / M); j <= Math.floor(s.m1 - b[1] / M); j++) {
      const c = grid.get(key(i, j)); if (c) c.push(s); else grid.set(key(i, j), [s]);
    }
  }
  return (mx, my) => {
    const S = grid.get(key(Math.floor(mx), Math.floor(my)));
    if (!S) return false;
    for (let n = 0; n < S.length; n++) {
      const s = S[n], x = (mx - s.m0) * M, y = (s.m1 - my) * M, b = s.b;
      if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
      for (let k = 0; k < s.rings.length; k++) if (withinF(s.rings[k], x, y)) return true;
    }
    return false;
  };
}
/** within() over a flat ring [x0, y0, x1, y1, …]. */
function withinF(g, x, y) {
  let c = false;
  for (let i = 0, j = g.length - 2; i < g.length; j = i, i += 2) {
    const xi = g[i], yi = g[i + 1], xj = g[j], yj = g[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/**
 * kit.json `night` of a landmark model → {flood: [r, g, b] linear or null, windows: bool, accent: [[x, y, z, [r, g, b],
 * intensity]…]}. Forms: "flood" | "windows" (shorthands), or {flood: true | "#rrggbb", windows: true | "grid" (a glass tower: 2), accent: [[x, y,
 * z, "#rrggbb", intensity?]…]} with x, y, z in the model's frame (metres, three.js: x east, y up, z south).
 */
export function nightSpec(n) {
  if (typeof n === "string") n = { [n]: true };
  if (!n || typeof n !== "object") n = {};
  const flood = n.flood === true ? hex("#ffd9a0") : typeof n.flood === "string" && /^#[0-9a-f]{6}$/i.test(n.flood) ? hex(n.flood) : null;
  const accent = (Array.isArray(n.accent) ? n.accent : []).filter((a) => Array.isArray(a) && a.slice(0, 3).every(Number.isFinite))
    .map((a) => [a[0], a[1], a[2], hex(/^#[0-9a-f]{6}$/i.test(a[3] || "") ? a[3] : "#ffd9a0"), Number.isFinite(a[4]) ? a[4] : 1]);
  return { flood, windows: n.windows === "grid" ? 2 : !!n.windows, accent };
}
