// node web/js/ext/game/physics/returns.test.mjs: the hero's event has one clock, from his last blow; who stands in the way holds nobody and is not passed through
import assert from "node:assert/strict";
import fs from "node:fs";
import { createReturns, meetsCar } from "./returns.js";
import { track } from "./rewind.js";
const D = JSON.parse(fs.readFileSync(new URL("../../../../data/game/physics.json", import.meta.url))), R = Object.fromEntries(Object.entries(D.rewind).filter(([, v]) => v.v != null).map(([k, v]) => [k, v.v])), dt = 1 / 30;
const street = (n, { hero = true, fire = false } = {}) => { // n stools in a row, thrown 6 m along x at 0 s; one man, 1.8 m tall
  const man = { x: 3, y: 0 }, touch = (x, y, r) => Math.hypot(x - man.x, y - man.y) < r + 0.3; let now = 0, through = 0, step = 0;
  const T = createReturns(R, (x, y, r) => (touch(x, y, r) ? "person" : null), () => false, ([[x, y, r]], _, from = 1.5) => { const k = Math.min(1, Math.max(0, 1 - (Math.hypot(x - man.x, y - man.y) - 0.3 - r) / from)); return 1.95 * k * k * (3 - 2 * k); });
  const L = Array.from({ length: n }, (_, i) => { const b = { size: "small", p: [0, 0, -i], q: [0, 0, 0, 1], home: [0, 0, -i], still: () => now > 1, discs: (p) => [[p[0], -p[2], 0.2]], at: () => [b.p, b.q], ready: () => !(fire && i === 1), free() {}, back() { b.done = now; b.p = [...b.home]; } };
    b.carry = (p) => { step = Math.max(step, Math.hypot(...p.map((v, k) => v - b.p[k]))); b.p = [...p]; if (touch(p[0], -p[2], 0.2) && p[1] < 1.8) through++; }; b.way = track(0, b.p, b.q, R.rate, R.samples); return b; });
  if (hero) T.hero(); for (const b of L) T.join(b);
  const run = (s) => { for (let i = 0; i < s * 30; i++) { now += dt; if (now <= 1) for (const b of L) { b.p = [6 * now, Math.sin(now * Math.PI), b.home[2]]; b.way.add(now, b.p, b.q, now + dt > 1); } T.step(dt, now); } };
  return { T, L, man, run, get through() { return through; }, get step() { return step; } };
};
{ const s = street(40, { fire: true }); s.run(R.hero - 0.5); assert(s.L.every((b) => !b.done), "nothing before its time"); s.run(4); assert(s.L.every((b) => b.done), "all home, though one burns and a man stands in the way");
  assert.equal(s.through, 0); assert(s.step < 1.2, `a step of ${s.step}`); assert.equal(s.T.count().back, 40); }
{ // he stands where one belongs: that one floats over him, the rest go home; he steps aside and it sinks
  const s = street(40); s.man.x = 0; s.man.y = 5; s.run(R.hero + 4); const c = s.T.count(); assert(!s.L[5].done && s.L[5].p[1] > 1.8 && c.over === c.going && c.over >= 1 && c.over <= 4 && c.back === 40 - c.over, JSON.stringify([c.back, c.over]));
  s.run(20); assert(!s.L[5].done, "as long as he stands there"); for (let i = 0; i < 40; i++) { s.man.x -= 0.08; s.run(dt); } s.run(0.2); assert(s.L[5].done && s.through === 0); }
{ // he stands close by, not under it: it comes down all the same (a vehicle that waits behind it would wait for ever)
  const s = street(1); s.man.x = -0.7; s.run(R.hero + 4); assert(s.L[0].done && s.through === 0); }
{ // a second blow: the clock begins again
  const s = street(3); s.run(8); s.T.hero(); s.run(6); assert(s.L.every((b) => !b.done)); s.run(8); assert(s.L.every((b) => b.done)); }
{ // without the hero as before: who is not ready, or stands there, is waited for
  const s = street(3, { hero: false, fire: true }); s.run(20); assert(s.L.every((b) => !b.done)); assert.equal(s.T.count().waiting.filter(([, w]) => w === "fire").length, 1); }
// a car stands over the corner of where a motorbike belongs, and it was knocked from there to beside the door, nearer to the car's middle: it is in the way all the same; a car well off is not
{ const st = { x: 0, y: 0, h: 0 }, B = [4.4, 1.8]; assert(meetsCar(st, B, 0, -2, 0.8, 0.35, 0, 1.6), "through its corner"); assert(!meetsCar(st, B, 0, 0, 1.7, 0.35, -2, 0.8), "out of it is free"); assert(!meetsCar(st, B, 0, -4, 0, 0.35, -9, 0)); assert(meetsCar(st, B, 10, 4, 0, 0.35, 9, 0), "it comes on"); }
console.log("returns ok");
