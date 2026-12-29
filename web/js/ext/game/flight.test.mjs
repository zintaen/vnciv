// node web/js/ext/game/flight.test.mjs — the city view's pure parts: the search, the way down, the spot it ends on.
import assert from "node:assert/strict";
import { crownRay, glide, inTheWay, advance, eyeOf, footpath, openSpot, pointedSpot, poseAt, streetOf, roofs, onGround, shareAt, through, behind } from "./logic/flightpath.js";
import { find, indexOf } from "./places.js";

const I = indexOf({ wards: ["Phường Sài Gòn", "Phường Gia Định"], places: [["Tôn Thất Thiệp", "street", 10, 20, 0], ["Chợ Bà Chiểu", "marketplace", 5, 5, 1, ["Ba Chieu Market"]], ["Đường số 2", "street", 1, 1, 1], ["Tôn Thất Thuyết", "street", 9, 9, 0], ["Bình Triệu", "station", 3, 3, 1]],
  numbers: { "Tôn Thất Thiệp": [["66", 11, 21], ["12A", 12, 22]] } });
const names = (q) => find(I, q).map((h) => h.name);
assert.equal(names("ton that thiep")[0], "Tôn Thất Thiệp", "no accents");
assert.equal(names("Tôn Thất Thiệp")[0], "Tôn Thất Thiệp");
assert.deepEqual(names("ton that").sort(), ["Tôn Thất Thiệp", "Tôn Thất Thuyết"], "the start of a name");
assert.equal(names("ba chieu market")[0], "Chợ Bà Chiểu", "another name");
assert.equal(names("ga binh trieu")[0], "Bình Triệu", "a station by the word people say");
assert.equal(names("chợ gia định")[0], "Chợ Bà Chiểu", "a word of the name and its ward");
assert.deepEqual([find(I, "66 ton that thiep")[0].kind, find(I, "12a đường tôn thất thiệp")[0].x], ["house", 12], "a house number");
assert.equal(find(I, "999 ton that thiep")[0].missing, "999", "a number that is not on the map: the street, and it says so");
assert.deepEqual([names("x"), names("zzzz"), names("  ")], [[], [], []]);

// a hill behind the place (Hạ Long): the camera comes in over it, never through it, and a house up there counts from its own ground
{
  const hill = (m) => 45 * Math.exp(-(((m - 70) / 30) ** 2)), A = { x: 0, y: 0, z: 0, d: 1500, yaw: 0, pitch: 0.7 }, B = { x: 0, y: 0, z: 1.4, d: 5.1, yaw: 0, pitch: 0.18 };
  const under = (way) => { let n = 0; for (let i = 0; i <= 2000; i++) { const e = eyeOf(poseAt(A, B, i / 2000, way)); n += e[2] < hill(-e[1]) + 1; } return n; };
  assert.ok(under({ yaw: 0, over: roofs([]) }) > 0, "without the ground it goes through the hill");
  assert.equal(under({ yaw: 0, over: roofs(onGround([], hill)) }), 0, "over the hill all the way");
  assert.deepEqual(onGround([[40, 6]], () => NaN), [[40, 6]], "ground not known: the houses alone"); assert.equal(onGround([[70, 6]], hill)[0][1], 51);
}

// the way down: from high up to the pose behind the player, no jump in the eye's place or its look, never into a roof
const a = { x: 350, y: 150, z: 0, d: 4200, yaw: 0.5, pitch: 0.7 }, b = { x: -40, y: 900, z: 1.4, d: 5.1, yaw: -2.9, pitch: 0.18 }, tower = [[40, 60], [120, 25], [400, 150]];
for (const way of [null, { yaw: -2.6, over: roofs(tower) }]) {
  for (const k in a) assert.ok(Math.abs(poseAt(a, b, 0, way)[k] - a[k]) < 1e-9, `starts where the view is: ${k}`);
  const e = poseAt(a, b, 1, way);
  for (const k of ["x", "y", "z", "d", "pitch"]) assert.ok(Math.abs(e[k] - b[k]) < 1e-9, `ends on the player's camera: ${k}`);
  assert.ok(Math.abs(Math.sin(e.yaw - b.yaw)) < 1e-9);
  let p = a;
  for (let i = 1; i <= 900; i++) { // (10 s at 90 frames)
    const q = poseAt(a, b, i / 900, way), u = eyeOf(p), v = eyeOf(q), step = Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]);
    assert.ok(step < p.d * 0.05 && Math.abs(q.pitch - p.pitch) < 0.03 && Math.abs(q.yaw - p.yaw) < 0.03, `a jump at ${i / 900}: ${step} m of ${p.d}`);
    assert.ok(v[2] > 0.5, "over the ground");
    if (way) for (const [r, h] of tower) { const back = Math.cos(q.pitch) * q.d; if (Math.abs(q.yaw - way.yaw) < 1e-3 && Math.abs(back - r) < 2) assert.ok(v[2] > h + 1, `over the ${h} m roof ${r} m back: ${v[2]}`); }
    p = q;
  }
}
// the clock hovers at the share that is ready, then goes on; it never runs back and it arrives
const g = { s: 0, v: 0 }, cap = shareAt(a, b, 900);
let last = 0, there = false;
for (let t = 0; t < 40 && !there; t += 0.05) { there = advance(g, 0.05, 9, t < 15 ? cap : 1); assert.ok(g.s >= last && (t >= 15 || g.s <= cap)); last = g.s; }
assert.ok(there, "arrives");
// turned round half-way it slows, stands and goes back up to the start, and down again if turned once more
g.s = 0.5; g.v = 1 / 7; let s0 = 0.5;
for (let t = 0; t < 1; t += 0.05) { advance(g, 0.05, 7, 1, -1); assert.ok(Math.abs(g.s - s0) < 0.01, "no jolt"); s0 = g.s; }
assert.ok(g.v < 0); for (let t = 0; t < 1.5; t += 0.05) advance(g, 0.05, 7, 1, 1); assert.ok(g.v > 0, "down again");
there = false; for (let t = 0; t < 15 && !there; t += 0.05) there = advance(g, 0.05, 7, 1, -1);
assert.ok(there && g.s < 0.002, "back at the map");

// a street 8 m wide along x, a house north of it from 6 m, a pole on its south footpath 3 m west of the place
const pole = [-3, -5], w = { edge: (x, y) => Math.abs(y) - 4, hit: (x, y, r) => y + r > 6 || Math.hypot(x - pole[0], y - pole[1]) < r + 0.2 };
const f = footpath(0, -5, w);
assert.ok(f && Math.abs(Math.abs(f.y) - 5.5) <= 1.01 && !w.hit(f.x, f.y, 0.6), "on the footpath");
assert.ok(Math.abs(Math.cos(f.yaw)) < 0.3, "facing along the street");
for (let s = 1; s < 5.5; s += 0.5) assert.ok(!w.hit(f.x - Math.sin(f.yaw) * s, f.y - Math.cos(f.yaw) * s, 0.3), "nothing between him and the camera");
const g2 = footpath(0, -5, { ...w, wet: (x) => Math.abs(x) < 6 });
assert.ok(g2 && Math.abs(g2.x) >= 6, "never in the water");
const trunk = [4, -5.5], g3 = footpath(0, -5, { edge: w.edge, hit: (x, y, r) => y + r > 6 || Math.hypot(x - trunk[0], y - trunk[1]) < r + 0.3 });
assert.ok(Math.hypot(g3.x - trunk[0], g3.y - trunk[1]) > 9 || Math.sign(Math.sin(g3.yaw)) !== Math.sign(trunk[0] - g3.x) || Math.abs(g3.y - trunk[1]) > 1, "no trunk straight before him");
{ // from inside a block 30 m deep: a dear way in (12) at the nearest strip, a free one 45 m along it: he stays near; with the near strip blocked he goes there
  const deep = { edge: (x, y) => Math.abs(y - 30) - 4 + 0, hit: (x, y, r) => y - r < 20 && Math.abs(x) < 300, cost: (q) => (Math.abs(q.x) < 25 ? 12 : 0) };
  const p = footpath(0, 0, deep), q = footpath(0, 0, { ...deep, hit: (x, y, r) => deep.hit(x, y, r) || (Math.abs(x) < 30 && Math.abs(x % 3) < r + 0.5) });
  assert.ok(p && Math.hypot(p.x, p.y) <= 1.5 * 25 + 1, `near the point: ${JSON.stringify(p)}`); assert.ok(q && Math.abs(q.x) >= 28, `past what is blocked: ${JSON.stringify(q)}`);
}
assert.equal(footpath(0, 0, { edge: () => 50, hit: () => false }, 40), null, "no street near");
assert.ok(through([[0, -8, 3]], 0, 0, 0) > 1.5, "a trunk behind him");
assert.ok(through([[0, 1, 3]], 0, 0, 0) >= 1.5, "nor does he stand in its bed");
assert.ok(through([[2, -8, 3]], 0, 0, 0) < 0.3 && through([[2, -8, 3]], 0, 0, 0) > 0, "only the crown's side");
assert.equal(through([[0, 8, 3], [5, -8, 3]], 0, 0, 0), 0, "a tree before him or well beside costs nothing");
const block = [120, 1, -10, -30, 10, -30, 10, -20, -10, -20];
assert.deepEqual(behind([block], 0, 0, 0), [[20, 12]], "a 12 m block 20 m behind him");
assert.deepEqual(behind([block], 0, 0, Math.PI), [], "none before him");
assert.deepEqual(behind([block], 20, 0, 0), [], "nor beside the way");
// a street along x cut at a crossing, the crossing street 30 m east of the place: the place's own street and what goes on from it
const rows = [[4, -100, 0, 30, 0], [4, 30, 0, 100, 3], [3, 30, -100, 30, 0], [3, 30, 0, 30, 100]], on = streetOf(rows, 10, 5);
assert.ok(on(-50, 5) && on(80, 6) && !on(33, 40) && !on(27, -40) && streetOf([], 0, 0) === null, "the street under the place");
const cross = { edge: (x, y) => Math.min(Math.abs(y), Math.abs(x - 30)) - 4, hit: () => false, cost: (q) => (Math.abs(q.y) < 8 ? 9 : 0) };
assert.ok(Math.abs(footpath(28, 5.5, cross).y) >= 8 && Math.abs(footpath(28, 5.5, { ...cross, on: streetOf(rows, 28, 1) }).y) < 8, "he stays in it");
const a0 = footpath(0, -5, w), a1 = footpath(0, -5, { ...w, busy: (x, y) => Math.hypot(x - a0.x, y - a0.y) < 2 });
assert.ok(Math.hypot(a1.x - a0.x, a1.y - a0.y) >= 2 && Math.hypot(a1.x - a0.x, a1.y - a0.y) < 12 && Math.cos(a1.yaw - a0.yaw) > 0.8, "beside what stands there now, looking the same way");
const two = { edge: (x, y) => Math.min(Math.abs(y - 6), Math.abs(y + 6)) - 4, hit: () => false }; // (two carriageways along x, a strip of 4 m between them)
assert.ok(Math.abs(footpath(0, 1, two).y) > 10, "beside the street, not on the strip in its middle");
console.log("flight.test: ok");

// open ground takes him where he points: not on the carriageway, in the house or in water, and a step aside from a trunk
const o0 = openSpot(0, -40, w), o1 = openSpot(0, -40, { ...w, hit: (x, y, r) => w.hit(x, y, r) || Math.hypot(x - 0.9, y + 40) < r + 0.3 });
assert.deepEqual([o0.x, o0.y], [0, -40]); assert.ok(Math.hypot(o1.x, o1.y + 40) <= 5);
assert.equal(openSpot(0, 1, w), null); assert.equal(openSpot(0, 9, w), null); assert.equal(openSpot(0, -40, { ...w, wet: () => true }), null); assert.equal(openSpot(0, -40, { ...w, rail: () => 1 }), null);
// (pointed at a meadow 35 m off the street: down beside the street, along it; on a walkers' way, or with no street within 60 m: where he pointed)
const m0 = pointedSpot(0, -40, w), m1 = pointedSpot(0, -40, { ...w, path: () => 0 }), m2 = pointedSpot(0, -90, w);
assert.ok(w.edge(m0.x, m0.y) <= 2.5 && Math.abs(Math.sin(m0.yaw)) > 0.95, "beside the street, looking along it"); assert.ok(Math.hypot(m1.x, m1.y + 40) < 1 && Math.hypot(m2.x, m2.y + 90) < 1, "where he pointed");

// the last metres go through free air: down a street with crowns closed over the footpath, wires along it and houses behind
{
  const crowns = []; for (let k = -12; k <= 12; k++) crowns.push([1, 7, k * 7, 4], [15, 7, k * 7, 4]);
  const wires = [[-0.5, 9, 90, -0.5, 9, -90, 0.5, 8.6, 90, 0.5, 8.6, -90]], wall = (x) => (x < -1.5 || x > 18 ? 12 : -Infinity);
  const bad = inTheWay({ crowns, wires, wall, floor: () => 0 }), b = { x: 0.8, y: 0, z: 1.6, d: 4.6, yaw: 0.1, pitch: 0.2 }, a = { x: 40, y: 30, z: 0, d: 3000, yaw: 2, pitch: 1.1 };
  const way = { yaw: 0.1, over: () => 0 }, off = (d) => { const q = poseAt(a, b, shareAt(a, b, d), way); return [q.yaw - b.yaw, q.pitch - b.pitch]; };
  let g, ms = 0, long = 0, n = 0; for (const it = glide(bad, b, off); ; n++) { const t = performance.now(), r = it.next(), q = performance.now() - t; ms += q; long = Math.max(long, q); if (r.done) { g = r.value; break; } }
  assert.ok(g.bad < 0.5, `the way still meets something: ${g.bad}`);
  let met = 0, old = 0, last = null, turn = 0;
  for (let i = 0; i <= 2000; i++) {
    const s = 0.6 + 0.4 * (i / 2000), p = poseAt(a, b, s, { ...way, ...g });
    met += bad(...eyeOf(p)) > 0.5; old += bad(...eyeOf(poseAt(a, b, s, way))) > 0.5;
    if (last) turn = Math.max(turn, Math.abs(p.yaw - last.yaw)); last = p;
  }
  assert.ok(old > 100, "the plain way goes through the crowns"); assert.equal(met, 0, "the laid one does not");
  assert.ok(turn < 0.01, `turns gently: ${turn}`); for (const k in b) assert.ok(Math.abs(last[k] - b[k]) < 1e-6, k);
  // who leaves sets out at once: the first part leads straight back as far as that is free, said before the rest is laid; behind a wall at 8 m it ends before it
  const open = (y0) => inTheWay({ wall: (x, y) => (y < y0 ? 12 : wall(x)), floor: () => 0 });
  for (const [free, most] of [[bad, 6], [open(-1e9), 14], [open(-8), 8.6]]) {
    let d0 = 0, at = -1, k = 0, r; for (const it = glide(free, b, off, 64, (d) => { d0 = d; at = k; }); !(r = it.next()).done; ) k++;
    assert.equal(at, 0, "in the first slice"); assert.ok(d0 >= (most < 7 ? b.d : 6) && d0 < most, `free for ${d0} m`);
    for (let d = b.d; d <= d0; d += 0.05) { const [y, l] = r.value.path(d); assert.ok(Math.abs(y) < 1e-9 && Math.abs(l) < 1e-9 && free(...eyeOf({ ...b, d })) <= 0.5, `straight and free at ${d}`); }
  }
  console.log(`glide ${ms.toFixed(0)} ms in ${n} slices, longest ${long.toFixed(1)}, old way in a crown ${old} of 2000`);
}

// the walker's own camera arm stops short of a crown and of its trunk; one he stands in does not count
{
  const c = [[0, 4, -5, 2]]; // (a crown 2 m round, 4 m up, 5 m behind)
  assert.ok(Math.abs(crownRay(c, 0, 0, 1.4, 0, -10, 5.2, 0) - 0.32) < 0.02, "up into the crown");
  assert.ok(Math.abs(crownRay(c, 0, 0, 1.4, 0, -10, 0, 0) - 0.45) < 0.01, "level: at its trunk");
  assert.equal(crownRay(c, 0, 0, 1.4, 5, -10, 0), 1, "past it"); assert.equal(crownRay([[0, 1.5, 0, 3]], 0, 0, 1.4, 0, -5, 1), 1, "his own");
}
