// The country's own land from the role-play's country tiles (game/country.js: a class a cell, WorldCover, GHSL and
// OpenStreetMap; heights, GLO-90), painted for the 2D map: each class in its true shape and the true relief in light and
// shade. Below the city view it lies softly under the illustrated art (z7, 400 m cells); from the city view it takes that
// art's place (z9, 100 m cells: index.js coverFade), with a texture a class (paddies, fields, tree crowns, grass). The
// shapes and the relief are data; the texture (where a dike or a crown stands) is illustrative.
import { hash01 } from "../../core/util.js";
import { M_PER_UNIT, side } from "../game/country.js";

const canvas = (w, h = w) => Object.assign(document.createElement("canvas"), { width: w, height: h });
// (by class id, web/data/game/country.json; 0 sea and 14 abroad: none of their own)
export const COLOR = { 1: [70, 146, 200], 2: [170, 178, 94], 3: [182, 174, 112], 4: [104, 129, 72], 5: [140, 148, 86], 6: [166, 173, 100], 7: [194, 180, 158], 8: [188, 184, 178], 9: [118, 168, 178], 10: [222, 219, 208], 11: [122, 152, 114], 12: [80, 118, 84], 13: [214, 200, 162], 15: [158, 170, 110], 16: [166, 152, 126] };
const CLASSES = 17; // (16: bare earth and rock, told from the sand (13) by groundOf)
/** The classes that share a texture. */
export const GROUPS = { paddy: [2, 10], pond: [9], field: [3], wood: [4, 12], grass: [5, 6, 11, 15, 16], town: [7] };
/** Plots lie along the nearest canal, river or road: their textures are turned by quarters of a right angle ("paddy|2"). */
export const TURNS = 4, TURNED = ["paddy", "pond", "field"];
export const KINDS = Object.keys(GROUPS).flatMap((k) => (TURNED.includes(k) ? Array.from({ length: TURNS }, (_, b) => `${k}|${b}`) : k));
const N = 256; // px a tile's picture (z9: 25 m)

/** Smooth noise in −1..1 (seeded by place). */
function noise(x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y), u = x - x0, v = y - y0, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  const h = (i, j) => hash01(x0 + i, y0 + j);
  return 2 * ((h(0, 0) * (1 - a) + h(1, 0) * a) * (1 - b) + (h(0, 1) * (1 - a) + h(1, 1) * a) * b) - 1;
}
const B3 = (d) => [0.5 * (0.5 - d) ** 2, 0.75 - d * d, 0.5 * (0.5 + d) ** 2], sum = new Float32Array(CLASSES);
/** The class at (x, y) of a G × G grid: the one with the most weight of the nine cells around it (a smooth bell, no cell's
 *  corner shows), so a border runs in one round line. */
export function classAt(C, G, x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = B3(x - i - 0.5), v = B3(y - j - 0.5), k = (a, b) => C[Math.max(0, Math.min(G - 1, b)) * G + Math.max(0, Math.min(G - 1, a))];
  sum.fill(0);
  let best = 0;
  for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) { const c = k(i + a - 1, j + b - 1); sum[c] += u[a] * v[b]; }
  for (let c = 1; c < CLASSES; c++) if (sum[c] > sum[best]) best = c;
  return best;
}
/** How much of the cells around (x, y) is set in a 0/1 grid, by the same bell. */
export function share(C, G, x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = B3(x - i - 0.5), v = B3(y - j - 0.5);
  let s = 0;
  for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) s += u[a] * v[b] * C[Math.max(0, Math.min(G - 1, j + b - 1)) * G + Math.max(0, Math.min(G - 1, i + a - 1))];
  return s;
}
/** Light on the slope at height-grid point (i, j) of `at(i, j)` (dm), cells of m metres: 1 on the level, more facing north-west. */
export function relief(at, i, j, m, k = 2.4) {
  const gx = ((at(i + 1, j) - at(i - 1, j)) * 0.1 * k) / (2 * m), gy = ((at(i, j + 1) - at(i, j - 1)) * 0.1 * k) / (2 * m);
  return Math.max(0.4, Math.min(1.35, (1 + 0.45 * gx + 0.56 * gy) / Math.hypot(1, gx, gy) ** 0.5));
}

/** How white the snow lies at h metres on slope light l: from SNOW_M up, whole 250 m higher, thin on the steep dark sides (n: noise −1..1 breaks its edge). */
export const SNOW_M = 2550, snowOn = (h, l, n = 0) => Math.max(0, Math.min(1, (h + 110 * n - SNOW_M) / 250)) * Math.max(0.35, Math.min(1, 0.45 + 0.65 * l));
/** The z9 tiles of Cà Mau and Bạc Liêu (south of 9.36° N, west of 105.9° E) and of the coast of An Biên and An Minh north of them: water there away from the rivers is shrimp
 *  ponds, which WorldCover reads as water (web/data/game/country.json, class 9). Their shapes are data, the dikes illustrative. */
export const shrimp = (t) => t.z === 9 && (t.y >= 249 ? t.x <= 127 : t.y >= 240 && t.x <= 115);
/** Which cells of a G × G grid lie within r cells of a river's line (tile units 0..65536). */
export function byRiver(lines, G, r = 3) {
  const near = new Uint8Array(G * G), k = G / 65536;
  for (const { kind, xy } of lines ?? []) if (kind === 3) for (let i = 0; i + 3 < xy.length; i += 2) {
    const dx = xy[i + 2] - xy[i], dy = xy[i + 3] - xy[i + 1], n = Math.ceil(Math.hypot(dx, dy) * k) || 1;
    for (let s = 0; s <= n; s++) { const x = Math.floor((xy[i] + (dx * s) / n) * k), y = Math.floor((xy[i + 1] + (dy * s) / n) * k); for (let b = Math.max(0, y - r); b <= Math.min(G - 1, y + r); b++) for (let a = Math.max(0, x - r); a <= Math.min(G - 1, x + r); a++) near[b * G + a] = 1; }
  }
  return near;
}

/** Of every pixel of an N × N picture within D px of a line: that line's nearest point {x, y} (NaN: no line near). part: the
 *  picture is of the K × K-th part (i, j) of the tile. */
export function nearLines(lines, N, D, { K = 1, i: pi = 0, j: pj = 0 } = {}) {
  const x = new Float32Array(N * N).fill(NaN), y = new Float32Array(N * N), k = (N * K) / 65536, R = Math.ceil(D * 1.12), d2 = new Float32Array(N * N).fill(D * D);
  for (const { xy } of lines) for (let i = 0; i + 3 < xy.length; i += 2) {
    const ax = xy[i] * k - pi * N, ay = xy[i + 1] * k - pj * N, dx = xy[i + 2] * k - pi * N - ax, dy = xy[i + 3] * k - pj * N - ay, L2 = dx * dx + dy * dy || 1, n = Math.ceil((2 * Math.sqrt(L2)) / D) || 1;
    const lo = i ? -Infinity : 0, hi = i + 5 < xy.length ? Infinity : 1; // (past a line's own end there is no line)
    for (let s = 0; s <= n; s++) { // (windows half as far apart as they reach: every pixel within D of the segment is in one)
      const u = Math.floor(ax + (dx * s) / n), v = Math.floor(ay + (dy * s) / n);
      if (u < -R || v < -R || u > N + R || v > N + R) continue;
      for (let b = Math.max(0, v - R); b <= Math.min(N - 1, v + R); b++) for (let a = Math.max(0, u - R); a <= Math.min(N - 1, u + R); a++) {
        const w = ((a + 0.5 - ax) * dx + (b + 0.5 - ay) * dy) / L2;
        if (w < lo || w > hi) continue;
        const e = Math.max(0, Math.min(1, w)), px = ax + e * dx, py = ay + e * dy, q = (a + 0.5 - px) ** 2 + (b + 0.5 - py) ** 2, o = b * N + a;
        if (q < d2[o]) { d2[o] = q; x[o] = px; y[o] = py; }
      }
    }
  }
  return { x, y };
}
/** Each cell's turn 0..TURNS-1 (its plots' direction): the nearest line's within 2 km, else a seeded one of its neighbourhood.
 *  M: worked out with a margin of M cells (a multiple of 16; the lines reach into it), so that two neighbours agree at their edge. */
export function turnsOf(lines, G, X0 = 0, Y0 = 0, M = 0) {
  if (M) {
    const N = G + 2 * M, u = (M * 65536) / G, f = G / N, all = turnsOf(lines.map((l) => ({ xy: Array.from(l.xy, (c) => (c + u) * f) })), N, X0 - M, Y0 - M), cut = new Int8Array(G * G);
    for (let j = 0; j < G; j++) cut.set(all.subarray((j + M) * N + M, (j + M) * N + M + G), j * G);
    return cut;
  }
  const out = new Int8Array(G * G).fill(-1), k = G / 65536, at = []; // at[d]: the cells reached at distance d
  const put = (d, x, y, t) => { if (x >= 0 && y >= 0 && x < G && y < G && out[y * G + x] < 0) (at[d] ||= []).push([x, y, t]); };
  for (const { xy } of lines) for (let i = 0; i + 3 < xy.length; i += 2) {
    const dx = xy[i + 2] - xy[i], dy = xy[i + 3] - xy[i + 1], n = Math.ceil(Math.hypot(dx, dy) * k) || 1, t = ((Math.round((Math.atan2(dy, dx) * 2 * TURNS) / Math.PI) % TURNS) + TURNS) % TURNS;
    for (let s = 0; s <= n; s++) put(0, Math.floor((xy[i] + (dx * s) / n) * k), Math.floor((xy[i + 1] + (dy * s) / n) * k), t);
  }
  for (let j = 0; j < G; j += 16) for (let i = 0; i < G; i += 16) { const h = (n) => hash01(X0 + i, (Y0 + j) * 4 + n); put(12, i + Math.floor(16 * h(0)), j + Math.floor(16 * h(1)), Math.floor(TURNS * h(2))); }
  for (let d = 0; d < Math.max(at.length, 13) || at[d]; d++) for (const [x, y, t] of at[d] || []) {
    if (out[y * G + x] >= 0) continue;
    out[y * G + x] = t;
    put(d + 1, x + 1, y, t); put(d + 1, x - 1, y, t); put(d + 1, x, y + 1, t); put(d + 1, x, y - 1, t);
  }
  for (let pass = 0; pass < 2; pass++) { // (the turn most cells around have: blocks of fields, not strips by every bend)
    const was = out.slice();
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const n = new Uint8Array(TURNS); let best = was[j * G + i];
      for (let b = Math.max(0, j - 3); b <= Math.min(G - 1, j + 3); b++) for (let a = Math.max(0, i - 3); a <= Math.min(G - 1, i + 3); a++) n[was[b * G + a]]++;
      for (let t = 0; t < TURNS; t++) if (n[t] > n[best]) best = t;
      out[j * G + i] = best;
    }
  }
  return out;
}
/** The rivers, canals and roads of a tile and of its neighbours, in the tile's units. */
function linesAbout(t, near) {
  const out = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const o = dx || dy ? near(dx, dy) : t;
    for (const { xy } of [...(o?.water || []), ...(o?.roads || [])]) out.push({ xy: dx || dy ? Array.from(xy, (c, i) => c + 65536 * (i % 2 ? dy : dx)) : xy });
  }
  return out;
}
/** The bare ground of a tile that is no sand: sand lies low or gently within a hexagon of the sea (beaches, dunes), and low by a river or a lake. (WorldCover has one class for both.) */
export function bareEarth(t, C = t.cls) {
  if (!C.includes(13)) return C;
  const { G, h } = t, S = side(t.z) / G, river = byRiver(t.water, G, 4), out = C.slice(), r = Math.max(1, Math.round(1 / S)); // (r: 200 m, or a cell of z7)
  const H = (i, j) => h[Math.max(0, Math.min(G, j)) * (G + 1) + Math.max(0, Math.min(G, i))];
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) if (C[j * G + i] === 13) {
    const at = [H(i, j), H(i - r, j), H(i + r, j), H(i, j - r), H(i, j + r)], rise = Math.max(...at) - Math.min(...at); // dm
    let water = river[j * G + i];
    for (let b = Math.max(0, j - 3); b <= Math.min(G - 1, j + 3) && !water; b++) for (let a = Math.max(0, i - 3); a <= Math.min(G - 1, i + 3); a++) if (t.cls[b * G + a] === 1) { water = 1; break; }
    if (!((rise <= 200 && t.sea?.((t.x * G + i) * S, (t.y * G + j) * S)) || (rise <= 80 && water))) out[j * G + i] = 16;
  }
  // (a patch is one or the other: earth from a third of it)
  const seen = new Uint8Array(G * G);
  for (let k = 0; k < G * G; k++) if (C[k] === 13 && !seen[k]) {
    const patch = [k]; seen[k] = 1; let earth = 0;
    for (const c of patch) {
      earth += out[c] === 16; const i = c % G;
      for (const n of [i ? c - 1 : -1, i < G - 1 ? c + 1 : -1, c - G, c + G]) if (n >= 0 && n < G * G && C[n] === 13 && !seen[n]) { seen[n] = 1; patch.push(n); }
    }
    for (const c of patch) out[c] = 3 * earth > patch.length ? 16 : 13;
  }
  return out;
}
/** The land of a tile's cells {C: the classes, with land under its water and sea cells; wet: its water cells (z9) or null}: of the
 *  tile alone, kept on it, so that two neighbours tell the same story at their edge. */
function groundOf(t) {
  if (t.ground) return t.ground;
  const { G, cls } = t;
  // the sea's cells along the shore take their land neighbour's class (the coast itself is the map's line, index.js clips)
  // (and the z9 tiles' water cells lie apart, over the land about them: where the water is mapped finer, that one shows)
  let C = bareEarth(t).slice();
  const wet = t.z === 9 && cls.includes(1) ? cls.map((c) => (c === 1 ? 1 : 0)) : null;
  if (wet) for (let i = 0; i < C.length; i++) if (wet[i]) C[i] = 0;
  // (the sea's own rim, read as water inside the shore's line: within 300 m of the open sea it is no pond)
  if (wet) for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) if (wet[j * G + i]) { let sea = false; for (let b = -3; b <= 3 && !sea; b++) for (let a = -3; a <= 3; a++) if (cls[Math.max(0, Math.min(G - 1, j + b)) * G + Math.max(0, Math.min(G - 1, i + a))] === 0) { sea = true; break; } if (sea) wet[j * G + i] = 0; }
  // (where houses stand is land, narrower than a cell: the banks between the shrimp ponds of Cà Mau, a river's edge)
  if (wet && t.houses) { const n = new Uint8Array(G * G), k = 65536 / G; for (let i = 0; i < t.houses.x.length; i++) { const c = Math.floor(t.houses.y[i] / k) * G + Math.floor(t.houses.x[i] / k); if (wet[c] && ++n[c] === 2) wet[c] = 0; } }
  if (wet && shrimp(t)) { const river = byRiver(t.water, G); for (let i = 0; i < wet.length; i++) if (wet[i] && !river[i]) { wet[i] = 0; C[i] = 9; } }
  for (let pass = 0, more = true; pass < G && more; pass++) {
    const D = C.slice();
    more = false;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) if (C[j * G + i] === 0) {
      const c = (i && C[j * G + i - 1]) || (i < G - 1 && C[j * G + i + 1]) || (j && C[(j - 1) * G + i]) || (j < G - 1 && C[(j + 1) * G + i]);
      if (c && c !== 1 && c !== 14) { D[j * G + i] = c; more = true; }
    }
    C = D;
  }
  return (t.ground = { C, wet });
}
/** A tile's pictures {land, shade (its relief, over the textures), pond (its water cells) or null, snow (the high peaks' in the cold season) or null, masks: {group: canvas}}: t {z, x, y, G, h, cls, houses: {x, y} or none, water, roads: its lines or none}; near(dx, dy) → a neighbour's {h, G, cls} or null. part {K, i, j}:
 *  only that of its K × K parts, as many pixels for it (the edges fine up close). */
export function paintLand(t, near, part = { K: 1, i: 0, j: 0 }) {
  const { G, h } = t, m = (side(t.z) * M_PER_UNIT) / G, W = G + 1;
  const at = (i, j) => { // (over the edge: the neighbour's, so the relief has no seam)
    const dx = i < 0 ? -1 : i > G ? 1 : 0, dy = j < 0 ? -1 : j > G ? 1 : 0;
    if (!dx && !dy) return h[j * W + i];
    const o = dx && dy ? null : near(dx, dy);
    return o?.G === G ? o.h[(j - dy * G) * W + i - dx * G] : h[Math.max(0, Math.min(G, j)) * W + Math.max(0, Math.min(G, i))];
  };
  // (once a tile: its parts take them over)
  if (part.K === 1 || !t.prep) t.prep = { L: new Float32Array(W * W), dip: new Float32Array(W * W), turn: t.z === 9 ? turnsOf(linesAbout(t, near), G, t.x * G, t.y * G, 16) : null, new: true };
  const { L, dip, turn } = t.prep; // dip: how deep in a valley (1) or high on a ridge (-1)
  if (t.prep.new) for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    L[j * W + i] = relief(at, i, j, m);
    if (t.z === 9) dip[j * W + i] = Math.max(-1, Math.min(1, ((at(i - 3, j) + at(i + 3, j) + at(i, j - 3) + at(i, j + 3)) / 4 - at(i, j)) / 200)); // (20 m over 300 m)
  }
  t.prep.new = false;
  let { C, wet } = groundOf(t);
  // (two cells of the neighbours around it: the classes' borders run on over the tile's edge)
  const Q = G + 4, edged = (own, key) => {
    const E = new Uint8Array(Q * Q);
    for (let j = -2; j < G + 2; j++) for (let i = -2; i < G + 2; i++) {
      const dx = i < 0 ? -1 : i >= G ? 1 : 0, dy = j < 0 ? -1 : j >= G ? 1 : 0, o = (dx || dy) && near(dx, dy), of = o?.G === G && o.cls && groundOf(o)[key], mine = own[Math.max(0, Math.min(G - 1, j)) * G + Math.max(0, Math.min(G - 1, i))];
      const c = of ? of[(j - dy * G) * G + i - dx * G] : mine;
      E[(j + 2) * Q + i + 2] = key === "C" && (c === 0 || c === 14) ? mine : c;
    }
    return E;
  };
  C = edged(C, "C");
  const wetE = wet && edged(wet, "wet");
  const land = canvas(N), g = land.getContext("2d"), im = g.createImageData(N, N), light = g.createImageData(N, N), pond = wet && g.createImageData(N, N), masks = {}, of = {};
  for (const [k, ids] of Object.entries(GROUPS)) for (const id of ids) of[id] = k;
  const { K } = part, q = G / N / K, X0 = t.x * G, Y0 = t.y * G, ox = (part.i * G) / K, oy = (part.j * G) / K;
  // (within SNAP px of a road, a canal or a river the land is what lies SNAP px off it on that side: a field or a wood ends
  // at the line, not beside it)
  const SNAP = (K === 1 ? 4.5 : 3) * K, lines = t.z === 9 ? [...(t.water || []), ...(t.roads || [])] : [], snap = lines.length ? nearLines(lines, N, SNAP, part) : null;
  // (an edge wanders by up to a cell over 250 m, and less and less down to 15 m: no cell's round corner is told; inside one kind of land there is none to draw)
  const uniform = (Q, eq) => { const o = new Uint8Array(Q * Q); for (let j = 0; j < Q; j++) for (let i = 0; i < Q; i++) { let same = 1; for (let b = Math.max(0, j - 2); b <= Math.min(Q - 1, j + 2) && same; b++) for (let a = Math.max(0, i - 2); a <= Math.min(Q - 1, i + 2); a++) if (!eq(b * Q + a, j * Q + i)) { same = 0; break; } o[j * Q + i] = same; } return o; };
  const plain = uniform(Q, (a, b) => C[a] === C[b] && (!wetE || wetE[a] === wetE[b])), level = turn && uniform(G, (a, b) => turn[a] === turn[b]);
  const wander = (x, y, o) => 0.5 * noise(x * 0.43 + o, y * 0.43 + o) + 0.42 * noise(x * 1.1 + o, y * 1.1 - o) + 0.22 * noise(x * 2.7 - o, y * 2.7 + o) + (K > 1 ? 0.1 * noise(x * 6.5 + o, y * 6.5 + o) : 0);
  const snow = h.some((v) => v > 10 * SNOW_M - 1100) && g.createImageData(N, N); // (Hoàng Liên and a few more)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const cx = ox + (x + 0.5) * q, cy = oy + (y + 0.5) * q, at0 = Math.floor(cy + 2) * Q + Math.floor(cx + 2), one = plain[at0], t0 = turn && Math.floor(cy) * G + Math.floor(cx), still = one && (!turn || level[t0]);
    const nx = still ? 0 : wander(X0 + cx, Y0 + cy, 0), ny = still ? 0 : wander(X0 + cx, Y0 + cy, 53);
    if (wet && (one ? wetE[at0] : share(wetE, Q, cx + nx + 2, cy + ny + 2) > 0.5)) pond.data.set([...COLOR[1], 255], 4 * (y * N + x));
    let sx = cx + nx, sy = cy + ny;
    if (snap && !one && snap.x[y * N + x] === snap.x[y * N + x]) { const lx = snap.x[y * N + x], ly = snap.y[y * N + x], dx = x + 0.5 - lx, dy = y + 0.5 - ly, d = Math.hypot(dx, dy); if (d > 0.2) { sx = ox + (lx + (dx * SNAP) / d) * q; sy = oy + (ly + (dy * SNAP) / d) * q; } }
    const c = one ? C[at0] : classAt(C, Q, sx + 2, sy + 2), rgb = COLOR[c];
    if (!rgb) continue;
    const i = Math.min(G - 1, Math.floor(cx)), j = Math.min(G - 1, Math.floor(cy)), u = cx - i, v = cy - j;
    // (woods in stands, darker and lighter over 300 m to 2 km; fields a little)
    const wood = c === 4 || c === 12, stand = c === 1 || c === 7 || t.z !== 9 ? 0 : (wood ? 0.15 : 0.06) * (noise((X0 + cx) * 0.05, (Y0 + cy) * 0.05) + 0.7 * noise((X0 + cx) * 0.3 + 7, (Y0 + cy) * 0.3));
    const over = (A) => (A[j * W + i] * (1 - u) + A[j * W + i + 1] * u) * (1 - v) + (A[(j + 1) * W + i] * (1 - u) + A[(j + 1) * W + i + 1] * u) * v;
    const l = c === 1 ? 1 : stand + over(L) - (wood ? 0.22 : 0.05) * over(dip); // (woods: dense and dark in the valleys, thin and light on the ridges, by the heights)
    const s = 1 + 0.05 * noise((X0 + cx) * 0.21, (Y0 + cy) * 0.21), o = 4 * (y * N + x);
    light.data.set(l < 1 ? [22, 34, 40, 255 * 0.75 * (1 - l)] : [255, 250, 214, 255 * 0.5 * (l - 1)], o);
    if (snow && c !== 1) { const e = Math.max(0, Math.min(1, over(L) - 0.4)); snow.data.set([196 + 66 * e, 208 + 52 * e, 226 + 30 * e, 250 * snowOn(over(h) / 10, over(L), 0.7 * noise((X0 + cx) * 0.9, (Y0 + cy) * 0.9) + 0.3 * noise((X0 + cx) * 3, (Y0 + cy) * 3))], o); }
    im.data[o] = rgb[0] * s; im.data[o + 1] = rgb[1] * s; im.data[o + 2] = rgb[2] * s; im.data[o + 3] = 255;
    let k = t.z === 9 && of[c];
    if (k && TURNED.includes(k)) k += `|${level[t0] ? turn[t0] : classAt(turn, G, cx + 1.5 * nx, cy + 1.5 * ny)}`;
    if (k) (masks[k] ||= g.createImageData(N, N)).data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  for (const k in masks) { const cv = canvas(N); cv.getContext("2d").putImageData(masks[k], 0, 0); masks[k] = cv; }
  const shade = canvas(N); shade.getContext("2d").putImageData(light, 0, 0);
  let ponds = null;
  if (wet) { ponds = canvas(N); ponds.getContext("2d").putImageData(pond, 0, 0); }
  let snows = null;
  if (snow) { snows = canvas(N); snows.getContext("2d").putImageData(snow, 0, 0); }
  return { land, shade, pond: ponds, snow: snows, masks };
}

const P = 1024, tiles = {}; // a texture's px (at its true size: 800 m)
const wrap = (g, x, y, r, f) => { for (const dx of x < r ? [0, P] : x > P - r ? [0, -P] : [0]) for (const dy of y < r ? [0, P] : y > P - r ? [0, -P] : [0]) { g.save(); g.translate(x + dx, y + dy); f(); g.restore(); } };
/** A class group's texture, a repeating square; made when first drawn. */
export function texture(kind) {
  if (tiles[kind]) return tiles[kind];
  const cv = (tiles[kind] = canvas(P)), g = cv.getContext("2d"), r = (i, k) => hash01(i * 7 + 3, k * 13 + kind.length * 101);
  if (kind === "paddy" || kind === "field") { // strips of plots between dikes (paddies: some under water), or upland fields in rows
    const T = kind === "paddy" ? ["rgba(134,168,62,.8)", "rgba(178,186,78,.75)", "rgba(106,150,58,.8)", "rgba(222,190,76,.75)", "rgba(148,184,160,.6)", "rgba(200,172,84,.75)"] : ["rgba(176,164,96,.7)", "rgba(150,160,86,.7)", "rgba(196,176,122,.7)", "rgba(166,136,96,.55)", "rgba(136,156,82,.7)"];
    const H = kind === "paddy" ? 64 : 128;
    let n = 0;
    for (let y = 0; y < P; y += H) for (let x = 0, w; x < P; x += w, n++) {
      w = Math.min(P - x, (kind === "paddy" ? 60 : 110) + Math.floor(r(n, 1) * 90)); if (P - x - w < 40) w = P - x;
      g.fillStyle = T[Math.floor(r(n, 2) * T.length)]; g.fillRect(x + 1.5, y + 1.5, w - 3, H - 3);
      g.fillStyle = "rgba(60,84,34,.14)";
      if (r(n, 3) < 0.7) { if (r(n, 4) < 0.5 || kind === "paddy") for (let k = 7; k < H - 4; k += 6) g.fillRect(x + 4, y + k, w - 8, 1.5); else for (let k = 7; k < w - 4; k += 6) g.fillRect(x + k, y + 4, 1.5, H - 8); }
      g.fillStyle = "rgba(226,214,166,.55)"; g.fillRect(x, y, w, 2.5); g.fillRect(x, y, 2.5, H);
    }
  } else if (kind === "pond") { // shrimp ponds between dikes
    const H = 128;
    let n = 0;
    for (let y = 0; y < P; y += H) for (let x = 0, w; x < P; x += w, n++) {
      w = Math.min(P - x, 130 + Math.floor(r(n, 1) * 190)); if (P - x - w < 90) w = P - x;
      g.fillStyle = "rgba(150,164,112,.95)"; g.fillRect(x, y, w, H);
      g.fillStyle = ["#6fa9b4", "#7fb2b6", "#639fb2", "#86b3a8"][Math.floor(r(n, 2) * 4)]; g.fillRect(x + 4, y + 4, w - 8, H - 8);
      g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(x + 4, y + 4, w - 8, 5);
    }
  } else if (kind === "town") { // yards and gardens between the houses
    for (let i = 0; i < 620; i++) {
      const x = r(i, 5) * P, y = r(i, 6) * P, w = 16 + 30 * r(i, 7), h = 12 + 24 * r(i, 8), a = r(i, 9) * 3.14;
      wrap(g, x, y, w, () => { g.rotate(a); g.fillStyle = ["rgba(150,160,98,.38)", "rgba(214,200,172,.55)", "rgba(168,152,126,.35)", "rgba(132,152,86,.42)"][i % 4]; g.fillRect(-w / 2, -h / 2, w, h); });
    }
    for (let i = 0; i < 420; i++) {
      const x = r(i, 15) * P, y = r(i, 16) * P, R = 4 + 5 * r(i, 17);
      wrap(g, x, y, R * 1.6, () => { g.fillStyle = "rgba(60,56,36,.25)"; g.beginPath(); g.arc(R * 0.35, R * 0.4, R, 0, 7); g.fill(); g.fillStyle = `hsla(${82 + 26 * r(i, 18)},30%,38%,.75)`; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill(); });
    }
  } else { // crowns (wood: close together), tussocks and a bush here and there (grass)
    const wood = kind === "wood";
    for (let i = 0, n = wood ? 5200 : 1500; i < n; i++) {
      const x = r(i, 5) * P, y = (i / n) * P, R = wood ? 7 + 9 * r(i, 7) : r(i, 7) < 0.06 ? 8 : 2 + 2.5 * r(i, 8), e = r(i, 9);
      wrap(g, x, y, R * 1.6, () => {
        g.fillStyle = "rgba(38,58,30,.32)"; g.beginPath(); g.ellipse(R * 0.35, R * 0.4, R, R * 0.9, 0, 0, 7); g.fill();
        g.fillStyle = wood ? `hsla(${e > 0.94 ? 48 : 78 + 30 * e},${30 + 14 * r(i, 3)}%,${25 + 16 * r(i, 4)}%,.8)` : `hsla(${74 + 24 * e},34%,40%,.42)`; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
        if (R > 6) { g.fillStyle = `hsla(${78 + 20 * e},44%,52%,.4)`; g.beginPath(); g.arc(-R * 0.28, -R * 0.3, R * 0.52, 0, 7); g.fill(); }
      });
    }
  }
  return cv;
}
/** The texture's size on the map (map units a px): true close up; further out doubled, so a plot never falls under a few px. */
export const textureScale = (px) => { const u = P / (800 / M_PER_UNIT), k = 2 ** Math.max(0, Math.ceil(Math.log2((0.34 * u) / px))); return k / u; };
