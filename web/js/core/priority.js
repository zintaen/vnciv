// Priority vehicles (Law 36/2024/QH15 art. 27; data/law/traffic.json rules prio_*): which there are, their order among each
// other, and how the others make way. Used by traffic.js alone (and by what draws the services). Pure.
import { laneOff, laneW, lanesOf, openLane } from "./graph.js";

/** service → {veh: the street mix's body it is counted as, rank: art. 27(2), the lower goes first, lamps: art. 27(3)}. */
export const SERVICES = {
  police: { veh: "suv", rank: 2, lamps: "redblue" }, police_moto: { veh: "underbone", rank: 2, lamps: "redblue" }, ambulance: { veh: "pickup", rank: 3, lamps: "red" },
  procuracy: { veh: "suv", rank: 2, lamps: "redblue", rare: 1 }, army: { veh: "suv", rank: 2, lamps: "redblue", rare: 1 }, rescue: { veh: "pickup", rank: 4, lamps: "blue", paint: "#b3261e", rare: 1 },
  fire: { veh: "bus", rank: 1, lamps: "red", rare: 1 }, // (its body, 8.4 × 2.42 m, needs a bus's place: a box truck's is 6.93 × 2.1)
  funeral: { veh: "bus", rank: 5, lamps: null, rare: 1 }, // (no lamps, no leave to pass a red light or to speed: art. 27(3), (4) leave it out; alone it is no procession either, so it drives as anybody)
};
/** Which one the k-th is (q: its own draw): the common ones in turn, every fourth a rare one. */
const COMMON = Object.keys(SERVICES).filter((k) => !SERVICES[k].rare), RARE = Object.keys(SERVICES).filter((k) => SERVICES[k].rare);
export const serviceOf = (k, q) => (k % 4 === 3 ? RARE[Math.floor(q() * RARE.length)] : COMMON[(k % 4) % COMMON.length]);
export const SHARE = 0.004, URGENT = 0.35, CONVOY = 0.25; // (ours, no count found: services among all vehicles; the chance that one of a scene's is on an urgent task in a window; that a police car on one leads a convoy)
const SEEN = 70, STOP = 30, JAM = 3, PITCH = 2.4, EDGE = 0.15; // m: heard and seen from; they stand from here on; s: when it stands that long itself, the others drive on out of its way; the row one packs in; kept from the kerb

/** createMakeWay({agents, lanes, lk, endNode}) → the step's helper: begin() → is anybody on an urgent task?; way(a) → {d, u} when a has
 *  to make way (u is d m behind it, or coming towards it); aside(a) → where it stands meanwhile; path(u) → the off u drives at. */
export function createMakeWay({ agents, lanes, lk, endNode }) {
  const out = new Map(), at = new Map(); let any = false;
  const list = (e, dir, f) => { for (let ln = 0; ln < lanesOf(e, dir); ln++) for (const q of lanes.get(lk(e, dir, ln)) || []) f(q); };
  const room = (e, dir) => !e.oneway || lanesOf(e, dir) > 1; // (is there any to be let past in?)
  return {
    at, // (node → [{a, e, dir, lane, nx, dist}]: the urgent ones coming to it)
    begin(dt) {
      out.clear(); at.clear(); any = false;
      for (const u of agents) if (u.urgent && u.state !== "out") {
        any = true; u.jam = u.v < 0.5 ? (u.jam || 0) + dt : 0;
        let e = u.e, dir = u.dir, lane = u.lane, nx = u.next, d0 = -u.s; // (d0: from u to where e begins)
        for (let k = 0; ; k++) {
          const see = (q, d) => { if (!q.urgent && d < SEEN && d > -1 - q.len - u.len && !(out.get(q)?.d < d)) out.set(q, { d, u, e }); };
          list(e, dir, (q) => see(q, d0 + q.s - (q.len + u.len) / 2));
          if (!e.oneway) list(e, -dir, (q) => see(q, d0 + e.len - q.s - (q.len + u.len) / 2));
          d0 += e.len; const n = endNode(e, dir);
          if (d0 > 120) break;
          if (u.jam < JAM) (at.get(n) || at.set(n, []).get(n)).push({ a: u, e, dir, lane, nx, dist: d0, cv: null });
          if (!nx?.e) break;
          lane = openLane(nx.e, nx.dir, lane); e = nx.e; dir = nx.dir; nx = u.plan?.[k];
        }
      }
      return any;
    },
    way: (a) => out.get(a),
    /** The speed a that makes way for w may keep: on out of a junction first, then it stands; where there is no room to be passed it drives on. */
    speed: (a, w, clear) => (w.e === w.u.e && w.u.jam < JAM && room(a.e, a.dir) && w.d < STOP && a.s > clear ? 0 : 6),
    aside(a) {
      const e = a.e, nl = lanesOf(e, a.dir), R = nl * laneW(e) * (e.oneway ? 0.5 : 1), home = laneOff(e, a.dir, a.lane);
      return Math.max(home, R - (nl - 1 - a.lane) * PITCH - a.w / 2 - EDGE);
    },
    /** Where u drives: its lane while that is free ahead, else the first way past to the left, over the centre line when nobody comes there (art. 27(4)). */
    path(u) {
      const e = u.e, home = laneOff(e, u.dir, u.lane), lo = e.oneway ? -lanesOf(e, u.dir) * laneW(e) * 0.5 + u.w / 2 + EDGE : -0.9, near = [], L = u.lead || u;
      if (L !== u && L.e === e && L.dir === u.dir) return L.off; // (one of a convoy keeps behind its leader)
      list(e, u.dir, (q) => { if (q !== u && q.s > u.s - (q.len + u.len) / 2 - 1 && q.s < u.s + 45) near.push([q.off, q.w]); });
      if (!e.oneway) list(e, -u.dir, (q) => { const d = e.len - q.s - u.s; if (d > -(q.len + u.len) / 2 - 1 && d < 60) near.push([-q.off, q.w]); });
      const free = (o) => near.every(([x, w]) => Math.abs(x - o) >= (w + u.w) / 2 + 0.3);
      for (let o = home; o >= lo - 0.01; o -= 0.3) if (free(o)) return o;
      return u.off < home - 0.1 && !free(home) ? u.off : home;
    },
    /** f(gap, speed) for whoever comes towards u in its way. */
    ahead(u, f) {
      if (!u.e.oneway) list(u.e, -u.dir, (q) => { const d = u.e.len - q.s - u.s; if (d > 0 && d < 60 && Math.abs(-q.off - u.off) < (q.w + u.w) / 2 + 0.2) f(d - (q.len + u.len) / 2, -q.v); });
    },
  };
}
