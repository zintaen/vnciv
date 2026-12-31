// core/simclient: the views' handle on the shared traffic sim (core/sim.js), run in a module Web Worker
// (core/simworker.js) when the page can start one, else in-thread (node, old browsers). The same interface as
// createWorldSim: advance(t, budgetMs, obstacles) → true once agents are there, agents [{id, kind, group, x, y, h,
// alpha, v}], at() (the t of those agents). With the worker, advance posts t and returns the latest reply (computed for the t it asked; one run per
// scene and page: core/simworker.js join), moved on by itself for t − its t, ≤ 0.25 s: on its true way to the end of the step the reply
// holds, then along its heading only if nobody is there (core/traffic.js glide; two motorbikes were drawn 0.23 m inside each other).
// The entry modules start the worker (setSimWorker): the build gives a worker URL only to entries (tools/build.py).
import { bindLaw } from "./law.js";
import { AHEAD } from "./sim.js";
import { FIELDS, back, call, callsOf, crashesOf, home, join, leave, look, postsOf } from "./simworker.js";
import { free } from "./util.js";

let spawn = null, worker = null, seq = 0, crashes = 0;
const replies = new Map(), opens = new Map(); // key → reply handler, key → its open message (to replay on a restart)
/** f() → a new Worker on core/simworker.js (the first caller's wins). */
export const setSimWorker = (f) => { spawn ??= f; };
function getWorker() {
  if (worker === null && spawn) {
    try {
      const w = spawn();
      w.onmessage = (e) => replies.get(e.data.key)?.(e.data);
      // a crashed worker (out of memory, a throw): a new one, the open scenes opened in it again
      // (they start anew); after 3 crashes they go on in-thread
      w.onerror = () => {
        if (worker !== w) return;
        try { w.terminate?.(); } catch {}
        worker = ++crashes > 3 ? false : null;
        const nw = getWorker();
        for (const [k, m] of opens) { replies.get(k)?.(null); if (nw) nw.postMessage(m); }
      };
      worker = w;
    } catch { worker = false; }
  }
  return worker || null;
}

const inThread = (o, rows = null) => { let seen = null; const k = {}, R = join(o, k), signs = (r) => { if (R.g !== o.graph) bindLaw(R.g, r); }; if (rows) signs(rows); return { agents: R.agents, signs, advance: (t, budget, obstacles = [], view = null) => look(R, k, t, budget, obstacles, (seen = view)), crashes: () => crashesOf(R, seen), posts: () => postsOf(R), back: (b, x, y, h) => back(R, b, x, y, h), call: (c) => call(R, c), home: (id, to) => home(R, id, to), calls: () => callsOf(R), close: () => leave(R, k) }; }; // (a graph of the caller's is bound by the caller)
/** {scene, tourist, region (street/mix.js mixFor), doc (core roads doc) | roads (scene rows), half, at (core/graph.js buildGraph's), frame, tile, id0 (its neighbours: core/simworker.js), graph (in-thread: reuse a built one)}. */
export function createSharedSim(o) {
  if (o.frame) { const { a, b, c, d, tx, ty } = o.frame; o = { ...o, frame: { a, b, c, d, tx, ty } }; } // (its numbers only: a function does not go to a worker)
  const w = getWorker();
  if (!w) { const sim = inThread(o); return { advance: sim.advance, agents: sim.agents, at: () => null, signs: sim.signs, posts: sim.posts, crashes: sim.crashes, back: sim.back, call: sim.call, home: sim.home, calls: sim.calls, close: sim.close, worker: false }; }
  const key = ++seq, agents = [], pool = [];
  let local = null; // (the worker gave up: in-thread from here)
  let snap = null, pending = false; const met = [];
  // (null: the worker restarted, ask again; the last reply's buffer goes at once: a step's buffer every frame was the
  // phone's steady heap growth between collections, ~1 MB/s)
  replies.set(key, (r) => { pending = false; if (r) { if (snap) free(snap.buf); snap = r; if (r.crashes?.length) met.push(...r.crashes); } });
  const open = { type: "open", key, scene: o.scene, tourist: !!o.tourist, region: o.region || null, doc: o.doc || null, roads: o.doc ? [] : o.roads || [], half: o.half, at: o.at || null, frame: o.frame || null, tile: !!o.tile, id0: o.id0 || 1 };
  opens.set(key, open); w.postMessage(open);
  function advance(t, budgetMs, obstacles = [], view = null) {
    if (worker === false) {
      local ??= inThread(o, open.rows);
      const ok = local.advance(t, budgetMs, obstacles, view);
      agents.length = 0; agents.push(...local.agents);
      return ok;
    }
    if (!pending && worker) { pending = true; worker.postMessage({ type: "step", key, t, obstacles, view }); }
    if (!snap) return false;
    const B = snap.buf, S = snap.strings, dt = Math.max(0, Math.min(AHEAD, t - snap.t)), d1 = Math.min(dt, snap.left), d2 = dt - d1;
    agents.length = 0;
    for (let i = 0, o = 0; o < B.length; i++, o += FIELDS) {
      const a = pool[i] || (pool[i] = {});
      a.id = B[o]; a.kind = S[B[o + 1]]; a.group = S[B[o + 2]]; a.h = B[o + 5]; a.alpha = B[o + 6]; a.v = B[o + 7]; a.svc = S[B[o + 8]] || null; a.urgent = B[o + 9]; a.way = B[o + 10]; a.len = B[o + 14]; a.w = B[o + 15];
      a.x = B[o + 3] + B[o + 11] * d1 + Math.cos(a.h) * B[o + 13] * d2; a.y = B[o + 4] + B[o + 12] * d1 + Math.sin(a.h) * B[o + 13] * d2;
      agents.push(a);
    }
    return true;
  }
  // at(): the t the agents were computed for (the last reply's; null: in-thread, always the t asked). A view that jumps in
  // time (the time seek, a tab back from sleep) shows the old reply moved on by ≤ 0.25 s until the new one is in.
  /** The standing signs its traffic keeps to (core/law.js lawRows; o.graph is bound by the caller). */
  const signs = (rows) => { open.rows = rows; local?.signs(rows); if (worker) worker.postMessage({ type: "signs", key, rows }); };
  /** The police who direct traffic now: [{id, x, y, h (the way of the street he lets go), sig, say}]. */
  const posts = () => (local ? local.posts() : snap?.posts || []);
  /** b {id, kind}, knocked off the road, drives on from (x, y), heading h, if there is room (it shows by its place): core/simworker.js back. */
  const ask = (b, x, y, h) => { if (local) local.back(b, x, y, h); else worker?.postMessage({ type: "back", key, b, x, y, h }); };
  /** c {id, svc, x, y, from}: a vehicle of that service is sent there (core/simworker.js call); calls(): [{id, at, a, x, y, h, v}]; home(id, to): it is done there. */
  const send = (c) => { if (local) local.call(c); else worker?.postMessage({ type: "call", key, c }); }, done = (id, to = null) => { if (local) local.home(id, to); else worker?.postMessage({ type: "home", key, id, to }); };
  return { signs, posts, /** Who ran into each other since the last call (core/traffic.js crashes). */ crashes: () => (local ? local.crashes() : met.splice(0)), call: send, home: done, calls: () => (local ? local.calls() : snap?.calls || []), back: ask, advance, agents, at: () => (local ? null : snap ? snap.t : null), close() { local?.close(); replies.delete(key); opens.delete(key); if (worker) worker.postMessage({ type: "close", key }); }, worker: true };
}
