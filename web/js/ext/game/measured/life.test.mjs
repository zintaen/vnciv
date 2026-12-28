// What comes and goes on the measured streets (node life.test.mjs): the fixed things are the same at every hour and day,
// the movable ones differ between two days, repeat for the same moment, and stay in their zones, off crossings and doors.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setClasses } from "./matter.js";
import { street } from "./frame.js";
import { frontMeshes, lightOf } from "./fronts.js";
import { things } from "./things.js";
import { groundMeshes } from "./ground.js";
import { kept, openAt, parkedAt, zones } from "./life.js";
import { semi, signLight, stateOf } from "./semi.js";
import { COLOURS, PLATES, dim, paintOf, sides } from "./parked.js";
import { Mesh3 } from "./mesh.js";
import { span } from "./wet.js";

const D = new URL("../../../../data/game/", import.meta.url), json = (p) => JSON.parse(readFileSync(new URL(p, D), "utf8")), base = () => 0;
const near = (line, a, o) => Math.min(...line.slice(1).map(([a1, o1], i) => { const [a0, o0] = line[i], l = (a1 - a0) ** 2 + (o1 - o0) ** 2, t = l ? Math.max(0, Math.min(1, ((a - a0) * (a1 - a0) + (o - o0) * (o1 - o0)) / l)) : 0; return Math.hypot(a - a0 - t * (a1 - a0), o - o0 - t * (o1 - o0)); }));
setClasses(json("measured/classes.json"));
for (const [id, [lon, lat]] of Object.entries(json("measured/index.json").streets)) {
  const st = street({ ...json(`measured/${id}.json`), ...json(`measured/${id}.fronts.json`) }, { lon, lat }), doors = [], Z = new Map(zones(st.doc).map((z) => [z.id, z])), day = 20800;
  // fixed: built without an hour; the day changes only what lies on the ground
  const fixed = (d = []) => { const B = [], T = things(st, base, B), F = frontMeshes(st, base, B, d); return JSON.stringify([T.trees, T.lamps, T.signs, T.mesh.p, B.length, F.map((c) => c.mass.p)]); }, G = [0, 1].map((n) => groundMeshes(st, base, day + n));
  const before = fixed(doors); assert.equal(before.length, fixed().length); assert.ok(before === fixed(), "the fixed things");
  for (const k of ["road", "foot", "stone"]) assert.deepEqual(G[0][k].p, G[1][k].p, k); assert.notDeepEqual(G[0].decal.p, G[1].decal.p, "the litter");
  let most = 0;
  for (let h = 0; h < 24; h += 0.5) for (const d of [day, day + 1]) {
    const V = parkedAt(st, d, h); most = Math.max(most, V.length);
    assert.deepEqual(V, parkedAt(st, d, h), "the same moment, the same scene");
    for (const v of V) { const z = Z.get(v.zone); assert.ok(near(z.line, v.a, v.o) < (v.kind === "cars" ? 0.8 : 0.45), `${v.zone}: out of its zone`); assert.ok(!kept(st, v.a, v.o), `${v.kind} at ${v.a}, ${v.o}: in the way`); if (z.cap) assert.ok(V.filter((q) => q.zone === v.zone).length <= z.cap); }
    for (const [i, v] of V.entries()) for (const q of V.slice(i + 1)) if (v.zone === q.zone && v.kind === "bikes") assert.ok(Math.hypot(v.a - q.a, v.o - q.o) > 0.57, `${v.zone}: motorbikes ${v.a} and ${q.a} inside each other`);
    const m = semi(st, base, doors, d, h, false); for (const [k, x] of Object.entries(m)) if (k !== "lamps") assert.ok(k === "things" ? x.every((q) => q.id && Number.isFinite(q.x + q.y + q.z + q.yaw)) : k === "people" ? x.every((q) => Number.isFinite(q.x + q.y + q.face) && q.id) : x.p.every(Number.isFinite) && x.c.every(Number.isFinite), k);
  }
  assert.notDeepEqual(parkedAt(st, day, 10), parkedAt(st, day + 1, 10), "two days"); assert.notDeepEqual(parkedAt(st, day, 10), parkedAt(st, day, 19), "two hours");
  const n = (h) => parkedAt(st, day, h).length, open = (h) => doors.filter((q) => openAt(q.p, h)).length;
  assert.ok(n(4) < n(10) && open(4) < open(20) && stateOf(doors, day, 4) !== stateOf(doors, day, 20));
  // the signs: dark where nobody is, lit by their kind where the shop is open
  const B = []; frontMeshes(st, base, B); for (const b of B) b.uv = [0, 0, 1, 1]; const rows = (h) => signLight(B, h, false, st, base).rows.length; assert.ok(rows(20) > rows(4)); assert.equal(lightOf({ look: "box" }, "bar"), "box"); assert.equal(lightOf({ look: "board" }, "to let"), null); assert.ok(!lightOf({}, "shop"));
  // the light before the shops lies on the ground, not through the legs of what stands there
  { const p = semi(st, base, doors, day, 20, false).spill.p; for (let i = 0; i < p.length; i += 3) { const x = p[i], y = -p[i + 2], [a, o] = st.f.inv(x, y), up = p[i + 1] - base(x, y) - st.height(a, o) - st.rise(a, o); assert.ok(Math.abs(up) < 0.08, `light ${up.toFixed(2)} m over the ground at ${a.toFixed(1)}/${o.toFixed(1)}`); } }
  const people = (h) => semi(st, base, doors, day, h, false).people.length; assert.ok(people(20) > people(4));
  const [n0, m0, f0] = span(10, 1.6, 4); assert.ok(n0 < m0 && m0 < f0 && f0 < 10, "a light stands in the wet road before its foot");
  console.log(`ok ${id}: ${Z.size} zones, vehicles 4 h ${n(4)}, 10 h ${n(10)}, 20 h ${n(20)}, most ${most}; shops open 4 h ${open(4)}, 10 h ${open(10)}, 20 h ${open(20)} of ${doors.length}`);
}
{ const m = JSON.parse(readFileSync(new URL("../../../../assets/game/vehicles/manifest.json", import.meta.url))).vehicles; for (const [id, L] of Object.entries(PLATES)) assert.deepEqual(L, Object.values(m[id].plates || {}).map((p) => [p.pos, p.rot, p.size]), `${id}: its plates as in the catalog`);
  for (const [id, L] of Object.entries(COLOURS)) { assert.deepEqual(L, m[id].colors, `${id}: the colours it was sold in`); const seen = new Set(Array.from({ length: 200 }, (_, i) => paintOf(id, "bikes", i / 200).join())); assert.equal(seen.size, L.length, `${id}: all of them are met in a row`); } }
{ // the shades of a row meet halfway between its motorbikes, equally dark there, and one alone fades out to nothing
  const row = (x) => ["bikes", x, 0, 0, 0.3, x, 0, 0.5, 0, 0], L = [0, 0.6, 1.2].map(row), one = new Mesh3(), two = new Mesh3(); assert.deepEqual(sides(L[0], [L[0]]), [0.51, 0.51]);
  const [a, b] = [sides(L[0], L), sides(L[1], L)]; assert.ok(Math.abs(a[1] - 0.3 * Math.cos(0.3)) < 1e-9 && Math.abs(b[0] - a[1]) < 1e-9 && a[0] === 0.51);
  dim(one, L[0], a); dim(two, L[1], b); const end = (m, f) => f(...m.c.filter((_, i) => i % 3 === 0)); assert.equal(end(one, Math.max), 1); assert.ok(two.p.length === one.p.length && end(two, Math.min) >= 0.4 - 1e-9);
}
