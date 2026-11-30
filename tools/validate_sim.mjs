// The validator's agent checks (tools/validate_world.mjs): where things are born (spawnChecks) and how they move over
// simulated minutes (simChecks): no two agents overlapping, nobody driving the wrong way or through a red light,
// nobody walking on a carriageway outside a crossing.
import { buildGraph, lightAt } from "../web/js/core/graph.js";
import { allowed } from "../web/js/core/roads.js";
import { createWorldSim, WINDOW, DT } from "../web/js/core/sim.js";
import { walkerAt, vehicleAt, planVehicles, roadEnds } from "../web/js/ext/game/logic.js";
import { crowds, sidewalkWalkers, crossingWalkers, walkAt, separate, onZebra, boatPlan, scheduled, scheduledAt, stepWalker, crossing, pedSignals } from "../web/js/ext/game/world/place.js";
import { zebraSpots, ribbons, polygons } from "../web/js/ext/game/geom.js";
import { readFileSync } from "node:fs";
import { createSpace } from "../web/js/core/space.js";
const TRANSIT = JSON.parse(readFileSync(new URL("../web/data/transit.json", import.meta.url))), TRAVEL = JSON.parse(readFileSync(new URL("../web/data/game/travel.json", import.meta.url)));
import { widthOf, ROAD_W, surfaceOf, polyGrid, PAVE, SIDEWALK } from "../web/js/core/space.js";
import { rng } from "../web/js/core/util.js";
import { planParked } from "../web/js/ext/game/drive/vehicle.js";
import { boxesOverlap, stopLine } from "../web/js/core/traffic.js";

export const T0 = 1764000000 - (1764000000 % WINDOW); // a window start (the tests' fixed time)
const WID = { bike: 0.7, car: 1.8, big: 2.5 };
const graphOf = (C, core) => (core ? buildGraph([], { core: { ...core, edges: core.edges.filter((e) => e.cls <= 4) }, half: C.half_m }) : buildGraph(C.roads || [], { half: C.half_m }));

export { boxesOverlap }; // (the sim's own test: core/traffic.js)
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
export async function spawnChecks(C, core, rows, sp, kit, feet = () => {}) {
  const counts = { vehicles: 0, vInBuilding: 0, vInWater: 0, walkers: 0, wOnRoad: 0, wInBuilding: 0, wInWater: 0, boats: 0, boatDry: 0, parked: 0, pInBuilding: 0 }, worst = [];
  const g = graphOf(C, core), ws = createWorldSim(g, { scene: C.id });
  const over = new Set((core?.edges || []).filter((e) => e.flags & 24).map((e) => e.osm)); // (bridges, tunnels: 8 | 16)
  ws.advance(T0);
  for (const a of ws.agents) {
    counts.vehicles++; feet("vehicle", a.x, a.y);
    const e = ws.sim.agents.find((q) => q.id === a.id % 1e5)?.e;
    if (sp.hit(a.x, a.y, WID[a.group] / 2)) { counts.vInBuilding++; worst.push({ what: "vehicle", why: "building", x: Math.round(a.x), y: Math.round(a.y) }); }
    if (!e?.layer && !over.has(e?.osm) && sp.wet(a.x, a.y)) { counts.vInWater++; worst.push({ what: "vehicle", why: "water", x: Math.round(a.x), y: Math.round(a.y) }); }
  }
  // walkers (world/place.js, the 3D's plan: circling crowds at markets and landmarks, sidewalk walkers and zebra
  // crossers near the start), kept apart each sample like the 3D does; on a carriageway only on a zebra
  const spots = zebraSpots(C.lines || C.roads, (c, row) => Math.min(ROAD_W[c], C.narrow?.get(row) ?? Infinity));
  const crowd = [...crowds(C, sp), ...crossingWalkers(spots, sp, 0, 0, 30, 55), ...sidewalkWalkers(rows, sp, 0, 0, 29, 165)];
  const onFoot = (x, y) => (sp.clear(x, y) >= 0.25 || onZebra(spots, x, y)) && !sp.hit(x, y, 0.3) && !sp.wet(x, y);
  const o3 = [0, 0, 0], P = new Float64Array(crowd.length * 2);
  counts.crossers = crowd.filter((o) => o.legs).length; counts.pedOverlap = 0; counts.pedAgainstSignal = 0; counts.signalZebras = 0;
  // the crossers step every 0.5 s and leave the kerb on the pedestrian phase where a signal stands (place.js pedSignals)
  const sig = pedSignals(g, lightAt), seen = new Set();
  let tNow = T0;
  const canGo = (z) => { const w = sig(z, tNow); if (w !== null && !seen.has(z)) { seen.add(z); counts.signalZebras++; } return w !== false; };
  const stepTo = (() => { let at = 0; return (t) => { for (; at < t; at += 0.5) { tNow = T0 + at; for (const o of crowd) if (o.legs) { const k = o.k; stepWalker(o, 0.5, canGo, o3); if (k !== o.k && crossing(o) && sig(o.zebra, tNow) === false) counts.pedAgainstSignal++; } } }; })();
  for (let t = 0; t < 120; t += 10) {
    stepTo(t);
    crowd.forEach((o, i) => { if (o.legs) stepWalker(o, 0, canGo, o3); else walkAt(o, t, o3); P[2 * i] = o3[0]; P[2 * i + 1] = o3[1]; });
    separate(P, onFoot);
    for (let i = 0; i < crowd.length; i++) {
      const x = P[2 * i], y = P[2 * i + 1];
      counts.walkers++; if (!(i % 7)) feet("walker", x, y);
      if (sp.clear(x, y) < 0.25 && !onZebra(spots, x, y)) { counts.wOnRoad++; worst.push({ what: "walker", why: "road", x: Math.round(x), y: Math.round(y) }); }
      if (sp.hit(x, y, 0.25)) { counts.wInBuilding++; worst.push({ what: "walker", why: "building", x: Math.round(x), y: Math.round(y) }); }
      if (sp.wet(x, y)) { counts.wInWater++; worst.push({ what: "walker", why: "water", x: Math.round(x), y: Math.round(y) }); }
      for (let j = i + 1; j < crowd.length; j++) if (Math.abs(P[2 * j] - x) < 0.45 && Math.hypot(P[2 * j] - x, P[2 * j + 1] - y) < 0.45) { counts.pedOverlap++; worst.push({ what: "walkers", why: "overlap", x: Math.round(x), y: Math.round(y) }); }
    }
  }
  // boats (world/place.js boatPlan)
  const boats = boatPlan(C, sp);
  counts.boatOverlap = 0;
  for (let t = 0; t < 120; t += 5) {
    const items = boats.map((b) => { vehicleAt(b, t, o3); return { x: o3[0], y: o3[1], h: o3[2], len: 8, w: 2.6 }; });
    for (const b of items) { counts.boats++; if (!sp.wet(b.x, b.y)) { counts.boatDry++; worst.push({ what: "boat", why: "dry", x: Math.round(b.x), y: Math.round(b.y) }); } }
    for (const [p] of overlaps(items, 0.15)) { counts.boatOverlap++; worst.push({ what: "boats", why: "overlap", x: Math.round(p.x), y: Math.round(p.y) }); }
  }
  // trains, metro and ferries by their timetables (world/place.js scheduled), every half minute of a day: on their
  // track (the scene's rails + the platform tracks) / on water, no two overlapping
  const sched = scheduled(C, TRANSIT, TRAVEL, sp), rsp = sched.tracks.length ? createSpace({ ...C, rail: [...(C.rail || []), ...sched.tracks] }, { roads: rows }) : sp;
  Object.assign(counts, { trainCars: 0, trainOffRail: 0, trainOverlap: 0, ferries: 0, ferryDry: 0 });
  for (let m = 0; m < 1440; m += 0.5) {
    const items = [];
    for (const o of sched) for (let c = 0; c < (o.cars || 1); c++) {
      if (!scheduledAt(o, m, c, o3)) continue;
      if (o.kind === "ferry") { counts.ferries++; if (!sp.wet(o3[0], o3[1])) counts.ferryDry++; continue; }
      counts.trainCars++;
      if (rsp.rail(o3[0], o3[1]) > 0) { counts.trainOffRail++; worst.push({ what: "train", why: "off rail", x: Math.round(o3[0]), y: Math.round(o3[1]) }); }
      items.push({ x: o3[0], y: o3[1], h: o3[2], len: 18, w: 3, id: o.id });
    }
    for (const [p, q] of overlaps(items)) if (p.id !== q.id) { counts.trainOverlap++; worst.push({ what: "trains", why: "overlap", x: Math.round(p.x), y: Math.round(p.y), m }); }
  }
  // the illustrative f(t) vehicles far from the player (logic.js planVehicles on the fitted scene's drive rows)
  counts.ftVehicles = 0; counts.ftInBuilding = 0;
  for (const v of planVehicles(C.drive || C.roads || [], 11, 420, 1, roadEnds(C.drive || C.roads || []))) for (let t = 0; t < 120; t += 10) {
    vehicleAt(v, t, o3); counts.ftVehicles++; feet("ftVehicle", o3[0], o3[1]);
    if (sp.hit(o3[0], o3[1], 0.9)) { counts.ftInBuilding++; worst.push({ what: "ftVehicle", why: "building", x: Math.round(o3[0]), y: Math.round(o3[1]) }); }
  }
  for (const p of planParked(g, 5, { cap: 400, ok: (x, y) => !sp.hit(x, y, 1.2) })) {
    counts.parked++; feet("parked", p.x, p.y);
    if (sp.hit(p.x, p.y, 0.5)) { counts.pInBuilding++; worst.push({ what: "parked", why: "building", x: Math.round(p.x), y: Math.round(p.y) }); }
  }
  return { spawn: { counts, worst: worst.slice(0, 8) } };
}

/** Vehicles over simulated minutes (DT steps): overlaps beyond tolerance (bodies on other layers, a bridge over a
 *  street or a ramp, meet only within 15 m of a node they share), wrong way, red-light runs (over the stop line on red while it could have stopped comfortably,
 *  not committed on yellow nor clearing a reserved junction cluster), vehicles removed from the traffic (gone but not
 *  off the map), vehicles standing still 60 s or more at the end (gridlock). */
export function simChecks(C, core, rows, sp, args) {
  const mins = +(args[args.indexOf("--sim-min") + 1]) || 2;
  const g = graphOf(C, core), ws = createWorldSim(g, { scene: C.id });
  const counts = { samples: 0, overlap: 0, wrongWay: 0, redRun: 0, removed: 0, stuck: 0 }, worst = [];
  const prev = new Map(), still = new Map(), B = { bike: 3, car: 3, big: 2.5 }; // (comfortable braking, m/s²: traffic.js IDM b)
  const layer = (e) => e.layer || 0, meets = (e, f, x, y) => layer(e) === layer(f) || [e.a, e.b].some((n) => (n === f.a || n === f.b) && Math.hypot(g.nodes[n].x - x, g.nodes[n].y - y) < 15);
  let last = new Map(), win = null;
  const t1 = performance.now();
  for (let t = T0 + DT; t < T0 + mins * 60 - 1e-6; t += DT) { // (ends before the next window's population)
    ws.advance(t);
    const sim = ws.sim, items = [], now = new Map();
    if (win !== ws.window) { win = ws.window; last = new Map(); still.clear(); }
    for (const a of sim.agents) now.set(a.id, a);
    for (const [id, a] of last) if (!now.has(id) && a.leaving !== "map") { counts.removed++; worst.push({ what: "removed", x: Math.round(a.x), y: Math.round(a.y) }); }
    last = now;
    for (const a of sim.agents) {
      still.set(a.id, a.v < 0.1 ? (still.get(a.id) || 0) + DT : 0);
      if (a.alpha < 0.99) continue; // (fading in or out at the scene's edge: drawn translucent)
      counts.samples++;
      if (!allowed(a.e, a.dir)) { counts.wrongWay++; worst.push({ what: "wrongWay", x: Math.round(a.x), y: Math.round(a.y) }); }
      items.push({ x: a.x, y: a.y, h: a.h, len: a.len, w: WID[a.group], a });
      const rem = a.e.len - a.s, p = prev.get(a.id), n = a.dir > 0 ? a.e.b : a.e.a, SL = rem < 45 ? stopLine(g, n) : 0;
      if (p && p.e === a.e && p.rem >= SL - 1e-6 && rem < SL - 1e-6 && lightAt(g, n, a.e.id, t) === "red") {
        const could = (p.v * p.v) / (2 * B[a.group]) <= p.rem - SL, committed = a.go === n || a.rs?.some((q) => q.n === n && q.chain);
        if (could && !committed) { counts.redRun++; worst.push({ what: "redRun", x: Math.round(a.x), y: Math.round(a.y), t: +(t - T0).toFixed(1) }); }
      }
      prev.set(a.id, { e: a.e, rem, v: a.v });
    }
    for (const [p, q] of overlaps(items)) {
      if (!meets(p.a.e, q.a.e, p.x, p.y)) continue; // (a bridge over a street, a ramp: other layers meet only by a shared node)
      counts.overlap++; if (worst.length < 40) worst.push({ what: "overlap", x: Math.round(p.x), y: Math.round(p.y), kinds: `${p.a.group}/${q.a.group}`, t: +(t - T0).toFixed(1) });
    }
  }
  for (const a of ws.sim.agents) if ((still.get(a.id) || 0) >= 60) { counts.stuck++; if (worst.length < 60) worst.push({ what: "stuck", x: Math.round(a.x), y: Math.round(a.y) }); }
  counts.msPerStep = +((performance.now() - t1) / (mins * 60 / DT)).toFixed(2);
  return { sim: { counts, worst: worst.slice(0, 10) } };
}

/** Feet and wheels against the drawn ground (target 0): the height the 3D stands a point on (core/space.js
 *  surfaceOf, what world.js surface() and detail/draw.js surface() ask; kit models are lifted by their own min y) vs
 *  the top of the triangles drawn there (geom.js ribbons(): sidewalk band, kerb, carriageway as the 3D draws them,
 *  and the polygons given: parks, island land), else the base (`base` m under the ground: the scenes' plane −0.3, the
 *  street tiles' terrain −LIFT), inside ±half. → {add(what, x, y), result() → {n, low (> 3 cm under), high (> 10 cm over), worst}}. */
export function feetChecker(rows, { ground = () => 0, width = (r) => r.w ?? ROAD_W[r[0]], drawn = () => true, polys = [], base = -0.3, half = Infinity } = {}) {
  const tris = [], cell = 8, grid = new Map(), key = (i, j) => i * 100003 + j;
  const st = (f) => (c, row) => (drawn(c) ? f(c, width(row)) : null);
  const bufs = [ribbons(rows, st((c, w) => (c >= 5 ? null : { w: w + SIDEWALK(c), c: "#000000", lift: PAVE.walk })), ground),
    ribbons(rows, st((c, w) => (c >= 5 ? null : { w: w + 0.7, c: "#000000", lift: PAVE.kerb })), ground),
    ribbons(rows, st((c, w) => ({ w, c: "#000000", lift: PAVE.road(c) })), ground),
    ...polys.filter(([p]) => p?.length).map(([p, lift]) => polygons(p, "#000000", lift, ground))];
  for (const b of bufs) {
    const P = b.position, I = b.index;
    for (let t = 0; t + 2 < I.length; t += 3) {
      const k = tris.length, q = [I[t], I[t + 1], I[t + 2]].flatMap((i) => [P[3 * i], P[3 * i + 1], -P[3 * i + 2]]); // (x, height, y)
      tris.push(q);
      const x0 = Math.min(q[0], q[3], q[6]), x1 = Math.max(q[0], q[3], q[6]), y0 = Math.min(q[2], q[5], q[8]), y1 = Math.max(q[2], q[5], q[8]);
      for (let a = Math.floor(x0 / cell); a <= Math.floor(x1 / cell); a++) for (let c = Math.floor(y0 / cell); c <= Math.floor(y1 / cell); c++) (grid.get(key(a, c)) || grid.set(key(a, c), []).get(key(a, c))).push(k);
    }
  }
  const top = (x, y) => {
    let best = -Infinity;
    for (const k of grid.get(key(Math.floor(x / cell), Math.floor(y / cell))) || []) {
      const [ax, ah, ay, bx, bh, by, cx, ch, cy] = tris[k], d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-12) continue;
      const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, l3 = 1 - l1 - l2;
      if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
      const h = l1 * ah + l2 * bh + l3 * ch;
      if (h > best) best = h;
    }
    return best > -Infinity ? best : ground(x, y) + base;
  };
  const pg = polys.filter(([p]) => p?.length).map(([p, lift]) => [polyGrid(p), lift]);
  const surf = surfaceOf(rows, ground, { width, drawn, off: (x, y) => { for (const [g, lift] of pg) if (g.inside(x, y) >= 0) return lift; return base; } });
  const r = { n: 0, low: 0, high: 0, worst: [] };
  return {
    add(what, x, y) {
      if (Math.abs(x) > half || Math.abs(y) > half) return; // (off the square: the street tiles' ground, checked there)
      const d = surf(x, y) - top(x, y);
      r.n++;
      if (d < -0.03) r.low++; else if (d > 0.1) r.high++; else return;
      if (r.worst.length < 8) r.worst.push({ what, x: Math.round(x), y: Math.round(y), d: +d.toFixed(3) });
    },
    result: () => r,
  };
}
