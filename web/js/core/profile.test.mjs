// node web/js/core/profile.test.mjs: a road along a steep slope lies half dug in and half banked, climbs evenly over a bumpy hill, and meets its other half at a square's edge.
import assert from "node:assert/strict";
import { isLevel, LEVEL_M, LEVEL_UP, profile, pinned } from "./profile.js";
import { cutOf, levelRoads } from "./space.js";

const run = (g) => { for (;;) { const q = g.next(); if (q.done) return q.value; } }, H = 400, half = () => 8;
const hill = (x, y) => 0.6 * y + 2 * Math.sin(x / 6), rows = [[0, -400, 0, 0, 0, 430, 0], [4, 0, 0, 0, 200]], own = profile(rows, hill, H), V = run(levelRoads(rows, hill, half, () => false, own));
let worst = 0, step = 0; for (let x = -300; x <= 300; x += 5) { if (Math.abs(x) < 40) continue; /* (the landing where the lane up the hill meets it) */ worst = Math.max(worst, Math.abs(V.ground(x, 0))); step = Math.max(step, Math.abs(V.ground(x + 1, 0) - V.ground(x, 0))); }
assert.ok(worst < 1.2, `the road is at the hill's mean height under its middle, not at its uphill edge (${worst.toFixed(2)} m off; the edge is 4.8 up)`);
assert.ok(step < 0.15, `it climbs evenly (${step.toFixed(2)} m in one)`);
assert.equal(own(H, 0), hill(H, 0), "at the square's edge: the bare ground, as the next square has it");
assert.equal(own(50, 90), hill(50, 90), "off the roads: the ground");
const K = run(cutOf(V.segs, hill, H, undefined, undefined, null, 2, 0.5)); assert.ok(K.at(-150, 4) < V.ground(-150, 0) + 0.3 && hill(-150, 4) > V.ground(-150, 0) + 0.3, "the hill over it is cut away"); assert.ok(K.banks.some((q) => q && q[5] > 0.5), "with a bank up to the hill");
assert.ok(profile(rows, hill, H, new Set([rows[0]]))(50, 0) > hill(50, 0) + 4, "a tunnel is no trench: its line stays on the hill's highest across it");
{ const own = () => 10, q = pinned(own, [[2, 0, 0, 100, 0]], (x) => (x === 0 ? 12 : null)); assert.equal(q(0, 0), 12); assert.ok(q(5, 0) > 10.9 && q(5, 0) < 11.1, `${q(5, 0)}`); assert.equal(q(50, 0), 10); assert.equal(pinned(own, [[2, 0, 0, 100, 0]], () => null), own); }
{ // two arms 8 m apart in one cutting: no ridge of earth is left between them in a street tile
  const R = [[1, -80, 0, 80, 0], [1, 80, 20, -80, 20]], hill = () => 5, V = run(levelRoads(R, hill, () => 6, () => false, () => 0)), mid = (sink) => run(cutOf(V.segs, hill, 100, () => 99, () => false, null, 2, sink)).at(0, 10); assert.ok(mid(0.5) < 0.1, `${mid(0.5)}`); assert.ok(mid(0) > 3); }
{ // a road across them: no bank of its own stands up in the strip between the two arms
  const R = [[1, -80, 0, 0, 0, 80, 0], [1, 80, 20, 0, 20, -80, 20], [1, 0, -80, 0, 0, 0, 20, 0, 90]], hill = () => 6, V = run(levelRoads(R, hill, () => 6, () => false, () => 0)), K = run(cutOf(V.segs, hill, 100, () => 99, () => false, null, 2, 0.5));
  const up = K.banks.filter((q) => q?.[5] && Math.abs(q[1] - 10) < 4 && Math.abs(q[0]) < 30).map((q) => q[2] + q[6] * q[5]); assert.ok(Math.max(0, ...up) < 1.5, `${Math.max(...up)}`); }
{ // two dual roads across each other: no pyramid is left where the two middle strips meet, and earth stays outside the arms
  const v = [-90, 0, 21, 90], R = [0, 21].flatMap((y) => [[1, ...v.flatMap((x) => [x, y])], [1, ...v.flatMap((q) => [y, q])]]), hill = () => 6, V = run(levelRoads(R, hill, () => 6, () => false, () => 0)), K = run(cutOf(V.segs, hill, 100, () => 99, () => false, null, 2, 0.5));
  for (const [x, y] of [[10, 10], [11, 9], [50, 10], [10, 60]]) assert.ok(K.at(x, y) < 0.1, `${x}, ${y}: ${K.at(x, y)}`); assert.ok(K.at(50, 50) > 6); }
{ // a bridge: no height of the road's own on its deck, and the road beside it comes to the ground the deck starts from
  const R = [[2, 0, 0, 40, 0, 50, 0, 60, 0, 100, 0]], q = pinned(() => 10, R, () => null, (r, x) => +(x > 45 && x < 55), () => 8); assert.equal(q(40, 0), 8); assert.equal(q(60, 0), 8); assert.equal(q(0, 0), 10);
  const V = run(levelRoads(R, () => 8, half, (r, x) => +(x > 45 && x < 55), q, () => null)); assert.ok(Math.abs(V.ground(50, 0) - 9) < 0.01, `${V.ground(50, 0)}`);
  const under = [4, 50.05, -60, 50.05, 60]; const q2 = pinned(() => 10, [...R, under], () => null, (r, x) => (r === R[0] && x > 45 && x < 55 ? 9 : 0), () => 8); assert.ok(Math.abs(q2(50.05, 20) - 10) < 0.01, `${q2(50.05, 20)}: a road that passes under it has no point in common with it and stays as it was`); }
{ // a bridge that is a row of its own on a steep slope: the road leaves it by a slope, not by a wall
  const up = (x) => 100 - 0.4 * x, R = [[0, 0, 0, 100, 0], [0, 100, 0, 110, 0, 120, 0]], deck = (r, x) => (r === R[1] || (r.src ?? r) === R[1] ? 5 : 0), nil = () => null, q = pinned(profile(R, up, 400), R, nil, deck, up), V = run(levelRoads(R, up, half, deck, q, nil));
  let w = 0; for (let x = 50; x < 99; x += 0.5) w = Math.max(w, Math.abs(V.ground(x + 0.5, 0) - V.ground(x, 0))); assert.ok(w < 0.4, `${w}`); assert.ok(Math.abs(V.ground(99.9, 0) - up(100) - 5) < 0.2, `${V.ground(99.9, 0) - up(100)}: up to the deck`); }
{ // two one-way arms 11 m apart on a hillside of 20 %: one height; two such roads 40 m apart, or the same two both ways: each its own
  const side = (x, y) => 0.2 * y, two = (gap, ln = [2, 0, 1]) => { const A = Object.assign([0, -300, 0, 300, 0], { w: 11, soft: true, ln }), B = Object.assign([0, 300, gap, -300, gap], { w: 11, soft: true, ln }), q = profile([A, B], side); return q(0, gap) - q(0, 0); };
  assert.ok(Math.abs(two(20)) < 0.01, `${two(20)}`); assert.ok(Math.abs(two(11)) < 0.01, `${two(11)}`); assert.ok(Math.abs(two(40) - 8) < 0.01); assert.ok(Math.abs(two(11, [1, 1, 0]) - 2.2) < 0.01); }
{ // the data splits a road in two on a slope of 10 %, and another leaves it there: no jump at the joint, for none of the three, whichever way they are written
  const up = (x, y) => 0.1 * x + 0.2 * y + 3 * Math.sin(x / 25), A = [2, -200, 0, 0, 0], B = [2, 200, 0, 0, 0], C = [2, 0, 0, 90, 90], q = profile([A, B, C], up), one = profile([[2, -200, 0, 200, 0]], up);
  for (const x of [-60, -5, 0, 5, 60]) assert.ok(Math.abs(q(x, 0) - one(x, 0)) < 0.01, `${x}: ${q(x, 0)} ${one(x, 0)}`);
  for (let t = 0; t < 80; t++) assert.ok(Math.abs(q(t + 1, t + 1) - q(t, t)) < 0.75, `${t}: ${q(t, t)} ${q(t + 1, t + 1)}`); }
{ // a lane down a hillside of 40 % meets a road on it: the road goes through at its own height, the lane comes to it without a wall
  const up = (x, y) => 0.4 * y + 0.03 * x + 1.5 * Math.sin(x / 12), R = [[2, -200, 0, 0, 0, 200, 0], [4, 0, 0, 0, 120]], q = profile(R, up), V = run(levelRoads(R, up, (r) => (r[0] === 2 ? 6 : 2.5), () => false, q, () => null));
  for (let x = -20; x <= 20; x++) assert.ok(Math.abs(V.ground(x + 0.25, 0) - V.ground(x, 0)) < 0.05, `${x}`); assert.ok(Math.abs(V.ground(0, 0) - q(0, 0)) < 0.01);
  let most = 0; for (let y = 0; y < 60; y += 0.25) most = Math.max(most, Math.abs(V.ground(0, y + 0.25) - V.ground(0, y))); assert.ok(most < 0.3, `${most}`); }
{ // where no street rises across itself by 0.3 m nothing is dug; a slope along it does not count, one lane on a bank does; and there the two ways meet within that at a tile's edge
  const R = [[1, -400, 0, 400, 0], [5, 0, -400, 0, 400]], h = () => 8, dug = (g) => !isLevel(R, g, h);
  assert.ok(!dug((x) => 0.03 * x)); assert.ok(dug((x) => 0.04 * x), "the lane"); assert.ok(!dug((x, y) => (Math.abs(x) > 20 ? 0.5 * x : 0)), "a steep climb along the road"); assert.ok(!isLevel([[1, -90, 0, 90, 0]], (x, y) => 0.05 * y, h)); assert.ok(isLevel([[7, -90, 0, 90, 0]], (x, y) => y, h), "a path is not levelled");
  const g = (x, y) => 0.035 * y, a0 = run(levelRoads([R[0]], g, h)), a = { ground: (x, y) => Math.min(a0.ground(x, y), g(x, y) + LEVEL_UP) }, b = run(levelRoads([R[0]], g, h, () => false, profile([R[0]], g, H))); for (let y = -7; y <= 7; y++) assert.ok(Math.abs(a.ground(400, y) - b.ground(400, y)) <= LEVEL_M, `${y}: ${a.ground(400, y)} ${b.ground(400, y)}`); }
console.log("profile tests passed");
