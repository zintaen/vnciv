// Landmarks of a role-play scene (web/data/game/landmarks.json, pipeline/build/game_landmarks.py): tier A places stand
// as kit models (tools/blender/vnkit_lm.py, packs lm-<scene>), tier B (and tier A without a model yet) are shaped here
// from their OpenStreetMap parts (outline, height or levels, roof tags) with a type template; either way the plain OSM
// blocks under them are dropped. Pure geometry (arrays like geom.js, no three.js), so node tests run it.
//
//   const rows = sceneRows(registry, "hcm");
//   const drop = hidden(rows, modelled);          // (building row) → true when a landmark replaces it
//   const g = shapes(rows, ground, modelled);     // {position, color, index} of the parametric ones (flat-shaded)

/** Template look: wall and trim colours, roof colour, default wall height (m, when OSM has none), roof form. */
export const TEMPLATES = {
  pagoda: { wall: "#e9d7a6", trim: "#a3221c", roof: "#8a3c2a", h: 6, roof_shape: "vn" },
  temple: { wall: "#e2c48a", trim: "#a3221c", roof: "#7c4a36", h: 5.5, roof_shape: "vn" },
  dinh: { wall: "#c9a878", trim: "#7a2a1e", roof: "#7c4a36", h: 4.5, roof_shape: "vn" },
  chinese: { wall: "#d8b98a", trim: "#b3261e", roof: "#3f7a4e", h: 6, roof_shape: "vn" },
  palace: { wall: "#d9c6a0", trim: "#a3221c", roof: "#d9a628", h: 8, roof_shape: "vn" },
  khmer: { wall: "#f0d98a", trim: "#d4a637", roof: "#c8562a", h: 7, roof_shape: "khmer" },
  cham_tower: { wall: "#a8553a", trim: "#8a4430", roof: "#a8553a", h: 14, roof_shape: "cham" },
  church: { wall: "#e8dfcc", trim: "#c9c1ad", roof: "#7a4636", h: 12, roof_shape: "gabled" },
  caodai: { wall: "#f2e7c4", trim: "#d98aa0", roof: "#c9a13a", h: 9, roof_shape: "hipped" },
  mosque: { wall: "#f1eee6", trim: "#3f8a5a", roof: "#3f8a5a", h: 8, roof_shape: "dome" },
  hindu: { wall: "#efe3c8", trim: "#c24a3a", roof: "#e0b84a", h: 8, roof_shape: "pyramidal" },
  colonial: { wall: "#ecd9a0", trim: "#f4efe2", roof: "#a54a2c", h: 11, roof_shape: "hipped" },
  market: { wall: "#e6d8b4", trim: "#c9b98a", roof: "#a54a2c", h: 8, roof_shape: "gabled" },
  tomb: { wall: "#9a958a", trim: "#6f6a60", roof: "#6f6a60", h: 3, roof_shape: "flat" },
  monument: { wall: "#c9c4b8", trim: "#a9a69c", roof: "#a9a69c", h: 4, roof_shape: "flat" },
  flag_tower: { wall: "#9a8f7a", trim: "#6f6a60", roof: "#6f6a60", h: 18, roof_shape: "flat" },
  tower: { wall: "#d9d6cf", trim: "#a9a69c", roof: "#a9a69c", h: 20, roof_shape: "flat" },
  tower_modern: { wall: "#8fa6b6", trim: "#c9d1d6", roof: "#9aa2a8", h: 60, roof_shape: "flat" },
  civic: { wall: "#e4dccb", trim: "#c9c1ad", roof: "#9a958a", h: 10, roof_shape: "flat" },
  bridge: { wall: "#8d969b", trim: "#5d646a", roof: "#8d969b", h: 0, roof_shape: "flat" },
};
const OSM_COLOUR = { white: "#f2f0ea", red: "#a8432c", yellow: "#e8c768", brown: "#7c4a36", grey: "#9a9a94", gray: "#9a9a94", orange: "#d97a3a", green: "#4f7a52", blue: "#4f6f9a", black: "#2a2a2a", beige: "#e3d4b0", pink: "#e3a9a0", gold: "#d4a637" };
const colour = (c, fallback) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : OSM_COLOUR[(c || "").toLowerCase()] || fallback);
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); // (vertex colours are linear in three.js)
const hex = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));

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

/** A roof on the part's rectangle (or a flat / pyramidal cap when the outline is far from a rectangle). */
function roof(B, ring, y, shape, rh, col, T) {
  const o = obb(ring);
  // only the forms drawn here; others (skillion, mansard, …) and pitched roofs over an outline far from a rectangle get a
  // flat cap (no invented pyramid over an irregular hall)
  const PITCHED = { gabled: 1, hipped: 1, vn: 1, khmer: 1 }, POINTED = { pyramidal: 1, dome: 1, cham: 1, onion: 1 };
  if (!shape || (!PITCHED[shape] && !POINTED[shape]) || (PITCHED[shape] && o.fill < 0.78)) { cap(B, ring, y, col); return; }
  if (POINTED[shape]) {
    if (shape === "onion") shape = "dome";
    const h = rh || Math.min(o.W * (shape === "cham" ? 1.2 : shape === "dome" ? 0.5 : 0.45), 18), c = [o.cx, o.cy];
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
  const h = rh || Math.min(shape === "khmer" ? o.W * 0.75 : shape === "vn" ? o.W * 0.5 : shape === "gabled" ? o.W * 0.42 : o.W * 0.35, shape === "khmer" || shape === "vn" ? 9 : 6); // (a wide hall keeps a plausible roof)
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
  // hipped, and the Vietnamese curved roof: hipped with up-turned corners, a ridge and end ornaments
  const r = Math.max(0, L - W), lift = shape === "vn" ? 0.7 : 0;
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

/** Parametric geometry of the rows not drawn by a kit model (`modelled`: a Set of row ids). */
export function shapes(rows, ground = () => 0, modelled = new Set()) {
  const B = builder();
  for (const row of rows) {
    if (modelled.has(row.id)) continue;
    const T = TEMPLATES[row.template] || TEMPLATES.civic;
    if (row.lines && !row.parts?.length) { for (const ln of row.lines) bridge(B, ringOf(ln), ground, row.tags?.["bridge:structure"], T); continue; }
    const one = row.parts?.length === 1 && row.facts?.height_m?.[1] === "Q11573" ? row.facts.height_m[0] : 0; // Wikidata height (m) of a one-part place
    for (const p of partsOf(row)) {
      if (p.ring.length < 3) continue;
      const g = ground(p.ring[0][0], p.ring[0][1]), small = Math.abs(obb(p.ring).LW) < 90;
      const h = p.h || one || (row.template === "church" && small ? 24 : T.h), y0 = g + (p.min || 0), y1 = g + h;
      const wall = colour(p.col, T.wall), rc = colour(p.rcol, T.roof);
      band(B, p.ring, y0, 0.5, 0.25, T.trim); // plinth
      walls(B, p.ring, y0, y1, wall);
      if (h > 6 && T.roof_shape !== "cham") band(B, p.ring, y1 - 0.5, 0.5, 0.3, T.trim); // cornice
      const shape = p.roof || (row.template === "church" && small ? "pyramidal" : T.roof_shape);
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
export function densify(roads, lift, step = 8) {
  const hit = (x0, y0, x1, y1) => lift.boxes.some((b) => Math.max(x0, x1) >= b[0] && Math.min(x0, x1) <= b[2] && Math.max(y0, y1) >= b[1] && Math.min(y0, y1) <= b[3]);
  return roads.map((r) => {
    let out = null;
    for (let i = 3; i + 1 < r.length; i += 2) {
      const x0 = r[i - 2], y0 = r[i - 1], x1 = r[i], y1 = r[i + 1], L = Math.hypot(x1 - x0, y1 - y0);
      if (!out && hit(x0, y0, x1, y1) && L > step) out = r.slice(0, i);
      if (!out) continue;
      const n = hit(x0, y0, x1, y1) ? Math.ceil(L / step) : 1;
      for (let k = 1; k <= n; k++) out.push(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n);
    }
    return out || r;
  });
}
