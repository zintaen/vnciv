// Role-play mode (phase G0): the pure parts, no DOM and no three.js (game.test.mjs runs them in node).
// Everything that moves is a function of (time, seed), like the 2D layers: the same second shows the same scene on
// every screen, and nothing accumulates state frame to frame.
import { rng, haversineKm, stroll, strolling, angDiff } from "../../core/util.js";
export { rng };

export const SWIM_D = 1.25; // m: a swimmer's feet under the water's surface (the player: mode.js; the street's people: social/swim.js)
export const CITIES = ["hcm", "hn", "dn"]; // the scenes served with the site (G2's manifest lists all 65)
import { cityId } from "../../core/gamestate.js";
export { cityId }; // (the save is core/gamestate.js: one versioned GameState)

// --- the avatar look: 6 hex digits [hair, outfit, hat, skin, colour, build] ----------------------------------------
export const LOOK = {
  hair: [
    "Short", "Long", "Bun", "Curly", "Shaved",
    "Bob", "Ponytail", "Twin braids", "Topknot", "Undercut",
    "Side part", "Layered long", "Pixie", "Slick back", "Bangs long", "Wavy mid",
  ],
  outfit: ["Áo dài", "Áo bà ba", "T-shirt", "School uniform", "Xe ôm jacket", "Doctor 115 coat", "Traffic patrol uniform"],
  hat: ["None", "Nón lá", "Helmet", "Cap"],
  skin: ["#f1c9a5", "#dcae84", "#b98460", "#8d5a3b"],
  colour: ["#c0392b", "#e6b422", "#2e86c1", "#1e8449", "#f5f0e6", "#7d3c98", "#1b2631", "#e67e22"],
  build: ["Slim", "Medium", "Broad"],
  // separate colours (owner 2026-12-06): the bottom (0 = by build, as before) and the hair (0 = natural, as before)
  bottom: ["Matching", "#2f3a4f", "#24242a", "#6b5a45", "#f5f0e6"],
  hairc: ["Natural", "#3b2a1e", "#7a5232", "#9a9a9a"],
};
const PARTS = ["hair", "outfit", "hat", "skin", "colour", "build"];
// still six hex digits (the server keeps 1–6: worker/presence.js cleanLook): the hat digit carries the hair colour
// (hat + 4 × hairc) and the build digit the bottom's (build + 3 × bottom); an older code reads as before (both 0)
const PACK = { hat: ["hairc", 4], build: ["bottom", 3] };
const clampK = (k, v) => Math.max(0, Math.min(LOOK[k].length - 1, v | 0));
export function encodeLook(o) {
  return PARTS.map((k) => (clampK(k, o?.[k]) + (PACK[k] ? PACK[k][1] * clampK(PACK[k][0], o?.[PACK[k][0]]) : 0)).toString(16)).join("");
}
export function decodeLook(s) {
  const out = {};
  PARTS.forEach((k, i) => {
    let v = parseInt(String(s || "")[i] || "0", 16);
    if (!Number.isInteger(v)) v = 0;
    if (PACK[k]) { const [x, n] = PACK[k], e = Math.floor(v / n); out[x] = e < LOOK[x].length ? e : 0; v %= n; }
    out[k] = v < LOOK[k].length ? v : 0;
  });
  return out;
}
/** A display name the server will accept (worker/presence.js cleanName; keep the two in step). */
export function nameOk(s) {
  if (typeof s !== "string") return false;
  const n = s.normalize("NFC").replace(/\s+/g, " ").trim(), len = [...n].length;
  return len >= 2 && len <= 20 && /^[\p{L}\p{M}\p{N} .'_-]+$/u.test(n) && !/https?|www\.|\.(com|net|vn|org)\b/i.test(n);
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
/** The life round the player planned anew: who is within KEEP m of him stays, only farther off some give place to newcomers (a whole street was exchanged before his eyes, and ahead of him it was empty by then). */
export const KEEP = 150, REPLAN = 100; // m; planned 260 m round: 100 + 150 of it are still full when he is due again
/** Is he set down here (a saved place, a journey, back from the map) and not come by himself? went: m from the last plan; step: m since the last picture. By himself it is 8 m at most: 0.1 s a picture, however long it took (mode.js frame), at the 80 m/s of the fastest flight (hero/fly.js). */
export const setDown = (went, step) => went >= KEEP || step > 50;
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
 *  a dog pads about, two in five rest a minute long (sit, lie, sleep: world/boned.js); hens peck, then a few steps; ducks paddle on; an egret mostly stands. */
export const STROLL = { buffalo: [16, 4, 0.5], dog: [8, 3, 0.7], chicken: [5, 1.5, 0.4], duck: [1, 1, 0.3], egret: [14, 2, 0.3], rest: [64, 3, 0.7], herd: [80, 4, 0.5] };
/** The stroll of animal o ({slot, kind}): one modelled lying down stays where it lies (a sleeping cat slid along the wall). */
export const strollOf = (o) => (lies(o) ? [1, 0, 0] : o.slot === "dog" && o.ph % 1 < 0.4 ? STROLL.rest : o.slot === "buffalo" && o.ph % 1 < 0.4 ? STROLL.herd : STROLL[o.slot] || STROLL.dog), lies = (o) => /_lying$/.test(o.kind || "");
export function animalAt(o, t, P, W, v, out = [0, 0, 0, 0]) {
  const R = Math.max(1, o.rad), dir = o.w < 0 ? -1 : 1, u = t + o.ph * P, a = o.a + (dir * v * stroll(u, P, W)) / R;
  out[0] = o.x + Math.cos(a) * R; out[1] = o.y + Math.sin(a) * R; out[2] = a + (dir * Math.PI) / 2;
  out[3] = strolling(u, P, W) ? v : 0;
  return out;
}

// --- the player ---------------------------------------------------------------------------------------------------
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
/** Inertia (owner 2026-12-06): the velocity vel ([vx, vy] m/s, the caller's, changed here) eases toward input × speed
 * with time constant TAU: 95 % of the speed in 0.25 s, and a stop within speed × TAU (0.6 m from a 7 m/s sprint). → a
 * step's [x, y, heading] (kept inside ±half as step), or null once at rest. */
export const TAU = 0.083;
export function glide(x, y, vel, input, yaw, speed, dt, half, tau = TAU) {
  const w = step(0, 0, input, yaw, speed, 1, Infinity) || [0, 0], k = 1 - Math.exp(-dt / tau);
  vel[0] += (w[0] - vel[0]) * k; vel[1] += (w[1] - vel[1]) * k;
  if (Math.hypot(vel[0], vel[1]) < 0.05) { vel[0] = vel[1] = 0; return null; }
  const lx = Math.max(half - 5, Math.abs(x)), ly = Math.max(half - 5, Math.abs(y));
  return [Math.max(-lx, Math.min(lx, x + vel[0] * dt)), Math.max(-ly, Math.min(ly, y + vel[1] * dt)), Math.atan2(vel[0], vel[1])];
}
/** The third-person arm beside walls: steepest look (rad), farthest swing round the player (rad: the keys still go
 *  about where the view looks), and what a rise, a swing and a short arm cost. */
export const ARM = { pitch: 0.95, swing: 1, rise: 1, side: 0.5, short: 4, stay: 0.4 };
/** The [rise, swing] (rad) of the arm that costs least: clear(pitch, swing) → its clear metres; pitch: the player's own;
 *  need: the metres wanted; cur: the arm's now (a little dearer to leave: it does not flip from one side to the other). */
export function fitArm(clear, pitch, need, cur = null) {
  if (clear(pitch, 0) >= need) return [0, 0];
  const top = Math.max(0, ARM.pitch - pitch); let best = null, bc = Infinity;
  for (let i = 0; i <= 5; i++) for (let j = -4; j <= 4; j++) {
    const up = (top * i) / 5, sw = (ARM.swing * j) / 4, c0 = ARM.rise * (up / 0.9) ** 2 + ARM.side * (sw / ARM.swing) ** 2 + (cur ? ARM.stay * ((up - cur[0]) ** 2 + (sw - cur[1]) ** 2) : 0);
    if (c0 >= bc) continue;
    const c = c0 + ARM.short * Math.max(0, 1 - clear(pitch + up, sw) / need) ** 2;
    if (c < bc) { bc = c; best = [up, sw]; }
  }
  return best;
}
/** The camera's arm from o [x, y, z] (z over the ground there) by e [x, y, z] to share f of it, kept m clear of what stands or
 *  comes (bodies {x, y, r | h, L, W, z0, z1}: trunks, posts, vehicles, trains) → its share. A tall wide one (a train, a bus)
 *  cuts it off as a wall does; past a thin or a low one it may see: only its end must not stand in it, and goes to its near
 *  side, or on to its far side when that is closer (as far as `far`). One the arm starts in is left out. tip: only its end counts, whatever stands between. */
export function armShare(o, e, f, bodies, m, far = 1, tip = false) {
  const len = Math.hypot(e[0], e[1], e[2]) || 1, cut = (p, d, lo, hi, I) => { if (Math.abs(d) < 1e-9) return p > lo && p < hi; const a = (lo - p) / d, b = (hi - p) / d; I[0] = Math.max(I[0], Math.min(a, b)); I[1] = Math.min(I[1], Math.max(a, b)); return I[0] < I[1]; };
  /** From where to where the arm is in b, m wider all round; null: it passes. */
  const within = (b, m) => {
    const x = o[0] - b.x, y = o[1] - b.y, I = [-Infinity, Infinity]; if (!cut(o[2], e[2], (b.z0 ?? 0) - m, (b.z1 ?? 8) + m, I)) return null;
    if (b.r != null) { const R = b.r + m, A = e[0] * e[0] + e[1] * e[1], B = x * e[0] + y * e[1], D = B * B - A * (x * x + y * y - R * R); if (A < 1e-9 || D <= 0) return null; const q = Math.sqrt(D); I[0] = Math.max(I[0], (-B - q) / A); I[1] = Math.min(I[1], (-B + q) / A); return I[0] < I[1] ? I : null; }
    const c = Math.cos(b.h), s = Math.sin(b.h); return cut(x * c + y * s, e[0] * c + e[1] * s, -b.L / 2 - m, b.L / 2 + m, I) && cut(-x * s + y * c, -e[0] * s + e[1] * c, -b.W / 2 - m, b.W / 2 + m, I) ? I : null;
  };
  for (let again = 0, was = -1; again < 6 && f !== was; again++) { was = f; for (const b of bodies) {
    let I = within(b, m); if (I && I[0] <= 0 && (b.wall || b.r == null)) I = within(b, 0.02); if (!I) continue; // (he stands right beside what lies there, or a lorry: by its own faces then; left out, the camera ended in it)
    for (let i = 0; i < 4 && I && b.wall && I[0] > 0; i++) { const k = 0.02 + 0.15 * I[0] * len; if (k >= m) break; I = within(b, k); } if (!I) continue; // (a cone: what he rides past, a step beside him, is beside the arm and not across it)
    if (I[0] <= 0 || I[0] >= f) continue; const wall = !tip && (b.wall || b.r == null && (b.z1 ?? 8) > 2.2); if (!wall && I[1] <= f) continue;
    f = !wall && again < 1 && (I[1] - f) * len < (f - I[0]) * len && I[1] <= far ? I[1] : I[0]; // (out of one and into the next, two posts side by side: from then on only nearer)
  } }
  return f;
}
/** The camera's share of the arm this frame: from `was` toward `to` by k at most (what crossed the view for one frame took it from 5.2 m to 0.7 m and back), its end never in a body, and never past `far`, the
 *  nearest wall: that one takes it in at once. */
export function armGlide(was, to, k, o, e, bodies, far) { const f = Math.min(far, Math.max(was - k, Math.min(was + k, to))); return Math.min(f, armShare(o, e, f, bodies, 0.12, f, true)); }
/** The feet's height as the ground under them drops from one frame to the next (off a quay, a kerb): down as a body falls,
 *  not at once; a slope (up to 35°) and any step up are followed as they are. p: the last frame's return (null: none;
 *  a jump of the player, over 1.5 m, starts anew); z: the ground's height now → {x, y, z, v (m/s down)}. */
export function stepDown(p, x, y, z, dt) {
  const d = p ? Math.hypot(x - p.x, y - p.y) : Infinity;
  if (!p || d > 1.5 || !(dt > 0) || z >= p.z - Math.max(d * 0.7, 0.02)) return { x, y, z, v: 0 };
  const v = p.v + 9.81 * dt;
  return { x, y, z: Math.max(z, p.z - Math.max(v * dt, d * 0.7)), v };
}
/** How the player's pace builds on foot: up (m/s²) to the run, held `after` s before the sprint comes at `sprint` m/s², and
 * down (m/s²) from a run to the walk. A step off starts at `off` m/s, at most that much over the speed truly made. */
export const PACE = { up: 3, after: 2, sprint: 0.8, down: 8, off: 0.8 };
/** The speed (m/s) to glide at now, toward the pace of the keys: r {v, t} the caller's, changed here (t: s at the run's
 * full pace); pace [walk, run, sprint?]; got: the speed truly made toward where the keys point (a wall or a turn takes the
 * pace back, so it is built up again). */
export function footPace(r, pace, run, got, dt) {
  r.v = Math.min(r.v, Math.max(0, got) + PACE.off);
  r.t = run && r.v > pace[1] - 0.3 ? r.t + dt : 0;
  const top = !run ? pace[0] : r.t >= PACE.after ? pace[2] ?? pace[1] : pace[1];
  r.v = r.v > top ? Math.max(top, r.v - PACE.down * dt) : Math.min(top, Math.max(r.v, PACE.off) + (r.v < pace[1] ? PACE.up : PACE.sprint) * dt);
  return r.v;
}
/** The player's figure turns toward the walk's heading (glide's), eased, never in one frame (it snapped with the
 * heading). Fitted on the whole turn as the reference's (triton.player.facing; 90 % of a 90° / 180° turn from the key:
 * 0.47 / 0.67 s walking, 0.93 / 1.08 s at 12 m/s; ours 0.48 / 0.65 and 0.97 / 1.0, regress 258), our heading being
 * quicker than its (glide's TAU): no frame turns more than rate / 60 Hz (5°). pose.js's foot lock keeps the stance foot
 * planted meanwhile (a walking 180°: 13–16 cm of slide, the reference's 53; snapping, 68; eased with the foot free, 77).
 * tau (s) and the rate cap (°/s) from the walk's pace (FACE.v[0], m/s) to 12 m/s (FACE.v[1]); pace: the key's. */
export const FACE = { v: [4.7, 12], tau: [0.17, 0.34], rate: [310, 230] };
export function turnFace(face, to, pace, dt) {
  const u = Math.max(0, Math.min(1, (pace - FACE.v[0]) / (FACE.v[1] - FACE.v[0]))), mix = (a) => a[0] + (a[1] - a[0]) * u;
  const cap = (mix(FACE.rate) * Math.PI / 180) * dt, d = angDiff(face, to) * (1 - Math.exp(-dt / mix(FACE.tau)));
  return face + Math.max(-cap, Math.min(cap, d));
}
/** The default third-person view (owner 2026-12-06): the camera BACK m behind the player and UP m above their feet,
 * looking ~10° down at their chest (AIM m); FOV the vertical field of view in degrees. dist / pitch: the same boom as
 * mode.js keeps it (from the chest). systems/start.js scores the first view with it. */
export const CAM = { back: 5, up: 2.3, aim: 1.4, fov: 55 };
CAM.dist = Math.hypot(CAM.back, CAM.up - CAM.aim); CAM.pitch = Math.atan2(CAM.up - CAM.aim, CAM.back);
/** Trailing follow: the camera's pivot lags the player with this time constant (s): the reference's, measured on its own
 * camera (acceptance 2026-12-08: ~0.9 m behind its rest at 12 m/s, 3.2 m at 40 m/s; 0.35 s trailed 14 m there). */
export const CAM_LAG = 0.075;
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
/** How much of a camera's arm (ex, ey, ez from (x, y), z m over the ground there) is clear of the rising ground by up to m metres (a cone, 0.1 m at the head: a bank right behind him is beside the arm until it is in it), 0 … 1: hills only, level ground never counts. */
export function hillRay(ground, x, y, z, ex, ey, ez, m = 0.6, n = 6, upto = 1) { // (upto: what else cuts the arm off there: no farther is looked)
  const g0 = ground(x, y) + Math.max(0, z - CAM.aim), /* (from his feet: over the water beside a quay the land he had just left was a hill 0.7 m high, and took the arm in at once) */ low = z - Math.max(0, z - CAM.aim), len = Math.hypot(ex, ey, ez); let was = Math.max(0, z - 0.1);
  for (let i = 1; i <= n && i - 1 <= upto * n; i++) { const t = i / n, rise = ground(x + ex * t, y + ey * t) - g0, c = low + ez * t - rise - Math.min(m, 0.1 + 0.15 * t * len); if (rise > 0.3 && c < 0) return (i - 1 + was / (was - c)) / n; was = Math.max(c, 0); }
  return 1;
}
/** Which height grid a scene stands on: Copernicus' (data/game/relief.json) only when the bare-earth C.terrain confirms > 15 m of relief, its own is
 *  >= 50 m (karst, coast), it is sampled every <= 50 m (no coarse canopy spikes) or there is no C.terrain; flat deltas stay truly flat. */
export function terrainOf(C, fine = null) {
  const span = (t) => { if (!t?.z?.length) return [0, 0]; let lo = Infinity, hi = -Infinity; for (const z of t.z) { if (z < lo) lo = z; if (z > hi) hi = z; } return [lo, hi - lo]; };
  if (C.base === "sea" && fine?.z) for (let i = 0; i < fine.z.length; i++) if (!(fine.z[i] > 0)) fine.z[i] = 0; // (an island's grid has patches of the sea bed, 20 to 280 m down: the whole scene stood on the lowest)
  const opt = fine?.z?.length ? fine : null, [cMin, cRelief] = span(C.terrain), [oMin, oRelief] = span(opt);
  const useFine = !!opt && (cRelief > 15 || oRelief >= 50 || (opt.step_m ?? 1800) <= 50 || !C.terrain?.z?.length);
  const ter = useFine ? opt : C.terrain, relief = useFine ? oRelief : cRelief, fineDem = useFine && (ter?.step_m ?? 1800) <= 100;
  // fine DEM (step_m <= 100 m) when relief > 2 m, or a coarse one only where relief > 15 m; flat otherwise
  return { ter, relief, base: ter?.z?.length ? (useFine ? oMin : cMin) : 0, hasRelief: relief > (fineDem ? 2 : 15) };
}
/** The scene's ground, m over base: its own grid inside the square, past the edge the country's heights (country.js rimHeights),
 *  which take over across one 100 m cell of the coarser of the two. No rim (offline, no tile): level from the edge, as heightAt gives it. */
export function groundWithRim(own, half, rim, base = 0) {
  return (x, y) => {
    const h = own(x, y), o = rim ? Math.max(Math.abs(x), Math.abs(y)) - half : 0, r = o > 0 ? rim(x, y) : null;
    if (r == null) return h - base;
    const k = Math.min(1, o / 100); return h + (r - h) * k * k * (3 - 2 * k) - base;
  };
}
export { frameOf, toMap, toLocal, savedSpot } from "./logic/frame.js";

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
 *  those keep at most DEFAULT_H, as does one from Google's 4 m raster (src 5) (Saigon's Hồ Chí Minh statue and Đức Bà's Virgin were 23 m pillars). */
export const SMALL_M2 = 30;
export const heightOf = (row) => (row[0] > 0 ? ((row[1] === 3 || row[1] === 5) && row[0] > DEFAULT_H * 10 && row.length > 7 && Math.abs(ringArea(row, 2)) < SMALL_M2 ? DEFAULT_H : row[0] / 10) : DEFAULT_H);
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
 * start: the scene a button of the atlas named (core/gamestate.js opensIn); it counts only while no place is kept.
 */
export function startCity({ save, cities, start = null }) { // (a game= link never moves the player, owner 2026-11-29; the city view picks a spot in this scene, flight.js)
  const ok = (id) => !!id && (/^open-\d+-\d+$/.test(id) || (cities || []).some((c) => c.id === id)); // (open-…: cities.js openRow)
  if (!save?.char) return ok(save?.city) && save.pos?.city === save.city ? save.city : null; // (came down by the zoom: nobody asked who they are, but they stood somewhere)
  if (ok(save.city)) return save.city;
  if (ok(start)) return start;
  return homeCity(cities, save.char.home);
}
/** Is session S's player somewhere to come back to, over 5 m from the spot kept last? On firm ground: not in the air, on a roof, in or on
 *  the water, thrown or getting up, on the way onto a vehicle, nor while what was broken goes back (physics/returns.js). */
export function worthKeeping(S) {
  const p = S.save.pos, d = S.livingData, busy = d && (d.playerRagdoll || d.mountSeq || d.ridingPeerId || !["ok", undefined].includes(d.vitals?.state));
  if (!S.world || S.flight || S.broken || busy || (!S.live?.car && (S.air || S.flying || S.feetZ)) || S.phys?.returns?.heaps.size) return false;
  if (p?.city === S.cityId && Math.hypot(p.x - S.px, p.y - S.py) <= 5) return false;
  return S.world.water?.(S.px, S.py) == null;
}
/** The road ends on a square's edge (within 0.5 m of it), as [row, i]: the street tiles' roads meet them. A drawn road comes in
 *  pieces (world/streets.js eased()): where one ends on another just inside the edge, at its end or along it, the road does not end. */
export function edgeEnds(roads, h) {
  const n = new Map(), out = [], m = (r, i) => Math.max(Math.abs(r[i]), Math.abs(r[i + 1]));
  for (const r of roads) for (let i = 1; i + 1 < r.length; i += 2) if (m(r, i) >= h - 0.5) n.set(`${r[i]},${r[i + 1]}`, (n.get(`${r[i]},${r[i + 1]}`) || 0) + 1);
  for (const r of roads) for (const i of [1, r.length - 2]) if (m(r, i) >= h - 0.01 || (m(r, i) >= h - 0.5 && n.get(`${r[i]},${r[i + 1]}`) === 1)) out.push([r, i]);
  return out;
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
/** The hash with game=<id> set (id) or removed (null); other keys kept in their order. */
export function withGame(hash, id) {
  const p = new URLSearchParams(String(hash || "").replace(/^#/, ""));
  if (id) p.set("game", id); else p.delete("game");
  const s = p.toString().replace(/%2C/gi, ",");
  return s ? `#${s}` : "";
}

export { blocker, slide, freeSpot, shutIn, obb, overHim } from "./logic/collide.js";

// --- G1: building styles (drawn from footprint and height only: OSM here has no use, roof or facade tags) ------------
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
