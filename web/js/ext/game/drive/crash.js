// Crash mechanics (pure: no DOM, no three.js): the bodies of vehicles as oriented boxes, the impulse between two of them
// (mass, momentum, spin), a struck vehicle sliding and falling over until it rests, and the way a thrown person flies.
// Frame: local metres, x east, y north; headings from east, counter-clockwise (as vehicle.js).
import { resolveWallImpact } from "./specs.js";
import { kgOf } from "../social/weight.js";

/** [length, width, height a flying body clears] (m) by drivable kind: the catalog's true sizes (mix.js VEH), mirrors off. */
export const BODY = {
  bicycle: [1.74, 0.57, 0.95], scooter: [2.04, 0.71, 1.0], underbone: [2.02, 0.68, 1.0], xichlo: [2.51, 1.02, 1.1], bagac: [2.6, 1.15, 1.2],
  sedan: [4.5, 1.8, 1.4], suv: [4.69, 1.92, 1.7], ambulance: [5.98, 2.06, 2.49], bus: [10.86, 2.55, 3.1], xuong: [4.2, 1.1, 0.5], boat_motor: [5.6, 1.7, 0.9],
};
export const TWO_WHEELS = new Set(["bicycle", "scooter", "underbone"]);
/** The ground a two-wheeler {x, y, h, kind, fall} covers on its side, [[x, y, r], …]: wheels and frame, and across from them the bars and what is behind the saddle (rack, box); between those two is a free pocket. */
const ON_SIDE = [[0.33, 0.3, 0.3], [0, 0.34, 0.34], [-0.32, 0.32, 0.32], [-0.33, 0.84, 0.28], [0.22, 0.88, 0.16]]; // of its length, of its height, m
export const lyingBike = (p) => { const [L, , H] = BODY[p.kind], c = Math.cos(p.h), s = Math.sin(p.h), g = -Math.sign(p.fall) * H; return ON_SIDE.map(([f, l, r]) => [p.x + c * f * L - s * l * g, p.y + s * f * L + c * l * g, r]); };
export const RIDER_KG = Math.round(kgOf(1.72)), PED_KG = Math.round(kgOf());
/** m/s: a vehicle slower than this pushes up against a person and stops; faster it knocks them down. */
export const PUSH_V = 2.2;
/** kg of the traffic kinds the drivable specs do not have (loaded, typical). */
export const TRAFFIC_KG = { coach: 14000, boxtruck: 7500, container: 24000, mpv: 1750, pickup: 2050, hatch: 1050, cargo: 190 };
export const RESTITUTION = 0.15, SCRUB = 0.35; // two crumpling bodies barely bounce; metal on metal

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Distance (m, 0 inside) from (x, y) to the box b {x, y, h, L, W}. */
export function boxDist(b, x, y) {
  const c = Math.cos(b.h), s = Math.sin(b.h), dx = x - b.x, dy = y - b.y;
  return Math.hypot(Math.max(0, Math.abs(dx * c + dy * s) - b.L / 2), Math.max(0, Math.abs(-dx * s + dy * c) - b.W / 2));
}
const nearest = (b, x, y) => {
  const c = Math.cos(b.h), s = Math.sin(b.h), dx = x - b.x, dy = y - b.y;
  const f = clamp(dx * c + dy * s, -b.L / 2, b.L / 2), l = clamp(-dx * s + dy * c, -b.W / 2, b.W / 2);
  return [b.x + f * c - l * s, b.y + f * s + l * c];
};
/** Two boxes {x, y, h, L, W}: null when apart, else {nx, ny (unit, from b toward a), depth, px, py (where they touch)}. */
export function boxContact(a, b) {
  const dx = a.x - b.x, dy = a.y - b.y;
  if (Math.hypot(dx, dy) > (a.L + a.W + b.L + b.W) / 2) return null;
  let best = null;
  for (const h of [a.h, a.h + Math.PI / 2, b.h, b.h + Math.PI / 2]) {
    const ux = Math.cos(h), uy = Math.sin(h), d = dx * ux + dy * uy;
    const half = (q) => (Math.abs(Math.cos(q.h) * ux + Math.sin(q.h) * uy) * q.L + Math.abs(-Math.sin(q.h) * ux + Math.cos(q.h) * uy) * q.W) / 2;
    const depth = half(a) + half(b) - Math.abs(d);
    if (depth <= 0) return null;
    if (!best || depth < best.depth - 1e-9) { const g = d < 0 ? -1 : 1; best = { nx: ux * g, ny: uy * g, depth }; }
  }
  const p = nearest(b, a.x, a.y), q = nearest(a, b.x, b.y);
  best.px = (p[0] + q[0]) / 2; best.py = (p[1] + q[1]) / 2;
  return best;
}

/** The impulse at contact c between bodies a and b {x, y, vx, vy, w (rad/s), m (kg, Infinity: fixed), L, W}: both
 *  velocities and spins change, total momentum is kept. → the closing speed at the contact (m/s; ≤ 0: parting, nothing done). */
export function collide(a, b, c, e = RESTITUTION, mu = SCRUB) {
  const { nx, ny } = c, tx = -ny, ty = nx;
  const im = (q) => (q.m === Infinity ? 0 : 1 / q.m), iI = (q) => (q.m === Infinity ? 0 : 12 / (q.m * (q.L * q.L + q.W * q.W)));
  const ax = c.px - a.x, ay = c.py - a.y, bx = c.px - b.x, by = c.py - b.y;
  const rel = () => [a.vx - a.w * ay - (b.vx - b.w * by), a.vy + a.w * ax - (b.vy + b.w * bx)];
  const push = (jx, jy) => {
    a.vx += jx * im(a); a.vy += jy * im(a); a.w += (ax * jy - ay * jx) * iI(a);
    b.vx -= jx * im(b); b.vy -= jy * im(b); b.w -= (bx * jy - by * jx) * iI(b);
  };
  const eff = (x, y) => 1 / (im(a) + im(b) + (ax * y - ay * x) ** 2 * iI(a) + (bx * y - by * x) ** 2 * iI(b));
  let v = rel();
  const closing = -(v[0] * nx + v[1] * ny);
  if (closing <= 0) return closing;
  c.mu = eff(nx, ny); // (the mass that meets there: blow.js lostEnergy)
  const j = (1 + e) * closing * c.mu;
  push(j * nx, j * ny);
  v = rel();
  const jt = clamp(-(v[0] * tx + v[1] * ty) * eff(tx, ty), -mu * j, mu * j);
  push(jt * tx, jt * ty);
  return closing;
}

/** The contact c of a's box (heading h, width W) with a two-wheeler lying in front of it (or behind): a bumper is round in
 *  plan, so it pushes the bike off to the side it lies on, more the further out (the flat box face carried it on for good). */
export function offBumper(c, a, W, o) {
  const f = -(c.nx * Math.cos(a.h) + c.ny * Math.sin(a.h));
  if (Math.abs(f) < 0.8) return c; // (its side)
  const l = -(o.x - a.x) * Math.sin(a.h) + (o.y - a.y) * Math.cos(a.h), t = Math.sign(l || 1) * Math.sign(f) * clamp((Math.abs(l) / (W / 2)) * 0.6, 0.45, 0.75), C = Math.cos(t), S = Math.sin(t);
  return { ...c, nx: c.nx * C - c.ny * S, ny: c.nx * S + c.ny * C };
}

const G = 9.81;
/** A two-wheeler scraping along on its side (metal, plastic, rubber on asphalt: 0.4–0.7 in crash reconstruction). */
export const DOWN_MU = 0.55;
/** Set the body w {kind, x, y, h} moving after a hit that changed its velocity to (vx, vy) and spin to spin; a two-wheeler
 *  pushed hard enough goes down on the side it is pushed to. */
export function setLoose(w, vx, vy, spin = 0, dv = Math.hypot(vx, vy)) {
  w.vx = vx; w.vy = vy; w.w = clamp(spin, -7, 7); w.loose = true;
  if (TWO_WHEELS.has(w.kind) && !w.fallTo && dv > 1) {
    const left = Math.abs(w.fall || 0) > 0.1 ? -w.fall : -vx * Math.sin(w.h) + vy * Math.cos(w.h); // (one that leans goes down that way)
    w.fallTo = (left > 0 ? -1 : 1) * 1.4; // (+ leans right, as st.lean)
    w.fall ||= 0;
  }
  return w;
}
/** One step of a loose vehicle: tyres and metal drag on the road, walls stop it, a falling bike goes down. hit(x, y, r):
 *  the solids. → true while it moves. */
export function stepLoose(w, dt, hit = null) {
  if (!w.loose) return false;
  dt = clamp(dt, 0.001, 0.1);
  const c = Math.cos(w.h), s = Math.sin(w.h), down = Math.abs(w.fall || 0) > 0.7;
  let f = w.vx * c + w.vy * s, l = -w.vx * s + w.vy * c;
  const drag = (v, mu) => v - Math.sign(v) * Math.min(Math.abs(v), mu * G * dt);
  if (down) { const v = Math.hypot(f, l), k = v ? drag(v, DOWN_MU) / v : 0; f *= k; l *= k; } else { f = drag(f, 0.3); l = drag(l, 0.75); }
  w.vx = f * c - l * s; w.vy = f * s + l * c;
  const [L, W] = BODY[w.kind] || BODY.sedan;
  w.w -= Math.sign(w.w) * Math.min(Math.abs(w.w), ((down ? DOWN_MU : 0.7) * G * 3 * dt) / L);
  w.h = Math.atan2(Math.sin(w.h + w.w * dt), Math.cos(w.h + w.w * dt));
  w.v = Math.hypot(w.vx, w.vy); w.mh = Math.atan2(w.vy, w.vx); w._syncV = w.v; w._syncMh = w.mh;
  const h0 = w.h, w0 = w.w;
  if (hit) { if (resolveWallImpact(w, hit, W / 2, dt, { restitution: 0.15, scrub: 0.3 })) w.w *= 0.5; w.h = h0; delete w.yawRate; w.w = Math.sign(w0) * Math.min(Math.abs(w0), Math.abs(w.w)); } else { w.x += w.vx * dt; w.y += w.vy * dt; }
  if (w.fallTo) { w.fallV = (w.fallV || 0) + Math.sign(w.fallTo) * 9 * dt; w.fall = (w.fall || 0) + w.fallV * dt; if (Math.abs(w.fall) >= Math.abs(w.fallTo)) { w.fall = w.fallTo; w.fallV = 0; } }
  if (Math.hypot(w.vx, w.vy) < 0.06 && Math.abs(w.w) < 0.05 && (!w.fallTo || w.fall === w.fallTo)) { w.vx = w.vy = w.w = w.v = 0; w.loose = false; }
  return w.loose;
}

/** How far a two-wheeler that leans `fall` rad is lifted off its wheels' line: it lies on its bars and engine, not in the ground (m). */
export const lieUp = (kind, fall) => Math.max(0, 0.49 * Math.abs(Math.sin(fall)) - 0.57 * Math.cos(fall)) * (BODY[kind]?.[1] || 0.7);
/** The ground a vehicle {kind, x, y, h, fall} takes as it is now: a two-wheeler that falls covers it to the side it goes down on (its wheels stay at x, y). → a box {x, y, h, L, W} */
export function groundOf(w) {
  const [L, W, H] = BODY[w.kind] || BODY.sedan, k = Math.abs(w.fall || 0); if (!TWO_WHEELS.has(w.kind) || k < 0.05) return { x: w.x, y: w.y, h: w.h, L, W };
  const in_ = (W / 2) * Math.cos(k), out = (H + 0.05) * Math.sin(k) + in_; return beside(w, 0, (out - in_) / 2, L, out + in_);
}
/** A box of L x W on the side w fell to, its middle `far` m off the wheels' line and f m forward. */
const beside = (w, f, far, L, W) => { const c = Math.cos(w.h), s = Math.sin(w.h), l = -Math.sign(w.fall) * far; return { x: w.x + f * c - l * s, y: w.y + f * s + l * c, h: w.h, L, W }; };
/** Where those stand who lift it (people/mount.js: the rider, and one behind). */
export const liftersOf = (w) => beside(w, -0.35, 1.4, 1.2, 0.55);
const APART_V = 2.5 /* m/s */, APART_S = 3, SHOVE = 0.9;
/** A two-wheeler that goes down slides clear of what is there while it still moves: never in another, and with room for whoever lifts it. others: the vehicles near it ({kind, x, y, h, fall} or boxes with L, W); a loose one
 *  gives way as much itself. solid(x, y, r): what stands fast. It counts as moving until it is clear (APART_S s at most). → how deep it still is in another (m). */
export function apart(w, others, dt, solid = null) {
  if (!TWO_WHEELS.has(w.kind) || Math.abs(w.fall || 0) < 0.05) return 0; const G0 = groundOf(w), down = Math.abs(w.fall) > 0.7, P = down && liftersOf(w); let deep = 0, need = 0, mx = 0, my = 0;
  const add = (c, k, g = 1) => { if (!c) return; need = Math.max(need, c.depth); mx += g * c.nx * c.depth * k; my += g * c.ny * c.depth * k; };
  for (const o of others) {
    if (o === w || Math.hypot(o.x - w.x, o.y - w.y) > 9) continue; const B = o.L ? o : groundOf(o), k = o.loose && Math.abs(o.fall || 0) > 0.05 ? 0.55 : 1, c = boxContact(G0, B); if (c) { deep = Math.max(deep, c.depth); add(c, k); continue; }
    if (P) add(boxContact(P, B), k); if (Math.abs(o.fall || 0) > 0.7 && !o.hand) add(boxContact(G0, liftersOf(o)), k);
  }
  if (P && solid && (w.shoved || 0) < SHOVE) { const c = Math.cos(P.h), s = Math.sin(P.h); if ([0.25, -0.31].some((f) => solid(P.x + f * c, P.y + f * s, 0.36))) { const l = Math.sign(w.fall) * 0.2; add({ depth: 0.2, nx: -s * Math.sign(l), ny: c * Math.sign(l) }, 1); w.shoved = (w.shoved || 0) + Math.min(0.2, APART_V * dt); } }
  const m = Math.hypot(mx, my); if (need < 0.005 || (w.apart || 0) > APART_S) { if (!w.loose) w.apart = w.shoved = 0; return deep; }
  if (m > 1e-6) { const d = Math.min(m, APART_V * dt), x = (mx / m) * d, y = (my / m) * d, free = (X, Y) => !solid || ![-0.6, 0, 0.6].some((f) => solid(G0.x + X + f * Math.cos(w.h), G0.y + Y + f * Math.sin(w.h), 0.4) && !solid(G0.x + f * Math.cos(w.h), G0.y + f * Math.sin(w.h), 0.4)); const go = [[x, y], [x, 0], [0, y]].find(([X, Y]) => free(X, Y)); if (go) { w.x += go[0]; w.y += go[1]; }
    const v = (w.vx * mx + w.vy * my) / m; if (v < 0) { w.vx -= (v * mx) / m; w.vy -= (v * my) / m; } }
  w.apart = (w.apart || 0) + dt; w.loose = true; return deep;
}

/** Whoever cannot get to their place by a lying two-wheeler (something stands there) pulls it towards them: (dx, dy) m, SHOVE m in all, not into anything. → true: it moved */
export function pull(w, dx, dy, others, solid = null) {
  const d = Math.hypot(dx, dy); if (!d || (w.pulled || 0) + d > SHOVE) return false; const to = { ...w, x: w.x + dx, y: w.y + dy }, G0 = groundOf(w), G1 = groundOf(to), c = Math.cos(w.h), s = Math.sin(w.h);
  if (others.some((o) => { const B = o.L ? o : groundOf(o); return (boxContact(G1, B)?.depth || 0) > (boxContact(G0, B)?.depth || 0) + 1e-6; }) || solid && [-0.6, 0, 0.6].some((f) => solid(G1.x + f * c, G1.y + f * s, 0.4) && !solid(G0.x + f * c, G0.y + f * s, 0.4))) return false;
  w.x = to.x; w.y = to.y; w.pulled = (w.pulled || 0) + d; return true;
}
/** How long (s) n stands short of their place `at` and comes no nearer, within 2 m of it. */
export function stuckFor(n, at, now) {
  const d = Math.hypot(at.x - n.x, at.y - n.y), k = n.short; if (d > 2 || d < 0.5) { n.short = null; return 0; } if (!k || d < k.d - 0.05) { n.short = { d, at: now }; return 0; } return (now - k.at) / 1000;
}

/** A person hit by (or thrown off) something: the velocity they leave with. v0 = theirs before; dv = the change of what
 *  carries them (a rider keeps flying on when the vehicle stops under them: only a push along or across is passed on). */
export function riderThrow(v0x, v0y, dvx, dvy) {
  const v = Math.hypot(v0x, v0y);
  if (v > 0.5) { const b = Math.min(0, (dvx * v0x + dvy * v0y) / v); dvx -= (b * v0x) / v; dvy -= (b * v0y) / v; }
  return [v0x * 0.9 + dvx * 0.6, v0y * 0.9 + dvy * 0.6];
}
/** A pedestrian struck by a body of M kg moving at (vx, vy), n (unit) from it to them: carried along with it, pushed off
 *  its side at the contact, lifted a little by its nose (0.4 m at 50 km/h: along and over the bonnet, not up). → {vx, vy, vz}. */
export function pedThrow(vx, vy, M, nx, ny, kg = PED_KG) {
  const v = Math.hypot(vx, vy), k = (1.15 * M) / (M + kg), side = Math.min(2.5, v * 0.2);
  return { vx: vx * k + nx * side, vy: vy * k + ny * side, vz: clamp(v * 0.2, 0.6, 2.8) * clamp(1.5 - kg / M, 0, 1) };
}
/** A flying body turns to lie along its flight: → {h: the heading it faces, dir: "back" (thrown forwards, face down) |
 *  "front" (backwards, on its back)} from the heading it had. */
export function flightFacing(vx, vy, h) {
  if (Math.hypot(vx, vy) < 0.5) return { h, dir: "front" };
  const f = Math.atan2(vy, vx), fwd = Math.cos(f - h) >= 0;
  return { h: fwd ? f : Math.atan2(-vy, -vx), dir: fwd ? "back" : "front" };
}
