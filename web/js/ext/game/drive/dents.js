// What a crash leaves on a vehicle (pure: no DOM, no three.js; drawn by world/veh_damage.js): where it was hit, how hard,
// and what broke there. It lives in the vehicle's health (damage.js) as `dents`, so it goes with the vehicle from the
// traffic to the kerb to the player, and the repair shop takes it away (economy.js repairVehicle).
// Vehicle frame: u, w = −1..1 along its length (front +) and width (left +), so one record fits every model of a kind.
import { BODY, TWO_WHEELS, hullOf } from "./crash.js";
import { burns, deadBy, partsAt, stepOf } from "./blow.js";

export const MAX_HITS = 6;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Crush (m) of a body whose own speed is v m/s: linear above what bumpers take without a mark (barrier tests: 0.33 m at
 *  50 km/h; into a post deeper: 0.6 m at 40); a bus is stiffer, a bike's frame bends little. */
export function crushOf(kind, v, narrow = false) {
  const [k, cap] = TWO_WHEELS.has(kind) || kind === "xichlo" || kind === "bagac" ? [0.009, 0.075] : kind === "bus" ? [0.028, 0.35] : narrow ? [0.066, 0.6] : [0.028, 0.45];
  return clamp((v - 2.2) * k, 0, cap);
}

export const createDents = () => ({ rev: 0, hits: [], lamps: {}, glass: {}, lost: {}, parts: {} });

/** m/s of own speed at which each thing cracks, breaks, comes off (laminated windscreens hold longer than side glass). */
/** Where the lamps, the indicators and the horn of a kind sit when its model does not say (its manifest line `lights`), as shares of half its width and length: the four corners. */
const LIGHTS = {
  two: [["headlamp", 0, 0.5], ["tail_lamp", 0, -0.9], ["signal_fl", 0.5, 0.5], ["signal_fr", -0.5, 0.5], ["signal_rl", 0.5, -0.8], ["signal_rr", -0.5, -0.8], ["horn", 0, 0.4]],
  four: [["lamp_fl", 0.75, 0.95], ["lamp_fr", -0.75, 0.95], ["lamp_rl", 0.75, -0.95], ["lamp_rr", -0.75, -0.95], ["signal_fl", 0.85, 0.95], ["signal_fr", -0.85, 0.95], ["signal_rl", 0.85, -0.95], ["signal_rr", -0.85, -0.95], ["horn", 0, 0.9]],
};
/** Those a blow at u, w of a side reaches, by name: at an end all across, or the struck half of it, or what a post hits; at a side what sits out there. */
export function lampsHit(veh, side, u, w, narrow = false) {
  const [L, W] = hullOf(veh), own = hullOf(veh).lights, all = own ? own.map((l) => [l.part, l.at[0] / (W / 2), l.at[2] / (L / 2)]) : LIGHTS[TWO_WHEELS.has(veh.kind) || veh.kind === "xichlo" || veh.kind === "bagac" ? "two" : "four"];
  const at = side === "F" || side === "B" ? ([, x, z]) => (side === "F") === z > 0 && (narrow ? Math.abs(x - w) * W < 0.7 : Math.abs(x) < 0.15 || (x > 0 ? w > -0.25 : w < 0.25))
    : ([, x, z]) => (side === "L" ? x : -x) > 0.45 && Math.abs(z - u) * L < 1;
  return [...new Set(all.filter(at).map(([n]) => n))];
}
/** The horn (a bicycle's bell) of a vehicle: 0 as new, 1 hoarse, 2 silent. */
export const hornOf = (health) => { const d = health?.dents; return d?.lamps.horn || d?.lamps.bell ? 2 : d?.parts?.horn || d?.parts?.bell ? 1 : 0; };

/** Record a blow on `health` (damage.js) of a vehicle {x, y, h, kind}: at (px, py), n (unit) from what it met toward it,
 *  v = its own speed (blow.js), narrow: a post (deep and local) rather than a wall or another vehicle. → true when it
 *  changed what is drawn. Same input, same damage. */
export function addHit(health, veh, { px, py, nx, ny, v, narrow = false }) {
  if (!health || !(v > 0.6) || !BODY[veh.kind]) return false;
  const [L, W] = hullOf(veh), c = Math.cos(veh.h), s = Math.sin(veh.h), dx = px - veh.x, dy = py - veh.y;
  let u = clamp((dx * c + dy * s) / (L / 2), -1, 1), w = clamp((-dx * s + dy * c) / (W / 2), -1, 1);
  const nl = nx * c + ny * s, nw = -nx * s + ny * c, end = Math.abs(nl) >= Math.abs(nw); // (its nose or tail, else a side)
  if (end) u = -Math.sign(nl); else w = -Math.sign(nw);
  const d = (health.dents ||= createDents()), side = end ? (u > 0 ? "F" : "B") : w > 0 ? "L" : "R";
  let h = d.hits.find((q) => q.side === side && Math.hypot((q.u - u) * L, (q.w - w) * W) < 1.1);
  if (!h && d.hits.length >= MAX_HITS) h = d.hits.reduce((a, b) => (Math.hypot(a.u - u, a.w - w) < Math.hypot(b.u - u, b.w - w) ? a : b));
  const before = h ? h.v : 0;
  if (h) h.v = Math.hypot(h.v, v); // (energies add up)
  else d.hits.push((h = { side, u, w, nl, nw, v, narrow }));
  if (before && crushOf(veh.kind, h.v) - crushOf(veh.kind, before) < 0.01 && Math.min(1, h.v / 6) - Math.min(1, before / 6) < 0.12) { h.v = before; return false; } // (scraping along: no redraw each frame)
  const at = h.v, bike = TWO_WHEELS.has(veh.kind);
  const part = (n) => stepOf(veh.kind, n, at), pane = (key, n) => { d.glass[key] = Math.max(d.glass[key] || 0, Math.min(2, n)); }; // (as hurt.json says; glass: 1 cracked, 2 gone)
  if (side === "F") pane("F", part("windscreen"));
  else pane(side === "B" ? "B" : `${side}${h.u > -0.12 ? "f" : "r"}`, part("back_glass")); // (a side pane is of the same glass)
  if (at > 12) for (const k of ["Lf", "Rf", "Lr", "Rr"]) pane(k, at > 15 ? 2 : 1); // (the whole body twisted)
  if (end && part(bike ? "plate_holder" : "bumper") === 3) d.lost[`plate${side}`] = true; // (a car's plate sits on its bumper)
  if (end && part("bumper") === 3) d.lost[`bumper${side}`] = true;
  if (part("mirror") === 3 && (end ? bike && side === "F" : h.u > -0.2)) d.lost[`mirror${end ? (h.w >= 0 ? "L" : "R") : side}`] = true;
  const P = (d.parts ||= {}); // (each part as hurt.json says: 1 dented, 2 loose, 3 off)
  const lit = lampsHit(veh, side, h.u, h.w, h.narrow); for (const n of lit) if (deadBy(veh.kind, n, at)) d.lamps[n] = true;
  for (const n of [...partsAt(veh.kind, side, h.u, h.w, h.narrow), ...lit]) { const s = stepOf(veh.kind, n, at); if (s > (P[n] || 0)) P[n] = s; }
  if (P.fork && !d.forkTo) d.forkTo = h.w >= 0 ? -1 : 1; // (it stays turned to the side of the blow; + right)
  const b = burns(veh.kind, side, v), engine = side === "F" || (bike && side !== "B");
  if (engine && stepOf(veh.kind, "block", v)) P.block = 1;
  if (b) health.hp = Math.min(health.hp, health.maxHp * (b === "smoke" ? 0.3 : 0.1)); // (health's own stages take it from there: damage.js)
  if (b && b !== "smoke") d.dead = true;
  if (b === "blast" && !health.exploded) { health.stage = 3; health.burnTimer = 1e-3; }
  for (const w of Object.keys(P)) if (P[w] >= 2 && /^wheel/.test(w)) (d.flat ||= {})[w.slice(6)] = true;
  d.rev++;
  return true;
}
/** A tyre burst (2) or a rim bent (1) by a kerb: wheel "fl" "fr" "rl" "rr", a two-wheeler's "f" "r". → true when that is new. */
export function hurtWheel(health, wheel, how) {
  const d = (health.dents ||= createDents()), P = (d.parts ||= {}), k = `wheel_${wheel}`;
  if (how > 1 ? d.flat?.[wheel] : P[k]) return false;
  if (how > 1) (d.flat ||= {})[wheel] = true; else P[k] = 1;
  d.rev++;
  return true;
}
/** Where a wall met the vehicle {x, y, h, kind}, n (unit) from the wall toward it: the point of its box that sticks out
 *  that way (its nose square on, a corner at an angle). */
export function wallContact(veh, nx, ny) {
  const [L, W] = hullOf(veh), c = Math.cos(veh.h), s = Math.sin(veh.h), f = clamp(-(nx * c + ny * s) * 1.4, -1, 1) * L / 2, l = clamp((nx * s - ny * c) * 1.4, -1, 1) * W / 2;
  return { px: veh.x + f * c - l * s, py: veh.y + f * s + l * c, nx, ny };
}
/** A two-wheeler that lies as its body does (q: its turn {x, y, z, w}): the mirror under it is gone, or it stood 0.4 m in the road. → true: it has just come off. */
export function mirrorUnder(health, q) {
  const y = 2 * (q.x * q.y + q.z * q.w), over = 1 - 2 * (q.x * q.x + q.z * q.z) < -0.35, off = [(over || y < -0.85) && "mirrorL", (over || y > 0.85) && "mirrorR"].filter((k) => k && !health.dents?.lost[k]); // (how far its left side, +x, looks up or down; over: on its head it stands on both)
  if (!off.length) return false; const d = (health.dents ||= createDents()); for (const k of off) d.lost[k] = true; d.rev++; return true;
}
/** A two-wheeler down on its side (+ fall leans right): scraped along it, the mirror under it gone. */
export function layDown(health, veh) {
  const l = veh.fallTo > 0 ? -1 : 1, W = hullOf(veh)[1] / 2; // (+ w: left)
  return addHit(health, veh, { px: veh.x - Math.sin(veh.h) * l * W, py: veh.y + Math.cos(veh.h) * l * W, nx: Math.sin(veh.h) * l, ny: -Math.cos(veh.h) * l, v: 3.2 });
}
