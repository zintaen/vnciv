// core/simworker: the shared traffic sim (core/sim.js) off the main thread. A module Web Worker (started by
// core/simclient.js); handle(msg) is the whole protocol, so node tests run it in-thread. Messages:
//   {type: "open", key, scene, tourist, region?, doc?, roads?, half, frame?, tile?, id0?} → joins the scene's run (one for all who have it open), or starts it: builds the drive graph exactly as the views did
//     (the core roads doc, classes 0–4; the scene rows when there is no doc) and createWorldSim;
//   {type: "step", key, t, obstacles, view} → advance(t) to the end, reply {key, t, left, buf, strings}: buf a Float64Array of
//     FIELDS per agent (id, kind, group, x, y, h, alpha, v, svc, urgent, way (its street's OSM way), vx, vy (its way for the next left s), on (its speed after that), len, w (its own); kind / group / svc ("": none; core/priority.js) as indexes into strings), transferred; posts: the police who direct traffic there; crashes: who ran into each other (view.human: whom the drivers' mistakes are made for, core/rules/driver.js);
//   {type: "signs", key, rows} → the standing signs (core/law.js lawRows) its traffic keeps to from now on (open: rows, the same);
//   {type: "back", key, b: {id, kind}, x, y, h} → who was knocked off the road there drives on (core/traffic.js rejoin), in the square or the tile the place is in;
//   {type: "call", key, c: {id, svc, x, y, from?}} → a vehicle of that service comes to (x, y) (core/calls.js), or the one called with that id goes there instead; the replies' calls [{id, at, a (its agent), x, y, h, v}] say how far it is;
//   {type: "home", key, id, to?} → its work there is done: it drives to {x, y} if given, and on as anybody;
//   {type: "close", key}.
import { buildGraph, pointAt } from "./graph.js";
import { decodeRoads, DRIVEN } from "./roads.js";
import { bindLaw } from "./law.js";
import { createWorldSim } from "./sim.js";

export const FIELDS = 16;
const sims = new Map(), strings = [], sIdx = new Map();
const si = (s) => { let i = sIdx.get(s); if (i === undefined) { i = strings.length; strings.push(s); sIdx.set(s, i); } return i; };

/** The drive graph both views use for a scene: the core roads doc (or that doc already decoded with DRIVEN: core), else
 *  the scene's own rows. */
export const graphFor = ({ doc = null, core = doc ? decodeRoads(doc, DRIVEN) : null, roads = [], half, at = null }) => buildGraph(roads, { half, core, at });

/** One run per scene for all who have it open (the 2D map and the role-play on one page draw the same vehicles); the last to close it ends it. */
const runs = new Map(), createRun = (m, id) => { const g = m.graph || graphFor(m), R = { g, id, seen: new Map() }, sim = createWorldSim(g, { scene: m.scene, tourist: !!m.tourist, region: m.region || null, id0: m.id0 || 1, seam: seamOf(R) }); return Object.assign(R, { sim, advance: sim.advance, agents: sim.agents }); };

/** The square and the street tiles round it are one country: where the place of two runs on the map is known (m.frame: the affine {a, b, c, d, tx, ty} to common metres;
 *  m.half; m.tile: what lies in the square is the square's), a vehicle drives over the border from the one into the other, the same one (its id), and those behind it see it there. */
const EDGE = 30, turnOf = (f) => Math.atan2(f.c, f.a), into = (f, X, Y) => { const u = X - f.tx, v = Y - f.ty, k = f.a * f.d - f.b * f.c; return [(f.d * u - f.b * v) / k, (f.a * v - f.c * u) / k]; };
const across = (A, B, x, y) => into(B.frame, A.frame.a * x + A.frame.b * y + A.frame.tx, A.frame.c * x + A.frame.d * y + A.frame.ty);
const inBox = (R, x, y) => Math.abs(x) < R.half && Math.abs(y) < R.half;
const inside = (R, x, y) => !R.frame || (inBox(R, x, y) && !(R.tile && [...runs.values()].some((q) => q.frame && !q.tile && inBox(q, ...across(R, q, x, y)))));
function seamOf(R) {
  return {
    inside: (x, y) => inside(R, x, y),
    share: () => { if (!R.frame) return 1; if (R.of !== runs.size) { R.of = runs.size; let own = 0, all = 0; for (const e of R.g.edges) { const n = Math.ceil(e.len / 40), l = (e.len * ((e.lanesF ?? e.lanes) + (e.lanesB ?? e.lanes))) / n; for (let k = 0; k < n; k++) { const [x, y] = pointAt(e, ((k + 0.5) * e.len) / n, 1, 0); all += l; if (inside(R, x, y)) own += l; } } R.share = all ? own / all : 1; } return R.share; },
    pass(a, x, y, h) {
      for (const q of runs.values()) {
        if (q === R || !q.frame || !q.sim?.sim) continue;
        const [u, v] = across(R, q, x, y); if (!inside(q, u, v)) continue;
        const b = q.sim.sim.adopt(a, u, v, h + turnOf(R.frame) - turnOf(q.frame), q.sim.wall < R.sim.wall - 0.25 ? q.sim.next : undefined);
        if (b && b !== "wait") { if (a.call) { const c = a.call; q.sim.sim.take(b, c, ...(c.x === undefined ? [u, v] : across(R, q, c.x, c.y))); c.run = q; } [b.px, b.py] = a.px === undefined ? [b.x, b.y] : across(R, q, a.px, a.py); return "gone"; }
        return b;
      }
      return null;
    },
  };
}
/** Those of the runs next door just over the border, as things on the road (each its two ends). */
function beyond(R) {
  if (!R.frame) return [];
  if (R.nb && R.nb.at === R.sim.wall) return R.nb.list;
  const list = [];
  for (const q of runs.values()) if (q !== R && q.frame && q.sim?.sim) for (const a of q.sim.sim.agents) {
    if (a.leaving === "next") continue; const [x, y] = across(q, R, a.x, a.y);
    if (Math.abs(x) > R.half + EDGE || Math.abs(y) > R.half + EDGE || inside(R, x, y) || ![[EDGE, 0], [-EDGE, 0], [0, EDGE], [0, -EDGE]].some(([u, v]) => inside(R, x + u, y + v))) continue;
    const h = a.h + turnOf(q.frame) - turnOf(R.frame), d = (a.len - a.w) / 2; for (const k of d > 0.3 ? [d, -d] : [0]) list.push({ x: x + Math.cos(h) * k, y: y + Math.sin(h) * k, v: a.v, r: a.w / 2 });
  }
  R.nb = { at: R.sim.wall, list }; return list;
}
export function join(m, key) {
  const id = `${m.scene}|${!!m.tourist}|${m.region || ""}`; let R = runs.get(id);
  if (!R) runs.set(id, (R = createRun(m, id)));
  if (m.frame) Object.assign(R, { frame: m.frame, half: m.half, tile: !!m.tile, of: -1 }); // (the role-play joins the 2D map's run: from now on it has neighbours)
  R.seen.set(key, null); return R;
}
/** b {id, kind} drives on from (x, y), heading h in R's frame. → as rejoin. */
export function back(R, b, x, y, h) {
  for (const q of R.frame ? runs.values() : [R]) {
    if (!q.sim?.sim || (q !== R && !q.frame)) continue;
    const [u, v] = q === R ? [x, y] : across(R, q, x, y); if (!inside(q, u, v)) continue;
    const a = q.sim.sim.rejoin(b, u, v, q === R ? h : h + turnOf(R.frame) - turnOf(q.frame));
    if (a && a !== "wait") for (const o of runs.values()) if (o !== q && o.frame && R.frame) o.sim?.sim?.drop(b.id); // (it had driven on into the next one meanwhile)
    return a;
  }
  return null;
}
/** c {id, svc, x, y, from {x, y} | null} in R's frame: a vehicle of that service is sent there, in the square or the tile the place is in. */
export function call(R, c) {
  const q = (R.frame && [...runs.values()].find((r) => r.frame && r.sim?.sim && inside(r, ...across(R, r, c.x, c.y)))) || R; if (!q.sim?.sim) return;
  const there = (p) => { if (q === R) return p; const [x, y] = across(R, q, p.x, p.y); return { x, y }; };
  const o = R.calls?.get(c.id); if (o) { const p = o.run === R ? c : (([x, y]) => ({ x, y }))(across(R, o.run, c.x, c.y)); o.run.sim.sim.move(o, p.x, p.y); return; } // (one on its way is told the new place)
  (R.calls ||= new Map()).set(c.id, q.sim.sim.call({ svc: c.svc, ...there(c), from: c.from ? there(c.from) : null, run: q }));
}
/** The one called with this id is done there: it drives to {x, y} (R's frame) and on as anybody. */
export function home(R, id, to = null) { const c = R.calls?.get(id); if (!c) return; R.calls.delete(id); if (to && c.run !== R) { const [x, y] = across(R, c.run, to.x, to.y); to = { x, y }; } c.run.sim.sim.home(c, to); }
/** Those called and not done, in R's frame. */
export const callsOf = (R) => (R.calls ? [...R.calls].map(([id, c]) => { const a = c.a; if (!a) return { id, at: c.at }; const q = c.run, [x, y] = q === R ? [a.x, a.y] : across(q, R, a.x, a.y); return { id, at: c.at, a: a.id, x, y, h: q === R ? a.h : a.h + turnOf(q.frame) - turnOf(R.frame), v: a.v }; }) : []);
export function leave(R, key) { R.seen.delete(key); if (!R.seen.size) runs.delete(R.id); }
/** One viewer's step: who stands in the way and who looks from where holds for the run until that viewer's next step (2 s). */
export function look(R, key, t, budget, obstacles, view) {
  R.seen.set(key, { t, obstacles, view }); const all = [...R.seen.values()].filter((v) => v && Math.abs(t - v.t) < 2), V = all.map((v) => v.view);
  return R.advance(t, budget, [...(all.length > 1 ? all.flatMap((v) => v.obstacles) : obstacles), ...beyond(R)], V.length === 1 || !V.some(Boolean) ? V[0] : { human: V.find((v) => v?.human)?.human, x: 0, y: 0, r: Infinity, hour: V.find((v) => v?.hour != null)?.hour }); // (two looking at once: anywhere may be in sight; nobody says from where: as with one such viewer, or the police and the checks at the kerb never came)
}

/** The police who direct traffic in the run R now (core/police.js list), and those who stop offenders at the kerb (core/offence.js: sig "watch" | "wave" | "fine"). */
export const postsOf = (R) => { const s = R.sim?.sim; return s?.police ? [...s.police.list(), ...s.checks.list()] : []; };

/** Those of the run R who ran into each other since the last call (core/traffic.js crashes): for the viewer they do it for (view.human). */
export const crashesOf = (R, view) => (view?.human ? R.sim?.sim?.crashes() || [] : []);

export function handle(m) {
  if (m.type === "open") { const R = join(m, m.key); R.sim.ahead = true; if (m.rows) bindLaw(R.g, m.rows); sims.set(m.key, R); return null; }
  const sim = sims.get(m.key);
  if (!sim) return null;
  if (m.type === "close") { sims.delete(m.key); leave(sim, m.key); return null; }
  if (m.type === "back") { back(sim, m.b, m.x, m.y, m.h); return null; }
  if (m.type === "call") { call(sim, m.c); return null; }
  if (m.type === "home") { home(sim, m.id, m.to); return null; }
  if (m.type === "signs") { bindLaw(sim.g, m.rows); return null; }
  look(sim, m.key, m.t, Infinity, m.obstacles || [], m.view || null);
  const A = sim.agents, buf = new Float64Array(A.length * FIELDS);
  for (let i = 0, o = 0; i < A.length; i++, o += FIELDS) {
    const a = A[i];
    buf[o] = a.id; buf[o + 1] = si(a.kind); buf[o + 2] = si(a.group); buf[o + 3] = a.x; buf[o + 4] = a.y; buf[o + 5] = a.h; buf[o + 6] = a.alpha; buf[o + 7] = a.v; buf[o + 8] = si(a.svc || ""); buf[o + 9] = a.urgent; buf[o + 10] = a.way; buf[o + 11] = a.vx; buf[o + 12] = a.vy; buf[o + 13] = a.on; buf[o + 14] = a.len; buf[o + 15] = a.w;
  }
  return { key: m.key, t: m.t, left: sim.sim.left, buf, strings, posts: postsOf(sim), calls: callsOf(sim), crashes: crashesOf(sim, m.view) };
}

if (globalThis.WorkerGlobalScope && globalThis instanceof globalThis.WorkerGlobalScope) {
  globalThis.onmessage = (e) => { const r = handle(e.data); if (r) /** @type {any} */ (globalThis).postMessage(r, [r.buf.buffer]); };
}
