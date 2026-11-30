// 3D-5: the role-play's sound switch (sound.js) with a fake browser: one source of truth for the speaker button, a
// restored "on" that a press starts (never switches off), a phone tap's end as the gesture, hidden tab, dispose.
// node web/js/ext/game/sound.test.mjs
import assert from "node:assert/strict";

// --- a fake browser -------------------------------------------------------------------------------------------------
const L = new Map(); // window listeners: type → Set(fn)
const D = new Map(); // document listeners
const on = (m) => (t, f) => (m.get(t) || m.set(t, new Set()).get(t)).add(f);
const off = (m) => (t, f) => m.get(t)?.delete(f);
const fire = (m, t, e = {}) => { for (const f of [...(m.get(t) || [])]) f({ type: t, ...e }); };
const store = new Map();
const param = () => ({ value: 0, last: null, setTargetAtTime(v) { this.last = v; }, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
const node = () => ({ gain: param(), frequency: param(), Q: param(), playbackRate: param(), connect: (n) => n, start() {}, stop() {}, loop: false, buffer: null, type: "" });
const made = [];
class FakeAC {
  constructor() { this.state = "suspended"; this.currentTime = 0; this.sampleRate = 8000; this.destination = node(); made.push(this); }
  createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
  createGain() { return node(); } createOscillator() { return node(); } createBiquadFilter() { return node(); } createBufferSource() { return node(); }
  resume() { if (globalThis.__allowAudio) this.state = "running"; return Promise.resolve(); } // (a browser starts it only on a user activation)
  suspend() { this.state = "suspended"; return Promise.resolve(); }
  close() { this.state = "closed"; }
}
let hidden = false;
Object.assign(globalThis, {
  window: { AudioContext: FakeAC },
  addEventListener: on(L), removeEventListener: off(L),
  document: { get hidden() { return hidden; }, hasFocus: () => true, addEventListener: on(D), removeEventListener: off(D), createElement: () => ({ canPlayType: () => "" }), baseURI: "http://x/" },
  localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
  fetch: () => Promise.reject(new Error("offline")), // (no recordings: the synthesised layer)
  console: { ...console, warn() {} },
});
const { createSound } = await import("./sound.js");
const S = () => ({ C: { id: "hn" }, x: 0, y: 0, hour: 10, vehicle: "walk", speed: 0 });
const btn = { closest: (s) => (s === "[data-sound-switch]" ? btn : null) }, canvas = { closest: () => null };
const press = (target, types) => { globalThis.__allowAudio = types.some((t) => t !== "pointerdown"); for (const t of types) fire(L, t, { target }); globalThis.__allowAudio = false; };
const DESK = ["pointerdown", "pointerup", "click"], TAP = ["pointerdown", "touchend", "pointerup", "click"];

// 1. a fresh switch: off by default, the speaker click turns it on and starts audio inside that click
{
  store.clear(); made.length = 0;
  let changes = 0;
  const s = createSound({ state: S, onChange: () => changes++ });
  assert.equal(s.live, false);
  press(btn, ["pointerdown"]); // (the speaker's own press is not a gesture for the mixer)
  assert.equal(made.length, 0);
  globalThis.__allowAudio = true; assert.equal(s.toggle(), true); globalThis.__allowAudio = false; // the click handler
  assert.equal(s.live, true); assert.equal(made.length, 1); assert.equal(made[0].state, "running"); assert.ok(changes > 0);
  assert.equal(store.get("vnciv-game-sound"), "on");
  assert.equal(s.toggle(), false); assert.equal(s.live, false); assert.equal(store.get("vnciv-game-sound"), "off");
  assert.equal(made.length, 1, "one context, never a second");
  await new Promise((r) => setTimeout(r, 2000)); // (off: faded, then the context suspended, FADE × 3 s)
  assert.equal(made[0].state, "suspended");
  s.dispose();
}
// 2. restored "on" (last visit): silent and shown off until a press; a press on the speaker STARTS it (was: the press's
// pointerdown started it and the same click switched it off, so it took two clicks and showed the wrong state)
{
  store.clear(); store.set("vnciv-game-sound", "on"); made.length = 0;
  const s = createSound({ state: S });
  assert.equal(s.on, true); assert.equal(s.live, false, "the button does not claim a sound nobody hears");
  press(btn, ["pointerdown", "pointerup"]);
  assert.equal(s.live, false);
  globalThis.__allowAudio = true; assert.equal(s.toggle(), true); globalThis.__allowAudio = false;
  assert.equal(s.live, true); assert.equal(made[0].state, "running");
  s.dispose();
}
// 3. restored "on", the first press elsewhere starts it and the button follows (onChange)
{
  store.clear(); store.set("vnciv-game-sound", "on"); made.length = 0;
  let shown = null;
  const s = createSound({ state: S, onChange: () => { shown = s.live; } });
  press(canvas, DESK);
  assert.equal(shown, true); assert.equal(made[0].state, "running");
  s.dispose();
}
// 4. phone: a touch's pointerdown is no activation; its touchend / pointerup / click may start the context
{
  store.clear(); store.set("vnciv-game-sound", "on"); made.length = 0;
  const s = createSound({ state: S });
  press(canvas, ["pointerdown"]);
  assert.equal(made[0].state, "suspended");
  press(canvas, TAP);
  assert.equal(made[0].state, "running", "the tap's end resumed it");
  s.dispose();
}
// 5. hidden tab: faded and suspended; visible again: resumed
{
  store.clear(); made.length = 0;
  const s = createSound({ state: S });
  globalThis.__allowAudio = true; s.toggle(); globalThis.__allowAudio = false;
  const ac = made[0];
  hidden = true; fire(D, "visibilitychange");
  assert.equal(s.playing, false);
  await new Promise((r) => setTimeout(r, 2000)); // (the suspend after the fade, FADE × 3 s)
  assert.equal(ac.state, "suspended");
  hidden = false; globalThis.__allowAudio = true; fire(D, "visibilitychange"); globalThis.__allowAudio = false;
  assert.equal(ac.state, "running"); assert.equal(s.playing, true);
  // the volume: kept, clamped
  s.setVolume(3); assert.equal(s.volume, 1); assert.equal(store.get("vnciv-game-volume"), "1");
  // 6. dispose: every listener it added is gone, the context closed
  s.dispose();
  assert.equal(ac.state, "closed");
  for (const t of ["pointerdown", "pointerup", "keydown", "touchend", "click"]) assert.equal(L.get(t)?.size || 0, 0, `${t} listener left behind`);
  assert.equal(D.get("visibilitychange")?.size || 0, 0);
}
console.log("sound: 6 checks passed");
