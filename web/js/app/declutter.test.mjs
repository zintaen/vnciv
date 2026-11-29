// node web/js/app/declutter.test.mjs: the shared icon collision registry
import assert from "node:assert/strict";
import { createDeclutter, PRIORITY } from "./declutter.js";

const d = createDeclutter();
d.reset(10);
d.seed([[0, 0, 10, 10]], PRIORITY.label);
assert.equal(d.claim(5, 5, 8, 8, PRIORITY.icon, "a"), false, "a label blocks an icon");
assert.equal(d.claim(20, 20, 30, 30, PRIORITY.icon, "a"), true);
assert.equal(d.claim(25, 25, 28, 28, PRIORITY.icon, "a"), true, "an owner may overlap itself");
assert.equal(d.claim(25, 25, 28, 28, PRIORITY.moving, "b"), false, "a lower priority hides");
assert.equal(d.claim(25, 25, 28, 28, PRIORITY.icon, "c"), false, "equal priority: first come");
assert.equal(d.claim(40, 40, 50, 50, PRIORITY.crowd, "people"), true);
// next frame: a higher-priority icon drawn after the crowd last frame keeps the spot
d.reset(10);
assert.equal(d.claim(41, 41, 49, 49, PRIORITY.crowd, "people"), true, "nothing above it last frame");
d.claim(45, 45, 55, 55, PRIORITY.icon, "regions"); // drawn later this frame (granted: crowds do not block icons)
d.reset(10);
assert.equal(d.claim(41, 41, 49, 49, PRIORITY.crowd, "people"), false, "the icon from last frame wins");
d.claim(45, 45, 55, 55, PRIORITY.icon, "regions");
// a new cell size rebuilds the previous frame's grid
d.reset(3);
assert.equal(d.free(46, 46, 47, 47, PRIORITY.crowd, "people"), false);
assert.equal(d.free(46, 46, 47, 47, PRIORITY.icon, "people"), true, "equal priority from last frame does not block");
console.log("declutter.test ok");
