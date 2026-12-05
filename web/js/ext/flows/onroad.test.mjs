// node web/js/ext/flows/onroad.test.mjs — every craft the ambient layers animate stays on the map as drawn.
// Samples the positions the modules themselves compute (flows/model.js, traffic/routes.js, street/geom.js) along every
// route and checks them against the drawn geometry: the road and rail layers' own pieces (render/art/improvements.js
// prepareNetwork, recorded through a Path2D stand-in), the rivers' polylines (world.json, as render/art/water.js draws
// them) and the sea hexes (water 1 ocean, 2 coast). Rules:
//   boats, ships     on a sea hex, except near their own harbour (within a hex of it: the quay)
//   barges, river boats  within the drawn river ribbon (river boats) or on the river line (barges)
//   road lights, bikes   within TOL of the drawn road of their class (a road over water is a bridge: counted, allowed)
//   trains           within TOL of the drawn main-line rail
//   planes           no constraint
// Prints the counts; exits 1 on any violation.
import { readFileSync } from "node:fs";
import { makeGrid } from "../../hex.js";
import { chainRoads, polyline, atLen, P, moverAt, mouthPx, riverFrac } from "../street/geom.js";
import { chaikin, laneRoom, coastalShips, shipAt, bargeAt, fishPath, fishAt } from "./model.js";
import { railNet, railLine, seaLane, seaShips, shipAt as seaShipAt } from "../traffic/routes.js";

const t0 = Date.now();
const rec = [];
globalThis.Path2D = class { constructor() { this.c = []; rec.push(this); } moveTo(x, y) { this.c.push([0, x, y]); }
  lineTo(x, y) { this.c.push([1, x, y]); } quadraticCurveTo(a, b, x, y) { this.c.push([2, a, b, x, y]); } rect() {} closePath() {} };
const { prepareNetwork, roadGround, roadWidths, BRIDGE_REACH } = await import("../../render/art/improvements.js");
const { riverBank } = await import("../../render/art/water.js");

const root = new URL("../../../data/", import.meta.url);
const load = (n) => JSON.parse(readFileSync(new URL(`${n}.json`, root)));
const world = load("world"), infra = load("infrastructure"), flows = load("flows"), motion = load("motion_routes");
const grid = makeGrid(world.grid), R = grid.R, water = world.water;
const cellOf = (x, y) => grid.cellAt(x, y);
const sea = (x, y) => { const c = cellOf(x, y); return c >= 0 && (water[c] === 1 || water[c] === 2); };
const TOL = 0.06 * R; // 1.5 map units (0.3 km): 0.6 px at the region zoom, 1.8 px at the close zoom

// --- drawn geometry: segment buckets for nearest-distance queries ----------------------------------------------------
function buckets() {
  const m = new Map(), key = (i, j) => i * 100000 + j;
  return {
    add(x0, y0, x1, y1) {
      const i0 = Math.floor(Math.min(x0, x1) / R), i1 = Math.floor(Math.max(x0, x1) / R);
      const j0 = Math.floor(Math.min(y0, y1) / R), j1 = Math.floor(Math.max(y0, y1) / R);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const k = key(i, j);
        (m.get(k) || m.set(k, []).get(k)).push(x0, y0, x1, y1);
      }
    },
    dist(x, y) {
      const i = Math.floor(x / R), j = Math.floor(y / R);
      let best = Infinity;
      for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) {
        const L = m.get(key(a, b));
        if (!L) continue;
        for (let q = 0; q < L.length; q += 4) {
          const ax = L[q], ay = L[q + 1], dx = L[q + 2] - ax, dy = L[q + 3] - ay, l2 = dx * dx + dy * dy;
          const u = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
          const d = Math.hypot(x - ax - u * dx, y - ay - u * dy);
          if (d < best) best = d;
        }
      }
      return best;
    },
  };
}
// Path2D commands → segments (quadratic curves in 16 steps)
function addPath(B, p) {
  let x = 0, y = 0;
  for (const c of p.c) {
    if (c[0] === 0) { x = c[1]; y = c[2]; } else if (c[0] === 1) { B.add(x, y, c[1], c[2]); x = c[1]; y = c[2]; } else {
      let px = x, py = y;
      for (let k = 1; k <= 16; k++) {
        const u = k / 16, a = 1 - u, qx = a * a * x + 2 * a * u * c[1] + u * u * c[3], qy = a * a * y + 2 * a * u * c[2] + u * u * c[4];
        B.add(px, py, qx, qy); px = qx; py = qy;
      }
      x = c[3]; y = c[4];
    }
  }
}
// (the map once its rivers' measured widths are in: ext/water2d, the widest ribbons the roads keep off)
const wr = { grid, water, raw: world, riverWidths: load("water2d").rivers };
const net = prepareNetwork(wr, infra);
const ground = roadGround(wr, infra.bridges); // (no mover where the road layer cut its line: open water off a real bridge) // (water: the road layer cuts its lines at the drawn shore, water.js landAt)
const road = [buckets(), buckets()], rail = buckets();
for (const t of net.roads) for (const cls of [0, 1]) if (t.paths[cls]) addPath(road[cls], t.paths[cls]);
for (const t of net.rail) if (t.paths[0]) addPath(rail, t.paths[0]);
const river = buckets();
for (const r of world.rivers) for (let k = 2; k < r.pts.length; k += 2) river.add(r.pts[k - 2], r.pts[k - 1], r.pts[k], r.pts[k + 1]);

const out = {};
const tally = (name) => (out[name] ||= { n: 0, bad: 0, info: 0, worst: 0, ex: null });
function check(name, ok, x, y, d = 0) {
  const o = tally(name);
  o.n++;
  if (d > o.worst) o.worst = d;
  if (!ok) { o.bad++; o.ex ||= [Math.round(x), Math.round(y)]; }
}
const near = (x, y, hx, hy, r = R) => Math.hypot(x - hx, y - hy) <= r;

// --- the drawn land lines themselves: no road or railway piece over open water off a real bridge (roadGround; loop 2D,
// owner: the railway ran out over Đà Nẵng's bay, 208 rail samples over the sea along the coast) ----------------------
{
  for (const [name, tiles] of [["drawn roads on land or a bridge", net.roads], ["drawn rail on land or a bridge", net.rail]]) {
    const B = { add(x0, y0, x1, y1) { for (const u of [0, 0.5, 1]) { const x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u; check(name, ground(x, y), x, y); } } };
    for (const t of tiles) for (const cls of [0, 1]) if (t.paths[cls]) addPath(B, t.paths[cls]);
  }
}

// --- the drawn land lines off the drawn rivers: no road or railway runs along a river's ribbon (render/art/water.js
// riverBank, as drawRivers draws it, at the village and street zooms) but on a real bridge; a crossing (in on one bank,
// out on the other) is the river's bridge. Runs along it up to ALONG long are let pass (where two rivers meet). (Loop
// 2D: 46 road runs, 33 km, the longest 4.3 km, and 7 rail runs, 6.4 km, lay along the ribbon, in the valleys and on the
// delta's wide branches; owner: roads and rails drawn on the river) -----------------------------------------------------
{
  const ALONG = 0.5, STEP = 0.1; // map units: 100 m, 20 m
  const reach = BRIDGE_REACH * R;
  const bridge = (x, y) => infra.bridges.some((b) => { const dx = b[2] - b[0], dy = b[3] - b[1], l2 = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((x - b[0]) * dx + (y - b[1]) * dy) / l2)); return Math.hypot(x - b[0] - u * dx, y - b[1] - u * dy) <= reach; });
  for (const s of [8, 20]) {
    const on = riverBank(wr, s, 0);
    for (const [name, tiles] of [[`roads off the river ribbons (s ${s})`, net.roads], [`rail off the river ribbons (s ${s})`, net.rail]]) {
      let run = 0, at = null, s0 = 0, s1 = 0;
      const end = () => { if (run) check(name, run <= ALONG || (s0 && s1 && s0 !== s1), at[0], at[1], run); run = 0; s0 = s1 = 0; };
      const B = { add(x0, y0, x1, y1) {
        const L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(L / STEP));
        for (let i = 0; i < n; i++) {
          const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n, h = on(x, y);
          if (!h || bridge(x, y)) { end(); continue; }
          if (!run) at = [x, y];
          run += L / n; s0 ||= h.side; s1 = h.side;
        }
      } };
      for (const t of tiles) for (const cls of [0, 1]) if (t.paths[cls]) { addPath(B, t.paths[cls]); end(); }
    }
  }
}

// --- flows: road lights (dashes slide along every chain: every point of it is a light at some moment) --------------
for (const cls of [0, 1]) {
  for (const pl of chainRoads(grid, infra.roads, cls, infra.bridges)) {
    for (let s = 0; s <= pl.len; s += R / 8) {
      atLen(pl, s);
      if (!ground(P.x, P.y)) continue;
      const d = road[cls].dist(P.x, P.y);
      check(`flows road lights (class ${cls})`, d <= TOL, P.x, P.y, d);
      if (!sea(P.x, P.y) && water[cellOf(P.x, P.y)] === 0) continue;
      tally(`flows road lights (class ${cls})`).info++; // on a bridge
    }
  }
}
// --- flows: coastal ships ------------------------------------------------------------------------------------------
{
  const lane = polyline(chaikin(flows.coastal.pts.flat(), 2)), room = laneRoom(lane, sea, R);
  const ships = coastalShips(lane, R);
  for (const o of ships) for (let tm = 0; tm < lane.len / (16 * o.speed); tm += 1.5) {
    if (shipAt(lane, room, o, tm, 16) <= 0) continue;
    check("flows coastal ships", sea(P.x, P.y), P.x, P.y);
  }
}
// --- flows: barges (every point of the stretch, both ways) ---------------------------------------------------------
for (const b of flows.barges) {
  const o = { pl: polyline(b.pts), T: 100, phase: 0 };
  for (let tm = 0; tm < 200; tm += 0.5) {
    bargeAt(o, tm, R);
    const d = river.dist(P.x, P.y);
    check("flows barges", d <= 0.02 * R, P.x, P.y, d);
  }
}
// --- flows: fishing boats through a night (the sun at the harbour from +14° down to −24° and back) -----------------
{
  const FP = { u: 0, lamp: 0, drift: 0 };
  for (const h of flows.fishing) {
    h.paths.forEach((p, k) => {
      const fp = fishPath(polyline(chaikin(p.flat(), 2)), sea, R), b = { k, j: 0, ph: k };
      for (const rising of [false, true]) for (let e = 14; e >= -24; e -= 0.5) for (const tm of [0, 40, 90]) {
        if (fishAt(fp, b, e, rising, tm, R, FP) <= 0) continue;
        check("flows fishing boats", sea(P.x, P.y) || near(P.x, P.y, h.x, h.y), P.x, P.y);
      }
    });
  }
}
// --- traffic: port ships and trains --------------------------------------------------------------------------------
{
  const S = { out: true };
  for (const s of motion.sea) {
    for (const o of seaShips(s, seaLane(s.pts, sea, R), 3, R)) for (let tm = 0; tm < o.T * 2.3; tm += o.T / 300) {
      if (seaShipAt(o, tm, R, S) <= 0) continue;
      check("traffic port ships", sea(P.x, P.y) || near(P.x, P.y, s.pts[0][0], s.pts[0][1]), P.x, P.y);
    }
  }
  const rn = railNet(grid, infra, 0);
  for (const r of motion.rail) {
    const pl = polyline(railLine(grid, r.cells, rn));
    for (let s = 0; s <= pl.len; s += R / 8) {
      atLen(pl, s);
      if (!ground(P.x, P.y)) continue; // (off the land, where the rail layer is cut: ext/traffic draws no car there)
      const d = rail.dist(P.x, P.y);
      check("traffic trains", d <= TOL, P.x, P.y, d);
    }
  }
}
// --- street: motorbikes and cars (keep right by up to the national road's drawn half-width), river boats ------------
{
  for (const cls of [0, 1]) for (const pl of chainRoads(grid, infra.roads, cls, infra.bridges)) {
    for (const Rpx of [20, 60]) {
      const s = Rpx / R, rw = roadWidths(Rpx), half = (cls ? rw.major : rw.inter) / s / 2, side = half * 0.5;
      for (let c0 = 0; c0 < 2; c0 += (R / 6) / pl.len) {
        moverAt(pl, c0, 0, 0, side, R);
        if (!ground(P.x, P.y) || !ground(P.x + P.dy * side, P.y - P.dx * side)) continue; // (as ext/street: its lane and the road's middle)
        const d = road[cls].dist(P.x, P.y);
        check("street vehicles", d <= half + TOL, P.x, P.y, d);
      }
    }
  }
  const height = (x, y) => { const c = cellOf(x, y); return c < 0 ? null : water[c] ? -1e4 : world.elev[c]; };
  for (const r of world.rivers) {
    if (r.rank > 6 || r.pts.length < 4) continue;
    const pl = polyline(r.pts), fr = riverFrac(pl, height);
    if (!(pl.len > 0)) continue; // (as street/index.js: a river of one point carries no boats)
    for (const Rpx of [24, 60]) {
      const s = Rpx / R, wm = mouthPx(r.rank, s, Rpx) / s;
      for (let c0 = 0; c0 < 2; c0 += (R / 4) / pl.len) {
        moverAt(pl, c0, 0, 0, 0, R);
        const half = Math.max(0.35 / s, (wm * fr[P.i]) / 2), sd = 0.33 * half; // as street/index.js place()
        const x = P.x - P.dy * sd, y = P.y + P.dx * sd, d = river.dist(x, y);
        check("street river boats", d <= half + 0.01, x, y, d);
      }
    }
  }
}

let bad = 0;
for (const [k, o] of Object.entries(out)) {
  bad += o.bad;
  console.log(`${o.bad ? "FAIL" : "ok  "} ${k}: ${o.n} positions, ${o.bad} off the drawn map${o.info ? `, ${o.info} on bridges` : ""}` +
    `${o.worst ? `, worst ${(o.worst / R).toFixed(3)} R` : ""}${o.ex ? `, e.g. at ${o.ex}` : ""}`);
}
console.log(`${bad ? "FAIL" : "ok"}: ${bad} violations, ${Date.now() - t0} ms`);
process.exit(bad ? 1 : 0);
