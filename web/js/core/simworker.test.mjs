// node web/js/core/simworker.test.mjs — the worker protocol gives the very agents of an in-thread sim (same scene +
// time ⇒ same agents, whichever thread ran it), and the client falls back to in-thread where no worker can start.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handle, FIELDS, graphFor } from "./simworker.js";
import { createSharedSim, setSimWorker } from "./simclient.js";
import { createWorldSim, WINDOW } from "./sim.js";

const doc = JSON.parse(readFileSync(new URL("../../data/core/roads/dn.json", import.meta.url)));
const T0 = 1764000000 - (1764000000 % WINDOW), t = T0 + 31.7;
const ref = createWorldSim(graphFor({ doc, half: doc.half_m }), { scene: "dn" });
ref.advance(t);
handle({ type: "open", key: 1, scene: "dn", doc: structuredClone(doc), half: doc.half_m });
handle({ type: "step", key: 1, t: T0 + 10 });
const r = handle({ type: "step", key: 1, t });
assert.equal(r.buf.length, ref.agents.length * FIELDS);
ref.agents.forEach((a, i) => {
  const o = i * FIELDS;
  assert.deepEqual([r.buf[o], r.strings[r.buf[o + 1]], r.strings[r.buf[o + 2]], r.buf[o + 3], r.buf[o + 4], r.buf[o + 5], r.buf[o + 6], r.buf[o + 7]],
    [a.id, a.kind, a.group, a.x, a.y, a.h, a.alpha, a.v], `agent ${i}`);
});
handle({ type: "close", key: 1 });
assert.equal(handle({ type: "step", key: 1, t }), null);
// no Worker here: in-thread, same agents
const c = createSharedSim({ scene: "dn", doc, half: doc.half_m });
assert.equal(c.worker, false);
c.advance(t);
assert.deepEqual(c.agents.map((a) => [a.id, a.x, a.y]), ref.agents.map((a) => [a.id, a.x, a.y]));
// the worker path (a stand-in worker running handle): the unpacked agents are the in-thread ones at the t asked
const workers = [];
setSimWorker(() => { const w = { terminate() {}, postMessage: (m) => queueMicrotask(() => { const r = handle(structuredClone(m)); if (r) w.onmessage({ data: r }); }) }; workers.push(w); return w; });
const W = createSharedSim({ scene: "dn", doc, half: doc.half_m });
assert.equal(W.worker, true);
assert.equal(W.advance(t), false); // (asked; no reply yet)
await new Promise((ok) => setTimeout(ok, 50));
assert.equal(W.advance(t), true);
assert.deepEqual(W.agents.map((a) => [a.id, a.kind, a.group, a.x, a.y, a.alpha]), ref.agents.map((a) => [a.id, a.kind, a.group, a.x, a.y, a.alpha]));
W.advance(t + 0.1); // (a frame later, before the next reply: moved on along the heading)
const a0 = ref.agents.find((a) => a.v > 1), a1 = W.agents.find((a) => a.id === a0.id);
assert.ok(Math.abs(Math.hypot(a1.x - a0.x, a1.y - a0.y) - a0.v * 0.1) < 1e-6);
W.close();
// a worker that crashes: a new one starts, the open sim is replayed into it, and the same agents come back
const W2 = createSharedSim({ scene: "dn", doc, half: doc.half_m });
W2.advance(t); await new Promise((ok) => setTimeout(ok, 50));
const before = workers.length;
handle({ type: "close", key: 2 }); // (the dead worker loses its sims: the replayed open must rebuild it)
workers.at(-1).onerror();
assert.equal(workers.length, before + 1, "a new worker");
W2.advance(t); await new Promise((ok) => setTimeout(ok, 50));
assert.ok(W2.advance(t));
assert.deepEqual(W2.agents.map((a) => [a.id, a.x, a.y]), ref.agents.map((a) => [a.id, a.x, a.y]));
// three more crashes: it goes on in-thread, with the same agents
for (let k = 0; k < 3; k++) workers.at(-1).onerror();
assert.equal(W2.advance(t), true);
assert.deepEqual(W2.agents.map((a) => [a.id, a.x, a.y]), ref.agents.map((a) => [a.id, a.x, a.y]));
W2.close();
// a walker on a zebra in front of a moving vehicle (world.crossers(), passed as obstacles through the worker): it
// brakes and stops short of the walker, where the same sim without the walker drives on
{
  handle({ type: "open", key: 7, scene: "dn", doc: structuredClone(doc), half: doc.half_m });
  handle({ type: "open", key: 8, scene: "dn", doc: structuredClone(doc), half: doc.half_m });
  const at = (r, id) => { for (let o = 0; o < r.buf.length; o += FIELDS) if (r.buf[o] === id) return { x: r.buf[o + 3], y: r.buf[o + 4], h: r.buf[o + 5], v: r.buf[o + 7] }; return null; };
  const r0 = handle({ type: "step", key: 7, t }); handle({ type: "step", key: 8, t });
  let id = null, p = null;
  for (let o = 0; o < r0.buf.length; o += FIELDS) if (r0.buf[o + 7] > 6 && r0.strings[r0.buf[o + 2]] !== "bike") { id = r0.buf[o]; p = at(r0, id); break; }
  assert.ok(id !== null, "a car moving");
  const zebra = [{ x: p.x + Math.cos(p.h) * 14, y: p.y + Math.sin(p.h) * 14, v: 0, r: 0.5 }];
  let a, b;
  for (let k = 1; k <= 10; k++) { a = at(handle({ type: "step", key: 7, t: t + k * 0.5, obstacles: zebra }), id); b = at(handle({ type: "step", key: 8, t: t + k * 0.5 }), id); }
  const gone = (q) => Math.hypot(q.x - p.x, q.y - p.y);
  assert.ok(a && a.v < 0.5 && gone(a) < 14 - 0.5, `stopped short of the walker (v ${a?.v?.toFixed(2)}, ${a && gone(a).toFixed(1)} m)`);
  assert.ok(!b || gone(b) > gone(a) + 3, "without the walker it drives on");
  handle({ type: "close", key: 7 }); handle({ type: "close", key: 8 });
}
console.log(`simworker.test: ok (${ref.agents.length} agents identical)`);
