// The queues round the player: node tools/queue_gate.mjs [town x y hour seconds seed] (default: Pasteur in District 1 at 17:30).
// A queue may stand long in the rush hour, but it has to clear: an arm nobody leaves for two cycles of a light (120 s) while
// somebody stands at its head, two bodies more than 2 cm into one another, or a vehicle that comes out of nothing or vanishes
// (but for a crash: the bodies go on in the 3D world) less than 340 m down the street the player looks along, are faults (exit 1).
import { readFileSync } from "node:fs";
import { graphFor } from "../web/js/core/simworker.js";
import { createWorldSim } from "../web/js/core/sim.js";
import { boxesOverlap, layersMeet } from "../web/js/core/traffic.js";

const [town = "hcm", X = 446, Y = 91, H = 17.5, SEC = 300, SEED = 4] = process.argv.slice(2);
const x = +X, y = +Y, R = 675, CYCLES = 120, STAND = 90, CELL = 12;
const g = graphFor({ doc: JSON.parse(readFileSync(new URL(`../web/data/core/roads/${town}.json`, import.meta.url), "utf8")) });
const world = createWorldSim(g, { scene: town, seed: +SEED }), view = { x, y, r: R, hour: +H, human: { x, y, r: 160 } };
const spot = new Map(), stood = new Set(), through = new Set(), left = new Map(), on = new Map(), dead = new Map();
const down = (X, Y) => { const d = Math.hypot(X - x, Y - y); for (let u = 8; u < d; u += 8) if (!g.near(x + ((X - x) * u) / d, y + ((Y - y) * u) / d, 14)) return false; return d < 340; }, hit = new Set(), magic = new Set(); let was = new Map();
let n = 0, v = 0, longest = 0;
for (let k = 0; k < SEC * 2; k++) {
  const t = k / 2; world.advance(1798160400 + (+H - 8) * 3600 + t, Infinity, [], view);
  const L = world.sim.agents.filter((a) => a.state !== "out" && Math.hypot(a.x - x, a.y - y) < R), cells = new Map(), heads = new Map(), now = new Map(world.sim.agents.map((a) => [a.id, { x: a.x, y: a.y, u: Math.cos(a.h) * a.v, w: Math.sin(a.h) * a.v }]));
  for (const h of world.sim.crashes()) hit.add(h.a.id).add(h.b.id);
  if (k > 2) for (const [p, q, how] of [[was, now, "gone"], [now, was, "new"]]) for (const [id, a] of p) if (!q.has(id) && !hit.has(id) && down(a.x, a.y) && down(a.x + a.u, a.y + a.w) /* (not round a corner a moment later) */) magic.add(`${id} ${how} at ${a.x.toFixed(0)},${a.y.toFixed(0)}, ${t} s`);
  was = now;
  for (const a of L) {
    n++; v += a.v; longest = Math.max(longest, a.idle);
    const p = spot.get(a.id); if (!p || Math.hypot(p.x - a.x, p.y - a.y) > 1) spot.set(a.id, { x: a.x, y: a.y, t }); else if (t - p.t > STAND) stood.add(a.id);
    const arm = a.e.id * 2 + +(a.dir > 0), was = on.get(a.id); if (was !== undefined && was !== arm) left.set(was, t); on.set(a.id, arm);
    const h = heads.get(arm); if (!h || a.s > h.s) heads.set(arm, a);
    const c = Math.floor(a.x / CELL) * 65536 + Math.floor(a.y / CELL); (cells.get(c) || cells.set(c, []).get(c)).push(a);
  }
  for (const [arm, h] of heads) { // (since when nobody left it: its head stands, near its end)
    if (!left.has(arm) || (h.v > 0.3 && h.e.len - h.s > 40)) left.set(arm, t);
    if (t - left.get(arm) >= CYCLES && h.idle > 30) dead.set(arm, `way ${h.e.osm} edge ${h.e.id} at ${h.x.toFixed(0)},${h.y.toFixed(0)}: ${t - left.get(arm)} s, ${h.why}`);
  }
  for (const arm of [...left.keys()]) if (!heads.has(arm)) left.delete(arm);
  for (const a of L) for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const b of cells.get((Math.floor(a.x / CELL) + i) * 65536 + Math.floor(a.y / CELL) + j) || [])
    if (b.id > a.id && (a.e === b.e || layersMeet(g, a.e, b.e, a.x, a.y)) && boxesOverlap(a, b, 0.021)) through.add(`${a.id} and ${b.id} at ${a.x.toFixed(0)},${a.y.toFixed(0)}`);
}
console.log(`${town} ${H} h seed ${SEED}: ${(n / SEC / 2).toFixed(0)} in sight, ${((v / n) * 3.6).toFixed(1)} km/h; over ${STAND} s within 1 m: ${stood.size} (${((stood.size / (n / 120)) * 1000).toFixed(1)} per 1,000 vehicle-minutes), longest ${longest.toFixed(0)} s; arms nobody left for ${CYCLES} s: ${dead.size}; through one another: ${through.size}; come or gone in sight: ${magic.size}`);
for (const s of [...dead.values(), ...through, ...[...magic].slice(0, 9)]) console.log("  " + s);
process.exit(dead.size || through.size || magic.size ? 1 : 0);
