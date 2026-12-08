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
// the figure's facing (logic.js turnFace over glide's heading): a 90° and a 180° turn never in one frame (it snapped with
// the heading: 90 % of a 90° turn in 0.17 s); eased (logic.js FACE) as the reference's turn (0.47 / 0.67 s walking, 0.93 /
// 1.08 s at 12 m/s), at 30 and 60 fps, no frame over the rate cap
{
  const { turnFace } = await import("./logic.js");
  for (const fps of [30, 60]) {
    const turn = (pace, ang) => {
      const dt = 1 / fps, v = [0, pace]; let f = 0, t = 0, t90 = null, big = 0;
      for (; t < 2; t += dt) { const p = glide(0, 0, v, [Math.sin(ang), Math.cos(ang)], 0, pace, dt, Infinity); const f0 = f; if (p) f = turnFace(f, p[2], pace, dt); big = Math.max(big, Math.abs(f - f0)); if (t90 == null && Math.abs(f) >= 0.9 * Math.abs(ang)) t90 = t; }
      return [t90, (big * 180) / Math.PI];
    };
    const [w90, w180, r90, r180] = [[4.7, Math.PI / 2], [4.7, Math.PI * 0.999], [12, Math.PI / 2], [12, Math.PI * 0.999]].map(([p, a]) => turn(p, a));
    assert.ok(w90[0] > 0.4 && w90[0] < 0.55 && w180[0] > 0.55 && w180[0] < 0.75 && r90[0] > 0.75 && r90[0] < 1.05 && r180[0] > 0.9 && r180[0] < 1.2, JSON.stringify([fps, w90, w180, r90, r180]));
    assert.ok([w90, w180, r90, r180].every((x) => x[1] <= 310 / fps + 0.1), `fps ${fps}: a frame turned over 310°/s`);
  }
}
// the air clip (fun.js poseOf): falling, it rises again only on a launch (vz > V_RISE), never flips at the glider's sink
{
  const F = await import("./fun.js"), b = { air: true, vz: -1 };
  assert.equal(F.poseOf(b), "jump"); assert.equal(F.poseOf(b, "fall"), "fall"); assert.equal(F.poseOf(b, "glide"), "fall");
  assert.equal(F.poseOf({ air: true, vz: 6 }, "fall"), "jump"); assert.equal(F.poseOf({ air: true, vz: -3 }, "jump"), "fall");
}
// the player's runtime layer (pose.js): the lean by speed, a table read between its points
{
  const P = await import("./pose.js");
  assert.equal(P.lerpT(P.LEAN, 0), 0); assert.equal(P.lerpT(P.LEAN, 20), P.LEAN.at(-1)[1]); assert.ok(Math.abs(P.lerpT([[0, 0], [2, 1]], 1) - 0.5) < 1e-12);
}
// the default view: 5 m behind, 2.3 m up, ~10° down, FOV 55
assert.ok(Math.abs(CAM.dist * Math.cos(CAM.pitch) - 5) < 1e-9 && Math.abs(CAM.aim + CAM.dist * Math.sin(CAM.pitch) - 2.3) < 1e-9 && Math.abs(CAM.pitch * 180 / Math.PI - 10.2) < 0.1 && CAM.fov === 55);
// the player's bicycle (owner 2026-12-06): 9.5 m/s pedalling, 12.7 with Shift, the same off any road
{
  const { createVehicle, stepVehicle } = await import("./drive/vehicle.js");
  const ride = (boost, graph) => { const st = createVehicle("bicycle"); for (let i = 0; i < 600; i++) stepVehicle(st, { throttle: 1, boost }, 1 / 30, { graph }); return Math.round(st.v * 10) / 10; };
  const off = { near: () => null };
  assert.deepEqual([ride(false), ride(true), ride(false, off), ride(true, off)], [9.5, 12.7, 9.5, 12.7]);
}
// separate colours in the same six digits: an old code reads as before; top, bottom and hair round-trip
{
  const { encodeLook, decodeLook } = await import("./logic.js");
  assert.deepEqual(decodeLook("021050"), { hair: 0, outfit: 2, hat: 1, skin: 0, colour: 5, build: 0, hairc: 0, bottom: 0 });
  const o = { hair: 4, outfit: 1, hat: 3, skin: 3, colour: 7, build: 2, bottom: 4, hairc: 3 }, c = encodeLook(o);
  assert.equal(c.length, 6); assert.match(c, /^[0-9a-f]{6}$/); assert.deepEqual(decodeLook(c), o);
}
// the class (owner 2026-12-06: a session field S.hud once hid Session.hud()): a feature never writes a session field named like a
// method of the mode (mode.js's class, its mixins mode/*.js), which would break every call of it
{
  const { readFileSync, readdirSync } = await import("node:fs");
  const src = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
  const methods = new Set([src("./mode.js"), ...readdirSync(new URL("./mode/", import.meta.url)).map((f) => src(`./mode/${f}`))].flatMap((s) => [...s.matchAll(/^ {2}(?:async )?([a-zA-Z_]\w*)\([^)]*\) \{/gm)].map((m) => m[1])));
  for (const f of readdirSync(new URL("./features/", import.meta.url))) for (const m of src(`./features/${f}`).matchAll(/\bS\.(\w+) =[^=]/g)) assert.ok(!methods.has(m[1]), `features/${f}: S.${m[1]} = … hides the mode's method ${m[1]}()`);
}
// one person, one design (owner 2026-12-06: a chibi in a nón lá stood among the rigged people): the mode's procedural
// avatar and the kit's walker_* figures are drawn only as the fallback of a rigged figure (`… || avatar(…)`, trader())
{
  const { readFileSync } = await import("node:fs");
  const src = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
  for (const m of src("./mode.js").matchAll(/^.*\bW\.avatar\(.*$/gm)) assert.ok(/\|\| this\.W\.avatar\(/.test(m[0]), `mode.js: the procedural avatar outside a rigged figure's fallback: ${m[0].trim().slice(0, 90)}`);
  for (const m of src("./life/interior.js").matchAll(/^.*\bkit\(walkers\[.*$/gm)) assert.ok(/person\?\.\(/.test(m[0]), `life/interior.js: a kit walker outside the trader's fallback: ${m[0].trim().slice(0, 90)}`);
}
console.log("features ok");
