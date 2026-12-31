// node web/js/ext/game/world/crossings.test.mjs
import assert from "node:assert/strict";
import { crossingStops, leaves, planCrossings } from "./crossings.js";
import { createTraffic } from "../../../core/traffic.js";
import { mPerDeg } from "../../../core/util.js";

const O = { lon: 105.8, lat: 21 }, [kx, ky] = mPerDeg(O), ll = (x, y, ...r) => [O.lon + x / kx, O.lat + y / ky, ...r];
const row = [1, -200, 0, 200, 0], road = { nearest: (x, y, look) => (Math.abs(y) < look && Math.abs(x) <= 200 ? { row, i: 1, t: (x + 200) / 400, d: Math.abs(y), hw: 5 } : null) };
const rails = [[0, 0, -90, 0, 90], [0, 4, -90, 4, 90]];
const [c, ...more] = planCrossings([ll(0, 0, 0, 0, 0), ll(4, 0, 3, 2, 2)], O, 500, road, rails);
assert.equal(more.length, 0, "two tracks, one crossing");
assert.equal(c.arms, "full"); assert.ok(c.lamps && c.bell && !c.guess);
assert.equal(c.sides.length, 2);
for (const s of c.sides) { const d = Math.min(Math.abs(s.x), Math.abs(s.x - 4)) - 0.72; assert.ok(d >= 3.99 && d < 5, `the barrier ${d} m from the outer rail`); assert.equal(s.posts.length, 2); assert.ok(s.posts.every((p) => Math.abs(p[1]) > 5), "posts off the carriageway"); assert.ok(Math.sign(Math.cos(s.h)) === Math.sign(2 - s.x), "the way in"); }
const bare = planCrossings([ll(0, 0, 1, 1, 0)], O, 500, road, rails)[0];
assert.ok(!bare.arms && !bare.lamps); assert.ok(crossingStops(bare, false).every((o) => o.halt)); assert.equal(crossingStops(c, false).length, 0); assert.ok(crossingStops(c, true).length > 8);
{ // the guard's house: only where the map has barriers over the whole road; clear of the rails and the road, its door toward the road; a hut where a house finds no room
  assert.equal(bare.hut, null); const [x, y, h, kind] = c.hut; assert.equal(kind, "house"); assert.ok(Math.abs(y) - 5 - 1.9 >= 3.39 && Math.min(Math.abs(x), Math.abs(x - 4)) - 0.72 - 2.8 >= 3.39, `${x}, ${y}`); assert.ok(Math.sign(Math.sin(h)) === -Math.sign(y) && Math.abs(Math.cos(h)) < 1e-6);
  const tight = planCrossings([[0, 0, 4, 2, 2]], null, 500, road, rails, (a, b) => Math.abs(b) > 11.5)[0]; assert.equal(tight.hut[3], "hut"); const roll = planCrossings([[0, 0, 4, 2, 2]], null, 500, road, rails)[0]; assert.ok(roll.sides.every((s) => s.strip && Math.abs(Math.abs(s.strip[1]) - 5.3) < 0.01 && Math.sign(Math.sin(s.strip[2])) === Math.sign(s.strip[1]))); assert.ok(tight.sides.every((s) => s.strip === null), "no room, no gate"); assert.equal(c.sides[0].strip, undefined); assert.equal(planCrossings([[0, 0, 4, 2, 2]], null, 500, road, rails, () => true)[0].hut, null);
}
assert.equal(planCrossings([ll(0, 0, 0, 0, 0)], O, 500, road, [[1, 0, -90, 0, 90]]).length, 0, "no crossing without a track at street level");
{ // a street that bends before the track, and another beside it: every post and mast beside both, in neither
  const rows = [[3, -60, -30, -4, 0, 60, 0], [4, 3, -60, 3, -5.5, 60, -5.5]], hw = [4, 1.5];
  const near = (x, y, look) => { let b = null; rows.forEach((r, j) => { for (let i = 1; i + 3 < r.length; i += 2) { const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], t = Math.max(0, Math.min(1, ((x - r[i]) * dx + (y - r[i + 1]) * dy) / (dx * dx + dy * dy))), d = Math.hypot(r[i] + dx * t - x, r[i + 1] + dy * t - y); if (d < look && (!b || d < b.d)) b = { row: r, i, t, d, hw: hw[j] }; } }); return b; };
  const [q] = planCrossings([ll(0, 0, 4, 2, 2)], O, 500, { nearest: near }, [[0, 0, -90, 0, 90]]); assert.equal(q.sides.length, 2);
  for (const s of q.sides) { assert.ok(s.posts.length && s.mast); for (const [x, y] of [...s.posts, s.mast]) { const n = near(x, y, 30); assert.ok(n.d - n.hw > 0.1, `a post ${(n.d - n.hw).toFixed(2)} m from the edge at ${x.toFixed(1)}, ${y.toFixed(1)}`); assert.ok(Math.abs(x) > 2.9, `${x.toFixed(1)} m from the track`); } }
}
{ // the arm waits for who is under it or on the way off the track; not for who waits before it, on either side
  const [q] = planCrossings([ll(0, 0, 4, 2, 2)], O, 500, { nearest: (x, y, l) => { const n = road.nearest(x, y, l); return n && { ...n, hw: 3 }; } }, rails.slice(0, 1)), s = q.sides[0], a = { s, x: s.posts[0][0], y: s.posts[0][1], len: s.posts[0][2], h: s.posts[0][3] }, k = Math.cos(s.h), at = (f, way, y = 0) => leaves(a, [{ x: s.x + k * f, y, h: way > 0 ? s.h : s.h + Math.PI, len: 4.5, w: 1.8 }]);
  assert.equal(s.posts.length, 1); assert.ok(at(0, 1) && at(1, -1) && at(4, -1) && at(6, -1)); assert.ok(!at(-3.5, 1), "who waits before it"); assert.ok(!at(4, 1), "who has gone in"); assert.ok(!at(2 * s.track + 3.5, -1), "who waits beyond the track"); assert.ok(!at(-4, -1), "who is out");
}
// the traffic at it: nobody passes a closed one, those between barrier and track go on, everybody halts at one that nobody guards
import { buildGraph } from "../../../core/graph.js";
const run = (stops, secs = 90, from = 0) => { // (from: s before the lamps start)
  const g = buildGraph([[2, -300, 0, 300, 0]], {}), sim = createTraffic(g, { seed: 7, max: 14, radius: 400 }), low = new Map(); let passed = 0, halted = 0, nose = 99;
  const was = new Map();
  for (let k = 0; k < secs * 10; k++) {
    sim.step(0.1, k / 10, { x: 0, y: 0 }, k >= from * 10 ? stops : []);
    for (const a of sim.agents) {
      const p = was.get(a.id), way = Math.cos(a.h) > 0 ? 1 : -1; if (way * a.x < -2 && way * a.x > -22) low.set(a.id, Math.min(low.get(a.id) ?? 99, a.v));
      if (p !== undefined && k > 100 && p * way < 0 && a.x * way >= 0 && low.has(a.id)) { passed++; if (low.get(a.id) < 0.15) halted++; }
      was.set(a.id, a.x);
    }
  }
  for (const a of sim.agents) if (a.v < 0.05 && a.x * Math.cos(a.h) < 0) nose = Math.min(nose, Math.abs(a.x) - (a.len || 1.9) / 2); // (of who waits: how near the track)
  return { passed, halted, nose };
};
{ // a corner cut back beside the track: posts go behind the kerb where a place is near, else on an island that leaves the road its width
  const near = (edge) => planCrossings([ll(0, 0, 4, 2, 2)], O, 500, { ...road, edge }, rails.slice(0, 1))[0], flat = (x, y) => Math.abs(y) - 5;
  assert.ok(near(flat).sides.every((s) => !s.isles.length)); assert.equal(near(flat).tracks.length, 1);
  const s = near((x, y) => (Math.abs(x) < 6.5 ? Math.abs(y) - 9 : flat(x, y))).sides[0]; assert.ok(!s.isles.length && Math.abs(s.posts[0][0]) > 6.5, "farther back, behind the kerb");
  for (const s of near((x, y) => Math.abs(y) - 12).sides) { assert.ok(s.isles.length >= 1); for (const [, y, small] of s.isles) assert.ok(small || Math.abs(y) - 0.65 >= 5, "the road keeps its width"); for (const p of [...s.posts, s.mast]) assert.ok(s.isles.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.9), "every post on one"); }
}
const one = (b) => planCrossings([ll(0, 0, b, 0, 0)], O, 500, road, rails)[0];
const open = run([]), shut = run(crossingStops(one(4), true)), look = run(crossingStops(one(1), false), 180);
assert.ok(open.passed > 5, `open: ${open.passed}`); assert.equal(shut.passed, 0, "closed"); { const s = one(4).sides[0], d = Array.from({ length: 30 }, (_, i) => run(crossingStops(one(4), true), 22 + i, 10 + i).nose - Math.abs(s.x)); assert.ok(d.every((v) => v > 1 || v < -1.9), `who waits keeps clear of the arm, whenever the lamps start: ${d.map((v) => v.toFixed(1))}`); } assert.ok(look.passed > 3 && look.halted === look.passed, `everybody halts: ${look.halted} of ${look.passed}`);
const down = one(4); for (const s of down.sides) s.low = s.posts.map(([x, y, len, h]) => ({ x, y, len, h, a: 0 })); // (an arm that is down stops who comes off the track, too, until it is up)
for (const s of down.sides) for (const way of [1, -1]) assert.ok(crossingStops(down, false).some((o) => way * Math.cos(o.h - s.h) > 0.99 && Math.hypot(o.x - s.x, o.y - s.y) < 6 && !o.halt)); assert.equal(run(crossingStops(down, false)).passed, 0, "the train is past, the arms still down: nobody drives into them"); down.sides.forEach((s) => s.low.forEach((a) => (a.a = 1.4))); assert.equal(crossingStops(down, false).length, 0);
for (const s of down.sides) { s.low.forEach((a) => (a.a = 0)); s.near = 12; } // (a street joins between barrier and track: a second line, before the track)
for (const s of down.sides) assert.ok(crossingStops(down, true).some((o) => Math.abs((o.x - s.x) * Math.cos(s.h) + (o.y - s.y) * Math.sin(s.h) - (12 - 0.72 - 1.2)) < 0.01));
console.log("crossings ok", { open, shut, look });
