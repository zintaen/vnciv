// The traffic of a Vietnamese rush hour on a flat test street: how fast it goes, how much of it passes and how close they stand, by how many there are.
//   node tools/rush.mjs --cross          a crossroads with lights and full arms
//   node tools/rush.mjs --town hcm [--name "Hàm Nghi"] [--hour 17.5]     a real street
//   node tools/rush.mjs [--lanes 2] [--cars 0.05] [--min 4] [--json]            a round course without a junction, from thin to jammed
// Against what was measured (all of it with nearly nothing but motorbikes):
//   most that passes: 5,600 an hour on 2.5 m, 8,300 on 3.75 m of width (WCTR Lisbon 2010, abstract 01866): about 2,200 an hour for each metre of width;
//   Hà Nội, two lanes a direction: 13,358 an hour (J. Transp. Eng. 138(6), 2012);
//   room a moving motorbike takes: 0.32 v² − 2.34 v + 12.07 m² (v m/s, R² 0.68; Hà Nội, EASTS 7, 2007), meant for free to dense flow, not for a jam;
//   smallest distance between the middles of two that follow each other: 1.5 m across, 1.74 m along (TP.HCM, Trinh and Sano 2021, abstract).
//   Jammed: no figure found. A motorbike with its mirrors is about 1.87 × 0.72 m; with 0.05 to 0.1 m round it 1.5 to 1.6 m², 0.6 of them to a square metre at the very most (our estimate).
import { fileURLToPath } from "node:url";
import { buildGraph, LANE_W, laneOffset, lanesOf, lightAt, pointAt } from "../web/js/core/graph.js";
import { boxesOverlap, createTraffic } from "../web/js/core/traffic.js";
import { VEH } from "../web/js/ext/street/mix.js";
const A = process.argv.slice(2), opt = (k, d) => { const i = A.indexOf(k); return i < 0 ? d : +A[i + 1]; };
const WHY = process.env.WHY ? {} : null, BIKES = ["scooter", "underbone", "escooter", "sport"].map((id) => VEH.findIndex((v) => v.id === id)), CARS = ["sedan", "suv", "hatch"].map((id) => VEH.findIndex((v) => v.id === id));

/** density: vehicles per m² of one direction; → what an observer counts in the last half of `min` minutes. */
export function course({ density, lanes = 2, cars = 0.05, min = 4, side = 120, seed = 1 }) {
  // (a circle of two half roads, joined where they run straight on)
  const R = side / 2, arc = (from) => Array.from({ length: 25 }, (_, i) => { const u = Math.PI * (from + i / 24); return [R * Math.cos(u), R * Math.sin(u)].map((v) => +v.toFixed(3)); }).flat(), g = buildGraph([[1, ...arc(0)], [1, ...arc(1)]]);
  for (const e of g.edges) { e.oneway = 1; e.lanes = lanes; e.lanesF = lanes; e.lanesB = 0; }
  const sim = createTraffic(g, { seed, max: 0, radius: Infinity, maxDt: 0.5 }), W = lanes * LANE_W, L = g.edges.reduce((s, e) => s + e.len, 0), N = Math.round(density * W * L); let left = N, r = seed;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let tries = 0; left > 0 && tries < N * 400; tries++) { let u = rnd() * L; const e = g.edges.find((q) => (u -= q.len) < 0) || g.edges[0], car = rnd() < cars, kind = car ? CARS[Math.floor(rnd() * 3)] : BIKES[Math.floor(rnd() * 4)], a = sim.add({ e, dir: 1, s: Math.max(1, rnd() * e.len), kind, v: 0, lane: car ? 0 : Math.floor(rnd() * lanes) }); if (!car) { a.fil = rnd() * 4 - 2; const e2 = a.e; a.off = laneOffset(a.lane) - (lanes * LANE_W) / 2 + a.fil * 0.54; const p = pointAt(e2, a.s, 1, a.off, []); [a.x, a.y, a.h] = p; } if (sim.agents.some((q) => q !== a && boxesOverlap(a, q, -0.05))) sim.drop(a.id); else left--; }
  let km = 0, n = 0, still = 0, touch = 0, ms = 0; const T0 = 1e6, gaps = [], sides = [], stops = new Map(); let dabs = 0;
  for (let k = 0; k < min * 120; k++) {
    const was = new Map(sim.agents.map((a) => [a.id, a.v])), c0 = performance.now(); sim.step(0.5, T0 + k / 2, { x: 0, y: 0 }, [], { x: 0, y: 0, r: Infinity, hour: 10 }); ms += performance.now() - c0; if (k < min * 60) continue;
    for (const a of sim.agents) { km += a.v * 0.5; n++; if (a.v < 0.1) { still++; stops.set(a.id, (stops.get(a.id) || 0) + 0.5); } else stops.set(a.id, 0); if (a.v < was.get(a.id) - 0.25) dabs++; }
    if (k % 20 === 0) for (const a of sim.agents) { let f = Infinity, l = Infinity; for (const q of sim.agents) { if (q === a || Math.abs(q.x - a.x) > 8 || Math.abs(q.y - a.y) > 8) continue; if (boxesOverlap(a, q, 0.05)) touch++; const dx = q.x - a.x, dy = q.y - a.y, u = dx * Math.cos(a.h) + dy * Math.sin(a.h), w = Math.abs(-dx * Math.sin(a.h) + dy * Math.cos(a.h)); if (u > 0 && w < (a.w + q.w) / 2) f = Math.min(f, u - (a.len + q.len) / 2); if (Math.abs(u) < (a.len + q.len) / 2 - 0.2) l = Math.min(l, w - (a.w + q.w) / 2); } if (a.group === "bike") { if (f < 8) gaps.push(f); if (l < 3) sides.push(l); } }
  }
  const mid = (l, f = 0.5) => (l.length ? +l.sort((a, b) => a - b)[Math.floor(l.length * f)].toFixed(2) : null), v = km / (n * 0.5);
  return { asked: density, density: +(sim.agents.length / (W * L)).toFixed(3), n: sim.agents.length, kmh: +(v * 3.6).toFixed(1), flow: Math.round((sim.agents.length / L) * v * 3600), perM: Math.round((sim.agents.length / L) * v * 3600 / W), still: +(still / n).toFixed(2), front: mid(gaps), front10: mid(gaps, 0.1), side: mid(sides), side10: mid(sides, 0.1), touch: touch / 2, longest: Math.max(...stops.values()), dabs: +(dabs / (n * 0.5 / 60)).toFixed(1), ms: +(ms / (min * 120)).toFixed(1) };
}

/** A crossroads with lights, queues of n vehicles for each metre of width on all four arms: how many pass the line in an hour of green for each metre of width, from the 4th second of it on (what Hà Nội's and the
 *  other studies count as the saturation flow), how wide the front of the queue stands, and what is left in a knot. */
export function crossing({ lanes = 2, cars = 0.05, n = 14, min = 6, seed = 1, straight = 0 }) {
  const L = 260, g = buildGraph([[1, -L, 0, 0, 0], [1, 0, 0, L, 0], [1, 0, -L, 0, 0], [1, 0, 0, 0, L]]), W = lanes * LANE_W; let mid = g.nodes.findIndex((q) => q.e.length === 4), r = seed;
  for (const e of g.edges) { e.lanes = e.lanesF = e.lanesB = lanes; } g.nodes[mid].light = { offset: 0, axis: new Map(g.edges.map((e) => [e.id, Math.abs(e.pts[0] - e.pts[2]) > 1 ? 0 : 1])), group: 0 };
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647, sim = createTraffic(g, { seed, max: 0, radius: Infinity, maxDt: 0.5 }), T0 = 1e6, last = new Map(), at = new Map(); let passed = 0, green = 0, knot = 0, touch = 0; const since = new Map(), wide = [];
  const fill = () => { for (const e of g.edges) { const dir = e.a === mid ? -1 : 1; if (sim.agents.filter((a) => a.e === e && a.dir === dir).length >= n * W) continue; for (let k = 0; k < 6; k++) { const car = rnd() < cars, a = sim.add({ e, dir, s: 3 + rnd() * 90, kind: car ? CARS[0] : BIKES[Math.floor(rnd() * 4)], v: 3, lane: car ? 0 : Math.floor(rnd() * lanes) }); if (!car) { a.fil = rnd() * 4 - 2; a.off = (a.lane + 0.5) * LANE_W + a.fil * 0.54; [a.x, a.y, a.h] = pointAt(e, a.s, dir, a.off, []); } if (sim.agents.some((q) => q !== a && boxesOverlap(a, q, -0.05))) sim.drop(a.id); } } };
  for (let k = 0; k < 60; k++) fill();
  for (let k = 0; k < min * 120; k++) {
    const t = T0 + k / 2; fill(); sim.step(0.5, t, { x: 0, y: 0 }, [], { x: 0, y: 0, r: Infinity, hour: 10 });
    for (const a of [...sim.agents]) if ((a.e.a === mid) === (a.dir > 0) && a.s > 120) sim.drop(a.id); // (gone)
    if (WHY && k > 240) for (const a of sim.agents) if ((a.e.a === mid) !== (a.dir > 0) && a.e.len - a.s < 17 && since.get(a.e.id) > 3 && a.v < 1) { const by = sim.agents.find((q) => q.id === a.by), w = [a.group, a.rs.length ? "leave" : a.nose ? "behind" : a.why, a.rs.length || a.nose || a.why !== "conf" ? "" : by && by.e === a.e ? `same way${by.lane === a.lane ? " and lane" : ""}` : "other way"].join(" "); WHY[w] = (WHY[w] || 0) + 1; }
    for (const e of g.edges) { const on = lightAt(g, mid, e.id, t) === "green"; if (!on) since.delete(e.id); else since.set(e.id, (since.get(e.id) || 0) + 0.5); if (k > 240 && (since.get(e.id) || 0) > 3) green += 0.5; }
    for (const a of sim.agents) { const was = last.get(a.id); if (was !== undefined && was !== a.e.id && k > 240 && since.get(was) > 3) passed++; last.set(a.id, a.e.id); at.set(a.id, a.v < 0.1 ? (at.get(a.id) || 0) + 0.5 : 0); if (Math.hypot(a.x, a.y) < 9 && at.get(a.id) > 20) knot = Math.max(knot, at.get(a.id)); }
    if (k % 20 === 0) { for (let i = 0; i < sim.agents.length; i++) for (let j = 0; j < i; j++) if (boxesOverlap(sim.agents[i], sim.agents[j], 0.05)) touch++; }
    for (const e of g.edges) if (lightAt(g, mid, e.id, t) === "red" && lightAt(g, mid, e.id, t + 0.5) !== "red") wide.push(sim.agents.filter((a) => a.e === e && a.v < 0.3 && (e.a === mid) === (a.dir < 0) && e.len - a.s < 24).length / (W * 12));
  }
  return { cross: lanes, perM: Math.round((passed / (green / 3600)) / W), queue: +(wide.reduce((a, b) => a + b, 0) / wide.length).toFixed(2), knot, touch, n: sim.agents.length };
}
/** A real street at an hour, who looks standing at its middle: what they see within 100 m on it, minute by minute. */
export async function street({ town = "hcm", name = "Hàm Nghi", hour = 17.5, min = 10 }) {
  const { readFileSync } = await import("node:fs"), { graphFor } = await import("../web/js/core/simworker.js"), { createWorldSim } = await import("../web/js/core/sim.js"), doc = JSON.parse(readFileSync(new URL(`../web/data/core/roads/${town}.json`, import.meta.url), "utf8")), g = graphFor({ doc });
  const E = g.edges.filter((e) => e.name === name); if (!E.length) throw new Error(`no ${name} in ${town}`); let s = E.reduce((a, e) => a + e.len, 0) / 2; const e0 = E.sort((a, b) => a.pts[0] - b.pts[0]).find((e) => (s -= e.len) < 0) || E[0], [x, y] = pointAt(e0, e0.len / 2, 1, 0, []), W = createWorldSim(g, { scene: town }), t0 = 1.8e9, view = { x, y, r: 675, hour, human: { x, y, r: 160 } }, rows = []; let ms = 0, dabs = 0;
  const near = () => W.sim.agents.filter((a) => a.e.name === name && Math.hypot(a.x - x, a.y - y) < 100), area = E.reduce((m, e) => { for (let u = 1; u < e.len; u += 2) { const p = pointAt(e, u, 1, 0, []); if (Math.hypot(p[0] - x, p[1] - y) < 100) m += 2 * (lanesOf(e, 1) * (e.oneway < 0 ? 0 : 1) + lanesOf(e, -1) * (e.oneway > 0 ? 0 : 1)) * LANE_W; } return m; }, 0);
  for (let k = 0; k < min * 120; k++) {
    const was = new Map(W.sim?.agents.map((a) => [a.id, a.v])), c = performance.now(); W.advance(t0 + k / 2, Infinity, [], view); W.sim.crashes(); ms = Math.max(ms * 0.99, performance.now() - c); for (const a of near()) if (was.get(a.id) - a.v > 0.25) dabs++;
    if (k % 120 === 119) { const N = near(), all = W.sim.agents, S = all.filter((a) => Math.hypot(a.x - x, a.y - y) < 150); rows.push({ min: (k + 1) / 120, here: N.length, perM2: +(N.length / area).toFixed(3), kmh: +(N.reduce((a, q) => a + q.v, 0) / (N.length || 1) * 3.6).toFixed(1), still: +(N.filter((a) => a.v < 0.1).length / (N.length || 1)).toFixed(2), within150: S.length, crowd: all.filter((a) => a.crowd).length, all: all.length, long: Math.max(...S.map((a) => a.idle)), knots: W.sim.knots, dabs, ms: Math.round(ms) }); dabs = 0; }
  }
  return { town, name, hour, m: Math.round(area / LANE_W), rows };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) if (A.includes("--town")) { const v = (k) => A[A.indexOf(k) + 1], r = await street({ town: v("--town"), ...(A.includes("--name") && { name: v("--name") }), hour: opt("--hour", 17.5), min: opt("--min", 10) }); console.log(r.town, r.name, r.hour, `${r.m} m of lane within 100 m`); for (const q of r.rows) console.log(JSON.stringify(q)); } else if (A.includes("--cross")) for (const lanes of [1, 2, 3]) console.log(JSON.stringify(crossing({ lanes, cars: opt("--cars", 0.05), min: opt("--min", 6) }))), WHY && console.log(WHY); else for (const density of [0.01, 0.03, 0.06, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5]) console.log(JSON.stringify(course({ density, lanes: opt("--lanes", 2), cars: opt("--cars", 0.05), min: opt("--min", 4) })));
