// node --test web/js/ext/game/social/aftermath.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { AFTER, meet, outcome, talkItOver } from "./aftermath.js";
test("about one in four argues, most say sorry, nobody fights", () => {
  const n = {}, N = 20000; for (let i = 0; i < N; i++) { const o = outcome(`drv_${i}`, `drv_${i + 7}`, i); n[o] = (n[o] || 0) + 1; }
  assert.ok(Math.abs(n.argue / N - 0.25) < 0.02 && n.sorry > n.argue && n.sorry > n.null, JSON.stringify(n)); assert.deepEqual(Object.keys(n).sort(), ["argue", "null", "sorry"]);
});
test("the one at fault walks up, both speak, then each is free to go; never more than two scenes", () => {
  const npcs = new Map(), world = { npcs }, add = (id, x) => npcs.set(id, { id, x, y: 0, yaw: 0, rides: `ai_${id}`, profile: { region: "south" }, vitals: { state: "ok" } }).get(id); let made = 0;
  for (let i = 0; i < 12; i++) if (meet(world, add(`a${i}`, i * 50), add(`b${i}`, i * 50 + 5), 1000)) made++; assert.equal(made, AFTER.scenes);
  const a = [...npcs.values()].find((n) => n.met?.lead), b = npcs.get(a.met.with), said = new Set(), bx = b.x;
  for (let t = 1000; t < 60000; t += 100) { talkItOver(world, t); for (const n of [a, b]) { if (n.met && n.homing) { const d = n.homing.x - n.x; n.x += Math.sign(d) * Math.min(Math.abs(d), 0.2); } if (n.pendingChatter) { said.add(n.id); n.pendingChatter = null; } } }
  assert.equal(said.size, 2, "both spoke"); assert.ok(Math.abs(a.x - b.x) < 2.1 && b.x === bx, "the one at fault came"); assert.ok(!a.met && !b.met && !a.npcAction, "done");
});
test("whose motorbike lies there sets it up first; the other waits; then they talk", () => {
  const npcs = new Map(), world = { npcs }, add = (id, x) => npcs.set(id, { id, x, y: 0, yaw: 0, rides: `ai_${id}`, profile: { region: "south" }, vitals: { state: "ok" } }).get(id); let i = 0, a, b; do { npcs.clear(); a = add(`a${i}`, 0); b = add(`b${i++}`, 1); } while (!meet(world, a, b, 1000));
  a.rights = true; for (let t = 1000; t < 40000; t += 100) talkItOver(world, t); assert.ok(a.met && b.met && !a.met.till && !a.homing && b.homing?.wait, "not before it stands");
  a.rights = false; talkItOver(world, 40100); assert.ok(a.met.till > 40100, "then they talk");
});
