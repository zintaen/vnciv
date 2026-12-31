// node left_behind.test.mjs: a motorbike does not stand in the road for minutes for a passenger who finds no way to it; no child is left alone.
import assert from "node:assert/strict";
import { leftBehind } from "./living.js";
const n = (char, board = null) => ({ char, board }), run = (list, s) => { leftBehind(list, 1000); return leftBehind(list, 1000 + s * 1000).map((q) => q.char); };
assert.deepEqual(run([n("man", {}), n("office")], 10), []); assert.deepEqual(run([n("man", {}), n("office")], 16), ["office"]);
assert.deepEqual(run([n("man", {}), n("child")], 60), [], "no child alone"); assert.deepEqual(run([n("man", {}), n("office", {}), n("child")], 60), []);
assert.deepEqual(run([n("man", {}), n("office"), n("child")], 16).sort(), ["child", "office"]); console.log("left behind: ok");
