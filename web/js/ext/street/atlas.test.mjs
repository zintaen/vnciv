// node web/js/ext/street/atlas.test.mjs: the sprite atlas index (data/sprites.json) covers every kind the layers draw,
// its cells lie inside the atlas images, and headings / frames come out as the renders were made.
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { headingOf, frameOf, spriteQueue } from "./atlas.js";
import { VEH, LOOK_IDS } from "./mix.js";

const url = (f) => new URL(`../../../data/${f}`, import.meta.url);
const A = JSON.parse(readFileSync(url("sprites.json")));
const need = [...VEH.map((v) => v.id), ...LOOK_IDS.filter((id) => id !== "child" && id !== "exercise"), "vendor", "aodai_red",
  "stall", "sampan", "ghe", "motorboat", "thung", "trawler", "barge", "sandbarge", "container_ship", "tanker", "bulk", "buffalo", "ducks", "egret",
  "buffalo_graze", "egret_stand", "plant", "reap", "carry"]; // (pose frames for the living animation: people/index.js)
for (const id of need) assert.ok(A.kinds[id], `atlas has ${id}`);
const json = statSync(url("sprites.json")).size;
let bytes = 0;
for (const s of ["2", "3"]) {
  const dev = json + statSync(url(`sprites@${s}x.webp`)).size; // what one device downloads (one image + the index)
  assert.ok(dev < 450 * 1024, `@${s}x + index ${dev} B ≤ ~450 kB`); // (phase K pose frames: 400 → 431 kB at @3x)
  bytes = Math.max(bytes, dev);
  for (const [id, K] of Object.entries(A.kinds)) {
    assert.ok([1, 8, 16].includes(K.n) && K.f >= 1 && K.f <= 4 && K.v >= 1, id);
    const c = K.c[s];
    assert.equal(c.length, 6 * K.v * K.n * K.f, id);
    for (let o = 0; o < c.length; o += 6) {
      assert.ok(c[o + 2] > 0 && c[o + 3] > 0 && c[o] + c[o + 2] <= A.w[s] && c[o + 1] + c[o + 3] <= A.h[s], `${id} cell ${o / 6} inside @${s}x`);
    }
    assert.ok(K.ppu[s] > 0);
  }
}
assert.ok(A.kinds.scooter.v >= 4 && A.kinds.nonla.f === 4 && A.kinds.egret.f === 4, "variants and walk / wing frames");
// pose kinds: two frames at fps 1, picked by t = frame + 0.5 (people/index.js); plant / reap in nón lá and áo bà ba
for (const id of ["buffalo_graze", "egret_stand", "plant", "reap"]) {
  const K = A.kinds[id];
  assert.ok(K.f === 2 && K.fps === 1 && K.n === 8, id);
  assert.equal(frameOf(K.f, K.fps, 0.5), 0);
  assert.equal(frameOf(K.f, K.fps, 1.5), 1);
}
assert.ok(A.kinds.plant.v === 2 && A.kinds.reap.v === 2 && A.kinds.carry.f === 4, "farmer variants, carrier walk");
assert.match(A.note, /Original/);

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
q.flush(ctx); // atlas not loaded in node: nothing drawn, queue emptied
assert.equal(q.n, 0);
assert.equal(ctx.globalAlpha, 1);
console.log("atlas ok:", Object.keys(A.kinds).length, "kinds,", bytes, "bytes");
