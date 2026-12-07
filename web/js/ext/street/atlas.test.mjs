// node web/js/ext/street/atlas.test.mjs: every sticker kind the layers draw has a kit model (the 2.5D layer draws it:
// twofive/models.js), and headings / frames / the y-sorted queue behave.
import assert from "node:assert/strict";
import { headingOf, frameOf, spriteQueue, atlasReady, drawSprite } from "./atlas.js";
import { VEH, LOOK_IDS } from "./mix.js";
import { MODELS } from "../twofive/models.js";

const need = [...VEH.map((v) => v.id), ...LOOK_IDS.filter((id) => id !== "child" && id !== "exercise"), "vendor", "aodai_red",
  "stall", "sampan", "ghe", "motorboat", "thung", "trawler", "barge", "sandbarge", "container_ship", "tanker", "bulk", "buffalo", "ducks", "egret",
  "buffalo_graze", "egret_stand", "plant", "reap", "carry"];
for (const id of need) assert.ok(MODELS.main[id], `a model for ${id}`);
assert.equal(atlasReady(), true);
assert.equal(drawSprite({}, "scooter", 0, 1, 0, 0, 0, 0, 1), false, "no 2.5D layer in node: not drawn");
assert.equal(frameOf(2, 1, 0.5), 0);
assert.equal(frameOf(2, 1, 1.5), 1);

// headings: 0 = right, clockwise in map space (y down); still = facing the viewer
assert.equal(headingOf(16, 1, 0), 0);
assert.equal(headingOf(16, 0, 1), 4);
assert.equal(headingOf(16, -1, 0), 8);
assert.equal(headingOf(16, 0, -1), 12);
assert.equal(headingOf(8, 1, 1), 1);
assert.equal(headingOf(8, 1, -0.01), 0);
assert.equal(headingOf(8, 0, 0), 2);
assert.equal(headingOf(1, 1, 1), 0);
assert.equal(frameOf(4, 6, 0), 0);
assert.equal(frameOf(4, 6, 0.5), 3);
assert.equal(frameOf(4, 6, -0.1), 3);
assert.equal(frameOf(4, 6, NaN), 1);
assert.equal(frameOf(1, 6, 9), 0);

// the queue draws nearer (larger y) last and restores the alpha
const q = spriteQueue(8), order = [];
for (const y of [5, 1, 3]) q.push("x", 0, 1, 0, 0, 0, y, 1, 0.5);
assert.equal(q.n, 3);
const ctx = { globalAlpha: 1, drawImage() { order.push(1); } };
q.flush(ctx); // no 2.5D layer in node: nothing drawn, queue emptied
assert.equal(q.n, 0);
assert.equal(ctx.globalAlpha, 1);
// a figure is drawn exactly where its layer tested the ground (a float32 queue moved one of ~200k by 5e-4 map units
// across a block's edge: regress 211 "stand on no drawn building" flaked on CI)
{
  const { setProbe } = await import("../twofive/hook.js"), seen = [], X = 4067.9672750613645, Y = 7651.06673144283;
  setProbe((sheet, c, id, v, dx, dy, x, y) => seen.push([x, y]));
  const q2 = spriteQueue(2);
  q2.push("x", 0, 1, 0, 0, X, Y, 1, 1);
  q2.flush({});
  setProbe(null);
  assert.deepEqual(seen, [[X, Y]]);
}
console.log("atlas ok:", need.length, "kinds with models");
