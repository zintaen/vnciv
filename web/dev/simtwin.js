// What the page knows of the roads against what the traffic's own worker knows (core/simworker.js builds a road graph of its own: whatever the page writes
// on its graph and does not send never reaches the traffic). record() before the page loads keeps what each worker is told; compare() gives the same to a
// second worker and lays each road and each junction of the two graphs side by side, field by field.
import { MIX } from "../js/ext/street/mix.js";
import { graphFor, handle, join } from "../js/core/simworker.js";
import { laneWalls } from "../js/ext/game/drive/lanewalls.js";

/** A road, a junction or a table as plain text; its Infinity, holes and typed arrays too. */
export const flat = (o) => JSON.stringify(o, (k, v) => (ArrayBuffer.isView(v) ? [.../** @type {any} */ (v)] : v instanceof Map ? [...v] : v instanceof Set ? [...v] : v === Infinity ? "inf" : typeof v === "function" ? undefined : v));
const tell = (g) => ({ edges: g.edges.map((e) => Object.fromEntries(Object.entries(e).map(([k, v]) => [k, flat(v)]))), nodes: g.nodes.map((n) => Object.fromEntries(Object.entries(n).map(([k, v]) => [k, flat(v)]))), rest: { restr: flat(g.restr), lights: flat(g.lights), signals: flat(g.signals), mapped: flat(g.mapped), half: flat(g.half) } });
/** Fields of the two that differ: {field: [how many, first example]}; what is undefined or null on both sides is the same. */
export function differ(a, b) {
  const out = {}, none = (v) => v === undefined || v === "null", put = (k, at, p, q) => { const o = (out[k] ||= [0, null]); o[0]++; o[1] ??= `${at}: page ${String(p).slice(0, 80)}, worker ${String(q).slice(0, 80)}`; };
  for (const kind of ["edges", "nodes"]) { if (a[kind].length !== b[kind].length) put(kind, "count", a[kind].length, b[kind].length); a[kind].forEach((p, i) => { const q = b[kind][i] || {}; for (const k of new Set([...Object.keys(p), ...Object.keys(q)])) if (p[k] !== q[k] && !(none(p[k]) && none(q[k]))) put(`${kind}.${k}`, i, p[k], q[k]); }); }
  for (const k of Object.keys(a.rest)) if (a.rest[k] !== b.rest[k]) put(k, "graph", a.rest[k], b.rest[k]);
  return out;
}

if (globalThis.WorkerGlobalScope && globalThis instanceof globalThis.WorkerGlobalScope) {
  globalThis.onmessage = ({ data: { open, signs, step } }) => { handle(open); if (signs) handle(signs); if (step) handle(step); const R = join(open, open.key); /** @type {any} */ (globalThis).postMessage({ ...tell(R.g), mix: flat(MIX) }); };
}

/** The runs the page has open now, each compared: [{scene, n (roads), shut (roads with a lane shut), differ}]. told: globalThis.__told of the check's first script. */
export async function compare(told) {
  const L = __game.live, out = [];
  for (const m of told.values()) {
    if (!m.open || (m.open.tile ? !m.step : m.open.scene !== __game.C.id)) continue;
    const w = new Worker(new URL("./simtwin.js", import.meta.url), { type: "module" }), B = await new Promise((res, rej) => { w.onmessage = (e) => res(e.data); w.onerror = (e) => rej(new Error(e.message)); w.postMessage(m); }); w.terminate();
    if (!m.open.tile) { const g = L.graph, A = tell(g); out.push({ scene: m.open.scene, n: g.edges.length, shut: g.edges.filter((e) => e.shut).length, law: g.edges.filter((e) => e.law).length, differ: { ...differ(A, B), ...(flat(MIX) === B.mix ? {} : { mix: [1, "the shares of the vehicles"] }) } }); continue; }
    // a street tile's page keeps no graph of its own; walls in its lanes: nobody tells its traffic of them
    const g = graphFor(m.open), F = told.scene?.frame, f = m.open.frame, W = __game.world; if (!F) continue;
    const k = F.a * F.d - F.b * F.c, toScene = (x, y) => { const u = f.a * x + f.b * y + f.tx - F.tx, v = f.c * x + f.d * y + f.ty - F.ty; return [(F.d * u - F.b * v) / k, (F.a * v - F.c * u) / k]; }, v = m.step.view || { x: 0, y: 0 };
    const marks = laneWalls(g, v.x, v.y, 110, (x, y, r) => W.block.built(...toScene(x, y), r)); out.push({ scene: m.open.scene, n: g.edges.length, walls: marks.length, left: marks.left, shut: g.edges.filter((e) => e.shut).length, told: B.edges.filter((e) => e.shut).length });
  }
  return out;
}
