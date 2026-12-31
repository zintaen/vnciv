// Role-play driving (G5c): traffic agents on the road graph (roads.js). Pure, no DOM, no three.js; deterministic for a
// seed and a sequence of step() calls. Agents only ever stand on a lane of an edge (never off the road): position =
// roads.pointAt(edge, s, dir, laneOffset). Illustrative behaviour, not traffic data:
// - car following: the Intelligent Driver Model (Treiber et al. 2000) behind the next agent in the lane (or on the edge
//   the agent turns into), behind obstacles (the player's vehicle) and in front of a stop line;
// - lanes: a vehicle keeps a lateral offset `off` (m right of the centre line) that slides toward its lane's
//   (LAT m/s), so a lane change takes a second or two; cars and buses change lane on multi-lane edges when the next
//   lane ahead is clearly freer and the gaps ahead and behind there are safe (an incentive rule, MOBIL-like); motorbikes
//   stuck behind a slow car or bus filter between it and the next lane inward (off −1.55 m in their lane) and come
//   back when free. Leaders are whoever is ahead and overlaps sideways (own and next lanes), so a filtering bike and the
//   car beside it never follow each other;
// - junctions (3+ roads): a vehicle crosses its stop line (stopLine) only with a reservation of the node for its path
//   (stop line → node → the out edge's box exit), granted when the light allows, no reserved path within half the two
//   widths + 0.5 m crosses it (the same approach lane follows on), and the exit lane has room for the whole vehicle
//   past the box (never blocking the box: no gridlock inside a junction); a reservation ends when the rear leaves the
//   box. Nodes joined by an edge too short to wait on between their boxes form a cluster reserved all at once (up to 8
//   nodes; the ways on are planned then), cleared without stopping at its inner lines. Through a node a vehicle follows
//   a cubic turn path (CURVE m either side). One that waited REROUTE s at a line that is not red picks another way on.
//   Nobody is ever removed from the traffic but at the map's edge. Lights: red stops; yellow stops a vehicle that can stop comfortably before the line (v² / 2b), the others go
//   on (committed, `go`), and a committed one that can stop comfortably by red stops. Without a light the give-way rule
//   of Law 36/2024/QH15 art. 22 (consolidated text 55/VBHN-VPQH, incl. Law 118/2025/QH15, which leaves art. 22
//   unchanged): (1) the branch road gives way to the main road (OSM has no priority-road signs: the bigger class
//   stands for the main road, a stated rule), (2) else to vehicles coming from the right, (3) at a roundabout to those
//   coming from the left (already in the ring); when every conflicting approach is standing still (the right-hand rule
//   in a circle), the longest wait goes. Turning (art. 15(2)–(3)): from PREP m out a vehicle moves lane by lane toward
//   the inner lane for a left turn, the kerb lane for a right one; at a light a left-turner gives way to oncoming
//   traffic going straight on or right. No body ever moves into another (boxesOverlap at where the move ends: the last
//   guard); bodies on different layers (a bridge over a street, a ramp) meet only within 15 m of a node they share. Turns are picked at random with
//   straight-ish and bigger roads likelier, a U-turn only at a dead end;
// - in the rush hours an officer directs a jammed junction in place of its lights (police.js); sim.light(n, edge, t): what a road is told;
// - spawn / despawn: kept at `max` within `radius` of the focus (the player); new agents appear in the outer ring
//   (0.55–1 × radius) fading in over FADE s, agents past the radius fade out, then go: nothing pops;
// - kinds by the street mix (street/mix.js mixFor: sourced shares where an open source exists; bodies the catalog's, VEH
//   lenM / wM; a coach or a container truck, placed by the catalog near highways only, starts on a trunk road and keeps
//   to it where it can: VEH major), speeds by the edge's
//   limit (roads.limitOf: Circular 38/2024) × the kind's relative speed, at most its catalog top speed (VEH vmax), × a
//   driver factor 0.85–1.0.
import { pointAt, laneOff, laneW, openLane, lanesOf, LANE_W, canGo, forbidden, LIGHT, lightAt, limitOf, NARROW_V, outHeading } from "./graph.js";
import { VEH, mixFor, pick } from "../ext/street/mix.js";
import { REACH, sizeOf } from "../ext/street/fleet.js";
import { rng } from "./util.js";
import { segSeg } from "./space.js";
import { createPass, project } from "./pass.js";
import { CONVOY, createMakeWay, serviceOf, SERVICES, SHARE, URGENT } from "./priority.js";
import { createPolice } from "./police.js";
import { createChecks, EARLY, faster, offenceOf } from "./offence.js";
import { DRIVER, driverOf, goesRash, looksAway, pupilOf, warned, withChild } from "./rules/driver.js";
import { createCalls } from "./calls.js";
import { easyGap, endLaw, gapSpeed, mayEnter, mayTurn, safeGap, vnHour, WHO } from "./law.js";

const ANY = { x: 0, y: 0, r: Infinity }; // (a view that sees all)
export const FADE = 1; // s
/** The rush hour round the player (sim.rush, 0 to 1): the main roads they can see (classes 0 to 3, nearer than near: m) stay full on to `far`: out of sight as many come in as drive on, up to `thin` vehicles per m². That many still flow
 *  (tools/rush.mjs: 0.1 at 20 km/h, some 2,000 an hour for each metre of width), but a light lets half of it through: the street jams by itself, from the junctions back. from: m from the player on which they come in (among hundreds, fading in); full: what it begins with near the player (0.3 creeps); most: at once
 *  in all, the one number to turn when a picture at 17:30 costs too much (the nearest streets fill first); cars: the share of the usual mix, the others motorbikes; pace: how many come in a second after human.wait (nobody of the crowd yet: the page still builds the streets round the player), till they are all there. Ours, but for the flow. ponytail: one figure for a whole country's main roads; by counts of a street where there are any (e.busy). */
export const RUSH = { near: 120, far: 230, sight: 350, from: 100, full: 0.25, thin: 0.15, most: 240, cars: 0.15, pace: 4 };
const SIDE = 40; // m from the player at least where one of the crowd sets off in a side street
const HURRY = 8; // vehicles a step at most that come or go out of sight when the number wanted has changed much
/** m: how far from a node two ways on different layers (a ground road and a ramp up to a flyover) still carry bodies
 *  at one height: a body's clearance (2 m) over a ramp's steepest usual grade (8 %); 15 m let a motorbike on the ground
 *  way drive into one standing on the ramp 15.1 m out (loop 2D, Đà Nẵng's Lê Duẩn). */
export const LAYER_MEET_M = 25;
/** Can bodies on edges e and f meet at (x, y)? Same layer, or near a node they share (LAYER_MEET_M). */
export function layersMeet(g, e, f, x, y) {
  if ((e.layer || 0) === (f.layer || 0)) return true;
  for (const n of [e.a, e.b]) if ((n === f.a || n === f.b) && Math.hypot(g.nodes[n].x - x, g.nodes[n].y - y) < LAYER_MEET_M) return true;
  return false;
}
const TAIL_GAP = 0.5; // m: the least body gap to the out lane's tail a vehicle enters with
const SET_OFF = [0, 1.2, -1.2, 2.4, -2.4, 3.6, -3.6]; // m along its lane: where a vehicle that sets off from rest looks for a gap, the nearest first (adopt)
const MIRROR = 0.2; // m: how far a car's mirrors stand out on each side beyond its width a.w, at the height of a handlebar (9 to 22 cm on our models)
const GAP = 0.005; // m: how far each body may be entered, for rounding (0.1 let two stand 0.2 m inside each other: check 285)

const WIDE = Object.fromEntries(VEH.map((k) => [k.id, k.wM + (k.cls === "big" ? 0.8 : k.cls === "car" ? 0.6 : 0.1)])); // (m between the houses it wants; a bus, a coach or a truck 0.4 m on either side, our estimate: with 0.1 they scraped the walls at bends and turns, 8 streets of 11,705; a car 0.3 m: cars waited ten minutes at the mouth of a round of alleys 2.4 m wide in Huế until all of it was free)
const BIG = Object.fromEntries(VEH.filter((k) => k.cls === "big").map((k) => [k.id, k.wM + 0.4])); // (wider than many a lane: in the outer one its side has to stay off the houses too)
/** May this kind take (e, dir), by the law and by its width: what the houses leave (e.room, m; a street with no room at all: 0.1, tools/lane_room.mjs)? */
export const sideOff = (e, K, w = K.wM) => (K.cls === "bike" ? Math.max(laneOff(e, 1, 0), laneW(e) - w / 2 - 0.1) : Math.max(0, Math.min(laneOff(e, 1, 0), laneW(e) - w / 2))); // (a bus in the middle: its side at the strip's edge at most; a wide tricycle too)
export const may = (e, dir, id, hour) => !(e.room < WIDE[id] || (BIG[id] && !e.shared && e.room < BIG[id] + 2 * laneOff(e, dir, lanesOf(e, dir) - 1))) && winds(e, dir, id) && mayEnter(e, dir, id, hour);
/** Does a long body stay in the room of the street in its bends too? Its middle keeps to the lane, its ends swing out (a bus 0.1 to 0.7 m into houses, in lanes 4 m wide). Worked out once for each street. */
const LONG = Object.fromEntries(VEH.filter((k) => k.cls === "big").map((k) => [k.id, k]));
function winds(e, dir, id) {
  const K = LONG[id]; if (!K || !(e.room < Infinity) || e.pts.length < 5) return true;
  const M = (e.winds ||= new Map()), key = id + dir; let ok = M.get(key); if (ok !== undefined) return ok;
  const l = (K.lenM - K.wM) / 2, off = e.shared ? sideOff(e, K) : laneOff(e, dir, lanesOf(e, dir) - 1), far = e.room / 2 - K.wM / 2 + 0.15, q = [0, 0, 0], m = [0, 0, 0]; ok = true; // (0.15: of the 0.25 m the room leaves at the wall, graph.js WALL)
  for (let s = l; ok && s <= e.len - l; s += 0.5) { pointAt(e, s, dir, off, q); for (const k of [-l, l]) { const x = q[0] + k * Math.cos(q[2]), y = q[1] + k * Math.sin(q[2]); let d = Infinity; for (let u = Math.max(0, s + k - 3); u <= Math.min(e.len, s + k + 3); u += 0.5) { pointAt(e, u, dir, 0, m); d = Math.min(d, Math.hypot(x - m[0], y - m[1])); } if (d > far) ok = false; } }
  M.set(key, ok); return ok;
}
/** Do two oriented bodies {x, y, h (heading), len, w} overlap, each shrunk by tol (separating axis test)? */
export function boxesOverlap(a, b, tol = 0.05) {
  const dx = b.x - a.x, dy = b.y - a.y, R = (a.len + a.w + b.len + b.w) / 2; // (half-diagonals ≤ (len + w) / 2)
  if (dx * dx + dy * dy > R * R) return false;
  const A0 = a.len / 2 - tol, A1 = a.w / 2 - tol, B0 = b.len / 2 - tol, B1 = b.w / 2 - tol;
  const ca = Math.cos(a.h), sa = Math.sin(a.h), cb = Math.cos(b.h), sb = Math.sin(b.h);
  for (let k = 0; k < 4; k++) {
    const ux = k === 0 ? ca : k === 1 ? -sa : k === 2 ? cb : -sb, uy = k === 0 ? sa : k === 1 ? ca : k === 2 ? sb : cb;
    const ra = Math.abs(ca * ux + sa * uy) * A0 + Math.abs(-sa * ux + ca * uy) * A1, rb = Math.abs(cb * ux + sb * uy) * B0 + Math.abs(-sb * ux + cb * uy) * B1;
    if (Math.abs(dx * ux + dy * uy) > ra + rb) return false;
  }
  return true;
}
const IDM = { bike: { a: 2.5, b: 3, s0: 0.3, T: 0.8 }, car: { a: 1.8, b: 3, s0: 2, T: 1.2 }, big: { a: 1, b: 2.5, s0: 2.5, T: 1.5 } };
const CROSS = 5.2, STOP = 5, MERGE = 30, CURVE = 6; // m before the node: the stop line, at least, and at most for a sharp merge (stopLine); a turn curve's reach either side
const LAT = { bike: 1.5, car: 1, big: 0.7 }; // m/s sideways (lane changes, filtering)
const FRONT = 2.6; // m: cars and buses stop that far before the line at a red light, on a road of more lanes than one: the motorbikes gather before them (as in the cities; illustrative)
const FILE = 0.54; // m
const QUEUE = 1; // m between two that stand one behind the other, on the average: what is reckoned with where one asks for room beyond a junction (they close up to 0.3)
const ROW = 6; // SLOTs from the middle of a lane to its last place
const SLOT = 1 / 3; // of FILE (0.18 m): the steps in which a motorbike picks its place across the road (a junction's curves are worked out once for each)
/** Room a motorbike leaves beside it (m), by its speed: a hand's breadth at a stand, 0.25 from 15 km/h on (ours: between the files there never was more; no figure found for a crawl). */
/** How fast one may drive a gap m behind one at speed v2 so that it can still stop behind it with b (Gipps 1981). */
const stopsBehind = (b, dt, gap, v2) => Math.sqrt((b * dt) ** 2 + Math.max(0, v2) ** 2 + 2 * b * Math.max(0, gap - 0.1)) - b * dt;
const beside_ = (v) => Math.min(0.25, 0.05 + 0.05 * v);
const RETRY = 1; // s: a vehicle refused the junction asks again after this long
const REROUTE = 15; // s: waiting that long at a stop line for the junction, a vehicle picks another way on
const PREP = 120; // m: a vehicle picks its way on this far before the node (and its lane for a turn)
const SEEN = 11; // s: whoever has to give way sees one coming from this far, by time, or PREP (a slow one needs 8 s to cross, and a car at 70 km/h was not yet seen at 120 m; ours)
const ROUND = 1.9; // rad: a turn sharper than this is taken from the middle of the lane
const BROAD = 10; // m: the farthest before and behind the node that a turn's curve begins and ends (from an outer lane it needs more than CURVE: a right turn from 5 m beside the middle had 1 m of radius)
const TURN = 0.5; // rad: a turn sharper than this is a left (+) or right (−) turn (lanes, giving way)
const SURE = 12; // s: so far it may be out about when it gets to a light farther on (all a green or more for one 150 m on: no time ever suited)
const MOUTH = 5; // m farther back a car waits before a narrow way: one that comes out has to swing round it (two held each other for ten minutes in Huế; our estimate)
const PLEA = 20, LATE = 30; // s (LATE: so long it waits to be let into the lane for its turn where no way on suits the one it is in; then that lane goes the one way there is, as the others do)
const ASK = 8; // s refused at the line while it may go: then it asks to be let in (ours; two lanes run into one behind a light in Pasteur, and the head of the middle one stood through four greens)
const REDS = 25; // s: so long in one place, reds and all, it asks too (refused for a second or two at each green it never came to PLEA: nine minutes at a light in TP.HCM; ours)
const GRIP = { bike: [9, 6], car: [9, 6], big: [6.5, 5] }; // m/s²: the hardest braking on a dry road and in the rain (illustrative; lorries and buses take longer)
const HARD = 7; // m/s²: braking for a red light that came sooner than thought
const SHY = 3, SQUEEZE = [[0.4, 0], [0.4, 0.2], [0.4, -0.2], [0.4, 0.4], [0.4, -0.4], [0.2, 0.4], [0.2, -0.4], [0, 0.4], [0, -0.4]], GAVE = 45, KNOT = 100, UNSEEN = 220; // s (a light goes round in 60), m from the player (as far as a called vehicle comes out unseen: calls.js HIDDEN)
const JAM = 200, JAM_S = 45; // m, s: nobody is born this near to one that has stood longer than one red
const EASE = 1.2; // m/s²: how a driver slows down for a lower limit ahead
const LINK = 40; // m: a way shorter than this between two junctions is part of one: a turn is what it all adds up to
const HAIR = 2.6; // rad: a turn back this sharp or sharper is a hairpin (long bodies: 2)
const BACK = 0.05; // how likely a turn right back is beside its heading and road (illustrative)
const RING_OFF = 2.5; // how much likelier a way off a roundabout is than its heading alone makes it (illustrative: most leave by the second or third way out, few go all the way round)
const APART = 1.5; // s: between one out of a crossing and the next one there
const LOOK = 3; // s: a vehicle asks for the junction this far (by time) before its stop line (+ 8 m)
const asks = (v) => Math.max(v * LOOK, (v * v) / 3.6); // m: a fast one from where it can still stop at 1.8 m/s² (at 70 km/h it asked 58 m before the line, and braked at 4 m/s² for whoever had been let in)

/** The stop line of node n (m before it): clear of the widest crossing carriageway (its outer lane's edge + 1 m; at a
 *  signalled junction + CROSS: the crossing and the 1.5 m before it, QCVN 41 marking 7.1), at least STOP. A vehicle waiting there never reaches into a lane of the cross street. *  arm (an edge's id): m along that way until it is clear of every other: a sharp corner between two others is not its own. */
export function stopLine(g, n, arm) {
  let d = STOP;
  const E = g.nodes[n].e, hw = (e) => (e.oneway ? (lanesOf(e, e.oneway) * LANE_W) / 2 : Math.max(lanesOf(e, 1), lanesOf(e, -1)) * LANE_W);
  for (const id of E) d = Math.max(d, hw(g.edges[id]) + (g.nodes[n].light ? CROSS : 1));
  // where two roads meet at a sharp angle their carriageways part only r m out: 2 r sin(θ / 2) ≥ both half widths + 0.5
  for (let i = 0; i < E.length; i++) for (let j = i + 1; j < E.length; j++) if (arm === undefined || E[i] === arm || E[j] === arm) {
    const a = g.edges[E[i]], b = g.edges[E[j]], th = Math.abs(Math.atan2(Math.sin(outHeading(a, n) - outHeading(b, n)), Math.cos(outHeading(a, n) - outHeading(b, n))));
    d = Math.max(d, Math.min(MERGE, (hw(a) + hw(b) + 0.5) / (2 * Math.max(Math.sin(th / 2), 0.05))));
  }
  return d;
}

/** m before the end of edge e (driven dir) where its traffic stops: stopLine, or the painted line, where that is farther out. */
export const lineOf = (g, e, dir, sl = stopLine(g, dir > 0 ? e.b : e.a)) => { const l = (dir > 0 ? e.lineF : e.lineB) || 0; return l > sl && (l <= sl + FAR_LINE || g.nodes[dir > 0 ? e.b : e.a].light || endLaw(e, dir).stop) ? l : sl; };
/** m a painted line may lie behind the edge of a junction with neither light nor stop sign and still be where one gives way (a zebra crossing between). Farther back it is no place to look from: 18 m out, on Pasteur in
 *  TP.HCM, each needed a gap of ten seconds and sixteen stood there for good (our estimate). */
const FAR_LINE = 5;
const endNode = (e, dir) => (dir > 0 ? e.b : e.a);
const startNode = (e, dir) => (dir > 0 ? e.a : e.b);

/** Do one-way roads only run together at n, all into one and all its way (no light)? Nobody crosses there: whose rear is past the point itself is in nobody's way. */
export const merges = (g, n) => {
  const N = g.nodes[n]; if (N.merge !== undefined) return N.merge; const E = N.e.map((id) => g.edges[id]), out = E.filter((e) => (e.a === n) === (e.oneway > 0));
  return (N.merge = !N.light && E.length > 2 && E.every((e) => e.oneway && !(e.flags & 4)) && out.length === 1 && E.every((e) => e === out[0] || Math.cos(outHeading(e, n) - outHeading(out[0], n)) < -0.5));
};
/** The roads (edge ids) a vehicle coming on e0 (dir0) may take at its end: one-way roads, turn restrictions, the signs. */
export function legalOuts(g, e0, dir0, kind, group, hour) {
  const n = dir0 > 0 ? e0.b : e0.a, node = g.nodes[n];
  return node.e.filter((id) => { const e = g.edges[id], d = e.a === n ? 1 : -1; return (id !== e0.id || node.e.length === 1) && canGo(e, d) && !forbidden(g.restr, e0.id, n, id, group) && may(e, d, kind, hour) && mayTurn(e0, dir0, outHeading(e, n) - outHeading(e0, n) - Math.PI, kind, hour); });
}
/** Every way on past the junction e (dir) comes to, over its short links: [{path: [{e, dir}], turn (rad, + left)}]. */
export function waysOn(g, e, dir, kind, group, hour) {
  const n = dir > 0 ? e.b : e.a, inH = outHeading(e, n) + Math.PI, out = [];
  const go = (e0, d0, path, f) => { // (f: the first of its bends that is a turn)
    for (const id of legalOuts(g, e0, d0, kind, group, hour)) {
      const x = g.edges[id], m = d0 > 0 ? e0.b : e0.a, d = x.a === m ? 1 : -1, p = [...path, { e: x, dir: d }];
      const to = d > 0 ? x.b : x.a; if (x === e || to === n || path.some((q) => q.e === x || (q.dir > 0 ? q.e.b : q.e.a) === to)) continue; // (nor back to a node it has crossed: a lap)
      const u = sideOf(f) ? f : wrap(outHeading(x, m) - outHeading(e0, m) - Math.PI); if (x.len < LINK && p.length < 9) { go(x, d, p, u); continue; }
      { const z = g.nodes[d > 0 ? x.b : x.a], o = g.nodes[n]; if (x.len < LINK && Math.hypot(z.x - o.x, z.y - o.y) < LINK) continue; } // (nine links on and still in the junction: a lap, no way out of it)
      out.push({ path: p, turn: turnSum(wrap(outHeading(x, m) - inH), u) });
    }
  };
  go(e, dir, [], 0); return out;
}
/** A turn's side: 1 to the left (a U-turn too), −1 to the right, 0 on. */
export const sideOf = (tv) => (tv > TURN || tv < -2.7 ? 1 : tv < -TURN ? -1 : 0);
const wrap = (w) => Math.atan2(Math.sin(w), Math.cos(w));
/** A turn of T in all over the links of a junction, whose first bend that is a turn is f: right about by way of right turns is a turn to the right, from the kerb lane (2.6: no hairpin, sideOf). */
export const turnSum = (T, f) => (Math.abs(T) > 2 && sideOf(f) ? sideOf(f) * Math.min(Math.abs(T), 2.6) : T);
/** From lane ln of nl: a left turn from the inner lane, a right one from the kerb lane (Law 36/2024/QH15 art. 15(2)). */
export const laneFits = (ln, nl, tv) => nl < 2 || !sideOf(tv) || ln === (sideOf(tv) > 0 ? 0 : nl - 1);
/** Does lane ln of e (dir) only turn off, by the arrow painted in it (QCVN 41:2024 marking 9.3; heads.js onlyBy)? Not where a street has fewer lanes here than are drawn, nor where no lane would be left to go straight on. */
const turnsOff = (e, dir, ln) => { const q = dir > 0 ? e.onlyF : e.onlyB; return !!q && q[0] === lanesOf(e, dir) && !!(q[1] >> ln & 1); };
/** The same on edge e, where a lane may be shut (graph.js openLane): the outermost open one is then the one to turn from. */
export const fitsIn = (e, dir, ln, tv) => { if (turnsOff(e, dir, ln) && !sideOf(tv)) return false; const nl = lanesOf(e, dir), no = e.shut?.[dir]; if (!no?.length) return laneFits(ln, nl, tv); const open = []; for (let l = 0; l < nl; l++) if (!no.includes(l)) open.push(l); return laneFits(open.indexOf(ln), open.length, tv); };

/**
 * createTraffic(graph, {seed, max = 80, radius = 250, year, tourist, region (street/mix.js mixFor), maxDt = 0.1 (s: longer steps are clamped)}) → sim:
 *   sim.step(dt, t, focus {x, y}, obstacles [{x, y, v, r, wet? (it rains: longer to stop), deck? (true: on a bridge, false: under one; none where no bridge is), pass? (a wreck: gone round, pass.js)}] = []) → events [{type: "spawn"|"despawn", id}]
 *   sim.agents: [{id, kind (VEH index), group, len, e, dir, s, v, lane, alpha (0..1), x, y, h (heading rad, atan2),
 *     state "in"|"live"|"out", wait}] (x, y, h refreshed by step)
 *   sim.populate(focus): fill to `max` at once (scene start; agents still fade in); sim.add({e, dir, s, kind, v})
 *   sim.max (settable at any time: more come in, or those who leave are not replaced); sim.lights = s: the time of day runs s ahead of t (sim.js)
 */
export function createTraffic(g, { seed = 1, max = 80, radius = 250, year = null, tourist = false, region = null, maxDt = 0.1, urgent = null, id0 = 1, seam = null /* {inside(x, y), pass(a, x, y, h)}: the traffic next door (core/simworker.js seamOf) */ } = {}) {
  const r = rng(seed), cum = mixFor(year, { tourist, region }), agents = []; let rush = 0, begun = false, owed = /** @type {number | null} */ (null), mains = null, more = 0; // (more: the share of the newcomers who are motorbikes whatever the mix: the rush hour's)
  const bikes = (() => { let c = 0, p = 0; const w = Array.from(cum, (x, i) => { const s = VEH[i].cls === "bike" && !WHO[VEH[i].id]?.includes("nonmotor") ? x - p : 0; p = x; return (c += s); }); return w.map((x) => x / (c || 1)); })();
  let nextId = id0, cand = null, candAt = null, hour = null; // (hour: of the day, for the signs that name one)
  const tmp = [0, 0, 0], probe = { x: 0, y: 0, h: 0, len: 0, w: 0, e: null }, was = { x: 0, y: 0, h: 0, len: 0, w: 0 };
  let lights = 0; // (s the time of day is ahead of t: the views' clock may jump, this one's never)
  /** What node n shows to those who come on edge id at time t: the one place that says who may go (a signal today). */
  let checks = null, fined = 0, knots = 0; // (who stops offenders at the kerb: offence.js)
  let police = null; // (who directs a jammed junction: his signals come before lights and signs, Law 36/2024/QH15 art. 11(2))
  const light = (n, id, t) => police?.phase(n, id) ?? lightAt(g, n, id, t + lights), lit = (n) => !!g.nodes[n].light || !!police?.at(n);
  const cells = new Map(), usedC = [], CELL = 10; // (REACH: the largest body's half-extent bound, a container truck's)
  const cellOf = (a) => { const k = Math.floor(a.x / CELL) * 65536 + Math.floor(a.y / CELL); let l = cells.get(k); if (!l) cells.set(k, (l = [])); if (!l.length) usedC.push(l); l.push(a); a.ck = k; };
  const recell = (a) => { if (Math.floor(a.x / CELL) * 65536 + Math.floor(a.y / CELL) === a.ck) return; const l = cells.get(a.ck), i = l.indexOf(a); l[i] = l[l.length - 1]; l.pop(); cellOf(a); };
  const AL = new Map(), outOf = (n, e) => { const k = e.id * 2 + +(e.a === n); let d = AL.get(k); if (d === undefined) AL.set(k, (d = stopLine(g, n, e.id))); return d; }; // (m past n on e until it is out of the junction)
  const SLc = new Map(), SL = (n) => { let d = SLc.get(n); if (d === undefined) SLc.set(n, (d = stopLine(g, n))); return d; };
  const LN = (e, dir) => lineOf(g, e, dir, SL(endNode(e, dir))); // (m before its end where one waits on e: at the painted line, if that is farther from the junction)
  const meets = (e, f, x, y) => layersMeet(g, e, f, x, y);
  /** From which s on (by dir, in the last 60 m before the stop line; Infinity: nowhere) do another street's lanes lie in e's own? Worked out once. */
  const beside = new Map(), wide = (e) => ((lanesOf(e, 1) + lanesOf(e, -1)) * laneW(e)) / 2;
  const apart = (a, q) => Math.hypot(q.x - a.x, q.y - a.y); // (on the inside of a tight turn 4 m of road are 1 m of way: they drove into each other's reach and held each other for good)
  const besideOf = (e, dir) => {
    const k = e.id * 2 + (dir > 0 ? 1 : 0); let v = beside.get(k); if (v !== undefined) return v; v = Infinity;
    for (let s = e.laneW ? 1 : Math.max(1, e.len - 60), z = e.len - LN(e, dir); s < z; s += 3) { pointAt(e, s, dir, 0, tmp); const h = wide(e), q = g.near(tmp[0], tmp[1], h + 8, (f) => f !== e); if (q && q.d < h + wide(q.e)) { v = s; break; } }
    beside.set(k, v); return v;
  };
  const pass = createPass({ agents, LAT, CURVE, line: (a) => home(a, a.e, a.dir, a.lane) + (a.sub || 0) }); const closed = []; let wrecks = false, prio = null, obst = []; // (any in this step?)
  /** Of two that touch already (was, q): does probe go deeper in than it stood? */
  const DEPTH = [0.01, 0.02, 0.03, 0.05, 0.08, 0.12, 0.2], deeper = (q) => { const d = DEPTH.find((x) => !boxesOverlap(was, q, x)); return !!d && boxesOverlap(probe, q, d); };
  /** Would agent a's body at probe overlap another's that it does not overlap already (cells: where everyone is now,
   *  kept as they move)? → the one in the way, or null. Bodies on other layers (a bridge) count only next to a shared node. */
  function blocked(a, skip = null) { // (skip: whom it may touch, 2 cm and no more: it runs into that one)
    was.x = a.x; was.y = a.y; was.h = a.h; was.len = probe.len = a.len; was.w = probe.w = a.w;
    const pe = probe.e || a.e; // (a move onto the next way meets on that way's layer: a car turning onto a bridge from the road)
    if (wrecks && pass.hit(probe, was)) return a;
    const rr = (a.len + a.w) / 2 + REACH;
    for (let i = Math.floor((probe.x - rr) / CELL), i1 = Math.floor((probe.x + rr) / CELL); i <= i1; i++) for (let j = Math.floor((probe.y - rr) / CELL), j1 = Math.floor((probe.y + rr) / CELL); j <= j1; j++) {
      const l = cells.get(i * 65536 + j);
      // (bodies on other layers meet near a node they share: where either of the two stands there; and one already touching
      // is let on only if they met where it stood: loop 2D, dn, a motorbike coming off Lê Duẩn's flyover ramp drove into
      // one standing on it, the overlap begun where only the mover was farther than 15 m from the shared node)
      if (l) for (const q of l) if (q !== a && (q !== skip || boxesOverlap(probe, q, 0.02)) && (meets(q.e, pe, probe.x, probe.y) || meets(q.e, pe, q.x, q.y)) && boxesOverlap(probe, q, GAP) && !(boxesOverlap(was, q, GAP) && !deeper(q) /* (it may part from it, not go from a touch into it: a bus stepping back, 6 cm into a motorbike) */ && (meets(q.e, a.e, was.x, was.y) || meets(q.e, a.e, q.x, q.y)))) return q;
    }
    // without a reservation: never into a path reserved through a junction (but its own approach or exit lane's)
    if (!a.rs.length && resList.length) {
      const cx = Math.floor(probe.x / RC), cy = Math.floor(probe.y / RC), m = a.len / 2 + a.w / 2 + 1.5; // (m: past a path's bounding box no body reaches it)
      for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) {
        const l = resGrid.get(i * 65536 + j);
        if (l && !(a.rash > now)) for (const q of l) if (q.a !== a && !(q.a.idle > 8) /* (it stands and cannot go on: its body is what counts) */ && q.ik !== a.lk && q.k !== a.lk && !(q.out === a.e && a.s > a.len / 2) /* (it is through and rides on ahead of that one on the road both take, in the lane beside: one waited there for the other's way to be free, the other for its body to go, and 75 behind them for three minutes) */ && now - q.since > a.v / 3 /* (leave given so short a time ago that it could not stop for it at ease: it drives on, the other sees its body) */ && probe.x > q.x0 - m && probe.x < q.x1 + m && probe.y > q.y0 - m && probe.y < q.y1 + m && (meets(q.e, pe, probe.x, probe.y) || meets(q.out, pe, probe.x, probe.y)) /* (not from a bridge over it or a tunnel under it) */) { const d1 = pathGap(probe, a.w, q); if (d1 < 0 && pathGap(was, a.w, q) >= 0) return q.a; }
      }
    }
    return null;
  }
  /** Would a, sliding from off to a.off in this step while it drives on, meet another on its way there, between the step's two ends? (Bodies clear at both ends: one stood aside behind another that was just passing, and was drawn 0.4 m inside it.) */
  function cuts(a, off, dt, t) {
    const s0 = a.s, rr = (a.len + a.w) / 2 + REACH + 6, L = [];
    for (let i = Math.floor((a.x - rr) / CELL), i1 = Math.floor((a.x + rr) / CELL); i <= i1; i++) for (let j = Math.floor((a.y - rr) / CELL), j1 = Math.floor((a.y + rr) / CELL); j <= j1; j++) for (const q of cells.get(i * 65536 + j) || []) if (q !== a && q.e === a.e && q.dir === a.dir && Math.hypot(q.x - a.x, q.y - a.y) < (a.len + q.len) / 2 + (a.v + q.v) * dt + 1) L.push(q);
    if (!L.length) return false; probe.len = a.len; probe.w = a.w;
    for (const f of [0.25, 0.5, 0.75, 0.9]) {
      posAt(a, a.e, a.dir, Math.min(a.e.len, s0 + a.v * dt * f), off + (a.off - off) * f, tmp); probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2];
      for (const q of L) {
        const m = q.moved === t && q.px !== undefined, D = m ? 0 : q.v * dt * f; // (it has moved in this step already: from px, py)
        was.h = q.h; was.len = q.len + (q.v > 0.1 ? 0.5 : 0) /* (it may speed up or slow down) */; was.w = q.w; was.x = m ? q.px + (q.x - q.px) * f : q.x + Math.cos(q.h) * D; was.y = m ? q.py + (q.y - q.py) * f : q.y + Math.sin(q.h) * D;
        if (boxesOverlap(probe, was, GAP)) return true;
      }
    }
    return false;
  }
  /** How fast each may be moved on by a page that waits for the next step (core/simclient.js, up to s seconds): a.on = its speed, or 0 where its body would then be in another's, wherever that one is by then. */
  function glide(s) {
    const at = (q, x, y) => ((was.x = x), (was.y = y), (was.h = q.h), (was.len = q.len), (was.w = q.w), boxesOverlap(probe, was, GAP));
    for (const a of agents) {
      a.on = a.v; if (a.v < 0.1 || a.state === "out") continue;
      const D = a.v * s, cx = Math.cos(a.h), cy = Math.sin(a.h), rr = (a.len + a.w) / 2 + REACH + 5; let free = true; probe.h = a.h; probe.len = a.len + D; probe.w = a.w; probe.x = a.x + cx * D / 2; probe.y = a.y + cy * D / 2; // (the ground it covers)
      for (let i = Math.floor((probe.x - rr) / CELL), i1 = Math.floor((probe.x + rr) / CELL); free && i <= i1; i++) for (let j = Math.floor((probe.y - rr) / CELL), j1 = Math.floor((probe.y + rr) / CELL); free && j <= j1; j++) for (const q of cells.get(i * 65536 + j) || []) {
        if (q === a || q.state === "out" || Math.hypot(q.x - probe.x, q.y - probe.y) > (probe.len + a.w + q.len + q.w) / 2 + q.v * s || !(meets(q.e, a.e, probe.x, probe.y) || meets(q.e, a.e, q.x, q.y))) continue;
        if (at(q, q.x, q.y) || (q.v > 0.1 && at(q, q.x + Math.cos(q.h) * q.v * s, q.y + Math.sin(q.h) * q.v * s))) { free = false; break; }
      }
      if (!free) a.on = 0;
    }
  }
  /** Does somebody of another street stand where a's body would be at probe? (The look ahead asks at every step for each metre: only what stands, and no junction's path.) */
  function standing(a, same) {
    const rr = (a.len + a.w) / 2 + REACH; probe.len = a.len; probe.w = a.w;
    for (let i = Math.floor((probe.x - rr) / CELL), i1 = Math.floor((probe.x + rr) / CELL); i <= i1; i++) for (let j = Math.floor((probe.y - rr) / CELL), j1 = Math.floor((probe.y + rr) / CELL); j <= j1; j++) {
      const l = cells.get(i * 65536 + j);
      if (l) for (const q of l) if (q.v < 1.5 && (q.e !== a.e || (same && q.s > a.s)) && q !== a && q.stuckOn !== a && !follows(q, a) /* (nor one behind it that waits for it to go on) */ && boxesOverlap(probe, q, GAP) && (meets(q.e, a.e, probe.x, probe.y) || meets(q.e, a.e, q.x, q.y))) return q;
    }
    return null;
  }
  /** probe = a's body f m on along its way; → the road it is on there (null: past what it knows). */
  function there(a, f) {
    const s = a.s + f, nx = a.next, on = s < a.e.len; if (on) posAt(a, a.e, a.dir, s, a.off, tmp); else if (nx?.e && s - a.e.len < nx.e.len) posAt(a, nx.e, nx.dir, s - a.e.len, home(a, nx.e, nx.dir, outLane(a, nx)), tmp); else return null;
    probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2]; probe.len = a.len; probe.w = a.w; return on ? a.e : nx.e;
  }
  /** Who, as both drive now, would be in motorbike a's way in T s and is ahead of it? (It sees that and eases off, instead of braking when the bodies are about to touch.) */
  function soon(a, T) {
    const e = there(a, a.v * T); if (!e) return null; const rr = 14, c = Math.cos(a.h), n = Math.sin(a.h);
    for (let i = Math.floor((probe.x - rr) / CELL), i1 = Math.floor((probe.x + rr) / CELL); i <= i1; i++) for (let j = Math.floor((probe.y - rr) / CELL), j1 = Math.floor((probe.y + rr) / CELL); j <= j1; j++) for (const q of cells.get(i * 65536 + j) || []) {
      if (q === a || (q.x - a.x) * c + (q.y - a.y) * n < 0.3) continue; const D = q.v * (T - (q.moved === now ? 0.5 : 0));
      was.x = q.x + Math.cos(q.h) * D; was.y = q.y + Math.sin(q.h) * D; was.h = q.h; was.len = q.len; was.w = q.w; if (boxesOverlap(probe, was, 0.05) && (meets(q.e, e, probe.x, probe.y) || meets(q.e, e, q.x, q.y))) return q;
    }
    return null;
  }
  /** Would a, f m on, be in a way through a junction that another has leave for (as blocked asks at the end of a step)? */
  function crossed(a, f) {
    const e = there(a, f); if (!e) return false; const x = probe.x, y = probe.y, m = (a.len + a.w) / 2 + 1.5, cx = Math.floor(x / RC), cy = Math.floor(y / RC);
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) for (const q of resGrid.get(i * 65536 + j) || []) if (q.a !== a && q.a.idle < 8 && q.ik !== a.lk && q.k !== a.lk && !(q.out === a.e && a.s > a.len / 2) && now - q.since > a.v / 3 && x > q.x0 - m && x < q.x1 + m && y > q.y0 - m && y < q.y1 + m && (meets(q.e, e, x, y) || meets(q.out, e, x, y)) && pathGap(probe, a.w, q) < 0 && pathGap(a, a.w, q) >= 0) return true;
    return false;
  }
  /** Clearance (m, < 0: inside) of body b (x, y, h, len) of width w from reservation q's path (half widths + 0.2 m). */
  function pathGap(b, w, q) {
    const P = q.P, hl = Math.max(0, (b.len - w) / 2), ux = Math.cos(b.h) * hl, uy = Math.sin(b.h) * hl;
    let d = Infinity;
    for (let i = 0; i < 12; i += 2) { const x = segSeg(b.x - ux, b.y - uy, b.x + ux, b.y + uy, P[i], P[i + 1], P[i + 2], P[i + 3]); if (x < d) d = x; }
    return d - ((w + q.a.w) / 2 + 0.2);
  }
  const lanes = new Map(), appr = new Map(), used = []; // (per step)
  const res = new Map(), resList = [], resGrid = new Map(), RC = 30; // node → [reservation {a, P (path), k (exit lane key), ik (approach lane key)}] (kept across steps); all of them; by 30 m cells (per step)
  const put = (m, k, a) => { let l = m.get(k); if (!l) m.set(k, (l = [])); if (!l.length) used.push(l); l.push(a); };
  const lk = (e, dir, lane) => e.id * 32 + (dir > 0 ? 16 : 0) + lane, byS = (p, q) => p.s - q.s;
  const box = g.edges.map((e) => { // [x0, y0, x1, y1]
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < e.pts.length; i += 2) { b[0] = Math.min(b[0], e.pts[i]); b[1] = Math.min(b[1], e.pts[i + 1]); b[2] = Math.max(b[2], e.pts[i]); b[3] = Math.max(b[3], e.pts[i + 1]); }
    return b;
  });
  /** The lane of nx one comes into from lane `lane`: the same one, or the one it chose (nx.ln) for its turn soon after. */
  const laneOnto = (nx, lane) => openLane(nx.e, nx.dir, nx.ln ?? lane);
  const outLane = (a, nx) => laneOnto(nx, a.lane);

  // --- strips too narrow for two ways (graph.js shared): who cannot pass waits before it until the whole strip on its way is free (Law 36/2024/QH15 art. 13: keep right, give way where the road is narrow) ---
  const TWO = VEH.find((k) => k.id === "scooter"), claims = new Map(), turns = new Map(); // (TWO: the widest of the motorbikes people ride; claims: edge id → [[a, dir]]; turns: edge id → who has waited longest for it)
  /** Where a (its kind) keeps in its lane: in the middle; in a strip for both ways as far to the side as it fits. */
  const home = (a, e, dir, lane) => (e.shared ? sideOff(e, VEH[a.kind], a.w) : laneOff(e, dir, lane) + (a.fil ? fileOff(e, a.fil) : 0));
  /** Motorbikes ride in two files in a lane, as in life, left and right of its middle (a.fil −1 | 1; 0: takes the lane alone): so far from it that both keep within a car's width (what a car clears, they clear); 0: the lane is too narrow for two. */
  const fileOff = (e, fil = 1) => { if (e.shared || laneW(e) < 2.4) return 0; const m = laneW(e) / 2 - 0.46; return Math.max(-m, Math.min(m, fil * FILE)); };
  /** Do a and q ride one behind the other in a lane of e (not in its two files)? Who is there already: by where it rides (out of a turn it comes in the middle). */
  const inFile = (a, q, e, more = 0.1) => !a.fil || !q.fil || !fileOff(e) || (q.e === e ? Math.abs(q.off - laneOff(e, q.dir, q.lane) - fileOff(e, a.fil)) < q.w + more : Math.abs(a.fil - q.fil) * FILE < (a.w + q.w) / 2 + more);
  /** In a's file, or on its way over into it: that room is taken (Đà Nẵng: one was let in where somebody had just begun to move over, and stood with its tail in the junction). */
  const inOr = (a, q, e) => inFile(a, q, e) || a.fil === q.fil;
  /** Does the way from e on to f turn back? Motorbikes take that from the middle of their lane, one behind the other (side by side, the inner one had no way round); any other turn each from its own place to the same place beyond. */
  const turnsC = new Map(), bends = (e, dir, f, fd, by = 0) => {
    const k = (e.id * 2 + +(dir > 0)) * 2097152 + f.id * 2 + +(fd > 0); let v = turnsC.get(k);
    if (!v) { // [the turn (rad), whether it is taken from the middle]
      pointAt(e, e.len, dir, 0, mid); const h = mid[2]; pointAt(f, 0, fd, 0, mid); const u = Math.atan2(Math.sin(mid[2] - h), Math.cos(mid[2] - h)), far = (x, d) => (u > 0 ? -laneOff(x, d, 0) : laneOff(x, d, lanesOf(x, d) - 1)) + laneW(x) / 2 - 0.46;
      turnsC.set(k, (v = [Math.abs(u), Math.abs(u) > ROUND || (Math.abs(u) > 0.3 && Math.min(BROAD, e.len / 2, f.len / 2) < (Math.max(far(e, dir), far(f, fd)) + 1) * Math.tan(Math.abs(u) / 2))])); // (or between two pieces so short that on the inside it would be tighter than 1 m, which no motorbike can ride: five held each other so for good in Hà Nội)
    }
    return by ? v[0] > by : v[1];
  };
  /** Does it go straight on through what lies ahead within 40 m (a junction drawn in several pieces turns further in)? */
  const straight = (a) => { let e = a.e, dir = a.dir, x = a.next; for (let k = -1, d = 0; x?.e && d < 40; x = a.plan?.[++k]) { if (bends(e, dir, x.e, x.dir)) return false; d += x.e.len; e = x.e; dir = x.dir; } return true; };
  const mid = [0, 0, 0], homeAt = (a, e, dir, lane, turn) => (turn && !e.shared ? laneOff(e, dir, lane) : home(a, e, dir, lane));
  /** Do the ways of two in one lane meet ahead? (Two motorbikes, each in its file, go straight on side by side.) */
  const meet = (a, q) => {
    if (!a.next?.e) return true; if (q.next?.e && q.next.e !== a.next.e && a.fil && q.fil) { const u = turnIn(a.e, a.dir, a.next), v = turnIn(q.e, q.dir, q.next); if (Math.abs(u - v) > 0.3 && Math.abs(a.off - q.off) > (a.w + q.w) / 2) return (u > v) !== (a.off < q.off); } // (each to its own side: the one further left turns further left)
    return !straight(a) || !straight(q) || q.next?.e !== a.next.e || inFile(a, q, a.e) || inFile(a, q, a.next.e);
  };
  const passes = (e, K, Q) => sideOff(e, K) + sideOff(e, Q) - (K.wM + Q.wM) / 2 >= 0.2;
  /** How much likelier a street is taken that only those who live there use (our estimate): one where two motorbikes do not pass (as any other lane, 260 m of 1.6 m in Hà Nội had a queue of ten at either end), and one
   *  that leads nowhere but into such a one or back (a blind street of 120 m in Cần Thơ: thirty stood in it for half an hour, each to turn round at its end). */
  let homes = null; const quiet = (e) => {
    if (!homes) { // (without the narrow ones: whatever hangs on by one end alone, from the ends in)
      homes = new Set(g.edges.filter((e) => e.shared && !passes(e, TWO, TWO)).map((e) => e.id));
      const left = (n) => (g.mapped && atEdge(g.nodes[n]) ? [] : g.nodes[n].e.filter((id) => !homes.has(id))), Q = g.nodes.map((_, n) => n);
      for (let n; (n = Q.pop()) !== undefined; ) { const l = left(n); if (l.length === 1) { const e = g.edges[l[0]]; homes.add(e.id); Q.push(e.a === n ? e.b : e.a); } }
    }
    return homes.has(e.id) ? 0.1 : 1;
  };
  /** Can K wait on the strip e and let everybody by? A motorbike where two pass: a car is only where a motorbike passes it (shut). */
  const aside = (e, K) => e.shared && K.wM <= TWO.wM && passes(e, K, TWO);
  /** The strips on a's way from its next turn on, up to the first road two can pass on (or strip, for a motorbike: with a kilometre of alleys taken at once each held what the other wanted, ten minutes in Đà Nẵng), with room to wait there. */
  function stripsOf(a, ch) {
    const /** @type {any} */ out = [], K = VEH[a.kind]; let nx = a.next, lane = a.lane, from = a;
    for (let k = 0; k < 30 && nx?.e && (k < ch.length - 1 || (nx.e.shared && (k < ch.length || !aside(from.e, K))) || noStand(a, startNode(nx.e, nx.dir), nx, undefined, from)); k++) { if (nx.e.shared) out.push(nx); from = nx; lane = laneOnto(nx, lane); nx = planAt(a, k, nx, lane); }
    out.past = nx; return out;
  }
  /** All strips that hang together with the strip e: one narrow street in its pieces. */
  const runs = new Map(), runOf = (e) => { let R = runs.get(e.id); if (R) return R; R = new Set([e.id]); for (const id of R) for (const n of [g.edges[id].a, g.edges[id].b]) for (const q of g.nodes[n].e) if (g.edges[q].shared) R.add(q); for (const id of R) runs.set(id, R); return R; };
  /** Is somebody on the strip e, or on its way through it, against dir, whom a (null: one not born yet) of kind K cannot pass? */
  const metIn = (a, K, e, dir) => (a ? lanes.get(lk(e, -dir, 0)) || [] : agents.filter((q) => q.e === e && q.dir !== dir)).some((q) => q !== a && !passes(e, K, VEH[q.kind])) || (claims.get(e.id) || []).some(([q, d]) => q !== a && d !== dir && !passes(e, K, VEH[q.kind]) && q.claims?.find(([id]) => id === e.id)?.[1] !== dir /* (one that goes in and out of a blind lane comes a's way first) */);
  /** Does the one of turns' entry w still wait for the strip e where it asked for it? (Not only while it asks: at a red light it does not, and those from the other end filled the alley again at every red.) */
  const waits = (w, e, t) => !!w && t - w[3] < 90 && w[0].e === w[4] && w[0].state !== "out" && (w[0].next?.e === e || !!w[0].plan?.some((q) => q?.e === e));
  /** Is there room to come out of the last of the strips S (where two do not pass), behind those who stand there and those already on their way? (Without it a queue stood in the alley itself, and three such queues held each other for good.) */
  function wayOut(a, S) {
    const z = S.at(-1), K = VEH[a.kind], x = S.past; if (!x?.e || x.e.shared || passes(z.e, K, TWO)) return true;
    const mine = ([q, d]) => q === a && d === z.dir, C = claims.get(z.e.id) || []; if (C.some(mine)) return true;
    const tail = (lanes.get(lk(x.e, x.dir, 0)) || []).find((q) => q.v < 0.5 && q.idle > 2), on = C.filter(([q, d]) => d === z.dir && !(q.lk === a.lk && q.s < a.s) /* (one behind it in its own lane comes out after it: each waited for the other) */); if (!tail && !on.length) return true;
    return (tail ? tail.s - tail.len / 2 : x.e.len - SL(endNode(x.e, x.dir))) - SL(startNode(x.e, x.dir)) - on.reduce((m, [q]) => m + q.len + IDM[q.group].s0, 0) / (fileOff(x.e) ? 2 : 1) >= a.len + 1;
  }
  function stripsFree(a, S, t) {
    const K = VEH[a.kind], since = a.narE === a.e && t - a.narT < 90 ? a.narS : t; a.narT = t; a.narS = since; a.narE = a.e;
    for (const { e, dir } of S) {
      const w = turns.get(e.id), met = metIn(a, K, e, dir);
      const late = w && (!a.e.shared || aside(a.e, K)) && !a.claims?.some(([id, d]) => id === e.id && d === dir) /* (it is a's already: each would wait for the other) */ && w[0] !== a && w[1] !== dir && w[2] < since && waits(w, e, t) && t - w[2] > PLEA && !passes(e, K, VEH[w[0].kind]) && !(claims.get(e.id) || []).some(([q, d]) => d === dir && q !== a && q.e === a.e && q.dir === a.dir && q.s < a.s) /* (one behind it has the strip already: that one cannot come out before a, nor the other in) */; // (somebody has waited long at the other end: it is their turn; not over one who is in there already, who has to come out first)
      if (met || late) { if (met) for (const o of S) { const u = turns.get(o.e.id); if (!waits(u, o.e, t) || u[0] === a || u[2] > since) turns.set(o.e.id, [a, o.dir, since, t, a.e]); } /* (on every strip it needs, the one who waits longest first) */ return false; }
    }
    return wayOut(a, S);
  }
  const claim = (a, S) => { if (!a.claims) a.cfrom = a.e; for (const { e, dir } of S) { const l = claims.get(e.id) || []; if (!l.some(([q, d]) => q === a && d === dir)) { l.push([a, dir]); claims.set(e.id, l); (a.claims ||= []).push([e.id, dir]); } /* (a blind lane: in and out again) */ } };
  /** Drops a's claims but those on its road and, once it has leave or has left the road it made them on, on its way (all: every one). */
  const unclaim = (a, all) => {
    const goes = (q, id, dir) => q?.e?.id === id && q.dir === dir;
    a.claims = a.claims.filter(([id, dir]) => {
      if (!all && (goes(a, id, dir) || ((a.rs.length || a.e !== a.cfrom) && (goes(a.next, id, dir) || a.plan?.some((q) => goes(q, id, dir)))))) return true;
      const l = claims.get(id).filter(([q, d]) => q !== a || d !== dir); if (l.length) claims.set(id, l); else claims.delete(id); return false;
    });
    if (!a.claims.length) a.claims = null;
  };

  const BUSY = [4, 3, 2, 1.5, 1]; // (by class)
  const jams = new Map(); let now = 0; // (way → when it was last seen standing full: somebody stood there longer than one red, or the queue reached back to its beginning)
  /** How much likelier a way is taken, by what one sees of it: into a standing queue goes only who has to (else more kept coming than ever got out, and it stood for good). */
  const flows = (e, dir) => (now - (jams.get(e.id * 2 + +(dir > 0)) ?? -Infinity) < 15 ? 0.05 : 1);
  function candidates(f) { // edges near the focus, weighted by length × lanes × class (bigger roads busier)
    if (candAt && Math.hypot(candAt.x - f.x, candAt.y - f.y) < 50) return cand;
    candAt = { x: f.x, y: f.y };
    const R = radius + 50, w = [], list = [];
    let tot = 0;
    for (const e of g.edges) {
      const b = box[e.id];
      if (b[0] > f.x + R || b[2] < f.x - R || b[1] > f.y + R || b[3] < f.y - R) continue;
      tot += e.len * e.lanes * BUSY[e.cls] * (e.busy || 1); // (busy: a street seen fuller than its class, ext/game/measured/frame.js)
      list.push(e); w.push(tot);
    }
    cand = { list, w, tot };
    return cand;
  }
  /** The file a new one rides in: motorbikes left or right by their number, bicycles at the kerb, everything wider alone. */
  const fileOf = (kind, id) => (VEH[kind].cls !== "bike" || VEH[kind].wM > 0.8 ? 0 : WHO[VEH[kind].id]?.includes("nonmotor") || id & 1 ? 1 : -1);
  /** … as big as its model is (street/fleet.js), for whichever service it drives. */
  const serve = (a, svc) => { a.svc = svc; [a.len, a.w] = sizeOf(VEH[a.kind].id, a.id, svc); };
  function make(kind, e, dir, s, v, lane, alpha, drv) {
    const group = VEH[kind].cls, fil = fileOf(kind, nextId), [len, w] = sizeOf(VEH[kind].id, nextId), off = home({ kind, fil, w }, e, dir, lane);
    pointAt(e, s, dir, off, tmp);
    return { id: nextId, bad: offenceOf(nextId++, seed, hour ?? 12, group === "bike" && !WHO[VEH[kind].id]?.includes("nonmotor")), pull: null, kind, group, len, w, e, dir, s, v, lane, off, fil, sub: 0, alpha, x: tmp[0], y: tmp[1], h: tmp[2],
      state: alpha < 1 ? "in" : "live", wait: 0, drv, next: null, rs: [], plan: null, go: null, lcT: 0, rnd: rng(seed * 7919 + nextId - id0 + 1),
      // (every field it can get, from the start: added later, in another order for each vehicle, they make all vehicles slow to read)
      crowd: false, keeps: 1, react: 0.5, ...driverOf(nextId - 1, 0), away: -1, rash: -1, crash: null, crashV: 0, eases: null, lk: undefined, li: undefined, ck: undefined, idle: 0, kx: NaN, ky: NaN, kt: 0, kept: 0, refN: null, refP: null, wantK: undefined, stuckOn: null, behind: null, hold: 0, gave: null, fullT: -99, fullE: null, narE: null, narT: -99, narS: 0, cfrom: null, slip: 0, nose: false, ask: null, askT: -99, etaL: undefined, cv: undefined, cvN: undefined, cvFrom: undefined, cvOut: undefined, tryAt: undefined, halt: undefined, halted: undefined, long: undefined, lateT: undefined, from: undefined, ease: undefined,
      over: undefined, dodge: undefined, claims: undefined, held: undefined, packed: undefined, look: undefined, why: undefined, by: undefined, leaving: undefined, svc: undefined, urgent: undefined, lead: undefined, trail: undefined, led: undefined, call: undefined, px: undefined, py: undefined, ph: undefined, upTo: undefined };
  }
  /** The ways in over the map's edge: [edge, dir], bigger roads busier (each lane alike, an alley sent in as many as a trunk road's lane). */
  let man = null, bumped = false; const rashes = [], hits = [], struckAt = []; // (rules/driver.js: whom the drivers round make mistakes for {x, y, r}; who went out of turn; the crashes not told yet)
  let rim = null; const rimOf = () => (rim ||= g.mapped ? g.edges.flatMap((e) => (e.oneway ? [e.oneway] : [1, -1]).filter((d) => { const n = g.nodes[startNode(e, d)]; return n.e.length === 1 && atEdge(n); }).flatMap((d) => Array(Math.ceil(lanesOf(e, d) * BUSY[e.cls] * 10 * quiet(e))).fill([e, d]))) : []);
  /** One more vehicle, within radius of f and no nearer than inner. view (a run that goes on, radius ∞): it comes in over the map's edge or, now and then,
   *  out of a yard; both farther than view.r from who looks ({x, y, r}; r ∞: all may be in sight, and all come over the edge); null: anywhere (nobody has looked yet, or the ring round f hides it). */
  function spawn(f, inner, view = null) {
    const c = candidates(f);
    if (!c.list.length) return null;
    for (let tries = 0; tries < 6; tries++) {
      const over = view && rimOf().length && (view.r === Infinity || r() < 0.5) ? rim[Math.floor(r() * rim.length)] : null;
      const u = r() * c.tot;
      let lo = 0, hi = c.w.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (c.w[m] < u) lo = m + 1; else hi = m; }
      const e = over ? over[0] : c.list[lo], d0 = r() < 0.5 ? 1 : -1, dir = over ? over[1] : e.oneway || d0, u1 = r();
      const kind = pick(more && r() < more ? bikes : cum, r()), group = VEH[kind].cls, nl = lanesOf(e, dir), [L, W] = sizeOf(VEH[kind].id, nextId), s = over ? L / 2 + 0.5 : u1 * e.len; // (nextId: the number it will have, so its model)
      if (!may(e, dir, VEH[kind].id, hour) || (g.mapped && !leadsOn(e, dir, kind)) || (e.shared && (!passes(e, VEH[kind], TWO) || metIn(null, VEH[kind], e, dir) || (group !== "bike" && agents.some((q) => q.e.shared && q.group !== "bike" && !(q.e === e && q.dir === dir) && runOf(e).has(q.e.id))) /* (two cars born in the pieces of one narrow street, nose to nose, stood for good with a queue behind each: Tôn Thất Thiệp, TP.HCM) */ || [e.a, e.b].some((n) => g.nodes[n].e.some((id) => g.edges[id].shared && !passes(g.edges[id], VEH[kind], TWO)))))) continue; // (nor in one that leads on into one too narrow for two: whoever comes in from outside has asked for all of it first)
      // (in a strip for both ways only who can pass there is born; the others come in when it is free)
      const lane = openLane(e, dir, group === "car" && nl > 1 ? nl - 2 : nl - 1); // motorbikes and buses keep right, cars one lane in
      pointAt(e, s, dir, home({ kind, w: W }, e, dir, lane), tmp);
      const d = Math.hypot(tmp[0] - f.x, tmp[1] - f.y);
      if (d > radius || d < inner || (view && (view.r === Infinity ? !over : Math.hypot(tmp[0] - view.x, tmp[1] - view.y) < view.r)) || (seam && !seam.inside(tmp[0], tmp[1]))) continue;
      if (agents.some((a) => a.idle > JAM_S && Math.abs(a.x - tmp[0]) < JAM && Math.abs(a.y - tmp[1]) < JAM)) continue; // (no more come in than flow out)
      if (e.len - s < LN(e, dir) + L / 2 + 1 || (!over && s < SL(startNode(e, dir)) + L)) continue; // (never inside a junction box)
      if (VEH[kind].major && e.cls > 0) continue; // (a coach, a container truck: born on a trunk road or expressway, catalog habitat: near highway)
      const apart = Math.max(12, safeGap(limitOf(e, group, dir, s, VEH[kind].id, hour)) + L);
      if (agents.some((a) => a.e === e && a.dir === dir && a.lane === lane && Math.abs(a.s - s) < (a.s < s ? Math.max(apart, easyGap(a.v, a.v * 0.6) + L) /* (it comes in slower than those behind it drive) */ : apart))) continue;
      probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2]; probe.len = L; probe.w = W;
      if (agents.some((a) => boxesOverlap(probe, a, GAP)) || (wrecks && (pass.used(e) || pass.hit(probe)))) continue; // (never born inside another, nor on a wreck or where one is being passed)
      const drv = 0.85 + 0.15 * r();
      const a = make(kind, e, dir, s, Math.min(Math.sqrt(2 * EASE * Math.max(0, e.len - s - LN(e, dir) - L / 2 - 1)), 0.8 * Math.min(fit(e, limitOf(e, group, dir, s, VEH[kind].id, hour)) * Math.min(1, VEH[kind].speed), VEH[kind].vmax) * drv), lane, 0, drv); // (never so fast that it could not stop at the junction ahead)
      if (nl > 1 && e.len - s < PREP) { // (near a junction it stands in the lane its way on asks for)
        a.next = chooseNext(a); planOn(a); const tv = sideOf(turnOf(a)) || sideAfter(a), ln = tv > 0 ? 0 : tv < 0 ? nl - 1 : lane;
        if (ln !== lane) { a.lane = ln; a.off = home(a, e, dir, ln); pointAt(e, s, dir, a.off, tmp); a.x = tmp[0]; a.y = tmp[1]; a.h = tmp[2]; if (agents.some((q) => boxesOverlap(a, q, GAP) || (q.e === e && q.dir === dir && q.lane === ln && Math.abs(q.s - s) < apart)) || (wrecks && pass.hit(a))) continue; }
      }
      a.v = Math.min(a.v, desired(a, e)); // (and a lower limit that begins ahead)
      agents.push(a);
      return a;
    }
    return null;
  }
  /** Never over the limit where a is, nor over a lower one it could not brake down to by where that begins; nor the kind's top speed (catalog). */
const fit = (e, v) => (e.shared ? Math.min(v, NARROW_V) : v); // (slower on a narrow road: art. 12(3)d)
  function desired(a, e) {
    const K = VEH[a.kind], id = K.id, f = a.dir > 0 ? 1 : 0, F = a.bad && !a.urgent ? faster(a) : 1; let v = fit(e, F * limitOf(e, a.group, a.dir, a.s, id, hour));
    if (a.urgent && !a.ends) return Math.min(K.vmax, v * 1.3); // (art. 27(4): no limit; ours: a third over it, it still has to stop for whoever is in the way)
    const go = (a.v + IDM[a.group].a * 0.5) * 0.5; // (m, in a step of 0.5 s: how far it may come in the step before it looks again)
    const slow = (w, d) => { if (w < v) v = Math.min(v, Math.sqrt(w * w + 2 * EASE * Math.max(0, d))); };
    if (e.law?.[f]) for (const r of e.law[f].speed) if (r[0] > a.s) slow(limitOf(e, a.group, a.dir, r[0] + 0.01, id, hour), r[0] - a.s - go);
    for (let k = -1, d = e.len - a.s - go; d < 80; k++) { const nx = k < 0 ? a.next : a.plan?.[k]; if (!nx?.e) break; slow(fit(nx.e, F * limitOf(nx.e, a.group, nx.dir, 0, id, hour)), d); if (endLaw(nx.e, nx.dir).stop) slow(1, d + nx.e.len - LN(nx.e, nx.dir) - a.len / 2); /* (a stop sign (R.122) at the end of the next way: that may be too short to brake on) */ for (const r of nx.e.law?.[nx.dir > 0 ? 1 : 0]?.speed || []) slow(limitOf(nx.e, a.group, nx.dir, r[0] + 0.01, id, hour), d + r[0]); d += nx.e.len; }
    return Math.min(v * Math.min(1, K.speed), K.vmax) * a.drv;
  }

  /** Does (e, dir) lead on for this kind: to the map's edge, to a dead end with room to turn round before, by turns its body can make, or round and round? Not into a tube that is for cars only
   *  farther on, nor a stub: whoever went in there could only vanish. Worked out once per class of vehicle, whatever the hour. */
  const blind = (f, d) => { let L = f.len; for (let e = f, n = startNode(f, d); L < ROOM && g.nodes[n].e.length === 2; L += e.len) { e = g.edges[g.nodes[n].e.find((id) => id !== e.id)]; if (!e) break; n = e.a === n ? e.b : e.a; } return L; }, ROOM = 25; // (how long the blind street is that ends with f, up to the last junction before it; ROOM: m of it to turn round in)
  const atEdge = (n) => Math.max(Math.abs(n.x), Math.abs(n.y)) > g.half - 20; // (the map's)
  const traps = new Map(), shut = (e, K) => e.shared && ((K.wM > TWO.wM && !passes(e, K, TWO)) || Math.min(g.nodes[e.a].e.length, g.nodes[e.b].e.length) < 2 && !passes(e, K, K)); // (shut: no motorbike gets past it there, or a blind strip: it could not come out again past the next one)
  const leadsOn = (e, dir, kind) => {
    const K = VEH[kind], id = K.id, group = K.cls, key = `${group} ${WHO[id]} ${K.wM}${group === "bike" ? "" : ` ${K.lenM}`}`, body = { kind, group, len: K.lenM, w: K.wM }; let T = traps.get(key);
    if (!T) {
      traps.set(key, (T = new Set())); const back = new Map(), left = new Map(), Q = []; // (T: the traps; back: way → those that lead into it; left: how many ways on it still has)
      for (const f of g.edges) for (const d of f.oneway ? [f.oneway] : [1, -1]) {
        const k = f.id * 2 + +(d > 0), n = g.nodes[endNode(f, d)]; if (!may(f, d, id) || shut(f, K)) { T.add(k); Q.push(k); continue; }
        const all = legalOuts(g, f, d, id, group, null), O = all.filter((o) => (o !== f.id || blind(f, d) >= ROOM) && swings(body, f, d, g.edges[o], g.edges[o].a === endNode(f, d) ? 1 : -1) > 1e-3); if (atEdge(n) && (!all.length || n.e.length === 1)) continue; /* (it leaves there: chooseFrom. Not where a way on is lawful but too tight for it: it took that one, a bus 0.7 m into a house) */ left.set(k, O.length); if (!O.length) { T.add(k); Q.push(k); }
        for (const o of O) { const x = g.edges[o], q = o * 2 + +(o === f.id ? d < 0 : x.a === endNode(f, d)); (back.get(q) || back.set(q, []).get(q)).push(k); }
      }
      while (Q.length) for (const k of back.get(Q.pop()) || []) if (!T.has(k)) { const m = left.get(k) - 1; left.set(k, m); if (!m) { T.add(k); Q.push(k); } }
    }
    return !T.has(e.id * 2 + +(dir > 0));
  };

  /** Where the one leading a's convoy went on from node n, or means to: {e, dir}, or null. */
  function ledTo(a, n) {
    const L = a.lead, id = L.trail.get(n); if (id !== undefined) return { e: g.edges[id], dir: g.edges[id].a === n ? 1 : -1 };
    let at = endNode(L.e, L.dir); for (const q of [L.next, ...(L.plan || [])]) { if (!q?.e) return null; if (at === n) return { e: q.e, dir: q.dir }; at = endNode(q.e, q.dir); }
    return null;
  }

  /** The way on from edge e (dir, arriving with heading inH) for a: {e, dir}, {out: true} (leaves the map) or a
   *  U-turn at a dead end. Random by a's own rng: straight-ish and bigger roads likelier. */
  /** The nodes a has been at or comes by on its way to the end of (e0, dir0): it does not go back to one of them (once round inside a crossing of two dual carriageways: two of those stood on each other's way out for the whole ten minutes, Đà Nẵng). */
  const passed = (a, e0, dir0, upTo) => [startNode(e0, dir0), startNode(a.e, a.dir), ...(e0 === a.e ? [] : [a.next, ...(a.plan || []).slice(0, upTo)]).filter((q) => q?.e).map((q) => startNode(q.e, q.dir))];
  function chooseFrom(a, e0, dir0, inH) {
    const n = endNode(e0, dir0), node = g.nodes[n], led = a.lead ? ledTo(a, n) : null; if (led) return led;
    const all = node.e.filter((id) => id !== e0.id || node.e.length === 1);
    // one-way roads and OSM turn restrictions; when nothing is left (a mapping gap) any road out is taken
    const legal = legalOuts(g, e0, dir0, VEH[a.kind].id, a.group, hour);
    // nothing legal on the mapped graph (a one-way street at the scene's edge, a mapping gap): the vehicle leaves there
    if (g.mapped && (!legal.length || (node.e.length === 1 && atEdge(node)))) return { out: true }; // (at the map's edge the road goes on: nobody turns round there)
    let opts = legal.length ? legal : all; const far = g.mapped ? opts.filter((id) => leadsOn(g.edges[id], g.edges[id].a === n ? 1 : -1, a.kind)) : []; if (far.length) opts = far;
    if (!opts.length) return { e: e0, dir: -dir0 }; // dead end: turn round
    const on = opts.filter((id) => { const e = g.edges[id]; return e.len > 30 || g.nodes[e.a === n ? e.b : e.a].e.length > 1; }); if (on.length) opts = on; const been = (e) => e === a.e || e === e0 || (e0 !== a.e && (e === a.next?.e || a.plan?.some((q) => q?.e === e))), /* (choosing anew where it is: what it had planned before is no way it has been) */ thru = opts.filter((id) => { const e = g.edges[id], d = e.a === n ? 1 : -1; return !been(e) && !shut(e, VEH[a.kind]) && (g.nodes[endNode(e, d)].e.length < 2 || (e.len < LINK ? waysOn(g, e, d, VEH[a.kind].id, a.group, hour).some((w) => !w.path.some((q) => been(q.e))) : legalOuts(g, e, d, VEH[a.kind].id, a.group, hour).length)); }); // (nor where no lawful way leads on but the one it came by)
    if (thru.length) opts = thru; else if (g.mapped && !far.length && ((e0.len >= LINK && opts.every((id) => g.edges[id].len < LINK)) || opts.every((id) => shut(g.edges[id], VEH[a.kind])))) return { out: true }; // (nor into a stub of a few metres to turn round in)
    const open = opts.filter((id) => Math.cos(outHeading(g.edges[id], n) - inH) > -0.87); // (no hairpin back past 150° while another way is open)
    if (open.length) opts = open;
    const fresh = opts.filter((id) => id !== a.e.id && !a.plan?.some((q) => q.e?.id === id)); if (fresh.length) opts = fresh; // (not round and round a roundabout)
    const nodes = passed(a, e0, dir0), onto = opts.filter((id) => { const e = g.edges[id]; return id === e0.id || !nodes.includes(e.a === n ? e.b : e.a); }); if (onto.length) opts = onto;
    let tot = 0;
    const w = opts.map((id) => {
      const e = g.edges[id], h = outHeading(e, n), c = Math.cos(h - inH); // 1 straight, −1 back
      tot += (0.3 + Math.max(0, c) * 2) * [3, 2.5, 2, 1.5, 1][e.cls] * quiet(e) * flows(e, e.a === n ? 1 : -1) * (VEH[a.kind].major && e.cls > 0 ? 0.05 : 1) * (g.nodes[e.a === n ? e.b : e.a].e.length > 1 ? 1 : 0.15) * Math.min(4, e.busy || 1) * (e0.flags & 4 && !(e.flags & 4) ? RING_OFF : 1) * swings(a, e0, dir0, e, e.a === n ? 1 : -1);
      return tot;
    });
    const u = a.rnd() * tot, e = g.edges[opts[w.findIndex((x) => x >= u)]];
    return { e, dir: e.a === n ? 1 : -1 };
  }
  /** How much likelier (1, or next to nothing) a takes a turn for what its body can do: a long one does not turn where it would sweep a house at the corner. */
  const swept = new Map();
  function swings(a, e0, dir0, e, dir) {
    const bike = a.group === "bike", k = `${bike ? "" : a.kind}|${e0.id * dir0 + dir0}|${e.id}`; let v = swept.get(k); if (v !== undefined) return v;
    const c = curveFor({}, e0, dir0, 0, { e, dir }, a), h = Math.atan2(c.y1 - c.y0, c.x1 - c.x0), on = (c.x3 - c.x0) * Math.cos(h) + (c.y3 - c.y0) * Math.sin(h);
    let o = c.out; if (!bike && Math.abs(c.turn) < TURN) for (let l = lanesOf(e0, dir0) - 1; l > 0 && o <= 0.1; l--) o = curveFor({}, e0, dir0, l, { e, dir }, a).out; // (straight on from any lane: where two run into one, a container truck of 15 m swung 1.2 m into a house)
    v = !bike && o > 0.1 ? 1e-4 : on < -1 && Math.abs(c.turn) < 2.6 ? 0.01 : 1; // (on: a turn that ends behind its start, back over the way it came: out of a slip road onto the far lane of a wide one. Two of them face to face stood for ten minutes)
    swept.set(k, v); return v;
  }
  /** a's next way on: the planned one (a junction cluster reserved ahead), else a new pick. */
  const chooseNext = (a) => (a.plan?.length ? a.plan.shift() : wayOn(a, a.e, a.dir, a.h));
  const wayOn = (a, e, dir, inH) => { const c = calls.on(a, e, dir); if (c) { a.plan = []; return c; } const w = wayFrom(a, e, dir); if (!w) return chooseFrom(a, e, dir, inH); a.plan = w.slice(1); return w[0]; };
  /** Is there a moment in the cycle at which one may start at e0's end and find every other light on its way through green as it gets there? (Two lights of one large junction on different phases: whoever chose that way stood at the line for ever, all the others behind it.) */
  function goesThrough(e0, dir0, path) {
    const n = endNode(e0, dir0), ask = []; let m = 0, from = n;
    for (let i = 0; i < path.length - 1; i++) { const q = path[i], k = endNode(q.e, q.dir), l = g.nodes[k].light; m += q.e.len; if (l && l.group !== g.nodes[from].zone) ask.push([k, q.e.id, m]); from = k; }
    if (!ask.length) return true;
    for (let t = 0; t < LIGHT.cycle; t++) if ((lightAt(g, n, e0.id, t) ?? "green") === "green" && ask.every(([k, id, d]) => lightAt(g, k, id, t + Math.max(d / 16 + 2, d / 5 + 3 - SURE)) === "green" && lightAt(g, k, id, t + d / 5 + 3) === "green")) return true;
    return false;
  }
  const ways = new Map(); let waysAt = -Infinity; // (of a minute: the signs name hours, and more signs may come)
  /** A whole way through the junction (e0, dir0) comes to, where it is several nodes with short links between them: → [{e, dir}] | null (one node, a roundabout). Chosen by where it leads,
   *  straight on and bigger roads likelier, back the way it came seldom; the shortest there. (Link by link, each a throw of its own, two in five drove laps in the box or turned round, and one of them at a time had the whole junction.) */
  function wayFrom(a, e0, dir0) {
    const n = endNode(e0, dir0), K = VEH[a.kind], N = g.nodes[n]; if (a.lead || e0.flags & 4 || N.e.length < 3) return null;
    const k = `${e0.id * 2 + (dir0 > 0 ? 1 : 0)}|${K.id}`; let W = ways.get(k);
    if (W === undefined) {
      const best = new Map(); W = null;
      if (N.e.some((id) => id !== e0.id && g.edges[id].len < LINK) && !N.e.some((id) => g.edges[id].flags & 4)) for (const w of waysOn(g, e0, dir0, K.id, a.group, hour)) {
        const q = w.path[w.path.length - 1], m = w.path.reduce((x, y) => x + y.e.len, 0) - q.e.len + (goesThrough(e0, dir0, w.path) ? 0 : 1e5), o = best.get(q.e.id); if (o && o.m <= m) continue;
        if (g.mapped && !w.path.every((x) => leadsOn(x.e, x.dir, a.kind)) || w.path.some((x) => shut(x.e, K))) continue;
        best.set(q.e.id, { path: w.path, m, w: (m > 1e4 ? 1e-6 : 1) * (0.3 + Math.max(0, Math.cos(w.turn)) * 2) * [3, 2.5, 2, 1.5, 1][q.e.cls] * quiet(q.e) * (Math.abs(w.turn) > HAIR || m > 2 * Math.hypot(N.x - g.nodes[startNode(q.e, q.dir)].x, N.y - g.nodes[startNode(q.e, q.dir)].y) + 20 /* (a lap round the box) */ ? BACK : 1) * (K.major && q.e.cls > 0 ? 0.05 : 1) * Math.min(4, q.e.busy || 1) * (g.mapped && !leadsOn(q.e, q.dir, a.kind) ? 1e-4 : 1) * w.path.reduce((x, p, i) => x * swings(a, i ? w.path[i - 1].e : e0, i ? w.path[i - 1].dir : dir0, p.e, p.dir), 1) });
      }
      if (best.size) W = [...best.values()]; ways.set(k, W);
    }
    if (!W) return null;
    const been = passed(a, e0, dir0), ok = W.filter((w) => !w.path.some((x) => been.includes(endNode(x.e, x.dir)) || x.e === a.e || (e0 !== a.e && (x.e === a.next?.e || a.plan?.some((q) => q?.e === x.e))))); if (!ok.length) return null;
    const W2 = ok.map((w) => w.w * w.path.reduce((x, q) => Math.min(x, flows(q.e, q.dir)), 1)); let u = a.rnd() * W2.reduce((x, w) => x + w, 0); return (ok.find((_, i) => (u -= W2[i]) <= 0) || ok[0]).path;
  }

  /** The change of heading from edge e (dir) to the next way q. */
  const turnIn = (e, dir, q) => { const n = endNode(e, dir), d = outHeading(q.e, n) - outHeading(e, n) - Math.PI; return Math.atan2(Math.sin(d), Math.cos(d)); };
  /** Is e part of one junction for a: too short a way between two nodes to stand on? */
  const partOf = (a, e) => e.len < Math.max(LINK, SL(e.a) + SL(e.b) + a.len + 1);
  /** The change of heading (rad, + left) of a's way on as planned, over the short links of one junction. */
  function turnOf(a, inH = outHeading(a.e, endNode(a.e, a.dir)) + Math.PI, nx = a.next, k = 0, first = 0) { // (nx: on from there, a.plan[k] after it; first: the bend it has made already since inH)
    if (nx?.e?.flags & 4 && !(a.e.flags & 4)) { // onto a roundabout: from any lane, but the kerb lane for the first way out (a whole way round is no left turn: all stood in the inner lane)
      for (let x = nx, j = k; x?.e; x = a.plan?.[j++]) { const u = a.plan?.[j]; if (!u?.e) return 0; if (!(u.e.flags & 4)) { const d = outHeading(u.e, startNode(u.e, u.dir)) - inH; return Math.min(0, Math.atan2(Math.sin(d), Math.cos(d))); } if (g.nodes[endNode(x.e, x.dir)].e.some((id) => !(g.edges[id].flags & 4) && canGo(g.edges[id], g.edges[id].a === endNode(x.e, x.dir) ? 1 : -1))) return 0; }
    }
    let f = first, was = inH; for (;;) { const m = nx?.e && startNode(nx.e, nx.dir); if (nx?.e && !sideOf(f)) f = wrap(outHeading(nx.e, m) - was); if (!(nx?.e && nx.e.len < LINK && a.plan?.[k]?.e)) break; was = outHeading(nx.e, endNode(nx.e, nx.dir)) + Math.PI; nx = a.plan[k++]; } // (LINK, not partOf: a way of 40 m or more is a road of its own, one turns onto it from the lane for that turn; what comes after it: sideAfter)
    if (!nx?.e) return 0;
    return turnSum(wrap(outHeading(nx.e, startNode(nx.e, nx.dir)) - inH), f);
  }
  /** Straight on here, but which way does it turn off the ways it holds in one go after this, or within PREP (too short to change lanes on once it is on them)? */
  function sideAfter(a) {
    for (let x = a.next, k = 0, d = a.e.len - a.s; x?.e && ((d += x.e.len) < PREP || partOf(a, x.e)) && a.plan?.[k]?.e; x = a.plan[k++]) { const s = x.e.len >= LINK ? sideOf(turnOf(a, outHeading(x.e, endNode(x.e, x.dir)) + Math.PI, a.plan[k], k + 1)) : 0; if (s) return s; }
    return 0;
  }
  /** To which side a called one turns off next, or stops, within 250 m: it knows its way, and takes its lane before the short pieces of the junction, where there is no room to change (Hàng Giấy, Nguyễn Hữu Huân, Hà Nội). 0 where that lane leads off before. */
  function sideCalled(a) {
    const side = (s) => (s && !turnsOff(a.e, a.dir, s > 0 ? 0 : lanesOf(a.e, a.dir) - 1) ? s : 0);
    for (let x = { e: a.e, dir: a.dir }, d = -a.s, k = 0; k < 40 && d < 250; k++) { d += x.e.len; const q = calls.on(a, x.e, x.dir); if (!q || calls.from(a, q) > calls.from(a, x)) return side(-1); if (g.nodes[endNode(x.e, x.dir)].e.length > 2) { const s = sideOf(turnIn(x.e, x.dir, q)); if (s) return side(s); } x = q; }
    return 0;
  }
  /** Must a stop at the line before it (R.122), for this junction or one a few metres on that it crosses in one go? */
  function stopSign(a) {
    if (endLaw(a.e, a.dir).stop) return true;
    for (let nx = a.next, k = 0; nx?.e && nx.e.len < Math.max(20, SL(nx.e.a) + SL(nx.e.b) + a.len + 1); nx = a.plan?.[k++]) if (endLaw(nx.e, nx.dir).stop) return true;
    return false;
  }
  /** Plans a's way on past nx, its k-th edge from here, on which it is in lane `lane`: on a way too short to change lanes on, one that suits it. */
  function planAt(a, k, nx, lane) {
    if (a.plan[k]) return a.plan[k];
    const c = calls.on(a, nx.e, nx.dir); if (c) return (a.plan[k] = c);
    const way = wayFrom(a, nx.e, nx.dir); if (way && (lanesOf(nx.e, nx.dir) < 2 || nx.e.len >= 90)) { a.plan.splice(k, Infinity, ...way); return a.plan[k]; } // (on a short way the lane it is in decides, below)
    pointAt(nx.e, nx.e.len, nx.dir, 0, tmp); const q = a.plan[k] = chooseFrom(a, nx.e, nx.dir, tmp[2]), nl = lanesOf(nx.e, nx.dir), ln = laneOnto(nx, lane);
    if (nl > 1 && nx.e.len < 90 && q.e && !(nx.e.flags & 4) /* (off a roundabout from any lane of it: those it crosses give it room, inTime; else all but the outer lane went round and round) */) { const been = passed(a, nx.e, nx.dir, k), W = waysOn(g, nx.e, nx.dir, VEH[a.kind].id, a.group, hour).filter((w) => !w.path.some((p) => been.includes(endNode(p.e, p.dir))) && fitsIn(nx.e, nx.dir, ln, w.turn) && (!g.mapped || w.path.every((q) => leadsOn(q.e, q.dir, a.kind))) && !w.path.some((p) => p.e === a.e || p.e === a.next?.e || a.plan.some((u, i) => i < k && u?.e === p.e))), w = W.find((w) => w.path[0].e === q.e) || W[0]; if (w) a.plan.splice(k, Infinity, ...w.path); }
    return a.plan[k];
  }
  /** Plans a's ways on until the junction it comes to is passed. */
  function planOn(a) {
    let nx = a.next; a.plan = a.plan || []; if (!nx?.e) return;
    const t = sideOf(turnIn(a.e, a.dir, nx)); let lane = t > 0 ? 0 : t < 0 ? lanesOf(a.e, a.dir) - 1 : a.lane; // (the lane it will have taken for the first turn)
    for (let k = 0; k < 6 && nx?.e && partOf(a, nx.e); k++) { lane = laneOnto(nx, lane); nx = planAt(a, k, nx, lane); }
  }

  // --- turn paths: through node n a cubic from the in edge c m before it to the out edge c m after it (c = CURVE m,
  //     at most the stop line or half of either edge), tangent to both lanes; positions on it go by the share of the 2c covered
  /** → how far (m, 0: not at all) a body b on a curve through node n comes out of the room of both its streets where a house stands near: its ends and its middle, all the way. */
  function cornerOf(inE, inDir, nx, n, b) {
    const N = g.nodes[n], half = b.w / 2, long = Math.max(0, b.len / 2 - half), q = [0, 0, 0], arm = (e, dir, s) => { pointAt(e, s, dir, 0, q); const k = s ? -1 : 1; return [k * Math.cos(q[2]), k * Math.sin(q[2]), Math.min(e.room, (e.oneway ? 1 : 2) * lanesOf(e, e.oneway || 1) * laneW(e)) / 2 - half + 0.01]; };
    const A = [arm(inE, inDir, inE.len), arm(nx.e, nx.dir, 0)];
    return (cv) => { let out = 0; for (let i = 0; i <= 24; i++) { bez(cv, (1 - Math.cos(i * Math.PI / 24)) / 2, q); /* (closer together towards its ends: turning right round, the heading changes most there) */ for (let l = -long; l <= long; l += long || 1) { const x = q[0] + l * Math.cos(q[2]) - N.x, y = q[1] + l * Math.sin(q[2]) - N.y; let o = Math.hypot(x, y) - N.near + half; for (const [u, v, r] of A) { const f = Math.max(0, x * u + y * v); o = Math.min(o, Math.hypot(x - f * u, y - f * v) - r); } out = Math.max(out, o); } } return out; };
  }
  const fitted = new Map(); // (kind, streets, lane → the turn's {c, wide, o: m out of the room})
  /** The curve (and reservation path cv.P) from (inE, inDir, lane) through its end node onto nx. */
  function curveFor(cv, inE, inDir, lane, nx, b) {
    const n = endNode(inE, inDir), ol = laneOnto(nx, lane); const mids = !!b.fil && bends(inE, inDir, nx.e, nx.dir);
    let c = Math.min(Math.max(CURVE, Math.min(BROAD, homeAt(b, inE, inDir, lane, mids) + 2.5)), SL(n), inE.len / 2, nx.e.len / 2);
    const key = g.nodes[n].near ? `${b.kind}|${inE.id * 2 + +(inDir > 0)}|${nx.e.id * 2 + +(nx.dir > 0)}|${lane}|${ol}|${b.fil || 0}` : "", c0 = c; let best = fitted.get(key), done = !key || !!best, wide = 1, roomy; if (best) ({ c, wide } = best); // (worked out once)
    for (;; c *= 0.75) { // (as wide as the houses at the corner let it)
    let k = c * 0.55;
    pointAt(inE, inE.len - c, inDir, homeAt(b, inE, inDir, lane, mids), tmp); const x0 = tmp[0], y0 = tmp[1], h0 = tmp[2];
    pointAt(nx.e, c, nx.dir, homeAt(b, nx.e, nx.dir, ol, mids), tmp); const x3 = tmp[0], y3 = tmp[1], h3 = tmp[2];
    k *= Math.max(0.1, Math.cos(Math.atan2(Math.sin(h3 - h0), Math.cos(h3 - h0)) / 2) ** 2) * wide; // (shorter handles the sharper the turn: no swing wide of the road)
    Object.assign(cv, { n, c, ol, mids, inE, inDir, outE: nx.e, outDir: nx.dir, lane, turn: Math.atan2(Math.sin(h3 - h0), Math.cos(h3 - h0)), x0, y0, x1: x0 + Math.cos(h0) * k, y1: y0 + Math.sin(h0) * k, x2: x3 - Math.cos(h3) * k, y2: y3 - Math.sin(h3) * k, x3, y3 });
    if (done) break; const o = (roomy ||= cornerOf(inE, inDir, nx, n, b))(cv); if (!best || o < best.o) best = { o, c, wide }; if (o <= 0) break; if (c < 0.7) { if (wide < 4 && Math.abs(cv.turn) > HAIR) { wide *= 2; c = c0 / 0.75; continue; } ({ c, wide } = best); c /= 0.75; done = true; } // (turning right round in a narrow street: a rounder way too)
    }
    if (key) fitted.set(key, best); cv.out = best?.o || 0;
    // the reservation path: the stop line, five points on the curve, the front's place on the out edge at the release
    const L = cv.L || (cv.L = new Float64Array(CURVE_N + 1));
    bez(cv, 0, tmp);
    for (let i = 1, px = tmp[0], py = tmp[1]; i <= CURVE_N; i++) { bez(cv, i / CURVE_N, tmp); L[i] = L[i - 1] + Math.hypot(tmp[0] - px, tmp[1] - py); px = tmp[0]; py = tmp[1]; }
    const P = cv.P || (cv.P = new Float64Array(14)), d = SL(n);
    pointAt(inE, Math.max(0, inE.len - d), inDir, homeAt(b, inE, inDir, lane, mids), tmp); P[0] = tmp[0]; P[1] = tmp[1];
    for (let i = 0; i <= 4; i++) { onCurve(cv, i / 4, tmp); P[2 + i * 2] = tmp[0]; P[3 + i * 2] = tmp[1]; }
    pointAt(nx.e, Math.min(nx.e.len, d + b.len), nx.dir, homeAt(b, nx.e, nx.dir, ol, mids), tmp); P[12] = tmp[0]; P[13] = tmp[1]; // (the front when the rear leaves the box)
    return cv;
  }
  /** a's next turn (a.next), built once; two slots (a.cv, a.cvN): on a short edge the next turn is built while the
   *  last one's out part is still being driven. */
  function curveOf(a) {
    const nx = a.next;
    for (const cv of [a.cv, a.cvN]) if (cv && cv.inE === a.e && cv.inDir === a.dir && cv.outE === nx.e && cv.outDir === nx.dir && cv.lane === a.lane && cv.ol === laneOnto(nx, a.lane)) return cv;
    const busy = (cv) => cv && a.cvOut && cv.outE === a.e && cv.outDir === a.dir;
    if (busy(a.cv)) return curveFor(a.cvN || (a.cvN = {}), a.e, a.dir, a.lane, nx, a);
    return curveFor(a.cv || (a.cv = {}), a.e, a.dir, a.lane, nx, a);
  }
  function bez(cv, u, out) {
    const v = 1 - u, b0 = v * v * v, b1 = 3 * v * v * u, b2 = 3 * v * u * u, b3 = u * u * u;
    out[0] = b0 * cv.x0 + b1 * cv.x1 + b2 * cv.x2 + b3 * cv.x3; out[1] = b0 * cv.y0 + b1 * cv.y1 + b2 * cv.y2 + b3 * cv.y3;
    const dx = 3 * (v * v * (cv.x1 - cv.x0) + 2 * v * u * (cv.x2 - cv.x1) + u * u * (cv.x3 - cv.x2)), dy = 3 * (v * v * (cv.y1 - cv.y0) + 2 * v * u * (cv.y2 - cv.y1) + u * u * (cv.y3 - cv.y2));
    out[2] = Math.atan2(dy, dx);
    return out;
  }
  /** The point of the curve at share u of its length (arc length, from CURVE_N chords): a vehicle crossing it at a
   *  steady speed moves steadily (the cubic's own parameter crowds its points at the tight middle of a turn). */
  const CURVE_N = 8;
  function onCurve(cv, u, out) {
    const L = cv.L, want = Math.max(0, Math.min(1, u)) * L[CURVE_N];
    let i = 0;
    while (i < CURVE_N - 1 && L[i + 1] < want) i++;
    return bez(cv, (i + (want - L[i]) / (L[i + 1] - L[i] || 1)) / CURVE_N, out);
  }
  /** Where a stands at (e, dir, s) with lateral offset off: on its turn's curve near the node, else on the lane. */
  /** Where a would be at s of the way (e, dir): on its lane or curve; beside it by a.shy ([x, y, turn, since which s]) for SHY m after it worked itself out past another. */
  function posAt(a, e, dir, s, off, out) {
    baseAt(a, e, dir, s, off, out); const q = a.shy; if (!q) return out;
    const on = e === a.e && dir === a.dir ? s : a.next && e === a.next.e && dir === a.next.dir ? s + a.e.len : Infinity, k = Math.min(1, 1 - (on - q[3]) / SHY); if (k > 0) { out[0] += q[0] * k; out[1] += q[1] * k; out[2] += q[2] * k; } return out;
  }
  function baseAt(a, e, dir, s, off, out) {
    for (const cv of [a.cv, a.cvN]) if (cv && cv.c > 0.5) { // (an edge of almost nothing: no curve)
      if (e === cv.inE && dir === cv.inDir && s > e.len - cv.c && a.next?.e === cv.outE && a.lane === cv.lane) { // (from beside its lane, where that was taken: over to it by the node)
        const u = (s - (e.len - cv.c)) / (2 * cv.c), d = (off - homeAt(a, e, dir, a.lane, cv.mids)) * (1 - 2 * u); onCurve(cv, u, out); if (Math.abs(d) > 0.05) { out[0] += Math.sin(out[2]) * d; out[1] -= Math.cos(out[2]) * d; } return out;
      }
      if (e === cv.outE && dir === cv.outDir && s < cv.c && (a.e !== e ? cv.inE === a.e : a.cvOut && a.cvFrom === cv.inE)) return onCurve(cv, 0.5 + s / (2 * cv.c), out);
    }
    return pointAt(e, s, dir, off, out);
  }

  // --- junction reservations ---
  const REST = new Float64Array(14);
  /** What is left of reservation q's path: from the rear of its vehicle on (all of it while that is still on its way in). */
  function restOf(q) {
    const b = q.a, Q = q.P; if (b.e === q.e && b.e.len - b.s > BROAD + b.len / 2) return Q;
    const x = b.x - (Math.cos(b.h) * b.len) / 2, y = b.y - (Math.sin(b.h) * b.len) / 2; let at = 0, best = Infinity;
    for (let i = 0; i < 12; i += 2) { const d = segSeg(x, y, x, y, Q[i], Q[i + 1], Q[i + 2], Q[i + 3]); if (d < best) { best = d; at = i; } }
    if (best > 3) return Q;
    for (let i = 0; i < 14; i += 2) { const j = Math.min(12, i + at); REST[i] = i ? Q[j] : x; REST[i + 1] = i ? Q[j + 1] : y; }
    return REST;
  }
  /** Do a (by link k of its chain ch, its node far m ahead) and the holder of q come the same way, each in its lane or one well behind the other, so that a follows? */
  function goAlong(a, ch, k, q, kk, far) {
    const it = ch[k]; if (Math.abs(it.turn) > 2 || Math.abs(q.turn) > 2) return false; // (round a hairpin its body swings back across the way in)
    if (q.a.v > 1 && q.a.lk === kk && q.a.e === it.nx.e && far + q.a.s > (q.a.len + a.len) / 2 + 2) return true; // (it drives on ahead in the lane a goes to, wherever it came from: a follows)
    if (q.e !== it.e || q.out !== it.nx.e) return false;
    if (((a.group !== "big" && q.a.group !== "big") || Math.abs(it.cv.turn) < 0.2) && q.ik !== lk(it.e, it.dir, it.lane) && q.k !== kk && it.cv.c > 1 && Math.min(laneW(q.e), laneW(q.out)) >= (a.w + q.a.w) / 2 + 0.4) return true; // (lane by lane, where the lanes are wide enough for the two and the bend is no corner: a way of almost nothing has no curve)
    if (q.a.v <= 1 || q.k !== kk || (q.ik !== lk(it.e, it.dir, it.lane) && q.a.e !== q.out)) return false; // (two lanes into one: not beside it, it is through first)
    let d = q.a.e === q.out ? -q.a.s : q.e.len - q.a.s, on = q.a.e === q.out || q.a.e === q.e; // (m from it to the node; on a link before it of a's own way, too)
    for (let j = k - 1, sum = q.e.len; !on && j >= 0; sum += ch[j--].e.len) if (q.a.e === ch[j].e) { d = sum + ch[j].e.len - q.a.s; on = true; }
    return on && far - d > (q.a.len + a.len) / 2 + 2;
  }
  const pathOf = (a) => curveOf(a).P;
  /** Do two reservation paths of bodies a and b come too close: side by side (under 30°) closer than the half widths
   *  + 0.5 m; at an angle, crossing, or their bodies along them touching (bodiesMeet)? */
  function pathsMeet(P, a, Q, b) {
    const side = (a.w + b.w) / 2 + (a.group === "bike" && b.group === "bike" ? 0.1 /* (as near as they ride on the road) */ : 0.5), cross = (Math.hypot(a.len, a.w) + Math.hypot(b.len, b.w)) / 2 + 0.3;
    let px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity, qx0 = Infinity, qy0 = Infinity, qx1 = -Infinity, qy1 = -Infinity;
    for (let i = 0; i < 14; i += 2) {
      px0 = Math.min(px0, P[i]); px1 = Math.max(px1, P[i]); py0 = Math.min(py0, P[i + 1]); py1 = Math.max(py1, P[i + 1]);
      qx0 = Math.min(qx0, Q[i]); qx1 = Math.max(qx1, Q[i]); qy0 = Math.min(qy0, Q[i + 1]); qy1 = Math.max(qy1, Q[i + 1]);
    }
    if (px0 > qx1 + cross || qx0 > px1 + cross || py0 > qy1 + cross || qy0 > py1 + cross) return false; // (bounding boxes apart)
    for (let i = 0; i < 12; i += 2) for (let j = 0; j < 12; j += 2) {
      const d = segSeg(P[i], P[i + 1], P[i + 2], P[i + 3], Q[j], Q[j + 1], Q[j + 2], Q[j + 3]);
      if (d >= cross) continue;
      const ux = P[i + 2] - P[i], uy = P[i + 3] - P[i + 1], vx = Q[j + 2] - Q[j], vy = Q[j + 3] - Q[j + 1], c = Math.abs(ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
      if (c > 0.866) { if (d < side) return true; continue; }
      if (d < 1e-9 || bodiesMeet(P, i, a, Q, j, b)) return true; // (the paths cross, or the bodies along them touch)
    }
    return false;
  }
  // A near miss at an angle: the two bodies stepped along their segments (at most half the shorter body a step), each
  // turned along its segment and, at a joint, along the next or the last one too, as oriented boxes with 0.15 m to spare
  // (boxesOverlap). A disc of the half diagonal, as before, grew every crossing's reach with the body's length: with
  // the catalog's 2.04 m scooter, junctions it clears held it back (loop 2D: Hà Nội's stuck +18%).
  const SA = { x: 0, y: 0, h: 0, len: 0, w: 0 }, SB = { x: 0, y: 0, h: 0, len: 0, w: 0 }, PA = [], PB = [];
  function poses(P, i, body, out) {
    out.length = 0;
    const x0 = P[i], y0 = P[i + 1], ux = P[i + 2] - x0, uy = P[i + 3] - y0, L = Math.hypot(ux, uy), h = Math.atan2(uy, ux);
    const n = Math.max(1, Math.ceil(L / (body.len / 2))), hn = i + 5 < 14 ? Math.atan2(P[i + 5] - P[i + 3], P[i + 4] - P[i + 2]) : h, hp = i >= 2 ? Math.atan2(P[i + 1] - P[i - 1], P[i] - P[i - 2]) : h;
    for (let k = 0; k <= n; k++) {
      const f = k / n, x = x0 + ux * f, y = y0 + uy * f;
      out.push(x, y, h);
      if (k === n && hn !== h) out.push(x, y, hn);
      if (k === 0 && hp !== h) out.push(x, y, hp);
    }
    return out;
  }
  function bodiesMeet(P, i, a, Q, j, b) {
    poses(P, i, a, PA); poses(Q, j, b, PB);
    SA.len = a.len; SA.w = a.w; SB.len = b.len; SB.w = b.w;
    for (let p = 0; p < PA.length; p += 3) {
      SA.x = PA[p]; SA.y = PA[p + 1]; SA.h = PA[p + 2];
      for (let q = 0; q < PB.length; q += 3) { SB.x = PB[q]; SB.y = PB[q + 1]; SB.h = PB[q + 2]; if (boxesOverlap(SA, SB, -0.15)) return true; }
    }
    return false;
  }
  /** Does a, coming on edge e (dir), yield at unsignalled node n to o, coming on f (fd)? The signs first (R.122, W.208, I.401), then
   *  Law 36/2024/QH15 art. 22(1)–(3); the bigger road as the main road. */
  function yieldsTo(a, e, dir, o, f, fd, n) {
    const ra = e.flags & 4, ro = f.flags & 4, la = endLaw(e, dir), lo = endLaw(f, fd); // (roads.js F.roundabout)
    let y;
    if (la.yield !== lo.yield) y = la.yield;
    else if (la.main !== lo.main) y = lo.main;
    else if (ro !== ra) y = !!ro; // the ring first
    else if (f.cls !== e.cls) y = f.cls < e.cls;
    else y = Math.sin(outHeading(f, n) - outHeading(e, n) - Math.PI) < -0.3; // from the right
    if (y && o.v < 0.5 && o.wait > 2 && (a.wait > o.wait || (a.wait === o.wait && a.id < o.id))) y = false; // all standing: the longest wait goes
    return y;
  }
  /** The path of an approach (appr) through its node. */
  const wayOf = (q) => (q.far || q.a.e !== q.e || q.a.next !== q.nx ? (q.cv ||= curveFor({}, q.e, q.dir, q.lane, q.nx, q.a)) : curveOf(q.a));
  /** The transitions a must hold at once from its next node: through a cluster of nodes joined by edges too short
   *  to wait on between their boxes (a dual carriageway's crossing, a slip lane), up to 12; plans the ways on (a.plan). */
  const isJunction = (n) => g.nodes[n].e.length > 2 || !!g.nodes[n].light;
  const boxOf = (n, e) => (isJunction(n) && !merges(g, n) ? outOf(n, e) : 2); // m past n one's rear has to clear: a junction's box; at a mere bend of the road nothing but the bend
  /** The one way on from f past the mere bend m of its road, or null: a junction, a corner, fewer lanes, a dead end, a narrow way. */
  const onward = (f, fd) => { const m = endNode(f, fd); if (isJunction(m) || f.shared) return null; const e2 = g.edges[g.nodes[m].e.find((id) => id !== f.id)], d2 = e2 && (e2.a === m ? 1 : -1); return !e2 || e2.shared || (e2.oneway && e2.oneway !== d2) || lanesOf(e2, d2) < lanesOf(f, fd) || corner(f, fd, e2, d2) ? null : [e2, d2]; };
  /** No room to wait on nx, behind n, before the next junction (the mere bends of the road between do not count: one stands over them)? from: {e, dir} it comes to n on: where n itself
   *  is such a bend, its rear may stay behind it. (OSM cuts a street at every change of a tag: Bến Vân Đồn, TP.HCM, had three such points in a row, each asked for as a junction, and one lane stood for good.) */
  const noStand = (a, n, nx, box = nx?.e ? boxOf(n, nx.e) : 0, from = null) => {
    if (!nx?.e || g.nodes[endNode(nx.e, nx.dir)].e.length < 2) return false;
    const over = from && box <= 2 && onward(from.e, from.dir)?.[0] === nx.e, need = over ? a.len / 2 : box + a.len; let f = nx.e, fd = nx.dir, d = f.len;
    for (let q; d < need + 20 && (q = onward(f, fd)); d += f.len) [f, fd] = q;
    return d < need + LN(f, fd) + 1.4; // (it stops up to 1 m short of the line)
  };
  /** m before n where a that comes to it on e stops: n's stop line; at a mere bend with no room to wait behind it the line of the junction after it (negative: past n). */
  const lineAt = (a, n, e, dir) => {
    if (a.group !== "bike" && a.next?.e?.shared && !e.shared && !g.nodes[n].light && e.len > 25 && !(a.e === e && e.len - a.s - a.len / 2 < LN(e, dir) + MOUTH - 1) /* (past that already when it chose the alley: the line itself; else it counted as in the junction and drove in unasked, against one coming out) */) return LN(e, dir) + MOUTH;
    let q = isJunction(n) ? null : onward(e, dir); if (!q || q[0] !== a.next?.e || !noStand(a, n, a.next, 2, { e, dir })) return LN(e, dir);
    let far = 0, l = 0; for (; q && far < 60; q = onward(q[0], q[1])) { far += q[0].len; l = LN(q[0], q[1]); }
    return l - far;
  };
  const corners = new Map();
  /** Is the way from e on to its one neighbour f a corner (as curveFor measures the turn), asked for as a junction is? */
  function corner(e, ed, f, fd) {
    const k = e.id * 2 + (ed > 0 ? 1 : 0); let v = corners.get(k);
    if (v === undefined) { const c = Math.min(CURVE, SL(endNode(e, ed)), e.len / 2, f.len / 2); pointAt(e, e.len - c, ed, 0, tmp); const h = tmp[2]; pointAt(f, c, fd, 0, tmp); corners.set(k, (v = Math.cos(tmp[2] - h) < Math.cos(TURN))); }
    return v;
  }
  function chainOf(a) {
    const out = [];
    let e = a.e, dir = a.dir, lane = a.lane, nx = a.next;
    a.plan = a.plan || []; let box = 0; // (what its rear has still to clear behind the last junction)
    for (let k = 0; k < 24 && nx?.e; k++) { // (12 were not enough at a junction drawn as so many short pieces: Cầu Sông Hiến, Cao Bằng)
      const n = endNode(e, dir), it = chainBuf[k] || (chainBuf[k] = { cv: {}, box: 0 });
      it.n = n; it.e = e; it.dir = dir; it.lane = lane; it.nx = nx;
      curveFor(it.cv, e, dir, lane, nx, a);
      const p = out[k - 1]; it.turn = it.cv.turn; if (p && e.len < 5) p.turn = it.turn = p.turn + it.turn; // (two bends with hardly a body's length between them turn it back as one hairpin does: the second one came up beside the first)
      out.push(it);
      it.box = box = Math.max(box, boxOf(n, nx.e)); if (!noStand(a, n, nx, box, { e, dir })) break; box -= nx.e.len;
      lane = laneOnto(nx, lane);
      e = nx.e; dir = nx.dir; nx = planAt(a, k, nx, lane);
    }
    return out;
  }
  if (Number.isFinite(radius) === false) police = createPolice(g, { agents, line: SL, paths: (ns) => {
    const out = [], b = { fil: 0, len: 5, w: 1.8, kind: VEH.findIndex((v) => v.id === "sedan") };
    for (const n of ns) for (const i of g.nodes[n].e) for (const o of g.nodes[n].e) { const e = g.edges[i], f = g.edges[o], d = e.b === n ? 1 : -1, fd = f.a === n ? 1 : -1; if ((e.oneway && e.oneway !== d) || (f.oneway && f.oneway !== fd) || e === f) continue; for (let ln = lanesOf(e, d) - 1; ln >= 0; ln--) out.push(Array.from(curveFor({}, e, d, ln, { e: f, dir: fd }, b).P)); }
    return out;
  } }), checks = createChecks(g, { seed, line: SL, fits: (e, d) => laneW(e) >= 3.2 && lanesOf(e, d) < 3 /* (three and more: few motorbikes ride at the kerb) */, kerb: (e, d, s) => { pointAt(e, s, d, laneOff(e, d, lanesOf(e, d) - 1) + laneW(e) / 2 + 0.5, tmp); return [...tmp]; } }); // (only where the whole square runs: the 2D map and the role-play's square)
  // the vehicles called to a place (calls.js)
  let eyes = null; const outsOf = new Map(), CALLED = 6; // (m: the longest of them, the ambulance's body)
  const kerbOff = (a) => laneOff(a.e, a.dir, a.lane) + laneW(a.e) / 2 - a.w / 2 - 0.1; // (where one stops)
  const calls = createCalls(g, {
    agents, serve, view: () => eyes, at: (e, dir, s) => { pointAt(e, s, dir, 0, tmp); return [tmp[0], tmp[1]]; },
    room: (e, dir) => { const lo = SL(startNode(e, dir)) + CALLED / 2 + 1, end = e.len - LN(e, dir) - CALLED / 2, hi = Math.max(Math.min(end - 1, lo), end - 10); return end - 1 < lo ? null : [lo, hi]; }, // (clear of both junctions; where there is room so far from the next one that it asks for no leave there)
    kerb: (a) => a.lane === lanesOf(a.e, a.dir) - 1 && Math.abs(a.off - kerbOff(a)) < 0.3,
    outs(kind) {
      const K = VEH[kind]; let O = outsOf.get(kind); if (O) return O; outsOf.set(kind, (O = new Map())); O.back = new Map(); const body = { kind, group: K.cls, len: K.lenM, w: K.wM }, ok = (e, d) => may(e, d, K.id) && !shut(e, K) && leadsOn(e, d, kind);
      for (const e of g.edges) for (const d of e.oneway ? [e.oneway] : [1, -1]) if (ok(e, d)) O.set(e.id * 2 + +(d > 0), []);
      for (const [k, l] of O) { const e = g.edges[k >> 1], d = k & 1 ? 1 : -1, n = endNode(e, d); for (const id of legalOuts(g, e, d, K.id, K.cls, null)) { const f = g.edges[id], fd = f === e ? -d : f.a === n ? 1 : -1, q = id * 2 + +(fd > 0); if (!O.has(q) || (f === e && blind(e, d) < ROOM) || swings(body, e, d, f, fd) <= 1e-3) continue; l.push(q); (O.back.get(q) || O.back.set(q, []).get(q)).push(k); } }
      return O;
    },
    fits(a, len) { Object.assign(probe, { x: a.x, y: a.y, h: a.h, len, w: a.w }); return !agents.some((q) => q !== a && boxesOverlap(probe, q, GAP)); },
    free(kind, e, dir, s) { const K = VEH[kind], lane = openLane(e, dir, lanesOf(e, dir) - 1); pointAt(e, s, dir, home({ kind }, e, dir, lane), tmp); Object.assign(probe, { x: tmp[0], y: tmp[1], h: tmp[2], len: CALLED, w: K.wM }); return !agents.some((a) => boxesOverlap(probe, a, GAP) || (a.e === e && a.dir === dir && Math.abs(a.s - s) < 14)) && !(wrecks && (pass.used(e) || pass.hit(probe))) && (!seam || seam.inside(tmp[0], tmp[1])); },
    put(kind, e, dir, s) { const a = make(kind, e, dir, s, 0, openLane(e, dir, lanesOf(e, dir) - 1), 0, 1); agents.push(a); return a; },
  });
  /** A vehicle of this service is wanted at (c.x, c.y), from the yard at c.from if that is near: → c, whose at says how far it is (calls.js start). */
  function call(c) { const S = SERVICES[c.svc]; c.kind = VEH.findIndex((v) => v.id === S.veh); c.rank = S.rank; c.len = S.len; calls.start(c); return c; }
  const farCv = {}, chainBuf = [], plea = new Map(), wants = new Map(); // (wants: exit lane → {a, t, from}: who has waited longest, over PLEA s, for room there; as plea; plea: node → {a, P (its path there), t}: who has waited longest, over PLEA s, to be let through there; it stands while a asks anew, 15 s of every 30 (those on their way take half of that to clear): who has not gone by then cannot, and the others had stood a whole green for it)
  const pleaAt = (n, t) => { const p = plea.get(n); return p && t - p.t < 3 && (t - p.from) % 30 < 15 ? p : null; }
  /** s until a at speed v has gone D m, speeding up to V. */
  function timeTo(a, D, V) {
    const A = IDM[a.group].a * 0.8, up = Math.max(0, (V * V - a.v * a.v) / (2 * A));
    return D < up ? (Math.sqrt(a.v * a.v + 2 * A * D) - a.v) / A : Math.max(0, V - a.v) / A + (D - up) / Math.max(V, a.v);
  }
  /** [s until the one with leave q is at its node's line, at the soonest; s until its rear is out of there, at the latest while it drives on]. */
  const NOT = [-1, Infinity];
  function arrives(q) {
    const b = q.a; let d = b.e.len - b.s, x = b.next, k = 0; if (b.e !== q.e) for (;;) { if (!x?.e || k > 24) return NOT; d += x.e.len; if (x.e === q.e) break; x = b.plan?.[k++]; }
    return [timeTo(b, Math.max(0, d - SL(q.n) - b.len / 2), 13), b.v > 1 ? timeTo(b, d + SL(q.n) + b.len / 2, Math.min(6, VEH[b.kind].vmax * 0.7) /* (a bicycle is never that fast) */) * 1.2 : Infinity];
  }
  /** Reserve a's way through its next node (or node cluster): all or nothing (see the head). Refused because of others, a keeps where (refN) and its path there (refP). */
  function reserve(a, t) {
    if (!a.rs.length && a.next?.e && lanesOf(a.e, a.dir) < 2) { const nl = lanesOf(a.next.e, a.next.dir), s = nl > 1 && sideAfter(a), ln = s ? (s > 0 ? 0 : nl - 1) : undefined; if (ln !== a.next.ln) a.next = { ...a.next, ln }; } // (out of a street of one lane it picks the lane its next turn asks for: there is no time to change it later)
    a.refN = null; const no = (n, P) => { const w = wants.get(a.wantK); if (w?.a === a && t - w.t < 3) w.t = t; /* (the room it waited for is there, somebody crosses: those others leave it the room all the same; full, crossed, full again, a rider out of Tôn Thất Thiệp stood 140 s before Pasteur) */ a.refN = n; a.refP = a.long > ASK - 2 || a.idle > REDS ? Float64Array.from(P) : null; return false; };
    const ch = chainOf(a), strips = a.next?.e ? stripsOf(a, ch) : []; if (strips.length && !stripsFree(a, strips, t)) { a.why = "narrow"; return false; }
    const before = [], behind = [], pace = Math.max(1.5, Math.min(8, desired(a, a.e))); let D = a.e.len - a.s + a.len / 2, clear = 0; // (pace: no faster than it may drive here: out of an alley at 4 m/s it was held to be through in half the time, and cars on the main road braked hard for it)
    const room0 = a.e.len - a.s + a.len / 2 - SL(endNode(a.e, a.dir));
    /** Their ways cross at it.n, but not at the same time: a is out of there before q comes, or q is before a does (never the one here and the other there: each would wait for the other). */
    const inTime = (q, it, k) => {
      const d = D + (k ? it.e.len : 0), [t0, t1] = arrives(q), mixed = (l) => l.some((o) => o.a === q.a);
      if (timeTo(a, d + SL(q.n), pace) + APART < t0 && !mixed(behind)) { before.push(q); return true; }
      if (t1 + APART < timeTo(a, Math.max(0, d - SL(q.n) - a.len), 13) && !mixed(before)) { behind.push(q); return true; }
      return false;
    }; // (clear: s until its rear is out of the box; whoever comes first by then goes first)
    for (let k = 0, far = a.e.len - a.s; k < ch.length; k++) { // (far: m to node n)
      const it = ch[k], n = it.n, P = it.cv.P, R = res.get(n); if (k) far += it.e.len;
      const ol = laneOnto(it.nx, it.lane), kk = lk(it.nx.e, it.nx.dir, ol), l = lanes.get(kk);
      if (ch.length < 2 && g.nodes[n].e.length < 3 && !g.nodes[n].light && Math.abs(it.cv.turn) < TURN) continue; // a gentle bend, no junction: nobody crosses there; a queue behind it is followed, not waited for at a line
      if (R) for (const q of R) if (q.a !== a && (q.ik !== lk(it.e, it.dir, it.lane) || Math.max(Math.abs(q.turn), Math.abs(it.turn) /* (nor turns it back itself before one behind it that has leave: the two held each other for eight minutes in Hà Nội) */) > 2.4 /* (a sharp corner of 125° is none: 2.19 in Hải Phòng; HAIR for motorbikes let one into the circle of another turning back at 2.55 rad: they stood nose to nose for nine minutes) */ || (k && it.cv.mids && q.a.fil && q.a.fil !== a.fil && !(q.a.v > 1 && (q.a.e !== a.e || q.a.s - a.s > (q.a.len + a.len) / 2 + 1)) /* (one well ahead and on the move is followed from whatever place in the lane: with places all over it a turning stream went one by one, 6 s apart, eight in a green, and the queue behind never ended) */)) /* (one ahead in its own lane is followed; not round a hairpin, where its body swings back across, nor from the other file round a corner behind the first line, where both files run into one: two came up abreast there and held each other) */ && !(q.a.stuckOn === a && q.a.idle > 4) && !after(q.a, a) && !(q.k === kk && q.ik === lk(it.e, it.dir, it.lane) && q.a.e === q.out && q.a.v > 1) /* (round a hairpin the one before it in its lane, already driving away on the road they both take: a stream there went one by one, 7 s apart, through a green in Hà Nội) */ && !(q.a.e === q.out && q.a.idle > 4) /* (it stands there and cannot go on for a itself: only its body is in the way then, sweepClear) */ && pathsMeet(P, a, restOf(q), q.a) && !goAlong(a, ch, k, q, kk, far) && !inTime(q, it, k)) { a.why = "conf"; a.by = q.a.id; return no(n, P); }
      if (stuckAhead(a, n, kk, lk(it.e, it.dir, it.lane))) { a.why = "exit"; return false; }
      const w = wants.get(kk), ik = lk(it.e, it.dir, it.lane); if (w && w.a !== a && !a.urgent && (w.a.lk === a.lk ? a.s + a.len / 2 < w.a.s + w.a.len / 2 + 0.5 /* (beside or behind it in its own lane: motorbikes rode past a car at the line and filled the room it waited for, five minutes long) */ : w.ik !== ik || k > 0 /* (two lanes that run into one inside the cluster) */) && !(w.a.next?.e === a.e && w.a.next.dir === a.dir) /* (not to one behind it: it stood in that one's way itself) */ && t - w.t < 3 && (t - w.from) % 30 < (t - w.from > 120 ? 24 : 12) && w.a.idle > a.idle && a.v * a.v / 5 < D - SL(n) - (k ? it.e.len : 0)) { a.why = "lets"; return false; } // (it leaves the room there to one that has waited long for it: else those with a shorter body always fill it, or a link in the cluster is never empty)
      const want = () => { if (a.idle > PLEA && (!w || w.a === a || t - w.t >= 3 || w.a.idle < a.idle)) wants.set((a.wantK = kk), { a, t, ik, from: w?.a === a && t - w.t < 3 ? w.from : t }); };
      if (k + 1 < ch.length) { // (a short link in the cluster: empty, and nobody else's way out of a box into it, but those who drive on through its end)
        const m = endNode(it.nx.e, it.nx.dir), on = (q) => q === a || (!it.cv.mids && !inFile(a, q, it.nx.e)) || (q.idle < 1 && holds(q, m)) || after(q, a); if (l?.some((q) => !on(q)) || resList.some((q) => q.k === kk && !on(q.a))) { want(); a.why = "exit"; if (l?.some((q) => q !== a && (it.cv.mids || inFile(a, q, it.nx.e)) && q.idle > 10)) { a.fullT = t; a.fullE = it.nx.e; } return false; }
      }
      else {
        let f = it.nx.e, fd = it.nx.dir, off = 0, m = endNode(f, fd); const run = [[f, fd, 0]]; // (on over the bends of the road up to the next junction: only there somebody has to stop)
        while (off + f.len < 120) { const o2 = onward(f, fd); if (!o2 || noStand(a, m, { e: o2[0], dir: o2[1] }, 2, { e: f, dir: fd }) /* (too short to wait on: they stand before it) */) break; const [e2, d2] = o2; off += f.len; f = e2; fd = d2; m = endNode(f, fd); run.push([f, fd, off]); }
        const goes = (q) => q === a || (q.v > 2 && !q.slows /* (it may come to stand there) */ && holds(q, m)) || after(q, a), W = []; for (const [x, d, o] of run) for (const q of lanes.get(lk(x, d, openLane(x, d, ol))) || []) if (!goes(q)) W.push([q, o + q.s]); // (W: those there or on their way there who may have to stop at its end; not those with leave to drive on)
        const end = off + f.len - LN(f, fd) - 0.6 /* (where the first one stands: at the painted line, not at the junction's) */, need = it.box + a.len + 1;
        // Place by place across the lane (SLOT of FILE, the middle is ROW): up to where the next one there would come to stand. It asked for the files −1 and 1 alone when riders took any place: at −2 there was always room, and they stood in the junction behind.
        const files = fileOff(it.nx.e), place = (q, off) => (!q.fil || !files ? null : Math.max(-ROW, Math.min(ROW, Math.round(off / (FILE * SLOT))))), spot = (q) => place(q, q.e === it.nx.e ? q.off - laneOff(q.e, q.dir, q.lane) : fileOff(it.nx.e, q.fil)), mine = it.cv.mids ? null : place(a, fileOff(it.nx.e, a.fil)); // (null: it takes the whole lane; out of a turn in the middle too)
        const wide1 = (q) => Math.floor(((a.w + q.w) / 2 + 0.1) / (FILE * SLOT)), inWay = (q) => { const c = spot(q); return c === null || mine === null || Math.abs(c - mine) <= wide1(q); }, free = new Array(2 * ROW + 1).fill(end);
        for (let i = W.length - 1; i >= 0; i--) { const [q, at] = W[i], c = spot(q), h = c === null ? 2 * ROW : wide1(q), top = c === null ? Math.min(...free) : free[c + ROW], rear = (q.v < 2 ? at + q.len / 2 /* (it stands there, however close to the next: rows reckoned a comfortable gap apart filled a road on paper that was half empty) */ : top) - q.len - IDM[q.group].s0 - (q.v < 2 ? 0 : 0.6); /* (those on the move come to stand looser than that) */ for (let k = Math.max(0, (c ?? 0) + ROW - h); k <= Math.min(2 * ROW, (c ?? 0) + ROW + h); k++) free[k] = Math.min(free[k], rear); }
        const V = W.filter(([q]) => inWay(q)); // (one behind the other)
        let room = V.length ? Math.min(V[0][0].v > 2 ? Infinity : V[0][1] - V[0][0].len / 2, mine === null ? Math.min(...free) : free[mine + ROW]) /* (who stands or creeps there may stay where it is) */ : Math.max(end, need);
        const tail = l?.find((q) => q !== a && inWay(q) && !after(q, a)); if (tail && tail.v < (lit(n) ? 2 : 3.5)) room = Math.min(room, tail.s - tail.len / 2); // (whoever stands or crawls right behind the junction is in the way, with leave to go on or without)
        for (const o of [ol - 1, ol + 1]) for (const q of (o >= 0 && lanes.get(lk(it.nx.e, it.nx.dir, o))) || []) if (q.v < 2 && q.s < need + q.len && Math.abs(q.off - laneOff(it.nx.e, it.nx.dir, ol) - (a.fil ? fileOff(it.nx.e, a.fil) : 0)) < (q.w + a.w) / 2) room = Math.min(room, q.s - q.len / 2); // (on its way to the lane beside, its body still in this one)
        if (R) for (const q of R) if (q.k === kk && inWay(q.a) && !l?.includes(q.a) && !goes(q.a)) room -= q.a.len + QUEUE; // (not in the list of that lane: on the way there, or in it since this very step)
        if (room < need) { want(); a.why = "exit"; if (l?.some((q) => q !== a && (it.cv.mids || inFile(a, q, it.nx.e)) && q.idle > 10)) { a.fullT = t; a.fullE = it.nx.e; } return false; }
      }
      // another junction's light inside the cluster, with no room to wait before it: only when it lets a through as a gets there
      const own = g.nodes[n].light; if (k && !a.urgent && lit(n) /* (or an officer's) */ && !(own && own.group === g.nodes[startNode(it.e, it.dir)].zone)) { let m = a.e.len - a.s; for (let j = 1; j < k; j++) m += ch[j].e.len; const at = t + timeTo(a, m, Math.min(ch.some((c) => Math.abs(c.cv.turn) > TURN) ? 6 : 9, desired(a, a.e))) * 1.2 + 1; /* (no faster than it may drive here; between the soonest, speeding up to 16 m/s, and this it gets there) */ if (light(n, it.e.id, Math.min(at, Math.max(at - SURE, t + timeTo(a, Math.max(0, m - SL(n)), 16) * 0.8))) !== "green" || light(n, it.e.id, at + it.e.len / 6) === "red") { a.why = "light"; return false; } }
      if (k) D += it.e.len; clear = timeTo(a, D + SL(n), pace);
      // one that has waited long at a side road's line is let in by those who can stop for it at ease (their own choice: nobody is made to brake)
      // a priority vehicle on an urgent task coming to it goes first, lights or none (art. 27(2), (5)); of two, by their order
      if (prio) for (const q of prio.at.get(n) || []) {
        if (q.a === a || (q.e === it.e && q.dir === it.dir) || !q.nx?.e || (a.urgent && a.urgent <= q.a.urgent) || holds(q.a, n) || q.dist / Math.max(q.a.v, 6) > clear + 5) continue;
        if (q.nx.e === it.nx.e || pathsMeet(P, a, (q.cv ||= curveFor({}, q.e, q.dir, q.lane, q.nx, q.a)).P, q.a)) { a.why = "prio"; return false; }
      }
      if (a.urgent) { if (!sweepClear(a, it)) return false; continue; }
      const pq = pleaAt(n, t), pl = pq?.a; if (pl && pl !== a && pl.idle > a.idle && (pl.why === "conf" || (pl.why === "exit" && t - pl.fullT > 10) || !STAYS.has(pl.why)) /* (not one that cannot go anyway; its way out taken for a moment by one who passes is no such thing: two slipped in each time, and a car at the head of its lane in Pasteur stood through four greens) */ && a.v * a.v / 6 < room0 /* (its own line is before the first node, wherever in the cluster they meet: a stream at 40 km/h never let in an ambulance that had stood beside it for two minutes) */ && (pl.lk !== a.lk || a.s + a.len / 2 < pl.s + pl.len / 2 + 0.5) /* (nor past it from behind in its own lane) */ && pathsMeet(P, a, pq.P, pl)) { a.why = "lets"; a.by = pl.id; return no(n, P); }
      if (!lit(n)) for (const q of appr.get(n) || []) {
        const o = q.a;
        if (((pl === a || pl?.lk === a.lk) && (q.dist > o.v * o.v / 3.5 + Math.min(3, o.v / 2) || (o.v < 1 && !holds(o, n)) /* (it stands at its line without leave, for whatever reason: a goes) */)) || notComing(o, a, n)) continue; // (it lets a in, or the one beside a; who creeps up needs no 3 m more: on a street where all creep nobody ever let one in, 260 s at a side street; also from its line, where it stands for that; a side street in Hà Nội waited eight minutes for those who had stopped for it)
        if (o === a || (holds(o, n) && !q.far) || (q.e === it.e && q.dir === it.dir) || q.eta > clear + Math.max(3, o.v / 4) /* (it is told that the way is free before it has to slow down for it: from 18 m/s that begins 74 m before the line) */ || !q.nx?.e) continue;
        if (yieldsTo(a, it.e, it.dir, o, q.e, q.dir, n) && (q.far || q.nx.e === it.nx.e || pathsMeet(P, a, wayOf(q).P, o) || (ch.length > 1 && ch.some((c) => c !== it && (appr.get(c.n) || []).some((u) => u.a === o && u.nx?.e && u.e !== c.e && pathsMeet(c.cv.P, a, wayOf(u).P, o)))))) { a.why = "yield"; a.by = o.id; return no(n, P); } // (a cluster is one junction: way owed at one of its nodes is given where the two meet, at another)
      }
      // turning left at a light: give way to the oncoming traffic going straight on or right (Law 36/2024/QH15 art. 15(3))
      if (lit(n) && it.cv.turn > TURN) for (const q of appr.get(n) || []) { // (the oncoming one at the line before a has cleared the box)
        const o = q.a; if (o === a || (holds(o, n) && !q.far) || q.eta > clear || !q.nx?.e || q.e === it.e || Math.cos(outHeading(q.e, n) - outHeading(it.e, n)) > -0.7 || light(n, q.e.id, t) === "red" || wayOf(q).turn > TURN || (pl === a && q.dist > o.v * o.v / 3.5 + Math.min(3, o.v / 2)) || notComing(o, a, n)) continue;
        if (q.nx.e === it.nx.e || pathsMeet(P, a, wayOf(q).P, o)) { a.why = "left"; return no(n, P); }
      }
      if (!sweepClear(a, it)) return no(n, P);
    }
    if (strips.length) claim(a, strips);
    for (const it of ch) {
      const n = it.n, R = res.get(n) || [], q = { a, since: t, P: Float64Array.from(it.cv.P), k: lk(it.nx.e, it.nx.dir, laneOnto(it.nx, it.lane)), ik: lk(it.e, it.dir, it.lane), let: pleaAt(it.n, t)?.a === a, n, e: it.e, out: it.nx.e, mids: it.cv.mids, turn: it.turn /* (of this bend, not of the whole junction: back over a wide median is two corners, no hairpin) */, chain: it !== ch[0] };
      q.x0 = q.y0 = Infinity; q.x1 = q.y1 = -Infinity;
      for (let i = 0; i < 14; i += 2) { q.x0 = Math.min(q.x0, q.P[i]); q.x1 = Math.max(q.x1, q.P[i]); q.y0 = Math.min(q.y0, q.P[i + 1]); q.y1 = Math.max(q.y1, q.P[i + 1]); }
      R.push(q); res.set(n, R); resList.push(q); a.rs.push(q);
      for (const o of before) if (o.n === n) (o.first ||= []).push(q);
      q.first = behind.filter((o) => o.n === n); if (!q.first.length) q.first = null;
      const N = g.nodes[n], gk = Math.floor(N.x / RC) * 65536 + Math.floor(N.y / RC); (resGrid.get(gk) || resGrid.set(gk, []).get(gk)).push(q);
    }
    return true;
  }
  const holds = (a, n) => { for (const q of a.rs) if (q.n === n) return true; return false; };
  /** a, who has waited over PLEA s, asks to be let through at every node it has to cross (its leave is for all of them at once, and those who let it in at one filled the next). */
  function pleads(a, t) { for (const it of chainOf(a)) { const p = pleaAt(it.n, t); if (!p || p.a === a || p.a.idle < a.idle) { const r = plea.get(it.n); plea.set(it.n, { a, P: Float64Array.from(it.cv.P), t, from: r?.a === a && t - r.t < 3 ? r.from : t }); } } }
  /** Need a not give way to o at node n? Who stands behind others, or has itself been refused and has stood there less long than a, is not coming (drivers settle it so, by hand). The duty to yield alone is lifted: never a taken crossing, a full way out or a body in the way. */
  /** Does b stand behind a, or behind one who does? (Whatever leave it has, it is not in a's way.) */
  const after = (b, a) => { for (let k = 0; k < 6 && b && b.idle > 2; k++) { b = b.behind; if (b === a) return true; } return false; };
  const STAYS = new Set(["swing", "sweep", "exit", "narrow", "light", "conf"]); // (refused by what is in its way, not by a duty: somebody crosses, it lets those here out first, a body stands there, its way out is full)
  const notComing = (o, a, n) => o.idle > 2 && (STAYS.has(o.why) || o.why === "lets" /* (it lets another in: each of two gave way to the other) */ ||  (endNode(o.e, o.dir) === n && (o.nose || !atHead(o, n))) || (a.idle > 6 && a.idle > o.idle && !holds(o, n)));
  /** The next one ahead in a's lane, in whichever place across it, that has leave too and whose way meets a's in the turn. */
  const before = (a, n) => { const l = lanes.get(a.lk); for (let i = a.li + 1; l[i] && l[i].e === a.e && l[i].s - a.s < 12; i++) if (holds(l[i], n) && meet(a, l[i])) return l[i]; return null; };
  /** Is nobody before a in its lane but those on their way through node n? (Who stands beside it, a motorbike by a car, is not before it: each waited for the other.) */
  function atHead(a, n) {
    const L = lanes.get(a.lk), side = (q) => q && q.e === a.e && holds(q, n) && meet(a, q) && Math.abs(q.s - a.s) < (q.len + a.len) / 2 + 0.5 && !(q.s < a.s && (q.nose || Math.abs(q.off - a.off) < (q.w + a.w) / 2)) /* (one with leave that waits behind a, not beside it: neither went on, five minutes in TP.HCM) */;
    for (const d of [-1, 1]) for (let i = a.li + d; L[i] && Math.abs(L[i].s - a.s) < 3; i += d) if (side(L[i])) return false; // (two abreast in one lane whose ways meet in the turn: one after the other)
    for (let l = L, i = a.li + 1; i < l.length; i++) { const q = l[i]; if (!inFile(a, q, a.e)) continue; if (q.e !== a.e || holds(q, n)) return true; if (q.s - a.s >= (q.len + a.len) / 2 || Math.abs(q.off - a.off) < (q.w + a.w) / 2) return false; }
    return true;
  }
  /** Does one who went before a from the same lane by the same way stand in junction n, over its line (a long body held up in the turn)? Nobody follows it in. */
  const stuckAhead = (a, n, k, ik) => !!res.get(n)?.some((q) => q.a !== a && q.k === k && q.ik === ik && (q.mids || inFile(a, q.a, q.out)) && q.a.v < 0.5 && q.a.idle > 1 && (q.a.e !== q.e || q.a.s + q.a.len / 2 > q.e.len - SL(n)) && !after(q.a, a));
  /** Is somebody on his way over the junction into the other file of a's lane? That room is promised: nobody moves over into it (one that stood there did, and a scooter was left with its tail in the junction). */
  const promised = (a) => resList.some((q) => q.k === a.lk && q.a.e !== a.e && q.a.fil !== a.fil);
  /** Is b on a's way ahead, on its next edge or a few short ones on? */
  const follows = (a, b) => [a.next, ...(a.plan || []).slice(0, 3)].some((x) => x?.e === b.e && x.dir === b.dir);
  /** Is b the one of the two that makes room? (Where each has done it for the other, the older one goes on.) */
  const gives1 = (b, a, t) => b.gave === a && b.hold > t - GAVE, givesTo = (b, a, t) => gives1(b, a, t) && !(gives1(a, b, t) && a.id < b.id);
  /** Before a junction it has no leave for yet. */
  const noLeave = (q) => !q.rs.length && q.e.len - q.s < 45;
  const over = (q) => q.e.len - q.s - q.len / 2 < lineAt(q, endNode(q.e, q.dir), q.e, q.dir) - 0.3; // its nose stands over its line
  /** Has the way out of the junction a holds filled up with standing vehicles? */
  const filledUp = (a) => a.rs.some((q) => {
    if (stuckAhead(a, q.n, q.k, q.ik)) return true;
    let f = q.out, fd = q.k & 16 ? 1 : -1, off = 0, l = null; // (on over the bends of the road, as reserve measured the room)
    for (let o; !(l = lanes.get(lk(f, fd, openLane(f, fd, q.k & 15)))?.find((x) => q.mids || inOr(a, x, f))) && off < 40 && (o = onward(f, fd)); [f, fd] = o) off += f.len;
    if (!l || l === a || l.state === "out") return false;
    const m = endNode(f, fd), rear = l.v < 1 || (l.slows && l.v < 5) ? l.s - l.len / 2 + l.v * l.v / 4 /* (where it comes to stand) */ : isJunction(m) && !holds(l, m) ? f.len - LN(f, fd) - 0.6 - l.len /* (it has no leave to go on, or lost it: where it will stop) */ : Infinity;
    let ahead = 0; if (rear < Infinity) for (const o of res.get(q.n) || []) if (o.a !== a && o.k === q.k && o.ik === q.ik && o.a.e === a.e && o.a.s > a.s && inFile(a, o.a, f)) ahead += o.a.len + QUEUE; // (those before it in its own lane go in first and take of that room: a cargo bike in TP.HCM stood in the junction behind one that had got its leave after it)
    return off + rear - ahead < outOf(q.n, q.out) + a.len + 1;
  });
  /** Can a, moved over to the side, slide back into its lane where it stands? */
  function clearLane(a) {
    const off = home(a, a.e, a.dir, a.lane) + a.sub; if (Math.abs(a.off - off) <= 0.3) return true;
    posAt(a, a.e, a.dir, a.s, off, tmp); probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2]; return !blocked(a);
  }
  /** Is a's body clear of everyone along its turn (on the curve, then to the box exit), but those behind it in its lane? */
  function sweepClear(a, it) {
    // a body turning swings over the place where those coming out of that road will stop at their line (a long one, or a car into a narrow street): it lets them come up and out first (a car takes only those as good as there: Cần Thơ, a motorbike rolled its last 0.4 m into the way of a car that had its leave, and both stood)
    if (!a.fil && !it.nx.e.oneway && Math.abs(it.cv.turn) > 0.3) for (let ln = 0; ln < lanesOf(it.nx.e, -it.nx.dir); ln++) for (const q of lanes.get(lk(it.nx.e, -it.nx.dir, ln)) || []) {
      const e = q.e, d = e.len - q.s - LN(e, q.dir) - q.len / 2; if (d < -0.5 || d > (a.group === "big" ? 40 : 2 + q.v * 2) || holds(q, it.n)) continue;
      pointAt(e, e.len - LN(e, q.dir) - q.len / 2, q.dir, q.off, tmp); const at = { x: tmp[0], y: tmp[1], h: tmp[2], len: q.len, w: q.w }, sw = { len: a.len, w: a.w };
      for (let i = 0; i <= 8; i++) { onCurve(it.cv, i / 8, tmp); sw.x = tmp[0]; sw.y = tmp[1]; sw.h = tmp[2]; if (boxesOverlap(sw, at, GAP)) { a.why = "swing"; return false; } }
    }
    const cv = it.cv, d = SL(it.n), ol = laneOnto(it.nx, it.lane), sw = { x: 0, y: 0, h: 0, len: a.len, w: a.w }, rr = (a.len + a.w) / 2 + REACH, bent = Math.abs(cv.turn) > 2, ki = lk(it.e, it.dir, it.lane), ko = lk(cv.outE, cv.outDir, ol);
    for (let i = 0; i <= 10; i++) {
      if (i <= 8) onCurve(cv, i / 8, tmp); else pointAt(cv.outE, Math.min(cv.outE.len, cv.c + ((d + a.len / 2 - cv.c) * (i - 8)) / 2), cv.outDir, homeAt(a, cv.outE, cv.outDir, ol, cv.mids), tmp);
      sw.x = tmp[0]; sw.y = tmp[1]; sw.h = tmp[2];
      for (let x = Math.floor((sw.x - rr) / CELL), x1 = Math.floor((sw.x + rr) / CELL); x <= x1; x++) for (let y = Math.floor((sw.y - rr) / CELL), y1 = Math.floor((sw.y + rr) / CELL); y <= y1; y++) {
        const l = cells.get(x * 65536 + y);
        if (l) for (const q of l) if (q !== a && !after(q, a) && !(q.lk === a.lk && (q.s < a.s || (q.s === a.s && q.id > a.id) /* (side by side at one line: one of them first) */ || !meet(a, q))) /* (beside it in the other file: they go on side by side) */ && !(!bent && q.e !== a.e && q.next?.e === a.e && q.next.dir === a.dir) /* (behind it, on the road before) */ && !(q.v > 1 && !bent && (q.lk === ko || (q.lk === ki && holds(q, it.n) && q.next?.e === cv.outE && (q.e !== a.e || q.s > a.s)))) /* (it drives on ahead in a's own lane or in the one a goes to: a follows) */ && meets(q.e, a.e, sw.x, sw.y) && boxesOverlap(sw, q, GAP)) { a.why = q.v > 1 ? "conf" /* (it drives through: letting a in helps) */ : "sweep"; a.by = q.id; return false; }
      }
    }
    return true;
  }
  function release(a, q) {
    const R = res.get(q.n);
    R.splice(R.indexOf(q), 1); resList.splice(resList.indexOf(q), 1);
    const N = g.nodes[q.n], l = resGrid.get(Math.floor(N.x / RC) * 65536 + Math.floor(N.y / RC)); l.splice(l.indexOf(q), 1);
    a.rs.splice(a.rs.indexOf(q), 1);
  }
  /** The nearest one ahead of a on edge e, dir, lanes lane−1…lane+1 that overlaps it sideways (at offset off) → gap, v. */
  const LEAD0 = { gap: Infinity, v: 0, q: null };
  function leaderNear(a, off, lane, behind = false, room = a.group === "bike" ? beside_(a.v * a.keeps) : 0.25) {
    LEAD0.gap = Infinity; LEAD0.v = 0; LEAD0.q = null;
    const nl = lanesOf(a.e, a.dir);
    for (let ln = Math.max(0, lane - 1); ln <= Math.min(nl - 1, lane + 1); ln++) {
      const l = lanes.get(lk(a.e, a.dir, ln));
      if (!l) continue;
      let lo = 0, hi = l.length; // (sorted by s: the first past a.s, then outward to the nearest that overlaps sideways)
      while (lo < hi) { const m = (lo + hi) >> 1; if (l[m].s <= a.s) lo = m + 1; else hi = m; }
      for (let i = behind ? lo - 1 : lo; behind ? i >= 0 : i < l.length; i += behind ? -1 : 1) {
        const q = l[i];
        if (q === a || (behind && q.s >= a.s) || Math.abs(q.off - off) >= (q.w + a.w) / 2 + room + (a.group === "bike" && q.group === "car" ? MIRROR : 0)) continue;
        // (one that moved on to another edge earlier this step: ahead by a's rest of the edge plus its s on a's next edge;
        // on any other edge it is out of a's way. Its stale s read as a body touching a's front: a stop from speed)
        if (q.e !== a.e) { if (behind || q.e !== a.next?.e) continue; const gp = a.e.len - a.s + q.s - (q.len + a.len) / 2; if (gp < LEAD0.gap) { LEAD0.gap = gp; LEAD0.v = q.v; LEAD0.q = q; } break; }
        const gp = Math.abs(q.s - a.s) - (q.len + a.len) / 2;
        if (gp < LEAD0.gap) { LEAD0.gap = gp; LEAD0.v = q.v; LEAD0.q = q; }
        break;
      }
    }
    return LEAD0;
  }

  /** Rides somebody in lane ln so close that a, on its way over to offset to, comes up behind them (the other file of that lane: at `to` itself it is free)? */
  const across = (a, ln, to) => [a.lane, ln].some((l) => lanes.get(lk(a.e, a.dir, l))?.some((q) => q !== a && !(a.group === "bike" && a.idle > 4 && q.idle > 4 && Math.abs(q.off - a.off) < (q.w + a.w) / 2) /* (both stand: a walks its motorbike out sideways from behind the one that waits, and rides past) */ && q.s >= a.s && q.s - a.s - (q.len + a.len) / 2 < Math.max(1, a.v * 0.8) && Math.min(a.off, to) - (q.w + a.w) / 2 < q.off && q.off < Math.max(a.off, to) + (q.w + a.w) / 2));

  /** The first one on (e, dir) in a's way as it comes in on lane ln: in its lane, or half out of the one beside it. */
  const firstOn = (a, e, dir, ln, mids, more) => {
    let q = lanes.get(lk(e, dir, ln))?.find((o) => mids || inFile(a, o, e, more)); if (!a.fil || e.shared) return q; const y = home(a, e, dir, ln);
    for (const l of [ln - 1, ln + 1]) if (l >= 0) { const o = lanes.get(lk(e, dir, l))?.find((o) => o.e === e && Math.abs(o.off - y) < (o.w + a.w) / 2 + more); if (o && (!q || o.s < q.s)) q = o; }
    return q;
  };
  /** "Điền vào chỗ trống": the place across the carriageway where a motorbike gets on best: what the free way ahead of each lets it drive, less what it costs to go over there. The one rule from an empty road (nobody
   *  ahead: it stays) to a jam (a hand's breadth between them). It keeps to the lanes its way on allows. → its new lane and place in it, or nothing. */
  function fillIn(a, e, nl, v0, ok, side) {
    const go = (L) => Math.min(v0, L.q ? Math.max(0, L.v + (L.gap - 0.3) / 1.2) : v0), L0 = leaderNear(a, a.off, a.lane), own = go(L0); if (!side && (own > v0 * 0.85 || L0.gap > 25)) return;
    let best = 0, lane = 0, fil = 0; const W = laneW(e), room = (v, ahead) => 0.1 + 0.1 * v + 0.05 * v * v + Math.max(0, v - ahead) ** 2 / 4; // (m: a hand's breadth at a creep, 4 m at 30 km/h; ours)
    for (let ln = Math.max(0, a.lane - 1); ln <= Math.min(nl - 1, a.lane + 1); ln++) if (ok(ln)) {
      const c = laneOff(e, a.dir, ln);
      for (let k = -Math.floor((W / 2 - 0.46) / (FILE * SLOT)); k * SLOT * FILE <= W / 2 - 0.46; k++) {
        const y = c + k * SLOT * FILE, d = Math.abs(y - a.off); if (d < 0.1 || d > 2.2) continue;
        const L = leaderNear(a, y, ln); if (L.q && L.gap < room(a.v, L.v)) continue; const win = go(L) - own - 0.2 - 0.35 * d - side * 1.2 * (y - a.off); if (win <= best) continue; // (side: it turns there soon, 1 left, −1 right, and works its way over to that side)
        const b = leaderNear(a, y, ln, true); if (b.q && b.gap < room(b.v, a.v)) continue; // (the one behind there can ease off for it)
        if (across(a, ln, y)) continue;
        best = win; lane = ln; fil = k * SLOT;
      }
    }
    if (best) { a.lane = lane; a.fil = fil || 1e-6; a.cv = a.cvN = undefined; a.lcT = 0; }
  }
  const way = createMakeWay({ agents, lanes, lk, endNode });
  function step(dt, t, focus, obstacles = [], view = null) {
    const ev = [];
    if (dt <= 0) return ev;
    if (Math.abs(t - waysAt) > 60) { ways.clear(); waysAt = t; }
    now = t; hour = view?.hour ?? vnHour(t + lights); police?.step(t, hour, view); checks?.step(t, hour, view); eyes = view; calls.step(dt); dt = Math.min(dt, maxDt); // ponytail: one clamp; a long hitch slows the traffic instead of tunnelling through
    man = view?.human || null; rashes.length = 0; if (man || bumped) { bumped = false; for (const a of [...agents]) { if (a.crash) struck(a, t); else if (a.rash > t) rashes.push(a); } }
    // lanes: (edge, dir, lane) → agents sorted by s (the maps and their lists live across steps: emptied, not rebuilt)
    for (const l of used) l.length = 0;
    used.length = 0;
    for (const l of usedC) l.length = 0;
    usedC.length = 0;
    for (const a of agents) cellOf(a);
    for (const e of closed) delete e.shut; closed.length = 0; for (const { shut } of obstacles) for (const q of shut || []) { const e = g.edges[q.id]; if (e && e.len === q.len && e.pts[0] === q.x && e.pts[1] === q.y) { e.shut = q.no; closed.push(e); } } // (lanes with a wall in them, by the road of the graph they were found on: a tile has another graph, with other numbers)
    wrecks = pass.begin(obstacles); obst = obstacles; const wet = obstacles.some((o) => o.wet);
    for (const a of agents) put(lanes, (a.lk = lk(a.e, a.dir, a.lane)), a);
    const nl = used.length;
    for (let j = 0; j < nl; j++) { const l = used[j]; if (l.length > 1) l.sort(byS); for (let i = 0; i < l.length; i++) l[i].li = i; }
    // who approaches which node (for giving way): eta to the stop line
    for (const a of agents) {
      const rem = a.e.len - a.s;
      const far = Math.max(PREP, a.v * (a.v > 14 ? 13 : SEEN)); /* (over 50 km/h from farther: a bicycle takes 8 s to get to the main road and over it) */ if (rem > far) continue;
      if (!a.next) a.next = chooseNext(a); // (known to those giving way)
      a.etaL = Math.max(0, rem - LN(a.e, a.dir)) / Math.max(a.v, 0.5);
      // on through the junctions within reach (its ways on are planned that far): a side road sees it come from beyond the last one
      let e = a.e, dir = a.dir, lane = a.lane, nx = a.next, d = rem;
      for (let k = 0; k < 6; k++) {
        const n = endNode(e, dir), l = LN(e, dir); put(appr, n, { a, e, dir, lane, nx, dist: d - l - a.len / 2, eta: k ? timeTo(a, Math.max(0, d - l), 13) : a.v < 0.5 ? a.etaL : timeTo(a, Math.max(0, d - l), 13), far: k > 0, cv: null });
        if (!nx?.e || (d += nx.e.len) > far || (a.v < 1 && !a.rs.length)) break; // (one that waits for its turn at this junction is not yet on its way to the next)
        a.plan = a.plan || []; planAt(a, k, nx, lane);
        lane = laneOnto(nx, lane); e = nx.e; dir = nx.dir; nx = a.plan[k];
      }
    }
    prio = way.begin(dt) ? way : null;
    /** The one ahead moves first: what is measured to it is the room there is. (The whole queue as a list, not one call within another: 1,500 in a jam in Hải Phòng were more than the stack holds, and the traffic stopped for good.) */
    const drive = (a) => {
      const file = [];
      for (let q = a; q && q.going !== t;) {
        q.going = t; // (it has moved already, before one behind it)
        if (q.leaving === "next") { q.alpha = 0; break; } // (drawn once more where it went over, till the next one's list has it)
        if (q.upTo >= t) break; // (it came over from next door within this very step, and has moved there)
        file.push(q); const l = lanes.get(q.lk), o = l?.[l.indexOf(q) + 1] || (q.next?.e && lanes.get(lk(q.next.e, q.next.dir, outLane(q, q.next)))?.[0]); q = o && Math.hypot(o.x - q.x, o.y - q.y) < 40 ? o : null;
      }
      while (file.length) move(file.pop());
    };
    const move = (a) => {
      const P = IDM[a.group], e = a.e, rem = e.len - a.s, n = endNode(e, a.dir), deg = g.nodes[n].e.length;
      if (a.lead) { // (one of a convoy: the leader's way is its way; left behind, it is a common vehicle again)
        if (a.lead.state === "out" || !a.lead.urgent || Math.hypot(a.lead.x - a.x, a.lead.y - a.y) > 200) { a.lead = undefined; a.ends = true; }
        else if (a.next?.e && !a.rs.length) { const w = ledTo(a, n); if (w && w.e !== a.next.e) a.next = a.plan = null; }
      }
      if (a.ends && a.v <= fit(e, limitOf(e, a.group, a.dir, a.s, VEH[a.kind].id, hour)) && (e.oneway || a.off >= 0)) a.urgent = a.ends = undefined; // (first back within the limit, and on its own side of the road)
      const prep = Math.max(PREP, asks(a.v) + 45); if (!a.next && rem < prep) a.next = chooseNext(a);
      if (a.next?.e && rem < 60) curveOf(a);
      if (a.cvOut && a.s >= BROAD) a.cvOut = false; if (a.shy && a.s > a.shy[3] + SHY) a.shy = null; // (off the curve on the out edge)
      const round = !!man && (a.x - man.x) ** 2 + (a.y - man.y) ** 2 < man.r ** 2; // (somebody may see its mistakes)
      const nlan = lanesOf(e, a.dir), stay = a.call ? calls.stopOf(a) : null, W = prio && !a.urgent ? prio.way(a) : null; // (W: a priority vehicle on an urgent task comes: art. 27(5))
      let v0 = wrecks ? Math.min(desired(a, e), pass.steer(a, dt)) : desired(a, e);
      if (W) v0 = Math.min(v0, Math.max(a.v - 2.5 * dt, a.rs.length ? 8 : prio.speed(a, W, SL(startNode(e, a.dir)) + a.len / 2 + W.u.len + 2)));
      else if (a.urgent && a.off < laneOff(e, a.dir, a.lane) - 0.5) v0 = Math.min(v0, 9); // (past the others)
      if (a.led && !a.rs.length) { const back = Math.max(0, ...a.led.map((b) => (b.lead === a ? Math.hypot(b.x - a.x, b.y - a.y) : 0))); if (back > 30) v0 = Math.min(v0, Math.max(back > 60 ? 0 : 3, a.v - 2 * dt)); } // (it waits for those it leads)
      if (a.ease && a.ease[0] > t && !a.rs.length) v0 = Math.min(v0, Math.max(a.ease[1], a.v - 2.5 * dt)); // (a slow rider asks into its lane toward the kerb: it eases off for them)
      a.lcT += dt;
      // before a turn, lane by lane toward the lane nearest it (Law 36/2024/QH15 art. 15(2)): the inner lane (0) for a
      // left turn, the kerb lane for a right turn; when the gaps there are safe and the line is still far enough off
      const near = nlan > 1 && a.next?.e && rem < prep && (e.len >= LINK || !a.plan?.length), // (on a short link inside a junction the lane was chosen before it)
         held = near && holds(a, n); if (near && !held) planOn(a);
      let tv = near ? turnOf(a) : 0;
      const back = Math.max(LN(e, a.dir) + a.len / 2 + 1.5, CURVE + 2 + (LANE_W / LAT[a.group]) * 1.5); // (m before the node: where it can still change lane from standing)
      const fits = () => (e.len < LINK && a.from ? laneFits(a.from[1], a.from[2], turnOf(a, a.from[0], a.next, 0, a.from[3])) : fitsIn(e, a.dir, a.lane, tv)); // (on a short link inside a junction: the whole turn, from the lane it came in)
      let back0 = false; // (this step it gave up the lane for its turn: it asks for the junction in the next one, by a way that suits the lane it is in; Hải Phòng: it turned right out of the left lane)
      let late = false; // (its turn asks for another lane than the one it is in: slowly, and not into the junction before it is there)
      if (near && !held && rem < Math.max(LN(e, a.dir), SL(n)) + asks(a.v) + 14 /* (before it asks for the junction, below: once it has leave it changes neither lane nor way) */ && !fits()) { // too late for that lane: on from the one it is in
        const was = [a.next, a.plan]; let ok = false;
        for (let k = 0; k < 8 && !ok; k++) { a.plan = null; a.next = wayOn(a, e, a.dir, outHeading(e, n) + Math.PI); if (!a.next.e) break; planOn(a); tv = turnOf(a); ok = fits(); }
        if (!ok && a.next?.e) {
          const all = waysOn(g, e, a.dir, VEH[a.kind].id, a.group, hour).filter((w) => ([a.next, ...a.plan] = w.path, tv = w.turn, fits()) && (!g.mapped || w.path.every((q) => leadsOn(q.e, q.dir, a.kind)))), to = (w) => calls.from(a, w.path.at(-1)), way = a.call?.goal ? all.filter((w) => to(w) < Infinity).sort((x, y) => to(x) - to(y))[0] : all[0]; // (every way there is, not only the likely ones)
          if (way) { [a.next, ...a.plan] = way.path; tv = way.turn; ok = true; }
          else { [a.next, a.plan] = was; tv = turnOf(a); late = rem > back - 1 && (a.lateT || 0) < LATE; } // (no way on suits its lane: it moves over if a gap comes, else all the lanes go the one way there is)
        }
      }
      const slowK = a.group === "bike" && nlan > 1 && (WHO[VEH[a.kind].id]?.includes("nonmotor") || (nlan === 2 && leaderNear(a, home(a, e, a.dir, 1), 1).gap > 30)), sd = (near ? sideOf(tv) || sideAfter(a) : 0) || (a.call && nlan > 1 ? sideCalled(a) : 0), outer = (on) => { for (let l = nlan - 1; on && l > 0; l--) if (!turnsOff(e, a.dir, l)) return l; return nlan - 1; } /* (the lane nearest the kerb that leads its way: straight on past a lane for turning right only, it does not move into that and out again) */, onto = near && !sd && turnsOff(e, a.dir, a.lane) ? Array.from({ length: nlan }, (_, l) => l).filter((l) => !turnsOff(e, a.dir, l)).sort((p, q) => Math.abs(p - a.lane) - Math.abs(q - a.lane))[0] ?? -1 : -1, wish = W || a.pull || (stay && a.lane === nlan - 1) || (!near && slowK && a.next?.e && rem < prep && (sideOf(turnOf(a)) || sideAfter(a)) > 0) ? a.lane : sd > 0 ? 0 : sd < 0 ? nlan - 1 : stay ? nlan - 1 : onto >= 0 ? onto : a.urgent ? 0 : slowK ? outer(near && !sd) : -1, out = e.shut && openLane(e, a.dir, a.lane) !== a.lane, want = e.shut && (out || wish >= 0) ? openLane(e, a.dir, wish >= 0 ? wish : a.lane) : wish; // (out of a lane that is shut, anywhere on the way; bicycles keep to the kerb lane, art. 13(3), and motorbikes where there are two and it is free; where it is full they use both, else half the road stood empty beside the queue; of three or more they leave the inner one free)
      const away = nlan > 1 && !e.shared && !a.dodge && !a.pull && !W && !a.urgent && !a.cvOut && !a.sub ? Math.abs(a.off - laneOff(e, a.dir, a.lane)) - laneW(e) / 2 : -1; // (> 0: not in the lane it changes to yet)
      if (away > 0.1 && a.lcT > Math.max(2, laneW(e) / 2 / LAT[a.group] + 0.3) /* (a coach needs 2.3 s to the line between them; given 2 it went back each time and never changed its lane) */ && !a.rs.length) { let l = a.lane; for (let k = 0; k < nlan; k++) if (Math.abs(a.off - laneOff(e, a.dir, k)) < Math.abs(a.off - laneOff(e, a.dir, l))) l = k; if (near && sd && want >= 0 && Math.abs(a.lane - want) < Math.abs(l - want) && (a.lateT || 0) < LATE) late = rem > back - 1; /* (its turn is from the lane it moves to: it waits for that one) */ else { a.lane = l; a.lcT = 0; back0 = near && !!sd && l !== want; } } // (somebody rides beside it all the time: it stays in the lane it is in; else it took the junction from the other lane, right through that one)
      a.lateT = late && a.v < 0.3 ? (a.lateT || 0) + dt : late || a.lateT > LATE ? a.lateT : 0; // (no gap came and no other way: it goes on from here, never stands for ever)
      if (want >= 0 && !held && a.lane !== want && !a.dodge && rem > LN(e, a.dir) + a.len / 2 + 1 && rem - CURVE - 2 > (LANE_W / LAT[a.group]) * (a.v + 0.5) && a.s > Math.min(SL(startNode(e, a.dir)), 20) + a.len && a.lcT > 1.5 && !a.cvOut && Math.abs(a.off - home(a, e, a.dir, a.lane)) < 0.05) {
        const ln = a.lane + Math.sign(want - a.lane), to = home(a, e, a.dir, ln); let first = false; // (it is ahead of the one beside it: that one falls back)
        const L = { ...leaderNear(a, to, ln) }, free = L.gap > (L.v > a.v + 1 && a.v < 8 ? 1 : Math.max(3, a.v * 0.8, easyGap(a.v, L.v))) /* (one that has just come past pulls away) */ && !across(a, ln, to), bk = leaderNear(a, to, ln, true);
        if (free && (!bk.q || bk.gap > (sd && a.v < 1 && bk.v < 0.6 ? 0.8 /* (both stand, and that one lets it in) */ : Math.max(3, bk.v, easyGap(bk.v, a.v))))) { a.lane = ln; a.lcT = 0; }
        else if (slowK && !sd) { if (free) { bk.q.ease = [t + 1, Math.max(1, a.v - 1.5)]; first = bk.q.s < a.s; } }
        else if (sd) { if (bk.q && bk.gap < Math.max(3, bk.v, easyGap(bk.v, a.v))) bk.q.ease = [t + 1, Math.max(0.5, a.v - 1.5)]; /* (one that asks into the lane for its turn is let in) */ if (!free && L.q) v0 = Math.min(v0, Math.max(L.v - 1.5, a.v - 1.5 * dt, 1)); } // (and falls back behind one that is ahead there or beside it: they rode abreast to the line)
        if (a.lane !== ln && a.s > SL(startNode(e, a.dir)) + 15 /* (not right behind a junction: those with leave to cross need the room) */ && L.q && L.v < 2.2 && L.gap < 6 && WHO[VEH[a.kind].id]?.includes("nonmotor")) v0 = Math.min(v0, Math.max(0.1, a.v - 2 * dt)); // (a bicycle does not ride past the queue in its lane: it stops beside it and joins it when it moves, art. 13(3))
        if (a.lane !== ln && slowK && !sd && !first) v0 = Math.min(v0, Math.max(2, a.v - dt)); // (abreast of one there: it falls back behind it, never rides beside it for long)
      }
      // lane change (cars, buses) on a multi-lane edge, away from its ends, when the next lane ahead is clearly freer
      if (want < 0 && !held && !slowK && nlan > 1 && !a.dodge && rem > 25 && rem - CURVE - 2 > (LANE_W / LAT[a.group]) * (a.v + 0.5) && a.s > Math.min(SL(startNode(e, a.dir)), 20) + a.len && a.lcT > 3 && a.v > 2 && Math.abs(a.off - home(a, e, a.dir, a.lane) - a.sub) < 0.05) {
        const own = leaderNear(a, a.off, a.lane).gap;
        if (own < 30) for (const ln of [a.lane - 1, a.lane + 1]) {
          if (ln < (a.group === "bike" && nlan > 2 ? 1 : 0) || ln >= nlan || openLane(e, a.dir, ln) !== ln || (a.next?.e && rem < prep && !fitsIn(e, a.dir, ln, tv || turnOf(a))) /* (not into one its way on does not suit) */) continue;
          const to = home(a, e, a.dir, ln), L = leaderNear(a, to, ln), ahead = L.gap;
          if (ahead < own + 8 || ahead < Math.max(4, a.v * 0.8, easyGap(a.v, L.v)) || across(a, ln, to)) continue;
          const bk = leaderNear(a, to, ln, true);
          if (bk.q && bk.gap < Math.max(3, bk.v, easyGap(bk.v, a.v))) continue;
          a.lane = ln; a.lcT = 0; break;
        }
      }
      a.sub = 0;
      if (a.fil && a.v > 2) { const q = soon(a, 1); if (q) v0 = Math.min(v0, Math.max(1.5, a.v - 2.4 * dt)); }
      if (a.fil && a.next?.e === e && !a.cvOut && rem > CURVE + 2) { a.fil = 0; a.cv = a.cvN = undefined; } // (into a blind alley: one behind the other, they have to turn round in it)
      if (a.group === "bike" && a.next?.e === e && !a.cvOut) for (const q of lanes.get(a.lk) || []) if (q !== a && q.group === "bike" && !q.cvOut && (q.s > a.s || (q.s === a.s && q.id < a.id)) && q.s - a.s < (q.len + a.len) / 2 + 0.6) v0 = Math.min(v0, Math.max(q.v * 0.5, a.v - 2.5 * dt)); // (two that came in abreast: the second falls back, else they turn into each other at its end and stand there for good)
      if (a.bad && !a.urgent && checks) { // (one who breaks the law on purpose: offence.js)
        if (a.pull && (a.pull.e !== e || !checks.holds(a, a.pull, t))) { a.pull = a.bad = null; fined++; }
        else if (!a.pull && a.group === "bike" && a.lane === nlan - 1 && !a.dodge) a.pull = checks.wave(a);
        if (a.bad === "weave" && !a.pull && a.fil && !a.sub && !a.cvOut && !a.rs.length && a.v > 4 && a.lcT > 1.4 && rem > LN(e, a.dir) + 20 && a.s > SL(startNode(e, a.dir)) + 10 && fileOff(e)) {
          const to = laneOff(e, a.dir, a.lane) + fileOff(e, -a.fil), bk = leaderNear(a, to, a.lane, true), back = !bk.q || bk.gap > Math.max(2, bk.v), L = leaderNear(a, to, a.lane);
          if (back && L.gap > Math.max(4, safeGap(a.v)) && !promised(a)) { a.fil = -a.fil; a.cv = a.cvN = undefined; a.lcT = 0; }
        }
      }
      // motorbikes look about once a second for the place that lets them on
      if (a.fil && !a.pull && !W && !a.dodge && !a.cvOut && !a.rs.length && a.lcT > 0.9 && rem > Math.max(LN(e, a.dir) + a.len / 2, CURVE + 2) && fileOff(e) && !WHO[VEH[a.kind].id]?.includes("nonmotor") && !(a.s < 25 && promised(a))) fillIn(a, e, nlan, v0, (ln) => ln === a.lane || (!held && want < 0 && openLane(e, a.dir, ln) === ln && !(a.next?.e && rem < prep && !fitsIn(e, a.dir, ln, tv || turnOf(a)))), rem < 80 && a.next?.e ? sideOf(tv || turnOf(a)) : 0);
      // it has leave, but another's standing body has held it for long: before the junction it gives the leave back and goes on when there is room (it waited for a car that waited for its leave: two of them, and a whole quarter of Ha Noi stood behind)
      if (a.idle > 20 && !a.v && a.rs[0]?.e === a.e && rem - a.len / 2 > lineAt(a, n, e, a.dir) - 0.3 && a.stuckOn && a.stuckOn !== a && !a.stuckOn.v) { for (let i = a.rs.length - 1; i >= 0; i--) release(a, a.rs[i]); a.plan = null; }
      // nor does it keep the leave behind one that stands before it without any: nobody can use the way (two scooters behind a third shut the whole of Pasteur for 44 s)
      if (a.idle > 8 && !a.v && a.rs[0]?.e === a.e && ((!over(a) && lanes.get(a.lk)?.some((q) => q.s > a.s && !q.v && noLeave(q) && Math.abs(q.off - a.off) < (q.w + a.w) / 2)) || (t - a.rs[0].since > 8 && a.behind && a.behind !== a && a.behind.idle > 8) /* (or behind one with leave that stands as well: five in a file kept a small junction shut before a queue of 48, the first of them asking for room the queue filled) */)) { for (let i = a.rs.length - 1; i >= 0; i--) release(a, a.rs[i]); a.plan = null; }
      if (a.claims) unclaim(a);
      let gap = Infinity, dv = 0, went = true; // (went: the one ahead has moved already this step)
      let front = null; const lead = (gp, v2, q = null) => { if (gp < gap) { gap = gp; dv = a.v - v2; went = !q || q.moved === t; front = q; } };
      let nose = a.nose = false, walk = false; /* (walk: past a body beside it at this step) */ { let L = leaderNear(a, a.off, a.lane); for (let k = 0; k < 2 && L.q && L.q.going !== t && L.gap < 40; k++) { drive(L.q); L = leaderNear(a, a.off, a.lane); } if (L.q && a.group === "bike") { const side = Math.abs(L.q.off - a.off) - (L.q.w + a.w) / 2 - (L.q.group === "car" ? MIRROR : 0); if (side >= 0.03) { v0 = Math.min(v0, Math.max(1.2 + (side - 0.05) / 0.05, stopsBehind(P.b, dt, L.gap, L.q.v), L.gap < 0 ? L.q.v + 0.7 : 0, a.v - 2.5 * dt)); L = leaderNear(a, a.off, a.lane, false, 0.03); } } /* (past one beside it, or half before it, as fast as the room between them allows (beside_), never braking hard for it: the bodies pass) */ if (L.q) { const by = L.gap < -0.3 && Math.abs(L.q.off - a.off) >= (L.q.w + a.w) / 2 + 0.05; if (by && a.idle > 5) a.slip = t + 8; if (by && t < a.slip) walk = true; else lead(Math.min(L.gap, L.gap < 0 ? 0 : apart(a, L.q) - (L.q.len + a.len) / 2), L.v, L.q); /* (abreast for long: on past it, as near as the bodies fit) */ nose = a.nose = L.gap < 2.5 && L.q.e === e && !holds(L.q, n); if (L.gap <= 0) a.stuckOn = L.q; a.behind = L.gap < 4 ? L.q : null; if (walk) { const M = leaderNear(a, a.off, a.lane, false, 0.05); if (M.q) lead(M.gap, M.v, M.q); } /* (another one, whom it does not fit past) */ } else a.behind = null; const q = a.rs.length && holds(a, n) && before(a, n); if (q) { if (a.idle > 10 && (a.kept > 2 || rem < SL(n))) a.slip = t + 8; if (t < a.slip) walk = true; else { const gp = Math.min(q.s - a.s, apart(a, q)) - (q.len + a.len) / 2; const join = rem - (a.cv?.c || CURVE) - a.len / 2; if (gp < P.s0 + a.v * 0.4 && a.v > 2 && q.v > 2) v0 = Math.min(v0, Math.max(1.5, q.v * 0.7, a.v - 2.5 * dt)); /* (beside it still, or too near: it falls back gently from where it has leave, their ways meet only at the turn; taken for a vehicle right before it at once, half of all hard brakings came from here) */ if (gp >= 0.3 || a.v <= 2 || q.v <= 2) lead(Math.max(0, gp, Math.min(join, a.v * a.v / 5)), q.v, q); } } /* (two abreast in one lane: their ways meet in the turn, one behind the other; if that one cannot go, this one tries) */ } // (nose: right behind one, of the next lane too, that has no leave to go)
      { const to = home(a, e, a.dir, a.lane) + a.sub; if (Math.abs(to - a.off) > 0.1 && !a.dodge && !a.cvOut && !a.urgent && !walk) { const L = leaderNear(a, to, a.lane); if (L.q && !(L.gap < 0 && L.v < 0.3 && (L.q.group !== "bike" || a.rs.length)) /* (beside one that stands there it rides on past and comes over afterwards: a rider with leave stood beside a car that waited for him, five greens long) */ && L.gap < P.s0 + a.v * P.T * a.keeps * 0.7 + Math.max(0, a.v - L.v) ** 2 / 5) v0 = Math.min(v0, Math.max(L.v * 0.8, a.v - 2.5 * dt)); } } // (on its way over: it keeps its distance to the one it comes in behind from the start, not when it is there)
      if (a.next?.e && gap > rem) { // the first one on the next edge; past short ones (a cluster's links: a.plan) on those after them
        for (let k = -1, far = rem, ln = a.lane, was = a; far < gap && far < 40; k++) {
          const nx = k < 0 ? a.next : a.plan?.[k]; if (!nx?.e) break; const mids = !!a.fil && bends(was.e, was.dir, nx.e, nx.dir), turns = a.fil && !mids && bends(was.e, was.dir, nx.e, nx.dir, TURN); was = nx; ln = laneOnto(nx, ln);
          const q = firstOn(a, nx.e, nx.dir, ln, mids, 0.1);
          if (q) { let gp = far + q.s - (q.len + a.len) / 2; if (gp < 8) gp = Math.min(gp, Math.max(0, apart(a, q) - (q.len + a.len) / 2)); /* (round a short link the way along the streets is longer than the turn: it came up beside the one ahead, and both stood) */ lead(gp, q.v, q); if (gp < 4 && !a.behind) a.behind = q; }
          if (turns) { const o = firstOn(a, nx.e, nx.dir, ln, mids, 0.6); if (o && o !== q) v0 = Math.min(v0, Math.max(1, stopsBehind(P.b, dt, Math.min(far + o.s, apart(a, o)) - (o.len + a.len) / 2, o.v * 0.7), a.v - 2.5 * dt)); } // (in a turn a body reaches across to its side: gently in behind that one)
          far += nx.e.len;
        }
      }
      // one that comes through the junction into the same lane, nearer to it: it will be the one ahead (seen only once it was in, it was 1 m ahead at speed)
      a.eases = null; // (who comes into its lane before it, and it slows down for them)
      if (a.next?.e && rem < 40) { const R = res.get(n), k = R && lk(a.next.e, a.next.dir, outLane(a, a.next)); if (R) for (const { a: q } of R) if (q !== a && inFile(a, q, a.next.e) && (q.e !== e || q.lane !== a.lane) && q.next?.e === a.next.e && q.next.dir === a.next.dir && lk(q.next.e, q.next.dir, outLane(q, q.next)) === k) { const far = q.e.len - q.s; if (far < rem && rem - far - (q.len + a.len) / 2 < P.s0 + a.v * 0.6) { const v = Math.max(1.5, q.v * 0.8, a.v - P.b * dt); if (v < v0) { v0 = v; a.eases = q; } } } } // (it falls back gently)
      if (wrecks) pass.lead(a, lead);
      if (a.urgent) prio?.ahead(a, lead);
      const onTrack = obstacles.some((o) => o.gate && Math.hypot(o.x - a.x, o.y - a.y) < 1.6 + a.len / 2);
      for (const o of obstacles) { // the player's vehicle (or anything else on the road) ahead in this lane
        if (o.pass !== undefined || (o.deck !== undefined && o.deck !== (o.deck ? a.e.layer > 0 || a.next?.e?.layer > 0 || a.plan?.[0]?.e?.layer > 0 : a.e.layer > 0))) continue; // (on the bridge over it, or on the street under its own)
        const dx = o.x - a.x, dy = o.y - a.y, f = dx * Math.cos(a.h) + dy * Math.sin(a.h), l = -dx * Math.sin(a.h) + dy * Math.cos(a.h);
        if (o.h !== undefined && Math.cos(a.h - o.h) < 0.5) continue; // (a barrier: for those who come toward the track)
        if (o.gate && onTrack) continue; // (a level crossing it is on already: on and off it, never a stop on the track)
        if (o.halt) { if (a.halted === o.halt || f <= 0) continue; if (a.v < 0.15 && f < 5 + a.len / 2 && Math.abs(l) < 1.6) { a.halted = o.halt; continue; } } // (a crossing nobody guards: a full stop, a look, then on: art. 24(2))
        if (f > 0 && f < 40 && Math.abs(l) < (o.r || 1) + (a.urgent && a.v < 1 ? a.w / 2 - (o.r < 1 ? 0.2 : 0) /* (their circle is wider than they are: 0.25 m from the middle to a shoulder) */ : f < a.len / 2 ? a.w / 2 + 0.12 : 1.2) /* (level with it already: as near as its side comes; an urgent one that had to stop goes on past them so near at a walk, where it cannot steer round: it stood 37 s with somebody beside its door) */) lead(f - (o.r || 1) - a.len / 2, o.v || 0);
        else if (a.urgent && f > 0 && f < 40 && Math.abs(l) < (o.r || 1) + 2.8) v0 = Math.min(v0, Math.sqrt(16 + 2 * P.b * Math.max(0, f - (o.r || 1) - a.len / 2))); // (faster than the others: down to 4 m/s beside whoever is close to its way and may step into it; at 60 km/h it cannot stop in the 15 m that are left then. A speed, no vehicle ahead: beside one who stands there it would never go on)
      }
      // whoever is on a painted crossing ahead by the way it drives, round a turn too (along a.h it saw them only when the turn was over, and braked at 5 to 16 m/s²)
      for (const o of obstacles) if (o.zebra && Math.hypot(o.x - a.x, o.y - a.y) < 45) for (let x = a, d = -a.s, ln = a.lane, k = -1; x?.e && d < 45; d += x.e.len, x = k < 0 ? a.next : a.plan?.[k], k++) {
        if (x !== a) ln = laneOnto(x, ln);
        const p = project(x.e, o.x, o.y, 0), f = p && d + (x.dir > 0 ? p.s : x.e.len - p.s); if (p && f > 0 && Math.abs(p.off * x.dir - laneOff(x.e, x.dir, ln)) < o.r + 1.2) { lead(f - o.r - a.len / 2, 0); break; }
      }
      // junction: the stop line d m before the node
      let stop = false, line = Infinity;
      const hz = Math.max(60, asks(a.v) + 8);
      if (rem < LN(e, a.dir) + hz) {
        const d = lineAt(a, n, e, a.dir), ahead = rem > d - 1e-6, L1 = light(n, e.id, t), L0 = L1 === "red" && a.bad === "early" && a.v < 2 && light(n, e.id, t + EARLY) === "green" ? "green" : L1, L = a.urgent && L0 !== "green" ? null : L0, room = rem - d - a.len / 2, canStop = a.v * a.v / (2 * P.b) <= room, within = L && g.nodes[n].zone >= 0 && g.nodes[n].zone === g.nodes[startNode(e, a.dir)].zone, waits = within && L !== "green" && canStop && room > -0.05 && e.len > SL(startNode(e, a.dir)) + d + a.len + 12 /* (between two lights of one junction, with room for a queue there: it stops at the second as at any) */, inner = within && !waits;
        // (room: from its front to the line. Once over it a vehicle clears the junction; between two nodes of one junction there is no line)
        const hard = Math.min(HARD, GRIP[a.group][+wet]);
        if (room < -0.05 || (inner && a.rs.length)) a.go = n;
        else if (waits) { stop = true; a.go = null; }
        else if (L === "yellow") { if ((canStop && a.go !== n) || (a.v * a.v / (2 * hard) <= room && light(n, e.id, t + dt + 0.7 + room / Math.max(a.v, 1)) === "red")) { stop = true; a.go = null; } else a.go = n; } // stop or go, by distance and by the time left
        else if (inner && L === "red") a.go = null; // (in the junction already: it leaves it, by conflict and room as any other, below; at a red light in there it stood in everybody's way)
        else if (L === "red" && !(a.go === n && a.v * a.v / (2 * hard) > room)) stop = true;
        else if (L === "green") a.go = null;
        if (!ahead && !a.rs.length && a.idle > 4 && deg >= 2 /* (a mere bend close before a light too: refused for the light behind it and gone over its line meanwhile, it never asked again, and a street behind it stood for good) */ && a.next?.e && t >= (a.tryAt || 0) && !reserve(a, t)) { a.tryAt = t + RETRY; if (a.idle > PLEA) pleads(a, t); } // (over the line without leave, held up there: it asks for it as well; else those who had it passed in front of it for ever)
        if (ahead) {
          if (stop && !((L === "red" ? a.v * a.v / (2 * hard) <= room /* (it brakes harder than it likes to: held up on its way it came to a light just turned red at 5 m/s, 6 m before the line, and drove on) */ : L === "yellow" && canStop && e.len > SL(startNode(e, a.dir)) + d + a.len + 1.4) && !inner) && a.rs.some((q) => q.n === n && q.chain)) stop = false; // (inside a reserved cluster: it clears the junction; but held up on the way, it does not pass another junction's light that has turned red)
          if (stop) { const i0 = a.rs.findIndex((q) => q.n === n); if (i0 >= 0) { for (let i = a.rs.length - 1; i >= i0; i--) release(a, a.rs[i]); a.plan = null; } }
          else if (a.rs.length && a.rs.some((q) => q.n === n && !q.chain) /* (not in the middle of a large junction: on, out of it) */ && room > a.v * a.v / (2 * P.b) + 0.5 && filledUp(a)) { stop = true; for (let i = a.rs.length - 1; i >= 0; i--) release(a, a.rs[i]); } // (the way out has filled up meanwhile: it waits outside, art. 18(4)(h))
          else if (!L && !a.urgent && stopSign(a) && a.halt !== n && (!holds(a, n) || (e.len >= Math.min(18, LN(e, a.dir) + a.len + 2) && endLaw(e, a.dir).stop))) { stop = true; if (a.v < 0.1 && rem - d - a.len / 2 < 2.5) a.halt = n; } // (R.122: a full stop at the line, then its turn)
          else if (deg >= 2 && !holds(a, n) && a.next?.e && !(onward(e, a.dir)?.[0] === a.next.e && !noStand(a, n, a.next, 2, a)) /* (a mere bend of its road with room behind it: nobody crosses, it drives on after the one ahead) */) {
            const first = !late && !back0 && !(sd && want >= 0 && a.lane !== want && rem > LN(e, a.dir) + a.len / 2 + 1 && a.wait < LATE) /* (first into the lane for its turn, while there is room for that) */ && !(away > 0.1 && a.v > 0.3) && atHead(a, n) && !nose;
            stop = t >= a.rash && !(rem - d <= asks(a.v) + Math.max(8, a.len / 2 + 2) && first && t >= (a.tryAt || 0) && (!prio || a.dodge || a.urgent || a.wait > 15 || clearLane(a)) /* (moved over for a priority vehicle: its own lane beside it is free first, or stays taken: it goes on from where it is) */ && (reserve(a, t) || ((a.tryAt = t + RETRY), round && !L && a.v < 6 && !a.urgent && !a.svc && !a.call && !a.lead && goesRash(a.id, 0, t) && !warned(struckAt, a.x, a.y, t) && ((a.rash = t + 6), true))));
            // waited REROUTE s at the line with a light that is not red (its way out full, or crossed): another way on
            if (stop && first && a.v < 0.3) { a.long = (a.long || 0) + dt; if ((a.long > ASK || a.idle > REDS) && a.refN !== null && a.refP && L !== "red" && !(t - a.fullT < 10) /* (its way out is free: else nobody is helped by letting it in) */) pleads(a, t); }
            if (stop && first && a.v < 1 && a.wait > REROUTE && L !== "red" && !a.claims) { // (standing only: others go by the way it shows as it comes)
              // (with claims it is on its way through a narrow street: that way it goes)
              const full = t - a.fullT < 60 /* (not seen again while others cross) */ ? a.fullE : null; for (let k = 0; k < (full ? 8 : 3); k++) { const was = [a.next, a.plan]; a.plan = null; /* (what it had planned is no way it has been) */ const alt = wayOn(a, e, a.dir, a.h); if (!alt.e) { a.plan = was[1]; continue; } const same = (p, q) => p.length === q.length && p.every((x, i) => x?.e === q[i]?.e); a.next = alt; planOn(a); if (!(alt.e === was[0].e && same(a.plan || [], was[1] || [])) && !a.plan?.some((q) => q?.e === e) /* (not once round and back) */ && !(full && (alt.e === full || a.plan?.some((q) => q?.e === full))) /* (nor by the road that is full: two going round the same crossing each stood on the other's way out, nine minutes in Đà Nẵng) */ && (e.len < LINK && a.from ? laneFits(a.from[1], a.from[2], turnOf(a, a.from[0], a.next, 0, a.from[3])) : fitsIn(e, a.dir, a.lane, turnOf(a)))) break; [a.next, a.plan] = was; }
              a.wait = 0;
            }
          }
          if (stop) line = rem - d - a.len / 2; // (from its front to the line)
          if (stop && L === "red" && a.group !== "bike" && nlan > 1 && e.len > LINK) { const back = line - FRONT; if (back > Math.max(-0.6, a.v * a.v / 5)) line = Math.max(0, back); } // (room for the motorbikes that come up between the cars)
        }
      }
      // those that cross before it at a point farther on (inTime): should one still be in there, it waits at that line; not for ever for one that stands
      for (const q of a.rs) if (q.first) {
        q.first = q.first.filter((r) => r.a.rs.includes(r) && !(a.idle > 8 && r.a.idle > 8)); if (!q.first.length) { q.first = null; continue; }
        let d = rem, y = { e, dir: a.dir }; for (let x = a.next, k = 0; x?.e && endNode(y.e, y.dir) !== q.n; x = a.plan?.[k++]) { y = x; d += x.e.len; } // (y: the way that leads up to it)
        const to = d - LN(y.e, y.dir) - a.len / 2; if (to > -0.05 && a.v * a.v / 3 > to - 1.5) line = Math.min(line, to);
      }
      if (late) line = Math.min(line, rem - back);
      if (a.call?.at === "there") line = 0; else if (stay && a.call.at !== "home") line = Math.min(line, Math.max(0, stay.s - a.s)); // (called: here it stops, calls.js; and where it stands, held up a little before, it stays while they work)
      if (a.pull) line = Math.min(line, Math.max(0, a.pull.s - a.s)); // (waved to the side: it stops by the officer)
      if (t < a.hold && a.gave && Math.hypot(a.gave.x - a.x, a.gave.y - a.y) > (a.gave.len + a.len) / 2 + 1.5) a.hold = 0; // (that one is past)
      if (t < a.hold || (t < a.hold + 60 && t - a.askT < 1.5)) line = Math.min(line, 0); // (gave room: stays back while it is still asked)
      if (a.over && (Math.abs(a.off - home(a, e, a.dir, a.lane) - a.sub) < 0.1 || (a.idle > 4 && holds(a, n)))) a.over = false; // (or its place in the lane is taken: on from where it is)
      if (prio && a.over && !a.cvOut && !a.dodge && Math.abs(a.off - home(a, e, a.dir, a.lane) - a.sub) > 0.3 && rem > CURVE + 1) line = Math.min(line, Math.max(0, rem - CURVE - 1.2)); // (it moved over: back in its lane before the junction)
      // onto a short way to a line no faster than one can stop from there at ease (2.2 m/s²; for a light that may turn, 2.5)
      if (a.next?.e && !a.urgent) for (let k = -1, x = a.next, d = rem; x?.e && d < hz; x = a.plan?.[++k]) { const m = endNode(x.e, x.dir), N = g.nodes[m]; d += x.e.len; const to = d - LN(x.e, x.dir) - a.len / 2; if ((N.light || N.e.length > 2 || noStand(a, m, a.plan?.[k + 1], undefined, x)) && (!holds(a, m) || (lit(m) && !(N.zone >= 0 && N.zone === g.nodes[startNode(x.e, x.dir)].zone) && light(m, x.e.id, t) !== "green" && to > a.v * a.v / 5)) /* (its turn there does not carry it past a light that is no longer green) */) { if (to < hz) v0 = Math.min(v0, Math.sqrt((N.light ? 5 : 4.4) * Math.max(0.5, to))); if (isJunction(m) && to > rem + 0.5 && (holds(a, n) || !isJunction(n))) line = Math.min(line, to); /* (it stands behind n there; else it asks for both before n) */ break; } } // (the first junction it has no leave for yet, past those it has; a bend close before one belongs to it: one waits before the bend)
      // the junctions after the next one: somebody already crossing there is seen from afar, and one eases off in time
      for (let k = 0, x = a.next, d = rem, y = a.plan?.[0], ln = a.lane; x?.e && y?.e; x = y, y = a.plan?.[++k]) {
        const m = endNode(x.e, x.dir), R = res.get(m); ln = laneOnto(x, ln); d += x.e.len;
        if (d - LN(x.e, x.dir) > (a.v * a.v) / (2 * EASE) + 8) break;
        if (R?.length && !holds(a, m) && R.some((q) => q.a !== a && q.ik !== lk(x.e, x.dir, ln) && pathsMeet(curveFor(farCv, x.e, x.dir, ln, y, a).P, a, q.P, q.a))) { line = Math.min(line, Math.max(d - LN(x.e, x.dir) - a.len / 2, deg > 2 && !holds(a, n) ? rem - LN(e, a.dir) - a.len / 2 : -Infinity)); break; } // (it waits at its own line, not back in the junction it has just come through)
      }
      // a body standing half in its lane from beside (two carriageways drawn into one another run together): seen from as far as it takes to stop, where roads meet or are narrowed for each other
      const from = besideOf(e, a.dir);
      if (gap > 2 && from < Infinity) for (let f = Math.max(a.len / 4, from - a.s), D = Math.min(rem - SL(n), gap, (a.v * a.v) / 4 + a.v * dt + 3); f < D; f += a.len / 3) {
        posAt(a, e, a.dir, a.s + f, a.off, tmp); probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2]; const q = standing(a); if (q) { if (t < a.slip) { walk = true; break; } if (a.idle > (q.stuckOn === a || q.idle > 3 ? 2 : 10) /* (that one waits, for it or at its own line: past it at a walk, if there is room for the body) */) { a.slip = t + 8; break; } line = Math.min(line, Math.max(0, f - a.len / 3 - 0.2)); break; }
      }
      // somebody stands past the line, clear of it on the straight and in its way where the road bends into the junction: it waits at its own line, leave or not (Đà Lạt: two scooters abreast touched in the turn and stood in the junction)
      { const L = rem - LN(e, a.dir) - a.len / 2; if (isJunction(n) /* (a mere bend has no line: it stood 5 m before one with its rear in the junction behind) */ && a.rs.length && L >= 0 && L < (a.v * a.v) / 4 + a.v * dt + 3 && a.idle < 10) for (let f = L; f < rem; f += a.len / 3) { posAt(a, e, a.dir, a.s + f, a.off, tmp); probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2]; if (standing(a, true)) { line = Math.min(line, L); break; } } }
      // a way through a junction that somebody has leave for, across its own where it needs none itself (a mere bend of its road close by): seen from as far as it takes to stop (it drove up to it at 50 km/h and stood there within a step)
      if (!a.rs.length && line === Infinity && a.v > 3 && resList.length) { const D = Math.min(gap, (a.v * a.v) / 5 + a.v * dt + 2); if (rem < D + 10) for (let f = a.v * dt; f < D; f += 2.5) { if (crossed(a, f)) { line = Math.max(0, f - 2.5); break; } } }
      if (walk) v0 = Math.min(v0, 1.5); // (it stood long: on at a walk, as near as its body fits)
      // the mistakes of drivers (rules/driver.js), where somebody may see them
      const ahead1 = gap; if (round) {
        if (t >= a.away && a.v > 4 && line === Infinity && !a.rs.length && !a.urgent && !a.svc && !a.call && !a.lead && gap > a.v * 0.5 + 1) { const w = looksAway(a.id, 0, t, dt, a.react, a.bad === "phone" ? DRIVER.phone : 1); if (w && !warned(struckAt, a.x, a.y, t)) a.away = t + w; }
        if (line < Infinity) a.away = Math.min(a.away, t); if (t < a.away) { gap = Infinity; v0 = Math.min(v0, a.v); } // (it does not see the one ahead slow down, and holds its speed)
        for (const q of rashes) if (q !== a && Math.abs(q.x - a.x) < 40 && Math.abs(q.y - a.y) < 40) for (let k = 0.5; k <= 2; k += 0.5) { posAt(a, e, a.dir, Math.min(a.s + a.v * k, e.len - 0.01), a.off, tmp); if (Math.hypot(q.x + Math.cos(q.h) * Math.max(q.v, 3) * k - tmp[0], q.y + Math.sin(q.h) * Math.max(q.v, 3) * k - tmp[1]) < (a.len + q.w) / 2 + 0.8) { v0 = Math.min(v0, Math.max(0, a.v - GRIP[a.group][+wet] * 0.8 * dt)); break; } } // (one comes out of turn: it brakes as hard as it can)
      }
      // IDM
      const ss = (a.rs.length && a.rs.some((q) => q.out === e && a.s - a.len / 2 < SL(q.n)) ? Math.min(P.s0, 0.7) /* (its tail is still in the junction: it closes up) */ : P.s0) + Math.max(0, a.v * P.T * a.keeps + (a.v * dv) / (2 * Math.sqrt(P.a * P.b)));
      let acc = P.a * (1 - Math.min(2, (a.v / Math.max(v0, 0.1)) ** 4) - (gap < Infinity ? (ss / Math.max(gap - (went ? (a.v - dv) * dt : 0), 0.1)) ** 2 : 0)); // (the one ahead has moved already: the distance they had)
      // (the following rule brakes with the square of how close it is: 9 m/s² where 2 would do. No harder than half as much again as it takes to
      // come down to the one ahead's speed behind it, and at least P.b; what is too near for that the two lines below see to.
      // The one ahead may have moved already this step: its way of one step is not room)
      if (gap < Infinity) acc = Math.max(acc, -Math.max(P.b, dv > 0 ? (0.6 * dv * dv) / Math.max(0.2, gap - (went ? (a.v - dv) * dt : 0) - P.s0) : 0));
      if (gap < Infinity) { acc = Math.min(acc, Math.max(-P.b, (stopsBehind(P.b, dt, gap, a.v - dv) - a.v) / dt)); } // (it comes up to the one ahead so that it can stop behind it at P.b (Gipps 1981): a hand's breadth behind a standing one the rule above still drove 3 m/s, and stopped dead)
      if (gap - a.v * dt < 102) { const c = gapSpeed(gap - a.v * dt); /* (the one ahead has moved already this step) */ if (a.v > c) acc = Math.min(acc, -2.8); else if (a.v > 16.7 && gap - a.v * dt < easyGap(a.v, a.v - dv)) acc = Math.min(acc, -1.5); else acc = Math.min(acc, (c - a.v) / dt); } // (no faster than the distance to the one ahead allows)
      if (a.v > v0) acc = Math.min(acc, -Math.min(rashes.length ? 8 : 6, (a.v - v0) / dt)); // (down to a lower limit by where it begins)
      const free = acc;
      if (line < Infinity) { const need = line > 0.6 ? (a.v * a.v) / (2 * (line - 0.5)) : 9; if (line > 0.3 && line < 1.5 && rem < line && a.v < 0.5) acc = Math.min(acc, (0.5 - a.v) / dt); /* (its line is past the bend it stands on: up to it, where it asks for its leave; it stood on the bend for ever) */ else if (need > EASE || line < 1.5) acc = Math.min(acc, -need); else acc = Math.min(acc, (Math.sqrt(2 * EASE * (line - 0.5)) - a.v) / dt); } // (to a line one brakes evenly, from where it takes a gentle braking)
      a.slows = acc < -1 || line < 40; /* (or it has to stop there soon) */ a.atLine = acc < free || (line < Infinity && a.v * a.v / (2 * Math.max(0.1, line - 0.5)) > 3); // (it brakes for a line, or would have to as hard without the body before it: tools/law_count.mjs)
      acc = Math.max(acc, -GRIP[a.group][+wet]);
      a.v = Math.max(0, Math.min(a.v + acc * dt, Math.max(a.v, v0)));
      let hits1 = null; // (whom it may touch in this step)
      if (ahead1 < Infinity && a.v > Math.max(0, ahead1) / dt) { // never through the one in front
        if (round && t < a.away + 4 && mayHit(a, front) && a.v - front.v > DRIVER.bump) { hits1 = front; const room = Math.max(0, ahead1 + (went ? 0 : front.v * dt)); if (a.v * dt >= room) { a.crash = front; a.crashV = a.v; bumped = true; a.v = room / dt; } } // (it looked up too late)
        else a.v = Math.max(0, ahead1) / dt;
      }
      if (line < Infinity) a.v = Math.min(a.v, Math.max(0, line) / dt);
      const idle = a.idle + dt; a.idle = a.v < 0.1 ? idle : 0; if (!(Math.hypot(a.x - a.kx, a.y - a.ky) < 2.5)) { a.kx = a.x; a.ky = a.y; a.kt = t; } /* (since when it is on this spot, whatever inches it moved) */ if (idle > JAM_S || (idle > 2 && a.v < 0.1 && a.s < 20 && a.e.len >= 40)) jams.set(a.e.id * 2 + +(a.dir > 0), t);
      a.kept = a.v < 0.1 && a.rs.length && rem - a.len / 2 > SL(n) - 0.5 && a.rs.some((q) => q.n === n && !q.chain) ? a.kept + dt : 0;
      if (a.kept > 4) { a.kept = 0; for (let i = a.rs.length - 1; i >= 0; i--) if (a.rs[i].out !== e) release(a, a.rs[i]); a.tryAt = t + 3; } // (it has leave to go and cannot use it, somebody stands before it: others may)
      a.wait = a.v < 0.3 && stop ? a.wait + dt : stop ? a.wait : 0;
      // sideways toward the lane (+ a filtering bike's offset), unless that would touch someone
      const tgt = a.pull || (stay && a.call.at !== "home" && a.lane === nlan - 1 && stay.s - a.s < 30) ? kerbOff(a) : a.dodge ? a.dodge.off : W && !a.rs.length && rem > CURVE + 3 && (W.u.jam < 3 || a.wait > 1 || a.v < 0.1) ? ((a.over = true), prio.aside(a)) : a.urgent && !a.ends && prio && rem > CURVE + 8 ? prio.path(a, obst) : home(a, e, a.dir, a.lane) + a.sub, offOld = a.off;
      if (a.off !== tgt && rem > CURVE + 1 && !a.cvOut) {
        const st = (a.dodge ? pass.slide(a) : LAT[a.group] * (a.v < 0.5 && a.group !== "bike" ? 0.5 : 1)) * dt; // (a car nearly standing: half as quick, it slid sideways at 1 m/s. Not a motorbike: it could not get past whoever stood in its way, and Lào Cai stood still)
        a.off = Math.abs(tgt - a.off) <= st ? tgt : a.off + Math.sign(tgt - a.off) * st;
        posAt(a, e, a.dir, a.s, a.off, tmp); probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2];
        if (blocked(a) || cuts(a, offOld, dt, t)) a.off = offOld;
        else if (!a.dodge && a.off !== offOld) for (const behind of [true, false]) { // (not back in front of one who comes at speed, nor behind one it could not stop for)
          const q = leaderNear(a, tgt, a.lane, behind), d = behind ? (q.q?.v ?? 0) - a.v : a.v - q.v; if (q.q && Math.abs(q.q.off - offOld) >= (q.q.w + a.w) / 2 + 0.25 && d > 0 && q.gap < (d * d) / 5 + 1) { a.off = offOld; break; }
        }
      }
      // never into another body (a junction's crossing paths, merging lanes, the corner of a bend): where the move
      // would end, the body must not overlap one it did not overlap before; else it waits this step
      let okX = NaN, okY = NaN, okH = NaN; // (the move's end, checked clear)
      if (a.v > 0) {
        const s1 = a.s + a.v * dt, nx = s1 < e.len ? null : a.next || (a.next = chooseNext(a)), end = () => {
          if (!nx) posAt(a, e, a.dir, s1, a.off, tmp);
          else if (nx.e) posAt(a, nx.e, nx.dir, s1 - e.len, home(a, nx.e, nx.dir, outLane(a, nx)), tmp);
          else posAt(a, e, a.dir, e.len, a.off, tmp);
          probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2]; probe.e = nx?.e || e; const q = blocked(a, hits1); probe.e = null; return q; // (probe.e: the way the move ends on: its layer)
        };
        let hit = end(); for (let k = 0; k < 3 && hit && hit !== a && hit.going !== t && hit.v > 0.3; k++) { drive(hit); hit = end(); } // (one that drives on in this very step is not in the way: it goes first. A whole file of motorbikes stopped dead, each for one that was about to go)
        if (hit && round && !a.crash && (a.rash > t || hit.rash > t) && hit.v > 1 /* (not into one who stands there: it misjudged who comes, it is not blind) */ && mayHit(a, hit) && Math.hypot(Math.cos(a.h) * a.v - Math.cos(hit.h) * hit.v, Math.sin(a.h) * a.v - Math.sin(hit.h) * hit.v) > DRIVER.bump) { a.crash = hit; a.crashV = a.v; bumped = true; } // (one of them went out of turn: it stops where they touch)
        if (hit && hit === hits1 && !a.crash) { a.crash = hit; a.crashV = a.v; bumped = true; } // (round a bend its body gets there before the distance along the lane says so)
        a.stuckOn = hit;
        if (hit && a.v > 1) for (let k = 3, v = a.v; k >= 0 && a.v; k--) { a.v = (v * k) / 4; const s2 = a.s + a.v * dt; if (a.v && s2 < e.len) { posAt(a, e, a.dir, s2, a.off, tmp); probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2]; if (!blocked(a)) { okX = tmp[0]; okY = tmp[1]; okH = tmp[2]; break; } } } // (a part of the way may be clear)
        else if (hit) a.v = 0; else { okX = tmp[0]; okY = tmp[1]; okH = tmp[2]; }
        if (hit && !a.v && a.fil && (idle > 3 || t - a.shyT < 2) && a.rs.length && !a.crash) { // (its own curve swings it into the one beside it: on foot it works itself past, straight on or a little to the side. One held so, with 370 behind it that could not step back, for two minutes on Pasteur)
          const was1 = a.shy; for (const [ds, d] of SQUEEZE) {
            const s2 = a.s + ds * dt, C = Math.cos(a.h), S = Math.sin(a.h), on = s2 < e.len ? { e, dir: a.dir } : a.next; if (!on?.e) break; const at = () => posAt(a, on.e, on.dir, on.e === e ? s2 : s2 - e.len, on.e === e ? a.off : home(a, on.e, on.dir, outLane(a, on)), tmp);
            a.shy = null; at(); const x = a.x + (C * ds + S * d) * dt - tmp[0], y = a.y + (S * ds - C * d) * dt - tmp[1], h = a.h - tmp[2]; a.shy = [x, y, Math.atan2(Math.sin(h), Math.cos(h)), s2]; // (wheels held: straight on from where it stands, and back to its line within SHY m)
            if (Math.hypot(x, y) < 0.7 && Math.abs(a.shy[2]) < 0.8) { at(); probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2]; probe.e = on.e; const q = blocked(a); probe.e = null; if (!q) { a.v = ds; a.shyT = t; okX = tmp[0]; okY = tmp[1]; okH = tmp[2]; break; } }
            a.shy = was1;
          }
        }
        if (hit && !a.v) a.idle = idle; // (it tried, and stands)
      }
      // one held fast by another's body asks it for room, if that one stands behind it or beside it (of two abreast the one farther back): it steps back, a hand's breadth at a time, if it cannot go on itself
      const b = a.stuckOn, still = !a.v && a.idle > (a.hold > t && a.ask && a.ask === a.gave ? 0 /* (it has begun to make room for that one) */ : a.ask && t - a.askT < 1.5 && a.ask.stuckOn === a && follows(a, a.ask) ? 1 /* (it came too near to one that turns before it) */ : b && b !== a && ((b.idle > 1.5 && (b.stuckOn === a || follows(b, a))) || (b.gave === a && b.hold > t)) ? (b.gave === a && b.hold > t ? 0.4 : 1.5) : 12); // (two that hold each other wait for nobody else)
      if (still && b && b !== a && !(b.lk === a.lk && (b.s - a.s || b.id - a.id) > 0 && !givesTo(b, a, t) /* (it is the one that makes room, wherever it stands by now: two abreast in a bend gave way to each other in turn, 0.3 m each time, and shut a junction of Hàm Nghi for three minutes) */ && !(noLeave(b) && !noLeave(a) && over(b)) /* (that one stands over its line without leave, and a has it: 82 s on Pasteur, side against side, and the queue behind them) */) && !follows(a, b) /* (it went before, over a short link too: asking each other, both stepped back and came on again without end) */ && (b.lk === a.lk /* (abreast: it is the one farther back) */ || b.next?.e === a.e && b.next.dir === a.dir /* (in a hairpin the follower's nose points anywhere) */ || (a.x - b.x) * Math.cos(b.h) + (a.y - b.y) * Math.sin(b.h) > 0)) { b.ask = a; b.askT = t; }
      const fast = still && a.s > 0.15 && t - a.askT < 1.5 && a.ask && !givesTo(a.ask, a, t) /* (that one is making room for it) */ && !(noLeave(a.ask) && !noLeave(a) && !follows(a, a.ask) && !(t - a.askB < 1.5)) /* (that one has to wait at its line anyway: it is the one that steps back; unless a itself is in its way there: a car that had pulled out without looking stood between three riders with leave, and 54 behind them for good) */ ? a.ask : null; const hold0 = a.hold; let step = 0;
      if (fast && fast.idle > (a.gave === fast && a.hold > t ? 0.4 : 1.5)) { step = a.gave === fast && a.hold > t ? 0.5 /* (it was not enough: a scooter walked back 0.25 m a second kept the junction behind it shut for 29 s) */ : 0.25; step = Math.min(step, a.s - 0.05) /* (never back over the start of its road: up to it) */; a.gave = fast; a.hold = t + 15; a.stuckOn = a.ask = null; } // (and stays back for the other to pass, long enough to be asked once more)
      const sOld = a.s, was0 = [a.e, a.dir, a.lane, a.off, a.next, a.cvOut, a.cvFrom, a.sub, a.wait, a.go, a.fil, a.shy];
      let shifted;
      a.s += a.v * dt - step; if (step && fast.e === e && fast.dir === a.dir && Math.abs(a.off - fast.off) < (a.w + fast.w) / 2 + 0.5) a.off += Math.sign(a.off - fast.off) * 0.1; // (and off to the side from one abreast)
      if (a.next?.out && deg > 2 ? a.s > e.len - SL(n) - a.len / 2 - 0.6 : a.s >= (a.next?.out ? Math.max(a.e.len / 2, a.e.len - a.len / 2) : a.e.len) && (a.next || (a.next = chooseNext(a))).out) { a.s = Math.min(a.s, e.len - 0.01, Math.max(sOld, e.len - a.len / 2 - (deg > 2 ? SL(n) + 0.6 : 0))); a.v = 0; a.state = "out"; a.leaving = "map"; if (!round) a.alpha = 0; /* (nobody sees it: gone at once, else those behind brake for one that is no longer there) */ } /* (its nose at the end, however far the step would take it: a truck stood 3 m past the map's edge in a house) */ // leaves the map (before a junction it may not cross: never in it)
      if (a.s >= a.e.len) { // into the next edge, unless its lane's tail (or one that merged in this step) is too close
        const nx = a.next || chooseNext(a), mids = !!a.fil && bends(e, a.dir, nx.e, nx.dir);
        const t0 = firstOn(a, nx.e, nx.dir, outLane(a, nx), mids, 0.1), s1 = a.s - a.e.len, rear = t0 ? t0.s - t0.len / 2 : Infinity;
        if (rear - (s1 + a.len / 2) < TAIL_GAP) { a.stuckOn = t0 || null; a.s = a.e.len - 0.01; a.v = Math.min(a.v, Math.max(1, t0?.v ?? 0)); } // (bodies, as the car following measures them)
      }
      if (a.s >= a.e.len) {
        const nx = a.next || chooseNext(a);
        if (a.e.len >= LINK) a.from = [outHeading(a.e, startNode(nx.e, nx.dir)) + Math.PI, a.lane, lanesOf(a.e, a.dir), 0]; /* (the way it comes to a junction on, and the first turn it makes from there) */ if (a.from && !sideOf(a.from[3])) a.from[3] = turnIn(a.e, a.dir, nx);
        a.trail?.set(endNode(a.e, a.dir), nx.e.id); a.s -= a.e.len; a.lane = outLane(a, nx); a.e = nx.e; a.dir = nx.dir; a.next = a.plan?.length ? (shifted = a.plan.shift()) : null; a.wait = 0; a.go = null;
        if (!a.fil && a.e !== e) a.fil = fileOf(a.kind, a.id);
        a.halt = null; a.long = 0; a.lateT = 0; a.refN = null; a.off = homeAt(a, a.e, a.dir, a.lane, a.fil && bends(e, was0[1], a.e, a.dir)); a.sub = 0; a.dodge = null; a.cvOut = true; a.cvFrom = e; if (a.shy) a.shy = [a.shy[0], a.shy[1], a.shy[2], a.shy[3] - e.len]; // (on the out part of the turn from e)
        if (a.s >= a.e.len) a.s = a.e.len - 0.01;
      }
      posAt(a, a.e, a.dir, a.s, a.off, tmp);
      // where it ended must be clear too (held back at its edge's end, on through a junction, or moved by its turn's curve
      // being planned anew while it stands: any change of place, not only of s; loop 2D, dong-hoi: a motorbike held at a
      // 1.4 m edge's end swung onto its new curve into another one), unless that is the end already checked; else it
      // stays exactly where it was
      if ((tmp[0] !== a.x || tmp[1] !== a.y || tmp[2] !== a.h) && !(tmp[0] === okX && tmp[1] === okY && tmp[2] === okH)) {
        probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2];
        let by = blocked(a, hits1);
        if (by && step && by !== fast) { a.s = sOld - step * 0.3; posAt(a, a.e, a.dir, a.s, a.off, tmp); probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2]; by = blocked(a); if (by) a.s = sOld - step; } // (less room than that behind: what there is. Five riders held one another in the box on Pasteur for three minutes, 0.2 m between each two)
        if (by && step && a.off !== was0[3]) { a.off = was0[3]; posAt(a, a.e, a.dir, a.s, a.off, tmp); probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2]; by = blocked(a); } // (somebody on that side: straight back)
        if (by && step && by === fast && a.e === was0[0]) { const q = [tmp[0], tmp[1], tmp[2], by]; tmp[0] = a.x - Math.cos(a.h) * step; tmp[1] = a.y - Math.sin(a.h) * step; tmp[2] = a.h; probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2]; by = blocked(a); if (by) { [tmp[0], tmp[1], tmp[2], by] = q; probe.x = tmp[0]; probe.y = tmp[1]; probe.h = tmp[2]; blocked(a); } } // (back along its curve its nose swings into the one that asked: straight back, wheels held)
        if (by && step && by === fast && (!deeper(by) || !boxesOverlap(probe, by, 0.01)) && (tmp[0] - by.x) ** 2 + (tmp[1] - by.y) ** 2 > (a.x - by.x) ** 2 + (a.y - by.y) ** 2 + 0.01) by = blocked(a, by); // (and into nobody else: one stepped back 15 cm into the motorbike behind it; back and away from the one that asked, though a corner of it swings up to 2 cm nearer: two in a turn in Đà Nẵng could not part)
        if (by) {
          if (step) { a.stuckOn = by; a.hold = hold0; by.ask = a; by.askT = by.askB = t; } // (no room behind: asks the one there in turn)
          if (a.e !== was0[0] || a.dir !== was0[1]) { if (shifted) a.plan.unshift(shifted); [a.e, a.dir, a.lane, a.off, a.next, a.cvOut, a.cvFrom, a.sub, a.wait, a.go, a.fil, a.shy] = was0; }
          a.s = sOld; a.off = was0[3]; a.v = 0; tmp[0] = a.x; tmp[1] = a.y; tmp[2] = a.h;
        }
      }
      if (seam && a.state !== "out" && !seam.inside(tmp[0], tmp[1])) { // over the seam to the traffic next door ("gone"), or it waits there ("wait": no room yet); null: nobody there, on it goes
        pointAt(a.e, a.s, a.dir, 0, mid); const to = seam.pass(a, mid[0], mid[1], mid[2]);
        if (to === "gone") { a.state = "out"; a.leaving = "next"; a.x = tmp[0]; a.y = tmp[1]; a.h = tmp[2]; recell(a); return; }
        if (to === "wait") { if (a.e !== was0[0] || a.dir !== was0[1]) { if (shifted) a.plan.unshift(shifted); [a.e, a.dir, a.lane, a.off, a.next, a.cvOut, a.cvFrom, a.sub, a.wait, a.go, a.fil, a.shy] = was0; } a.s = sOld; a.off = was0[3]; a.v = 0; tmp[0] = a.x; tmp[1] = a.y; tmp[2] = a.h; }
      }
      // gone on to the next way: out of the list of the old one at once (its s counts from 0 again: those behind braked for a ghost there, or lost the one ahead), and in the new one's
      if (a.e !== was0[0] || a.dir !== was0[1]) { const l = lanes.get(a.lk), i = l ? l.indexOf(a) : -1; if (i >= 0) { l.splice(i, 1); for (let k = i; k < l.length; k++) l[k].li = k; } put(lanes, (a.lk = lk(a.e, a.dir, a.lane)), a); const m = lanes.get(a.lk); for (let k = m.length - 1; k > 0 && m[k - 1].s > a.s; k--) { m[k] = m[k - 1]; m[k - 1] = a; } m.forEach((q, k) => (q.li = k)); }
      // the nodes of a cluster behind it: each is free once its rear is out of that one (they stayed taken until it had left the last: a motorbike 30 m on kept the first shut)
      { const j = a.rs.findIndex((q) => q.e === a.e && q.n === endNode(a.e, a.dir)); let d = a.s - a.len / 2; for (let i = j - 1; i >= 0; i--) { const q = a.rs[i]; if (i < j - 1) d += q.out.len; else if (q.out !== a.e) break; if (d > outOf(q.n, q.out)) release(a, q); } }
      for (let i = a.rs.length - 1; i >= 0; i--) { // (the rear left the box: on the out edge past it, or further on)
        const q = a.rs[i];
        if (a.e === q.out ? a.s - a.len / 2 > Math.min(outOf(q.n, q.out), q.out.len - 0.5) && startNode(a.e, a.dir) === q.n : endNode(a.e, a.dir) !== q.n && !a.rs.some((r) => r !== q && endNode(a.e, a.dir) === r.n)) release(a, q);
      }
      a.x = tmp[0]; a.y = tmp[1]; a.h = tmp[2];
      a.moved = t; recell(a);
      // fade
      const dd = Math.hypot(a.x - focus.x, a.y - focus.y);
      if (a.state !== "out" && dd > radius * 1.05) a.state = "out";
      if (a.state === "in") { a.alpha = Math.min(1, a.alpha + dt / FADE); if (a.alpha >= 1) a.state = "live"; }
      else if (a.state === "out") { if (dd < radius * 0.95 && !a.leaving) a.state = "in"; else a.alpha = Math.max(0, a.alpha - dt / FADE); }
    };
    for (const a of agents) drive(a);
    for (let k = agents.length - 1; k >= 0; k--) if (agents[k].state === "out" && agents[k].alpha <= 0) {
      const a = agents[k]; letGo(a);
      ev.push({ type: "despawn", id: a.id }); agents.splice(k, 1);
    }
    // a knot that nothing loosens (each stands in the other's way; the whole quarter behind them stood for the rest of the game): who has not left its spot for KNOT s (two that made room for each other in turn stood there for 27 minutes), longer than any light keeps it, is gone where nobody sees it, one a step, the longest first; in the distance (UNSEEN to view.r) only after three times as long
    // ponytail: in sight of the player a knot stays until they go on; trace its cause (tools/law_count.mjs lists who stands long and why)
    if (view && view.r < Infinity) { let w = null, over = 0; for (const a of agents) if (a.idle > 0 && Math.max(a.idle, t - a.kt) > KNOT && !a.pull && !a.call && !a.lead && !a.led) { const d = Math.hypot(a.x - view.x, a.y - view.y) - a.len, by = Math.max(a.idle, t - a.kt) - (d > view.r ? KNOT : d > UNSEEN ? 3 * KNOT : Infinity); if (by > over) { over = by; w = a; } } if (w) { w.leaving = "knot"; ev.push({ type: "despawn", id: w.id }); drop(w.id); knots++; } }
    const top = Math.max(max, crowd(dt, view, ev)); // (the rush hour's own round the player are among the usual number, not over it: the list grew by hundreds while somebody stood at a café, a step from 12 ms to 70)
    // fewer wanted than there are (the evening comes, or the clock was set): some of those nobody can see are gone; those in sight drive on till they are not
    if (agents.length > top && view && view.r < Infinity) for (let k = agents.length - 1, left = Math.min(HURRY, agents.length - top); k >= 0 && left; k--) {
      const a = agents[k]; if (a.crowd || a.rs.length || a.claims || a.urgent || a.lead || a.led || a.svc || Math.hypot(a.x - view.x, a.y - view.y) < view.r + a.len) continue;
      ev.push({ type: "despawn", id: a.id }); agents.splice(k, 1); left--;
    }
    for (let k = 0; k < (agents.length < top - max * 0.05 ? HURRY : 2) && agents.length < top; k++) { const a = Number.isFinite(radius) ? spawn(focus, radius * 0.55) : spawn(focus, 0, view || ANY); if (a) ev.push({ type: "spawn", id: a.id }); }
    return ev;
  }
  /** The main roads c sees, on to RUSH.far, in pieces of 10 m: [road, dir, s, how far off, its area (m²)]; ids: those roads. */
  /** Can somebody at c see down the street as far as (x, y)? (Straight along carriageways all the way; a house stands wherever the line leaves them. ponytail: no account of parks, squares or a player up in the air.) */
  function seen(c, x, y) { const d = Math.hypot(x - c.x, y - c.y); for (let u = 8; u < d; u += 8) if (!g.near(c.x + ((x - c.x) * u) / d, c.y + ((y - c.y) * u) / d, 14)) return false; return d < RUSH.sight + 80; }
  function mainsRound(c) {
    const m = { x: c.x, y: c.y, on: [], ids: new Set() }, kind = VEH.findIndex((v) => v.id === "scooter"), all = [], names = new Set();
    for (const e of g.edges) if (e.cls <= 3 && !e.shared && !e.expressway) for (let u = Math.min(5, e.len / 2), d; u < e.len; u += 10) { pointAt(e, u, 1, 0, tmp); d = Math.hypot(tmp[0] - c.x, tmp[1] - c.y); if (d > RUSH.sight + 60 + e.len) break; if (d < RUSH.near) names.add(e.name || e.id); if (d < RUSH.sight + 60) all.push([e, u, d]); }
    for (const [e, u, d] of all) if (names.has(e.name || e.id)) for (const dir of e.oneway ? [Math.sign(e.oneway)] : [1, -1]) if (may(e, dir, "scooter", hour) && (!g.mapped || leadsOn(e, dir, kind))) { m.ids.add(e.id); m.on.push([e, dir, dir > 0 ? u : e.len - u, d, Math.min(10, e.len) * lanesOf(e, dir) * laneW(e)]); }
    m.side = []; for (const { e, dir } of m.on.length ? g.edges.flatMap((e) => [{ e, dir: 1 }, { e, dir: -1 }]) : []) { // (the small streets that open onto them, where they come out of from round the corner)
      if (m.ids.has(e.id) || e.shared || e.expressway || e.len < 25 || (e.oneway && Math.sign(e.oneway) !== dir)) continue; const n = endNode(e, dir), N = g.nodes[n], onto = N.e.map((q) => g.edges[q.id ?? q]).find((q) => q && m.ids.has(q.id)); if (!onto) continue;
      const s = Math.max(1, e.len - 45); pointAt(e, s, dir, 0, tmp); const d = Math.hypot(tmp[0] - c.x, tmp[1] - c.y); if (d > SIDE && d < RUSH.near + 40) m.side.push([e, dir, s, onto]);
    }
    m.on.sort((p, q) => p[3] - q[3]); const at = (q) => { pointAt(q[0], q[2], q[1], 0, tmp); return seen(c, tmp[0], tmp[1]); }; m.out = m.on.filter((q) => q[3] > RUSH.from && (at(q) ? q[3] > RUSH.sight : q[3] < RUSH.far)); m.side = m.side.filter((q) => !at(q)); /* (nobody comes out of nothing down the street the player looks along) */ m.on = m.on.filter((q) => q[3] < RUSH.far); m.room = m.on.reduce((n, q) => n + q[4] * (q[3] < RUSH.near ? RUSH.full : RUSH.thin), 0); return m;
  }
  /** One of the crowd at s on (e, d), in any place across it: its room free, and no faster than the one ahead allows. */
  function crowdAt(e, d, s) {
    const kind = pick(r() < RUSH.cars ? cum : bikes, r()), K = VEH[kind], nl = lanesOf(e, d), ln = K.cls === "bike" ? Math.floor(r() * nl) : Math.max(0, nl - 2);
    if (K.major || !may(e, d, K.id, hour) || (g.mapped && !leadsOn(e, d, kind)) || openLane(e, d, ln) !== ln || s > e.len - LN(e, d) - K.lenM || (s < SL(startNode(e, d)) + K.lenM && !atEdge(g.nodes[startNode(e, d)]))) return null;
    pointAt(e, s, d, 0, tmp); if (seam && !seam.inside(tmp[0], tmp[1])) return null;
    const a = make(kind, e, d, s, 0, ln, 0, 0.85 + 0.15 * r());
    if (a.fil) { a.fil = Math.round((r() * 4 - 2) / SLOT) * SLOT || SLOT; a.off = home(a, e, d, ln); pointAt(e, s, d, a.off, tmp); [a.x, a.y, a.h] = tmp; }
    a.v = Math.min(2 /* (into a dense street) */, Math.sqrt(2 * EASE * Math.max(0, e.len - s - LN(e, d) - a.len / 2 - 1)));
    for (const q of agents) {
      if (q.e === e && q.dir === d && Math.abs(q.off - a.off) < (q.w + a.w) / 2 + 0.25) { const gap = Math.abs(q.s - s) - (q.len + a.len) / 2; if (gap < 1 || (q.s < s && gap < 1 + q.v * 1.2)) return null; if (q.s > s && gap < 1 + a.v * 1.2) a.v = Math.min(a.v, (gap - 1) / 1.2, q.v + 1); }
      else if (Math.abs(q.x - a.x) < 20 && Math.abs(q.y - a.y) < 20 && boxesOverlap(a, q, GAP)) return null;
    }
    if (wrecks && (pass.used(e) || pass.hit(a))) return null;
    a.crowd = true; agents.push(a); return a;
  }
  /** The rush hour's vehicles round the player (RUSH): in out of sight, gone where nobody sees them (off those roads and round the corner, or past their ends). → how many there are. */
  function crowd(dt, view, ev) {
    const c = view?.human, on = !!c && rush > 0, there = new Map(); let n = 0;
    if (on && (!mains || Math.hypot(c.x - mains.x, c.y - mains.y) > 40)) mains = mainsRound(c);
    for (let k = agents.length - 1; k >= 0; k--) {
      const a = agents[k]; if (on) { const key = a.e.id * 2 + +(a.dir > 0); there.set(key, (there.get(key) || 0) + 1); } const at = c || view, d = at ? Math.hypot(a.x - at.x, a.y - at.y) : 0; if (!a.crowd) { if (d < RUSH.far) n++; /* (the city's own who are in it fill the street too) */ continue; }
      if (view && !a.rs.length && !a.claims && !a.urgent && (d > (on ? RUSH.far + 60 : Math.min(view.r, RUSH.far)) || (mains && !mains.ids.has(a.e.id) && a.s > 40 && d > RUSH.near + 40)) && !(at && seen(at, a.x, a.y)) /* (nor vanishes there: 300 did in five minutes at 17:30, seen from Pasteur) */) { ev.push({ type: "despawn", id: a.id }); letGo(a); agents.splice(k, 1); } else n++;
    }
    if (c?.wait) { begun = true; owed = 0; return n; }
    if (!on || !mains.on.length) { if (c) begun = true; /* (somebody looks already: when the rush begins they come from out of sight) */ return n; } const all = Math.min(RUSH.most, mains.room * rush), was = n; if (n >= all) owed = null; else if (owed !== null) owed = Math.min(RUSH.pace, owed + dt * RUSH.pace); const most = owed === null ? all : Math.min(all, n + Math.floor(owed)); // (as many as those roads hold: who drives on down the street in sight still counts, and nobody comes while it is full)
    const come = (m) => { const a = crowdAt(m[0], m[1], Math.max(0.5, Math.min(m[0].len - 0.5, m[2] + (r() - 0.5) * 10))); if (a && begun && seen(c, a.x, a.y) && Math.hypot(a.x - c.x, a.y - c.y) < RUSH.sight) { agents.pop(); return null; } if (a) { n++; const key = a.e.id * 2 + +(a.dir > 0); there.set(key, (there.get(key) || 0) + 1); } return a; };
    if (!begun) { for (const m of mains.on) for (let k = m[4] * (m[3] < RUSH.near ? RUSH.full : RUSH.thin) * rush; k > 0 && n < most; k--) { if (k < 1 && r() > k) break; let a = null; for (let q = 0; q < 5 && !a; q++) a = come(m); if (a) { a.alpha = 1; a.state = "live"; } } begun = true; return n; }
    const out = mains.out; for (let k = 0; k < 24 && out.length && n < most; k++) { const m = out[Math.floor(r() * out.length)]; if ((there.get(m[0].id * 2 + +(m[1] > 0)) || 0) < m[0].len * lanesOf(m[0], m[1]) * laneW(m[0]) * RUSH.thin * rush) { const a = come(m); if (a) ev.push({ type: "spawn", id: a.id }); } }
    const full = (e) => ((there.get(e.id * 2) || 0) + (there.get(e.id * 2 + 1) || 0)) > e.len * laneW(e) * ((e.oneway < 0 ? 0 : lanesOf(e, 1)) + (e.oneway > 0 ? 0 : lanesOf(e, -1))) * RUSH.full * rush;
    for (let k = 0; k < 6 && mains.side.length && n < most; k++) { const m = mains.side[Math.floor(r() * mains.side.length)]; if (!full(m[3])) { const a = come(m); if (a) ev.push({ type: "spawn", id: a.id }); } }
    if (owed !== null) owed -= n - was; return n;
  }
  /** Take over b, who comes from the traffic next door at (x, y), heading h: → the agent, "wait" (no room there now) or null (no way there it may drive on).
   *  rest: it was lifted where it fell and sets off from there (rejoin): whichever way it faces it takes the lane's, in the nearest gap along it (SET_OFF), not onto what else lies there, and next to those who stand it needs no more than not to touch them. */
  function adopt(b, x, y, h, upTo, rest = false) {
    b = { ...b, w: sizeOf(VEH[b.kind].id, b.id, b.svc)[1] };
    const K = VEH[b.kind], wayOf = (e, dx, dy) => { const c = (dx * Math.cos(h) + dy * Math.sin(h)) / (Math.hypot(dx, dy) || 1); return Math.abs(c) > 0.85 ? Math.sign(c) : 0; }, ok = (e, d) => (!e.oneway || Math.sign(e.oneway) === d) && may(e, d, K.id, hour) && !shut(e, K);
    const N = g.near(x, y, rest ? 20 : 6 /* (of the axis: thrown to the side of four lanes one lies 11 m from it, and sat on the bike for good) */, (e, dx, dy) => { const d = rest ? 0 : wayOf(e, dx, dy); return rest ? ok(e, 1) || ok(e, -1) : d && ok(e, d); });
    const e = N?.e; let dir = N && !rest && wayOf(e, e.pts[N.i + 2] - e.pts[N.i], e.pts[N.i + 3] - e.pts[N.i + 1]);
    if (!e) return null;
    if (rest) for (const d of [1, -1].filter((d) => ok(e, d)).map((d) => { pointAt(e, d > 0 ? N.s : e.len - N.s, d, home(b, e, d, openLane(e, d, b.lane)), tmp); return [Math.hypot(tmp[0] - x, tmp[1] - y), d]; }).sort((p, q) => q[0] - p[0])) dir = d[1]; // (the side of the road it stands on)
    let s = dir > 0 ? N.s : e.len - N.s;
    const lane = openLane(e, dir, b.lane), s0 = s, least = rest ? 0.3 : 1; let a = null;
    for (const ds of rest ? SET_OFF : [0]) {
      s = Math.max(0.1, Math.min(e.len - 0.1, s0 + ds)); pointAt(e, s, dir, home(b, e, dir, lane), tmp);
      a = make(b.kind, e, dir, s, b.v, lane, 1, b.drv); nextId--; a.id = b.id; Object.assign(a, driverOf(b.id, 0)); if (b.bad !== undefined) a.bad = b.bad; a.crowd = !!b.crowd; /* (the same driver over there) */ serve(a, b.svc); a.fil = b.fil; a.off = home(a, e, dir, lane); [a.x, a.y, a.h] = tmp; const c = Math.cos(a.h), n = Math.sin(a.h);
      if (rest && obst.some((o) => (o.of ? o.of !== `ai_${b.id}` : Math.hypot(o.x - x, o.y - y) > a.len / 2 + 0.2) /* (not its own body, where it stands now; o.of: whose it is. By the distance alone it did not see the bike that fell beside it, and stood in it) */ && Math.abs((o.x - a.x) * c + (o.y - a.y) * n) < a.len / 2 + o.r && Math.abs((o.y - a.y) * c - (o.x - a.x) * n) < a.w / 2 + o.r)) { a = null; continue; }
      for (const q of agents) if (boxesOverlap(a, q, GAP) || (q.e === e && q.dir === dir && Math.abs(q.off - a.off) < (q.w + a.w) / 2 + 0.25 && (q.s > s ? q.s - s - (q.len + a.len) / 2 < Math.max(least, ((a.v - q.v) * Math.max(a.v, 1)) / 3) : s - q.s - (q.len + a.len) / 2 < Math.max(least, ((q.v - a.v) * Math.max(q.v, 1)) / 3)))) { a = null; break; }
      if (a) break;
    }
    if (!a) return "wait";
    a.urgent = b.urgent; a.upTo = upTo; a.ph = a.h; agents.push(a); return a;
  }
  /** It holds nothing any more: no junction, no strip, no place at the kerb. */
  const letGo = (a) => { if (a.claims) unclaim(a, true); for (let i = a.rs.length - 1; i >= 0; i--) release(a, a.rs[i]); if (a.pull) checks.drop(a); if (a.call?.a === a && a.call.at !== "home") a.call.at = "lost"; };
  /** Off the road for good, wherever it is. */
  /** a ran into a.crash (rules/driver.js): both leave the traffic, and whoever draws the street is told (crashes()). */
  function struck(a, t) {
    const b = a.crash; a.crash = null; if (!agents.includes(a) || !agents.includes(b)) return; const of = (q, v) => ({ id: q.id, kind: q.kind, x: q.x, y: q.y, h: q.h, v, len: q.len, w: q.w, way: q.e.osm || 0 });
    struckAt.push({ x: a.x, y: a.y, t }); while (struckAt.length && t - struckAt[0].t > DRIVER.warned * 6) struckAt.shift();
    hits.push({ t, cause: a.rash > t - 8 || b.rash > t - 8 ? "rash" : "away", fault: b.rash > t - 8 ? b.id : a.id, a: of(a, a.crashV), b: of(b, b.crash === a ? b.crashV : b.v) }); drop(a.id); drop(b.id);
  }
  /** May a's mistake end in a crash with q: both common vehicles, no child on either? */
  const mayHit = (a, q) => q && q !== a && q.kind !== undefined && ![a, q].some((o) => o.urgent || o.svc || o.call || o.lead || o.led || o.state !== "live" || o.crash || withChild(o.id) || pupilOf(o.id));
  function drop(id) { const k = agents.findIndex((a) => a.id === id); if (k >= 0) letGo(agents.splice(k, 1)[0]); }
  /** b {id, kind}, knocked off the road (the role-play), drives on from (x, y), heading h, from rest: → as adopt; till then it stays as it is. */
  function rejoin(b, x, y, h) {
    const k = agents.findIndex((a) => a.id === b.id), old = agents[k]; if (old?.lead || old?.led) return null; // (one of a convoy)
    if (old) agents.splice(k, 1); // (not in its own way)
    const a = adopt({ id: b.id, kind: b.kind, svc: old?.svc, fil: old ? old.fil : fileOf(b.kind, b.id), drv: old?.drv ?? 1, lane: 9, v: 0 }, x, y, h, undefined, true);
    if (old) { if (a && a !== "wait") letGo(old); else agents.push(old); }
    return a;
  }
  /** Place an agent (scripted scenes, tests): {e, dir, s, kind (VEH index, default a sedan), v}. */
  function add({ e, dir = 1, s = 0, kind = VEH.findIndex((k) => k.id === "sedan"), v = 0, lane = null }) {
    const group = VEH[kind].cls, nl = lanesOf(e, dir), ln = lane ?? (group === "car" && nl > 1 ? nl - 2 : nl - 1);
    const a = make(kind, e, dir, s, v, ln, 1, 1);
    agents.push(a);
    return a;
  }
  function populate(focus, t = null, h = null) { if (t !== null) hour = h ?? vnHour(t + lights); for (let k = 0; k < max * 4 && agents.length < max; k++) spawn(focus, 0); if (t !== null) services(); }
  /** Some of them are the services' vehicles; now and then one is on an urgent task (urgent: that many, else by chance). Its own draw: nobody else's changes. */
  function services() {
    const q = rng(seed ^ 0x115), free = agents.filter((a) => a.e.len > 60), n = Math.max(4, Math.round(agents.length * SHARE)), on = []; let u = urgent ?? (q() < URGENT ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const id = serviceOf(k, q), of = free.filter((a) => !a.svc && VEH[a.kind].id === SERVICES[id].veh); if (!of.length) continue;
      const a = of[Math.floor(q() * of.length)]; serve(a, id); if (SERVICES[id].lamps) on.push(a);
    }
    if (u > 0 && q() < CONVOY && convoy(free)) u--;
    for (; u > 0 && on.length; u--) { const [a] = on.splice(Math.floor(q() * on.length), 1); a.urgent = SERVICES[a.svc].rank; }
  }
  /** A convoy led by the traffic police (art. 27(1)b): the first car of its kind with room behind it in its lane for two more leads them; they go where it goes, with its right of way. */
  function convoy(free) {
    const kind = VEH.findIndex((v) => v.id === "sedan"), APART = 12, V = 6; // (m from one to the next; m/s as they set out: nobody starts nearer than it can stop)
    for (const p of free) {
      const e = p.e; if (p.svc || VEH[p.kind].id !== SERVICES.police.veh || e.shared || p.s < SL(startNode(e, p.dir)) + 3 * APART) continue;
      if (agents.some((b) => b !== p && b.e === e && b.dir === p.dir && b.lane === p.lane && b.s < p.s && b.s > p.s - 4 * APART)) continue;
      const led = [1, 2].map((k) => make(kind, e, p.dir, p.s - k * APART, Math.min(p.v, V), p.lane, p.alpha, p.drv)); if (led.some((b) => agents.some((q) => boxesOverlap(b, q, GAP)))) continue;
      p.v = Math.min(p.v, V); serve(p, "police"); p.urgent = SERVICES.police.rank; p.trail = new Map(); p.led = led; for (const b of led) { b.lead = p; b.urgent = p.urgent; agents.push(b); }
      return true;
    }
    return false;
  }
  return { agents, leadsOn, step, glide, populate, add, adopt, rejoin, drop, call, move: calls.move, home: calls.home, take: calls.take, light, police, checks, get fined() { return fined; }, /** Those who ran into each other since the last call (rules/driver.js): [{t, cause, fault, a, b {id, kind, x, y, h, v (as they met), len, w}}]. */ crashes: () => hits.splice(0), /** Taken out of a knot nothing loosened (KNOT), so far. */ get knots() { return knots; }, reservations: res, set lights(s) { lights = s; }, set more(m) { more = m; }, /** 0 to 1: how much of a rush hour there is round the player (RUSH). */ set rush(q) { rush = q; }, set max(m) { max = m; }, get max() { return max; } };
}
