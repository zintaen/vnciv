// The 3D role-play's device gate (desktop.js). Run: node web/js/ext/game/desktop.test.mjs
import assert from "node:assert/strict";
import { touchOnly } from "./desktop.js";

const mm = (on) => (q) => ({ matches: on.includes(q) });
assert.equal(touchOnly(mm(["(pointer: coarse)"])), true); // a phone, a bare tablet
assert.equal(touchOnly(mm(["(pointer: coarse)", "(any-pointer: fine)"])), false); // a tablet with a trackpad
assert.equal(touchOnly(mm(["(pointer: fine)", "(any-pointer: fine)"])), false); // a computer (a touch screen too)
assert.equal(touchOnly(mm([])), false); // no pointer at all (a TV remote): not a phone
assert.equal(touchOnly(null), false); // node, no matchMedia
console.log("desktop: ok");
