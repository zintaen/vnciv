// core/simclient: the views' handle on the shared traffic sim (core/sim.js), run in a module Web Worker
// (core/simworker.js) when the page can start one, else in-thread (node, old browsers). The same interface as
// createWorldSim: advance(t, budgetMs, obstacles) → true once agents are there, agents [{id, kind, group, x, y, h,
// alpha, v}]. With the worker, advance posts t and returns the latest reply (computed for the t it asked, so the
// same scene + time ⇒ the same agents in both views), moved on along each heading by v × (t − its t), ≤ 0.25 s.
// The entry modules start the worker (setSimWorker): the build gives a worker URL only to entries (tools/build.py).
import { createWorldSim } from "./sim.js";
import { FIELDS, graphFor } from "./simworker.js";

let spawn = null, worker = null, seq = 0;
const replies = new Map();
/** f() → a new Worker on core/simworker.js (the first caller's wins). */
export const setSimWorker = (f) => { spawn ??= f; };
function getWorker() {
  if (worker === null && spawn) {
    try {
      worker = spawn();
      worker.onmessage = (e) => replies.get(e.data.key)?.(e.data);
      worker.onerror = () => { worker = false; }; // ponytail: open sims stall (no agents) until the scene is reopened in-thread
    } catch { worker = false; }
  }
  return worker || null;
}

/** {scene, tourist, doc (core roads doc) | roads (scene rows), half, graph (in-thread: reuse a built one)}. */
export function createSharedSim(o) {
  const w = getWorker();
  if (!w) { const sim = createWorldSim(o.graph || graphFor(o), { scene: o.scene, tourist: !!o.tourist }); return { advance: sim.advance, agents: sim.agents, close() {}, worker: false }; }
  const key = ++seq, agents = [], pool = [];
  let snap = null, pending = false;
  replies.set(key, (r) => { pending = false; snap = r; });
  w.postMessage({ type: "open", key, scene: o.scene, tourist: !!o.tourist, doc: o.doc || null, roads: o.doc ? [] : o.roads || [], half: o.half });
  function advance(t, _budgetMs, obstacles = []) {
    if (!pending) { pending = true; w.postMessage({ type: "step", key, t, obstacles }); }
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
  return { advance, agents, close() { replies.delete(key); w.postMessage({ type: "close", key }); }, worker: true };
}
