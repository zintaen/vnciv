import assert from "node:assert/strict";
import { createStep } from "./step.js";
import { goesDown } from "./hook.js";

{ // who goes down: a computer by default, not with ?seamless=0, an embed or a phone
  const pc = { navigator: { maxTouchPoints: 0 } }, phone = { navigator: { maxTouchPoints: 5 }, matchMedia: () => ({ matches: false }), screen: { width: 390, height: 844 } };
  assert.deepEqual([goesDown("", pc), goesDown("?seamless=1", pc), goesDown("?seamless=0", pc), goesDown("?embed=1", pc), goesDown("", phone), goesDown("?seamless=1", phone)], [true, true, false, false, false, false]);
}

/** Feeds [[t, f, atEnd], …] → the times a step was taken. */
const run = (o, l) => { const s = createStep(o); return l.filter((e) => s.feed(...e)).map((e) => e[0]); };
const NOTCH = Math.exp(100 * 0.0022); // (main.js: one mouse wheel notch)
const pinch = (t0, n, f, end, dt = 16) => Array.from({ length: n }, (_, i) => [t0 + i * dt, f, end]);

assert.deepEqual(run({}, [[0, NOTCH, false], [120, NOTCH, false], [240, NOTCH, true], [360, NOTCH, true], [480, NOTCH, true]]), [], "turning the wheel on past the end starts nothing");
assert.deepEqual(run({}, [[0, NOTCH, false], [120, NOTCH, true], [440, NOTCH, true]]), [440], "one notch after a rest");
assert.deepEqual(run({}, [...pinch(0, 20, 1.03, false), ...pinch(320, 200, 1.01, true)]), [], "a pinch's long run-on never counts");
assert.equal(run({}, [...pinch(0, 20, 1.03, false), ...pinch(900, 40, 1.01, true)]).length, 1, "a fresh pinch of 15 %, once");
assert.deepEqual(run({}, pinch(1000, 8, 1.01, true)), [], "a touch of a pinch is not a step");
assert.deepEqual(run({}, pinch(1000, 60, 1.002, true)), [], "nor is a slow drift");
assert.deepEqual(run({}, [[0, 1 / NOTCH, true], [100, NOTCH, true], [200, NOTCH, true]]), [], "out and in again is not a step");
assert.deepEqual(run({}, [[0, 1.5, true], [900, 1.5, true]]), [0, 900], "a press of + each time");
assert.deepEqual(run({ gain: 1.8, within: 1200 }, [[0, NOTCH, true], [200, NOTCH, true], [400, NOTCH, true]]), [400], "the way back up asks for more: three notches");
// two fingers on a trackpad: deltas in px at 60 Hz with a tail of about a second (main.js: e^(0.0022 px))
const swipe = (t0, top, end) => Array.from({ length: 75 }, (_, i) => Math.max(1, Math.round(i < 10 ? (top * (i + 1)) / 10 : top * Math.exp(-(i - 10) / 14)))).map((px, i) => [t0 + i * 16.7, Math.exp(px * 0.0022), typeof end === "number" ? i >= end : end]);
assert.deepEqual(run({}, swipe(0, 40, 6)), [], "a swipe that reaches the end, and its tail, start nothing");
assert.deepEqual(run({}, swipe(0, 40, 2)), [], "nor one that reaches it while it still grows");
assert.equal(run({}, [...swipe(0, 40, 6), ...swipe(1600, 40, true)]).length, 1, "the next swipe does, once");
assert.equal(run({}, [...swipe(0, 40, 6).slice(0, 50), ...swipe(850, 40, true)]).length, 1, "also when it comes into the tail of the first");
assert.deepEqual(run({}, swipe(0, 2, true)), [], "a trembling finger starts nothing");
const turn = (n) => Array.from({ length: n }, (_, i) => [i * 120, NOTCH, i > 1]);
assert.deepEqual(run({}, turn(8)), [], "a wheel turned on for less than a second past the end starts nothing");
assert.deepEqual(run({ gain: 1.8, within: 1200 }, turn(30)), [1080], "turned on and on it is meant, once");
assert.deepEqual(run({}, Array.from({ length: 40 }, (_, i) => [i * 60 + (i % 5 === 4 ? 110 : 0), i % 5 === 4 ? NOTCH ** 3 : NOTCH, i > 0])).length, 1, "a wheel turned on over a busy page whose notches come several as one");
const s = createStep(); s.feed(0, NOTCH, true); assert.equal(s.armed(100), false); assert.equal(s.armed(400), true);
console.log("ok step");

{ // the flight's first picture made alike the map's last: mean, spread and saturation meet (seam.js)
  const { alike } = await import("./seam.js"), want = [140, 25, 12], is = [120, 32, 20], [b, c, s] = alike(want, is), f = (y) => b * ((y - 127.5) * c + 127.5);
  const { tints } = await import("./seam.js"), pic = (sea, wood) => [...Array(20).fill([...sea, 255]), ...Array(20).fill([...wood, 255]), ...Array(20).fill([150, 145, 132, 255])].flat(), [w, g] = tints(pic([60, 120, 180], [95, 116, 72]), pic([60, 130, 160], [136, 145, 99]), [1, 1, 1]);
  if (Math.abs(w[0] - 1) > 0.01 || w[1] > 0.9 || w[2] < 1.2 || g.some((v) => v > 0.7 || v < 0.4)) throw new Error(`tints ${w} | ${g}`); // (the water bluer, the woods darker; the houses are no part of it)
  if (tints(pic([150, 145, 132], [150, 145, 132]), pic([60, 130, 160], [136, 145, 99]), [1, 1, 1]).flat().some((v) => v !== 1)) throw new Error("tints: nothing alike to compare");
  if (Math.abs(f(is[0]) - want[0]) > 0.01 || Math.abs(f(is[0] + is[1]) - f(is[0]) - want[1]) > 0.01 || Math.abs(s * is[2] * b * c - want[2]) > 0.01) throw new Error(`alike ${b} ${c} ${s}`);
}
