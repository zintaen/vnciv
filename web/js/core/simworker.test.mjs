// node web/js/core/simworker.test.mjs — the worker protocol gives the very agents of an in-thread sim (same scene +
// same start ⇒ same agents, whichever thread ran it), and the client falls back to in-thread where no worker can start.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handle, FIELDS, graphFor } from "./simworker.js";
import { createSharedSim, setSimWorker } from "./simclient.js";
import { createWorldSim } from "./sim.js";
import { boxesOverlap } from "./traffic.js";
import { VEH } from "../ext/street/mix.js";

const doc = JSON.parse(readFileSync(new URL("../../data/core/roads/dn.json", import.meta.url)));
const T0 = 1764000000, t = T0 + 4.2;
const ref = createWorldSim(graphFor({ doc, half: doc.half_m }), { scene: "dn" });
ref.advance(t);
handle({ type: "open", key: 1, scene: "dn", doc: structuredClone(doc), half: doc.half_m });
const r = handle({ type: "step", key: 1, t });
assert.equal(r.buf.length, ref.agents.length * FIELDS);
ref.agents.forEach((a, i) => {
  const o = i * FIELDS;
  assert.deepEqual([r.buf[o], r.strings[r.buf[o + 1]], r.strings[r.buf[o + 2]], r.buf[o + 3], r.buf[o + 4], r.buf[o + 5], r.buf[o + 6], r.buf[o + 7]],
    [a.id, a.kind, a.group, a.x, a.y, a.h, a.alpha, a.v], `agent ${i}`);
});
// as the page draws them (core/simclient.js): 0.25 s on from a reply, no two of one street 0.15 m inside each other (two motorbikes were, 0.23 m: it moved each on by its own speed, whoever was there)
{
  let near = 0; const inside = [];
  for (let k = 1; k < 90; k++) {
    const q = handle({ type: "step", key: 1, t: t + k * 0.35 }), B = q.buf, d1 = Math.min(0.25, q.left), d2 = 0.25 - d1, by = new Map();
    for (let o = 0; o < B.length; o += FIELDS) { const v = VEH[q.strings[B[o + 1]]], w = B[o + 10]; if (w) (by.get(w) || by.set(w, []).get(w)).push({ id: B[o], x: B[o + 3] + B[o + 11] * d1 + Math.cos(B[o + 5]) * B[o + 13] * d2, y: B[o + 4] + B[o + 12] * d1 + Math.sin(B[o + 5]) * B[o + 13] * d2, h: B[o + 5], len: v.lenM, w: v.wM }); }
    for (const l of by.values()) for (const a of l) for (const b of l) if (a.id < b.id && Math.hypot(a.x - b.x, a.y - b.y) < (a.len + b.len) / 2 + 1) { near++; if (boxesOverlap(a, b, 0.075)) inside.push([k, a.id, b.id]); }
  }
  assert.ok(near > 100, `${near} near each other`); assert.deepEqual(inside, []);
}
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
assert.deepEqual(W.agents.map((a) => [a.id, a.kind, a.group, a.x, a.y, a.alpha, a.svc, a.urgent]), ref.agents.map((a) => [a.id, a.kind, a.group, a.x, a.y, a.alpha, a.svc, a.urgent]));
assert.ok(W.agents.some((a) => a.svc), "the services' vehicles are known on the page too");
W.advance(t + 0.1); // (a frame later, before the next reply: moved on along the heading)
const a0 = ref.agents.find((a) => a.v > 1), a1 = W.agents.find((a) => a.id === a0.id);
assert.ok(Math.abs(Math.hypot(a1.x - a0.x, a1.y - a0.y) - a0.v * 0.1) < 1e-5);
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
  const alone = createWorldSim(graphFor({ doc, half: doc.half_m }), { scene: "dn" }); alone.advance(t); // (the same run without the walker)
  const at = (r, id) => { for (let o = 0; o < r.buf.length; o += FIELDS) if (r.buf[o] === id) return { x: r.buf[o + 3], y: r.buf[o + 4], h: r.buf[o + 5], v: r.buf[o + 7] }; return null; };
  const r0 = handle({ type: "step", key: 7, t });
  let id = null, p = null;
  for (let o = 0; o < r0.buf.length; o += FIELDS) if (r0.buf[o + 7] > 6 && r0.strings[r0.buf[o + 2]] !== "bike") { id = r0.buf[o]; p = at(r0, id); break; }
  assert.ok(id !== null, "a car moving");
  const zebra = [{ x: p.x + Math.cos(p.h) * 14, y: p.y + Math.sin(p.h) * 14, v: 0, r: 0.5 }];
  let a, b;
  for (let k = 1; k <= 10; k++) { a = at(handle({ type: "step", key: 7, t: t + k * 0.5, obstacles: zebra }), id); alone.advance(t + k * 0.5); b = alone.agents.find((q) => q.id === id); }
  const gone = (q) => Math.hypot(q.x - p.x, q.y - p.y);
  assert.ok(a && a.v < 0.5 && gone(a) < 14 - 0.5, `stopped short of the walker (v ${a?.v?.toFixed(2)}, ${a && gone(a).toFixed(1)} m)`);
  assert.ok(!b || gone(b) > gone(a) + 3, "without the walker it drives on");
  handle({ type: "close", key: 7 });
}
console.log(`simworker.test: ok (${ref.agents.length} agents identical)`);

// over the border: a square and a street tile beside it, turned 3° and 300 m apart on the map, one road through both (each has 50 m of the other's side)
{
  const k = Math.PI / 60, c = Math.cos(k), s = Math.sin(k), F = { a: c, b: -s, c: s, d: c, tx: 0, ty: 0 };
  const row = (y, x0, x1, f) => [1, ...f(x0, y), ...f(x1, y)];
  const M = (x, y) => [c * x - s * y - 600 * c, s * x + c * y - 600 * s]; // (square's metres → the tile's, whose centre lies 600 m along the road)
  const { join, leave, look } = await import("./simworker.js");
  const A = join({ scene: "a", roads: [row(0, -350, 350, (x, y) => [x, y])], half: 300, frame: F }, "a");
  const B = join({ scene: "b", roads: [row(0, 240, 960, M)], half: 300, frame: { a: 1, b: 0, c: 0, d: 1, tx: 600 * c, ty: 600 * s }, tile: true, id0: 1e7 }, "b");
  const T = 1764000000, far = { x: 0, y: 0, r: Infinity }, was = new Map(); let over = 0, lost = 0, jumps = 0, clash = 0;
  A.sim.max = B.sim.max = 24;
  for (let i = 0; i <= 1200; i++) {
    const t = T + i / 2, all = new Map(), X = [];
    if (i % 2) { look(A, "a", t, Infinity, [], far); look(B, "b", t, Infinity, [], far); } else { look(B, "b", t, Infinity, [], far); look(A, "a", t, Infinity, [], far); }
    for (const [R, G] of [[A, A.sim.sim.agents], [B, B.sim.sim.agents]]) for (const a of G) {
      if (a.leaving) continue; const x = R === A ? a.x : c * (a.x + 600 * c) + s * (a.y + 600 * s), y = R === A ? a.y : -s * (a.x + 600 * c) + c * (a.y + 600 * s);
      assert.ok(!all.has(a.id), "never two of it"); all.set(a.id, [x, y, R, a.v]); X.push([x, y, a]);
    }
    for (const [id, q] of was) { const n = all.get(id); if (!n) { if (Math.abs(q[0] - 300) < 40) lost++; continue; } if (n[2] !== q[2]) over++; if (Math.hypot(n[0] - q[0], n[1] - q[1]) > Math.max(q[3], n[3]) * 0.5 + 0.8) jumps++; }
    for (let u = 0; u < X.length; u++) for (let v = u + 1; v < X.length; v++) if (Math.abs(X[u][1] - X[v][1]) < 0.7 && Math.abs(X[u][0] - X[v][0]) < (X[u][2].len + X[v][2].len) / 2 - 0.2) clash++;
    was.clear(); for (const [id, q] of all) was.set(id, q);
  }
  assert.ok(over > 10, `they drive over the border: ${over}`);
  assert.deepEqual([lost, jumps, clash], [0, 0, 0], "none is lost, jumps or runs into another there");
  leave(B, "b"); look(A, "a", T + 601, Infinity, [], far); leave(A, "a"); // (the neighbour gone: it goes on alone)
}
{ // knocked off the road, the vehicle drives on from where it stood: the same one, once, from rest; where there is no road it stays as it is
  const s = createWorldSim(graphFor({ doc, half: doc.half_m }), { scene: "dn" }), R = { sim: s, frame: null }, { back } = await import("./simworker.js"); s.advance(t);
  let n = 0; for (const a of s.agents.filter((q) => q.v > 3).slice(0, 40).map((q) => ({ ...q }))) {
    const T = t + 5 + n * 6; s.advance(T); const got = back(R, { id: a.id, kind: a.kind }, a.x, a.y, a.h); if (!got || got === "wait") continue;
    n++; s.advance(T + 0.6); const same = s.agents.filter((q) => q.id === a.id); assert.equal(same.length, 1); assert.ok(Math.hypot(same[0].x - a.x, same[0].y - a.y) < 4.5 && same[0].v < 3, `back at its place: ${Math.hypot(same[0].x - a.x, same[0].y - a.y)}`); assert.equal(same[0].kind, a.kind);
    s.advance(T + 5.5); if (n > 9) break;
  }
  assert.ok(n > 5, `${n} came back`); const c0 = s.agents.length; assert.equal(back(R, { id: 1, kind: 0 }, 1e6, 1e6, 0), null); assert.equal(s.agents.length, c0);
}
