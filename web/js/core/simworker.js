// core/simworker: the shared traffic sim (core/sim.js) off the main thread. A module Web Worker (started by
// core/simclient.js); handle(msg) is the whole protocol, so node tests run it in-thread. Messages:
//   {type: "open", key, scene, tourist, doc?, roads?, half} → builds the drive graph exactly as the views did
//     (the core roads doc, classes 0–4; the scene rows when there is no doc) and createWorldSim;
//   {type: "step", key, t, obstacles} → advance(t) to the end, reply {key, t, buf, strings}: buf a Float64Array of
//     FIELDS per agent (id, kind, group, x, y, h, alpha, v; kind / group as indexes into strings), transferred;
//   {type: "close", key}.
import { buildGraph } from "./graph.js";
import { decodeRoads, DRIVEN } from "./roads.js";
import { createWorldSim } from "./sim.js";

export const FIELDS = 8;
const sims = new Map(), strings = [], sIdx = new Map();
const si = (s) => { let i = sIdx.get(s); if (i === undefined) { i = strings.length; strings.push(s); sIdx.set(s, i); } return i; };

/** The drive graph both views use for a scene: the core roads doc (or that doc already decoded with DRIVEN: core), else
 *  the scene's own rows. */
export const graphFor = ({ doc = null, core = doc ? decodeRoads(doc, DRIVEN) : null, roads = [], half, at = null }) => buildGraph(roads, { half, core, at });

export function handle(m) {
  if (m.type === "open") { sims.set(m.key, createWorldSim(graphFor(m), { scene: m.scene, tourist: !!m.tourist })); return null; }
  if (m.type === "close") { sims.delete(m.key); return null; }
  const sim = sims.get(m.key);
  if (!sim) return null;
  sim.advance(m.t, Infinity, m.obstacles || []);
  const A = sim.agents, buf = new Float64Array(A.length * FIELDS);
  for (let i = 0, o = 0; i < A.length; i++, o += FIELDS) {
    const a = A[i];
    buf[o] = a.id; buf[o + 1] = si(a.kind); buf[o + 2] = si(a.group); buf[o + 3] = a.x; buf[o + 4] = a.y; buf[o + 5] = a.h; buf[o + 6] = a.alpha; buf[o + 7] = a.v;
  }
  return { key: m.key, t: m.t, buf, strings };
}

if (globalThis.WorkerGlobalScope && globalThis instanceof globalThis.WorkerGlobalScope) {
  globalThis.onmessage = (e) => { const r = handle(e.data); if (r) /** @type {any} */ (globalThis).postMessage(r, [r.buf.buffer]); };
}
