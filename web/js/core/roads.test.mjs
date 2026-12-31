// node web/js/core/roads.test.mjs — the core road graph (web/data/core/roads/*.json) decodes with true topology, and
// the role-play traffic on it keeps one-way roads, OSM turn restrictions and mapped lights.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeRoads, allowed, DRIVEN, forbidden, signInfo } from "./roads.js";
import { buildGraph, cutNarrow, roomsBy, laneOff, laneW, lanesOf, lightAt, narrowPairs, pointAt } from "./graph.js";
import { legalOuts, createTraffic, boxesOverlap, stopLine } from "./traffic.js";
import { VEH } from "../ext/street/mix.js";

const DIR = new URL("../../data/core/roads/", import.meta.url);
const doc = (id) => JSON.parse(readFileSync(new URL(`${id}.json`, DIR)));
const index = JSON.parse(readFileSync(new URL("index.json", DIR)));
assert.equal(Object.keys(index.scenes).length, 65);
assert.ok(index.rules.length >= 8 && index.coverage.pct_km.oneway > 0);

const D = doc("hn"), all = decodeRoads(D);
assert.equal(all.nodes.length, D.nodes.length / 2);
// every edge's ends are its nodes, every node's edges list it
for (const e of all.edges) {
  assert.equal(e.pts[0], all.nodes[e.a].x); assert.equal(e.pts.at(-1), all.nodes[e.b].y);
  assert.ok(all.nodes[e.a].e.includes(e.id) && all.nodes[e.b].e.includes(e.id));
}
const one = all.edges.filter((e) => e.oneway);
assert.ok(one.length > 200, "Hà Nội has mapped one-way streets");
assert.ok(all.edges.some((e) => e.name === "Phố Hàng Bạc" || e.name === "Hàng Bạc"), "street names");
assert.ok(all.signs.some((s) => s.code === "P.102") && all.plates.length > 100);
assert.equal(signInfo("P.127:50").value, "50"); assert.equal(signInfo("P.127:50").shape, "circle");
assert.equal(signInfo("VN:R.420").group, "mandatory");
assert.ok(all.restr.size > 50);

// the drivable graph the role-play builds
const DRIVE = (cls, fl) => cls <= 4 || (cls === 6 && fl & 256);
const core = decodeRoads(D, DRIVE), g = buildGraph([], { core, half: D.half_m });
assert.equal(g.mapped, true);
core.edges.forEach((c, i) => assert.equal(g.edges[i].osm, c.osm)); // ids line up (restrictions use them)
const sig = g.nodes.filter((n) => n.ctrl === "traffic_signals");
assert.ok(sig.length > 100 && sig.every((n) => n.light), "every mapped signal has a light");
assert.ok(["green", "yellow", "red"].includes(lightAt(g, g.nodes.indexOf(sig[0]), sig[0].e[0], 12)));

// traffic: never the wrong way on a one-way road, never through a forbidden turn (unconditional), deterministic
function run(seed) {
  const sim = createTraffic(g, { seed, max: 120, radius: 400 }), f = { x: 0, y: 0 }, trace = [];
  sim.populate(f);
  const prev = new Map();
  for (let k = 0; k < 600; k++) {
    sim.step(0.1, k * 0.1, f);
    for (const a of sim.agents) {
      assert.ok(allowed(a.e, a.dir), `agent ${a.id} wrong way on ${a.e.osm}`);
      const p = prev.get(a.id);
      if (p && p.e !== a.e) {
        const n = a.dir > 0 ? a.e.a : a.e.b;
        assert.ok(!forbidden(g.restr, p.e.id, n, a.e.id, a.group), `forbidden turn ${p.e.osm} → ${a.e.osm}`);
      }
      prev.set(a.id, { e: a.e });
    }
    if (k % 100 === 0) trace.push(sim.agents.map((a) => `${a.id}:${a.x.toFixed(2)},${a.y.toFixed(2)}`).join(";"));
  }
  // no two bodies of one lane overlapping (as sim.test.mjs: a motorbike that filtered past a car stands beside it)
  const lanes = new Map();
  for (const a of sim.agents) { const k = `${a.e.id}:${a.dir}:${a.lane}`; (lanes.get(k) || lanes.set(k, []).get(k)).push(a); }
  for (const l of lanes.values()) { l.sort((p, q) => p.s - q.s); for (let i = 1; i < l.length; i++) assert.ok(!boxesOverlap(l[i], l[i - 1], 0.05), "overlap"); }
  return trace.join("|");
}
assert.equal(run(7), run(7), "same seed ⇒ same traffic");
{ // two carriageways 5 m apart, two lanes each (13 m of lanes): narrowed to 2.5 m, the inner lanes apart; alone they stay as they are
  const way = (y, oneway) => ({ pts: [0, y, 100, y], len: 100, oneway, layer: 0, lanesF: 2, lanesB: 2 }), L = [way(0, 1), way(5, -1), way(60, 1)];
  narrowPairs(L); assert.equal(laneW(L[0]), 2.5); assert.equal(laneW(L[1]), 2.5); assert.ok(!L[2].laneW);
  assert.ok(5 + laneOff(L[0], 1, 0) + laneOff(L[1], -1, 0) >= 2.5 - 1e-9, "a lane's width between the inner lanes' middles");
  const near = [way(0, 1), way(3, -1)]; narrowPairs(near); for (const e of near) assert.ok(laneW(e) * lanesOf(e, e.oneway) <= 3 + 1e-9 && lanesOf(e, e.oneway) === 1, "no room for two narrow lanes: one");
  const other = [way(0, 1), { ...way(5, -1), layer: 1 }]; narrowPairs(other); assert.ok(!other[0].laneW, "one above the other: no matter");
  // the halves of a road part from one point: they keep their two lanes, beside the middle at the fork, on their own line where they have parted
  const V = [{ ...way(0, 1), a: 0, b: 1 }, { a: 2, b: 0, pts: [40, 8, 0, 0], len: Math.hypot(40, 8), oneway: 1, layer: 0, lanesF: 2, lanesB: 2 }]; for (const e of V) e.cum = [0, e.len]; narrowPairs(V);
  assert.ok(V.every((e) => lanesOf(e, 1) === 2 && laneW(e) >= 2.3), "two lanes each at a fork"); const p = pointAt(V[0], 0, 1, laneOff(V[0], 1, 0)); assert.ok(p[1] < -1, "the inner lane right of the middle");
  for (let s = 0; s <= 38; s += 2) { const q = pointAt(V[0], s, 1, laneOff(V[0], 1, 0)), r = pointAt(V[1], V[1].len - s, 1, laneOff(V[1], 1, 0)); assert.ok(Math.hypot(q[0] - r[0], q[1] - r[1]) >= 2.2, `inner lanes ${s} m on`); }
  assert.ok(Math.abs(pointAt(V[0], 60, 1, 0)[1]) < 1e-9, "on its own line farther on");
}
{ // a dog steps onto the lane: from v²/2b + 1.5 m on (b: 9 m/s² on a dry road, 6 in the rain; a bus or a lorry 6.5 and 5) every driver stops short of it by braking
  // alone; nearer than that nobody could, and the vehicle still ends in front of it, never through it (the contact itself is the physics engine's)
  const g = buildGraph([], { core: decodeRoads(D, DRIVEN) }), DT = 0.1, e = g.edges.find((e) => e.oneway === 1 && e.len > 250 && e.cum.length === 2 && !e.expressway) || g.edges.filter((e) => e.oneway === 1).sort((a, b) => b.len / b.cum.length - a.len / a.cum.length)[0];
  for (const id of ["scooter", "sedan", "bus", "boxtruck"]) for (const kmh of [20, 30, 40, 50]) for (const [wet, far] of [[false, true], [true, true], [false, false]]) {
    const sim = createTraffic(g, { seed: 5, max: 0, maxDt: 0.5 }), v0 = kmh / 3.6, kind = VEH.findIndex((k) => k.id === id), a = sim.add({ e, dir: 1, s: 40, kind, v: v0 }), b = (VEH[kind].cls === "big" ? [6.5, 5] : [9, 6])[+wet], M = far ? v0 * v0 / (2 * b) + 1.5 : 1;
    const p = pointAt(e, 40 + a.len / 2 + M + 0.3, 1, a.off), o = { x: p[0], y: p[1], v: 0, r: 0.3, wet };
    let v = v0, hard = 0, left = M; for (let k = 0, t = 1000; k < 100; k++) { sim.step(DT, (t += DT), { x: p[0], y: p[1] }, [o]); hard = Math.max(hard, (v - a.v) / DT); v = a.v; left = Math.min(left, 40 + a.len / 2 + M - a.s - a.len / 2); }
    const what = `${id} at ${kmh} km/h${wet ? " in the rain" : ""}, ${M.toFixed(1)} m: ${hard.toFixed(1)} m/s2, ${left.toFixed(2)} m left`;
    assert.ok(far ? hard <= b + 0.01 && left > 0.3 : left > -0.05, what); if (process.env.SHOW) console.log(what);
  }
}
{ // a street 120 m long, 3 m between its houses, between two wider ones: one strip; two cars from both ends never meet in it, two motorbikes pass
  const row = (a, b, ...p) => [a, b, 0, ...p], doc = { strings: [], nodes: [-150, 0, 0, 0, 120, 0, 270, 0, 0, 120, 120, 120], ways: [[1, 4, 0, 0, 0, 0, 30, 0, 0, 0, 0, -1, -1, -1]], edges: [row(0, 1), row(1, 2), row(2, 3), row(1, 4), row(2, 5)], room: { 1: 30 }, ctrl: [], restrictions: [], signs: [], plates: [] };
  const g = buildGraph([], { core: decodeRoads(doc) }), e = g.edges[1]; assert.ok(e.shared && !(e.flags & 128) && !g.edges[0].shared); assert.ok(laneW(g.edges[0]) * 2 <= 5.5 + 1e-9, "lanes no wider than the road");
  assert.ok(buildGraph([], { core: decodeRoads({ ...doc, room: { 1: 20 } }) }).edges[1].flags & 128, "2 m: no cars");
  const met = (id) => {
    const sim = createTraffic(g, { seed: 3, max: 0 }), kind = VEH.findIndex((k) => k.id === id), A = [[0, 1], [2, -1]].map(([k, dir]) => sim.add({ e: g.edges[k], dir, s: 100, kind, v: 5 })); let both = 0; const over = new Set();
    for (const a of A) { a.next = { e, dir: a.dir }; a.plan = [{ e: g.edges[a.dir > 0 ? 2 : 0], dir: a.dir }]; }
    for (let i = 0; i < 1200; i++) { sim.step(0.1, 1000 + i / 10, { x: 60, y: 0 }); both += A.every((a) => a.e === e); for (const a of A) if ((a.x > 125 === (a.id === A[0].id) && (a.x > 125 || a.x < -5)) || g.edges.indexOf(a.e) > 2 /* (it waited a red light's time for the strip and took a side street) */) over.add(a.id); assert.ok(!boxesOverlap(A[0], A[1], 0.1)); }
    assert.equal(over.size, 2, "both came through, or one went another way"); return both;
  };
  assert.equal(met("sedan"), 0); assert.ok(met("scooter") > 0);
  const outs = (dm, id) => legalOuts(buildGraph([], { core: decodeRoads({ ...doc, room: { 1: dm } }) }), g.edges[0], 1, id, VEH.find((k) => k.id === id).cls).includes(1); // (who may ride on into it from the west, with dm decimetres between the houses)
  assert.deepEqual([34, 30, 22, 20, 1].map((dm) => ["bus", "suv", "scooter"].map((id) => +outs(dm, id)).join("")), ["111", "011", "001", "001", "000"], "by the width of each kind; closed where nothing fits");
  { const sim = createTraffic(g, { seed: 3, max: 0 }), a = sim.add({ e, dir: 1, s: 40, kind: VEH.findIndex((k) => k.id === "bus"), v: 4 }); a.next = { e: g.edges[2], dir: 1 }; a.plan = []; for (let i = 0; i < 40; i++) { sim.step(0.1, 1000 + i / 10, { x: 60, y: 0 }); if (i > 20 && a.e === e) assert.ok(Math.abs(a.off) + a.w / 2 <= 1.5 + 0.05, `a bus keeps within the strip: ${a.off}`); } }
}
{ // one street in short pieces (bends, no junction): a column of motorbikes rides through without a stop at a piece's end, nor for one that has just gone on to the next
  const N = [0, 0, 60, 0, 78, 4, 140, 10, 156, 10, 300, 0], doc = { strings: [], nodes: N, ways: [[1, 4, 0, 0, 0, 0, 30, 0, 0, 0, 0, -1, -1, -1]], edges: [0, 1, 2, 3, 4].map((k) => [k, k + 1, 0]), ctrl: [], restrictions: [], signs: [], plates: [] };
  const g = buildGraph([], { core: decodeRoads(doc) }), sim = createTraffic(g, { seed: 5, max: 0, maxDt: 0.5 }), kind = VEH.findIndex((k) => k.id === "scooter");
  const A = [52, 42, 32, 22, 12].map((s) => { const a = sim.add({ e: g.edges[0], dir: 1, s, kind, v: 8 }); a.next = { e: g.edges[1], dir: 1 }; a.plan = [2, 3, 4].map((k) => ({ e: g.edges[k], dir: 1 })); return a; });
  let worst = 0; const v = new Map(A.map((a) => [a.id, a.v]));
  for (let i = 0; i < 45; i++) { sim.step(0.5, 1000 + i / 2, { x: 100, y: 0 }); for (const a of A) { worst = Math.max(worst, (v.get(a.id) - a.v) / 0.5); v.set(a.id, a.v); } }
  if (process.env.SHOW) console.log("column: hardest braking", worst.toFixed(1), "m/s2", A.map((a) => `${a.e.id} s${a.s.toFixed(0)} x${a.x.toFixed(0)} v${a.v.toFixed(1)} ${a.state} ${a.why}`).join(" ; ")); assert.ok(A.every((a) => a.x > 150), "all came through"); assert.ok(worst < 3.01 /* (what a rider brakes at ease: IDM.b) */, `braked at ${worst.toFixed(1)} m/s2 on an open street`);
}
{ // nobody vanishes in the middle of the town: not in a street that turns cars-only or blind farther on, nor for choosing its way anew
  const g = buildGraph([], { core: decodeRoads(doc("hue"), DRIVEN) }), sim = createTraffic(g, { seed: 3, max: 900, radius: Infinity, maxDt: 0.5 }), gone = new Set(); sim.populate({ x: 0, y: 0 }); let mid = 0;
  for (let i = 0; i < 180; i++) { const all = [...sim.agents]; sim.step(0.5, 1000 + i / 2, { x: 0, y: 0 }); for (const a of all) if (a.leaving && !gone.has(a.id)) { gone.add(a.id); mid += Math.max(Math.abs(a.x), Math.abs(a.y)) < 1400; } }
  if (process.env.SHOW) console.log("left the map", gone.size, "in the middle", mid); assert.ok(gone.size > 10); assert.equal(mid, 0, "vanished in the middle of the town");
}
{ // the longest bodies ask for the crossroads too (its middle stands farther from the line than 8 m), and one that stands in the lane beside a stopped lorry goes past it only where it fits
  const row = (a, b) => [a, b, 0], doc = { strings: [], nodes: [-200, 0, 0, 0, 200, 0, 0, 200, 0, -200], ways: [[1, 4, 0, 0, 0, 0, 30, 0, 0, 0, 0, -1, -1, -1]], edges: [row(0, 1), row(1, 2), row(3, 1), row(1, 4)], ctrl: [], restrictions: [], signs: [], plates: [] };
  const g = buildGraph([], { core: decodeRoads(doc) }), long = VEH.reduce((b, k, i) => (k.lenM > VEH[b].lenM ? i : b), 0); assert.ok(VEH[long].lenM > 12);
  const sim = createTraffic(g, { seed: 5, max: 0, maxDt: 0.5 }), a = sim.add({ e: g.edges[0], dir: 1, s: 200 - stopLine(g, 1) - VEH[long].lenM / 2 - 0.8, kind: long, v: 0 }); a.next = { e: g.edges[1], dir: 1 }; a.plan = [];
  for (let i = 0; i < 120 && a.x < 30; i++) sim.step(0.5, 1000 + i / 2, { x: 0, y: 0 });
  assert.ok(a.x >= 30, `a body ${a.len} m long never crossed: ${a.why}, at ${a.x.toFixed(1)} m`);
}
{ // houses at the kerb: the room of each street is what they leave it, along its line and round its corner; a street through a house is closed
  const way = [1, 4, 0, 0, 0, 0, 30, 0, 0, 0, 0, -1, -1, -1], doc = { strings: [], nodes: [0, 0, 60, 60, 0, 100, 60, 100, 0, 200, 60, 200], ways: [way], edges: [[0, 1, 0, 60, 0], [2, 3, 0], [4, 5, 0]], ctrl: [], restrictions: [], plates: [], signs: [] };
  const box = (x0, y0, x1, y1) => [0, 0, x0, y0, x1, y0, x1, y1, x0, y1], E = decodeRoads(doc);
  assert.deepEqual(roomsBy(E, []), { room: {}, near: {}, straight: [] });
  const { room: r, near } = roomsBy(E, [box(20, 101.5, 30, 110), box(20, 199, 30, 201), box(40, 2.4, 57.6, 20)]);
  assert.equal(r[1], 25); assert.equal(r[2], 1); assert.ok(r[0] < 40 && r[0] > 8, `the corner cut round: ${r[0]}`); // (1.5 m and 1 m off the line; nearer where the corner is cut)
  assert.deepEqual(near, {});
}
{ // one house at a long road: one vehicle at a time beside the house only, not for the whole edge; bans and signs go with their piece
  const way = [1, 1, 0, 2, 0, 0, 80, 0, 0, 0, 0, -1, -1, -1], doc = { strings: [], nodes: [0, 0, 600, 100, 600, 200], ways: [way], edges: [[0, 1, 0, 600, 0], [1, 2, 0]], ctrl: [], restrictions: [[0, 1, 1, "no_right_turn"]], plates: [], signs: [["P.102", 640, 60, 0, 0, 1], ["P.102", 20, 4, 0, 0, 1]] };
  const H = [[0, 0, 300, 2.4, 310, 2.4, 310, 12, 300, 12]], E = decodeRoads(doc), r = roomsBy(E, H), d = cutNarrow(doc, E, H, r.room), P = decodeRoads(d), g = buildGraph([], { core: decodeRoads({ ...d, ...roomsBy(P, H) }) });
  assert.ok(buildGraph([], { core: decodeRoads({ ...doc, ...r }) }).edges[0].shared, "(uncut: all 700 m)");
  assert.deepEqual(g.edges.map((e) => !!e.shared), [false, false, true, false]); assert.ok(g.edges[2].len < 30, `the strip: ${g.edges[2].len} m`);
  assert.ok(Math.abs(P.edges.reduce((s, e) => s + e.len, 0) - E.edges.reduce((s, e) => s + e.len, 0)) < 0.05); assert.equal(P.nodes.length, 5);
  assert.equal(d.edges[d.restrictions[0][0]][1], 1); assert.equal(d.restrictions[0][2], 1); assert.deepEqual(d.signs.map((q) => q[4]), [3, 0]);
  assert.equal(cutNarrow(doc, E, [], roomsBy(E, []).room), doc);
}
console.log("core/roads ok");
{ // two streets of one level side by side, too near for their lanes: narrower, then fewer; a path drawn on a big road is driven by nobody
  const mk = (off, cls, oneway, lanes) => { const w = (c, o, f, b) => [1, c, o, 0, f, b, 0, 0, 0, 0, 0, -1, -1, -1]; return buildGraph([], { core: decodeRoads({ strings: [], nodes: [0, 0, 2000, 0, 0, off, 2000, off], ways: [w(0, 1, 3, 0), w(cls, oneway, lanes, oneway ? 0 : lanes)], edges: [[0, 1, 0], [2, 3, 1]], ctrl: [], restrictions: [], plates: [], signs: [] }, DRIVEN) }).edges; };
  let [a, b] = mk(7, 3, 1, 1); assert.ok(a.lanesF === 3 && b.lanesF === 1 && a.laneW * 1.5 + b.laneW / 2 <= 7 + 0.31, "narrower");
  [a, b] = mk(3.4, 4, 0, 1); assert.ok(a.lanesF === 3 && b.room === 0.1, "the path is closed");
  [a, b] = mk(20, 4, 0, 1); assert.ok(b.room === Infinity);
}
