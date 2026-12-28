// The player and the traffic law (data/law/traffic.json): playerBreaches() names the rules the player's vehicle breaks, and the
// reminders say so: the rule's own words, each at most every SAY_MS; CALL_AT of them within WINDOW_MS bring one traffic police
// motorbike (pursuit.js), whose officer reminds the player once they have stopped. No money, no arrest, nobody is moved anywhere.
// Pure JS: node social/reminders.test.mjs.
import { canGo, forbidden, laneW, lanesOf, lightAt, outHeading } from "../../../core/graph.js";
import { told } from "../../../core/police.js";
import { mayEnter, mayTurn, WHO } from "../../../core/law.js";
import { lineOf } from "../../../core/traffic.js";

export const SAY_MS = 20000, WINDOW_MS = 300000, CALL_AT = 3, STOP_M = 4, HOLD_S = 2, GIVE_UP_MS = 120000;
export const OVER_KMH = 5; // (ours: a needle's breadth over the limit is not nagged about)

/** on: the player's own choice (the Display tab). calling: the traffic police are on their way. */
export const createReminders = (on = true) => ({ on, said: {}, times: [], calling: false, since: 0, hold: 0 });
export function clearReminders(r) { r.times.length = 0; r.calling = false; r.hold = 0; return r; }

/** The player broke rule → true when it is said now. */
export function breach(r, rule, now) {
  if (!r.on || now - (r.said[rule] ?? -Infinity) < SAY_MS) return false;
  r.said[rule] = now;
  r.times = r.times.filter((t) => now - t < WINDOW_MS); r.times.push(now);
  if (r.times.length >= CALL_AT && !r.calling) { r.calling = true; r.since = now; r.hold = 0; }
  return true;
}
/** → "reminded" when an officer has stood by the halted player long enough, "left" when they gave up, or null. */
export function stepReminders(r, { x, y, speed = 0, officers = [], dt, now }) {
  if (!r.calling) return null;
  if (!r.on || now - r.since > GIVE_UP_MS) { clearReminders(r); return "left"; }
  const by = Math.abs(speed) < 0.5 && officers.some((o) => Math.hypot(o.x - x, o.y - y) < STOP_M);
  r.hold = by ? r.hold + dt : 0;
  if (r.hold < HOLD_S) return null;
  clearReminders(r); return "reminded";
}

/**
 * The rules (ids of traffic.json) the driven vehicle st breaks now. st.road = {e, s (from a), d, side (+1 right of a→b)}, st.hint.dir,
 * st.limit; mem: an empty object kept between calls; t (s) as the lights' clock; posts: the police who direct traffic (their signal before the light's); g the graph its road is of (for lights and turns).
 */
export function playerBreaches(st, mem, { g, t, hour, dt, posts }) {
  const out = [], R = st.road, K = WHO[st.kind] ? st.kind : null, v = st.v || 0, car = !["bicycle", "xichlo", "scooter", "underbone", "bagac"].includes(st.kind);
  const lasts = (id, on, s) => { mem[id] = on ? (mem[id] || 0) + dt : 0; if (mem[id] >= s) out.push(id); };
  if (!R || v < 1) { for (const id of ["speed", "one_way", "keep_right", "pavement"]) mem[id] = 0; mem.at = null; return out; }
  const { e } = R, dir = st.hint.dir, s = dir > 0 ? R.s : e.len - R.s, node = g?.edges[e.id] === e ? (dir > 0 ? e.b : e.a) : -1, clear = s > 12 && e.len - s > 12;
  const half = ((e.lanes || lanesOf(e, 1)) * laneW(e)) * (e.oneway ? 0.5 : 1);
  lasts("speed", !!st.limit && (v - st.limit) * 3.6 > OVER_KMH, 1);
  lasts("one_way", !canGo(e, dir) && clear, 1);
  lasts("keep_right", !e.oneway && R.side * dir < 0 && R.d > 0.6 && R.d < half && clear, 4); // (passing somebody is no breach)
  lasts("pavement", R.d > half + 1 && clear, 1);
  if (e.expressway && !car) out.push("expressway");
  const was = mem.at;
  if (was && was.e !== e) {
    if (canGo(e, dir) && !mayEnter(e, dir, K || (car ? "sedan" : "scooter"), hour)) out.push("no_entry");
    const n = was.node, from = dir > 0 ? e.a : e.b;
    if (n >= 0 && n === from) {
      const w = outHeading(e, n) - outHeading(was.e, n) - Math.PI, turn = Math.atan2(Math.sin(w), Math.cos(w));
      if (forbidden(g.restr, was.e.id, n, e.id, car ? "car" : "bike") || !mayTurn(was.e, was.dir, turn, K || (car ? "sedan" : "scooter"), hour)) out.push("turn_ban");
    }
  }
  if (node >= 0 && (g.nodes[node].light || told(posts, node, e.id))) {
    const front = e.len - s, L = lineOf(g, e, dir);
    if (was?.e === e && was.dir === dir && was.front > L && front <= L && (told(posts, node, e.id) ?? lightAt(g, node, e.id, t)) === "red") out.push("signal");
    mem.at = { e, dir, node, front };
  } else mem.at = { e, dir, node, front: 0 };
  return out;
}
/** The rules a person on foot at (x, y) breaks now: staying in the carriageway away from a junction, or on an expressway. */
export function walkerBreaches(x, y, mem, { g, dt }) {
  const R = g?.near(x, y, 12); if (!R) { mem.ped_side = 0; return []; }
  const { e } = R, half = (e.lanes || 1) * laneW(e) * (e.oneway ? 0.5 : 1), on = R.d < half - 0.4 && R.s > 12 && e.len - R.s > 12;
  if (on && e.expressway) return ["expressway"];
  mem.ped_side = on ? (mem.ped_side || 0) + dt : 0;
  return mem.ped_side > 15 ? ["ped_side"] : []; // (15 s: long enough to cross any street at a walk)
}
/** Does the driven vehicle st hold up a priority vehicle on an urgent task (agents: the traffic near it) for 4 s? Art. 27(5). */
export function holdsUp(st, agents, mem, dt) {
  const on = agents.some((a) => { if (!a.urgent) return false; const dx = st.x - a.x, dy = st.y - a.y, f = dx * Math.cos(a.h) + dy * Math.sin(a.h), l = dx * Math.sin(a.h) - dy * Math.cos(a.h); return f > 0 && f < 25 && Math.abs(l) < 1.8 && a.v < 5; });
  mem.prio = on ? (mem.prio || 0) + dt : 0;
  return mem.prio > 4;
}
