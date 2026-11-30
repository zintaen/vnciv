// node web/js/ext/game/registry.test.mjs — the role-play's registries: entries by order then id, kinds apart.
import assert from "node:assert/strict";
import { register, registered } from "./registry.js";

register("fixture", { id: "b", order: 20 });
register("fixture", { id: "a", order: 20 });
register("fixture", { id: "z", order: 5 });
register("other", { id: "x", order: 1 });
assert.deepEqual(registered("fixture").map((e) => e.id), ["z", "a", "b"]);
assert.deepEqual(registered("other").map((e) => e.id), ["x"]);
assert.deepEqual(registered("none"), []);
console.log("registry ok");
