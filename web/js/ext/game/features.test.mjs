// node web/js/ext/game/features.test.mjs — the mode's feature hooks by behaviour (they were source greps in
// tests/test_game_g3.py and test_game_g4b.py): each session hook a feature registers reaches the feature's module with
// the session's arguments, and the walking pace is the stated one.
import assert from "node:assert/strict";
import "./mode.js"; // (registers features/*.js, as the mode does)
import { registered } from "./registry.js";
import { WALK, RUN, SPRINT } from "./live.js";
import { footPace, stepDown, fitArm, armShare, armGlide, ARM, glide, CAM } from "./logic.js";

// owner 2026-12-08 + R4 spatial audio + living world + Release 5 Pillars: registered role-play features
assert.deepEqual(registered("feature").map((f) => f.id).sort(), ["bike", "build_level", "cafe", "cafe-near", "flight", "hud", "jobs", "jump", "living", "photo", "physics", "play", "report", "sound", "superhero"]);
// playing together is off (online.js): no key, tab or hook of it; on with ?online=1 on this machine only
assert.deepEqual(registered("key").filter((e) => ["chat", "bubble", "tag", "emote"].includes(e.action) || ["enter", "/", "t", "o"].includes(e.default)), []);
assert.ok(!registered("tab").some((x) => x.id === "online"));
for (const [hostname, search, on] of [["127.0.0.1", "?api=1&online=1", true], ["127.0.0.1", "?api=1", false], ["atlasvn.online", "?online=1", false], ["x.workers.dev", "", false]]) {
  const had = globalThis.location; globalThis.location = { hostname, search, port: "" };
  const o = await import(`./online.js?${hostname}${search}`); globalThis.location = had;
  assert.deepEqual([o.ONLINE, o.apiHost({ hostname, search, port: "" })], [on, on], hostname + search);
}
// the pace on foot (owner 2026-12-23: true to life)
assert.deepEqual([WALK, RUN, SPRINT], [1.4, 5, 7]);
// the camera's arm with a wall b m behind (the player looks away from it): never steep, clear or short, on one side
for (const b of [0.6, 1.5, 3]) for (const skew of [0, 0.4, -0.4]) {
  const clear = (p, w) => { const c = Math.cos(p) * Math.cos(w + skew); return c > 0 ? Math.min(b / c, 9) : 9; };
  const [up, sw] = fitArm(clear, 0.18, 5), again = fitArm((p, w) => clear(p, w) + (Math.random() - 0.5) * 0.02, 0.18, 5, [up, sw]);
  assert.ok(0.18 + up <= ARM.pitch + 1e-9 && Math.abs(sw) <= ARM.swing, `${b}, ${skew}: ${up}, ${sw}`);
  assert.ok(clear(0.18 + up, sw) >= clear(0.18, 0) && (again[1] - sw) ** 2 < 0.3, "clearer than straight behind; a hair's change does not flip it");
}
assert.deepEqual(fitArm(() => 9, 0.18, 5), [0, 0], "nothing behind: the player's own view");
// the arm against a trunk, a low car and a train
{ const o = [0, 0, 1.4], e = [5, 0, 1.5], T = { x: 5, y: 0.1, r: 0.2, z1: 8 }, car = { x: 2.5, y: 0, h: 0, L: 4, W: 1.8, z1: 1.5 }, train = { x: 3, y: 0, h: Math.PI / 2, L: 18, W: 3, z0: 0, z1: 3.5 };
  assert(armShare(o, e, 1, [T], 0.1) < 0.96, "the end is not in a trunk"); assert.equal(armShare(o, e, 1, [{ ...T, x: 2.5 }], 0.1), 1, "past a trunk it sees"); { const two = [{ ...T, x: 3.9, y: 0.1, r: 0.3 }, { ...T, x: 3.45, y: -0.1, r: 0.12 }], f = armShare([0, 0, 1.4], [4, 0, 1], 1, two, 0.12); for (const b of two) assert(Math.hypot(4 * f - b.x, b.y) > b.r + 0.1, `in neither of two posts side by side ${f}`); } assert.equal(armShare(o, e, 1, [car], 0.1), 1, "over a car it sees");
  assert(Math.abs(armShare(o, e, 1, [train], 0.1) - 0.28) < 0.01, "a train is a wall"); assert.equal(armShare(o, e, 1, [{ ...T, x: 0.1, y: 0 }], 0.1), 1, "one it starts in is left out"); assert(armShare(o, e, 0.98, [{ ...T, x: 4.7 }], 0.1, 1) >= 0.99, "to the far side when that is nearer"); }
// off a quay the feet fall (g), never 0.35 m or the swim's 1.2 m at once; a slope is walked exactly; a teleport is at once
{
  for (const [drop, most] of [[0.35, 0.3], [1.2, 0.55]]) {
    let p = null, big = 0, t = 0; const x = (i) => i * 0.08; // (5 m/s at 60 fps)
    for (let i = 0; i < 60; i++) { const z = p?.z ?? 0; p = stepDown(p, x(i), 0, i < 5 ? 0 : -drop, 1 / 60); big = Math.max(big, z - p.z); if (p.z > -drop) t = i - 4; }
    if (!(big < 0.1 && p.z === -drop && t / 60 < most)) throw new Error(`a fall of ${drop}: ${big} m in a frame, ${t} frames`);
  }
  let p = null; for (let i = 0; i < 60; i++) { p = stepDown(p, i * 0.08, 0, -i * 0.04, 1 / 60); if (p.z !== -i * 0.04) throw new Error("a slope is followed"); }
  if (stepDown(p, 90, 0, -30, 1 / 60).z !== -30 || stepDown(p, p.x, 0, p.z + 0.5, 1 / 60).z !== p.z + 0.5) throw new Error("a teleport, a step up");
}
{ // the camera glides past a body between it and him, is never left in one, and a wall takes it in at once
  const o = [0, 0, 1.4], e = [5, 0, 0.5], b = { x: 1, y: 0, h: 0, L: 0.6, W: 2, z0: 0, z1: 3, wall: true }, to = armShare(o, e, 1, [b], 0.12, 1); assert(to < 0.2);
  assert.equal(armGlide(1, to, 0.05, o, e, [b], 1), 0.95, "a step in, no cut"); assert.equal(armGlide(0.5, 1, 0.05, o, e, [], 1), 0.55, "and out"); assert(armGlide(0.3, to, 0.05, o, e, [b], 1) <= 0.12, "not in the body"); assert.equal(armGlide(1, 1, 0.05, o, e, [], 0.3), 0.3, "a wall: at once");
}
// it builds up (logic.js footPace): the walk within 0.5 s, the run in 1–2 s, the sprint only after the run is held; a wall
// or a turn back takes it away; the run key let go eases to the walk
for (const fps of [10, 30, 60]) {
  const dt = 1 / fps, r = { v: 0, t: 0 }, v = [0, 0], pace = [WALK, RUN, SPRINT], at = {}; let prev = 0, jump = 0;
  const go = (run, s, wall = false) => { for (let i = 0; i < Math.round(s * fps); i++) { glide(0, 0, v, [0, 1], 0, footPace(r, pace, run, wall ? 0 : v[1], dt), dt, Infinity); jump = Math.max(jump, v[1] - prev); prev = v[1]; for (const x of [1.3, 4.8, 6.8]) if (v[1] >= x) at[x] ??= (i + 1) * dt; } };
  go(true, 8);
  assert.ok(at[1.3] < 0.6 && at[4.8] > 1 && at[4.8] < 2.2 && at[6.8] > 5 && at[6.8] < 7, `fps ${fps}: ${JSON.stringify(at)}`);
  assert.ok(jump <= 0.85 && Math.abs(v[1] - SPRINT) < 0.05, `fps ${fps}: no leap in one frame (${jump})`);
  go(false, 1.2); assert.ok(Math.abs(v[1] - WALK) < 0.05, `fps ${fps}: back to the walk (${v[1]})`);
  go(true, 3); go(true, 0.3, true); assert.ok(r.v < 1.2, `fps ${fps}: stopped by a wall, it starts again (${r.v})`);
}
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
// the player's runtime layer (pose.js): the lean by speed, a table read between its points
{
  const P = await import("./pose.js");
  assert.equal(P.lerpT(P.LEAN, 0), 0); assert.equal(P.lerpT(P.LEAN, 20), P.LEAN.at(-1)[1]); assert.ok(Math.abs(P.lerpT([[0, 0], [2, 1]], 1) - 0.5) < 1e-12);
}
// the default view: 5 m behind, 2.3 m up, ~10° down, FOV 55
assert.ok(Math.abs(CAM.dist * Math.cos(CAM.pitch) - 5) < 1e-9 && Math.abs(CAM.aim + CAM.dist * Math.sin(CAM.pitch) - 2.3) < 1e-9 && Math.abs(CAM.pitch * 180 / Math.PI - 10.2) < 0.1 && CAM.fov === 55);
// the player's bicycle (owner 2026-12-06): 9.5 m/s pedalling, 12.7 with Shift until he tires, the same off any road
{
  const { createVehicle, stepLivingVehicle } = await import("./drive/vehicle.js");
  const ride = (boost, graph) => { const st = createVehicle("bicycle"); let top = 0; for (let i = 0; i < 600; i++) { stepLivingVehicle(st, { throttle: 1, boost }, 1 / 30, { graph }); top = Math.max(top, st.v); } return Math.round(top * 10) / 10; };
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
}
// down from the map (?seamless=1): the scene is the player's from the landing on, not while it is only looked at (mode.js stands)
{
  const { readFileSync } = await import("node:fs"), src = readFileSync(new URL("./mode.js", import.meta.url), "utf8");
  const stands = new Function(`return function ${src.match(/^ {2}(stands\(\) \{[\s\S]*?^ {2}\})/m)[1]}`)(), said = [];
  const S = { looking: true, below: true, cityId: "hcm", save: { city: "hn" }, gs: { dispatch: (e) => said.push(e) }, connect() {} };
  stands.call(S); assert.ok(S.looking && !said.length, "still under the map"); S.below = false;
  stands.call(S); assert.ok(!S.looking); assert.deepEqual(said, [{ t: "city", id: "hcm" }]); stands.call(S); assert.equal(said.length, 1);
}
{ // no quest is done, and nobody has arrived, in a city only looked at (play.js tick)
  const { readFileSync } = await import("node:fs"), src = readFileSync(new URL("./play.js", import.meta.url), "utf8");
  const head = src.match(/^ {2}tick\(\) \{[\s\S]*?const now = Date\.now\(\);/m)[0].trim(), tick = new Function(`return function ${head} return "goes on"; }`)();
  const P = (looking) => ({ s: { world: {}, looking }, Q: {}, here: { at: 0 } }), a = P(true); assert.equal(tick.call(a), undefined); assert.ok(a.here.at > 0); assert.equal(tick.call(P(false)), "goes on");
}
console.log("features ok");
