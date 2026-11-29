// The validator's agent checks (tools/validate_world.mjs): where things are born (spawnChecks) and how they move over
// simulated minutes (simChecks): no two agents overlapping, nobody driving the wrong way or through a red light,
// nobody walking on a carriageway outside a crossing.
import { buildGraph, lightAt } from "../web/js/core/graph.js";
import { allowed } from "../web/js/core/roads.js";
import { createWorldSim, WINDOW, DT } from "../web/js/core/sim.js";
import { pathOf, along, planCrowd, walkerAt, vehicleAt } from "../web/js/ext/game/logic.js";
import { widthOf } from "../web/js/core/space.js";
import { rng } from "../web/js/core/util.js";
import { planParked } from "../web/js/ext/game/drive/vehicle.js";

export const T0 = 1764000000 - (1764000000 % WINDOW); // a window start (the tests' fixed time)
const WID = { bike: 0.7, car: 1.8, big: 2.5 };
const graphOf = (C, core) => (core ? buildGraph([], { core: { ...core, edges: core.edges.filter((e) => e.cls <= 4) }, half: C.half_m }) : buildGraph(C.roads || [], { half: C.half_m }));

/** Oriented boxes overlapping by more than tol (separating axis test on shrunk boxes). */
export function boxesOverlap(a, b, tol = 0.15) {
  const A = [a.x, a.y, a.h, a.len / 2 - tol, a.w / 2 - tol], B = [b.x, b.y, b.h, b.len / 2 - tol, b.w / 2 - tol];
  for (const [ang] of [[A[2]], [A[2] + Math.PI / 2], [B[2]], [B[2] + Math.PI / 2]]) {
    const ux = Math.cos(ang), uy = Math.sin(ang);
    const proj = (o) => { const c = o[0] * ux + o[1] * uy, r = Math.abs(Math.cos(o[2]) * ux + Math.sin(o[2]) * uy) * o[3] + Math.abs(-Math.sin(o[2]) * ux + Math.cos(o[2]) * uy) * o[4]; return [c - r, c + r]; };
    const [p0, p1] = proj(A), [q0, q1] = proj(B);
    if (p1 < q0 || q1 < p0) return false;
  }
  return true;
}
/** Pairs of overlapping boxes among items [{x, y, h, len, w}] (grid of 8 m). */
export function overlaps(items, tol = 0.15) {
  const grid = new Map(), out = [];
  items.forEach((o, i) => { const k = Math.floor(o.x / 8) * 100003 + Math.floor(o.y / 8); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
  items.forEach((o, i) => {
    const cx = Math.floor(o.x / 8), cy = Math.floor(o.y / 8);
    for (let a = cx - 1; a <= cx + 1; a++) for (let b = cy - 1; b <= cy + 1; b++) for (const j of grid.get(a * 100003 + b) || []) {
      if (j <= i) continue;
      const p = items[j];
      if (Math.abs(p.x - o.x) > 14 || Math.abs(p.y - o.y) > 14) continue;
      if (boxesOverlap(o, p, tol)) out.push([o, p]);
    }
  });
  return out;
}

/** Where agents are born: sim vehicles, walkers, animals, boats, parked vehicles (counts + worst cases). */
export async function spawnChecks(C, core, rows, sp, kit) {
  const counts = { vehicles: 0, vInBuilding: 0, vInWater: 0, walkers: 0, wOnRoad: 0, wInBuilding: 0, wInWater: 0, boats: 0, boatDry: 0, parked: 0, pInBuilding: 0 }, worst = [];
  const g = graphOf(C, core), ws = createWorldSim(g, { scene: C.id });
  ws.advance(T0);
  for (const a of ws.agents) {
    counts.vehicles++;
    const e = ws.sim.agents.find((q) => q.id === a.id % 1e5)?.e;
    if (sp.hit(a.x, a.y, WID[a.group] / 2)) { counts.vInBuilding++; worst.push({ what: "vehicle", why: "building", x: Math.round(a.x), y: Math.round(a.y) }); }
    if (!(e?.layer > 0) && sp.wet(a.x, a.y)) { counts.vInWater++; worst.push({ what: "vehicle", why: "water", x: Math.round(a.x), y: Math.round(a.y) }); }
  }
  // walkers (legacy world.js plan: circling crowds at markets and landmarks, sidewalk walkers near the centre)
  const crowd = [];
  (C.markets || []).forEach((m, k) => crowd.push(...planCrowd(m.x, m.y, 14, 14, 100 + k)));
  for (const l of C.landmarks || []) crowd.push(...planCrowd(l.x, l.y, 8, 20, 300 + crowd.length));
  const okLoop = (o) => { for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.2832; for (const f of [0.85, 1.15]) { const x = o.x + Math.cos(a) * o.rad * f, y = o.y + Math.sin(a) * o.rad * f; if (sp.wet(x, y) || sp.hit(x, y, 0.3)) return false; } } return true; };
  for (let i = crowd.length - 1; i >= 0; i--) if (!okLoop(crowd[i])) crowd.splice(i, 1);
  const rr = rng(29), near = rows.filter((r) => r[0] <= 4 && r.some((v, i) => i && i % 2 && Math.abs(v) < 260 && Math.abs(r[i + 1]) < 260));
  for (let k = 0; k < 660 && near.length && crowd.length < 400; k++) {
    const row = near[Math.floor(rr() * near.length)], p = pathOf(row, 1), lane = widthOf(row) / 2 + 1.0 + rr() * 1.4;
    if (p.len < 20) continue;
    crowd.push({ p, off: rr() * p.len, v: (rr() < 0.5 ? -1 : 1) * (1.0 + rr() * 0.6), lane });
  }
  const o3 = [0, 0, 0];
  for (const o of crowd) for (let t = 0; t < 120; t += 10) {
    if (o.p) vehicleAt(o, t, o3); else walkerAt(o, t, o3);
    counts.walkers++;
    const [x, y] = o3;
    if (sp.clear(x, y) < 0.25) { counts.wOnRoad++; worst.push({ what: "walker", why: "road", x: Math.round(x), y: Math.round(y) }); }
    if (sp.hit(x, y, 0.25)) { counts.wInBuilding++; worst.push({ what: "walker", why: "building", x: Math.round(x), y: Math.round(y) }); }
    if (sp.wet(x, y)) { counts.wInWater++; worst.push({ what: "walker", why: "water", x: Math.round(x), y: Math.round(y) }); }
  }
  // boats (legacy: rivers longer than 200 m, back and forth on the centre line)
  for (const row of C.rivers || []) {
    const p = pathOf(row, 1);
    if (p.len <= 200) continue;
    const n = Math.min(6, Math.floor(p.len / 350));
    for (let i = 0; i < n; i++) for (let t = 0; t < 120; t += 10) {
      const b = { p, off: ((i + 0.5) / n) * p.len, v: i % 2 ? 2.4 : -2.4, lane: 0 };
      vehicleAt(b, t, o3); counts.boats++;
      if (!sp.wet(o3[0], o3[1])) { counts.boatDry++; worst.push({ what: "boat", why: "dry", x: Math.round(o3[0]), y: Math.round(o3[1]) }); }
    }
  }
  for (const p of planParked(g, 5, { cap: 400 })) {
    counts.parked++;
    if (sp.hit(p.x, p.y, 0.5)) { counts.pInBuilding++; worst.push({ what: "parked", why: "building", x: Math.round(p.x), y: Math.round(p.y) }); }
  }
  return { spawn: { counts, worst: worst.slice(0, 8) } };
}

/** Vehicles over simulated minutes (DT steps): overlaps beyond tolerance, wrong way, red-light runs. */
export function simChecks(C, core, rows, sp, args) {
  const mins = +(args[args.indexOf("--sim-min") + 1]) || 2;
  const g = graphOf(C, core), ws = createWorldSim(g, { scene: C.id });
  const counts = { samples: 0, overlap: 0, wrongWay: 0, redRun: 0 }, worst = [];
  const prev = new Map();
  const t1 = performance.now();
  for (let t = T0 + DT; t <= T0 + mins * 60; t += DT) {
    ws.advance(t);
    const sim = ws.sim, items = [];
    for (const a of sim.agents) {
      if (a.alpha < 0.99) continue; // (fading in or out at the scene's edge: drawn translucent)
      counts.samples++;
      if (!allowed(a.e, a.dir)) { counts.wrongWay++; worst.push({ what: "wrongWay", x: Math.round(a.x), y: Math.round(a.y) }); }
      items.push({ x: a.x, y: a.y, h: a.h, len: a.len, w: WID[a.group], a });
      // a red-light run: crossing the stop line (5 m before the node) while the light is red for this approach
      const rem = a.e.len - a.s, p = prev.get(a.id);
      if (p && p.e === a.e && p.rem > 5 && rem <= 5) {
        const n = a.dir > 0 ? a.e.b : a.e.a;
        if (lightAt(g, n, a.e.id, t) === "red") { counts.redRun++; worst.push({ what: "redRun", x: Math.round(a.x), y: Math.round(a.y), t: +(t - T0).toFixed(1) }); }
      }
      prev.set(a.id, { e: a.e, rem });
    }
    for (const [p, q] of overlaps(items)) { counts.overlap++; if (worst.length < 40) worst.push({ what: "overlap", x: Math.round(p.x), y: Math.round(p.y), kinds: `${p.a.group}/${q.a.group}`, t: +(t - T0).toFixed(1) }); }
  }
  counts.msPerStep = +((performance.now() - t1) / (mins * 60 / DT)).toFixed(2);
  return { sim: { counts, worst: worst.slice(0, 10) } };
}
