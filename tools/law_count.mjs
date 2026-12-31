// Counts what the shared traffic (core/sim.js) does against the traffic rules (data/law/traffic.json), step by step, from
// outside: from where each vehicle stands, how fast, on which edge, against the lights, the lines, the signs and the limits.
//   node tools/law_count.mjs [scene …] [--min 30] [--seed 1] [--signs DIR (DIR/<scene>.json: core/law.js lawRows, as the 3D had them)] [--urgent N (services on an urgent task at once; else as in the game)] [--human (the drivers make mistakes, as round whoever plays)] [--json] [--cases (each strict case: rule, place, time, vehicle)]
// One run that goes on for all the minutes, as in the game: a breach that only comes with full streets shows after ten or twenty. Goal: 0 for each rule. Two counts side by side: "law", what the text calls a breach (to give way is not to oblige the other to brake
// or swerve; nobody enters a junction with no room beyond it), and "strict", every braking and every wheel over the line, so that the
// way of counting hides nothing. Two strict headings are no fault of the driver and stand apart: no_room (it let no priority vehicle past: no
// room to move over: one lane, a strip, a lorry as wide as its lane) and own_line (it braked at up to 7 km/h, its own line within 1.1 m).
// jerk is no rule of the road: braking over 5 m/s², which one sees; there to be looked at. dab: the same from under 4 m/s, a rider at a creep who dabs the brake.
// Those who break the law on purpose (core/offence.js) are counted apart: "on purpose", with how many were stopped. The goal 0 is for all others.
// vanish is none either, but counts as one: a vehicle that goes out of the world farther in than where the map ends. One sees it; goal 0.
// block_box is told by the outcome: it entered while its way out was taken and then stood in the junction 2 s or more (a halt of a moment beside another, gone with the next step, is in the strict count); where one-way roads only run together nobody crosses: its rear past the point itself is out of it (merges). let_in: braked for one that had waited over 20 s and was let in: courtesy, shown, no breach.
import { readFileSync, existsSync } from "node:fs";
import { decodeRoads, DRIVEN, forbidden } from "../web/js/core/roads.js";
import { laneOff, lanesOf, laneW, limitOf, NARROW_V, outHeading, pointAt } from "../web/js/core/graph.js";
import { endLaw, mayEnter, mayTurn, safeGap, soundRows, vnHour, WHO } from "../web/js/core/law.js";
import { graphFor } from "../web/js/core/simworker.js";
import { createWorldSim, DT } from "../web/js/core/sim.js";
import { fitsIn, lineOf, merges, sideOf, stopLine, turnSum, waysOn } from "../web/js/core/traffic.js";
import { VEH } from "../web/js/ext/street/mix.js";

const A = process.argv.slice(2), opt = (k, d) => { const i = A.indexOf(k); return i < 0 ? d : A.splice(i, 2)[1]; }, json = A.includes("--json") && A.splice(A.indexOf("--json"), 1), CASES = A.includes("--cases") && A.splice(A.indexOf("--cases"), 1), HUMAN = A.includes("--human") && !!A.splice(A.indexOf("--human"), 1);
const MIN = +opt("--min", 30), SEED = +opt("--seed", 1), SIGNS = opt("--signs", null), URGENT = opt("--urgent", null), T0 = +opt("--t0", 1798160400); // (2026-12-25 08:00 in Việt Nam)
const PLACES = A.length ? A : ["hcm", "hn", "dn", "hue", "da-lat", "can-tho", "hai-phong", "buon-ma-thuot", "ha-long", "lao-cai"];
export const RULES = ["keep_right", "one_way", "no_entry", "expressway", "turn_ban", "signal", "stop_line", "stop_sign", "speed", "narrow", "gap", "slow_right", "turn_lane", "give_way", "let_in", "left_yield", "block_box", "prio_yield", "no_room", "own_line", "vanish", "jerk", "dab"];

/** Has the one coming on f to give way to the one on e: by the signs (R.122, W.208, I.401), else the smaller road? */
const mustYield = (f, fd, e, ed) => { const lf = endLaw(f, fd), le = endLaw(e, ed); return lf.yield !== le.yield ? lf.yield : lf.main !== le.main ? le.main : f.cls > e.cls && !(f.flags & 4); };

/** Is a's rear out of the junction behind it (sl(n): m from node n to its line; where ways only run together, 2)? A mere bend between is none: nobody crosses there, so the way over it counts on. (In Huế it was called in the
 *  junction 12.7 m past the crossing, whose lines are 9.3 m from it, as its rear stood over the seam of two pieces of one road.) */
export function rearOut(g, a) {
  let n = a.dir > 0 ? a.e.a : a.e.b, id = a.e.id, d = a.s - a.len / 2;
  for (; g.nodes[n].e.length === 2 && !g.nodes[n].light && d < 60; n = g.edges[id].a === n ? g.edges[id].b : g.edges[id].a) d += g.edges[(id = g.nodes[n].e.find((q) => q !== id))].len;
  return d >= (g.nodes[n].e.length > 2 && merges(g, n) ? 2 : stopLine(g, n, id)); // (clear of the other ways there)
}
/** Is there no room for a in the lane l beside it: somebody within 3 m ahead, or within a second behind? */
const taken = (a, l) => !!l?.some((b) => Math.abs(b.s - a.s) - (b.len + a.len) / 2 < (b.s > a.s ? 3 : Math.max(3, b.v)));
/** Does the body of a stand on the lanes of a road that crosses its own at node n (over 30° to it: a road that goes on or runs beside it is no crossing)? */
const onCrossing = (g, a, n) => g.nodes[n].e.some((id) => {
  const f = g.edges[id]; if (f === a.e || f === a.next?.e || Math.abs(Math.sin(outHeading(f, n) - outHeading(a.e, n))) < 0.5) return false;
  const h = (lanesOf(f, 1) + lanesOf(f, -1)) * laneW(f) / 2, p = f.pts;
  return [-0.4, 0, 0.4].some((k) => { const x = a.x + Math.cos(a.h) * k * a.len, y = a.y + Math.sin(a.h) * k * a.len;
    for (let i = 0; i + 3 < p.length; i += 2) { const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (y - p[i + 1]) * dy) / (dx * dx + dy * dy || 1))); if (Math.hypot(p[i] + dx * t - x, p[i + 1] + dy * t - y) < h - 0.3) return true; }
    return false; });
});

const NOBODY = { x: 1e6, y: 1e6, r: 1 }; // (somebody looks, far from here: a knot comes apart as it does where the player does not see it)
const HEADS = 12, LONG = 120; // s: who stands longer is listed with what holds the first of its line
/** Is it b that a brakes for: at a line it waits at, for b coming into its lane, or for b's body in its way? Not one behind somebody else in its own lane, with leave to go, on whom the last refusal is still noted
 *  (Huế t 163: 1109 behind the slow 1258 in the turn, while 1641, who had once been in its way, was long out of the junction). */
export function brakesFor(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, f = dx * Math.cos(a.h) + dy * Math.sin(a.h), l = Math.abs(dy * Math.cos(a.h) - dx * Math.sin(a.h));
  return a.atLine || a.eases === b || a.stuckOn === b || (f > 0 && f - (a.len + b.len) / 2 < 15 && l < (a.w + b.w) / 2 + 0.3);
}
/** human: the drivers make mistakes everywhere, as they do round whoever plays (core/rules/driver.js); mist: what came of it. flow: speed (km/h) and time gap (s, medians) of those that drive, by class of road. */
export function countScene(g, scene, minutes, t0 = T0, urgent = null, seed = 0, human = false) {
  const mist = { away: 0, rash: 0, near: 0, crash: { away: 0, rash: 0 }, list: [], sight: 0, h: 0 }, flow = {}, EYES = human ? { ...NOBODY, human: { x: 0, y: 0, r: Infinity } } : NOBODY; let posts = [];
  const sim = createWorldSim(g, { scene, urgent, seed }), prio = { n: 0, v: 0, still: 0 }, out = Object.fromEntries(RULES.map((r) => [r, []])), last = new Map(), SL = new Map(), sl = (n) => SL.get(n) ?? SL.set(n, stopLine(g, n)).get(n);
  const leads = ({ e, dir }, K, group, hour) => { const N = g.nodes[dir > 0 ? e.b : e.a]; return Math.max(Math.abs(N.x), Math.abs(N.y)) > g.half - 20 || waysOn(g, e, dir, K, group, hour).length > 0; };
  const told = (n, id, t) => sim.sim.light(n, id, t); // (an officer's signal before the light's: art. 11(2))
  // (an edge between two nodes of one signalled junction has no stop line of its own: inner)
  const only = Object.fromEntries(RULES.map((r) => [r, 0])); // (counted by the strict way alone)
  const ms = [0, 0], heap = [0, 0], held = () => { globalThis.gc?.(); return process.memoryUsage().heapUsed / 1e6; }; // (the simulation's own time and memory, first and second half: neither may grow while it runs)
  let NOW = t0, steps = 0, moved = 0, seen = 0, stuck = 0, longest = null; const longs = [];
  const strict = (r, a) => { const L = last.get(a.id); if (L?.told2?.[r] === `${a.e.id}`) return; (L.told2 ||= {})[r] = `${a.e.id}`; only[r]++; if (CASES) console.log(`  case ${r} ${scene} t ${(NOW - t0).toFixed(1)} id ${a.id} ${VEH[a.kind].id} x ${a.x.toFixed(0)} y ${a.y.toFixed(0)} ${(a.v * 3.6).toFixed(0)} km/h ${a.why || ""} by ${a.by ?? "-"}`); };
  const planned = {}; // (those who do it on purpose, core/offence.js: vehicle → once per kind; only for what that kind is free from, all else of theirs counts)
  const hit = (r, a, t, more) => { if ((r === "speed" && (a.bad === "speed" || a.bad === "race")) || (r === "signal" && a.bad === "early") || a.rash > t - 8 || a.away > t - 6) { if (r === "signal" && a.bad === "early") planned.early = (planned.early || 0) + 1; return; } const L = last.get(a.id); if (L?.told?.[r] === `${a.e.id}`) return; (L.told ||= {})[r] = `${a.e.id}`; out[r].push({ t: +(t - t0).toFixed(1), x: Math.round(a.x), y: Math.round(a.y), id: a.id, kind: VEH[a.kind].id, ...more }); };
  for (let t = t0; t < t0 + minutes * 60; t += DT) {
    NOW = t; { const c = performance.now(); sim.advance(t, Infinity, [], EYES); ms[t - t0 < minutes * 30 ? 0 : 1] += performance.now() - c; } if (steps === minutes * 60) heap[0] = held(); const L = sim.sim.agents, hour = vnHour(t); steps++;
    if (human) { // (posts: 40 who stand where the traffic is and look 150 m round: how many crashes one of them sees)
      if (steps % 120 === 1) { posts = []; for (let k = 0; k < 40 && L.length; k++) { const a = L[Math.floor(((k + 0.5) / 40) * L.length)]; posts.push([a.x, a.y]); } } mist.h += (posts.length * DT) / 3600;
      for (const c of sim.sim.crashes()) { mist.crash[c.cause]++; const n = posts.filter(([x, y]) => Math.hypot(c.a.x - x, c.a.y - y) < 150).length; mist.sight += n; mist.list.push({ t: +(c.t - t0).toFixed(1), cause: c.cause, a: VEH[c.a.kind].id, b: VEH[c.b.kind].id, va: +(c.a.v * 3.6).toFixed(0), vb: +(c.b.v * 3.6).toFixed(0), dv: +(3.6 * Math.hypot(Math.cos(c.a.h) * c.a.v - Math.cos(c.b.h) * c.b.v, Math.sin(c.a.h) * c.a.v - Math.sin(c.b.h) * c.b.v)).toFixed(0), x: Math.round(c.a.x), y: Math.round(c.a.y) }); }
    }
    const lanes = new Map(); for (const a of L) { const k = `${a.e.id}|${a.dir}|${a.lane}`; (lanes.get(k) || lanes.set(k, []).get(k)).push(a); }
    for (const l of lanes.values()) l.sort((p, q) => p.s - q.s).forEach((a, i) => { a.lead0 = l[i + 1]; });
    for (const a of L) {
      const p = last.get(a.id), K = VEH[a.kind].id, e = a.e, n = a.dir > 0 ? e.b : e.a, rem = e.len - a.s, d = lineOf(g, e, a.dir, sl(n)), front = rem - a.len / 2, m0 = a.dir > 0 ? e.a : e.b, inner = g.nodes[n].light && g.nodes[m0].zone === g.nodes[n].zone, sig = inner ? null : told(n, e.id, t), deg = g.nodes[n].e.length;
      const q = { e, dir: a.dir, front, sig, v: a.v, lane: a.lane, h: a.h, still: a.v < 0.1 ? (p?.still || 0) + DT : 0, halt: p && (p.e === e || p.e.len < 20 || e.len < 20) ? Math.min(p.halt, a.v) : a.v, // (over the few metres inside one junction the stop at its line counts)
        green: p?.e === e ? (p.front >= d - 0.05 && front < d - 0.05 ? sig === "green" : p.green) : p && front < d - 0.05 ? sig === "green" /* (a bus on a short link has its nose over the line before its middle is on it) */ : false, told: p?.told, told2: p?.told2, from: p?.from, box: p?.box, bad: p?.bad, fil: a.fil, ring: e.len >= 40 ? false : p?.ring || (e.flags & 4) > 0, sinceLimit: 0 };
      q.at = p?.at && Math.hypot(a.x - p.at[0], a.y - p.at[1]) < 5 ? p.at : [a.x, a.y, t]; if (t - q.at[2] > (longest?.s || 0)) longest = { s: t - q.at[2], id: a.id, kind: K, x: Math.round(a.x), y: Math.round(a.y), t: t - t0 }; /* (within 5 m of one place: creeping up is no going) */
      if (a.v < 0.3 && p?.at === q.at && t - q.at[2] > 5) { // (who stands first in its line, and what holds that one)
        let b = a; for (let k = 0; k < 60; k++) { const o = b.lead0 && b.lead0.v < 0.3 && b.lead0.e === b.e && b.lead0.s - b.s - (b.lead0.len + b.len) / 2 < 4 ? b.lead0 : b.next?.e && lanes.get(`${b.next.e.id}|${b.next.dir}|${Math.min(b.lane, lanesOf(b.next.e, b.next.dir) - 1)}`)?.[0]; if (!o || o === a || o === b || o.v >= 0.3 || (o.e !== b.e && b.e.len - b.s + o.s - (o.len + b.len) / 2 > 4)) break; b = o; }
        const w = b.pull ? "stopped by the police" : told(b.dir > 0 ? b.e.b : b.e.a, b.e.id, t) === "red" ? "red light" : b.stuckOn && b.stuckOn !== b ? `body of ${b.stuckOn.id}` : b.why || "nothing";
        q.reasons = p.reasons || {}; const h = (q.reasons[w.replace(/ \d+/, "")] ||= { n: 0 }); h.n++; h.by = b.why; if (b === a) q.first = (p.first || 0) + DT; else q.first = p.first || 0; q.head = b.id;
      } else q.reasons = p?.at === q.at ? p.reasons : null, q.first = p?.at === q.at ? p.first : 0, q.head = p?.head;
      if (p?.at && p.at !== q.at && t - p.at[2] > LONG) longs.push({ id: a.id, kind: K, s: t - p.at[2], t: p.at[2] - t0, x: Math.round(p.at[0]), y: Math.round(p.at[1]), first: p.first || 0, head: p.head, held: p.reasons || {} });
      last.set(a.id, q); seen++; moved += a.v; if (q.still > 45) stuck++;
      if (a.state === "out") { if (Math.max(Math.abs(a.x), Math.abs(a.y)) < g.half - 50) hit("vanish", a, t, { on: e.name || e.id }); continue; } // (50: it stops before the last junction)
      if (human) { if (a.away > t && !(p?.away > t - DT)) mist.away++; if (a.rash > t && !(p?.rash > t - DT)) mist.rash++; q.away = a.away; q.rash = a.rash; if (p && (p.v - a.v) / DT > 5 && !p.hard && (a.away > t - 4 || L.some((o) => o.rash > t && Math.abs(o.x - a.x) < 30 && Math.abs(o.y - a.y) < 30))) mist.near++; q.hard = p && (p.v - a.v) / DT > 5; }
      if (steps % 10 === 0 && a.v > 1) { const F = (flow[e.cls] ||= { v: [], gap: [] }), o = a.lead0; F.v.push(a.v * 3.6); if (o && Math.abs(o.off - a.off) < (o.w + a.w) / 2) { const T = (o.s - a.s - (o.len + a.len) / 2) / a.v; if (T < 6) F.gap.push(T); } }
      if (p && (p.v - a.v) / DT > 5) strict(p.v < 4 ? "dab" : "jerk", a);
      if (a.urgent) { // on an urgent task it is bound by none of these (art. 27(4)); not letting it past is the others' breach (27(5))
        prio.n++; prio.v += a.v; if (a.v < 0.5) prio.still++;
        q.held = p && a.v < 0.5 && p.e === e ? (p.held || 0) + DT : 0;
        if (q.held === 10) { const b = L.filter((b) => b !== a && b.e === e && b.dir === a.dir && b.s > a.s && b.s - a.s < 12 && Math.abs(b.off - a.off) < (a.w + b.w) / 2).sort((x, y) => x.s - y.s)[0], room = b && !(b.urgent && b.urgent <= a.urgent) /* (one of its own convoy, or of a rank before it) */ && (!e.shared || 2 * laneW(e) - a.w - b.w > 0.6) && (!e.oneway || lanesOf(e, a.dir) > 1) && lanesOf(e, b.dir) * laneW(e) * (e.oneway ? 0.5 : 1) - b.w / 2 - 0.3 > laneOff(e, b.dir, b.lane) + 0.3; // (0.3 m from the kerb, and at least 0.3 m to move)
          if (room && !b.rs.length && b.v < 0.1 && b.off < laneOff(e, b.dir, b.lane) + 0.3 && e.len - b.s > 9 && !L.some((c) => c !== b && c !== a && c.e === e && c.dir === b.dir && c.off > b.off + 0.3 && Math.abs(c.s - b.s) < (b.len + c.len) / 2 + 0.3)) hit("prio_yield", a, t, { by: b.id }); else strict(b && !room ? "no_room" : "prio_yield", a); }
        continue;
      }
      if (!e.oneway && a.off < 0 && !a.dodge && !a.cvOut && rem > 8) hit("keep_right", a, t);
      if (e.oneway && e.oneway !== a.dir) hit("one_way", a, t);
      if (e.expressway && !WHO[K].includes("car")) hit("expressway", a, t);
      else if (!mayEnter(e, a.dir, K, hour) && (!p || p.e !== e)) hit("no_entry", a, t, { sign: e.law?.[a.dir > 0 ? 1 : 0]?.enter.map((r) => r.code).join() });
      if (a.bad && a.bad !== "early" && !q.bad && (a.bad === "phone" ? a.away > t : a.bad === "weave" ? p && p.e === e && p.fil && p.fil === -a.fil : a.v > limitOf(e, a.group, a.dir, a.s, K, hour) + 1 / 3.6)) { q.bad = true; planned[a.bad] = (planned[a.bad] || 0) + 1; }
      const lim = limitOf(e, a.group, a.dir, a.s, K, hour);
      if (a.v > lim + 1 / 3.6) hit("speed", a, t, { kmh: Math.round(a.v * 3.6), limit: Math.round(lim * 3.6) });
      if (e.shared && !a.urgent && a.v > NARROW_V + 1 / 3.6) hit("narrow", a, t, { kmh: Math.round(a.v * 3.6) });
      if (p && p.e === e && p.dir === a.dir) {
        if (p.sig === "red" && sig === "red" && p.front > d + 0.05 && front < d - 0.05) hit("signal", a, t, { go: a.go === n, was: p.v.toFixed(1), rs: a.rs.map((r) => r.n + (r.chain ? "c" : "")).join(), n });
        if ((sig || endLaw(e, a.dir).stop) && q.still > 2 && sig !== "green" && front < d - 0.3 && rem > d - a.len / 2 + 0.05) (q.green ? strict : hit)("stop_line", a, t, { over: +(d - front).toFixed(1), sig, go: a.go === n, why: a.why, rs: a.rs.length, lead: a.lead0 ? +(a.lead0.s - a.s).toFixed(1) : null });
      }
      if (p && p.e !== e) {
        const m = a.dir > 0 ? e.a : e.b, near = p.dir > 0 ? p.e.b : p.e.a;
        if (near === m) {
          const inH = outHeading(p.e, m) + Math.PI, turn = Math.atan2(Math.sin(outHeading(e, m) - inH), Math.cos(outHeading(e, m) - inH)), nl = lanesOf(p.e, p.dir);
          if (forbidden(g.restr, p.e.id, m, e.id, a.group) || !mayTurn(p.e, p.dir, turn, K, hour)) hit("turn_ban", a, t);
          if (q.from && (q.from.d += p.e.len) > 60) q.from = null; // (that junction is behind it)
          if (p.e.len >= 40 || (p.e.len >= 20 && p.halt < 0.3) /* (or one shorter where it stood at a line of its own: a road by itself) */) q.from = { short: nl > 1 && p.e.len < 40 /* (two lanes and more on a bit so short: nobody chose his lane there, strict count only) */, nl, lane: p.lane, inH, id: p.e.id, dir: p.dir, d: 0, f: 0 }; // (a turn: from the way it came on to the way it leaves on, over a junction's short links)
          if (q.from && !sideOf(q.from.f)) q.from.f = turn; // (the first of its bends that is a turn)
          if (e.len >= 40 && q.from) { const w = outHeading(e, m) - q.from.inH, F = q.from, T = turnSum(Math.atan2(Math.sin(w), Math.cos(w)), F.f); if (F.nl > 1 && !p.ring && g.nodes[m].e.length > 2 && (Math.abs(T) > 0.7 || Math.abs(T) < 0.3) && !fitsIn(g.edges[F.id], F.dir, F.lane, T)) (waysOn(g, g.edges[F.id], F.dir, K, a.group, hour).some((w) => fitsIn(g.edges[F.id], F.dir, F.lane, w.turn) && leads(w.path.at(-1), K, a.group, hour)) && !F.short ? hit : strict)("turn_lane", a, t, { // (no way on suits that lane: all the lanes go the one way there is, side by side; nor does a road that ends blind: nobody driving through has any use for it)
            lane: F.lane, of: F.nl, turn: +T.toFixed(1), from: F.id }); }
          if (endLaw(p.e, p.dir).stop && !told(m, p.e.id, t) && p.halt > 0.3) hit("stop_sign", a, t);
        }
      }
      const o = a.lead0; // the one ahead in the lane
      if (o && Math.abs(o.off - a.off) < (o.w + a.w) / 2) { const gp = o.s - a.s - (o.len + a.len) / 2, need = Math.max(safeGap(a.v), (a.v * a.v - o.v * o.v) / 12); if (a.v > 1 && gp < need - 0.5 && (p?.near || 0) >= 2) hit("gap", a, t, { gap: +gp.toFixed(1), need: +need.toFixed(1), kmh: Math.round(a.v * 3.6) }); q.near = a.v > 1 && gp < need - 0.5 ? (p?.near || 0) + DT : 0; }
      // (who has turned into the road moves over only when that is safe, art. 13(2): the time it stands there, or somebody is beside it or comes up in the lane next to it, does not count)
      // (while it makes way for a priority vehicle it changes no lane: art. 27(5))
      if (WHO[K].includes("nonmotor") && lanesOf(e, a.dir) > 1 && a.lane < lanesOf(e, a.dir) - 1 && rem > 120 && (q.inner = p?.lane === a.lane && !L.some((u) => u.urgent && Math.hypot(u.x - a.x, u.y - a.y) < 90) ? (p?.inner || 0) + (a.v > 0.5 && !taken(a, lanes.get(`${e.id}|${a.dir}|${a.lane + 1}`)) ? DT : 0) : 0) > 10) hit("slow_right", a, t);
      if (deg > 2 && p && p.e === e && p.front >= d - 0.05 && front < d - 0.05) { // (0.05: one that stands at the line is on neither side of it) // it enters: is there room for it where it leaves on?
        let X = a.next, k = 0; while (X?.e && X.e.len < sl(X.e.a) + sl(X.e.b) + a.len + 1 && a.plan?.[k]?.e) X = a.plan[k++];
        if (X?.e) { let full = true; for (let ln = 0; ln < lanesOf(X.e, X.dir) && full; ln++) { const b = lanes.get(`${X.e.id}|${X.dir}|${ln}`)?.[0]; if (!b || b.state === "out" || b.v > 0.5 || b.s - b.len / 2 > sl(X.dir > 0 ? X.e.a : X.e.b) + a.len) full = false; } if (full) q.box = { n, on: X.e.id, at: +(t - t0).toFixed(1) }; } // (whether it is a breach the outcome tells)
      }
      if (q.box) { // in the junction still: from the line it crossed until its rear is past the last one
        const at = [n, m0].includes(q.box.n) || (g.nodes[q.box.n].zone >= 0 && [g.nodes[n].zone, g.nodes[m0].zone].includes(g.nodes[q.box.n].zone)), inside = at && (((deg > 2 || g.nodes[n].light) && rem - a.len / 2 < d - 0.1) /* (at the line it is not over it; a mere bend ahead has no line: nobody crosses there) */ || !rearOut(g, a));
        if (!inside) q.box = null; else if (a.v >= 0.1) q.box.stood = 0; else { if (!q.box.stood) strict("block_box", a); if ((q.box.stood = (q.box.stood || 0) + DT) >= 2) { hit("block_box", a, t, { on: q.box.on, entered: q.box.at }); q.box = null; } }
      }
      if (deg > 2 && q.still > 5 && (rem < sl(n) - a.len / 2 || (a.s < Math.min(sl(m0), e.len / 2) + a.len / 2 && g.nodes[m0].e.length > 2))) { const nd = [deg > 2 && n, g.nodes[m0].e.length > 2 && m0].filter((k) => k !== false); if (nd.some((k) => onCrossing(g, a, k))) { strict("block_box", a); } }
      // made to brake hard (over 3 m/s²) before a junction by one in it that had to give way
      if (p && p.e === e && deg > 2 && (p.v - a.v) / DT > 3 && front > d && front < d + 25 && sig !== "red" && sig !== "yellow" && a.why === "conf") for (const b of L) if (b.id === a.by && !b.urgent && b.e !== e && b.v > 0.5 && Math.hypot(b.x - g.nodes[n].x, b.y - g.nodes[n].y) < d && brakesFor(a, b)) {
        const from = b.rs.find((r) => r.n === n); if (!from) continue;
        const f = g.edges[from.ik >> 5]; if (f === e) continue;
        if (sig) { const w = a.next?.e ? outHeading(a.next.e, n) - outHeading(e, n) - Math.PI : 0; if (Math.sin(w) < 0.48 && Math.cos(outHeading(f, n) - outHeading(e, n)) < -0.7 && [b.cv, b.cvN].find((c) => c?.inE === f)?.turn > 0.6) { if (p.v > 5) hit("left_yield", a, t); else strict("left_yield", a); } } else if (mustYield(f, from.ik >> 4 & 1 ? 1 : -1, e, a.dir)) if (p.v <= 5 || g.nodes[n].light) strict(p.v <= 7 / 3.6 && front - d < 1.1 ? "own_line" : "give_way", a); // (inside a junction with lights they say who goes, not the bigger road: Article 11)
          else if (L.some((u) => u.urgent && u !== b && Math.hypot(u.x - a.x, u.y - a.y) < 90)) strict("give_way", a); // (it slows for the priority vehicle that comes, art. 27(5), not for this one)
          else hit(from.let ? "let_in" : "give_way", a, t, { by: b.id, was: +p.v.toFixed(1), v: +a.v.toFixed(1), front: +(front - d).toFixed(1), why: a.why, bw: b.wait });
      }
    }
  }
  heap[1] = held();
  for (const a of sim.sim.agents) { const q = last.get(a.id); if (q?.at && NOW - q.at[2] > LONG) longs.push({ id: a.id, kind: VEH[a.kind].id, s: NOW - q.at[2], t: q.at[2] - t0, x: Math.round(a.x), y: Math.round(a.y), first: q.first || 0, head: q.head, held: q.reasons || {}, end: true }); }
  const mid = (l) => l.sort((a, b) => a - b)[l.length >> 1] ?? null; for (const k in flow) flow[k] = { n: flow[k].v.length, kmh: mid(flow[k].v), gap: mid(flow[k].gap), gaps: [0.1, 0.9].map((f) => flow[k].gap[Math.floor(f * flow[k].gap.length)] ?? null) };
  mist.perSight = mist.h ? mist.sight / mist.h : 0; return { mist, flow, km: (moved * DT) / 1000, knots: sim.sim.knots, longs, planned, fined: sim.sim.fined, ms: ms.map((m) => m / (steps / 2)), heap, prio, out, only, steps, vehicles: last.size, kmh: (moved / seen) * 3.6, stuck: stuck / seen, longest };
}

if (process.argv[1]?.endsWith("law_count.mjs")) {
  const all = []; let total = 0, loose = 0;
  for (const scene of PLACES) {
    const doc = JSON.parse(readFileSync(new URL(`../web/data/core/roads/${scene}.json`, import.meta.url), "utf8")), g = graphFor({ core: decodeRoads(doc, DRIVEN) }), f = SIGNS && `${SIGNS}/${scene}.json`;
    const S = f && existsSync(f) ? soundRows(g, JSON.parse(readFileSync(f, "utf8"))) : null, r = countScene(g, scene, MIN, T0, URGENT === null ? null : +URGENT, SEED, HUMAN), n = Object.fromEntries(Object.entries(r.out).map(([k, v]) => [k, v.length]));
    all.push({ scene, signs: S?.bound || 0, vehicles: r.vehicles, ...n, strict: r.only, mist: r.mist, flow: r.flow, km: r.km, kmh: r.kmh, knots: r.knots, planned: r.planned, longest: r.longest?.s, first: r.out, ms: r.ms, heap: r.heap });
    if (!json) { console.log(`${scene}: ${r.ms.map((m) => m.toFixed(1)).join(" then ")} ms a step, ${r.heap.map((m) => m.toFixed(0)).join(" then ")} MB${globalThis.gc ? "" : " (without --expose-gc: with what is not yet cleared)"}`); console.log(`${scene}: ${MIN} min, ${r.vehicles} vehicles, ${S?.bound || 0} signs, ${r.kmh.toFixed(1)} km/h on average, ${(r.stuck * 100).toFixed(2)} % standing over 45 s, ${r.knots} taken out of a knot, the longest ${r.longest?.s.toFixed(0)} s (${r.longest?.kind} ${r.longest?.id} at ${r.longest?.x},${r.longest?.y}, t ${r.longest?.t.toFixed(0)})${r.prio.n ? `; on urgent tasks ${((r.prio.v / r.prio.n) * 3.6).toFixed(1)} km/h, ${((100 * r.prio.still) / r.prio.n).toFixed(0)} % standing` : ""}`); console.log(`  on purpose (core/offence.js), no fault of the rules: ${Object.entries(r.planned).map(([k, v]) => `${k} ${v}`).join(", ") || 0}; stopped and fined ${r.fined}`); for (const [k, v] of Object.entries(r.out)) if (v.length || r.only[k]) console.log(`  ${k}: law ${k === "let_in" ? 0 : v.length}, strict ${v.length + r.only[k]}  ${v.slice(0, 3).map((x) => JSON.stringify(x)).join(" ")}`); }
    if (!json) console.log(`  by class of road: ${Object.entries(r.flow).map(([k, f]) => `${k}: ${f.kmh.toFixed(0)} km/h, ${f.gap?.toFixed(1)} s (${f.gaps.map((x) => x?.toFixed(1)).join(" to ")})`).join("; ")}`);
    if (!json && HUMAN) console.log(`  mistakes: looked away ${r.mist.away}, out of turn ${r.mist.rash}; ${r.mist.near} near misses, crashes ${r.mist.crash.away} + ${r.mist.crash.rash}; ${r.mist.perSight.toFixed(2)} an hour within 150 m of who stands by the road\n    ${r.mist.list.slice(0, 12).map((c) => `${c.cause} ${c.a} ${c.va} > ${c.b} ${c.vb} (${c.dv})`).join("; ")}`);
    if (!json && r.longs.length) { const near = (o) => Math.abs(o.x) < 1500 && Math.abs(o.y) < 1500, say = (o) => { const T = Object.values(o.held).reduce((a, h) => a + h.n, 0) || 1; return Object.entries(o.held).sort((a, b) => b[1].n - a[1].n).slice(0, 3).map(([k, h]) => `${k} ${Math.round((100 * h.n) / T)} %`).join(", "); }, heads = r.longs.filter((o) => o.first > LONG).sort((a, b) => b.first - a.first);
      console.log(`  over ${LONG} s in one place: ${r.longs.length}, ${heads.length} of them first in their line all that time (${heads.filter(near).length} in the square), the others in a queue`); for (const o of heads.slice(0, HEADS)) console.log(`    ${o.kind} ${o.id} at ${o.x},${o.y} from ${o.t.toFixed(0)} s, ${o.first.toFixed(0)} s first of ${o.s.toFixed(0)}: ${say(o)}; ${r.longs.filter((u) => u.head === o.id && u !== o).length} long behind it${near(o) ? "" : " (outside the square)"}`); }
    total += Object.entries(n).reduce((a, [k, v]) => a + (k === "let_in" ? 0 : v), 0); loose += Object.values(r.only).reduce((a, b) => a + b, 0) + n.let_in;
  }
  if (json) console.log(JSON.stringify(all)); else console.log(`breaches: law ${total}, strict ${total + loose}`);
  const grown = all.filter((r) => r.ms[1] > 2.5 * r.ms[0] || (globalThis.gc && r.heap[1] > r.heap[0] + 15)).map((r) => r.scene); if (grown.length) console.error(`grows while it runs: ${grown}`);
  process.exit(total || grown.length ? 1 : 0);
}
