// node web/js/core/sim.test.mjs — the shared sim: same scene + same start ⇒ same agents at any frame rate; it runs on, its number may change; on the
// road, no overlaps in a lane, one-way streets kept.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeRoads, allowed } from "./roads.js";
import { buildGraph, narrowPairs } from "./graph.js";
import { createWorldSim, numberAt, populationOf, DT, MAX_AGENTS } from "./sim.js";
import { boxesOverlap, lineOf, stopLine, createTraffic, layersMeet } from "./traffic.js";
import { VEH } from "../ext/street/mix.js";
import { lightAt, pointAt } from "./graph.js";
import { project } from "./pass.js";

const D = JSON.parse(readFileSync(new URL("../../data/core/roads/hcm.json", import.meta.url)));
const g = buildGraph([], { core: decodeRoads(D, (c) => c <= 4), half: D.half_m });
assert.ok(populationOf(g) > 50 && populationOf(g) <= MAX_AGENTS);
assert.ok(D.people > 1e5); // (tools/lane_room.mjs wrote it)
for (const [people, per] of [[0, 6], [1, 2], [4e3, 4], [1e9, 6]]) assert.equal(populationOf({ people, edges: [{ len: 5000, lanesF: 1, lanesB: 1 }] }), Math.max(10, per * 10)); // a small town has fewer vehicles than a city with as many streets
{ // what lies beside a road is on it where it lies; what lies far off, on the straight line of its first piece, is not (whole queues stood for good before a thing they had passed long ago)
  let on = 0, off = 0;
  for (const e of g.edges) if (e.cum.length > 2) {
    for (const x of [-3, 3]) for (let s = 2; s < e.len - 2; s += 9) { const [X, Y] = pointAt(e, s, 1, x), p = project(e, X, Y, 0.4); assert.ok(p && Math.abs(p.s - s) < 9 /* (in a sharp bend the line is rounded) */, `edge ${e.id} at ${s}, ${x}: ${JSON.stringify(p)}`); on++; }
    const [ax, ay, bx, by] = e.pts, l = Math.hypot(bx - ax, by - ay), X = ax + ((bx - ax) / l) * (e.len + 30), Y = ay + ((by - ay) / l) * (e.len + 30); assert.equal(project(e, X, Y, 0.4), null, `edge ${e.id}: 30 m past its end`); off++;
  }
  assert.ok(on > 1000 && off > 200, `${on} and ${off} places`);
}
const T0 = 1764000000;
const key = (ws) => ws.agents.map((a) => `${a.id}:${a.x.toFixed(3)},${a.y.toFixed(3)},${a.alpha.toFixed(2)}`).join("|");

// two runs from the same start, one asked at 60 fps in slices, agree at t
const t = T0 + 4.3;
const A = createWorldSim(g, { byHour: false, scene: "hcm" }); A.advance(T0); A.advance(t);
const B = createWorldSim(g, { byHour: false, scene: "hcm" });
for (let s = T0; s < t; s += 1 / 60) while (!B.advance(s, 0.5));
B.advance(t);
assert.equal(key(A), key(B), "the frame rate changes nothing");
const full = (ws) => ws.agents.length <= ws.max && ws.agents.length >= ws.max * 0.97; // (one leaving the map is replaced soon)
assert.ok(full(A));
// another scene, another population
const C = createWorldSim(g, { byHour: false, scene: "other" }); C.advance(T0); C.advance(t);
assert.notEqual(key(A), key(C));
// interpolation stays between steps: a small time step moves agents a little, never jumps
const p0 = new Map(A.agents.map((a) => [a.id, [a.x, a.y]]));
A.advance(t + DT / 3);
for (const a of A.agents) { const p = p0.get(a.id); assert.ok(Math.hypot(a.x - p[0], a.y - p[1]) < 25 * DT, "no jump"); }
// rules on the road: right direction on one-way streets, no two agents of a lane overlapping
for (let s = t; s <= t + 30; s += DT) A.advance(s);
for (const a of A.agents) assert.ok(allowed(a.e, a.dir), "one-way kept");
const lanes = new Map();
for (const a of A.agents) { const k = `${a.e.id}:${a.dir}:${a.lane}`; (lanes.get(k) || lanes.set(k, []).get(k)).push(a); }
let close = 0;
for (const l of lanes.values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) if (boxesOverlap(l[i], l[j], 0.05)) close++; // (bodies: a filtering motorbike rides beside a car)
assert.equal(close, 0, "no overlaps in a lane");
{ // the tab slept for an hour: the vehicles go on from where they stood, by the lights of the new hour
  const p = new Map(A.agents.map((a) => [a.id, a])), before = A.agents.map((a) => [a.id, a.x, a.y]), n = A.steps; assert.ok(p.size);
  A.advance(t + 3630); const now = new Map(A.agents.map((a) => [a.id, a])); assert.ok(A.steps - n < 5);
  assert.ok(before.filter(([id, x, y]) => now.has(id) && Math.hypot(now.get(id).x - x, now.get(id).y - y) < 25).length > before.length * 0.98, "nobody jumped");
}
{ // by the hour: more at the rush, few at night, never over the cap; the clock set from 17:15 to 3:00 by hand: those in sight stay till they have driven on, the others go, nobody is taken away in sight
  assert.ok(numberAt(400, 17.25) > numberAt(400, 10) && numberAt(400, 3) < 60 && numberAt(MAX_AGENTS, 17.25) === MAX_AGENTS && numberAt(200, 7.5) < 200 * 1.6 && numberAt(400, 24) > 0);
  const W = createWorldSim(g, { scene: "hcm" }), eye = (hour) => ({ x: 0, y: 0, r: 450, hour }); let t = T0, gone = 0, born = 0, last = new Map(); W.max = 400;
  const run = (s, hour) => { for (const e = t + s; t < e; t += DT) { W.advance(t, Infinity, [], eye(hour)); const now = new Map(W.sim.agents.map((a) => [a.id, a])), near = (a) => Math.hypot(a.x, a.y) < 440 && Math.max(Math.abs(a.x), Math.abs(a.y)) < g.half - 60; if (last.size) { for (const [id, a] of last) if (!now.has(id) && near(a)) gone++; for (const [id, a] of now) if (!last.has(id) && near(a)) born++; } last = new Map([...now].map(([id, a]) => [id, { x: a.x, y: a.y }])); } return W.agents.length; };
  const rush = run(20, 17.25), night = run(180, 3); assert.ok(rush > 500 && night < rush / 2, `${rush} → ${night}`); assert.equal(gone, 0, "nobody taken away in sight"); run(120, 17.25); assert.equal(born, 0, "nobody new in sight");
}
{ // the rush where many live: up to FULL to a lane-km, those above the usual number motorbikes
  const at = (hour) => { const W = createWorldSim(g, { scene: "hcm" }); W.advance(T0, Infinity, [], { x: 0, y: 0, r: 450, hour }); const L = W.sim.agents; return [L.length, L.filter((a) => a.group !== "bike").length]; };
  const [n0, c0] = at(10), [n1, c1] = at(17.25); assert.ok(n1 > 2 * n0 && c1 / n1 < 0.8 * c0 / n0, `${n0} (${c0} no motorbikes) → ${n1} (${c1})`);
}
{ // the number falls and rises while it runs: nobody new in sight, nobody gone but over the map's edge
  const W = createWorldSim(g, { byHour: false, scene: "hcm" }), N = W.max, HALF = Math.round(N / 2); let t = T0, last = new Map(), seen = 0, lost = 0; const eye = { x: 0, y: 0, r: 450 };
  const run = (min, view) => { for (const e = t + min * 60; t < e; t += DT) { W.advance(t, Infinity, [], view); const now = new Map(W.sim.agents.map((a) => [a.id, a])); if (last.size) for (const [id, a] of now) if (!last.has(id) && Math.max(Math.abs(a.x), Math.abs(a.y)) < g.half - 60 && (!view || Math.hypot(a.x, a.y) < 440)) seen++; for (const [id, a] of last) if (!now.has(id) && a.leaving !== "map" && !(a.leaving === "knot" && Math.hypot(a.x, a.y) > 440 /* (out of a knot that nothing loosened, out of sight: traffic.js KNOT) */)) lost++; last = now; } return W.agents.length; };
  assert.ok(run(0.1, null) > N * 0.97); W.max = HALF; const low = run(4, null); W.max = N; const back = run(4, eye);
  if (process.env.SHOW) console.log(`number: ${N} → ${low} (asked ${HALF}) → ${back}, seen to appear ${seen}, lost ${lost}`);
  assert.ok(low < N * 0.9 && back > low * 1.05, `${N} → ${low} → ${back}`); assert.equal(seen, 0); assert.equal(lost, 0);
}

// invariants over simulated minutes (tools/validate_sim.mjs checks all 65 scenes the same way): no two bodies
// overlapping (> 0.15 m; other layers meet only by a shared node), nobody the wrong way, nobody over a stop line on
// red while it could have stopped comfortably (not committed on yellow, not clearing a reserved cluster), nobody
// removed from the traffic (only off the map)
for (const id of ["hcm", "hn", "dn", "can-tho"]) { // (can-tho: a move onto the next way is guarded on that way's layer, a car turning off Hùng Vương onto the Nhị Kiều bridge ended inside a motorbike on it, loop 2D)
  const R = JSON.parse(readFileSync(new URL(`../../data/core/roads/${id}.json`, import.meta.url)));
  const gg = buildGraph([], { core: decodeRoads(R, (c) => c <= 4), half: R.half_m }), ws = createWorldSim(gg, { byHour: false, scene: id }), prev = new Map();
  let overlap = 0, wrong = 0, red = 0, n = 0, removed = 0, last = new Map();
  const meets = (e, f, x, y) => layersMeet(gg, e, f, x, y);
  for (let t = T0 + DT; t < T0 + 2 * 60 - 1e-6; t += DT) {
    ws.advance(t);
    const cells = new Map(), now = new Map(ws.sim.agents.map((a) => [a.id, a]));
    for (const [k, a] of last) if (!now.has(k) && a.leaving !== "map") removed++;
    last = now;
    for (const a of ws.sim.agents) {
      if (a.alpha < 0.99) continue; // (fading in or out)
      n++;
      if (!allowed(a.e, a.dir)) wrong++;
      const node = a.dir > 0 ? a.e.b : a.e.a, rem = a.e.len - a.s, SL = stopLine(gg, node), p = prev.get(a.id);
      if (a.bad !== "early" && p && p.e === a.e && p.rem >= SL - 1e-6 && rem < SL - 1e-6 && lightAt(gg, node, a.e.id, t) === "red"
        && (p.v * p.v) / (2 * (a.group === "big" ? 2.5 : 3)) <= p.rem - SL && a.go !== node && !a.rs.some((q) => q.n === node && q.chain)) red++;
      prev.set(a.id, { e: a.e, rem, v: a.v });
      const cx = Math.floor(a.x / 15), cy = Math.floor(a.y / 15);
      for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) for (const b of cells.get(i * 65536 + j) || []) if (meets(a.e, b.e, a.x, a.y) && boxesOverlap(a, b, 0.05)) overlap++;
      const k = cx * 65536 + cy; (cells.get(k) || cells.set(k, []).get(k)).push(a);
    }
  }
  assert.ok(n > 10000, `${id}: enough samples`);
  assert.deepEqual({ overlap, wrong, red, removed }, { overlap: 0, wrong: 0, red: 0, removed: 0 }, `${id}: sim invariants`);
}

// rules at a junction, on made-up roads (traffic.js): yellow = stop if it can stop comfortably, else go (no instant
// stop on the line); give way to the right at an unsignalled crossing of equal roads (Law 36/2024/QH15 art. 22(2)); a
// car behind a slow cyclo changes lane on a two-lane road
const sedan = VEH.findIndex((k) => k.id === "sedan"), xichlo = VEH.findIndex((k) => k.id === "xichlo");
{
  const y = buildGraph([[1, -300, 0, 0, 0, 300, 0], [2, 0, -300, 0, 0, 0, 300]]);
  const ci = y.nodes.findIndex((o) => o.x === 0 && o.y === 0), ns = y.edges.find((e) => e.cls === 2 && e.pts[1] === -300), SL = stopLine(y, ci);
  let t0 = 0;
  while (lightAt(y, ci, ns.id, t0) !== "yellow" || lightAt(y, ci, ns.id, t0 - 0.05) === "yellow") t0 += 0.05; // the start of a yellow
  for (const [d0, v0, goes] of [[40, 12, false], [4, 13, true]]) {
    const sim = createTraffic(y, { seed: 1, max: 0, radius: 2000 }), A = sim.add({ e: ns, dir: 1, s: ns.len - SL - d0 - 2.25, kind: sedan, v: v0 });
    let crossed = false, maxDec = 0, v = A.v;
    for (let k = 0; k < 120; k++) {
      sim.step(0.05, t0 + k * 0.05, { x: 0, y: 0 });
      maxDec = Math.max(maxDec, (v - A.v) / 0.05); v = A.v;
      if (A.e !== ns || A.e.len - A.s < SL) crossed = true;
    }
    assert.equal(crossed, goes, `yellow ${d0} m before the line at ${v0} m/s: ${goes ? "goes" : "stops"}`);
    if (!goes) assert.ok(maxDec < 6, `stops without slamming (${maxDec.toFixed(1)} m/s²)`);
  }
}
{
  const x = buildGraph([[4, -300, 0, 0, 0, 300, 0], [4, 0, -300, 0, 0, 0, 300]]);
  const we = x.edges.find((e) => e.pts[0] === -300), so = x.edges.find((e) => e.pts[1] === -300);
  const sim = createTraffic(x, { seed: 3, max: 0, radius: 2000 });
  const A = sim.add({ e: we, dir: 1, s: we.len - 30, kind: sedan, v: 8 }), B = sim.add({ e: so, dir: 1, s: so.len - 30, kind: sedan, v: 8 }); // (B comes from A's right)
  let aFirst = null;
  for (let k = 0; k < 400 && aFirst === null; k++) { sim.step(0.05, k * 0.05, { x: 0, y: 0 }); if (A.e !== we && B.e === so) aFirst = true; if (B.e !== so && A.e === we) aFirst = false; }
  assert.equal(aFirst, false, "the one from the right goes first");
}
{
  const l = buildGraph([[1, -600, 0, 600, 0]]), e = l.edges[0];
  const sim = createTraffic(l, { seed: 4, max: 0, radius: 5000 });
  sim.add({ e, dir: 1, s: 200, kind: xichlo, v: 3, lane: 1 });
  const C = sim.add({ e, dir: 1, s: 150, kind: sedan, v: 12, lane: 1 });
  for (let k = 0; k < 400; k++) sim.step(0.05, k * 0.05, { x: 0, y: 0 });
  assert.equal(C.lane, 0, "the car changed lane, to pass on the left (Law 36/2024/QH15 art. 14)"); assert.ok(C.s > 260, "and passed the cyclo");
}
// turning left at a light (Law 36/2024/QH15 art. 15(2)–(3)): the car moves to the inner lane before the junction and
// gives way to the oncoming car going straight on, though it reached the junction first
{
  const y = buildGraph([[1, -300, 0, 0, 0, 300, 0], [2, 0, -300, 0, 0, 0, 300]]);
  const ci = y.nodes.findIndex((o) => o.x === 0 && o.y === 0), we = y.edges.find((e) => e.pts[0] === -300), ea = y.edges.find((e) => e.cls === 1 && e !== we), no = y.edges.find((e) => e.cls === 2 && e.pts[3] === 300);
  let t0 = 0;
  while (lightAt(y, ci, we.id, t0) !== "green" || lightAt(y, ci, we.id, t0 - 0.05) === "green") t0 += 0.05; // the start of a green
  const sim = createTraffic(y, { seed: 5, max: 0, radius: 2000 });
  const A = sim.add({ e: we, dir: 1, s: we.len - 110, kind: sedan, v: 9, lane: 1 }), B = sim.add({ e: ea, dir: -1, s: ea.len - 118, kind: sedan, v: 9, lane: 1 });
  A.next = { e: no, dir: 1 }; B.next = { e: we, dir: -1 }; // (A turns left, B goes straight on)
  let laneAtLine = null, aT = null, bT = null;
  for (let k = 0; k < 800 && (aT === null || bT === null); k++) {
    sim.step(0.05, t0 + k * 0.05, { x: 0, y: 0 });
    if (A.e === we && laneAtLine === null && we.len - A.s < stopLine(y, ci) + 1) laneAtLine = A.lane;
    if (aT === null && A.e === no) aT = k; if (bT === null && B.e === we) bT = k;
  }
  assert.equal(laneAtLine, 0, "in the inner lane at the line");
  assert.ok(aT !== null && bT !== null && bT < aT, `the oncoming car first (${bT} < ${aT})`);
}
// bodies on two layers meet near the node they share where either stands (loop 2D: on Đà Nẵng's Lê Duẩn a motorbike
// heading east on the ground way 8720 drove into one standing on the flyover ramp 8721, 14 m from their shared node,
// while the mover was still 16 m out: the guard judged the meeting by the mover's place only, then let it on deeper)
{
  const R = JSON.parse(readFileSync(new URL("../../data/core/roads/dn.json", import.meta.url)));
  const gg = buildGraph([], { core: decodeRoads(R, (c) => c <= 4), half: R.half_m }), sim = createTraffic(gg, { seed: 1, max: 0 });
  const bike = VEH.findIndex((k) => k.id === "scooter"), E1 = gg.edges.find((e) => e.osm === 1547093151), E0 = gg.edges.find((e) => e.osm === 1547093150 && e.b === E1.a); // (by the map's own numbers: the file's change with every build)
  assert.ok(E0 && E0.layer !== E1.layer, "the fixture: a ground way and a ramp sharing a node");
  const still = sim.add({ e: E1, dir: 1, s: 16.09, kind: bike, v: 0, lane: 0 }), mover = sim.add({ e: E0, dir: 1, s: 7.28, kind: bike, v: 9.2, lane: 0 });
  still.drv = 0; // (it waits there: no wish to move)
  let worst = 0;
  for (let k = 0; k < 24; k++) {
    sim.step(0.5, k * 0.5, { x: still.x, y: still.y });
    if (boxesOverlap(mover, still, 0.05)) worst++;
  }
  assert.equal(worst, 0, "the mover never drives into the body standing on the ramp");
}
// traffic goes round a wreck where the room beside it is free, waits for the oncoming ones first, never touches it (3D
// role-play, owner 2026-12-23); one far off, or an obstacle without `pass`, changes nothing (the 2D map sends none)
{
  const road = buildGraph([[2, -200, 0, 200, 0]]), e = road.edges[0], sedan = VEH.findIndex((k) => k.id === "sedan"), bike = VEH.findIndex((k) => k.id === "scooter");
  const run = (wreck, oncoming, kinds = [sedan, bike, sedan]) => {
    const sim = createTraffic(road, { seed: 3, max: 0, radius: Infinity }), own = kinds.map((kind, i) => sim.add({ e, dir: 1, s: 120 - i * 25, kind, v: 8, lane: 0 }));
    const them = oncoming.map((s) => sim.add({ e, dir: -1, s, kind: sedan, v: 8, lane: 0 })), r = { sim, touch: 0, meet: 0, jump: 0 };
    for (let k = 0; k < 20 * 60 && !(r.done ||= own.every((a) => a.s > 225 || a.e !== e) && 1); k++) {
      const was = own.map((a) => [a.x, a.y]);
      sim.step(0.05, k * 0.05, { x: 0, y: 0 }, wreck);
      r.t = k * 0.05;
      for (const a of sim.agents) for (const o of wreck) if (o.pass && Math.hypot(Math.max(0, Math.abs(o.x - a.x) - a.len / 2), Math.max(0, Math.abs(o.y - a.y) - a.w / 2)) < o.r - 0.06) r.touch++;
      for (const a of own) for (const b of them) if (boxesOverlap(a, b, 0.05)) r.meet++;
      own.forEach((a, i) => { if (Math.hypot(a.x - was[i][0], a.y - was[i][1]) > a.v * 0.05 + 0.1) r.jump++; });
      if (own.some((a) => Math.abs(a.x) < 2 && Math.abs(a.off - 1.625) > 1)) r.beside ??= them.every((b) => b.x < -4 || b.x > 12);
    }
    return Object.assign(r, { own });
  };
  const car = [-1.4, 0, 1.4].map((x) => ({ x, y: -1.6, v: 0, r: 0.9, pass: true })); // (in the lane of those going east, x = 0)
  for (const them of [[], [60, 90, 120]]) {
    const r = run(car, them);
    assert.ok(r.done && !r.touch && !r.meet && !r.jump && r.beside, `they pass it (${r.t} s, ${JSON.stringify([r.touch, r.meet, r.jump, r.beside])})`);
    assert.ok(r.own.every((a) => !a.dodge), "back in their lane");
  }
  const shut = run([...car, ...car.map((o) => ({ ...o, y: 1.6 }))], []);
  assert.ok(!shut.done && !shut.touch && shut.own.every((a) => a.s < 197 && a.v < 0.05), "the whole road blocked: they wait, clear of it");
  assert.ok(197.7 - Math.max(...shut.own.map((a) => a.s + a.len / 2)) > 2.5, "… and leave a length free before it");
  assert.ok(!run(car.map((o) => ({ ...o, pass: false })), []).done, "one still sliding is waited for");
  { // a person who lies at the edge of the lane, whom all could pass without steering: most slow down and keep a metre off them, the way back clear
    const past = (hurt, by) => { const sim = createTraffic(road, { seed: 3, max: 0, radius: Infinity }), o = { x: 0, y: -3.1, v: 0, r: 0.5, pass: true, hurt, by }, own = Array.from({ length: 10 }, (_, i) => sim.add({ e, dir: 1, s: 150 - i * 15, kind: bike, v: 8, lane: 0 })), v = [], off = []; for (let k = 0; k < 20 * 90; k++) { sim.step(0.05, k * 0.05, { x: 0, y: 0 }, [o]); for (const a of own) if (a.e === e && Math.abs(a.x) < 0.3 && v[a.id] === undefined) { v[a.id] = a.v; off[a.id] = Math.abs(a.y - o.y) - a.w / 2 - o.r; } } const mid = (l) => l.filter((x) => x !== undefined).sort((p, q) => p - q); return [mid(v), mid(off)]; };
    const [v0] = past(false), [v1, d1] = past(true);
    { const sim = createTraffic(road, { seed: 3, max: 0, radius: Infinity }), a = sim.add({ e, dir: 1, s: 192, kind: sedan, v: 2, lane: 0 }), o = { x: 2, y: 0.2, v: 0, r: 0.5, pass: true, hurt: true, by: a.id }; for (let k = 0; k < 600; k++) sim.step(0.05, k * 0.05, { x: 0, y: 0 }, [o]); const s = a.s; assert.ok(s < 194 && a.v < 0.01, `who struck them stays: ${s}`); for (let k = 600; k < 900; k++) sim.step(0.05, k * 0.05, { x: 0, y: 0 }, []); assert.ok(a.e !== e || a.s > s + 20, "… and drives on when they are gone"); }
    assert.equal(v1.length, 10, "all get past"); assert.ok(v1[5] < 4.2 && v1[5] < v0[5] * 0.7 && d1[5] > 0.9, `most slow down and keep off: ${v0[5].toFixed(1)} → ${v1[5].toFixed(1)} m/s, ${d1[5].toFixed(2)} m`);
  }
  const { pass, ...plain } = car[1];
  assert.ok(pass && !run([plain], []).done, "an obstacle without `pass` (the player on foot, a walker) is waited for, as ever");
  assert.ok(run([{ ...plain, deck: true }], []).done && !run([{ ...plain, deck: false }], []).done, "the player on the bridge over the street stops nobody on it; under a bridge, on this street, he does");
  const trace = (ob) => { const s = createTraffic(g, { seed: 5, max: 60, radius: 260 }); s.populate({ x: 0, y: 0 }); for (let k = 0; k < 600; k++) s.step(0.05, k * 0.05, { x: 0, y: 0 }, ob); return JSON.stringify(s.agents.map((a) => [a.id, a.x, a.y, a.h, a.v, a.off])); };
  assert.equal(trace([{ x: 9e5, y: 9e5, v: 0, r: 1, pass: true }]), trace([]), "a wreck elsewhere changes nothing");
}
// a motorbike lifted where it fell sets off from there (people first, owner 2026-12-28): in the nearest gap of its lane,
// whichever way it was thrown round, close behind one that stands, never onto what else lies in the road, and not in
// front of one that comes
{
  const road = buildGraph([[2, -200, 0, 200, 0]]), e = road.edges[0], bike = VEH.findIndex((k) => k.id === "scooter"), sedan = VEH.findIndex((k) => k.id === "sedan");
  const sim = createTraffic(road, { seed: 3, max: 0, radius: Infinity }), front = sim.add({ e, dir: 1, s: 203, kind: sedan, v: 0, lane: 0 }), me = sim.add({ e, dir: 1, s: 90, kind: bike, v: 9, lane: 0 }), id = me.id;
  const at = (ds, h = 0, ob = []) => { sim.step(1e-6, 0, { x: 0, y: 0 }, ob); return sim.rejoin({ id, kind: bike }, front.x - front.len / 2 - VEH[bike].lenM / 2 - ds, front.y, h); };
  let a = at(0.5); assert.ok(a && a !== "wait" && a.id === id && a.v === 0 && !boxesOverlap(a, front, 0.02), "half a metre behind one that stands: it is in"); assert.equal(sim.agents.filter((q) => q.id === id).length, 1, "and once");
  a = at(0.5, 2.6); assert.ok(a && a !== "wait" && Math.abs(a.h) < 0.01, "thrown round: it takes the lane's way");
  a = at(-0.8); assert.ok(a && a !== "wait" && !boxesOverlap(a, front, 0.02) && front.s - a.s < 6, "where it lies is taken: the nearest gap behind");
  const lies = [{ x: a.x - 2, y: a.y, v: 0, r: 0.5, pass: true }]; a = at(0.5, 0, lies); assert.ok(a && a !== "wait" && Math.hypot(a.x - lies[0].x, a.y - lies[0].y) > a.len / 2 + 0.5 - 0.01, "not onto another that lies there");
  const px = front.x - front.len / 2 - VEH[bike].lenM / 2 - 0.5, by = (of) => at(0.5, 0, [{ x: px + 0.4, y: front.y, v: 0, r: 0.3, pass: true, of }]), q = by("ai_999"), o = by(`ai_${id}`);
  assert.ok(q && q !== "wait" && Math.hypot(q.x - px - 0.4, q.y - front.y) > q.len / 2 + 0.29, "not into the bike that fell right beside it"); assert.ok(o && o !== "wait" && Math.abs(o.x - px) < 0.3, "its own body is in nobody's way");
  const comes = sim.add({ e, dir: 1, s: a.s - 6, kind: sedan, v: 10, lane: 0 }); comes.off = a.off; assert.equal(at(0.5), "wait", "one comes up fast behind: it waits"); assert.equal(sim.agents.filter((q) => q.id === id).length, 1, "and is still where it was");
  comes.s = 380; const wide = sim.rejoin({ id, kind: bike }, 0, 11, 1); assert.ok(wide && wide !== "wait" && wide.e === e, "thrown 11 m to the side of a wide road: it comes back to it"); assert.equal(sim.rejoin({ id, kind: bike }, 0, 40, 1), null, "not from the next street");
}
{ // nobody waits for an endless stream: out of a side road (no light) onto a main one full of motorbikes, it is let in
  const x = buildGraph([[2, -300, 0, 0, 0, 300, 0], [4, 0, -200, 0, 0]]), bike = VEH.findIndex((k) => k.id === "scooter"), we = x.edges.find((e) => e.pts[0] === -300), side = x.edges.find((e) => Array.from(e.pts).includes(-200)), ea = x.edges.find((e) => e !== we && e !== side), up = Math.hypot(...side.pts.slice(-2)) < 1 ? 1 : -1;
  const sim = createTraffic(x, { seed: 3, max: 0, radius: Infinity }), S0 = 500; let me = null, out = null;
  for (let k = 0; k < S0 + 1600 && out === null; k++) { if (k % 10 === 0) for (const lane of [0, 1]) { const q = sim.add({ e: we, dir: 1, s: 150, kind: bike, v: 9, lane }); if (q) q.next = { e: ea, dir: 1 }; } if (k === S0) { me = sim.add({ e: side, dir: up, s: up > 0 ? side.len - 25 : 25, kind: bike, v: 4, lane: 0 }); me.next = { e: ea, dir: 1 }; } sim.step(0.05, k * 0.05, { x: 0, y: 0 }); if (me && me.e !== side) out = (k - S0) / 20; }
  assert.ok(out !== null && out < 33, `out of the side road after ${out} s`);
}
{ // packed behind one that does not go on, a motorbike is walked out sideways (there is another thing in the way further on)
  const road = buildGraph([[2, -200, 0, 200, 0]]), e = road.edges[0], bike = VEH.findIndex((k) => k.id === "scooter"), sim = createTraffic(road, { seed: 3, max: 0, radius: Infinity });
  const front = sim.add({ e, dir: 1, s: 203, kind: bike, v: 0, lane: 0 }), me = sim.add({ e, dir: 1, s: 203 - front.len - 0.3, kind: bike, v: 0, lane: 0 }); me.off = front.off; me.fil = front.fil;
  for (let k = 0; k < 600; k++) { front.v = 0; sim.step(0.05, k * 0.05, { x: 0, y: 0 }, [{ x: front.x + front.len / 2 + 0.7, y: front.y, v: 0, r: 0.4 }]); assert.ok(!boxesOverlap(front, me, 0.02), "and never through it"); }
  assert.ok(me.s > front.s - 1.5, `beside it: ${me.s.toFixed(1)} of ${front.s.toFixed(1)}`);
}
{ // a turning stream follows on through its green: thirty scooters in one lane at a light in Hải Phòng, left round a corner of 125° (they went one by one, 6 of them)
  const D = JSON.parse(readFileSync(new URL("../../data/core/roads/hai-phong.json", import.meta.url))), x = buildGraph([], { core: decodeRoads(D, (c) => c <= 4), half: D.half_m }), bike = VEH.findIndex((k) => k.id === "scooter");
  const near = (e, X, Y) => Math.hypot(x.nodes[e.oneway > 0 ? e.b : e.a].x - X, x.nodes[e.oneway > 0 ? e.b : e.a].y - Y), at = (X, Y, name) => { const e = x.edges.filter((e) => e.oneway && e.name === name).sort((p, q) => near(p, X, Y) - near(q, X, Y))[0]; return { e, dir: e.oneway }; };
  const [a, b, c, o] = [at(-197, -872, "Phố Trần Hưng Đạo"), at(-199.5, -872.5, "Phố Trần Hưng Đạo"), at(-210, -881, "Phố Trần Hưng Đạo"), at(-212, -858, "Phố Hoàng Văn Thụ")], sim = createTraffic(x, { seed: 3, max: 0, radius: Infinity }), my = [];
  for (let i = 0; i < 30; i++) { const q = sim.add({ e: a.e, dir: a.dir, s: 34 - Math.floor(i / 3) * 2.2, kind: bike, v: 0, lane: 1 }); q.fil = [-1.67, 0.33, 2][i % 3]; q.next = { ...b }; q.plan = [{ ...c }, { ...o }]; my.push(q); }
  for (let k = 0; k < 1100; k++) sim.step(0.05, 1798160400 + k * 0.05, { x: -190, y: -873 });
  const over = my.filter((q) => q.e !== a.e || !sim.agents.includes(q)).length; assert.ok(over >= 10, `${over} of 30 over the line in one green`);
}
{ // a painted line far from a junction with neither light nor stop sign is no place to wait; one just behind its edge is, and any at a light
  const x = buildGraph([[2, -100, 0, 0, 0, 100, 0], [4, 0, -100, 0, 0]]), e = x.edges.find((e) => Array.from(e.pts).includes(-100) && e.pts[1] !== 0 || e.cls === 4), up = x.nodes[e.b].e.length > 1 ? 1 : -1, n = up > 0 ? e.b : e.a, sl = stopLine(x, n), key = up > 0 ? "lineF" : "lineB";
  e[key] = sl + 15; assert.equal(lineOf(x, e, up), sl, "18 m out: at the junction's edge"); e[key] = sl + 3; assert.equal(lineOf(x, e, up), sl + 3, "before a zebra crossing: there");
  const was = x.nodes[n].light; x.nodes[n].light = { group: 0 }; e[key] = sl + 15; assert.equal(lineOf(x, e, up), sl + 15, "at a light: at its line"); x.nodes[n].light = was;
}
{ // two halves of a road drawn 7.5 m apart at the joint, cut in two pieces: their lanes do not lie on each other at the joint either
  const mk = (a, b, x0, y0, x1, y1) => ({ a, b, oneway: 1, layer: 0, lanes: 3, lanesF: 3, lanesB: 0, laneW: 3, len: Math.hypot(x1 - x0, y1 - y0), pts: [x0, y0, x1, y1] });
  const E = [mk(1, 2, 0, 0, 40, 0), mk(2, 3, 40, 0, 80, 0), mk(4, 5, 80, 10.5, 40, 7.5), mk(5, 6, 40, 7.5, 0, 10.5)]; narrowPairs(E);
  assert.ok((E[1].laneW * E[1].lanes + E[2].laneW * E[2].lanes) / 2 <= 7.8, `at the joint they need ${((E[1].laneW * E[1].lanes + E[2].laneW * E[2].lanes) / 2).toFixed(1)} m of 7.5`);
}
console.log("core/sim ok");
