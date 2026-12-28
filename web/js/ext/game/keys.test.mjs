// The key bindings (keys.js): a key the player chose on an older release stays theirs; the action that came later has none.
// Run: node web/js/ext/game/keys.test.mjs
import assert from "node:assert/strict";
const m = new Map([["vnciv-game-keys", JSON.stringify({ use: "c", first: "g", glider: "e", charge: "k" })]]);
globalThis.localStorage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
const { addKey, entryOf, keyName, keyOf, rebind, resetKeys } = await import("./keys.js");
for (const [action, k] of [["use", "e"], ["first", "v"], ["view", "f"], ["hero", "g"], ["heroDown", "c"]]) addKey({ action, default: k });
assert.deepEqual(["use", "first", "view", "hero", "heroDown"].map(keyOf), ["c", "g", "f", null, null]);
assert.equal(entryOf("c").action, "use"); assert.equal(entryOf("g").action, "first"); assert.equal(entryOf(null), undefined); assert.equal(keyName(keyOf("hero")), "—");
rebind("hero", "h"); assert.equal(keyOf("hero"), "h"); assert.equal(entryOf("h").action, "hero");
rebind("heroDown", "f"); assert.equal(keyOf("heroDown"), "f"); assert.equal(entryOf("f").action, "heroDown"); assert.equal(keyOf("view"), null, "it had no key to give in return");
rebind("use", "e"); assert.equal(keyOf("use"), "e");
const all = ["use", "first", "view", "hero", "heroDown"].map(keyOf).filter(Boolean); assert.equal(new Set(all).size, all.length, "no key twice");
resetKeys(); assert.deepEqual(["use", "first", "hero", "heroDown"].map(keyOf), ["e", "v", "g", "c"]);
console.log("keys ok");
