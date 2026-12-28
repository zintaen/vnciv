// node --experimental-strip-types web/js/ext/game/social/hats.test.mjs
import assert from "node:assert/strict";
import { Vector3, Quaternion } from "../../../vendor/three/three.module.js";
import { GRAB, ON, hatSpot, loseHat, stepHat } from "./hats.js";

const dt = 1 / 30, piece = (x, y, still = true) => ({ p: new Vector3(x, 0.08, -y), q: new Quaternion(1, 0, 0, 0), v: new Vector3(), w: new Vector3(), still, age: 9 });
const world = (o, at, extra = {}) => { const list = [o.hatPiece].filter(Boolean), done = (b) => list.splice(list.indexOf(b), 1), env = { free: true, list, done, hand: () => [at.x + 0.4, 0.1 + 0.02, -at.y], head: () => [at.x, 1.7, -at.y], ...extra }; return { list, env, step: () => { const r = stepHat(o, at.x, at.y, dt, env); if (r && r.k == null) { const d = Math.hypot(r.x - at.x, r.y - at.y), s = Math.min(1, (1.4 * dt) / d); at.x += (r.x - at.x) * s; at.y += (r.y - at.y) * s; } return r; } }; };
{ const o = {}; assert(!loseHat(o, "hat_helmet", () => piece(0, 0)) && !o.bare, "a strapped helmet stays on"); assert(!loseHat(o, null, () => piece(0, 0)) && !o.bare, "nothing to lose"); }
{ // off, walked to, picked up, on again: at every moment there is exactly one hat
  const o = {}, at = { x: 0, y: 0 }; assert(loseHat(o, "hat_nonla", () => piece(3, 1, false))); assert(!loseHat(o, "hat_nonla", () => assert.fail("a second hat")), "it is off already");
  const b = o.hatPiece, W = world(o, at); for (let i = 0; i < 20; i++) assert.equal(W.step(), null, "not while it still rolls"); b.still = true; let k = 0, top = 0, last = b.p.clone(), jump = 0;
  for (let i = 0; i < 300 && (i < 5 || o.fetch); i++) { const r = W.step(); assert.equal(W.list.length + (o.bare ? 0 : 1), 1, "one hat"); if (r?.k != null) { assert(r.k >= k); k = r.k; if (r.k < GRAB) assert.deepEqual(b.p.toArray(), [3, 0.08, -1]); } if (o.bare) { jump = Math.max(jump, last.distanceTo(b.p)); last = b.p.clone(); top = b.p.y; } }
  assert(!o.bare && !o.fetch && !W.list.length, "on the head"); assert(top > 1.6 && jump < 0.35, `${top} ${jump}`); }
{ // struck while it is in the hand: it falls, and lies there for the next time
  const o = {}, at = { x: 0, y: 0 }; loseHat(o, "hat_nonla", () => piece(0.5, 0)); const b = o.hatPiece, W = world(o, at); while (!(o.fetch?.k > (GRAB + ON) / 2)) W.step(); W.env.free = false; W.step(); assert(o.bare && !o.fetch && !b.still && W.list.length === 1); b.still = true; W.env.free = true; W.step(); assert(o.fetch); }
{ // out of reach, no way to it, gone: bareheaded, never a second one
  const o = {}, at = { x: 0, y: 0 }; loseHat(o, "hat_nonla", () => piece(20, 0)); let W = world(o, at); for (let i = 0; i < 30; i++) assert.equal(W.step(), null); W.list.length = 0; W.step(); assert(o.bare && !o.hatPiece);
  const p = {}; loseHat(p, "hat_nonla", () => piece(4, 0)); W = world(p, { x: 0, y: 0 }); for (let i = 0; i < 2 / dt; i++) stepHat(p, 0, 0, dt, W.env); assert(p.hatLeft && !p.fetch && p.bare); }
{ // held by the rim, clear of the body, and set down on the head from above: never through it
  const o = {}, at = { x: 0, y: 0 }; loseHat(o, "hat_nonla", () => Object.assign(piece(0.5, 0), { h: [0.22, 0.08, 0.22] })); const b = o.hatPiece, k = () => Math.max(0, Math.min(1, ((o.fetch?.k || 0) - 0.5) / 0.25)), W = world(o, at, { hand: () => [0.4 - 0.28 * k(), 0.15 + 1.45 * k(), 0], head: () => [0, 1.68, 0] }); let over = 0;
  for (let i = 0; i < 200 && o.bare; i++) { W.step(); const d = Math.hypot(b.p.x, b.p.z), y = b.p.y - 1.68; if (o.bare && b.p.y > 0.3) assert(d > 0.3 || y > (d > 0.06 ? 0.08 : -0.001), `through the head: ${d.toFixed(2)} aside, ${y.toFixed(2)} over it`); over = Math.max(over, y); } assert(!o.bare && over > 0.1, `${over}`); }
{ // it lies against a trunk and they come from behind the trunk, or stand in it: they stand an arm's length from it with room to stoop, and never walk through it
  for (const [x, y] of [[0, 2.5], [0.1, 0.05], [3, 0.1]]) { const trunk = (X, Y, r) => Math.hypot(X, Y - 0.45) > 0.2 + r, p = {}, at = { x, y }; loseHat(p, "hat_nonla", () => piece(0, 0)); const w = world(p, at), d0 = Math.hypot(x, y); let close = 9, k = 0; for (let i = 0; i < 9 / dt && p.bare; i++) { w.env.spot = hatSpot(p, at.x, at.y, trunk); const r = w.step(); if (r?.k != null && !k) { k = 1; const d = Math.hypot(at.x, at.y); assert(d > 0.42 && d < 0.6 && trunk(at.x, at.y, 0.2), `stands ${at.x} ${at.y}`); } if (!k) close = Math.min(close, Math.hypot(at.x, at.y)); } assert(!p.bare && (d0 < 0.4 || close > 0.38), `${x} ${y}: ${close}`); }
}
console.log("hats: ok");
