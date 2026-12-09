// core/simclient: the views' handle on the shared traffic sim (core/sim.js), run in a module Web Worker
// (core/simworker.js) when the page can start one, else in-thread (node, old browsers). The same interface as
// createWorldSim: advance(t, budgetMs, obstacles) → true once agents are there, agents [{id, kind, group, x, y, h,
// alpha, v}], at() (the t of those agents). With the worker, advance posts t and returns the latest reply (computed for the t it asked, so the
// same scene + time ⇒ the same agents in both views), moved on along each heading by v × (t − its t), ≤ 0.25 s.
// The entry modules start the worker (setSimWorker): the build gives a worker URL only to entries (tools/build.py).
import { createWorldSim } from "./sim.js";
import { FIELDS, graphFor } from "./simworker.js";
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
      // a crashed worker (out of memory, a throw): a new one, the open sims replayed into it (same scene + time ⇒ the
      // same agents, so the views resync at their next step); after 3 crashes they go on in-thread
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

const inThread = (o) => createWorldSim(o.graph || graphFor(o), { scene: o.scene, tourist: !!o.tourist });
/** {scene, tourist, doc (core roads doc) | roads (scene rows), half, at (core/graph.js buildGraph's), graph (in-thread: reuse a built one)}. */
export function createSharedSim(o) {
  const w = getWorker();
  if (!w) { const sim = inThread(o); return { advance: sim.advance, agents: sim.agents, at: () => null, close() {}, worker: false }; }
  const key = ++seq, agents = [], pool = [];
  let local = null; // (the worker gave up: in-thread from here)
  let snap = null, pending = false;
  // (null: the worker restarted, ask again; the last reply's buffer goes at once: a step's buffer every frame was the
  // phone's steady heap growth between collections, ~1 MB/s)
  replies.set(key, (r) => { pending = false; if (r) { if (snap) free(snap.buf); snap = r; } });
  const open = { type: "open", key, scene: o.scene, tourist: !!o.tourist, doc: o.doc || null, roads: o.doc ? [] : o.roads || [], half: o.half, at: o.at || null };
  opens.set(key, open); w.postMessage(open);
  function advance(t, budgetMs, obstacles = []) {
    if (worker === false) {
      local ??= inThread(o);
      const ok = local.advance(t, budgetMs, obstacles);
      agents.length = 0; agents.push(...local.agents);
      return ok;
    }
    if (!pending && worker) { pending = true; worker.postMessage({ type: "step", key, t, obstacles }); }
    if (!snap) return false;
    const B = snap.buf, S = snap.strings, dt = Math.max(0, Math.min(0.25, t - snap.t));
    agents.length = 0;
    for (let i = 0, o = 0; o < B.length; i++, o += FIELDS) {
      const a = pool[i] || (pool[i] = {});
      a.id = B[o]; a.kind = S[B[o + 1]]; a.group = S[B[o + 2]]; a.h = B[o + 5]; a.alpha = B[o + 6]; a.v = B[o + 7];
      a.x = B[o + 3] + Math.cos(a.h) * a.v * dt; a.y = B[o + 4] + Math.sin(a.h) * a.v * dt;
      agents.push(a);
    }
    return true;
  }
  // at(): the t the agents were computed for (the last reply's; null: in-thread, always the t asked). A view that jumps in
  // time (the time seek, a tab back from sleep) shows the old reply moved on by ≤ 0.25 s until the new one is in.
  return { advance, agents, at: () => (local ? null : snap ? snap.t : null), close() { replies.delete(key); opens.delete(key); if (worker) worker.postMessage({ type: "close", key }); }, worker: true };
}
