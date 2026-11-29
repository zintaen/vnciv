// Role-play mode (phase G0): the pure parts, no DOM and no three.js (game.test.mjs runs them in node).
// Everything that moves is a function of (time, seed), like the 2D layers: the same second shows the same scene on
// every screen, and nothing accumulates state frame to frame.

export const CITIES = ["hcm", "hn", "dn"];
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
    if (s && s.v === 1) return { char: s.char || null, stamps: s.stamps || {}, city: CITIES.includes(s.city) ? s.city : null };
  } catch { /* blocked or broken: start fresh */ }
  return { char: null, stamps: {}, city: null };
}
export function saveSave(storage, s) {
  try { storage?.setItem(STORE, JSON.stringify({ v: 1, char: s.char, stamps: s.stamps, city: s.city })); } catch { /* private mode */ }
}
/** Stamp key k once; true when it is new. */
export function stamp(save, k, now = Date.now()) {
  if (save.stamps[k]) return false;
  save.stamps[k] = now;
  return true;
}

// --- random and paths ---------------------------------------------------------------------------------------------
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), a | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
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
/**
 * Vehicles on roads: [{p (path), off, v (signed speed), kind (0 motorbike, 1 car, 2 bus), lane}], capped at `cap`,
 * the busiest classes first. Deterministic for a seed.
 */
export function planVehicles(roads, seed, cap) {
  const r = rng(seed), out = [];
  const sorted = roads.map((row, i) => ({ row, i })).filter((o) => o.row[0] <= 4).sort((a, b) => a.row[0] - b.row[0]);
  for (const { row } of sorted) {
    const cls = row[0], p = pathOf(row, 1);
    if (p.len < 30) continue;
    const n = Math.floor(p.len / SPACING[cls]);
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
  if (!fwd) out[2] += Math.PI;
  const side = fwd === o.v > 0 ? o.lane : -o.lane; // keep to the right of the direction of travel
  out[0] += Math.sin(out[2]) * side; out[1] -= Math.cos(out[2]) * side;
  return out;
}
/** People around a point (a market, a landmark): n walkers circling within radius rad, seeded. */
export function planCrowd(x, y, n, rad, seed) {
  const r = rng(seed), out = [];
  for (let k = 0; k < n; k++) out.push({ x, y, a: r() * 6.283, rad: rad * (0.3 + r() * 0.7), w: (r() < 0.5 ? -1 : 1) * (0.05 + r() * 0.1), ph: r() * 6.283 });
  return out;
}
export function walkerAt(o, t, out = [0, 0, 0]) {
  const a = o.a + o.w * t, wob = 1 + 0.15 * Math.sin(t * 0.7 + o.ph);
  out[0] = o.x + Math.cos(a) * o.rad * wob; out[1] = o.y + Math.sin(a) * o.rad * wob;
  out[2] = a + (o.w > 0 ? Math.PI / 2 : -Math.PI / 2);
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
/** One step: input [right, forward] in -1..1 relative to the camera yaw → new [x, y, heading], kept inside ±half. */
export function step(x, y, input, yaw, speed, dt, half) {
  const [ix, iy] = input;
  if (!ix && !iy) return null;
  // camera looks along (sin yaw, cos yaw) in the x-east / y-north plane
  const fx = Math.sin(yaw), fy = Math.cos(yaw), rx = Math.cos(yaw), ry = -Math.sin(yaw);
  let vx = fx * iy + rx * ix, vy = fy * iy + ry * ix;
  const m = Math.hypot(vx, vy) || 1;
  if (m > 1) { vx /= m; vy /= m; }
  const lim = half - 5;
  return [Math.max(-lim, Math.min(lim, x + vx * speed * dt)), Math.max(-lim, Math.min(lim, y + vy * speed * dt)), Math.atan2(vx, vy)];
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
/** Local metres (x east, y north) → atlas map units, from the city's origin (map y grows southward). */
export function toMap(city, x, y) {
  const m = city.map.m_per_unit || 200;
  return [city.map.x + x / m, city.map.y - y / m];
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
export function gcKm(a, b) {
  const R = 6371, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lon - a.lon) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// --- building meshes ------------------------------------------------------------------------------------------------
export const DEFAULT_H = 7; // m: a building with no height from any source (drawn lighter, stated in the legend)
/** Height in metres of a building row [h_dm, src, x0, y0, …] (src 0 = none → DEFAULT_H). */
export const heightOf = (row) => (row[0] > 0 ? row[0] / 10 : DEFAULT_H);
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
