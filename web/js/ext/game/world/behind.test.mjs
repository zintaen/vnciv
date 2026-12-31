// What is behind houses goes only after several pictures without a point and comes back with one; it is never held back near by, just after a turn of the head, in a flight, or where its shadow falls.
import assert from "node:assert/strict";
import { Box3, Group, PerspectiveCamera, Vector3 } from "../../../vendor/three/three.module.js";
import { behind, look, FAR, MISSES, NEW, PAD } from "./behind.js";

const parent = new Group(), group = new Group(), cam = new PerspectiveCamera(60, 1.6, 0.1, 5000), box = new Box3(new Vector3(-50, 0, -50), new Vector3(50, 20, 50)); parent.add(group); parent.position.set(1000, 0, 0); parent.updateMatrixWorld();
let seen = 0, ready = true, open = 0, sun = 1, on = true, mine = cam, epoch = 0; const gl = { isQuery: (q) => q.epoch === epoch, beginQuery: () => open++, endQuery: () => open--, createQuery: () => ({ epoch }), deleteQuery() {}, isContextLost: () => false, QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2, getQueryParameter: (q, p) => { assert.equal(q.epoch, epoch); return p === 1 ? ready : seen; } };
const b = behind(parent, group, box, () => mine, () => sun, () => on), m = parent.children[1], r = { getContext: () => gl };
const picture = (n = 1) => { for (let i = 0; i < n; i++) { look(cam); if (m.visible) { m.onBeforeRender(r, null, cam); m.onAfterRender(); } assert.equal(open, 0); } return group.visible; }, face = (x) => cam.lookAt(x, 1, 0);
cam.position.set(0, 1, 0); face(1000); assert.ok(picture(NEW), "a new one is drawn, to be let in");
for (let i = 0; i < MISSES; i++) assert.ok(picture(), `gone after ${i}`); assert.ok(!picture(), "behind: not drawn");
seen = 1; assert.ok(picture(), "one point brings it back"); seen = 0; assert.ok(!picture(12));
ready = false; assert.ok(!picture(12), "no answer yet: as it was"); ready = true;
face(-1000); assert.ok(!picture(12) && !m.visible, "out of the picture: not walked through, not asked"); face(1000); assert.ok(picture(), "a turn of the head: there at once"); assert.ok(!picture(12));
for (let i = 0; i < 8; i++) { cam.position.y += 0.11; assert.equal(picture(), i > 2, "climbing: all is drawn"); } assert.ok(!picture(20));
for (const s of [0.2, -0.2]) { cam.position.y += s; assert.ok(!picture(), "a kerb is no climb"); assert.ok(!picture(12)); }
for (let i = 0; i < 5; i++) { cam.position.x += 0.1; assert.ok(!picture(), "at a run it stays hidden"); }
cam.position.x += 2; assert.ok(picture(), "a leap: all is drawn"); assert.ok(picture()); assert.ok(!picture(3), "and hidden again soon, not after all the misses"); cam.position.x -= 2; assert.ok(!picture(12));
sun = 0.02; assert.ok(picture(), "a low sun: its shadow may fall here"); face(-1000); assert.ok(picture(), "and behind one's back too"); face(1000); sun = 1; assert.ok(!picture(12));
cam.position.set(1000 - 50 - PAD - FAR + 1, 1, 0); assert.ok(picture(12) && !m.visible, "near: always drawn, nothing asked"); on = false; assert.ok(!picture(), "its owner has it off"); on = true;
cam.position.set(0, 1, 0); mine = null; assert.ok(picture(12), "not the player's own picture: all is drawn");
mine = cam; picture(12); epoch++; picture(3); // (the graphics context was lost and is back between two pictures: the old question is not asked of the new one)
b.drop(); assert.equal(parent.children.length, 1);
console.log("behind: hidden, back, near, turning, climbing, low sun, other cameras");
