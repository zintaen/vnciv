// The front of a house nobody has measured yet (owner 2026-12-29, in place of the bare blocks of 25 Dec): true place, footprint,
// height and floors; doors, shutters and windows TYPICAL of the kind of house and the region, never a name, number or sign.
// The choice is made here, once per house, from its place (the same at every visit), and packed into the wall's vertices
// (uv: along the wall in bays, up it in upper storeys; "front": two codes); the wall's own shader draws it (typicalFronts), so the
// far box, the near house and the 2.5D map show the same house and no triangle is added. geom.js massing() lays the walls.
//
// Proportions. Town house: our own measured streets (60 fronts of Tôn Thất Thiệp and đường số 25, TP.HCM, web/data/game/measured):
// width 4.3 m (median), ground storey 4.2, those above 3.3, window 2.8 x 1.9; above the ground floor balcony 10, window 9,
// glass 8, blank 6; at street level glass 30, open 25, shutter 20, door 6. The other kinds and every source: web/data/catalog/infer.json
// "typical"; village house of three or five bays (gian) with its doors in the middle, flats, works, office, school.

export const KIND = { none: 0, town: 1, village: 2, flats: 3, works: 4, office: 5, hut: 6, school: 7 };
export const SIDE = { blank: 0, front: 1, side: 2, street: 3 }; // (street: a side wall that looks onto a road too, a corner house's)
const NO_FRONT = new Set(["civic", "religious"]); // (heritage, temples, state buildings: plain until somebody builds them)
export const hash = (a, b) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return (h ^ (h >>> 16)) >>> 0; };
const pick = (shares, r) => { let s = 0; for (const [k, p] of shares) { s += p; if (r < s) return k; } return shares.at(-1)[0]; };

/** What stands at street level and above, by kind and region: [code, share]. Codes: the shader below. */
const DOOR = { town: [[0, 0.42], [1, 0.22], [2, 0.12], [3, 0.24]], town_north: [[0, 0.3], [1, 0.3], [2, 0.12], [3, 0.28]], village: [[4, 0.7], [3, 0.3]] };
const WIN = { town: [[0, 0.34], [1, 0.3], [2, 0.2], [3, 0.16]], village: [[4, 0.6], [2, 0.4]] };
const NORTH = new Set(["red_river", "north_mountains"]);

/** The kind of house: st the drawn style (logic.js styleOf, lookStyle), type its OSM type ("" = none), h m, area m2, W and L its
 *  box, town: in a built-up place. */
export function kindOf({ st, type = "", h, area, W, L, town = true }) {
  if (NO_FRONT.has(type) || h < 2.2) return KIND.none;
  if (type === "school") return KIND.school;
  if (area < 18 || W < 2.4) return KIND.hut;
  if (type === "industrial" || (st === "hall" && !type && h < 14)) return KIND.works;
  if (type === "office" || type === "hotel") return h >= 9 ? KIND.office : KIND.town;
  if (type === "apt" && h >= 10) return KIND.flats;
  if (st === "tower" || (st === "mid" && area > 400)) return h >= 40 && L < W * 1.6 && !type ? KIND.flats : type ? KIND.office : KIND.flats;
  if (st === "hall") return KIND.works;
  if (!town && h < 7.5 && area >= 35) return KIND.village;
  return KIND.town;
}
/** One house → {kind, seed, door, win, rail, bay (m), h0 (m), up}: the same for the same place. x, y: its place, m. */
export function typicalOf(o, x, y) {
  const kind = kindOf(o); if (!kind) return null;
  const s = hash(Math.floor(x / 3), Math.floor(y / 3)), /* (3 m: a city scene's outlines are whole metres, the street tiles' finer; 86 % of HCM's houses fall in the same cell) */ r = (k) => (hash(s, k) % 1000) / 1000, north = NORTH.has(o.region);
  const town = kind === KIND.town, v = kind === KIND.village;
  return { kind, seed: s & 255, door: town ? pick(north ? DOOR.town_north : DOOR.town, r(1)) : v ? pick(DOOR.village, r(1)) : Math.floor(r(1) * 4),
    win: v ? pick(WIN.village, r(2)) : town ? pick(WIN.town, r(2)) : Math.floor(r(2) * 4), rail: Math.floor(r(3) * 4), r,
    bay: [4, 4.3, 2.9, 3.6, 5, 3.4, 3, 3.6][kind], h0: town ? 3.7 + r(4) * 0.7 : kind === KIND.works ? 5 : 3.4 };
}
/** The side walls of a town house nobody plastered: 1 brick, 2 cement, 0 painted (the shader asks the same of the seed). */
export const bare = (t) => { const q = (t.seed * 13) % 100; return q < 35 ? 1 : q < 70 ? 2 : 0; };
export const PITCHED = 0.85; // (village houses with a pitched roof, whatever the region's mix: illustrative, infer.json "typical")
/** How many upper storeys high the ground storey is, as the code holds it. */
export const ratio = (h0, hu) => Math.max(1, Math.min(63, Math.round((h0 / hu) * 24))) / 24;
/** The two codes of a wall's vertices: whole numbers under 2^24, exact in a float. bw, h0, hu: m; min: the storey the windows begin at. */
export const pack = (t, side, bw, h0, hu, doorBay, min) => [t.kind | (t.door << 3) | (t.win << 6) | (t.rail << 9) | (t.seed << 11) | (Math.min(31, doorBay) << 19),
  side | (Math.min(127, Math.round(bw * 10)) << 2) | (Math.round(ratio(h0, hu) * 24) << 9) | (Math.max(0, Math.min(31, Math.round(hu * 10) - 22)) << 15) | (Math.min(15, min) << 20)];
export const unpack = (a, b) => ({ kind: a & 7, door: (a >> 3) & 7, win: (a >> 6) & 7, rail: (a >> 9) & 3, seed: (a >> 11) & 255, doorBay: (a >> 19) & 31, side: b & 3, bw: ((b >> 2) & 127) / 10, h0: (((b >> 9) & 63) / 24) * (((b >> 15) & 31) / 10 + 2.2), hu: ((b >> 15) & 31) / 10 + 2.2, min: (b >> 20) & 15 });

const inside = (r, x, y) => { let c = false; for (let i = 2, n = r.length, j = n - 2; i < n; j = i, i += 2) if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
/** rows → (k, x, y): the height (dm) of the highest other house than row k over the point, 0: none. */
export function neighbours(rows, cell = 12) {
  const M = new Map(), box = rows.map((r, k) => {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 2; i + 1 < r.length; i += 2) { a = Math.min(a, r[i]); c = Math.max(c, r[i]); b = Math.min(b, r[i + 1]); d = Math.max(d, r[i + 1]); }
    if (r.length >= 8) for (let i = Math.floor(a / cell); i <= Math.floor(c / cell); i++) for (let j = Math.floor(b / cell); j <= Math.floor(d / cell); j++) { const q = i * 65537 + j; (M.get(q) || M.set(q, []).get(q)).push(k); }
    return [a, b, c, d];
  });
  const at = (k, x, y) => { let h = 0; for (const j of M.get(Math.floor(x / cell) * 65537 + Math.floor(y / cell)) || []) { const b = box[j]; if (j !== k && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inside(rows[j], x, y)) h = Math.max(h, rows[j][0] || 33); } return h; };
  const seen = new Int32Array(rows.length).fill(-1), was = [-1, 0, 0, 0, 0]; let turn = 0, got = [];
  /** The houses but k that reach into the box (its walls ask one after the other: found once for them all, 2 m round the house). */
  at.round = (k, x0, y0, x1, y1) => {
    if (was[0] === k && x0 >= was[1] && y0 >= was[2] && x1 <= was[3] && y1 <= was[4]) return got;
    const o = box[k]; x0 = Math.min(x0, o[0] - 2); y0 = Math.min(y0, o[1] - 2); x1 = Math.max(x1, o[2] + 2); y1 = Math.max(y1, o[3] + 2); was[0] = k; was[1] = x0; was[2] = y0; was[3] = x1; was[4] = y1; got = []; turn++;
    for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) for (const q of M.get(i * 65537 + j) || []) { if (q === k || seen[q] === turn) continue; seen[q] = turn; const b = box[q]; if (b[0] <= x1 && b[2] >= x0 && b[1] <= y1 && b[3] >= y0) got.push(q); }
    return got;
  };
  at.rows = rows; at.box = box;
  return at;
}
/** How high the neighbours stand against the wall A→B (outward to its right), dm, at each 0.25 m of it: looked at 0.3 and `far` m out, and between them (no opening
 *  lies within 0.2 m of its ends). */
export function against(near, k, A, B, far = 1.45) {
  const L = Math.hypot(B.x - A.x, B.y - A.y), nx = (B.y - A.y) / L, ny = -(B.x - A.x) / L, e = Math.min(0.2, L / 4), n = Math.max(3, Math.ceil((L - 2 * e) / 0.25)), out = new Array(n).fill(0), D = far > 1 ? [0.3, 0.85, 1.25, far] : [0.3, far], X = A.x + nx * far, Y = A.y + ny * far, U = B.x + nx * far, V = B.y + ny * far;
  const x0 = Math.min(A.x, B.x, X, U), y0 = Math.min(A.y, B.y, Y, V), x1 = Math.max(A.x, B.x, X, U), y1 = Math.max(A.y, B.y, Y, V), by = near.round(k, x0, y0, x1, y1);
  const ex = (B.x - A.x) / L, ey = (B.y - A.y) / L, w = (L - 2 * e) / (n - 1), cut = [];
  for (const q of by) { const r = near.rows[q], b = near.box[q], h = r[0] || 33; if (b[0] > x1 || b[2] < x0 || b[1] > y1 || b[3] < y0) continue; // (each looked at along the line at every depth: where its outline crosses it, in and out by turns)
    for (const d of D) { cut.length = 0; let u0, v0; { const x = r[r.length - 2] - A.x, y = r[r.length - 1] - A.y; u0 = x * ex + y * ey; v0 = x * nx + y * ny - d; }
      for (let i = 2; i + 1 < r.length; i += 2) { const x = r[i] - A.x, y = r[i + 1] - A.y, u = x * ex + y * ey, v = x * nx + y * ny - d; if (v > 0 !== v0 > 0) cut.push(u + ((u0 - u) * v) / (v - v0)); u0 = u; v0 = v; }
      if (cut.length > 2) cut.sort((a, c) => a - c); else if (cut[0] > cut[1]) cut.reverse();
      for (let c = 0; c + 1 < cut.length; c += 2) for (let i = Math.max(0, Math.ceil((cut[c] - e) / w)), m = Math.min(n - 1, Math.floor((cut[c + 1] - e) / w)); i <= m; i++) if (out[i] < h) out[i] = h; } }
  return out;
}
/** The highest neighbour before bay b of n, out of against()'s list. */
export const before = (S, b, n) => { let h = 0; for (let i = Math.max(0, Math.floor((b / n) * (S.length - 1))), e = Math.min(S.length - 1, Math.ceil(((b + 1) / n) * (S.length - 1))); i <= e; i++) h = Math.max(h, S[i]); return h; };
/** The bays of the front of L m: as many as the kind of house wants, more of them where only a part of the wall is free. */
export function bays(S, L, want) { for (let n = want; n <= Math.max(want, Math.floor(L / 1.6)); n++) for (let b = 0; b < n; b++) if (!before(S, b, n)) return n; return 0; }
/** Which wall is the front: the one nearest a road it looks at, with room for a door no neighbour stands before; without a road near, the
 *  longest free one. pts: counter-clockwise; free: against() of each wall. → its number, or -1 (walled in on every side). */
export function frontOf(pts, free, roadD) {
  let best = -1, score = -Infinity;
  pts.forEach((A, i) => {
    const B = pts[(i + 1) % pts.length], L = Math.hypot(B.x - A.x, B.y - A.y); if (L < 1.6 || !bays(free[i], L, 1)) return;
    const nx = (B.y - A.y) / L, ny = -(B.x - A.x) / L, x = (A.x + B.x) / 2, y = (A.y + B.y) / 2, d = roadD(x + nx * 2, y + ny * 2), out = roadD(x, y) - d; // (out: 2 when it looks straight at the road)
    const l = (L * free[i].filter((h) => !h).length) / free[i].length, s = d < 45 ? 200 - d * 2 + out * 12 + Math.min(l, 6) : Math.min(l, 20); if (s > score) { score = s; best = i; }
  });
  return best;
}
/** The walls' shader: doors, shutters, windows with their depth, ledges, night windows. share: how many windows are lit at the hour
 *  (0…1; systems/sky.js). Every edge as wide as a pixel, and from afar each pattern goes over into its mean: nothing glitters. */
const SPOT = [(3 + 2.5 / 32) / 8, (3 + 4 / 32) / 8].map((v) => v.toFixed(9)); // (geom.js BARE: typical.test.mjs)
export function typicalFronts(m, share) {
  const f = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (s, r) => {
    f?.call(m, s, r); s.uniforms.uTfShare = share;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 front; varying vec2 vTf; flat varying vec2 vTfC; varying vec3 vTfP; varying vec3 vTfN;").replace("#include <uv_vertex>", `#include <uv_vertex>
if (front.x > 0.5) { // (its uv say where on the front it is: of the plain picture it takes the one bare spot, geom.js BARE)
#ifdef USE_MAP
vMapUv = vec2(${SPOT});
#endif
#ifdef USE_EMISSIVEMAP
vEmissiveMapUv = vec2(${SPOT});
#endif
}`).replace("#include <project_vertex>", `#include <project_vertex>
{ mat4 tfM = modelMatrix;
#ifdef USE_INSTANCING
tfM = modelMatrix * instanceMatrix;
#endif
vTf = front.x > 0.5 ? uv : vec2(0.0); vTfC = front; vTfP = (tfM * vec4(transformed, 1.0)).xyz; vTfN = mat3(tfM) * objectNormal; }`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\n${GLSL}`).replace("#include <lights_fragment_begin>", "tfFront(material, totalEmissiveRadiance);\n#include <lights_fragment_begin>");
    s.fragmentShader = s.fragmentShader.replace("void main() {", `${BODY}\nvoid main() {`);
  };
  m.customProgramCacheKey = () => `${key.call(m)}|typical`;
  return m;
}
const GLSL = `varying vec2 vTf; flat varying vec2 vTfC; varying vec3 vTfP; varying vec3 vTfN; uniform float uTfShare;
float tfH(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float tfBit(float v, float at, float n) { return float((int(v) >> int(at + 0.5)) & ((1 << int(n + 0.5)) - 1)); } // (v is whole; never v + 0.5: over 2^23 a float has no halves, and a side wall's odd code came out one too high, as another kind of house)
float tfBox(vec2 p, vec4 r, vec2 w) { vec2 a = smoothstep(r.xz - w, r.xz + w, p) * (1.0 - smoothstep(r.yw - w, r.yw + w, p)); return a.x * a.y; }
float tfN(vec2 p, float s) { vec2 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f); return mix(mix(tfH(vec3(i, s)), tfH(vec3(i + vec2(1.0, 0.0), s)), f.x), mix(tfH(vec3(i + vec2(0.0, 1.0), s)), tfH(vec3(i + 1.0, s)), f.x), f.y); }
/* wood that stands: a: m from the door's lower corner, s: the door. Fine grain near by, broad bands, worn and dirty at the foot */
vec3 tfWood(vec3 c, vec2 a, float s, vec2 w) {
  float bend = tfN(a * vec2(6.0, 1.4), s), fine = tfN(vec2(a.x * 95.0 + 5.0 * bend, a.y * 2.2), s + 1.0), band = tfN(vec2(a.x * 17.0 + 2.5 * bend, a.y * 0.8), s + 2.0), far = smoothstep(0.15, 0.6, w.x * 95.0);
  c *= 0.68 + 0.34 * mix(fine, 0.5, far) + 0.3 * band; float worn = smoothstep(0.55, 0.0, a.y) * (0.35 + 0.65 * tfN(a * vec2(9.0, 7.0), s + 3.0)); return mix(c, vec3(0.2, 0.17, 0.14), 0.5 * worn);
}
/* a raised panel R in a leaf: its upper edge in shade, its lower one in the light */
float tfPanel(vec2 q, vec4 R, vec2 w) { float t = R.w - q.y, b = q.y - R.z, l = min(q.x - R.x, R.y - q.x), i = tfBox(q, R + vec4(0.028, -0.028, 0.028, -0.028), w); return 1.0 + ((t < b && t < l ? 0.5 : b < l ? 1.35 : 0.78) - 1.0) * (tfBox(q, R, w) - i) - 0.07 * i; }
bool tfBoard(float seed, float i) { return tfH(vec3(seed, i, 12.0)) < 0.45; }
float tfLine(float x, float every, float wide, float w) { float q = abs(fract(x / every) - 0.5) * every; return mix(smoothstep(0.5 * every - 0.5 * wide - w, 0.5 * every - 0.5 * wide + w, q), wide / every, smoothstep(0.25, 0.6, w / every)); }`;
// t: 0 glass, 1 roller shutter, 2 folding steel, 3 panelled door, 4 timber leaves, 5 louvred shutters, 6 sheet door, 7 dark room (a loggia's back wall)
const BODY = `
struct TfO { vec4 r; float d; float t; float bars; };
void tfOpen(float kind, float door, float win, float side, float i, float st, float bw, float h, float db, float seed, out TfO A, out TfO B) {
  A = TfO(vec4(0.0), 0.0, -1.0, 0.0); B = A; float r0 = tfH(vec3(seed, i, st)), c = bw * 0.5;
  if (side > 1.5) { if (r0 < (kind > 2.5 && kind < 3.5 || kind > 4.5 && kind < 5.5 || kind > 6.5 ? 1.0 : side > 2.5 ? 0.8 : 0.38) && kind != 4.0) { float w = side > 2.5 ? min(c - 0.3, 0.5 + 0.25 * floor(seed / 86.0)) : 0.5; A = TfO(vec4(c - w, c + w, 0.95, min(2.15, h - 0.4)), 0.14, win > 1.5 && win < 2.5 && seed > 90.0 ? 5.0 : 0.0, 1.0); } return; }
  bool board = tfBoard(seed, i); if (kind < 1.5 && i > 0.5 && win < 0.5) win = 1.0;
  if (kind < 1.5 && i > 0.5 && tfH(vec3(seed, i, 3.0)) > 0.35) { door = floor(tfH(vec3(seed, i, 4.0)) * 4.0); win = 1.0 + floor(tfH(vec3(seed, i, 5.0)) * 3.0); /* (no door upstairs: balconies stand before bay 0 alone) */ seed = floor(tfH(vec3(seed, i, 6.0)) * 255.0); } // (one outline over several tube houses: each bay its own)
  if (kind < 1.5) {
    if (st < 0.5) {
      float top = min(h - 0.5, 3.1), m = min(0.35, bw * 0.08);
      if (door < 0.5) A = TfO(vec4(m, bw - m, 0.02, top), 0.16, 1.0, 0.0);
      else if (door < 1.5) A = TfO(vec4(m, bw - m, 0.02, min(top, 2.8)), 0.22, 2.0, 0.0);
      else if (door < 2.5) A = TfO(vec4(m, bw - m, 0.02, min(top, 2.7)), 0.2, 0.0, 2.0);
      else { float w = min(1.8, bw * 0.5), x = seed > 128.0 ? m + 0.1 : bw - m - 0.1 - w; A = TfO(vec4(x, x + w, 0.02, min(top, 2.5)), 0.18, 3.0, 0.0); float y0 = seed > 128.0 ? x + w + 0.35 : m + 0.15, y1 = seed > 128.0 ? bw - m - 0.1 : x - 0.35; if (y1 - y0 > 0.55) B = TfO(vec4(y0, y1, 0.95, min(top, 2.45)), 0.14, 0.0, 1.0); }
      if (B.t < 0.0 && !board && h - top > 0.95) B = TfO(vec4(m + 0.15, bw - m - 0.15, top + 0.3, min(h - 0.35, top + 0.75)), 0.12, 7.0, 3.0);
    } else {
      float top = min(h - 0.55, 2.45);
      if (win < 0.5) { float x = c - 1.15 + 0.3 * (tfH(vec3(seed, 5.0, 1.0)) - 0.5); A = TfO(vec4(x, x + 0.9, 0.05, top), 0.16, 3.0, 0.0); B = TfO(vec4(x + 1.15, min(bw - 0.25, x + 2.35), 0.9, top), 0.14, 0.0, 1.0); }
      else if (win < 1.5) { float w = min(1.4, c - 0.35); A = TfO(vec4(c - w, c + w, 0.6, top), 0.15, 0.0, 0.0); }
      else if (win < 2.5) { float w = min(1.05, bw * 0.3), g = max(0.2, (bw - 2.0 * w) / 3.0); A = TfO(vec4(g, g + w, 0.9, top), 0.15, seed > 90.0 ? 5.0 : 0.0, 1.0); B = A; B.r.xy += w + g; }
      else { A = TfO(vec4(0.3, bw - 0.3, 0.05, h - 0.35), 0.9, 7.0, 4.0); }
    }
  } else if (kind < 2.5) {
    float top = min(h - 0.4, 2.3); bool mid = abs(i - db) < 0.5;
    if (mid && st < 0.5) { float w = min(1.05, c - 0.2); A = TfO(vec4(c - w, c + w, 0.02, top), 0.18, door < 3.5 ? 3.0 : 4.0, 0.0); }
    else { float w = min(0.6, c - 0.25); A = TfO(vec4(c - w, c + w, 0.85, min(top, 2.15)), 0.14, win > 3.5 ? 5.0 : 0.0, 1.0); }
  } else if (kind < 3.5) {
    if (st < 0.5) { if (abs(i - db) < 0.5) A = TfO(vec4(c - 1.1, c + 1.1, 0.02, 2.5), 0.5, 0.0, 2.0); else A = TfO(vec4(0.3, bw - 0.3, 0.02, 2.8), 0.16, r0 < 0.7 ? 1.0 : 0.0, 0.0); }
    else if (mod(i + floor(seed / 37.0), 2.0) < 0.5) A = TfO(vec4(0.35, bw - 0.35, 0.05, h - 0.35), 1.1, 7.0, 4.0);
    else { A = TfO(vec4(c - 0.8, c + 0.8, 0.85, min(2.35, h - 0.45)), 0.15, 0.0, seed > 128.0 ? 1.0 : 0.0); }
  } else if (kind < 4.5) {
    if (abs(i - db) < 0.5 && st < 0.5) A = TfO(vec4(c - 1.9, c + 1.9, 0.02, min(h - 0.4, 4.2)), 0.2, 6.0, 0.0);
    else A = TfO(vec4(0.5, bw - 0.5, h - 1.5, h - 0.7), 0.08, 0.0, 0.0);
  } else if (kind < 5.5) {
    if (st < 0.5 && abs(i - db) < 0.5) A = TfO(vec4(0.2, bw - 0.2, 0.02, min(h - 0.6, 2.9)), 0.4, 0.0, 2.0);
    else A = TfO(vec4(win < 1.5 ? 0.02 : 0.45, bw - (win < 1.5 ? 0.02 : 0.45), st < 0.5 ? 0.5 : 0.9, h - 0.55), 0.14, 0.0, 0.0);
  } else if (kind < 6.5) {
    if (abs(i - db) < 0.5 && st < 0.5) A = TfO(vec4(c - 0.45, c + 0.45, 0.02, min(h - 0.25, 2.05)), 0.08, 6.0, 0.0);
    else if (r0 < 0.5) A = TfO(vec4(c - 0.35, c + 0.35, 1.2, min(h - 0.3, 1.9)), 0.1, 0.0, 1.0);
  } else { A = TfO(vec4(0.18, bw - 0.18, 0.05, h - 0.5), 1.9, 8.0, st > 0.5 ? 4.0 : 0.0); }
}
/* one opening: what is seen in it, k how much of the pixel is in it. p: m in the bay and over the floor, V: how far the eye's ray goes sideways a metre deeper */
vec3 tfFill(TfO o, vec2 p, vec2 V, vec2 w, vec3 wall, vec3 lit, vec3 id, inout vec3 glow, inout float rough, float k) {
  vec4 r = o.r; vec2 q = p + V * o.d; float in1 = tfBox(q, r, w + 0.004), wd = r.y - r.x, ht = r.w - r.z, h1 = tfH(id + 3.0), h2 = tfH(id + 11.0);
  vec3 reveal = wall * (q.y > r.w ? 0.42 : q.y < r.z ? 1.02 : (q.x > r.y) == (sin(id.z) > 0.0) ? 0.86 : 0.6); vec2 a = q - r.xz; float mw = max(w.x, w.y); vec3 c;
  bool paned = o.t < 0.5; vec2 e = min(a, vec2(wd, ht) - a);
  if (o.t > 6.5) { // a loggia, a gallery, a vent: the wall behind with a door and a window in it, in the shade
    c = wall * 0.5; if (o.bars > 3.5 || o.t > 7.5) { float dx = o.t > 7.5 ? 0.25 : 0.2 + 0.3 * h1 * wd; vec4 D = vec4(dx, dx + 0.9, 0.0, 2.1), G = vec4(dx + 1.15, max(dx + 1.2, wd - 0.25), 0.85, 2.1);
      float kd = tfBox(a, D, w), kg = tfBox(a, G, w); c = mix(c, mix(vec3(0.16, 0.09, 0.05), vec3(0.2, 0.26, 0.24), step(0.5, h2)), kd); c = mix(c, vec3(0.045, 0.055, 0.06), kg); paned = false;
      float on = step(tfH(id), uTfShare * 0.55); glow += lit * on * k * in1 * kg * 0.55; glow += lit * on * k * in1 * 0.06; }
    else c = vec3(0.03);
  } else if (o.t > 5.5) { c = mix(vec3(0.22, 0.27, 0.28), vec3(0.09, 0.17, 0.25), h1) * (0.75 + 0.35 * tfLine(a.x, 0.25, 0.1, w.x)); c *= 1.0 - 0.6 * tfLine(a.x - wd * 0.5 + 25.0 * wd, wd * 0.5, 0.03, w.x); rough = 0.55; }
  else if (o.t > 4.5) { c = (h2 < 0.45 ? vec3(0.06, 0.16, 0.1) : h2 < 0.75 ? vec3(0.17, 0.08, 0.035) : vec3(0.1, 0.17, 0.22)); float leaf = wd * 0.5, u = mod(a.x, leaf); if (h2 >= 0.45 && h2 < 0.75) c = tfWood(c, a + vec2(0.0, 0.6), id.x + floor(a.x / leaf) * 7.0, w); c *= 0.62 + 0.55 * (1.0 - tfLine(a.y, 0.075, 0.03, w.y)); c = mix(c * 1.25, c, tfBox(vec2(u, a.y), vec4(0.06, leaf - 0.06, 0.07, ht - 0.07), w)); c *= 1.0 - 0.75 * tfLine(a.x + leaf * 0.5, leaf, 0.015, w.x); rough = 0.6; }
  else if (o.t > 3.5) { float leaf = wd * 0.25, u = mod(a.x, leaf); c = mix(vec3(0.15, 0.065, 0.028), vec3(0.24, 0.12, 0.05), h1) * (0.9 + 0.2 * tfH(vec3(floor(a.x / 0.09), id.x, 2.0))); c = tfWood(c, a, id.x + floor(a.x / leaf) * 7.0, w); c *= tfPanel(vec2(u, a.y), vec4(0.09, leaf - 0.09, 0.15, 0.9), w) * tfPanel(vec2(u, a.y), vec4(0.09, leaf - 0.09, 1.05, ht - 0.15), w); c *= 1.0 - 0.8 * tfLine(a.x + leaf * 0.5, leaf, 0.015, w.x); rough = 0.5; }
  else if (o.t > 2.5) { float n = wd > 1.3 ? 2.0 : 1.0, leaf = wd / n, u = mod(a.x, leaf); c = h2 < 0.4 ? vec3(0.17, 0.085, 0.04) : h2 < 0.7 ? vec3(0.34, 0.36, 0.36) : vec3(0.1, 0.16, 0.19); float gl = tfBox(vec2(u, a.y), vec4(0.14, leaf - 0.14, ht * 0.48, ht - 0.16), w); if (h2 < 0.4) c = tfWood(c, a, id.x + floor(a.x / leaf) * 7.0, w); c *= tfPanel(vec2(u, a.y), vec4(0.14, leaf - 0.14, 0.25, ht * 0.42), w); if (h1 < 0.6) c = mix(c, vec3(0.05, 0.06, 0.065), gl); else c *= tfPanel(vec2(u, a.y), vec4(0.14, leaf - 0.14, ht * 0.48, ht - 0.16), w); c *= 1.0 - 0.75 * tfLine(a.x + leaf * 0.5, leaf, 0.015, w.x); rough = 0.45; }
  else if (o.t > 1.5) { c = h1 < 0.45 ? vec3(0.1, 0.2, 0.3) : h1 < 0.7 ? vec3(0.13, 0.24, 0.17) : vec3(0.3, 0.3, 0.29); float x = tfLine(a.x, 0.11, 0.035, w.x), d1 = tfLine(a.x + a.y * 0.55, 0.32, 0.018, mw), d2 = tfLine(a.x - a.y * 0.55, 0.32, 0.018, mw); c = mix(vec3(0.035), c, clamp(0.3 + x + 0.5 * (d1 + d2), 0.0, 1.0)); rough = 0.5; }
  else if (o.t > 0.5) { c = h1 < 0.5 ? vec3(0.42, 0.43, 0.42) : h1 < 0.75 ? vec3(0.24, 0.32, 0.38) : vec3(0.46, 0.43, 0.36); c *= 0.72 + 0.4 * (1.0 - tfLine(a.y, 0.085, 0.032, w.y)); c = mix(c * 0.55, c, smoothstep(0.0, 0.16, a.y)); c *= smoothstep(-0.05, 0.35, ht - a.y) * 0.45 + 0.55; rough = 0.4; }
  else { // glass: a frame, its bars, and behind it a curtain or a dark room
    float cols = max(2.0, floor(wd / 0.8 + 0.5)), leaf = wd / cols; vec3 fr = h2 < 0.45 ? vec3(0.62, 0.62, 0.6) : h2 < 0.75 ? vec3(0.09, 0.1, 0.11) : vec3(0.2, 0.11, 0.055); vec2 deep = q + V * 0.35 - r.xz; float curtain = h1 < 0.5 ? smoothstep(0.0, 0.05, abs(deep.x - wd * 0.5) - wd * (0.12 + 0.3 * h2)) : 0.0;
    c = mix(vec3(0.028, 0.034, 0.038), mix(vec3(0.42, 0.38, 0.3), vec3(0.22, 0.27, 0.3), h2) * (0.8 + 0.2 * sin(deep.x * 40.0)), curtain * 0.6); float on = step(tfH(id), uTfShare * 0.6); glow += lit * on * k * in1 * (0.45 + 0.5 * h1) * mix(1.0, 0.6, curtain);
    float bar = max(tfLine(a.x + leaf * 0.5, leaf, 0.05, w.x), 1.0 - tfBox(a, vec4(0.055, wd - 0.055, 0.055, ht - 0.055), w)); if (ht > 1.7) bar = max(bar, 1.0 - smoothstep(0.025 - w.y, 0.025 + w.y, abs(a.y - ht + 0.45))); c = mix(c, fr, bar); glow *= 1.0 - 0.8 * bar * k; rough = mix(0.12, 0.5, bar);
  }
  c = mix(reveal, c, in1); c *= mix(0.62, 1.0, smoothstep(0.0, 0.3, r.w - p.y)); // (the lintel's shade)
  if (o.bars > 0.5) { // before it, in the wall's own plane: a grille, a balustrade, a vent's blocks
    vec2 b = p - r.xz; float g = 0.0; vec3 bc = h2 < 0.5 ? vec3(0.52, 0.52, 0.5) : vec3(0.07, 0.08, 0.08);
    if (o.bars < 1.5) g = max(tfLine(b.x, 0.13, 0.016, w.x), tfLine(b.y + 0.2, 0.42, 0.02, w.y)); else if (o.bars < 2.5) g = 0.0;
    else if (o.bars < 3.5) { g = 1.0 - (1.0 - tfLine(b.x, 0.19, 0.055, w.x)) * (1.0 - tfLine(b.y, 0.19, 0.055, w.y)); bc = wall * 0.95; }
    else { float solid = step(0.62, h2), y = 1.0 - smoothstep(0.95 - w.y, 0.95 + w.y, b.y); g = y * max(solid, max(tfLine(b.x, 0.12, 0.022, w.x), smoothstep(0.87 - w.y, 0.87 + w.y, b.y))); if (solid > 0.5) bc = wall * 0.97; }
    c = mix(c, bc, g); glow *= 1.0 - g * k; rough = mix(rough, 0.6, g);
  }
  return c;
}
#define tfFront(M, E) { float tfA = vTfC.x, tfB = vTfC.y; if (tfA > 0.5 && abs(vTfN.y) < 0.5) { float tfR = -1.0; vec3 tfE = vec3(0.0), tfC = tfWall(M.diffuseColor, tfA, tfB, tfE, tfR); M.diffuseColor = tfC; if (tfR > 0.0) normal = nonPerturbedNormal; /* (no plaster grain on glass or a door) */ TF_ROUGH(M, tfR) E += tfE * emissive.r; } }
#ifdef STANDARD
#define TF_ROUGH(M, R) M.diffuseContribution = M.diffuseColor * (1.0 - metalnessFactor); if (R > 0.0) M.roughness = max(R, 0.0525); // (the light falls on diffuseContribution; diffuseColor alone shows next to nothing)
#else
#define TF_ROUGH(M, R)
#endif
vec3 tfWall(vec3 wall, float A, float B, inout vec3 glow, inout float rough) {
  float kind = tfBit(A, 0.0, 3.0), door = tfBit(A, 3.0, 3.0), win = tfBit(A, 6.0, 3.0), seed = tfBit(A, 11.0, 8.0), db = tfBit(A, 19.0, 5.0), side = tfBit(B, 0.0, 2.0), bw = tfBit(B, 2.0, 7.0) * 0.1, hu = tfBit(B, 15.0, 5.0) * 0.1 + 2.2, g0 = tfBit(B, 9.0, 6.0) / 24.0, h0 = g0 * hu, vy = vTf.y < g0 ? vTf.y / g0 : 1.0 + vTf.y - g0, low = tfBit(B, 20.0, 4.0);
  wall *= vTf.y < 0.0 ? 0.78 : mix(0.86, 1.0, min(vy, 1.0)); /* (dirt and shade at the foot) */ float i = floor(vTf.x), st = floor(vy), h = st < 0.5 ? h0 : hu; vec2 p = vec2((vTf.x - i) * bw, (vy - st) * h), w = max(vec2(fwidth(vTf.x) * bw, fwidth(vTf.y) * hu), vec2(0.0015)) * 0.7; if (kind == 1.0 && side == 1.0 && i > 0.5) { vec3 q = 0.62 + 0.76 * vec3(tfH(vec3(seed, i, 8.0)), tfH(vec3(seed, i, 10.0)), tfH(vec3(seed, i, 9.0))); wall *= q * (0.85 + 0.25 * tfH(vec3(seed, i, 11.0))) / dot(q, vec3(0.3333)); } vec3 c = wall;
  // the storeys' ledges, the works' sheets, a tiled foot of a town house
  if (kind == 4.0) c *= 0.86 + 0.2 * tfLine(vTf.x * bw, 0.22, 0.09, w.x);
  else if (side > 0.5) { float l = st > 0.5 ? smoothstep(0.17 + w.y, 0.17 - w.y, p.y) : 0.0; c *= 1.0 + 0.09 * l; c *= 1.0 - 0.3 * min(1.0, 0.05 / w.y) * smoothstep(0.05 + w.y, 0.0, abs(p.y + 0.03 - h)) ; } // (thinner than a pixel it is as much paler: a full dark line a storey was check 253's dots)
  if (kind == 1.0 && (side < 0.5 || side == 2.0) && mod(seed * 13.0, 100.0) < 35.0) { // (typical.js bare(): brick nobody plastered)
    float X = vTf.x * bw, row = floor(p.y / 0.08), sh = mod(row, 2.0) * 0.11, joint = max(tfLine(p.y + 0.04, 0.08, 0.014, w.y), tfLine(X + sh, 0.22, 0.014, w.x)); c *= mix(0.86 + 0.26 * tfH(vec3(floor((X + sh) / 0.22), row, seed)), 0.99, smoothstep(0.1, 0.4, w.x / 0.22)); c = mix(c, vec3(0.3, 0.28, 0.25), joint * 0.75); }
  if (side > 0.5 && kind == 1.0) c *= 1.0 - 0.35 * tfBox(vec2(p.x, 0.5), vec4(bw - 0.075, bw - 0.02, 0.0, 1.0), w); // (a rain pipe at the bay's end)
  if (side < 0.5 || vy < 0.0 || st < low - 0.5) return c;
  vec3 N = normalize(vTfN), T = vec3(N.z, 0.0, -N.x), eye = vTfP - cameraPosition; float dn = max(-dot(eye, N), 0.05); vec2 V = clamp(vec2(dot(eye, T), eye.y) / dn, -4.0, 4.0); // (T: along the wall as its vertices run)
  TfO a, b; tfOpen(kind, door, win, side, i, st, bw, h, db, seed, a, b); vec3 id = vec3(seed, i + st * 13.0, st), lit = tfH(id + 7.0) < 0.55 ? vec3(1.0, 0.72, 0.42) : tfH(id + 7.0) < 0.85 ? vec3(1.0, 0.86, 0.66) : vec3(0.74, 0.87, 1.0);
  for (int n = 0; n < 2; n++) { TfO o = a; if (n == 1) { o = b; id.y += 97.0; } if (o.t < -0.5 || o.r.y - o.r.x < 0.3 || o.r.w - o.r.z < 0.3) continue; float k = tfBox(p, o.r, w); vec4 rim = o.r + vec4(-0.07, 0.07, -0.07, 0.07); if (kind != 4.0 && o.r.z > 0.3) c = mix(c, c * 1.12, tfBox(p, rim, w) * (1.0 - k)); if (k > 0.0) c = mix(c, tfFill(o, p, V, w, wall, lit, id, glow, rough, k), k); }
  float faint = max(smoothstep(0.1, 0.28, w.x / bw), smoothstep(0.1, 0.28, w.y / h)); // (openings under some two pixels go over into the front's mean, as much darker as they cover of it: each was a dark dot that came and went)
  if (faint > 0.0) { float s = side > 1.5 ? 0.07 : kind == 4.0 ? 0.1 : kind == 5.0 ? 0.45 : 0.27; /* (one share for the whole front: bay by bay a block of flats turned into stripes) */ c = mix(c, mix(wall, wall * 0.2 + 0.03, s), faint); if (rough > 0.0) rough = mix(rough, 0.9, faint); }
  if (kind == 1.0 && side == 1.0 && st < 0.5) { // a shop's board with nothing on it, a metre's box
    if (tfBoard(seed, i)) { vec4 R = vec4(0.2, bw - 0.2, min(h - 0.5, 3.1) + 0.08, h - 0.06); float k = tfBox(p, R, w), q = tfH(vec3(seed, i, 13.0)); vec3 bc = q < 0.22 ? vec3(0.36, 0.05, 0.04) : q < 0.44 ? vec3(0.04, 0.13, 0.32) : q < 0.6 ? vec3(0.05, 0.22, 0.1) : q < 0.78 ? vec3(0.55, 0.4, 0.08) : vec3(0.52, 0.52, 0.49); c = mix(c, mix(bc * 0.5, bc, tfBox(p, R + vec4(0.05, -0.05, 0.05, -0.05), w)), k); glow *= 1.0 - k; }
    float my = min(2.05, h - 0.5); vec4 M = vec4(bw - max(0.18, min(0.35, bw * 0.08) - 0.03), bw - 0.05, my - 0.35, my); vec2 mq = p - vec2(0.5 * (M.x + M.y), my - 0.12); float r = length(mq), aa = max(w.x, w.y); // (the metre: its cable down from the lines, its shade, a box with a lid, the round glass)
    c = mix(c, vec3(0.05), tfBox(p, vec4(M.y - 0.045, M.y - 0.022, my, h), w)); c *= 1.0 - 0.4 * tfBox(p, M + vec4(-0.03, 0.0, -0.045, -0.02), w); c = mix(c, vec3(0.17, 0.185, 0.19), tfBox(p, M, w)); c *= tfPanel(p, M, w); c *= 1.0 - 0.6 * tfBox(p, vec4(M.x, M.y, my - 0.225, my - 0.215), w);
    c = mix(c, vec3(0.42, 0.43, 0.42), smoothstep(0.066 + aa, 0.066 - aa, r)); c = mix(c, vec3(0.06, 0.075, 0.08), smoothstep(0.052 + aa, 0.052 - aa, r)); }
  if (side == 1.0 && st < 0.5 && abs(i - db) < 0.5) { // the mark "not measured yet": one small hatched plate low beside the door
    vec4 R = vec4(0.05, 0.27, 0.42, 0.57); float k = tfBox(p, R, w); c = mix(c, mix(vec3(0.42, 0.41, 0.37), vec3(0.12, 0.12, 0.11), tfLine(p.x + p.y, 0.07, 0.03, max(w.x, w.y))), k); }
  return c;
}`;
