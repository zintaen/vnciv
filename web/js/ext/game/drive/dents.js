// What a crash leaves on a vehicle (pure: no DOM, no three.js; drawn by world/veh_damage.js): where it was hit, how hard,
// and what broke there. It lives in the vehicle's health (damage.js) as `dents`, so it goes with the vehicle from the
// traffic to the kerb to the player, and the repair shop takes it away (economy.js repairVehicle).
// Vehicle frame: u, w = −1..1 along its length (front +) and width (left +), so one record fits every model of a kind.
import { BODY, TWO_WHEELS } from "./crash.js";
import { burns, partsAt, stepOf } from "./blow.js";

export const MAX_HITS = 6;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Crush (m) of a body whose own speed is v m/s: linear above what bumpers take without a mark (barrier tests: 0.33 m at
 *  50 km/h; into a post deeper: 0.6 m at 40); a bus is stiffer, a bike's frame bends little. */
export function crushOf(kind, v, narrow = false) {
  const [k, cap] = TWO_WHEELS.has(kind) || kind === "xichlo" || kind === "bagac" ? [0.009, 0.075] : kind === "bus" ? [0.028, 0.35] : narrow ? [0.066, 0.6] : [0.028, 0.45];
  return clamp((v - 2.2) * k, 0, cap);
}

export const createDents = () => ({ rev: 0, hits: [], lamps: { fL: false, fR: false, rL: false, rR: false }, glass: {}, lost: {}, parts: {} });

/** m/s of own speed at which each thing cracks, breaks, comes off (laminated windscreens hold longer than side glass). */
export const LIMITS = { lamp: 3, screen: [4.5, 13], window: [3.5, 5.5], plate: 5, mirror: 3, bumper: 8 };

/** Record a blow on `health` (damage.js) of a vehicle {x, y, h, kind}: at (px, py), n (unit) from what it met toward it,
 *  v = its own speed (blow.js), narrow: a post (deep and local) rather than a wall or another vehicle. → true when it
 *  changed what is drawn. Same input, same damage. */
export function addHit(health, veh, { px, py, nx, ny, v, narrow = false }) {
  if (!health || !(v > 0.6) || !BODY[veh.kind]) return false;
  const [L, W] = BODY[veh.kind], c = Math.cos(veh.h), s = Math.sin(veh.h), dx = px - veh.x, dy = py - veh.y;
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
  const at = h.v, bike = TWO_WHEELS.has(veh.kind), left = h.w > -0.25, right = h.w < 0.25;
  if (end && at > LIMITS.lamp) {
    const k = side === "F" ? "f" : "r";
    if (left || bike) d.lamps[`${k}L`] = true;
    if (right || bike) d.lamps[`${k}R`] = true;
  }
  const pane = (key, [crack, gone]) => { d.glass[key] = Math.max(d.glass[key] || 0, at > gone ? 2 : at > crack ? 1 : 0); };
  if (side === "F") pane("F", LIMITS.screen);
  else if (side === "B") pane("B", LIMITS.window);
  else pane(`${side}${h.u > -0.12 ? "f" : "r"}`, LIMITS.window);
  if (at > 12) for (const k of ["Lf", "Rf", "Lr", "Rr"]) pane(k, [0, 15]); // (the whole body twisted)
  if (end && at > LIMITS.plate) d.lost[`plate${side}`] = true;
  if (end && at > LIMITS.bumper && !bike) d.lost[`bumper${side}`] = true;
  if (!end && at > LIMITS.mirror && h.u > -0.2) d.lost[`mirror${side}`] = true;
  if (side === "F" && at > (bike ? 3 : 11)) d.lost[h.w >= 0 ? "mirrorL" : "mirrorR"] = true;
  const P = (d.parts ||= {}); // (each part as hurt.json says: 1 dented, 2 loose, 3 off)
  for (const n of partsAt(veh.kind, side, h.u, h.w, h.narrow)) { const s = stepOf(veh.kind, n, at); if (s > (P[n] || 0)) P[n] = s; }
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
  const [L, W] = BODY[veh.kind], c = Math.cos(veh.h), s = Math.sin(veh.h), f = clamp(-(nx * c + ny * s) * 1.4, -1, 1) * L / 2, l = clamp((nx * s - ny * c) * 1.4, -1, 1) * W / 2;
  return { px: veh.x + f * c - l * s, py: veh.y + f * s + l * c, nx, ny };
}
/** A two-wheeler down on its side (+ fall leans right): scraped along it, the mirror under it gone. */
export function layDown(health, veh) {
  const l = veh.fallTo > 0 ? -1 : 1, W = BODY[veh.kind][1] / 2; // (+ w: left)
  return addHit(health, veh, { px: veh.x - Math.sin(veh.h) * l * W, py: veh.y + Math.cos(veh.h) * l * W, nx: Math.sin(veh.h) * l, ny: -Math.cos(veh.h) * l, v: 3.2 });
}
