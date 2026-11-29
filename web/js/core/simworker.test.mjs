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
setSimWorker(() => { const w = { postMessage: (m) => queueMicrotask(() => { const r = handle(structuredClone(m)); if (r) w.onmessage({ data: r }); }) }; return w; });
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
console.log(`simworker.test: ok (${ref.agents.length} agents identical)`);
