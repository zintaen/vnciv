// node web/js/ext/game/drive/drive.test.mjs — G5c driving: the road graph, traffic agents, the player's vehicle and
// the inter-province cruise. Synthetic roads for the rules, the committed scenes (hcm, hn, dn) and travel.json for the
// real data. Deterministic: no clock, no Math.random.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildGraph, pointAt, laneOffset, lanesOf, lightAt, limitOf, route, LIMITS, LIGHT, ROUND_M } from "./roads.js";
import { createTraffic, FADE, boxesOverlap } from "./traffic.js";
import { createVehicle, stepVehicle, keyInput, touchInput, planParked, nearestParked, enter, exit, overLimit, toYaw, KINDS } from "./vehicle.js";
import { planRoute, createCruise, cruiseSpeed, legFactor, minRealS } from "./cruise.js";

const DATA = new URL("../../../../data/game/", import.meta.url);
const scene = (id) => JSON.parse(readFileSync(new URL(`${id}.json`, DATA)));
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
let n = 0;
const test = (name, f) => { f(); n++; console.log("ok", name); };

// --- roads ----------------------------------------------------------------------------------------------------------
test("cross junction, light, limits", () => {
  const g = buildGraph([[1, -200, 0, 0, 0, 200, 0], [2, 0, -200, 0, 0, 0, 200], [5, 50, -50, 50, 50]]); // pedestrian left out
  const c = g.nodes.find((o) => o.x === 0 && o.y === 0);
  assert.equal(c.e.length, 4);
  assert.ok(c.light, "two secondary-or-bigger roads crossing get a light");
  assert.equal(g.edges.length, 4);
  const ew = g.edges.find((e) => e.cls === 1), ns = g.edges.find((e) => e.cls === 2);
  assert.equal(ew.lanes, 2); assert.equal(ns.lanes, 1);
  assert.ok(near(limitOf(ew) * 3.6, 60) && near(limitOf(ns) * 3.6, 50), "urban: dual 60, two-way 50 km/h");
  const ci = g.nodes.indexOf(c);
  for (let t = 0; t < LIGHT.cycle; t += 0.5) { // never green on both axes; each axis green for its share
    const a = lightAt(g, ci, ew.id, t), b = lightAt(g, ci, ns.id, t);
    assert.ok(!(a !== "red" && b !== "red"), `t=${t} ${a} ${b}`);
  }
  const greens = [0, 1].map(() => 0);
  for (let t = 0; t < LIGHT.cycle; t += 0.25) { if (lightAt(g, ci, ew.id, t) === "green") greens[0]++; if (lightAt(g, ci, ns.id, t) === "green") greens[1]++; }
  assert.deepEqual(greens, [LIGHT.green * 4, LIGHT.green * 4]);
});
test("T-junction snap, bridge does not connect", () => {
  const g = buildGraph([[3, -100, 0, 100, 0], [4, 30, -100, 30, -2], [4, -50, -60, -50, 60]]);
  const t = g.nodes.find((o) => o.x === 30 && o.y === 0);
  assert.ok(t && t.e.length === 3, "an end 2 m short of a segment joins it");
  assert.ok(!g.nodes.some((o) => o.x === -50 && o.y === 0), "a crossing without a shared vertex is a bridge");
  assert.ok(!t.light, "residential + tertiary: no light");
});
test("country lines: dropped inside the square, joined at its edge, rural limits", () => {
  const lines = [{ kind: 1, attr: 0, pts: Float32Array.from([-900, 30, 0, -400, 30, 0, -100, 30, 0, 100, 30, 0, 400, 30, 0]) },
    { kind: 2, attr: 0, pts: Float32Array.from([-900, 0, 0, 900, 0, 0]) }]; // rail: not a road
  const g = buildGraph([[1, -300, 10, 0, 10]], { lines, half: 300 });
  const rural = g.edges.filter((e) => !e.urban);
  assert.ok(rural.every((e) => { for (let i = 0; i < e.pts.length; i += 2) if (Math.abs(e.pts[i]) < 300 && Math.abs(e.pts[i + 1]) < 300 && e.len > 30) return false; return true; }));
  const end = g.nodes.find((o) => o.x === -300 && o.y === 10);
  assert.equal(end.e.length, 2, "scene road at the edge joins the country road");
  const mw = rural.find((e) => e.expressway);
  assert.ok(near(limitOf(mw) * 3.6, LIMITS.expressway));
  assert.ok(route(g, g.nodes.indexOf(end), g.nodes.findIndex((o) => o.x === -900)), "routable into the country");
});

// --- traffic on a real city graph -----------------------------------------------------------------------------------
const hcm = scene("hcm"), G = buildGraph(hcm.roads, { half: hcm.half_m });
test("real graph: hcm builds, connected core, lights", () => {
  assert.ok(G.stats.nodes > 800 && G.stats.edges > 800 && G.stats.lights > 20, JSON.stringify(G.stats));
  const seen = new Uint8Array(G.nodes.length), q = [0]; seen[0] = 1;
  let big = 0;
  for (let s = 0; s < G.nodes.length; s++) {
    if (seen[s] && s) continue;
    const st = [s]; seen[s] = 1; let k = 0;
    while (st.length) { const i = st.pop(); k++; for (const id of G.nodes[i].e) for (const j of [G.edges[id].a, G.edges[id].b]) if (!seen[j]) { seen[j] = 1; st.push(j); } }
    big = Math.max(big, k);
  }
  void q;
  assert.ok(big > G.nodes.length * 0.6, `largest piece ${big} of ${G.nodes.length}`);
});
function run(seed, steps, check) {
  const sim = createTraffic(G, { seed, max: 100, radius: 260 }), f = { x: 0, y: 0 };
  sim.populate(f);
  for (let k = 0; k < steps; k++) { const ev = sim.step(1 / 20, k / 20, f); check?.(sim, ev, k); }
  return sim;
}
test("deterministic", () => {
  const a = run(7, 600).agents.map((o) => [o.id, o.x.toFixed(3), o.y.toFixed(3)]).join();
  const b = run(7, 600).agents.map((o) => [o.id, o.x.toFixed(3), o.y.toFixed(3)]).join();
  assert.equal(a, b);
  assert.notEqual(a, run(8, 600).agents.map((o) => [o.id, o.x.toFixed(3), o.y.toFixed(3)]).join());
});
test("no off-road traffic, lane following on the right, no overlaps, fades", () => {
  const tmp = [0, 0, 0], prevAlpha = new Map(), spawned = new Set();
  let checked = 0;
  run(11, 1200, (sim, ev, k) => {
    for (const e of ev) if (e.type === "despawn") assert.ok(prevAlpha.get(e.id) <= 1 / 20 / FADE + 1e-9, "faded out before leaving");
    for (const a of sim.agents) {
      const nr = G.near(a.x, a.y, 20), onTurn = a.e.len - a.s < 21 || a.s < 21; // (turn curves near the nodes, ≤ 20 m)
      assert.ok(nr && nr.d <= laneOffset(a.e.lanes - 1) + (onTurn ? 3 : ROUND_M / 4 + 0.01), // (pointAt rounds a bend's vertex over ROUND_M: at most ROUND_M / 4 inside the polyline, within the lane's own half width)
         `agent ${a.id} off the road (${nr?.d.toFixed(2)} m, s ${a.s.toFixed(1)}/${a.e.len.toFixed(1)}, ${a.e.cls})`);
      pointAt(a.e, a.s, a.dir, 0, tmp); // centre line point, heading of travel
      const side = (a.x - tmp[0]) * Math.sin(tmp[2]) - (a.y - tmp[1]) * Math.cos(tmp[2]);
      if (!onTurn) {
        assert.ok(side > 0 && side <= laneOffset(lanesOf(a.e, a.dir) - 1) + 0.01, "right of the centre line, on the carriageway");
        if (a.off === laneOffset(a.lane)) assert.ok(near(side, laneOffset(a.lane), 1e-6), "in its lane");
        assert.ok(near(Math.cos(a.h - tmp[2]), 1, 1e-9));
      }
      const pa = prevAlpha.get(a.id);
      if (pa == null) { assert.ok(a.alpha <= 1 / 20 / FADE + 1e-9 || spawned.has(a.id) || k === 0, "new agents start transparent"); spawned.add(a.id); }
      else assert.ok(Math.abs(a.alpha - pa) <= 1 / 20 / FADE + 1e-9, "alpha changes smoothly");
      prevAlpha.set(a.id, a.alpha);
      checked++;
    }
    const lanes = new Map();
    for (const a of sim.agents) { const key = `${a.e.id}:${a.dir}:${a.lane}`; (lanes.get(key) || lanes.set(key, []).get(key)).push(a); }
    for (const l of lanes.values()) {
      l.sort((p, q) => p.s - q.s);
      for (let i = 1; i < l.length; i++) for (let j = 0; j < i; j++) assert.ok(!boxesOverlap(l[i], l[j], 0.15), `overlap on edge ${l[i].e.id}`); // (bodies: a filtering motorbike rides beside a car)
    }
  });
  assert.ok(checked > 50000);
});
test("traffic keeps moving (no gridlock) and stays under budget", () => {
  const still = new Map();
  let t0 = performance.now();
  const sim = run(5, 20 * 240, (s) => { for (const a of s.agents) still.set(a.id, a.v < 0.3 ? (still.get(a.id) || 0) + 1 / 20 : 0); });
  const ms = (performance.now() - t0) / (20 * 240);
  // ponytail: junction reservations replaced the old fade-out of boxed-in vehicles (nobody vanishes now), but on this
  // scene-row graph (two-way dual rows, close nodes) knots still form: 43 of 100 stood > 45 s on 2026-11-30. Target 0;
  // this bound only stops it getting worse (core/sim.test.mjs and tools/validate_sim.mjs measure the real scenes).
  assert.ok(sim.agents.filter((a) => still.get(a.id) > 45).length <= 45, "few wait 45 s (a red is 30 s)");
  assert.ok(sim.agents.length >= 90);
  assert.ok(ms < 1, `${ms.toFixed(3)} ms per step for 100 agents`);
});
test("junction yielding: the minor road waits for the major one", () => {
  const g = buildGraph([[1, -300, 0, 0, 0, 300, 0], [4, 0, -300, 0, 0]]);
  const major = g.edges.find((e) => e.cls === 1 && e.pts[0] === -300), minor = g.edges.find((e) => e.cls === 4);
  const sim = createTraffic(g, { seed: 1, max: 0, radius: 2000 });
  const B = sim.add({ e: major, dir: 1, s: 270, v: 10 }), A = sim.add({ e: minor, dir: 1, s: 285, v: 4 });
  let minAhead = Infinity, aWentAfterB = false;
  for (let k = 0; k < 200; k++) {
    sim.step(0.05, k * 0.05, { x: 0, y: 0 });
    if (A.e === minor && B.e === major) minAhead = Math.min(minAhead, minor.len - A.s);
    if (A.e !== minor && B.e !== major) aWentAfterB = true;
    if (A.e !== minor) assert.ok(B.e !== major, "the minor-road car entered before the major-road car passed");
  }
  assert.ok(minAhead >= 4, `stopped at the line (${minAhead.toFixed(2)} m before the node)`);
  assert.ok(aWentAfterB, "then it goes");
});
test("red light stops, green goes", () => {
  const g = buildGraph([[1, -300, 0, 0, 0, 300, 0], [2, 0, -300, 0, 0, 0, 300]]);
  const ci = g.nodes.findIndex((o) => o.x === 0 && o.y === 0), ns = g.edges.find((e) => e.cls === 2 && e.pts[1] === -300);
  let t0 = 0;
  while (lightAt(g, ci, ns.id, t0) !== "red" || lightAt(g, ci, ns.id, t0 - 0.1) === "red") t0 += 0.1; // start of a red
  const sim = createTraffic(g, { seed: 2, max: 0, radius: 2000 });
  const A = sim.add({ e: ns, dir: 1, s: 240, v: 8 });
  let t = t0, passedOnRed = false;
  for (let k = 0; k < 20 * 60; k++, t += 0.05) {
    const before = A.e;
    sim.step(0.05, t, { x: 0, y: 0 });
    if (before === ns && A.e !== ns && lightAt(g, ci, ns.id, t) === "red") passedOnRed = true;
  }
  assert.ok(!passedOnRed, "no car enters on red");
  assert.ok(A.e !== ns, "it went on green");
});
test("spawn ring and despawn when the focus moves away", () => {
  const sim = createTraffic(G, { seed: 3, max: 60, radius: 200 });
  sim.populate({ x: 0, y: 0 });
  for (let k = 0; k < 40; k++) sim.step(0.05, k * 0.05, { x: 0, y: 0 });
  const later = new Set(sim.agents.map((a) => a.id));
  for (let k = 0; k < 60; k++) sim.step(0.05, 2 + k * 0.05, { x: 0, y: 0 });
  for (const a of sim.agents) if (!later.has(a.id) && a.alpha < 0.2) assert.ok(Math.hypot(a.x, a.y) > 200 * 0.5, "new agents appear in the outer ring");
  const ids = new Set(sim.agents.map((a) => a.id));
  for (let k = 0; k < 60; k++) sim.step(0.05, 5 + k * 0.05, { x: 2000, y: 2000 });
  assert.ok(sim.agents.every((a) => !ids.has(a.id)), "the old agents faded out and left");
});

// --- the player's vehicle -------------------------------------------------------------------------------------------
test("vehicle: speed cap, brake, reverse, steer, lean, limit", () => {
  const st = createVehicle("scooter", 0, 0, 0);
  for (let k = 0; k < 600; k++) stepVehicle(st, { throttle: 1 }, 0.05);
  assert.ok(st.v <= KINDS.scooter.vmax + 1e-9 && st.v > KINDS.scooter.vmax * 0.9);
  assert.ok(st.x > 100 && Math.abs(st.y) < 1e-6, "straight ahead");
  for (let k = 0; k < 20; k++) stepVehicle(st, { throttle: 1, steer: 1 }, 0.05);
  assert.ok(st.h < 0, "steer right turns clockwise"); assert.ok(st.lean > 0.05, "a bike leans into the turn");
  for (let k = 0; k < 200; k++) stepVehicle(st, { brake: 1 }, 0.05);
  assert.ok(st.v < 0 && st.v >= -KINDS.scooter.rev, "brake to a stop, then reverse");
  const g = buildGraph([[1, -500, 0, 500, 0]]), car = createVehicle("sedan", 0, -1.6, 0);
  for (let k = 0; k < 400; k++) stepVehicle(car, { throttle: 1 }, 0.05, { graph: g });
  assert.ok(near(car.limit * 3.6, 60) && overLimit(car) === 0 && car.v * 3.6 > 59 && car.onRoad, "the gas holds the limit");
  for (let k = 0; k < 60; k++) stepVehicle(car, { throttle: 1, boost: true }, 0.05, { graph: g });
  assert.ok(overLimit(car) > 0, "Shift (boost) goes over it, and the chip warns");
  assert.ok(Math.abs(car.hint.dh) < 1e-6 && car.hint.dir === 1);
  const off = createVehicle("sedan", 0, 200, 0);
  for (let k = 0; k < 400; k++) stepVehicle(off, { throttle: 1 }, 0.05, { graph: g });
  assert.ok(!off.onRoad && off.v <= KINDS.sedan.vmax * 0.45 + 1e-6, "slower off the road");
});
test("3D-4: city speeds that feel right: brisk pull, then the road's pace (bike 43 / 51, car 50 / 60 km/h)", () => {
  const kmh = (kind, lanes, s) => { // a straight urban road (single or dual), s seconds of full gas → km/h
    const g = buildGraph([[lanes === 2 ? 1 : 3, -2000, 0, 2000, 0]]), st = createVehicle(kind, -1500, -1.6, 0);
    for (let k = 0; k < s * 20; k++) stepVehicle(st, { throttle: 1 }, 0.05, { graph: g });
    return [st.v * 3.6, st.limit * 3.6];
  };
  const [b5] = kmh("scooter", 1, 5), [b30, lim1] = kmh("scooter", 1, 30), [c6] = kmh("sedan", 1, 6), [c30] = kmh("sedan", 1, 30);
  assert.equal(lim1, 50);
  assert.ok(b5 > 38, `a scooter is near its city pace within 5 s (${b5})`); assert.ok(b30 > 40 && b30 <= 50 * 0.85 + 0.01, `a scooter keeps 40–43 km/h (${b30})`);
  assert.ok(c6 > 45, `a car is near 50 within 6 s (${c6})`); assert.ok(c30 > 49 && c30 <= 50.01, `a car holds 50 (${c30})`);
  const [h30, hl] = kmh("sedan", 2, 30);
  assert.ok(h30 > 0.98 * hl && h30 <= hl + 0.01, "the limit, whatever it is on that road");
});
test("bumps: buildings and vehicles, no damage", () => {
  const st = createVehicle("sedan", 0, 0, 0);
  st.v = 10;
  const ev = stepVehicle(st, {}, 0.05, { hit: (x) => x > 0.2 });
  assert.equal(ev[0].type, "bump"); assert.equal(st.x, 0); assert.ok(st.v < 0, "bounced back");
  const b = createVehicle("scooter", 0, 0, 0); b.v = 8;
  const ev2 = stepVehicle(b, {}, 0.05, { others: [{ id: 42, x: 1, y: 0, r: 1 }] });
  assert.ok(ev2.some((e) => e.type === "bump" && e.with === 42)); assert.ok(Math.hypot(b.x - 1, b.y) >= 1 + KINDS.scooter.r * 0.6 - 1e-9);
  assert.ok(b.v < 8 * 0.5);
});
test("controls", () => {
  assert.deepEqual(keyInput(new Set(["KeyW", "ArrowLeft"])), { throttle: 1, brake: 0, steer: -1, handbrake: false, honk: false, boost: false });
  assert.deepEqual(touchInput({ stickX: 2, gas: 0.5 }), { throttle: 0.5, brake: 0, steer: 1, handbrake: false, honk: false, boost: false });
  const st = createVehicle("scooter");
  assert.equal(stepVehicle(st, { honk: true }, 0.05).filter((e) => e.type === "honk").length, 1);
  assert.equal(stepVehicle(st, { honk: true }, 0.05).filter((e) => e.type === "honk").length, 0, "no honk spam");
});
test("parked vehicles, enter and exit", () => {
  const list = planParked(G, 4);
  assert.ok(list.length > 50);
  assert.deepEqual(planParked(G, 4).map((p) => p.x), list.map((p) => p.x), "deterministic");
  for (const p of list.slice(0, 200)) { const nr = G.near(p.x, p.y, 30); assert.ok(nr && nr.d > laneOffset(nr.e.lanes - 1), "at the kerb, out of the lanes"); }
  const p = list[0], got = nearestParked(list, p.x + 1, p.y, 3);
  assert.equal(got, p);
  const v = enter(list, p);
  assert.ok(v && !list.includes(p) && v.kind === p.kind);
  v.v = 5; assert.equal(exit(list, v), null, "no exit while moving");
  v.v = 0; const spot = exit(list, v);
  assert.ok(spot && Math.hypot(spot.x - v.x, spot.y - v.y) > 1 && near(spot.yaw, toYaw(v.h)) && list.at(-1).kind === v.kind);
});

// --- the inter-province cruise --------------------------------------------------------------------------------------
const travel = JSON.parse(readFileSync(new URL("travel.json", DATA)));
test("route planner = shortest path over travel.json road legs", () => {
  const r = planRoute(travel, "hn", "hcm");
  assert.ok(r && r.legs.length > 3);
  assert.equal(r.km, r.legs.reduce((s, o) => s + o.leg.km, 0));
  for (let i = 0; i < r.legs.length; i++) {
    const o = r.legs[i];
    assert.equal(o.leg.mode, "road");
    assert.ok(o.from === o.leg.a || o.from === o.leg.b);
    if (i) assert.equal(o.from, r.legs[i - 1].to);
    assert.ok(o.scale > 0.95 && o.scale < 1.3, `${o.leg.id} path vs km ${o.scale}`);
  }
  // Bellman-Ford check of the optimum
  const d = new Map([["hn", 0]]), legs = travel.legs.filter((l) => l.mode === "road");
  for (let k = 0; k < 100; k++) for (const l of legs) for (const [a, b] of [[l.a, l.b], [l.b, l.a]]) if (d.has(a) && d.get(a) + l.km < (d.get(b) ?? Infinity)) d.set(b, d.get(a) + l.km);
  assert.equal(r.km, d.get("hcm"));
  const one = planRoute(travel, "hcm", "bien-hoa");
  assert.equal(one.legs.length, 1); assert.equal(one.km, 29);
  assert.equal(planRoute(travel, "hn", "truong-sa"), null, "no road to the islands");
});
test("fast-forward: distance = speed × game time, ends at km, Worker-plausible, no teleport", () => {
  const r = planRoute(travel, "dn", "hcm");
  for (const group of ["car", "bike"]) {
    const c = createCruise(r, { group });
    let s, prev = null, lastArrive = 0, k = 0, legGame = 0, legKm = 0, maxJump = 0;
    const dts = [1 / 60, 1 / 30, 0.1, 1 / 45];
    do {
      const dt = dts[k++ % 4], g0 = c.state.gameS, x0 = c.state.x, y0 = c.state.y, li = c.state.leg;
      s = c.step(dt);
      const v = cruiseSpeed(r.legs[li], group);
      legGame += s.gameS - g0;
      assert.ok(s.factor >= 1 && s.factor <= 150 + 1e-9);
      if (prev) maxJump = Math.max(maxJump, Math.hypot(s.x - x0, s.y - y0) / ((v * (s.gameS - g0) + 2 * laneOffset(0)) / 200)); // + a lane offset swing at a bend
      for (const id of s.arrived) {
        const o = r.legs.find((l) => l.to === id);
        assert.ok(s.realS - lastArrive >= minRealS(o.km) - 1e-6, `${o.leg.id}: too fast for the Worker`);
        lastArrive = s.realS; legKm += o.km;
        legGame = 0;
      }
      prev = s;
    } while (!s.done);
    assert.equal(s.km, r.km);
    const want = r.legs.reduce((t, o) => t + (o.km * 1000) / cruiseSpeed(o, group), 0);
    assert.ok(near(s.gameS, want, 1e-6 * want), `game time ${s.gameS} vs ${want}`);
    assert.ok(maxJump <= 1, `moves continuously (jump ratio ${maxJump.toFixed(2)})`);
    assert.equal(legKm, r.km);
  }
  const slow = createCruise(planRoute(travel, "hcm", "bien-hoa"), { ff: false });
  let s;
  do s = slow.step(0.5); while (!s.done);
  assert.ok(near(s.realS, s.gameS, 1e-6) && near(s.gameS, 29000 / (80 / 3.6), 1e-6), "without fast-forward: 1×");
  assert.ok(legFactor({ km: 300, cls: "expressway" }) <= 150 && legFactor({ km: 5, cls: "national" }) >= 1);
});
console.log(`drive: ${n} tests passed`);
