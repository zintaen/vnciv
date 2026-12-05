// node web/js/ext/game/features.test.mjs — the mode's feature hooks by behaviour (they were source greps in
// tests/test_game_g3.py and test_game_g4b.py): each session hook a feature registers reaches the feature's module with
// the session's arguments (G3 quests and events: play.js; G4b parties: party.js), and the walking pace is the stated one.
import assert from "node:assert/strict";
import "./mode.js"; // (registers features/*.js, as the mode does)
import { registered } from "./registry.js";
import { WALK, RUN } from "./live.js";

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
// the walking pace (owner: no more WALK 6)
assert.deepEqual([WALK, RUN], [2.5, 5]);
console.log("features ok");
