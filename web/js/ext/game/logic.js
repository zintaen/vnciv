// Role-play mode (phase G0): the pure parts, no DOM and no three.js (game.test.mjs runs them in node).
// Everything that moves is a function of (time, seed), like the 2D layers: the same second shows the same scene on
// every screen, and nothing accumulates state frame to frame.
import { rng, haversineKm, stroll, strolling, lonLatToMap, EARTH_KM } from "../../core/util.js";
export { rng };

export const CITIES = ["hcm", "hn", "dn"]; // the scenes served with the site (G2's manifest lists all 65)
/** A scene id as the manifest writes them (a slug); checked against the manifest before use. */
export const cityId = (v) => (typeof v === "string" && /^[a-z0-9][a-z0-9-]{1,39}$/.test(v) ? v : null);
export const STORE = "vnciv-game";

// --- the avatar look: 6 hex digits [hair, outfit, hat, skin, colour, build] ----------------------------------------
export const LOOK = {
  hair: ["Short", "Long", "Bun", "Curly", "Shaved"],
  outfit: ["Áo dài", "Áo bà ba", "T-shirt", "Shirt", "Jacket"],
  hat: ["None", "Nón lá", "Helmet", "Cap"],
  skin: ["#f1c9a5", "#dcae84", "#b98460", "#8d5a3b"],
  colour: ["#c0392b", "#e6b422", "#2e86c1", "#1e8449", "#f5f0e6", "#7d3c98", "#1b2631", "#e67e22"],
  build: ["Slim", "Medium", "Broad"],
};
const PARTS = ["hair", "outfit", "hat", "skin", "colour", "build"];
export function encodeLook(o) {
  return PARTS.map((k) => Math.max(0, Math.min(LOOK[k].length - 1, o?.[k] | 0)).toString(16)).join("");
}
export function decodeLook(s) {
  const out = {};
  PARTS.forEach((k, i) => {
    const v = parseInt(String(s || "")[i] || "0", 16);
    out[k] = Number.isInteger(v) && v < LOOK[k].length ? v : 0;
  });
  return out;
}
/** A display name the server will accept (worker/presence.js cleanName; keep the two in step). */
export function nameOk(s) {
  if (typeof s !== "string") return false;
  const n = s.normalize("NFC").replace(/\s+/g, " ").trim(), len = [...n].length;
  return len >= 2 && len <= 20 && /^[\p{L}\p{M}\p{N} .'_-]+$/u.test(n) && !/https?|www\.|\.(com|net|vn|org)\b/i.test(n);
}

// --- local save (character, stamps): localStorage only; the server never sees age, generation or old home ---------
export function loadSave(storage) {
  try {
    const s = JSON.parse(storage?.getItem(STORE) || "null");
    if (s && s.v === 1) return { char: s.char || null, stamps: s.stamps || {}, city: cityId(s.city), pos: posOk(s.pos, cityId(s.city)) };
  } catch { /* blocked or broken: start fresh */ }
  return { char: null, stamps: {}, city: null, pos: null };
}
/** Where the player stood in their scene ({x, y, yaw} in local metres), kept only when it belongs to `city`. */
const posOk = (p, city) => (p && city && p.city === city && [p.x, p.y, p.yaw].every(Number.isFinite) && Math.abs(p.x) < 1e5 && Math.abs(p.y) < 1e5 ? { city, x: p.x, y: p.y, yaw: p.yaw } : null);
export function saveSave(storage, s) {
  try { storage?.setItem(STORE, JSON.stringify({ v: 1, char: s.char, stamps: s.stamps, city: s.city, pos: s.pos || null })); } catch { /* private mode */ }
}
/** Stamp key k once; true when it is new. */
export function stamp(save, k, now = Date.now()) {
  if (save.stamps[k]) return false;
  save.stamps[k] = now;
  return true;
}

// --- random and paths ---------------------------------------------------------------------------------------------
/** A flat [x0, y0, x1, y1, …] line → {pts, cum (length at each vertex), len}. */
export function pathOf(flat, from = 0) {
  const pts = [], cum = [0];
  for (let i = from; i + 1 < flat.length; i += 2) pts.push(flat[i], flat[i + 1]);
  for (let i = 2; i < pts.length; i += 2) cum.push(cum.at(-1) + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
  return { pts, cum, len: cum.at(-1) };
}
/** Point at distance s along a path (clamped), into out = [x, y, heading (rad, 0 = +x)]. */
export function along(p, s, out = [0, 0, 0]) {
  const { pts, cum, len } = p;
  s = Math.max(0, Math.min(len, s));
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
  const seg = cum[hi] - cum[lo] || 1, f = (s - cum[lo]) / seg;
  const x0 = pts[lo * 2], y0 = pts[lo * 2 + 1], x1 = pts[hi * 2], y1 = pts[hi * 2 + 1];
  out[0] = x0 + (x1 - x0) * f; out[1] = y0 + (y1 - y0) * f; out[2] = Math.atan2(y1 - y0, x1 - x0);
  return out;
}

// --- moving things (illustrative: counts from road class and length, not traffic data) -----------------------------
const SPACING = [45, 60, 80, 110, 220]; // metres between vehicles by road class 0..4
const SPEED = [11, 9, 8, 7, 5]; // m/s
const ekey = (x, y) => `${Math.round(x)},${Math.round(y)}`;
/** Road rows (classes ≤ 4) by the end points they share (rounded to 1 m): the junctions extendRow() drives through. */
export function roadEnds(roads) {
  const m = new Map();
  for (const r of roads || []) if (r[0] <= 4 && r.length >= 5) for (const i of [1, r.length - 2]) { const k = ekey(r[i], r[i + 1]); (m.get(k) || m.set(k, []).get(k)).push(r); }
  return m;
}
/**
 * G1.7: a short row continued through the junctions at its ends, so a vehicle on it drives on instead of turning round
 * after a few metres: at each end the row meeting there that goes on straightest (within 60°) is joined, again and
 * again (up to 6 joins), until the path is `min` m long or no row goes on. → a new row [cls, x0, y0, …] (or `row`).
 */
export function extendRow(row, ends, min = 160) {
  let pts = row.slice(1), len = pathOf(pts).len;
  const used = new Set([row]);
  for (let hop = 0; hop < 6 && len < min; hop++) {
    let grew = false;
    for (const back of [false, true]) {
      if (len >= min) break;
      const n = pts.length, [ex, ey, px, py] = back ? [pts[0], pts[1], pts[2], pts[3]] : [pts[n - 2], pts[n - 1], pts[n - 4], pts[n - 3]];
      const dl = Math.hypot(ex - px, ey - py) || 1, dx = (ex - px) / dl, dy = (ey - py) / dl;
      let best = null, bc = 0.5;
      for (const r of ends.get(ekey(ex, ey)) || []) {
        if (used.has(r)) continue;
        const atStart = ekey(r[1], r[2]) === ekey(ex, ey), q = atStart ? r.slice(1) : reverseRow(r.slice(1));
        const L = Math.hypot(q[2] - q[0], q[3] - q[1]) || 1, c = ((q[2] - q[0]) * dx + (q[3] - q[1]) * dy) / L;
        if (c > bc) { bc = c; best = [r, q]; }
      }
      if (!best) continue;
      used.add(best[0]); grew = true;
      pts = back ? [...reverseRow(best[1]), ...pts.slice(2)] : [...pts, ...best[1].slice(2)];
      len = pathOf(pts).len;
    }
    if (!grew) break;
  }
  return pts.length === row.length - 1 ? row : [row[0], ...pts];
}
function reverseRow(q) { const o = []; for (let i = q.length - 2; i >= 0; i -= 2) o.push(q[i], q[i + 1]); return o; }
/**
 * Vehicles on roads: [{p (path), off, v (signed speed), kind (0 motorbike, 1 car, 2 bus), lane}], capped at `cap`,
 * the busiest classes first. Deterministic for a seed. `ends` (roadEnds of every road): rows under 160 m drive on
 * through their junctions (extendRow); the count still comes from the row's own length.
 */
export function planVehicles(roads, seed, cap, k = 1, ends = null) { // k: spacing × k (G1.6: denser near the player)
  const r = rng(seed), out = [];
  const sorted = roads.map((row, i) => ({ row, i })).filter((o) => o.row[0] <= 4).sort((a, b) => a.row[0] - b.row[0]);
  for (const { row } of sorted) {
    const cls = row[0], own = pathOf(row, 1).len;
    if (own < (k < 1 ? 15 : 30)) continue;
    const p = ends && own < 160 ? pathOf(extendRow(row, ends), 1) : pathOf(row, 1);
    const n = Math.floor(own / (SPACING[cls] * k));
    for (let k = 0; k < n && out.length < cap; k++) {
      const dir = r() < 0.5 ? 1 : -1, x = r();
      out.push({ p, off: r() * p.len, v: dir * SPEED[cls] * (0.75 + r() * 0.5), kind: x < 0.78 ? 0 : x < 0.97 || cls > 2 ? 1 : 2, lane: dir * (cls <= 1 ? 3.2 : 1.8) });
    }
    if (out.length >= cap) break;
  }
  return out;
}
/** Where vehicle o is at time t (s): ping-pong along its path so nothing jumps. out = [x, y, heading]. */
export function vehicleAt(o, t, out = [0, 0, 0]) {
  const L = o.p.len, d = ((o.off + o.v * t) % (2 * L) + 2 * L) % (2 * L);
  const fwd = d < L;
  along(o.p, fwd ? d : 2 * L - d, out);
  // heading = the way it moves along the path: s grows on the out leg when v > 0, shrinks when v < 0 (a heading taken
  // from the leg alone drove half the vehicles, boats and river ducks backwards)
  if (fwd !== o.v > 0) out[2] += Math.PI;
  const side = Math.abs(o.lane); // keep to the right of the direction of travel
  out[0] += Math.sin(out[2]) * side; out[1] -= Math.cos(out[2]) * side;
  return out;
}
/** People around a point (a market, a landmark): n walkers circling within radius rad, seeded. */
export function planCrowd(x, y, n, rad, seed) {
  const r = rng(seed), out = [];
  for (let k = 0; k < n; k++) out.push({ x, y, a: r() * 6.283, rad: rad * (0.3 + r() * 0.7), w: (r() < 0.5 ? -1 : 1) * (0.05 + r() * 0.1), ph: r() * 6.283 });
  return out;
}
/** A circling walker at t → out [x, y, heading, speed m/s]. The loop breathes (radius ±15 %), so the heading is that of
 *  the true velocity (tangent plus the radial drift), not the bare tangent: nobody walks sideways. */
export function walkerAt(o, t, out = [0, 0, 0, 0]) {
  const a = o.a + o.w * t, q = t * 0.7 + o.ph, r = o.rad * (1 + 0.15 * Math.sin(q)), dr = o.rad * 0.105 * Math.cos(q);
  const c = Math.cos(a), s = Math.sin(a), vx = dr * c - r * o.w * s, vy = dr * s + r * o.w * c;
  out[0] = o.x + c * r; out[1] = o.y + s * r;
  out[3] = Math.hypot(vx, vy);
  out[2] = out[3] > 1e-6 ? Math.atan2(vy, vx) : a + (o.w < 0 ? -Math.PI / 2 : Math.PI / 2);
  return out;
}
/** An animal's stroll round its spot (o: x, y, a, rad, w (sign = way round), ph; core/util stroll): of every P s it
 *  stands P − W s (grazing, pecking), then walks W s at v m/s along the circle (radius ≥ 1 m), never
 *  back. → out [x, y, heading (along the way it walks), speed (v walking, else 0)]. */
/** How each animal strolls (animalAt): [cycle P s, walking W s of it, pace m/s]: a buffalo grazes 12 s then ambles 4 s;
 *  a dog pads about; hens peck, then a few steps; ducks paddle on; an egret mostly stands. */
export const STROLL = { buffalo: [16, 4, 0.5], dog: [8, 3, 0.7], chicken: [5, 1.5, 0.4], duck: [1, 1, 0.3], egret: [14, 2, 0.3] };
export function animalAt(o, t, P, W, v, out = [0, 0, 0, 0]) {
  const R = Math.max(1, o.rad), dir = o.w < 0 ? -1 : 1, u = t + o.ph * P, a = o.a + (dir * v * stroll(u, P, W)) / R;
  out[0] = o.x + Math.cos(a) * R; out[1] = o.y + Math.sin(a) * R; out[2] = a + (dir * Math.PI) / 2;
  out[3] = strolling(u, P, W) ? v : 0;
  return out;
}

// --- the player ---------------------------------------------------------------------------------------------------
/** Joystick: pointer offset (dx, dy) from its centre, radius R → [x, y] in -1..1 (dead zone 12 %), y up = forward. */
export function stick(dx, dy, R) {
  let x = dx / R, y = -dy / R;
  const m = Math.hypot(x, y);
  if (m < 0.12) return [0, 0];
  if (m > 1) { x /= m; y /= m; }
  return [x, y];
}
/** One step: input [right, forward] in -1..1 relative to the camera yaw → new [x, y, heading], kept inside ±half. A player
 * already outside (got off a vehicle beyond the square) is never pulled in: an axis only may not go further out. */
export function step(x, y, input, yaw, speed, dt, half) {
  const [ix, iy] = input;
  if (!ix && !iy) return null;
  // camera looks along (sin yaw, cos yaw) in the x-east / y-north plane
  const fx = Math.sin(yaw), fy = Math.cos(yaw), rx = Math.cos(yaw), ry = -Math.sin(yaw);
  let vx = fx * iy + rx * ix, vy = fy * iy + ry * ix;
  const m = Math.hypot(vx, vy) || 1;
  if (m > 1) { vx /= m; vy /= m; }
  const lx = Math.max(half - 5, Math.abs(x)), ly = Math.max(half - 5, Math.abs(y));
  return [Math.max(-lx, Math.min(lx, x + vx * speed * dt)), Math.max(-ly, Math.min(ly, y + vy * speed * dt)), Math.atan2(vx, vy)];
}
/** The nearest of items [{x, y}] within maxD of (x, y), or null. */
export function nearest(items, x, y, maxD) {
  let best = null, bd = maxD;
  for (const it of items) { const d = Math.hypot(it.x - x, it.y - y); if (d < bd) { bd = d; best = it; } }
  return best;
}
/** Where a player starts: the main-road vertex (class ≤ 3) nearest the city's centre, else the centre. */
export function startAt(C) {
  let best = [0, 0], bd = Infinity;
  for (const r of C.roads || []) {
    if (r[0] > 3) continue;
    for (let i = 1; i + 1 < r.length; i += 2) { const d = Math.hypot(r[i], r[i + 1]); if (d < bd) { bd = d; best = [r[i], r[i + 1]]; } }
  }
  return best;
}
/** Bilinear terrain height at local (x, y) from {n, step_m, z} (row-major from the south-west corner at -half). */
export function heightAt(ter, half, x, y) {
  if (!ter?.z?.length) return 0;
  const n = ter.n, gx = Math.max(0, Math.min(n - 1.001, (x + half) / ter.step_m)), gy = Math.max(0, Math.min(n - 1.001, (y + half) / ter.step_m));
  const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j, z = ter.z;
  const a = z[j * n + i], b = z[j * n + i + 1], c = z[(j + 1) * n + i], d = z[(j + 1) * n + i + 1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}
const FRAMES = new WeakMap();
/** C14: a scene's frame against the atlas map. Scenes are cut in equirectangular metres about their origin (game_city.py:
 *  x east, y north); the map (the country layer, the street tiles, the travel legs) is Albers, turned from that by the
 *  grid convergence and scaled a little. → {a, b, c, d, tx, ty, toM(x, y) → map metres [(mx − map.x)·m, (map.y − my)·m],
 *  toL(X, Y) → local}: an affine fit over the square (central differences at ±half_m), exact at the origin, a few
 *  centimetres off at the edge; the plain scaling when the scene has no origin. */
export function frameOf(city) {
  let f = FRAMES.get(city);
  if (f) return f;
  const m = city.map.m_per_unit || 200, o = city.origin;
  let a = 1, b = 0, c = 0, d = 1, tx = 0, ty = 0;
  if (o && Number.isFinite(o.lon) && Number.isFinite(o.lat)) {
    const ky = (EARTH_KM * 1000 * Math.PI) / 180, kx = ky * Math.cos((o.lat * Math.PI) / 180), h = city.half_m || 1000;
    const P = (x, y) => { const [mx, my] = lonLatToMap(o.lon + x / kx, o.lat + y / ky); return [(mx - city.map.x) * m, (city.map.y - my) * m]; };
    const e = P(h, 0), w = P(-h, 0), n = P(0, h), s = P(0, -h);
    [tx, ty] = P(0, 0);
    a = (e[0] - w[0]) / (2 * h); c = (e[1] - w[1]) / (2 * h); b = (n[0] - s[0]) / (2 * h); d = (n[1] - s[1]) / (2 * h);
  }
  f = affine(a, b, c, d, tx, ty, m);
  FRAMES.set(city, f);
  return f;
}
// (apart from frameOf: closures made there would share its scope, and so keep the whole scene alive with the frame)
function affine(a, b, c, d, tx, ty, m) {
  const det = a * d - b * c, ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
  return { a, b, c, d, tx, ty, m, angle: Math.atan2(c, a),
    toM: (x, y) => [a * x + b * y + tx, c * x + d * y + ty],
    toL: (X, Y) => { const u = X - tx, v = Y - ty; return [ia * u + ib * v, ic * u + id * v]; } };
}
/** Local metres (x east, y north) → atlas map units, from the city's origin (map y grows southward); frameOf. */
export function toMap(city, x, y) {
  const f = frameOf(city), [X, Y] = f.toM(x, y);
  return [city.map.x + X / f.m, city.map.y - Y / f.m];
}

// --- travel between the three cities ------------------------------------------------------------------------------
// Airports of the prototype cities (web/data/infrastructure.json airports ids)
export const AIRPORT = { hcm: "SGN", hn: "HAN", dn: "DAD" };
/** Is there a domestic route a–b in air_routes.json (either direction)? */
export function hasFlight(air, a, b) {
  return !!air?.domestic?.some((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));
}
/**
 * The railway between two map points over infrastructure.json rail edges [[cellA, cellB, tier], …]: the cells nearest
 * each end, then a breadth-first path. cx/cy(cell) → map units. Returns [[x, y], …] or null.
 */
export function railPath(edges, cx, cy, from, to) {
  const adj = new Map();
  for (const [a, b] of edges) {
    (adj.get(a) || adj.set(a, []).get(a)).push(b);
    (adj.get(b) || adj.set(b, []).get(b)).push(a);
  }
  const near = ([x, y]) => { let best = null, bd = Infinity; for (const c of adj.keys()) { const d = Math.hypot(cx(c) - x, cy(c) - y); if (d < bd) { bd = d; best = c; } } return best; };
  const s = near(from), g = near(to);
  if (s == null || g == null) return null;
  const prev = new Map([[s, -1]]), q = [s];
  for (let h = 0; h < q.length && !prev.has(g); h++) for (const n of adj.get(q[h])) if (!prev.has(n)) { prev.set(n, q[h]); q.push(n); }
  if (!prev.has(g)) return null;
  const out = [];
  for (let c = g; c !== -1; c = prev.get(c)) out.push([cx(c), cy(c)]);
  return out.reverse();
}
/** Douglas–Peucker: drop the hex-to-hex zigzag (tolerance eps in map units) before measuring a path. */
export function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const a = pts[0], b = pts.at(-1), L2 = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let k = 0, dm = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], d = Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / L2;
    if (d > dm) { dm = d; k = i; }
  }
  return dm > eps ? [...simplify(pts.slice(0, k + 1), eps).slice(0, -1), ...simplify(pts.slice(k), eps)] : [a, b];
}
export const polyLen = (pts) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
/** Great-circle distance in km between two {lat, lon}. */
export const gcKm = (a, b) => haversineKm(a.lon, a.lat, b.lon, b.lat);

// --- building meshes ------------------------------------------------------------------------------------------------
export const DEFAULT_H = 7; // m: a building with no height from any source (drawn lighter, stated in the legend)
/** Height in metres of a building row [h_dm, src, x0, y0, …] (src 0 = none → DEFAULT_H). A GHSL height (src 3) is the
 *  mean of its 100 m cell, which says nothing of a footprint under SMALL_M2 (a statue's plinth, a kiosk, a gate pier):
 *  those keep at most DEFAULT_H (Saigon's Hồ Chí Minh statue and Đức Bà's Virgin were 23 m pillars). */
export const SMALL_M2 = 30;
export const heightOf = (row) => (row[0] > 0 ? (row[1] === 3 && row[0] > DEFAULT_H * 10 && row.length > 7 && Math.abs(ringArea(row, 2)) < SMALL_M2 ? DEFAULT_H : row[0] / 10) : DEFAULT_H);
/** Signed area of a flat ring (positive = counter-clockwise in x-east / y-north). */
export function ringArea(flat, from = 0) {
  let a = 0;
  const n = (flat.length - from) >> 1;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += flat[from + i * 2] * flat[from + j * 2 + 1] - flat[from + j * 2] * flat[from + i * 2 + 1];
  }
  return a / 2;
}

// --- G1: where to start, the link key -------------------------------------------------------------------------------
/** The scene of a home province (states.json abbr): its administrative centre in the manifest (kind "centre"). */
export function homeCity(cities, abbr) {
  return (cities || []).find((c) => c.kind === "centre" && c.state_abbr === abbr)?.id || null;
}
/**
 * Which scene to open (cities = manifest.cities): a link's game=<id> first, then the last scene played, then the
 * character's home province centre; null = ask (a picker). A first visit (no character yet) never guesses from the map.
 */
export function startCity({ save, cities }) { // (no teleport: a game= link never moves the player, Anh 2026-11-29)
  const ok = (id) => !!id && (cities || []).some((c) => c.id === id);
  if (!save?.char) return null;
  if (ok(save.city)) return save.city;
  return homeCity(cities, save.char.home);
}
/** game=<id> in a location hash (#…&game=hn), or null. */
export function hashCity(hash) {
  return cityId(new URLSearchParams(String(hash || "").replace(/^#/, "")).get("game"));
}
/** Travel legs from scene `from` (travel.json legs, undirected) to other scenes in `cities`: [{leg, to, path [[x, y], …]}]. */
export function legsFrom(legs, from, cities) {
  const ids = new Set((cities || []).map((c) => c.id)), order = { rail: 0, road: 1, ferry: 2, air: 3 };
  return (legs || []).filter((l) => (l.a === from || l.b === from) && ids.has(l.a === from ? l.b : l.a))
    .map((leg) => {
      const pts = [];
      for (let i = 0; i + 1 < (leg.path || []).length; i += 2) pts.push([leg.path[i], leg.path[i + 1]]);
      if (leg.b === from) pts.reverse();
      return { leg, to: leg.a === from ? leg.b : leg.a, path: pts };
    })
    .sort((a, b) => (order[a.leg.mode] ?? 9) - (order[b.leg.mode] ?? 9) || a.leg.km - b.leg.km);
}
/** Map units (atlas, y south) → a scene's local metres (x east, y north). */
export function toLocal(city, x, y) {
  const f = frameOf(city);
  return f.toL((x - city.map.x) * f.m, (city.map.y - y) * f.m);
}
/** The hash with game=<id> set (id) or removed (null); other keys kept in their order. */
export function withGame(hash, id) {
  const p = new URLSearchParams(String(hash || "").replace(/^#/, ""));
  if (id) p.set("game", id); else p.delete("game");
  const s = p.toString().replace(/%2C/gi, ",");
  return s ? `#${s}` : "";
}

// --- G1: buildings as obstacles (walking) and as occluders (the camera) ---------------------------------------------
/**
 * A grid over the footprints rows [h_dm, src, x0, y0, …] (cell m): hit(x, y, r) → does a circle of radius r touch a
 * building; ray(ax, ay, az, bx, by, bz) → the share 0..1 of the segment before it first enters a building below its
 * roof (1 = clear). Heights from heightOf, so the default-height ones block too.
 */
export function blocker(rows, half, cell = 10) {
  // (typed and flat: a cell list per 10 m was ~160k arrays, mostly empty, and a box object per building; the scene keeps
  // this all its life: the phone's heap) cells: CSR (at[c]..at[c + 1] into ks); boxes and heights per building k; the
  // rings one flat array from rs[k] to rs[k + 1]
  const n = Math.max(1, Math.ceil((2 * half + 2 * cell) / cell)), o = half + cell;
  const ci = (v) => Math.max(0, Math.min(n - 1, Math.floor((v + o) / cell)));
  const use = rows.filter((row) => row.length >= 8), N = use.length;
  const bb = new Float64Array(4 * N), bh = new Float64Array(N), rs = new Uint32Array(N + 1), at = new Uint32Array(n * n + 1);
  let nr = 0;
  use.forEach((row, k) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 2; i + 1 < row.length; i += 2) { x0 = Math.min(x0, row[i]); x1 = Math.max(x1, row[i]); y0 = Math.min(y0, row[i + 1]); y1 = Math.max(y1, row[i + 1]); }
    bb[4 * k] = x0; bb[4 * k + 1] = y0; bb[4 * k + 2] = x1; bb[4 * k + 3] = y1; bh[k] = heightOf(row);
    nr += row.length - 2; rs[k + 1] = nr;
    for (let j = ci(y0); j <= ci(y1); j++) for (let i = ci(x0); i <= ci(x1); i++) at[j * n + i + 1]++;
  });
  for (let c = 0; c < n * n; c++) at[c + 1] += at[c];
  const ks = new Uint32Array(at[n * n]), fill = at.slice(0, n * n), R = new Float64Array(nr);
  use.forEach((row, k) => {
    for (let i = 2; i < row.length; i++) R[rs[k] + i - 2] = row[i];
    for (let j = ci(bb[4 * k + 1]); j <= ci(bb[4 * k + 3]); j++) for (let i = ci(bb[4 * k]); i <= ci(bb[4 * k + 2]); i++) ks[fill[j * n + i]++] = k;
  });
  const inRing = (k, x, y) => {
    let c = false;
    const s0 = rs[k], m = (rs[k + 1] - s0) >> 1;
    for (let i = 0, j = m - 1; i < m; j = i++) {
      const xi = R[s0 + i * 2], yi = R[s0 + i * 2 + 1], xj = R[s0 + j * 2], yj = R[s0 + j * 2 + 1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const edgeD2 = (k, x, y) => {
    let best = Infinity;
    const s0 = rs[k], m = (rs[k + 1] - s0) >> 1;
    for (let i = 0, j = m - 1; i < m; j = i++) {
      const ax = R[s0 + j * 2], ay = R[s0 + j * 2 + 1], dx = R[s0 + i * 2] - ax, dy = R[s0 + i * 2 + 1] - ay, L = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)), ex = ax + dx * t - x, ey = ay + dy * t - y;
      best = Math.min(best, ex * ex + ey * ey);
    }
    return best;
  };
  let stamp = 0;
  const seen = new Uint32Array(N);
  function hit(x, y, r = 0.4) {
    stamp++;
    for (let j = ci(y - r); j <= ci(y + r); j++) for (let i = ci(x - r); i <= ci(x + r); i++) for (let q = at[j * n + i], qe = at[j * n + i + 1]; q < qe; q++) {
      const k = ks[q];
      if (seen[k] === stamp) continue;
      seen[k] = stamp;
      if (x + r < bb[4 * k] || x - r > bb[4 * k + 2] || y + r < bb[4 * k + 1] || y - r > bb[4 * k + 3]) continue;
      if (inRing(k, x, y) || edgeD2(k, x, y) < r * r) return true;
    }
    return false;
  }
  function ray(ax, ay, az, bx, by, bz, stepM = 0.8) {
    const L = Math.hypot(bx - ax, by - ay), steps = Math.max(1, Math.ceil(L / stepM));
    for (let s = 1; s <= steps; s++) {
      const f = s / steps, x = ax + (bx - ax) * f, y = ay + (by - ay) * f, z = az + (bz - az) * f;
      for (let q = at[ci(y) * n + ci(x)], qe = at[ci(y) * n + ci(x) + 1]; q < qe; q++) {
        const k = ks[q];
        if (z < bh[k] && x >= bb[4 * k] && x <= bb[4 * k + 2] && y >= bb[4 * k + 1] && y <= bb[4 * k + 3] && inRing(k, x, y)) return (s - 1) / steps;
      }
    }
    return 1;
  }
  return { hit, ray, count: N };
}
/** Move from (x0, y0) toward (x1, y1) without entering a building: the whole step, else slide along x or y, else stay. */
export function slide(x0, y0, x1, y1, hit, r = 0.4) {
  if (!hit(x1, y1, r)) return [x1, y1];
  if (!hit(x1, y0, r)) return [x1, y0];
  if (!hit(x0, y1, r)) return [x0, y1];
  return [x0, y0];
}
/** The free point nearest (x, y) on a growing spiral (a start that falls inside a building), else (x, y). */
export function freeSpot(x, y, hit, r = 0.5) {
  if (!hit(x, y, r)) return [x, y];
  for (let d = 1.5; d < 120; d += 1.5) for (let a = 0; a < 16; a++) {
    const px = x + Math.cos((a / 16) * 6.2832) * d, py = y + Math.sin((a / 16) * 6.2832) * d;
    if (!hit(px, py, r)) return [px, py];
  }
  return [x, y];
}

// --- G1: building styles (drawn from footprint and height only: OSM here has no use, roof or facade tags) ------------
/** Oriented box of a ring (flat [x0, y0, …]) by its longest edge: {cx, cy, ux, uy (long axis), L (long), W (short)}. */
export function obb(ring) {
  const m = ring.length >> 1;
  let best = 0, ux = 1, uy = 0;
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m, dx = ring[j * 2] - ring[i * 2], dy = ring[j * 2 + 1] - ring[i * 2 + 1], d = Math.hypot(dx, dy);
    if (d > best) { best = d; ux = dx / d; uy = dy / d; }
  }
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (let i = 0; i < m; i++) {
    const x = ring[i * 2], y = ring[i * 2 + 1], a = x * ux + y * uy, b = -x * uy + y * ux;
    a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
  }
  let L = a1 - a0, W = b1 - b0, am = (a0 + a1) / 2, bm = (b0 + b1) / 2;
  const cx = am * ux - bm * uy, cy = am * uy + bm * ux;
  if (W > L) { [L, W] = [W, L]; [ux, uy] = [-uy, ux]; }
  return { cx, cy, ux, uy, L, W };
}
/**
 * The drawing style of a building row: "tube" (nhà ống: narrow, low to mid), "house" (other low), "hall" (a big low
 * footprint: market, warehouse, school block), "mid" (15–40 m), "tower" (40 m and up), "plain" (no height known).
 * A styling rule from the footprint and height, not a claim about the building's use.
 */
export function styleOf(row, box, area) {
  if (row[0] <= 0) return "plain";
  const h = heightOf(row);
  if (h >= 40) return "tower";
  if (h <= 24 && box.W <= 8.5 && box.L >= box.W * 1.3 && area < 400) return "tube";
  if (h <= 24 && area < 70) return "tube";
  if (h >= 15) return "mid";
  return area > 1200 ? "hall" : "house";
}

// --- look: OSM building tags (web/data/game/look/<id>.json, DATA_CONTRACTS "Building tags sidecar") ----------------
/** The sidecar → Map "cx,cy" → {type, roof, year, material, roofMaterial, colour, roofColour, min (m: a building part's
 *  base, min_height)} (table strings; "" / 0 = none). */
export function lookTags(L) {
  const m = new Map(), T = L?.tables;
  if (!T || !Array.isArray(L.b)) return m;
  for (const [cx, cy, ty, rf, yr, ma, rm, co, , rc, mn] of L.b)
    m.set(`${cx},${cy}`, { type: T.type[ty] || "", roof: T.roof[rf] || "", year: yr || 0, material: T.material[ma] || "", roofMaterial: T.roof_material[rm] || "", colour: co || "", roofColour: rc || "", min: (mn || 0) / 10 });
  return m;
}
/** A scene building row's join key: the rounded mean of its vertices (as game_look.py keys it). */
export function lookKey(row) {
  let sx = 0, sy = 0, n = 0;
  for (let i = 2; i + 1 < row.length; i += 2) { sx += row[i]; sy += row[i + 1]; n++; }
  return n ? `${Math.floor(sx / n + 0.5)},${Math.floor(sy / n + 0.5)}` : "";
}
/** The style a tagged building gets (styleOf's guess, corrected where the OSM type says otherwise; h in metres). */
export function lookStyle(st, tag, h) {
  const ty = tag?.type;
  if (!ty || st === "plain") return st; // (no height: keep the plain box)
  if (ty === "industrial") return h <= 24 ? "hall" : st;
  if (ty === "office" || ty === "hotel") return h >= 24 ? "tower" : st === "tube" || st === "house" ? "mid" : st;
  if (ty === "apt") return h >= 10 && st !== "tower" ? "mid" : st;
  if ((ty === "house" || ty === "villa") && st === "hall") return "house";
  return st;
}
/** The roof a tag asks for: "flat" | "ngoi" (gable, tiles) | "hip" | "ton" (one slope, sheet) | "tonlow" (gable,
 * sheet) | null (no say: the guess stays). roof:material metal → sheet, roof_tiles → tiles. */
export function lookRoof(tag) {
  const s = tag?.roof, metal = tag?.roofMaterial === "metal";
  if (!s) return tag?.roofMaterial === "roof_tiles" ? "hip" : null;
  if (s === "flat") return "flat";
  if (s === "skillion") return "ton";
  if (s === "hipped" || s === "half-hipped" || s === "pyramidal" || s === "mansard") return metal ? "tonlow" : "hip";
  if (s === "gabled" || s === "gambrel" || s === "saltbox") return metal ? "tonlow" : "ngoi";
  return null; // dome, onion, round: the kit's landmarks draw those
}
