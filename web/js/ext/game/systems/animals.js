// G1.6 animals where the land fits (illustrative, near the player); divlife: which model fills each slot is the entity
// catalog's pick for the scene's region, month and hour (setLifeKinds, ext/game/life3d.js). w.animals: the current plan.
import { register } from "../registry.js";
import { rng, pathOf, vehicleAt, animalAt, heightOf, ringArea, strollOf, lies as rests } from "../logic.js";
import { getAsset, kitInfo, needLevel, waiting } from "../assets.js";
import { parseGlbRaw } from "../chars.js";
import { bonedAnimals, heeded, needOf } from "../world/boned.js";
import { coatOf } from "../world/fur.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, aE, out3 } from "../world/materials.js";
import { bodyDiscs } from "../world/place.js";
import { turnTo } from "../../../core/util.js";
import { depth } from "../../../core/rules/solid.js";
import { hk, kitDy } from "./houses.js";
import { keepClear, react, SHY, wingGeo } from "../world/startle.js";
import { walker, stepGait } from "../world/gait.js";
import { stepBeast, strikeBeast } from "../world/beast.js";
import { beastKg } from "../social/weight.js";
import { CircleGeometry, Color, CylinderGeometry, IcosahedronGeometry, Matrix4, MeshLambertMaterial, MeshStandardMaterial, Vector3 } from "../../../vendor/three/three.module.js";
import { VEH } from "../../street/mix.js";

/** Three hens on one round about (x, y): the same way, a third of it apart and at most two thirds of a pause out of step, so none walks into another (each on
 *  a round of its own they met there and pushed one another sideways, by the second of the day). */
export const flock = (x, y, rad, w, a, ph) => [0, 1, 2].map((i) => ({ x, y, rad, w, a: a + i * 2.0944, ph: ph + i / 3 }));

/** 1.6 m before the middle of the side (2.6 m or more) of a house's outline that lies nearest a street, off its carriageway: [x, y] or null. */
export function before(row, roadD) {
  let best = null, bd = 25; const n = row.length;
  for (let i = 2; i + 1 < n; i += 2) {
    const j = i + 3 < n ? i + 2 : 2, dx = row[j] - row[i], dy = row[j + 1] - row[i + 1], L = Math.hypot(dx, dy); if (L < 2.6) continue;
    const s = ringArea(row, 2) > 0 ? 1.6 : -1.6, x = (row[i] + row[j]) / 2 + (dy / L) * s, y = (row[i + 1] + row[j + 1]) / 2 - (dx / L) * s, d = roadD(x, y);
    if (d >= 3.4 && d < bd) { bd = d; best = [x, y]; }
  }
  return best;
}

register("scene", { id: "animals", order: 960, build(w) {
  const { C, occ, half, allB, roadD, wet, block, sp, pl, pool, ground0, surface } = w;
  // --- G1.6 animals where the land fits (illustrative, near the player): a dog in front of a shop now and then, chickens
  // by low houses (≤ 2 storeys), ducks on rivers and lakes, egrets at the water's edge, a buffalo with an egret on open
  // unbuilt ground of a town (< 6,000 buildings; no building within 40 m, no street within 30 m)
  const POOL = 40; // of one model at a time: more than are ever planned (one beyond it stood still where it was last drawn, unseen and solid)
  const ANIM = { dog: 8, chicken: 18, duck: 18, egret: 10, buffalo: 4 };
  const apool = new Map(); // kit model → pool
  w.animals = [];
  // divlife: which model fills a slot (dog, chicken, duck, egret, buffalo: the habitat the planner found) is the entity
  // catalog's pick for the scene's region, month and hour (setLifeKinds, ext/game/life3d.js); the slot name otherwise
  function planAnimals(x, y, seed) {
    const rr = rng(seed), out = [], cnt = {};
    const add = (slot, o) => { if ((cnt[slot] = (cnt[slot] || 0) + 1) <= ANIM[slot]) { const kind = w.lifeKinds?.animal ? w.lifeKinds.animal(slot, rr()) : slot; if (kind && !(slot !== "duck" && o.rad != null && w.solidStill?.(o.x, o.y, Math.max(1, o.rad) + 0.3, null, 0, false, true) /* (loose things too, as it walks) */)) out.push({ ...o, kind, slot }); } };
    const circle = (cx, cy, rad, w) => ({ x: cx, y: cy, a: rr() * 6.283, rad, w, ph: rr() * 6.283 });
    for (const row of w.allB) { // (any house, a plain block too: before its side nearest a street)
      if (Math.abs(row[2] - x) > 140 || Math.abs(row[3] - y) > 140) continue;
      const k = Math.round(row[2] * 10) * 31 + Math.round(row[3] * 10), dog = hk(k, 130) % 100 < 6, hens = heightOf(row) <= 7.5 && hk(k, 131) % 100 < 18; if (!dog && !hens) continue;
      const at = before(row, roadD); if (!at || wet(...at)) continue; const [mx, my] = at;
      if (dog) add("dog", circle(mx, my, 0.8 + rr(), (rr() < 0.5 ? -1 : 1) * 0.25));
      else if (hens) for (const o of flock(mx, my, 0.5 + rr(), (rr() < 0.5 ? -1 : 1) * 0.2, rr() * 6.283, rr() * 6.283)) add("chicken", o);
    }
    for (const row of C.rivers || []) { // ducks paddle along a river near its bank
      if (row[0] <= 6) continue;
      let close = false;
      for (let i = 1; i + 1 < row.length; i += 2) if (Math.abs(row[i] - x) < 220 && Math.abs(row[i + 1] - y) < 220) { close = true; break; }
      if (!close) continue;
      const p = pathOf(row, 1), lane = Math.min(row[0], 400) / 2 - 4;
      for (let i = 0; i < 4; i++) add("duck", { p, off: rr() * p.len, v: (i % 2 ? 1 : -1) * 0.35, lane, w: 0 });
    }
    for (const w of C.water || []) { // lakes: ducks a few metres in, egrets on the dry edge
      for (let i = 0; i + 1 < w.length; i += 2) {
        const vx = w[i], vy = w[i + 1];
        if (Math.abs(vx - x) > 200 || Math.abs(vy - y) > 200 || rr() > 0.12) continue;
        let cx = 0, cy = 0; for (let j = 0; j + 1 < w.length; j += 2) { cx += w[j]; cy += w[j + 1]; } cx /= w.length / 2; cy /= w.length / 2;
        const L = Math.hypot(cx - vx, cy - vy) || 1, ix = vx + ((cx - vx) / L) * 6, iy = vy + ((cy - vy) / L) * 6, ox = vx - ((cx - vx) / L) * 1.5, oy = vy - ((cy - vy) / L) * 1.5;
        const R = 1.8 + rr(), afloat = (r) => wet(ix, iy) && [0, 1, 2, 3, 4, 5, 6, 7].every((k) => wet(ix + r * Math.cos(k * 0.7854), iy + r * Math.sin(k * 0.7854))) && !out.some((o) => o.slot === "duck" && (o.p || Math.hypot(o.x - ix, o.y - iy) < o.rad + r + 1.5)); // (three on one round, on open water, clear of the next three's: a flock's body is 2.8 m wide)
        if (afloat(R + 1.5)) for (const o of flock(ix, iy, R, 0.12, rr() * 6.283, rr() * 6.283)) add("duck", o);
        if (!wet(ox, oy) && roadD(ox, oy) > 5 && !block.hit(ox, oy, 0.5)) add("egret", circle(ox, oy, 0.1, 0));
      }
    }
    for (let i = 0; i < 60 && allB.length < 6000 && (cnt.buffalo || 0) < ANIM.buffalo; i++) { // open ground, in towns (not the big cities' parks)
      const bx = x + (rr() - 0.5) * 500, by = y + (rr() - 0.5) * 500;
      if (Math.abs(bx) > half - 20 || Math.abs(by) > half - 20 || wet(bx, by) || roadD(bx, by) < 30 || block.hit(bx, by, 40)) continue;
      add("buffalo", circle(bx, by, 2.5, 0.03)); add("egret", circle(bx + 2, by + 1, 0.4, 0.05));
    }
    // (none crosses a street: Law 36/2024 Article 32, no animal let loose on a road)
    return out;
  }
  let lastAT = null, drawn = 0; const boned = bonedAnimals(w, parseGlbRaw);
  const legged = (a, n) => { const q = walker(a, n); return Object.assign(pool(q.geometry, q.material, n), { G: q.G, gait: q.gait }); }; // (its legs: world/gait.js)
  // what comes at them: the player on foot or its vehicle (w.ride) and the traffic round it, with their speeds [{x, y, vx, vy, L, W}]
  const T = [], was = new Map(), mW = new Matrix4(), mI = new Matrix4(), col = new Color();
  const see = (id, x, y, L, W, dt) => { const p = was.get(id), far = !p || Math.hypot(x - p[0], y - p[1]) > 60 * dt + 2; T.push({ x, y, vx: far ? 0 : (x - p[0]) / dt, vy: far ? 0 : (y - p[1]) / dt, L, W }); now.set(id, [x, y]); };
  let now = new Map();
  const look = (dt) => {
    if (!(dt > 0)) return; T.length = 0; now = new Map(); const me = w.lastView || pl;
    if (w.ride) see("me", w.ride.x, w.ride.y, (w.ride.len || 2) / 2, (w.ride.w || 0.8) / 2, dt); else see("foot", me[0], me[1], 0, 0, dt);
    for (const a of w.carsAt?.(me[0], me[1], 90) || []) if (a.alpha > 0.5 && Math.abs(a.x - me[0]) < 90 && Math.abs(a.y - me[1]) < 90) { const K = VEH[a.kind]; see(a.id, a.x, a.y, (a.len || K.lenM) / 2, (a.w || K.wM) / 2, dt); }
    was.clear(); for (const [k, v] of now) was.set(k, v);
  };
  /** Is a vehicle or somebody there at height z? A bird low over the road rises before it, as before a wall. */
  const inTraffic = (x, y, z) => { let hit = false; const me = { x, y, r: 0.6, z0: z - 0.3, z1: z + 0.8 }, look = (b) => { hit ||= Math.abs(b.x - x) < 12 && Math.abs(b.y - y) < 12 && depth(me, { ...b, alt: undefined }) > 0; }; w.carBodies?.(look, x, y, 12); w.crowdBodies?.(look, x, y, 12); if (w.ride) look({ x: w.ride.x, y: w.ride.y, h: w.ride.h, L: w.ride.len || 2, W: w.ride.w || 0.8, z0: 0, z1: 1.8 }); return hit; };
  const free = (x, y) => !w.solidStill(x, y, 0.25, null, 0, false, true) && roadD(x, y) > 0.5;
  /** An animal keeps out of the others (those not placed yet this frame: where they stood), and small ones out of the vehicles (core/rules/solid.js). */
  const spots = new Map(), P2 = [0, 0]; // animal (or "me") → [x, y, r]
  const taken = (x, y, r, o, still) => { if (still(x, y)) return true; for (const [k, v] of spots) if (k !== o && Math.hypot(v[0] - x, v[1] - y) < r + v[2] - 0.01) return true; for (const v of w.drawn?.values() || []) if (Math.hypot(v[0] - x, v[1] - y) < r + 0.25) return true; P2[0] = x; P2[1] = y; w.clearOfCars?.(P2, r, () => true); return P2[0] !== x || P2[1] !== y || parkedAt(x, y, r).some((d) => Math.hypot(d[0] - x, d[1] - y) < r + d[2] - 0.01); };
  const parkedAt = (x, y, R) => sp.occ?.near(x, y, R, (k) => /^parked/.test(k)) || [];
  /** The vehicles near (x, y), parked, standing or driving, as discs [x, y, r]: a beast as big as a man goes round them too (a small one round the parked ones; clearOfCars keeps it out of the others). */
  const vehiclesAt = (x, y, R) => { const out = parkedAt(x, y, R).map((d) => [d[0], d[1], d[2]]); w.carBodies?.((b) => { if (Math.hypot(b.x - x, b.y - y) < R + b.L / 2) out.push(...bodyDiscs(b.x, b.y, b.h, b.W, b.L, true)); }, x, y, R + 10); return out; };
  const roundOf = (s) => Math.hypot(Math.min(s.w, s.l), s.l) / 2; // (m: the circle its body turns in, corners too)
  const apart = (o, q, dt) => {
    const s = sizeOf(o.kind); if (!s) return; const r = roundOf(s), was = o.pose, placed = [...spots].filter(([k]) => k !== o).map(([, v]) => v).concat(o.slot === "duck" ? [] : s.l > 1.2 ? vehiclesAt(q[0], q[1], r + 4) : parkedAt(q[0], q[1], r + 2)), swims = o.slot === "duck", still = (x, y) => swims ? !wet(x, y) || block.hit(x, y, r) : (s.l > 1.2 && sp.clear(x, y) < s.l / 2) /* (a beast stands and walks beside the carriageway, no part of it over the edge; roadD is the way to the road's middle: with it one stood in the lane) */ || w.solidStill(x, y, Math.hypot(s.w, s.l) / 2, null, 0, false, true) || !!w.railSoon?.(x, y), pen = () => Math.max(0, ...placed.map(([x, y, R]) => r + R - Math.hypot(q[0] - x, q[1] - y))), hits = () => placed.some(([x, y, R]) => Math.hypot(q[0] - x, q[1] - y) < r + R - 0.01);
    const x0 = q[0], y0 = q[1]; for (let k = 0; k < 4 && hits(); k++) for (const [x, y, R] of placed) { const dx = q[0] - x, dy = q[1] - y, d = Math.hypot(dx, dy) || 0.01, n = r + R - d; if (n > 0) { q[0] += (dx / d) * n; q[1] += (dy / d) * n; } }
    if (s.l < 1.2 && w.clearOfCars) { P2[0] = q[0]; P2[1] = q[1]; w.clearOfCars(P2, r + 0.1, (x, y) => !w.solidStill(x, y, 0.25, null, 0, false, true)); if (Math.hypot(P2[0] - q[0], P2[1] - q[1]) > 0.01) { q[0] = P2[0]; q[1] = P2[1]; if (!hits() && !taken(q[0], q[1], r, o, still)) { spots.set(o, [q[0], q[1], r]); return; } } }
    // held up (a thing on its way, no room): on foot round it, or where it stood, until it is back on its way
    const back = was && Math.hypot(q[0] - was[0], q[1] - was[1]), ride = w.ride && Math.abs(w.ride.x - q[0]) < 8 && Math.abs(w.ride.y - q[1]) < 8;
    if (!ride && still(q[0], q[1]) && (!was || still(was[0], was[1]))) { // (set down in something: the nearest free ground)
      let ok = false; for (let d = 0.3; d < 6 && !ok; d += 0.3) for (let k = 0; k < 12 && !ok; k++) { const x = x0 + Math.cos(k * 0.5236) * d, y = y0 + Math.sin(k * 0.5236) * d; if (!still(x, y)) { q[0] = x; q[1] = y; ok = !hits(); } } if (ok) o.held = true;
    } else if (was && back < 12 && !ride && !still(was[0], was[1]) && (hits() || still(q[0], q[1]) || (o.held && back > 0.05))) {
      const to = [q[0], q[1]], shut = hits() || still(q[0], q[1]), deep = (q[0] = was[0], q[1] = was[1], pen()), step = deep > 0.01 ? 1.6 * dt : Math.min(back, 1.6 * dt), h = Math.atan2(to[1] - was[1], to[0] - was[0]), side = o.side || 1; o.held = true; let ok = false;
      if (deep > 0.01 || back > 0.4 || !shut) for (const k of deep > 0.01 ? [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1, 2.8] : [0, 0.7, -0.7, 1.4, -1.4] /* (back only out of another's body: with something on its way it would step to and fro; the side it went round last comes first, and as near as it gets to a place that is taken it stands: it spun on the spot) */) { const a = k * side; q[0] = was[0] + Math.cos(h + a) * step; q[1] = was[1] + Math.sin(h + a) * step; if (!still(q[0], q[1]) && (!hits() || pen() < deep - 1e-3)) { ok = true; if (a) o.side = Math.sign(a); q[2] = h + a; q[3] = dt > 0 ? step / dt : 0; break; } }
      if (!ok) { q[0] = was[0]; q[1] = was[1]; q[3] = 0; }
    } else o.held = false;
    // whatever led it there, a small one ends in nothing: where it stood if that is free, else the nearest free ground
    if (s.l < 1.2 && !swims && taken(q[0], q[1], r, o, still)) {
      const a = was && back < 1 ? was : null; let to = a && !taken(a[0], a[1], r, o, still) ? [a[0], a[1]] : null; for (let d = 0.25; d < 3.6 && !to; d += 0.25) for (let k = 0; k < 12 && !to; k++) { const x = q[0] + Math.cos(k * 0.5236) * d, y = q[1] + Math.sin(k * 0.5236) * d; if (!taken(x, y, r, o, still)) to = [x, y]; } if (to) { q[0] = to[0]; q[1] = to[1]; }
    }
    spots.set(o, [q[0], q[1], r]);
  };
  /** A beast as big as a man, and a dog, turns or steps into nobody and into no post (a buffalo gives way by turning first, and its rump went through who had run up beside it): the player, people, the traffic. It keeps its heading, or its
   *  place, or both. */
  const keepOut = (o, q) => {
    const p = o.pose, z = sizeOf(o.kind), at = (x, y, h) => ({ x, y, h, L: z.l, W: Math.min(z.w, z.l) }), m = w.me || [...pl, null], up = m[2] == null ? 0 : m[2] - surface(m[0], m[1]), L = w.ride ? [{ x: w.ride.x, y: w.ride.y, h: w.ride.h, L: w.ride.len || 2, W: w.ride.w || 0.8, z0: 0, z1: 1.5 }] : [{ x: m[0], y: m[1], r: 0.3, z0: up, z1: up + 1.7 }], near = (b) => { if (Math.hypot(b.x - q[0], b.y - q[1]) < 12) L.push(b); }; w.crowdBodies?.(near, q[0], q[1], 12); w.carBodies?.(near, q[0], q[1], 12); for (const [x, y, r] of w.standing?.(q[0], q[1], 2.5) || []) L.push({ x, y, r, z0: 0, z1: 6 }); /* (a post beside it: a dog turned its side into one) */ for (const a of w.animals) { const s = a !== o && a.pose && sizeOf(a.kind); if (s) near({ x: a.pose[0], y: a.pose[1], h: a.pose[2], z0: a.pose[4] || 0, ...lies(a, s) }); }
    const k = keepClear(p, [q[0], q[1], o.hs], (x, y, h) => Math.max(0, ...L.map((c) => depth({ ...at(x, y, h), z0: 0, z1: z.h }, c)))); o.hs = k[2];
    if (k[0] !== q[0] || k[1] !== q[1]) { q[0] = k[0]; q[1] = k[1]; q[3] = 0; const me = spots.get(o); if (me) { me[0] = q[0]; me[1] = q[1]; } }
  };
  // where they are, for whoever must not walk through them (world.js bodies)
  w.bodies.push((put) => { w.animals.forEach((o, i) => { const p = o.pose, q = p && sizeOf(o.kind); if (q) put({ cls: "animal", id: `animal${i}`, get alt() { return (o.slot === "duck" ? ground0(p[0], p[1]) : surface(p[0], p[1])) + (p[4] || 0); } /* (its underside as drawn, in flight too: core/rules/solid.js depth; without its height a heron 9 m up stood on the road) */, kind: o.kind, x: p[0], y: p[1], h: p[2], z0: p[4] || 0, ...lies(o, q) }); }); });
  /** A small animal's ground, as big as it needs to turn on the spot: who walks keeps off that, not off its box (it turned into who had stepped up beside it). */
  w.animalAt = (x, y, r) => { for (const [o, v] of spots) if (o !== "me" && v[2] < 0.6 && Math.hypot(v[0] - x, v[1] - y) < r + v[2]) return true; return false; }; // (a buffalo looks before it turns: keepOut)
  const LIE = 1.5; // (rad: on its side)
  const lies = (o, q) => { const k = (o.fall?.roll || 0) ** 2, w = Math.min(q.w, q.l), W = w + (q.h - w) * k; return { L: q.l, W, z1: (o.pose[4] || 0) + q.h + (q.b - q.h) * k }; }; // (on its side as wide as it was tall)
  /** Off it runs, the way (vx, vy) sends it (world/startle.js brings it home again). */
  const bolt = (o, vx, vy) => { const p = o.pose, b = o.base; if (SHY[o.slot] && b) o.st = { x: p[0] - b[0], y: p[1] - b[1], z: 0, h: o.hs ?? p[2], v: 0, mode: "go", t: 0, dir: Math.atan2(vy, vx), n: 1 }; };
  /** A thrown animal's next place: room there, and no deeper in a vehicle than it is (one hit from its other side slid 0.4 m into the player's car). */
  const flies = (o, q, r) => { const s = sizeOf(o.kind), can = room(o, r), L = []; if (!s) return can; const near = (b) => { if (Math.hypot(b.x - q[0], b.y - q[1]) < 12) L.push(b); }; if (w.ride) near({ x: w.ride.x, y: w.ride.y, h: w.ride.h, L: w.ride.len || 2, W: w.ride.w || 0.8, z0: 0, z1: 1.5 }); w.carBodies?.(near, q[0], q[1], 12);
    const z = o.fall.z || 0, in_ = (x, y) => Math.max(0, ...L.map((b) => depth({ x, y, h: o.pose[2], ...lies(o, s), z0: z, z1: z + s.h }, b))), was = in_(q[0], q[1]); return (x, y) => can(x, y) && in_(x, y) <= was + 1e-6; };
  const room = (o, r) => (x, y) => (o.slot === "duck" ? wet(x, y) : !wet(x, y) && !w.solidStill(x, y, r, null, 0, false, true)) && ![...spots].some(([k, v]) => k !== o && Math.hypot(v[0] - x, v[1] - y) < r + v[2]);
  /** The animals within r of (x, y) for a blow: [{id, x, y, h, L, W, z0, z1, kg, vx, vy, hit(vx, vy, vz: m/s it is given) → step 0..4, push(dx, dy): out of what struck it → was there room}]. */
  w.beasts = (x, y, r) => w.animals.flatMap((o, i) => { const p = o.pose, q = p && sizeOf(o.kind); if (!q || Math.hypot(p[0] - x, p[1] - y) > r + q.l / 2) return [];
    return [{ id: `animal${i}`, slot: o.slot, x: p[0], y: p[1], h: p[2], z0: p[4] || 0, ...lies(o, q), ...(!o.fall && { W: q.b }), kg: beastKg(o.kind, q.l), vx: o.fall?.vx || 0, vy: o.fall?.vy || 0,
      hit(vx, vy, vz) { const s = strikeBeast({ h: p[2], four: /dog|buffalo/.test(o.slot), fall: o.fall }, vx, vy, vz); if (s.fall) { o.fall = s.fall; o.st = null; } else if (s.step) bolt(o, vx, vy); w.moved?.(); return s.step; },
      push(dx, dy) { const ok = room(o, Math.min(q.w, q.l) / 2)(p[0] + dx, p[1] + dy); if (ok) { p[0] += dx; p[1] += dy; if (spots.has(o)) spots.get(o).splice(0, 2, p[0], p[1]); w.moved?.(); } return ok; } }]; });
  // wings, for any bird's model: two a bird, at its shoulders, in its own colour (startle.js wingGeo)
  let wings = null; const size = new Map();
  const sizeOf = (kind) => {
    let q = size.get(kind); if (q) return q;
    const g = getAsset(kind)?.geometry; if (!g) return null; if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox, c = g.attributes.color, n = [0, 0, 0]; if (c) for (let i = 0; i < c.count; i++) { n[0] += c.getX(i) / c.count; n[1] += c.getY(i) / c.count; n[2] += c.getZ(i) / c.count; }
    const P = g.attributes.position, zm = (b.min.z + b.max.z) / 2; let trunk = 0, low = 0; for (let i = 0; i < P.count; i++) { const x = Math.abs(P.getX(i)); low = Math.max(low, x * Math.sin(LIE) - (P.getY(i) - b.min.y) * Math.cos(LIE)); if (Math.abs(P.getZ(i) - zm) < 0.1 * (b.max.z - b.min.z)) trunk = Math.max(trunk, x * 2); } // (its trunk, without horns or wings; low: how far it must be raised to lie on the ground)
    size.set(kind, (q = { low, b: trunk || b.max.x - b.min.x, h: b.max.y - b.min.y, l: b.max.z - b.min.z, w: b.max.x - b.min.x, c: c ? n : [0.8, 0.8, 0.78] })); return q;
  };
  // what an animal leaves: a wet patch, droppings; both dry, shrink and are gone (nothing is ever left on people, vehicles, plinths or signs, nor near an altar, a grave, a flag, heritage or food, world/boned.js heeded: it goes to a trunk or a lamp post, or on open ground)
  const LEFT = [], DRY = 100, FLOW = 1.5; let wetPool = null, dropPool = null, jetPool = null;
  const alone = (o) => { for (const [k, v] of spots) if (k !== o && Math.hypot(v[0] - o.pose[0], v[1] - o.pose[1]) < 1.6 + v[2]) return false; for (const v of w.drawn?.values() || []) if (Math.hypot(v[0] - o.pose[0], v[1] - o.pose[1]) < 1.8) return false; return true; };
  /** Its need at this stop, once a stop; a dog turns its left side to the post it marks. */
  const relieve = (o, rig, t, q) => {
    const [P, W] = strollOf(o), u = t + o.ph * P, n = Math.floor(u / P), len = boned.len(rig), p = u - n * P; if (!len || !o.pose || o.fall || o.st || o.held || q[3] > 0.05) { if (q[3] > 0.05 || o.fall || o.st) o.need = null; return; }
    if (o.stop !== n) {
      o.stop = n; o.need = o.lie = o.leaf = null; if (p > 0.5) return; const [x, y] = o.pose, post = (sp.occ?.near(x, y, 1.1, (k) => k === "street" || k === "rooted") || []).find((d) => d[2] < 0.5);
      if ((o.need = needOf(o, n, post, alone(o), len)) && heeded(x, y, w)) o.need = null; if (o.need) { o.face = o.need === "pee" ? Math.atan2(post[1] - y, post[0] - x) - Math.PI / 2 : null; o.aim = post ? Math.min(0.3, Math.hypot(post[0] - x, post[1] - y) - post[2]) : 0; o.lie = o.need === "scrape" ? null : t + P - W - p - (o.need === "poo" ? 1.2 : len[o.need] - 0.7); }
    }
    if (len.rear && !o.need && o.leaf === null) { const e = sp.occ?.near(o.pose[0], o.pose[1], 1.9, (k) => k === "rooted")?.[0]; o.leaf = e && Math.hypot(e[0] - o.pose[0], e[1] - o.pose[1]) > 0.8 + e[2] ? Math.atan2(e[1] - o.pose[1], e[0] - o.pose[0]) : undefined; } // (a goat reaches up into a tree, never into the air)
    if (o.need ? o.face != null : o.leaf != null) q[2] = o.need ? o.face : o.leaf;
    if (o.lie && t > o.lie) { const s = sizeOf(o.kind), [x, y, h] = o.pose, lifts = o.need === "pee", side = lifts ? o.aim : 0, back = lifts ? 0.22 : 0.3, sb = s && s.l * (lifts ? 0.08 : 0.27); if (s) LEFT.push({ from: o.need === "poo" ? null : [x - Math.cos(h) * sb - Math.sin(h) * 0.02, y - Math.sin(h) * sb + Math.cos(h) * 0.02, s.h * (lifts ? 0.42 : 0.2)], x: x - Math.cos(h) * s.l * back - Math.sin(h) * side, y: y - Math.sin(h) * s.l * back + Math.cos(h) * side, t, r: Math.sqrt(s.l) * (o.need === "poo" ? 1 : 0.13), poo: o.need === "poo", cow: s.l > 1.2, ph: o.ph }); if (LEFT.length > 24) LEFT.shift(); o.lie = null; }
  };
  /** The stream itself, FLOW s long: it falls in an arc from the animal to the patch, unsteady, thinner as it falls, and is drawn off from above when it ends. */
  const jA = new Vector3(), jB = new Vector3(), JET = 12;
  const jet = (l, a, y) => {
    const [X, Y, H] = l.from, at = (u, v) => v.set(X + (l.x - X) * u, y + H * (1 - u * (0.25 + 0.75 * u)), -(Y + (l.y - Y) * u)), len = 0.22; // (0.22 s to the ground)
    for (let i = 0; i < JET; i++) {
      const u = i / JET, m = u + 0.5 / JET; if (m * len > a || m * len < a - FLOW) continue; at(u, jA); at(u + 1 / JET, jB); const d = jB.sub(jA), L = d.length(), r = 0.0034 * (1 - 0.4 * m) * (0.75 + 0.45 * Math.sin(m * 21 - a * 47) * m);
      tmpM.compose(jA.addScaledVector(d, 0.5), tmpQ.setFromUnitVectors(UP, d.divideScalar(L)), tmpS.set(r, L * 1.06, r)); jetPool.put(tmpM);
    }
  };
  const leavings = (t) => {
    for (let i = LEFT.length; i--;) if (t - LEFT[i].t > DRY || t < LEFT[i].t) LEFT.splice(i, 1); if (!LEFT.length && !wetPool) return;
    wetPool ||= pool(new CircleGeometry(1, 18).rotateX(-Math.PI / 2), new MeshLambertMaterial({ color: "#2b2722", transparent: true, opacity: 0.34, depthWrite: false }), 24, false); jetPool ||= pool(new CylinderGeometry(1, 1, 1, 6), new MeshStandardMaterial({ color: "#e8d890", transparent: true, opacity: 0.6, roughness: 0.12 }), JET * 4, false); dropPool ||= pool(new IcosahedronGeometry(1, 1), new MeshLambertMaterial({ color: "#4a3521" }), 96, false); wetPool.m.castShadow = false;
    wetPool.reset(); dropPool.reset(); jetPool.reset();
    for (const l of LEFT) {
      const a = t - l.t, k = Math.min(1, a / (l.from ? FLOW : 0.8)) * Math.min(1, (DRY - a) / 40), y = surface(l.x, l.y); // (it spreads at once, as long as it runs, and dries over the last 40 s)
      if (l.from && a < FLOW + 0.22) jet(l, a, y);
      if (!l.poo || l.cow) { const r = l.poo ? 0.17 : l.r; mW.makeScale(r * k, 1, r * 0.8 * k); mW.elements[12] = l.x; mW.elements[13] = y + 0.012; mW.elements[14] = -l.y; wetPool.put(mW); if (!l.poo) continue; }
      for (let j = 0; j < 3; j++) { const r = l.cow ? 0.10 : 0.017, b = l.ph * 9 + j * 2.1, d = l.cow ? 0.05 : 0.02; mW.makeScale(r * k, r * (l.cow ? 0.28 : 0.8) * k, r * (l.cow ? 1 : 1.5) * k); mW.elements[12] = l.x + Math.cos(b) * d; mW.elements[13] = y + r * 0.2; mW.elements[14] = -l.y - Math.sin(b) * d; dropPool.put(mW); }
    }
    wetPool.done(); dropPool.done(); jetPool.done();
  };
  const flap = (o, t, k, fly) => { // (tmpM: the bird)
    const q = sizeOf(o.kind); if (!q) return;
    wings ||= pool(wingGeo(), new MeshLambertMaterial(), 80, false);
    const beat = Math.sin(t * (fly ? 15 : 34) + o.ph * 9) * (k > 0.6 ? 0.8 : 0.3) + (fly ? 0.12 : 0.3), span = fly ? q.l * 0.95 : q.l * 0.4;
    for (const s of [1, -1]) {
      mW.makeRotationZ(s * beat); mW.elements[12] = s * 0.03; mW.elements[13] = q.h * (fly ? 0.62 : 0.6); mW.elements[14] = 0;
      mI.makeScale(s * span, span, q.l * (fly ? 0.42 : 0.35)); mW.multiply(mI).premultiply(tmpM);
      if (wings.ok()) wings.put(mW), wings.m.setColorAt(Math.max(0, wings.at() - 1), col.setRGB(...q.c));
    }
  };
  return {
    update(t) {
      const animals = w.animals;
      if (animals.length || drawn) { // (none any more: the last ones go from the picture too)
        drawn = animals.length;
        for (const p of apool.values()) p.reset();
        wings?.reset(); spots.clear(); if (!w.ride) spots.set("me", [w.me?.[0] ?? pl[0], w.me?.[1] ?? pl[1], 0.3]); for (const o of animals) { const p = o.pose, s = p && o.slot !== "egret" && sizeOf(o.kind); if (s) spots.set(o, [p[0], p[1], roundOf(s)]); }
        const dtA = Math.min(0.5, Math.max(0, t - (lastAT ?? t))); lastAT = t; look(dtA);
        for (const o of animals) {
          const ap = apool.get(o.kind);
          if (!ap?.ok()) continue;
          if (o.p) { vehicleAt(o, t, out3); out3[3] = Math.abs(o.v); } else { const S = strollOf(o); animalAt(o, t, S[0], S[1], S[2], out3); }
          let up = 0, beat = 0, lying = 0; const base = (o.base ||= [0, 0]); base[0] = out3[0]; base[1] = out3[1];
          if (o.fall) { // (thrown: world/beast.js)
            const f = o.fall, q = [o.pose[0], o.pose[1]], s = sizeOf(o.kind); if (dtA > 0 && !stepBeast(f, q, dtA, flies(o, q, s ? Math.min(s.w, s.l) / 2 : 0.2), s ? 0.55 * Math.sqrt(s.h) : 0.3)) { o.fall = null; o.pose[0] = q[0]; o.pose[1] = q[1]; o.pose[4] = 0; bolt(o, Math.cos(o.hs) + (f.vx || 0), Math.sin(o.hs) + (f.vy || 0)); }
            if (s && s.l < 1.2 && dtA > 0 && f.z < 0.5) { const r = s.l / 2, can = room(o, Math.min(s.w, s.l) / 2); P2[0] = q[0]; P2[1] = q[1]; w.clearOfCars?.(P2, r, can); if (can(P2[0], P2[1])) { q[0] = P2[0]; q[1] = P2[1]; } } // (it cannot slide on, and the vehicle can: a hen lay between a wall and the bumper, 20 cm in it. Out by the nearest side with room)
            out3[0] = q[0]; out3[1] = q[1]; out3[2] = o.hs; out3[3] = 0; up = f.z; lying = o.fall ? f.side * f.roll * f.roll * LIE : 0; if (s) spots.set(o, [q[0], q[1], roundOf(s)]);
          } else if (SHY[o.slot] && dtA > 0 && (!rests(o) || o.st)) { // (out of the way of who comes: world/startle.js)
            if (!o.st && !o.p && o.pose) { const dx = o.pose[0] - out3[0], dy = o.pose[1] - out3[1]; if (Math.hypot(dx, dy) > 0.5) { o.x += dx; o.y += dy; base[0] = out3[0] += dx; base[1] = out3[1] += dy; } } // (set down beside its place, which something fills: that is its place now, and it looks from there. A hen in Tuy Hòa stood in the car's way and looked from 3 m beside it)
            const r = react(o, o.slot, out3, T, dtA, free, wet, (x, y, z) => (block.hit(x, y, 0.4) && block.top(x, y, 0.4) > z - 0.5) || inTraffic(x, y, z)); if (r !== out3) { out3[0] = r[0]; out3[1] = r[1]; out3[2] = r[2]; out3[3] = r[3]; up = r[4]; beat = r[5]; o.hs = r[2]; }
          }
          let aside = false; // (a small one made to give way turns as fast as one that flees: world/startle.js)
          if (o.slot !== "egret" && !lying && !o.fall) {
            const x = out3[0], y = out3[1], p = o.pose; apart(o, out3, dtA);
            if (up < 0.1 && p && dtA > 0 && Math.hypot(out3[0] - x, out3[1] - y) > 0.01) { // (moved aside: it faces and steps the way it really goes)
              const dx = out3[0] - p[0], dy = out3[1] - p[1], v = Math.hypot(dx, dy) / dtA; if (v > 0.1) { out3[2] = Math.atan2(dy, dx); out3[3] = Math.min(v, 3); aside = sizeOf(o.kind)?.l < 1.2; } else out3[3] = 0;
              const me = spots.get(o); // (it turns first, standing, then goes; one that is pushed gives way at once)
              if (me && v > 0.1 && Math.cos(out3[2] - (o.hs ?? out3[2])) < 0.85 && !(sizeOf(o.kind).l < 1.2 && (P2[0] = p[0], P2[1] = p[1], w.clearOfCars?.(P2, me[2] + 0.1), Math.hypot(P2[0] - p[0], P2[1] - p[1]) > 0.01 || w.solidStill(p[0], p[1], me[2] - 0.02, null, 0, false, true))) && ![...spots].some(([k, [a, b, R]]) => k !== o && Math.hypot(p[0] - a, p[1] - b) < R + me[2] - 0.01)) { me[0] = out3[0] = p[0]; me[1] = out3[1] = p[1]; out3[3] = 0; }
            }
          }
          // turns are smooth (a buffalo turning round at the end of its walk turns standing); standing: a chicken pecks,
          // a buffalo grazes head down; o.pose = what was drawn (tools/regress.py motion3d)
          const rig = kitInfo(o.kind)?.rig; if (rig) relieve(o, rig, t, out3);
          o.hs = o.hs === undefined ? out3[2] : turnTo(o.hs, out3[2], (aside ? 11 : 2.5) * dtA);
          if (o.pose && !lying && dtA > 0 && up < 0.1 && sizeOf(o.kind)?.l > 0.6) keepOut(o, out3);
          const still = out3[3] < 0.05;
          const peck = !still ? 0 : o.slot === "chicken" ? Math.max(0, Math.sin(t * 3 + o.ph)) * 0.35 : o.slot === "buffalo" && !ap.G ? 0.12 + 0.05 * Math.sin(t * 0.5 + o.ph) : 0;
          const ps = (o.pose ||= [0, 0, 0, 0]); ps[0] = out3[0]; ps[1] = out3[1]; ps[2] = o.hs; ps[3] = out3[3]; ps[4] = up;
          tmpQ.setFromEuler(aE.set(o.slot === "egret" && up > 0.05 ? Math.min(0.9, up * 0.6) : peck, o.hs + Math.PI / 2, 0));
          tmpM.compose(tmpP.set(out3[0], o.slot === "duck" ? ground0(out3[0], out3[1]) + 0.08 : surface(out3[0], out3[1]) + kitDy(o.kind) + up, -out3[1]), tmpQ, tmpS.set(1, 1, 1)); // (a duck floats on the water)
          if (rig && boned.draw(o, rig, tmpM, t, out3[3], strollOf(o), dtA)) continue;
          if (lying) { const s = sizeOf(o.kind); if (s) { mI.makeRotationZ(lying); mI.elements[12] = (s.h / 2) * Math.sin(lying); mI.elements[13] = s.low * Math.abs(Math.sin(lying)) / Math.sin(LIE); tmpM.multiply(mI); } }
          const at = ap.at(); ap.put(tmpM);
          if (rig && ap.at() > at) { ap.m.setColorAt(at, coatOf(o.ph)); ap.m.instanceColor.needsUpdate = true; } // (the same coat as near by)
          if (ap.G) { // its legs; standing on open ground it grazes, its head up again now and then
            const q = stepGait((o.gait ||= [o.ph, 0, 0]), o.slot === "duck" ? 0 : out3[3], ap.G.leg, o.slot === "buffalo" && !o.fall && Math.sin(t * 0.35 + o.ph) > -0.5 ? ap.G.dip : 0, dtA);
            if (ap.at() > at) ap.gait.setXYZ(at, q[0], q[1], q[2]);
          }
          if (beat > 0) flap(o, t, beat, o.slot === "egret");
        }
        boned.end(); leavings(t);
        for (const p of apool.values()) { p.done(); if (p.gait) p.gait.needsUpdate = true; }
        if (wings) { wings.done(); if (wings.m.instanceColor) wings.m.instanceColor.needsUpdate = true; }
      }
    },
    relife(x, y) {
      if (!apool.size) return; const near = (a, b) => Math.hypot(a - x, b - y) < 60 /* (hens are planned 140 m round) */, stay = w.lifeNew ? [] : w.animals.filter((o) => o.pose && near(o.pose[0], o.pose[1])), n = {}; for (const o of stay) n[o.slot] = (n[o.slot] || 0) + 1;
      const q = [0, 0, 0]; w.animals = [...stay, ...planAnimals(x, y, 41 + w.lifeN).filter((o) => { if (!stay.length) return true; if (o.p) vehicleAt(o, w.nowT || 0, q); else [q[0], q[1]] = [o.x, o.y]; return !near(q[0], q[1]) && (n[o.slot] = (n[o.slot] || 0) + 1) <= ANIM[o.slot]; })]; // (who is near him stays: world.js view)
    },
    kitLife() {
      for (const kind of Object.keys(ANIM)) if (!apool.has(kind)) { const a = getAsset(kind); if (a) apool.set(kind, legged(a, POOL)); }
      if (apool.size && !w.animals.length) w.animals = planAnimals(pl[0], pl[1], 41);
      for (const o of w.animals) if (!apool.has(o.kind) && !waiting() && needLevel(o.kind, 0)) { const a = getAsset(o.kind); if (a) apool.set(o.kind, legged(a, POOL)); } // (catalog kinds: their packs load on need)
    },
    lifeKinds() { w.animals = []; },
    lifeKindsAfter() { if (!w.animals.length && apool.size) w.animals = planAnimals(pl[0], pl[1], 41); },
    levels: () => w.lifeKinds && w.animals.some((o) => !apool.has(o.kind)),
  };
} });
