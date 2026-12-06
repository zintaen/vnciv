// node web/js/ext/game/features.test.mjs — the mode's feature hooks by behaviour (they were source greps in
// tests/test_game_g3.py and test_game_g4b.py): each session hook a feature registers reaches the feature's module with
// the session's arguments (G3 quests and events: play.js; G4b parties: party.js), and the walking pace is the stated one.
import assert from "node:assert/strict";
import "./mode.js"; // (registers features/*.js, as the mode does)
import { registered } from "./registry.js";
import { WALK, RUN } from "./live.js";
import { glide, CAM } from "./logic.js";

// mode.js Session.hooks(name, ...a): every registered feature's hook of that name, in order
const hooks = (S, name, ...a) => { for (const f of registered("feature")) f[name]?.(S, ...a); };
const calls = [];
const spy = (who) => new Proxy({}, { get: (_, k) => (...a) => calls.push([who, k, ...a]) });
const S = { play: spy("play"), party: spy("party"), via: "train-hn-hcm" };
const got = (name, ...a) => { calls.length = 0; hooks(S, name, ...a); return calls.map((c) => c.join(" ")); };

assert.deepEqual(got("entered", "hue"), ["play entered hue train-hn-hcm"]); // (play.js scores a trip by its leg)
assert.deepEqual(got("events", "m"), ["play events m"]);
assert.deepEqual(got("welcome", "m"), ["party welcome m"]);
assert.deepEqual(got("query", "id"), ["party query id"]);
assert.deepEqual(got("trip", "o"), ["party trip o"]);
assert.deepEqual(got("exited").sort(), ["party detach", "play detach"]);
assert.deepEqual(got("used", { kind: "landmark" }).filter((c) => c.startsWith("party")), ["party pick [object Object]"]); // (the guide's next stop)
// before the modules arrive (S.play / S.party unset) every hook is a no-op
for (const n of ["entered", "events", "welcome", "query", "trip", "exited"]) hooks({}, n, "x");
// the walking pace (owner 2026-12-06: the reference's 4.7 / 9.3 m/s)
assert.deepEqual([WALK, RUN], [4.7, 9.3]);
// inertia (logic.js glide): ≥ 95 % of the run in 0.25 s, a stop within 1 m, at 30 fps, 60 fps and a slow 10 fps
for (const fps of [10, 30, 60]) {
  const dt = 1 / fps, v = [0, 0];
  let p = [0, 0, 0];
  for (let t = 0; t < 0.25 - 1e-9; t += dt) p = glide(p[0], p[1], v, [0, 1], 0, RUN, dt, Infinity);
  assert.ok(Math.hypot(...v) >= 0.95 * RUN, `fps ${fps}: ${Math.hypot(...v)}`);
  for (let i = 0; i < 200; i++) p = glide(p[0], p[1], v, [0, 1], 0, RUN, dt, Infinity) || p;
  const y0 = p[1];
  for (let i = 0; i < 200; i++) p = glide(p[0], p[1], v, [0, 0], 0, RUN, dt, Infinity) || p;
  assert.ok(p[1] - y0 < 1 && Math.hypot(...v) === 0, `fps ${fps}: stops in ${p[1] - y0} m`);
}
// the default view: 5 m behind, 2.3 m up, ~10° down, FOV 55
assert.ok(Math.abs(CAM.dist * Math.cos(CAM.pitch) - 5) < 1e-9 && Math.abs(CAM.aim + CAM.dist * Math.sin(CAM.pitch) - 2.3) < 1e-9 && Math.abs(CAM.pitch * 180 / Math.PI - 10.2) < 0.1 && CAM.fov === 55);
console.log("features ok");
