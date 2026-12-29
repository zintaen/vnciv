// node web/js/app/motion.test.mjs: app.motion engine checks (round 9). Run by tests/test_motion_history.py.
import assert from "node:assert/strict";

const listeners = {};
globalThis.document = {
  hidden: false,
  documentElement: { classList: { toggle() {} } },
  addEventListener: (k, fn) => { listeners[k] = fn; },
};
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { createMotion } = await import("./motion.js");
const M = createMotion({ requestDraw() {} });
M._step(1);

// A hidden tab pauses tweens: they neither end nor jump.
let done = 0;
M.tween({ ms: 1000, onDone: () => done++ });
document.hidden = true; listeners.visibilitychange();
assert.equal(done, 0, "hiding the tab must not end a tween");
document.hidden = false; listeners.visibilitychange();
assert.equal(done, 0);

// Effects off ends every tween, but not one that an earlier onDone cancelled meanwhile (the forest replay: its year
// ticker ends first and counts the total to its final value; the old count-up must not then overwrite it).
const el = { textContent: "", dataset: {} };
M.countTo(el, 10); // the first call just sets it
M.tween({ ms: 1000, onDone: () => M.countTo(el, 99) }); // the ticker (created before the count-up)
M.countTo(el, 20); // a count-up 10 → 20, running
M.setEnabled(false);
assert.equal(el.textContent, "99", `the final number wins, got ${el.textContent}`);
assert.equal(done, 1, "effects off ends the running tween");

// frameCap keeps 30 fps even when each capped frame lands up to 9 ms early (a 120 Hz screen): 25 ms frames were 40 fps.
{
  let clock = 0;
  const pn = performance.now;
  performance.now = () => clock;
  const cap = M.frameCap(1000 / 30, () => {});
  let n = 0;
  for (clock = 0; clock < 3000; clock += 25 / 3) if (cap.due()) { cap.drew(); n++; } // a frame every 120 Hz vsync
  performance.now = pn;
  assert.ok(n >= 88 && n <= 92, `30 fps over 3 s on a 120 Hz screen, got ${n} frames`);
}
// Two views over the map pause it under their own names: the game left over the 3D view keeps the map paused.
{
  M.setEnabled(true);
  M.register({ id: "probe", z: 0, active: () => true, draw() {} });
  M.pause(true); M.pause(true, "game"); M.pause(false, "game");
  assert.equal(M._wants(), 0, "3D still covers the map");
  M.pause(false);
  assert.ok(M._wants() > 0, "nothing covers it");
}
// The label clip reaches only the items flagged belowLabels (main.js: people, vehicles, flows from hex radius 8 px).
{
  const clips = [];
  const ctx = { save() {}, restore() {}, setTransform() {}, clip(p, rule) { clips.push([p, rule]); } };
  M.register({ id: "sprites", z: 92, belowLabels: true, active: () => false, draw() {} });
  M.register({ id: "shade", z: 90, active: () => false, draw() {} });
  const cam = { w: 100, h: 100, x: 0, y: 0, scale: 1 };
  const app = { w: null };
  M._draw(ctx, cam, app, { dpr: 1, labelClip: "P" });
  assert.deepEqual(clips, [["P", "evenodd"]], "one clip, on the flagged item");
  M._draw(ctx, cam, app, { dpr: 1 });
  assert.equal(clips.length, 1, "no clip path (far zoom), no clip");
}
console.log("motion ok");
// Covered, the layers let go of their close-zoom memory (motion.releasable); the map draws again only once their
// restore() settled (its last frame held meanwhile).
{
  const log = [];
  let done;
  const off = M.releasable({ id: "t", release: () => log.push("release"), restore: () => { log.push("restore"); return new Promise((r) => { done = r; }); } });
  M.pause(true, "game"); M.pause(true, "a1");
  assert.deepEqual(log, ["release"], "released once, as the first view covers the map");
  M.pause(false, "a1"); M.pause(false, "game");
  assert.deepEqual(log, ["release", "restore"]);
  assert.ok(M.paused(), "held until restored");
  done();
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(!M.paused(), "drawn again once restored");
  off();
}
console.log("motion release ok");
// A cover that let go of something gives the collector a moment before the covering view builds (motion.settled).
{
  const off = M.releasable({ id: "s", release: () => true });
  M.pause(true, "game");
  let done = false;
  M.settled().then(() => { done = true; });
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(!done, "waits after a release that freed something");
  M.pause(false, "game"); off();
  const off2 = M.releasable({ id: "n", release: () => false });
  await new Promise((r) => setTimeout(r, 900));
  M.pause(true, "x");
  let at = false; await M.settled().then(() => { at = true; });
  assert.ok(at, "at once when nothing was freed");
  M.pause(false, "x"); off2();
}
// turn(): while the map is covered the pieces of its work come one a frame, whoever asks
{
  const { turn } = await import("./motion.js"), rafs = [], was = globalThis.requestAnimationFrame, out = [];
  globalThis.requestAnimationFrame = (f) => rafs.push(f);
  const tick = async () => { rafs.shift()?.(); await new Promise((ok) => setTimeout(ok, 5)); };
  M.pause(true, "x"); for (const k of [1, 2, 3]) turn().then(() => out.push(k));
  await tick(); assert.deepEqual(out, [1]); await tick(); assert.deepEqual(out, [1, 2]); await tick(); assert.deepEqual(out, [1, 2, 3]); assert.equal(rafs.length, 0);
  M.pause(false, "x"); globalThis.requestAnimationFrame = was;
}
console.log("motion settled ok");
