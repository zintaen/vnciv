// Things that move (positions = f(t, seed)): the planned vehicles on the streets, a share of them near the player
// (re-planned when the player walks far: relife); G5d: the shared traffic sim's agents (drive/traffic.js, setTraffic)
// drawn here within its ring, where the planned ones shrink away. Near the player the kit's models, farther the
// procedural shapes (pools, systems/kit.js).
import { Vector3 } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { rng, planVehicles, roadEnds, vehicleAt } from "../logic.js";
import { effectiveDensity, buildingShareDensity, crowdTargets, roadLengthM } from "../density.js";
import { VEH, mixFor, pick, agentPaint } from "../../street/mix.js";
import { hex3 } from "../geom.js";
import { getAsset } from "../assets.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, out3, tinted } from "../world/materials.js";
import { vehicleGeo, CAR_PAINT, BIKE_PAINT, SHIRT, CONTAINER } from "../world/meshes.js";
import { kitDy } from "./houses.js";

register("scene", { id: "traffic", order: 800, pause: true, build(w) {
  const { C, occ, start, pl, pool, surface, surfaceOn = surface, camera } = w;
  const camDir = new Vector3();
  const tStats = w.trafficStats = { culled: 0, drawn: 0 };
  // --- things that move: positions = f(t, seed) ---------------------------------------------------------------------
  // a share of the vehicles and the sidewalk walkers live near the player (planned here, re-planned when they walk far)
  const driveRows = C.drive || [];
  const laneM = 2 * roadLengthM(driveRows, 4);
  const popD = w.popRec
    ? effectiveDensity(w.popRec.busiest, w.popRec.around)
    : (w.popDensity ?? buildingShareDensity(w.allB || C.buildings, C.half_m || 1500));
  const targetV = crowdTargets(popD, { laneM }).vehicles;
  const LOCAL_V = occ ? 0 : Math.min(150, Math.round(targetV * (150 / 420))); // (G1.6: denser near the player)
  const nearRows = (x, y, R, maxCls) => driveRows.filter((row) => { if (row[0] > maxCls) return false; for (let i = 1; i + 1 < row.length; i += 2) if (Math.abs(row[i] - x) < R && Math.abs(row[i + 1] - y) < R) return true; return false; });
  // (G1.6: the nearest streets fill first, two passes, so the street the player stands on is busy)
  const rowD = (row, x, y) => { let d = Infinity; for (let i = 1; i + 1 < row.length; i += 2) d = Math.min(d, Math.hypot(row[i] - x, row[i + 1] - y)); return d; };
  const ends = roadEnds(driveRows); // (G1.7: short streets drive on through their junctions)
  const localV = (x, y, seed) => {
    const near = nearRows(x, y, 260, 4).map((row) => [Math.min(row[0], 3), ...row.slice(1)]).sort((a, b) => rowD(a, x, y) - rowD(b, x, y)), out = [];
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < near.length && out.length < LOCAL_V; i++) out.push(...planVehicles([near[i]], seed + i * 7 + pass * 1009, LOCAL_V - out.length, 0.22, ends));
    return out;
  };
  const vehicles = occ ? [] : planVehicles(driveRows, 11, Math.max(0, targetV - LOCAL_V), 1, ends);
  const lv = localV(start.x, start.y, 17);
  for (let i = 0; i < LOCAL_V && lv.length; i++) vehicles.push({ ...lv[i % lv.length], off: lv[i % lv.length].off + (i >= lv.length ? 37 * i : 0), local: true });
  const relane = (v) => { v.lane = Math.sign(v.lane || 1) * (VEH[v.kind].cls === "bike" ? Math.abs(v.lane) + 0.9 : Math.abs(v.lane)); };
  const cum = mixFor(null, { tourist: C.id === "hn" }), vr = rng(23);
  const byKind = VEH.map(() => []);
  for (const v of vehicles) {
    let k = pick(cum, vr());
    if (VEH[k].cls === "big" && (v.p.len < 120 || vehicles.indexOf(v) % 3)) k = pick(cum, vr() * 0.85); // fewer big ones in a small square (illustrative)
    v.kind = k; relane(v);
    byKind[k].push(v);
  }
  // G1.5 kit LOD: pools of instances refilled every frame, the kit's model near the player, the procedural one farther
  const NEAR_V = 90; // (the kit models are 1.3–4.6 k triangles: keep hero traffic radius balanced for memory churn)
  const near = (x, y, R) => Math.abs(x - pl[0]) < R && Math.abs(y - pl[1]) < R;
  const vmat = tinted();
  const vmesh = byKind.map((list, k) => {
    if (!list.length) return null;
    const id = VEH[k].id, cls = VEH[k].cls;
    const paints = list.map((_, i) => [hex3(cls === "car" ? (id === "taxi" ? "#f4f1e8" : CAR_PAINT[(i * 7) % CAR_PAINT.length]) : cls === "big" ? (id === "bus" ? "#2f7f8f" : id === "coach" ? "#f4f1e8" : "#5b5f66") : BIKE_PAINT[(i * 5) % BIKE_PAINT.length]),
      hex3(id === "container" ? CONTAINER[i % 3] : SHIRT[(i * 3) % SHIRT.length])]);
    return { id, list, paints, far: pool(vehicleGeo(id), vmat, list.length), near: null }; // (near: the kit's model, kitLife())
  }).filter(Boolean);
  /** A vehicle within 20 m of (x, y): the shared sim's near the player, or the f(t) ones (a buffalo waits for it). */
  const carsP = []; let carsT = null;
  const carNear = (x, y, R = 20) => !!w.ext?.agents.some((a) => Math.abs(a.x - x) < R && Math.abs(a.y - y) < R) || plannedNear(x, y, R);
  /** An f(t) one as drawn (within the shared sim's ring they are hidden, update(): nobody waits for those). */
  const plannedNear = (x, y, R = 20) => {
    if (carsT !== w.nowT || carsP.length !== 2 * vehicles.length) { carsT = w.nowT; carsP.length = 0; const q = [0, 0, 0]; for (const v of vehicles) { vehicleAt(v, carsT, q); carsP.push(q[0], q[1]); } } // (where they all are, once a tick: every crosser asks)
    const hid = w.ext?.r || 0;
    for (let i = 0; i < carsP.length; i += 2) if (Math.abs(carsP[i] - x) < R && Math.abs(carsP[i + 1] - y) < R && !(Math.hypot(carsP[i] - pl[0], carsP[i + 1] - pl[1]) < hid)) return true;
    return false;
  };
  // G5d: the shared traffic sim (drive/traffic.js) owns the streets within `ext.r` of the player: its agents are drawn
  // here (scaled in and out with their alpha), and the planned f(t) vehicles shrink away inside that ring (no pop)
  const tpools = new Map(); // VEH index → {far, near}
  const tpool = (k) => {
    let p = tpools.get(k);
    if (!p) { const id = VEH[k].id, a = getAsset(`veh_${id}`); p = { far: pool(vehicleGeo(id), vmat, 160), near: a ? pool(a.geometry, a.material, 48) : null, dy: kitDy(`veh_${id}`) }; tpools.set(k, p); }
    return p;
  };
  const tpaint = (a) => { const p = agentPaint(a.kind, a.id), own = w.bodyHex?.(a); if (own) p[0] = own; return p.map(hex3); }; // (street/mix.js: the 2.5D map layer paints the same agent alike; own: the colour of the body it has near by, live.js looks)
  /** setTraffic(agents | null, r): agents [{id, kind, x, y, h, alpha}] each frame; r = the sim's radius (m). */
  function setTraffic(agents, r = 250) { w.ext = agents ? { agents, r } : null; if (!agents) for (const p of tpools.values()) { p.far.reset(); p.far.done(); p.near?.reset(); p.near?.done(); } }
  w.carBodies = ((put) => { for (const a of w.ext?.agents || []) if (a.alpha > 0.99) { const K = VEH[a.kind]; put({ cls: "vehicle", id: `ai_${a.id}`, kind: K.id, way: a.way, get alt() { return surfaceOn(a.x, a.y, a.way); } /* (under or on a bridge) */, x: a.x, y: a.y, h: a.h, L: a.len || K.lenM, W: a.w || K.wM, v: a.v || 0, z0: 0, z1: K.cls === "bike" ? 1.6 : K.cls === "car" ? 1.5 : 3 }); } });
  /** Distance (m, 0 inside) from (x, y) to agent a's body (its catalog box, len × w, along its heading). */
  const boxD = (a, x, y) => {
    const K = VEH[a.kind], dx = x - a.x, dy = y - a.y, c = Math.cos(a.h), s = Math.sin(a.h);
    return Math.hypot(Math.max(0, Math.abs(dx * c + dy * s) - (a.len || K.lenM) / 2), Math.max(0, Math.abs(-dx * s + dy * c) - (a.w || K.wM) / 2));
  };
  /** A shared-sim vehicle (those drawn near the player, setTraffic) whose body is within r of (x, y), that a step from
   *  (fx, fy) comes closer to (world.js solid: the player walks or rides into none; one that drives into the player
   *  does not trap it: the sim brakes for the player, live.js obstacles). */
  w.carAt = (x, y, r, fx = x, fy = y) => {
    for (const a of w.ext?.agents || []) {
      if (a.alpha < 0.5 || Math.abs(a.x - x) > 9 + r || Math.abs(a.y - y) > 9 + r) continue; // (9 m: past the longest body's half)
      const d = boxD(a, x, y);
      if (d < r && d < boxD(a, fx, fy) - 1e-6 && (w.here?.(a.x, a.y, a.way) ?? true)) return true;
    }
    return false;
  };
  /** People step out of the traffic's way: each of P (flat [x, y, …]) inside a shared-sim vehicle's box (or the player's
   *  ridden bicycle's, w.ride: world.js setRide) grown by r moves
   *  to the nearest side of it r out, the first where ok(x, y) (on foot), else the nearest (walkers.js; the sim brakes
   *  for the zebra crossers ahead of it, live.js obstacles). The vehicles binned in 10 m cells per call (no body is
   *  longer than 2 × 9 m). */
  const cells = new Map(), SIDES = [[0, 1], [0, -1], [1, 0], [-1, 0]], cand = [];
  const trainsNear = () => { const T = []; for (const f of w.bodies || []) f((b) => { if (b.cls === "rail" && b.z0 < 1.5) for (const k of [-6, 0, 6]) T.push({ x: b.x + Math.cos(b.h) * k, y: b.y + Math.sin(b.h) * k, h: b.h, len: 6.2, w: b.W, alpha: 1 }); }); return T; }; // (in thirds: the cells are 10 m)
  w.clearOfCars = (P, r, ok) => {
    const A = w.ext?.agents || [];
    const T = trainsNear(); if (!A.length && !w.ride && !T.length) return;
    cells.clear();
    for (const a of w.ride || T.length ? [...A, ...(w.ride ? [w.ride] : []), ...T] : A) { if (a.alpha < 0.5) continue; const k = Math.floor(a.x / 10) * 65536 + Math.floor(a.y / 10), l = cells.get(k); if (l) l.push(a); else cells.set(k, [a]); }
    for (let i = 0; i + 1 < P.length; i += 2) {
      const x = P[i], y = P[i + 1], ci = Math.floor(x / 10), cj = Math.floor(y / 10);
      for (let u = ci - 1; u <= ci + 1; u++) for (let v = cj - 1; v <= cj + 1; v++) for (const a of cells.get(u * 65536 + v) || []) {
        const K = VEH[a.kind], L = (a.len || K.lenM) / 2 + r, W = (a.w || K.wM) / 2 + r, c = Math.cos(a.h), s = Math.sin(a.h);
        const dx = P[i] - a.x, dy = P[i + 1] - a.y, f = dx * c + dy * s, l = -dx * s + dy * c;
        if (Math.abs(f) >= L || Math.abs(l) >= W) continue;
        cand.length = 0; // (the four sides, the nearest first; a little farther out before anybody steps onto the carriageway)
        for (const o of [0, 0.5, 1, 1.5]) for (const [sf, sl] of SIDES) { const nf = sf ? sf * (L + o) : f, nl = sl ? sl * (W + o) : l; cand.push([Math.abs(nf - f) + Math.abs(nl - l), a.x + nf * c - nl * s, a.y + nf * s + nl * c]); }
        cand.sort((p, q) => p[0] - q[0]);
        const to = (ok && cand.find((q) => ok(q[1], q[2]))) || cand[0];
        P[i] = to[1]; P[i + 1] = to[2];
      }
    }
  };
  const setLiveTrafficIds = (ids) => { w.liveTrafficIds = ids || null; };
  Object.assign(w, { vehicles, near, carNear, plannedNear, setTraffic, setLiveTrafficIds });
  return {
    update(t) {
      tStats.culled = 0; tStats.drawn = 0;
      const ext = w.ext;
      const R = ext ? ext.r : 0;
      let camX = pl[0], camZ = -pl[1], fx = 0, fz = -1;
      if (camera?.getWorldDirection) {
        camera.getWorldDirection(camDir);
        const fL = Math.hypot(camDir.x, camDir.z) || 1;
        fx = camDir.x / fL; fz = camDir.z / fL;
        camX = camera.position.x; camZ = camera.position.z;
      }
      const farMax = w.FAR_R ? w.FAR_R * 0.65 : 280;
      for (const k of vmesh) {
        k.far.reset(); k.near?.reset();
        for (let i = 0; i < k.list.length; i++) {
          const v = k.list[i];
          vehicleAt(v, t, out3);
          if (R) { const d = Math.hypot(out3[0] - pl[0], out3[1] - pl[1]); if (d < R) continue; }
          const dx = out3[0] - camX, dz = -out3[1] - camZ, dCam = Math.hypot(dx, dz);
          if (dCam > farMax || (dCam > 28 && dx * fx + dz * fz < -18)) { tStats.culled++; continue; }
          tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2); // path heading (x east, y north) → yaw of a +z-facing model
          const use = k.near?.ok() && near(out3[0], out3[1], NEAR_V) ? k.near : k.far;
          const sy = (v._sz != null && dCam > 120 && Math.hypot(out3[0] - v._sx, out3[1] - v._sy) < 1.5)
            ? v._sz
            : (v._sx = out3[0], v._sy = out3[1], v._sz = surface(out3[0], out3[1]));
          tmpM.compose(tmpP.set(out3[0], sy + (use === k.near ? k.dy : 0), -out3[1]), tmpQ, tmpS.set(1, 1, 1));
          use.put(tmpM, k.paints[i]);
          tStats.drawn++;
        }
        k.far.done(); k.near?.done();
      }
      if (ext) {
        for (const p of tpools.values()) { p.far.reset(); p.near?.reset(); }
        for (let pass = 0; pass < 2; pass++) for (let i = 0; i < ext.agents.length; i++) {
          const a = ext.agents[i];
          if (w.liveTrafficIds?.has(a.id) || (a.alpha ?? 1) <= 0.02) continue;
          if (near(a.x, a.y, 35) !== (pass === 0)) continue;
          const dx = a.x - camX, dz = -a.y - camZ, dCam = Math.hypot(dx, dz);
          if (dCam > farMax || (dCam > 28 && dx * fx + dz * fz < -18)) { tStats.culled++; continue; }
          const p = tpool(a.kind);
          tmpQ.setFromAxisAngle(UP, a.h + Math.PI / 2);
          const use = p.near?.ok() && near(a.x, a.y, NEAR_V) ? p.near : p.far;
          const sy = (a._sid === a.id && a._sz != null && dCam > 120 && Math.hypot(a.x - a._sx, a.y - a._sy) < 1.5)
            ? a._sz
            : (a._sid = a.id, a._sx = a.x, a._sy = a.y, a._sz = surfaceOn(a.x, a.y, a.way));
          tmpM.compose(tmpP.set(a.x, sy + (use === p.near ? p.dy : 0), -a.y), tmpQ, tmpS.set(1, 1, 1));
          if (use.ok()) { use.put(tmpM, tpaint(a)); tStats.drawn++; }
        }
        for (const p of tpools.values()) { p.far.done(); p.near?.done(); }
      }
    },
    relife(x, y) {
      const nv = localV(x, y, 17 + w.lifeN * 13);
      let i = 0;
      for (const v of vehicles) if (v.local && nv.length) { const o = nv[i++ % nv.length]; Object.assign(v, { p: o.p, off: o.off + 41 * i, v: o.v, lane: o.lane }); relane(v); }
    },
    kitLife() {
      for (const k of vmesh) if (!k.near) { const a = getAsset(`veh_${k.id}`); if (a) { k.near = pool(a.geometry, a.material, Math.min(k.list.length, 28)); k.dy = kitDy(`veh_${k.id}`); } }
      for (const [k, p] of tpools) if (!p.near) { const id = VEH[k].id, a = getAsset(`veh_${id}`); if (a) { p.near = pool(a.geometry, a.material, 48); p.dy = kitDy(`veh_${id}`); } }
    },
  };
} });
