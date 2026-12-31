// Things that move (positions = f(t, seed)): the planned vehicles on the streets, a share of them near the player
// (re-planned when the player walks far: relife); G5d: the shared traffic sim's agents (drive/traffic.js, setTraffic)
// drawn here within its ring, where the planned ones shrink away. Each is its own model of the catalogue as it is seen
// from 30 m on (street/fleet.js, the kit's pack "fleet"), all in one draw; nearer live.js draws the model itself.
import { Matrix4, Vector3 } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { rng, planVehicles, roadEnds, vehicleAt } from "../logic.js";
import { effectiveDensity, buildingShareDensity, crowdTargets, roadLengthM } from "../density.js";
import { VEH, mixFor, pick } from "../../street/mix.js";
import { lookOf as fleetLook } from "../../street/fleet.js";
import { hex3 } from "../geom.js";
import { assetNames, getAsset, kitInfo, lodFull, needLevel } from "../assets.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, out3, tinted } from "../world/materials.js";
import { vehicleGeo } from "../world/meshes.js";
import { carGrid } from "../cargrid.js";

register("scene", { id: "traffic", order: 800, pause: true, build(w) {
  const { C, occ, start, pl, pool, mixPool, surface, surfaceOn = surface, camera } = w;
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
  vehicles.forEach((v, i) => {
    let k = pick(cum, vr());
    if (VEH[k].cls === "big" && (v.p.len < 120 || i % 3)) k = pick(cum, vr() * 0.85); // fewer big ones in a small square (illustrative)
    v.kind = k; relane(v); v.as = { id: -1 - i, kind: k }; // (as: its number among the models, lookOf)
  });
  const near = (x, y, R) => Math.abs(x - pl[0]) < R && Math.abs(y - pl[1]) < R;
  // --- how each is drawn from afar
  const seen = new Map(), copies = new Map(), plain = new Map(), addM = new Matrix4(), vmat = tinted(), WHITE = [1, 1, 1]; // (agent id → its look; asset → its shape, once its pack is in; kind → the simple shape until then)
  /** What an agent {id, kind, svc} is, near and far: {model (street/fleet.js), hex: the colour its body shows (null: as it was photographed), pa: [body, shirt], adds: what its far copy carries}. */
  function lookOf(a) {
    let l = seen.get(a.id);
    if (!l || l.kind !== a.kind || l.svc !== (a.svc || null)) {
      if (seen.size > 1500) { const on = new Set((w.ext?.agents || []).map((q) => q.id)); for (const id of seen.keys()) if (id >= 0 && !on.has(id)) seen.delete(id); }
      const svc = a.svc || null, f = fleetLook(VEH[a.kind].id, a.id, kitInfo, svc);
      seen.set(a.id, (l = { ...f, kind: a.kind, svc, pa: f.paints.map(hex3) }));
    }
    return l;
  }
  const shape = (n) => { let a = copies.get(n); if (!a && (a = getAsset(n))) copies.set(n, a); return a; };
  /** An asset's shape for d m off: its coarse one where the whole vehicle is under a twentieth of the picture's height. */
  const level = (n, d) => { const a = shape(n); return a && d > 48 * a.geometry.boundingSphere.radius && needLevel(n, 3) ? shape(`${n}@3`) || a : a; };
  let mix = null;
  const mixed = () => {
    if (mix || !shape("add_box")) return mix; // (its pack is not in yet)
    const L = assetNames().filter((n) => kitInfo(n)?.pack === "fleet").flatMap((n) => lodFull(n)?.lods || []), all = (k) => L.reduce((s, l) => s + l[k], 0);
    return (mix = mixPool(640, { verts: all("verts"), index: 3 * all("tris") }));
  };
  /** The far copy `name` (st_… as it drives, pk_… on its stand) with its wheels at the matrix m, d m from the camera, in the look l. */
  function put(name, m, l, d) {
    mix.put(level(name, d), m, l.pa);
    for (const [n, x, y, z, sx, sy, sz, hex] of l.adds) mix.put(level(n, d), addM.makeScale(sx, sy, sz).setPosition(x, y, z).premultiply(m), [hex3(hex), WHITE]);
  }
  /** A vehicle within 20 m of (x, y): the shared sim's near the player, or the f(t) ones (a buffalo waits for it). */
  const carsP = []; let carsT = null;
  const grid = carGrid(), carsIn = (x0, y0, x1, y1) => (w.ext ? grid.in(w.ext.agents, x0, y0, x1, y1) : []);
  /** The shared sim's vehicles in the squares round (x, y) ± R, a few more than are there: the asker's own test follows. carsStand(true): from now on nobody moves them (live.js: once a picture they are where it draws them); false: they drive on. */
  w.carsAt = (x, y, R) => carsIn(x - R, y - R, x + R, y + R); w.carsStand = grid.settle;
  const carNear = (x, y, R = 20) => w.carsAt(x, y, R).some((a) => Math.abs(a.x - x) < R && Math.abs(a.y - y) < R) || plannedNear(x, y, R);
  /** An f(t) one as drawn (within the shared sim's ring they are hidden, update(): nobody waits for those). */
  const plannedNear = (x, y, R = 20) => {
    if (carsT !== w.nowT || carsP.length !== 2 * vehicles.length) { carsT = w.nowT; carsP.length = 0; const q = [0, 0, 0]; for (const v of vehicles) { vehicleAt(v, carsT, q); carsP.push(q[0], q[1]); } } // (where they all are, once a tick: every crosser asks)
    const hid = w.ext?.r || 0;
    for (let i = 0; i < carsP.length; i += 2) if (Math.abs(carsP[i] - x) < R && Math.abs(carsP[i + 1] - y) < R && !(Math.hypot(carsP[i] - pl[0], carsP[i + 1] - pl[1]) < hid)) return true;
    return false;
  };
  // G5d: the shared traffic sim (drive/traffic.js) owns the streets within `ext.r` of the player: its agents are drawn
  // here (scaled in and out with their alpha), and the planned f(t) vehicles shrink away inside that ring (no pop)
  /** setTraffic(agents | null, r): agents [{id, kind, x, y, h, alpha}] each frame; r = the sim's radius (m). */
  function setTraffic(agents, r = 250) { w.ext = agents ? { agents, r } : null; if (!agents) for (const p of [mix, ...plain.values()]) { p?.reset(); p?.done(); } }
  w.carBodies = ((put, x = 0, y = 0, R = Infinity) => { for (const a of w.carsAt(x, y, R)) if (a.alpha > 0.99 && !(Math.abs(a.x - x) >= R || Math.abs(a.y - y) >= R)) { /* (x, y, R: whoever asks for a place says so: in the rush hour hundreds were written out for each dog) */ const K = VEH[a.kind]; put({ cls: "vehicle", id: `ai_${a.id}`, kind: K.id, way: a.way, get alt() { return surfaceOn(a.x, a.y, a.way); } /* (under or on a bridge) */, x: a.x, y: a.y, h: a.h, L: a.len || K.lenM, W: a.w || K.wM, v: a.v || 0, z0: 0, z1: K.cls === "bike" ? 1.6 : K.cls === "car" ? 1.5 : 3 }); } });
  /** Distance (m, 0 inside) from (x, y) to agent a's body (its catalog box, len × w, along its heading). */
  const boxD = (a, x, y) => {
    const K = VEH[a.kind], dx = x - a.x, dy = y - a.y, c = Math.cos(a.h), s = Math.sin(a.h);
    return Math.hypot(Math.max(0, Math.abs(dx * c + dy * s) - (a.len || K.lenM) / 2), Math.max(0, Math.abs(-dx * s + dy * c) - (a.w || K.wM) / 2));
  };
  /** A shared-sim vehicle (those drawn near the player, setTraffic) whose body is within r of (x, y), that a step from
   *  (fx, fy) comes closer to (world.js solid: the player walks or rides into none; one that drives into the player
   *  does not trap it: the sim brakes for the player, live.js obstacles). */
  w.carAt = (x, y, r, fx = x, fy = y) => {
    for (const a of w.carsAt(x, y, 9 + r)) {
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
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (let i = 0; i + 1 < P.length; i += 2) { if (P[i] > 9e4) continue; /* (nowhere now: with them the box was the whole country) */ x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); } const e = 20 + r, A = carsIn(x0 - e, y0 - e, x1 + e, y1 + e), T = trainsNear(); if (!A.length && !w.ride && !T.length) return; // (one dog asks too: not for the whole street's vehicles)
    cells.clear();
    for (const a of w.ride || T.length ? [...A, ...(w.ride ? [w.ride] : []), ...T] : A) { if (a.alpha < 0.5 || a.x < x0 - e || a.x > x1 + e || a.y < y0 - e || a.y > y1 + e) continue; const k = Math.floor(a.x / 10) * 65536 + Math.floor(a.y / 10), l = cells.get(k); if (l) l.push(a); else cells.set(k, [a]); }
    for (let i = 0; i + 1 < P.length; i += 2) {
      const x = P[i], y = P[i + 1], ci = Math.floor(x / 10), cj = Math.floor(y / 10); if (x > 9e4) continue;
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
  Object.assign(w, { vehicles, near, carNear, plannedNear, setTraffic, setLiveTrafficIds, lookOf, stills: [] }); // (stills: the parked ones that are not near, live.js: [{name, m (Matrix4), pa, adds}, …])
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
      const pool1 = mixed(); mix?.reset(); for (const p of plain.values()) p.reset();
      /** A vehicle at (x, y) heading h, unless it is out of sight; s keeps its height while it stands, and far off. */
      const draw = (a, x, y, h, s, ground) => {
        const dx = x - camX, dz = -y - camZ, d = Math.hypot(dx, dz);
        if (d > farMax || (d > 28 && dx * fx + dz * fz < -18)) { tStats.culled++; return; }
        if (s._sid !== a.id || s._sz == null || Math.hypot(x - s._sx, y - s._sy) >= (d <= 120 ? 0.05 : 1.5) || (d <= 120 && ++s._sn > 30) /* (who stands in the jam asks again now and then: the ground under it may have come in finer) */) { s._sid = a.id; s._sx = x; s._sy = y; s._sn = Math.abs(a.id) % 15; s._sz = ground(x, y); }
        tmpM.compose(tmpP.set(x, s._sz, -y), tmpQ.setFromAxisAngle(UP, h + Math.PI / 2), tmpS.set(1, 1, 1)); // path heading (x east, y north) → yaw of a +z-facing model
        const l = lookOf(a); tStats.drawn++;
        if (pool1 && shape(`st_${l.model}`)) return put(`st_${l.model}`, tmpM, l, d);
        let p = plain.get(a.kind); if (!p) plain.set(a.kind, (p = pool(vehicleGeo(VEH[a.kind].id), vmat, 160)));
        if (p.ok()) p.put(tmpM, l.pa);
      };
      for (const v of vehicles) { vehicleAt(v, t, out3); if (!R || Math.hypot(out3[0] - pl[0], out3[1] - pl[1]) >= R) draw(v.as, out3[0], out3[1], out3[2], v, surface); }
      for (const a of ext?.agents || []) if (!w.liveTrafficIds?.has(a.id) && (a.alpha ?? 1) > 0.02) draw(a, a.x, a.y, a.h, a, (x, y) => surfaceOn(x, y, a.way));
      if (pool1) for (const s of w.stills) if (shape(s.name)) { const e = s.m.elements; put(s.name, s.m, s, Math.hypot(e[12] - camX, e[14] - camZ)); }
      mix?.done(); for (const p of plain.values()) p.done();
    },
    relife(x, y) {
      const nv = localV(x, y, 17 + w.lifeN * 13);
      let i = 0;
      for (const v of vehicles) if (v.local && nv.length) { const o = nv[i++ % nv.length]; Object.assign(v, { p: o.p, off: o.off + 41 * i, v: o.v, lane: o.lane }); relane(v); }
    },
  };
} });
