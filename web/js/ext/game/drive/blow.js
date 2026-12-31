// One energy per blow (pure: no DOM, no three.js, no random number): what two bodies lose when they meet, how they share it
// by their stiffness, how far a post or a tree gives way to it, and what the vehicle's hurt parts then do to its driving.
// Every number: docs/DAMAGE.md. "Own speed" u (m/s): the speed at which a thing's own mass carries the energy it took in,
// u = sqrt(2E / m): the unit of data/game/hurt.json, which holds what each part of a vehicle stands.
import { RESTITUTION, TWO_WHEELS } from "./crash.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const LIGHT = (kind) => TWO_WHEELS.has(kind) || kind === "xichlo" || kind === "bagac";
export const LEFT = 1 - RESTITUTION ** 2; // the share of the energy of approach that crumples things (the rest: they part)

/** J lost along the normal by a pair of effective mass mu (kg) closing at v m/s. */
export const lostEnergy = (mu, v) => 0.5 * mu * v * v * LEFT;
export const ownOf = (E, m) => Math.sqrt((2 * Math.max(0, E)) / m);

const CRUSH = { sedan: 1.086e6, suv: 1.53e6, ambulance: 1.324e6 }; // N/m per metre of width met (barrier tests)
/** N/m: how stiff a vehicle of m kg is where something w metres wide meets it. */
export function stiffOf(kind, m, w = 1.5) {
  if (LIGHT(kind)) return 2.4e5;
  if (kind === "bus" || m > 4000) return 1.5e7;
  const pole = m * ((0.964 - 0.0000774 * m) * 17.6) ** 2, wall = (CRUSH[kind] || CRUSH.sedan) * 1.5; // (a post: the rule of the rigid pole tests)
  return pole + (wall - pole) * clamp((w - 0.3) / 1.2, 0, 1);
}
/** Own speeds [a, b] of two vehicles {kind, m} (b.m Infinity: a wall) that lost E J: the same force on both, the softer takes more. */
export function shareBlow(E, a, b) {
  if (b.m === Infinity) return [ownOf(E, a.m), 0];
  const w = LIGHT(a.kind) || LIGHT(b.kind) ? 0.3 : 1.5, ka = stiffOf(a.kind, a.m, w), kb = b.k || stiffOf(b.kind, b.m, w);
  return [ownOf((E * kb) / (ka + kb), a.m), ownOf((E * ka) / (ka + kb), b.m)];
}

// --- what stands rooted ---------------------------------------------------------------------------------------------------
const UP = 0.5; // m: how high a bumper meets it. MPa: steel's yield, wood's strength (data/game/physics.json materials)
/** A steel tube d m thick with a wall of t m, that yields at Y MPa: → {hold: N, turn: J a radian (its plastic moment), flat: J to lie}. */
export const tube = (d, t, Y) => { const M = Y * 1e6 * t * d * d; return { hold: M / UP, turn: M, flat: (M * Math.PI) / 2, w: d }; };
export const CONCRETE = { hold: 1.2e5, flat: 5e3, w: 0.25 };
/** A trunk d m thick, of wood that holds S MPa: it leans, then breaks. */
export const trunk = (d, S) => ({ hold: (S * 1e6 * Math.PI * (d / 2) ** 3) / 4 / UP, flat: 2e4 * d, w: d, lean: d <= 0.15 ? 5 : 0, wood: true });
/** A blow of a vehicle {kind, m, k: N/m, its own} at v m/s against what stands rooted (tube(), CONCRETE, trunk()): the force stops at what it holds,
 *  what is over bends it (steel) or breaks it. → {own: the vehicle's, keeps: the share of its speed it goes on with, bend: rad
 *  it stays bent or leaning, down}. */
export function meetRooted(a, thing, v) {
  const E = 0.5 * a.m * v * v, k = a.k || stiffOf(a.kind, a.m, thing.w), F = v * Math.sqrt(k * a.m), rad = Math.PI / 180;
  if (thing.kept || F <= thing.hold) {
    const s = F / thing.hold, bend = thing.wood && !thing.kept && s > 0.6 ? Math.max(thing.lean, (8 * (s - 0.6)) / 0.4) * rad : 0;
    return { own: v, keeps: 0, bend, down: false };
  }
  const own = thing.hold / Math.sqrt(k * a.m), rest = E - 0.5 * a.m * own * own, over = rest - thing.flat, bend = thing.turn ? rest / thing.turn : thing.wood ? 8 * rad : 0;
  if (over < 0 && (!thing.turn || bend < Math.PI / 3)) return { own, keeps: 0, bend: bend < 5 * rad ? 0 : bend, down: false };
  return { own, keeps: Math.sqrt(Math.max(0, over) / E), bend: Math.PI / 2, down: true };
}

// --- a vehicle's parts ----------------------------------------------------------------------------------------------------
let HURT = null;
/** data/game/hurt.json, once at the start (live.js). */
export const setHurt = (json) => { HURT = json; };
const standsOf = (kind, part) => { const T = HURT?.[LIGHT(kind) ? "moto" : "car"]; return T?.[part] || T?.[part.replace(/_[frm]?[lr]?$/, "")]; };
/** Whether a lamp is dark, a horn silent after a blow of u m/s. */
export const deadBy = (kind, part, u) => { const p = standsOf(kind, part); return u >= (p?.dead ?? p?.loose ?? 3); };
/** The step a part is at after a blow of u m/s: 0 whole, 1 dented or cracked, 2 loose, 3 off. */
export function stepOf(kind, part, u) {
  const p = standsOf(kind, part);
  return !p ? 0 : p.off != null && u >= p.off ? 3 : p.loose != null && u >= p.loose ? 2 : p.dent != null && u >= p.dent ? 1 : 0;
}
/** The parts a blow reaches (its lamps: dents.js lampsHit): side F B L R; u, w: −1..1 along the vehicle (front +) and across it (left +). */
export function partsAt(kind, side, u, w, narrow = false) {
  const end = side === "F" || side === "B", s = w > 0 ? "l" : "r", x = end ? (side === "F" ? "f" : "r") : u > 0 ? "f" : "r";
  if (LIGHT(kind)) return side === "F" ? ["apron", "fender_f", "handlebar", "fork", "wheel_f"] : side === "B" ? ["plate_holder", "rail", "wheel_r"] : ["panel", `mirror_${s}`, "stand", s === "r" ? "muffler" : "centre_stand", ...(Math.abs(u) > 0.55 ? [`wheel_${x}`] : [])];
  if (!end) return [...(u > 0.35 ? ["wing_" + s] : u > -0.12 ? ["door_f" + s] : u > -0.5 ? ["door_r" + s] : []), ...(u > 0.1 ? ["mirror_" + s] : []), ...(Math.abs(Math.abs(u) - 0.62) < 0.2 ? [`wheel_${x}${s}`] : [])];
  const mid = Math.abs(w) < 0.35, L = side === "F" ? ["bumper_f", "bonnet", "windscreen"] : ["bumper_r", "trunk", "back_glass"];
  if (narrow && mid) return L;
  if (side === "F") for (const q of mid ? ["l", "r"] : [s]) L.push("wing_" + q);
  if (!mid) L.push(`wheel_${x}${s}`); // (a corner: the wheel behind it)
  return L;
}

/** What the hurt parts do to the driving, from health.dents alone → {steer: a pull of the steering (+ right), wobble: the size
 *  of a rim's shake at 10 m/s, cap: m/s, power, grip, brake: shares, stuck: it can only be pushed}. */
export function handling(health, kind) {
  const d = health?.dents, out = { steer: 0, wobble: 0, cap: Infinity, power: 1, grip: 1, brake: 1, stuck: false };
  if (!d?.parts) return out;
  const bike = LIGHT(kind), P = d.parts, flat = d.flat || {}, each = bike ? 0.5 : 0.25;
  for (const w of bike ? ["f", "r"] : ["fl", "fr", "rl", "rr"]) {
    const n = P[`wheel_${w}`] || 0, to = bike ? 0 : w[1] === "r" ? 1 : -1;
    if (flat[w]) { out.steer += to * (w[0] === "f" ? 0.12 : 0.05); out.cap = Math.min(out.cap, 40 / 3.6); out.grip -= 0.6 * each; if (bike) out.wobble += 0.05; } else if (n) { out.steer += to * 0.05; if (bike) out.wobble += 0.05; }
    if (n >= 2) { out.brake -= each; if (bike) out.cap = Math.min(out.cap, 15 / 3.6); }
    if (n >= 3) out.stuck = true;
  }
  if (P.fork === 1) out.steer += 0.08 * (d.forkTo || 1);
  if (P.fork >= 2) out.stuck = true;
  if (P.block) out.power = 0.8;
  if (d.dead) out.power = 0;
  if (out.stuck) out.power = 0;
  out.steer = clamp(out.steer, -0.25, 0.25);
  return out;
}
/** Is it past riding: burning, burnt out, or so bent that it can only be pushed? */
export const spent = (health, kind) => !!health && (!!health.exploded || health.stage >= 3 || handling(health, kind).stuck);
/** The player's own bicycle, past riding (owner 2026-12-28: nobody repairs it, B brings a whole one): what becomes of the wreck → 1: it lies as
 *  the physics left it, 0: it is taken away, between: it shrinks away (the last second). o: {moving: it still slides, is in somebody's hands or
 *  its rider is being thrown off it, seen: the player looks at it, far: m from them, s: for how long it has lain so}; R m, T s. */
export const wreckStays = (o, R = 25, T = 30) => (o.moving ? 1 : !o.seen || o.far > R ? 0 : Math.max(0, Math.min(1, T + 1 - o.s)));
/** A kerb of h m met by a wheel at v m/s across it: → 0, 1 the rim is bent, 2 the tyre bursts. */
export function kerbBlow(kind, h, v, square = true) {
  if (LIGHT(kind)) return square && h > 0.05 && v > 6 ? 1 : 0; // (tests of tyres of 10 cm and more have no word on it: the rim only)
  const k = kind === "bus" ? 1.5 : kind === "suv" || kind === "ambulance" ? 1.3 : 1;
  return h < 0.05 ? 0 : v > (h > 0.09 ? 3 : 4.5) * k ? 2 : 0;
}
/** The step up in the ground between two places of a wheel, level(x, y) → m: {h, nx, ny: the unit way up it}; a slope is none: null. */
export function kerbBetween(level, x0, y0, x1, y1) {
  let a = [x0, y0], b = [x1, y1], za = level(...a), zb = level(...b); if (!(zb - za > 0.05)) return null;
  for (let i = 0; i < 6; i++) { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], z = level(...m); if (z - za > zb - z) { b = m; zb = z; } else { a = m; za = z; } }
  const h = zb - za; if (h < 0.05 || h > 0.4) return null;
  let nx = 0, ny = 0; for (let i = 0; i < 12; i++) { const t = (i * Math.PI) / 6, c = Math.cos(t), s = Math.sin(t), z = level(b[0] + c * 0.2, b[1] + s * 0.2) - za; nx += c * z; ny += s * z; }
  const n = Math.hypot(nx, ny); return n > 1e-3 ? { h, nx: nx / n, ny: ny / n } : null;
}
/** Where the wheels of a vehicle {kind, x, y, h} stand: [[name, x, y]]; box: its [length, width]. */
export function wheelsAt(st, [L, W]) {
  const c = Math.cos(st.h), s = Math.sin(st.h), at = (n, f, l) => [n, st.x + f * L * c - l * W * s, st.y + f * L * s + l * W * c];
  return LIGHT(st.kind) ? [at("f", 0.34, 0), at("r", -0.34, 0)] : [at("fl", 0.3, 0.42), at("fr", 0.3, -0.42), at("rl", -0.3, 0.42), at("rr", -0.3, -0.42)];
}
/** One blow at an engine or a tank does this at once: null, "smoke", "fire", "blast". */
export function burns(kind, side, u) {
  const F = HURT?.fire?.[LIGHT(kind) ? "moto" : "car"]; if (!F || kind === "bicycle" || kind === "xichlo") return null;
  if (LIGHT(kind) ? side === "B" : side === "L" || side === "R") return null; // (a car: engine ahead, tank behind; a motorbike: between the knees)
  return u >= F.blast ? "blast" : u >= F.fire ? "fire" : u >= F.smoke ? "smoke" : null;
}
