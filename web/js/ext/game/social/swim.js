// Whoever of the street falls into deep water swims to a bank and gets out there (owner, 2026-12-28), the feet SWIM_D under the surface as the player's (mode.js), less for who is smaller (a child's head was under water): up a slope or steps on foot
// where there are some within reach, else over an edge by hands and knees (climb.js, then the recorded getting-up, rise.js), but only one the hands can reach
// from the water (REACH): nobody climbs a higher wall, they swim on to where there is a lower edge, steps, a slope or a ladder (quay_ladders.js).
import { FROM, HIP, IN, placeAt, planClimb, REACH, riseFrom } from "../climb.js";
import { SWIM_D } from "../logic.js";

const PACE = 1, RISE = 1.1, TURN = 4, EASE = 0.2, NEAR = 60, FAR = 200, STEP = 0.35, CLIMB = 25; // m/s in the water and up a slope; rad/s; s; m: how far they look for a bank, first and then; a step they walk up; what a climb is worth in metres of swimming
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** Where the water ends along (c, s) from (x, y), m: wet at a, dry at b. */
export const shore = (water, x, y, c, s, a, b) => { if (water(x + c * a, y + s * a) == null || water(x + c * b, y + s * b) != null) return null; for (let i = 0; i < 8; i++) { const m = (a + b) / 2; if (water(x + c * m, y + s * m) != null) a = m; else b = m; } return b; };
/** The quay's edge b m along the heading a from (x, y): where, its height, the heading square to it, at(m) a point m inland. null: something stands there, or it is too steep behind. */
export function edgeAt(x, y, a, b, env, scale) {
  const { water, solid } = env.swim, c = Math.cos(a), s = Math.sin(a), L = [-0.4, 0.4].map((o) => shore(water, x - s * o, y + c * o, c, s, b - 1, b + 1)), A = a + (L.includes(null) ? 0 : Math.atan2(L[0] - L[1], 0.8)), C = Math.cos(A), T = Math.sin(A), ex = x + c * b, ey = y + s * b, at = (m, o = 0) => [ex + (C * m - T * o) * scale, ey + (T * m + C * o) * scale], G = (m, o) => env.ground(...at(m, o)), z = G(0.15), free = (m) => [0, -0.35, 0.35].every((o) => { const g = G(m, o) - z; return g > -0.3 && g < 0.35; }) /* (beside him too: on a corner of the bank a hand went 40 cm into the higher ground) */ && !solid(...at(m), 0.3);
  return [0.15, 0.5, 0.8, 1.1].every(free) ? { x: ex, y: ey, z, yaw: A + Math.PI / 2, at, ground: env.ground } : null;
}
/** Whoever swims along (vx, vy) and has come to a quay's edge out of deep water: the climb over it (climb.js), or null. */
export function climbAhead(x, y, vx, vy, from, env, scale = 1) {
  const a = Math.atan2(vy, vx), b = shore(env.swim.water, x, y, Math.cos(a), Math.sin(a), 0, FROM * scale + 0.1); if (b == null) return null;
  const E = edgeAt(x, y, a, b, env, scale), wl = env.swim.water(x, y); if (!E || wl - Math.min(env.ground(...E.at(-0.15)), env.ground(...E.at(-0.4))) <= 0.8) return null; /* (a hand's breadth of the quay under water at its foot is no shallows) */ if (E.z - wl < REACH * scale) return planClimb({ ...E, from, scale });
  const L = env.swim.ladders?.(E.x, E.y, 0.8).find((l) => Math.cos(l.yaw - E.yaw) > 0.8 && !taken(l)); return L ? { ...planClimb({ ...L, from, scale }), up: L } : null; // (up the quay's ladder: quay_ladders.js)
}
/** The bank to make for from (x, y) in the water: the nearest one with a free way there. env.swim {water(x, y) → its height or null, solid(x, y, r)}, env.ground. → {x, y: dry, wx, wy: where he leaves the water, up: m over it, edge?: {x, y, z, yaw} he climbs over} | null */
export const bankFrom = (x, y, env, scale = 1) => bankWithin(NEAR, x, y, env, scale) || bankWithin(FAR, x, y, env, scale); // (near first: 200 m every way takes a frame's time)
function bankWithin(far, x, y, env, scale) {
  const { water, solid } = env.swim; let best = null, cost = Infinity;
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a);
    for (let d = 0.5, e = 0.5; d < Math.min(far, cost); d += e = d < 60 ? 0.5 : 1) {
      const X = x + c * d, Y = y + s * d; if (solid(X, Y, 0.35)) break; // (a pile, a wall, a boat: no way there)
      if (water(X, Y) != null) continue;
      const b = shore(water, x, y, c, s, d - e, d); if (b == null) break; const wl = water(x + c * (b - 0.1), y + s * (b - 0.1)) ?? water(x + c * (d - e), y + s * (d - e)), G = (q) => env.ground(x + c * (b + q), y + s * (b + q));
      let q = -0.6, t = 0.4; while (q < 2 && G(q + 0.2) - G(q) < STEP && G(q) > wl - SWIM_D * scale - 0.3) q += 0.2; // (from where his feet touch the bed)
      if (q >= 2) { while (t < 2.4 && (Math.abs(G(t + 0.3) - G(t)) > 0.15 || solid(x + c * (b + t), y + s * (b + t), 0.4))) t += 0.2; if (t < 2.4 && d < cost) { cost = d; best = { x: x + c * (b + t), y: y + s * (b + t), wx: x + c * (b - 0.6), wy: y + s * (b - 0.6), up: G(t) - wl }; } break; }
      const E = edgeAt(x, y, a, b, env, scale); if (!E || E.z - wl > REACH * scale) break;
      const k = d + CLIMB, [wx, wy] = E.at(-FROM), [bx, by] = E.at(IN), D = Math.hypot(wx - x, wy - y); if ([0, 0.3, 0.6, 0.9].some((m) => m < D && solid(wx + ((x - wx) * m) / D, wy + ((y - wy) * m) / D, 0.3))) break; // (the last of the way there)
      if (k < cost) { cost = k; best = { x: bx, y: by, wx, wy, up: E.z - wl, edge: E }; } break;
    }
  }
  // the quay's ladders (quay_ladders.js), where the way there is free
  for (const l of env.swim.ladders?.(x, y, far) || []) {
    const [wx, wy] = l.at(-FROM), [bx, by] = l.at(IN), D = Math.hypot(wx - x, wy - y); if (D + CLIMB >= cost) continue; let free = true;
    for (let m = 0; free && m < D; m += 1) { const X = wx + ((x - wx) * m) / D, Y = wy + ((y - wy) * m) / D; free = water(X, Y) != null && !solid(X, Y, 0.3); } if (free) { cost = D + CLIMB; best = { x: bx, y: by, wx, wy, up: l.z - l.wl, edge: l }; }
  }
  return best;
}
/** The height of the player's feet, now at y, over the ground or the bed there: in the water they hang D under its surface wl or stand on the bed where that comes up to them, and get there as the street's people's do
 *  (stepSwim); on the bank they are on the ground at once more or less. From a quay (over) he falls to where they will hang. He came out through a steep bank, a second under the ground. */
export function wade(y, bed, wl, D, swim, falls, dt) {
  const to = swim ? Math.max(bed, wl - D) : bed; return falls || (swim && y - wl > 0.3) || Math.abs(to - y) > 2.5 ? to : y + (to - y) * (1 - Math.exp(-dt / (swim ? EASE : EASE / 2)));
}
/** Does a swimmer who goes from (fx, fy) to (x, y) come with his shoulder to a quay higher than he reaches? The player glided through its wall and stood on it. */
export function quayAhead(fx, fy, x, y, water, ground) {
  const D = Math.hypot(x - fx, y - fy); if (D < 1e-6) return false; const X = x + ((x - fx) / D) * 0.3, Y = y + ((y - fy) / D) * 0.3, wl = water(fx, fy); return wl != null && water(X, Y) == null && ground(X, Y) - wl > REACH;
}
/** Is somebody on the ladder l, or on his knees above it? */
export const taken = (l, me = null) => !!l.on && l.on !== me && (!!l.on.swims?.climb || l.on.vitals?.state === "getup");
/** Somebody n who flies or lies as `body`: is he in deep water by now? He takes the blow and swims from there. → true: no body any more */
export function meetsWater(n, body, env, rests = false) {
  const wl = env.swim?.water(n.x, n.y) ?? null; if (wl == null || n.vitals.state === "ko") return false;
  const g = env.ground(n.x, n.y), low = body.low ?? g + (body.z || 0); if (low > wl && !rests || wl - g < 0.4) return false; // (at rest over a quay's edge: he slips in)
  n.swims = { f: low, wl, bank: null, look: 0 }; Object.assign(n.vitals, { state: "ok", stateMs: 0, dustMs: 0, rise: null }); n.ragdollRoll = 0; n.attack = n.way = null; env.swim.splash?.(n.x, n.y, 1.35); return true;
}
/** The water runs off whoever climbs out: a few drops back into it, five in two seconds (t: s of the climb, dt since the last picture). */
export function drip({ plan: p, t }, dt, splash) { const T = t / p.slow, q = Math.floor(T / 0.4); if (T > 0.9 && T < 3 && q !== Math.floor((t - dt) / p.slow / 0.4)) splash?.(p.x - Math.sin(p.yaw) * (0.2 + 0.1 * (q % 3)), p.y + Math.cos(p.yaw) * (0.2 + 0.1 * (q % 3)), 0.25); }
/** The ground may be drawn finer while he climbs, and higher than he found it (26 cm by the lake, a hand in it): then the climb c goes on over the edge as it is now. */
export function level(c, ground) { const p = c.plan, z = p.rise ? p.z : ground(p.x + Math.sin(p.yaw) * 0.15 * p.scale, p.y - Math.cos(p.yaw) * 0.15 * p.scale); if (Math.abs(z - p.z) > 0.05) c.plan = planClimb({ ...p, z, from: (p.low - HIP) * p.scale + p.z }); }
/** Out of the climb p, on hands and knees: the getting-up goes on from there (vitals: combat.js). */
export function upFrom(vitals, p) { const rise = riseFrom(p); Object.assign(vitals, rise ? { state: "getup", rise, stateMs: rise.ms, getupMs: rise.ms } : { state: "ok", stateMs: 0 }, { dustMs: 0, hitDir: "back", across: null, lieMs: 0, lieAll: 0 }); }
/** One frame of it. n.swims {f: the height of his feet, wl, bank, up: he walks out, climb: {plan, t} over the edge, v: m/s}. → false: he is on the bank */
export function stepSwim(n, dt, env) {
  const w = n.swims, wl = env.swim.water(n.x, n.y), g = env.ground(n.x, n.y); w.v = 0; if (wl != null) w.wl = wl;
  if (w.climb) {
    level(w.climb, env.ground); const o = placeAt(w.climb.plan, w.climb.t); if (Math.hypot(o.x - n.x, o.y - n.y) < 0.6) { const q = placeAt(w.climb.plan, (w.climb.t += dt)); n.x = q.x; n.y = q.y; n.yaw = w.climb.plan.yaw; w.f = q.f; drip(w.climb, dt, env.swim.splash); if (w.climb.t < w.climb.plan.T) return true; n.swims = null; upFrom(n.vitals, w.climb.plan); n.ragdollRoll = 0; return false; } // (on hands and knees on the quay: up from there)
    Object.assign(w, { climb: null, bank: null, look: 0 }); // (taken away from the edge: he does not climb in the open water)
  }
  if (w.up && wl != null && Math.hypot(w.bank.wx - n.x, w.bank.wy - n.y) > 1) Object.assign(w, { up: false, bank: null, look: 0 });
  const K = n.scale || env.scaleOf?.(n.char) || 1; if (!w.bank && (w.look -= dt) <= 0) { w.look = 2; w.bank = bankFrom(n.x, n.y, env, K); } // (none: he treads water and looks again)
  const B = w.bank; if (wl == null && !w.up) { n.swims = null; return false; } w.f += (Math.max(w.wl - SWIM_D * K, g) - w.f) * (1 - Math.exp(-dt / EASE)); if (!B) return true;
  if (!w.up && Math.hypot(B.wx - n.x, B.wy - n.y) < 0.05) {
    if (!B.edge) w.up = true; else { const a = wrap(B.edge.yaw - n.yaw); if (Math.abs(a) > 0.05) n.yaw += Math.sign(a) * Math.min(Math.abs(a), TURN * dt); else if (B.edge.ladder && taken(B.edge, n)) return true; /* (one after the other) */ else { if (B.edge.ladder) B.edge.on = n; w.climb = { plan: planClimb({ ...B.edge, from: w.f, scale: K, slow: /elder/.test(n.char || "") ? 1.35 : 1 }), t: 0 }; } return true; }
  }
  const T = w.up ? B : { x: B.wx, y: B.wy }, d = Math.hypot(T.x - n.x, T.y - n.y), k = Math.min(1, (PACE * dt) / (d || 1)), x = n.x + (T.x - n.x) * k, y = n.y + (T.y - n.y) * k;
  if (w.up && d < 0.02) { n.swims = null; return false; }
  if (env.swim.solid(x, y, 0.3) && !env.swim.solid(n.x, n.y, 0.3)) { if (wl == null) { n.swims = null; return false; } Object.assign(w, { bank: null, up: false, look: 0.5 }); return true; } // (something has come into the way: another one)
  w.v = PACE; n.yaw += Math.max(-TURN * dt, Math.min(TURN * dt, wrap(Math.atan2(T.y - n.y, T.x - n.x) + Math.PI / 2 - n.yaw))); n.x = x; n.y = y; return true;
}
