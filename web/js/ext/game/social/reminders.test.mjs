// The player and the traffic law: said once, three of them bring the police, who remind a halted player; nothing while switched off.
import assert from "node:assert/strict";
import { buildGraph } from "../../../core/graph.js";
import { breach, CALL_AT, clearReminders, createReminders, GIVE_UP_MS, holdsUp, playerBreaches, SAY_MS, stepReminders, walkerBreaches } from "./reminders.js";

const r = createReminders();
assert.ok(breach(r, "speed", 0)); assert.ok(!breach(r, "speed", SAY_MS - 1), "not nagged"); assert.ok(breach(r, "speed", SAY_MS)); assert.ok(!r.calling);
for (let i = r.times.length; i < CALL_AT; i++) breach(r, "signal", SAY_MS + i);
assert.ok(r.calling);
const at = (speed, ox, now) => stepReminders(r, { x: 0, y: 0, speed, officers: [{ x: ox, y: 0 }], dt: 1, now });
assert.equal(at(5, 1, 30000), null, "driving on"); assert.equal(at(0, 20, 31000), null, "nobody there yet");
assert.equal(at(0, 1, 32000), null); assert.equal(at(0, 1, 33000), "reminded"); assert.ok(!r.calling && !r.times.length);
for (const k of ["a", "b", "c"]) breach(r, k, 1e6);
assert.equal(at(5, 20, 1e6 + GIVE_UP_MS + 1), "left", "they give up"); clearReminders(r);
const off = createReminders(false); for (const k of ["a", "b", "c", "d"]) assert.ok(!breach(off, k, 0)); assert.ok(!off.calling, "switched off");

// a one-way street 200 m long, and a two-way one after it
const g = buildGraph([[1, 0, 0, 200, 0], [1, 200, 0, 400, 0]]), E = g.edges.find((e) => g.nodes[e.a].x < 1 || g.nodes[e.b].x < 1);
const run = (e, o, secs = 6) => { const mem = {}, seen = new Set(); for (let t = 0; t < secs; t += 0.25) for (const id of playerBreaches({ kind: "scooter", v: 8, limit: 14, road: { e, s: 100, d: 1.5, side: 1 }, hint: { dir: 1 }, ...o }, mem, { g, t, hour: 10, dt: 0.25 })) seen.add(id); return [...seen]; };
E.oneway = 0;
assert.deepEqual(run(E, {}), [], "a lawful ride");
assert.deepEqual(run(E, { v: 17 }), ["speed"]); assert.deepEqual(run(E, { v: 15 }), [], "a needle's breadth over");
assert.deepEqual(run(E, { road: { e: E, s: 100, d: 1.5, side: -1 } }), ["keep_right"]);
assert.deepEqual(run(E, { road: { e: E, s: 100, d: 1.5, side: -1 } }, 2), [], "passing somebody");
assert.deepEqual(run(E, { road: { e: E, s: 100, d: 20, side: 1 } }), ["pavement"]);
E.oneway = 1;
assert.deepEqual(run(E, {}), []); assert.deepEqual(run(E, { hint: { dir: -1 } }), ["one_way"]);
E.oneway = 0; E.expressway = true; assert.deepEqual(run(E, {}), ["expressway"]); assert.deepEqual(run(E, { kind: "sedan" }), []); E.expressway = false;

const walk = (x, y, secs) => { const mem = {}; let out = []; for (let t = 0; t < secs; t += 0.25) out = walkerBreaches(x, y, mem, { g, dt: 0.25 }); return out; };
const mid = (g.nodes[E.a].x + g.nodes[E.b].x) / 2;
assert.deepEqual(walk(mid, 0.5, 10), [], "crossing"); assert.deepEqual(walk(mid, 0.5, 20), ["ped_side"]); assert.deepEqual(walk(mid, 9, 20), [], "on the footway");
const amb = { urgent: 3, x: 0, y: 0, h: 0, v: 1 }, held = (st, a, secs) => { const mem = {}; let on = false; for (let t = 0; t < secs; t += 0.25) on = holdsUp(st, [a], mem, 0.25); return on; };
assert.ok(held({ x: 10, y: 0 }, amb, 5)); assert.ok(!held({ x: 10, y: 0 }, amb, 3)); assert.ok(!held({ x: 10, y: -3 }, amb, 5), "moved over"); assert.ok(!held({ x: 10, y: 0 }, { ...amb, urgent: 0 }, 5), "no task, no right");
console.log("reminders ok");
