// Role-play mode: game math and geometry in node. Run: node web/js/ext/game/game.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "./logic.js";
import { buildings as buildings0, polygons, ribbons, scatter, inside, roadIndex, oldFabric, MAT, heightGrid, aoAt, zebras, NO_KIT, kitq, BARE, BLOCK_UV } from "./geom.js";
const buildings = (rows, ground, o = {}) => buildings0(rows, ground, { massing: false, ...o }); // (the guessed fronts; the plain blocks: below)
import * as G from "./geom.js";

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

// heights: a GHSL cell mean on a tiny footprint (a statue's plinth) stays low; on a house, or measured, it is kept
assert.equal(L.heightOf([229, 3, 0, 0, 3, 0, 3, 3, 0, 3]), L.DEFAULT_H); // 3 × 3 m, GHSL 22.9 m
assert.equal(L.heightOf([229, 3, 0, 0, 8, 0, 8, 8, 0, 8]), 22.9); // 64 m²
assert.equal(L.heightOf([229, 1, 0, 0, 3, 0, 3, 3, 0, 3]), 22.9); // an OSM height
assert.equal(L.heightOf([40, 3, 0, 0, 3, 0, 3, 3, 0, 3]), 4);
assert.equal(L.heightOf([0, 0, 0, 0, 3, 0, 3, 3]), L.DEFAULT_H);

// look codes round-trip and clamp
const look = { hair: 2, outfit: 1, hat: 1, skin: 3, colour: 7, build: 2 };
assert.equal(L.encodeLook(look), "211372");
assert.deepEqual(L.decodeLook("211372"), { ...look, hairc: 0, bottom: 0 }); // (the hair and bottom colours: 0, as before them)
assert.deepEqual(L.decodeLook("zzzzzz"), { hair: 0, outfit: 0, hat: 0, skin: 0, colour: 0, build: 0, hairc: 0, bottom: 0 });
assert.equal(L.encodeLook({ hair: 99 }).length, 6);
assert.match(L.encodeLook({ hair: 99 }), /^[0-9a-f]{1,6}$/); // what the worker accepts (cleanLook)
// names: the same rule as the worker
const { cleanName } = await import("../../../../worker/presence.js");
for (const n of ["Lan", "Nguyễn Văn A", "a", "x".repeat(21), "<b>", "www.x", "Anh_12", " Mai  "]) assert.equal(L.nameOk(n), cleanName(n) !== null, n);

// paths and moving things are deterministic functions of time
const p = L.pathOf([9, 0, 0, 100, 0, 100, 50], 1);
assert.equal(p.len, 150);
assert.deepEqual(L.along(p, 50).slice(0, 2), [50, 0]);
assert.deepEqual(L.along(p, 125).slice(0, 2), [100, 25]);
assert.deepEqual(L.along(p, 999).slice(0, 2), [100, 50]);
const roads = [[0, -500, 0, 500, 0], [4, 0, -200, 0, 200], [6, 0, 0, 10, 10]];
const v1 = L.planVehicles(roads, 3, 1000), v2 = L.planVehicles(roads, 3, 1000);
assert.equal(v1.length, Math.floor(1000 / 45) + Math.floor(400 / 220));
assert.deepEqual(v1.map((v) => v.off), v2.map((v) => v.off));
assert.equal(L.planVehicles(roads, 3, 5).length, 5);
for (const v of v1) for (const t of [0, 10, 1e5]) {
  const [x, y] = L.vehicleAt(v, t);
  assert.ok(Math.abs(x) <= 504 && Math.abs(y) <= 204, `${x},${y}`);
}
assert.deepEqual(L.vehicleAt(v1[0], 42), L.vehicleAt(v1[0], 42));
// no jump at the turn-around (ping-pong)
const v = v1[0], a = L.vehicleAt(v, 100), b = L.vehicleAt(v, 100.05);
assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 8);
const cr = L.planCrowd(10, 20, 5, 14, 1);
for (const o of cr) { const [x, y] = L.walkerAt(o, 33); assert.ok(Math.hypot(x - 10, y - 20) <= 14 * 1.16); }

// the player
let m = L.step(0, 0, [0, 1], 0, 6, 1, 1500); near(m[0], 0); near(m[1], 6); near(m[2], 0); // yaw 0 = north
m = L.step(0, 0, [0, 1], Math.PI / 2, 6, 1, 1500); near(m[0], 6); near(m[1], 0); // yaw 90° = east
m = L.step(0, 0, [1, 0], 0, 6, 1, 1500); near(m[0], 6); // strafe right
m = L.step(1494, 0, [0, 1], Math.PI / 2, 6, 10, 1500); assert.equal(m[0], 1495); // stays inside
assert.equal(L.step(0, 0, [0, 0], 0, 6, 1, 1500), null);
// review fix: off the square (got off a vehicle out there) a step never pulls the player in (no teleport); outward is held
m = L.step(2300, -1800, [0, 1], 0, 1.4, 0.1, 1500); near(m[0], 2300); near(m[1], -1800 + 0.14);
m = L.step(2300, 0, [0, 1], Math.PI / 2, 1.4, 0.1, 1500); assert.equal(m[0], 2300, "no further out");
m = L.step(2300, 0, [0, 1], -Math.PI / 2, 1.4, 0.1, 1500); near(m[0], 2300 - 0.14);
// (that spot round-trips through the save: core/gamestate.test.mjs)
m = L.step(0, 0, [1, 1], 0, 6, 1, 1500); near(Math.hypot(m[0], m[1]), 6); // diagonal not faster
assert.equal(L.nearest([{ x: 0, y: 5 }, { x: 0, y: 2 }], 0, 0, 10).y, 2);
assert.equal(L.nearest([{ x: 0, y: 50 }], 0, 0, 10), null);
const ter = { n: 2, step_m: 100, z: [0, 10, 20, 30] };
near(L.heightAt(ter, 50, -50, -50), 0); near(L.heightAt(ter, 50, 0, 0), 15); near(L.heightAt(ter, 50, 50, 50), 30, 0.1);
assert.deepEqual(L.toMap({ map: { x: 100, y: 200, m_per_unit: 200 } }, 400, 200), [102, 199]); // map y grows south

// travel
assert.ok(L.hasFlight({ domestic: [{ a: "HAN", b: "SGN" }] }, "SGN", "HAN"));
assert.ok(!L.hasFlight({ domestic: [{ a: "HAN", b: "SGN" }] }, "DAD", "HAN"));
const cx = (c) => c * 10, cy = () => 0;
assert.deepEqual(L.railPath([[1, 2], [2, 3], [3, 4], [7, 8]], cx, cy, [9, 0], [41, 0]), [[10, 0], [20, 0], [30, 0], [40, 0]]);
assert.equal(L.railPath([[1, 2], [7, 8]], cx, cy, [10, 0], [80, 0]), null);
assert.equal(L.polyLen([[0, 0], [3, 4], [3, 10]]), 11);
assert.deepEqual(L.simplify([[0, 0], [10, 1], [20, -1], [30, 0]], 2), [[0, 0], [30, 0]]);
assert.deepEqual(L.simplify([[0, 0], [10, 9], [20, 0]], 2), [[0, 0], [10, 9], [20, 0]]);
near(L.gcKm({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }), 111.19, 0.01);
// the real data: the three airports have domestic routes between them, and the rail links Hà Nội to TP.HCM
const W = new URL("../../../data/", import.meta.url);
const air = JSON.parse(readFileSync(new URL("air_routes.json", W)));
assert.ok(L.hasFlight(air, "HAN", "SGN") && L.hasFlight(air, "HAN", "DAD") && L.hasFlight(air, "DAD", "SGN"));
const infra = JSON.parse(readFileSync(new URL("infrastructure.json", W)));
for (const id of Object.values(L.AIRPORT)) assert.ok(infra.airports.some((a) => a.id === id), id);

// geometry
const sq = [0, 0, 10, 0, 10, 10, 0, 10]; // counter-clockwise
near(L.ringArea(sq), 100); near(L.ringArea([...sq].reverse().flatMap((_, i, r) => (i % 2 ? [] : [r[i + 1], r[i]]))), -100);
const g = buildings([[200, 1, ...sq], [0, 0, 0, 0, 0, 10, 10, 10, 10, 0], [50, 1, 0, 0, 1, 1]], () => 0, { detail: false });
assert.equal(g.n, 2, "a 2-vertex footprint is dropped");
assert.equal(g.groups.reduce((s, x) => s + x.count, 0), g.index.length, "groups cover every index");
assert.ok(g.index.every((i) => i < g.position.length / 3));
assert.equal(g.uv.length / 2, g.position.length / 3);
const ys = []; for (let i = 1; i < g.position.length; i += 3) ys.push(g.position[i]);
assert.equal(Math.max(...ys), 20); // 200 dm (flat roof: a 10 m square 20 m tall is "mid")
const g0 = buildings([[0, 0, ...sq]], () => 0, { detail: false });
const ys0 = []; for (let i = 1; i < g0.position.length; i += 3) ys0.push(g0.position[i]);
assert.equal(Math.max(...ys0), L.DEFAULT_H); // no height known → the stated default
// flat roof triangles face up, wall triangles face out (both footprints, whatever their winding)
const P = g.position, I = g.index;
const vtx = (k) => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]];
const normal = (i) => {
  const [a, b, c] = [vtx(I[i]), vtx(I[i + 1]), vtx(I[i + 2])];
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
};
for (let i = 0; i < I.length; i += 3) {
  const n = normal(i), [a, b, c] = [vtx(I[i]), vtx(I[i + 1]), vtx(I[i + 2])];
  const mid = [(a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3];
  if (Math.abs(n[1]) > 1e-9 && Math.abs(n[0]) < 1e-9 && Math.abs(n[2]) < 1e-9) assert.ok(n[1] > 0, "roof up");
  else assert.ok(n[0] * (mid[0] - 5) + n[2] * (mid[1] + 5) > 0, "wall out"); // centre (5, -5) in three space
}
// styles from footprint and height (a drawing rule)
const tubeRow = [100, 1, 0, 0, 4, 0, 4, 15, 0, 15];
const box0 = L.obb(tubeRow.slice(2));
near(box0.L, 15); near(box0.W, 4);
assert.equal(L.styleOf(tubeRow, box0, 60), "tube");
assert.equal(L.styleOf([500, 1], { L: 30, W: 30 }, 900), "tower");
assert.equal(L.styleOf([0, 0], { L: 9, W: 9 }, 81), "plain");
// look: OSM tags correct the guessed style and roof (the sidecar's join key is the rounded vertex mean)
assert.equal(L.lookKey([0, 0, 0, 0, 3, 0, 3, 3]), "2,1");
const tg = L.lookTags({ tables: { type: ["", "apt", "industrial"], roof: ["", "flat", "gabled"], material: [""], roof_material: ["", "metal"] }, b: [[2, 1, 2, 2, 1990, 0, 1, "#abc"]] }).get("2,1");
assert.deepEqual(tg, { type: "industrial", roof: "gabled", year: 1990, material: "", roofMaterial: "metal", colour: "#abc", roofColour: "", min: 0 });
// a building part: its roof colour and its base (min_height, dm → m)
const tp = L.lookTags({ tables: { type: [""], roof: [""], material: [""], roof_material: [""] }, b: [[0, 0, 0, 0, 0, 0, 0, 0, 0, "#b23a2e", 95]] }).get("0,0");
assert.equal(tp.roofColour, "#b23a2e"); assert.equal(tp.min, 9.5);
// regional roof shares (catalog/infer.json roof): the cumulative pick and its fallback
assert.equal(G.pickRoof({ ngoi: 0.18, ton: 0.24 }, 10), "ngoi"); assert.equal(G.pickRoof({ ngoi: 0.18, ton: 0.24 }, 30), "ton");
assert.equal(G.pickRoof({ ngoi: 0.18, ton: 0.24 }, 50), "flat"); assert.equal(G.pickRoof(undefined, 5, "hip"), "hip");
assert.equal(L.lookStyle("house", tg, 8), "hall");
assert.equal(L.lookStyle("tube", { type: "apt" }, 18), "mid");
assert.equal(L.lookStyle("plain", { type: "apt" }, 18), "plain");
assert.equal(L.lookRoof(tg), "tonlow");
assert.equal(L.lookRoof({ roof: "hipped" }), "hip");
assert.equal(L.lookRoof({ roof: "dome" }), null);
assert.equal(L.lookRoof(undefined), null);
assert.equal(L.styleOf([90, 3], { L: 60, W: 40 }, 2400), "hall");
assert.equal(L.styleOf([200, 3], { L: 20, W: 15 }, 300), "mid");
const rot = L.obb([0, 0, 3, 3, 1, 5, -2, 2]); // a rotated rectangle, sides √18 and √8
near(rot.L, Math.sqrt(18), 1e-9); near(rot.W, Math.sqrt(8), 1e-9);
// a nhà ống front: the short wall facing the road gets the shop facade (group SHOP), the long ones are plain walls
const shop = buildings([tubeRow], () => 0, { roads: [[4, -20, -3, 20, -3]], detail: true });
assert.ok(shop.groups.some((x) => x.mat === MAT.SHOP && x.count === 6), "one shop front quad");
assert.ok(shop.groups.some((x) => x.mat === MAT.PLAIN));
const fy = []; const sg = shop.groups.find((x) => x.mat === MAT.SHOP);
for (let i = sg.start; i < sg.start + sg.count; i++) fy.push(-shop.position[shop.index[i] * 3 + 2]);
assert.ok(fy.every((y) => Math.abs(y) < 1e-6), "the front is the south wall (y = 0), next to the road at y = -3");
// G1.6 kit houses: the tube house is listed with its front (the south wall), outward yaw facing south (three +z), its
// front wall and roof vertices tagged with the footprint centre, side walls not; tanks carry the house centre
{
  assert.equal(shop.kit.length, 1);
  const o = shop.kit[0];
  near(o.x, 2, 1e-9); near(o.y, 7.5, 1e-9); near(o.ay, 0, 1e-9); near(o.by, 0, 1e-9); near(Math.hypot(o.bx - o.ax, 0), 4, 1e-9);
  near(Math.sin(o.yaw), 0, 1e-9); near(Math.cos(o.yaw), 1, 1e-9); // +z in three space = south
  assert.ok(["flat", "terrace", "ngoi", "ton"].includes(o.roof) && o.h === 10 && o.paint.length === 3 && o.awning.length === 3);
  const tagged = (i) => shop.kitc[i * 2] !== kitq(NO_KIT);
  const front = shop.groups.find((x) => x.mat === MAT.SHOP), side = shop.groups.find((x) => x.mat === MAT.PLAIN), roofG = shop.groups.filter((x) => x.mat === MAT.ROOF || x.mat === MAT.PITCH);
  for (let i = front.start; i < front.start + front.count; i++) assert.ok(tagged(shop.index[i]), "front tagged");
  for (let i = side.start; i < side.start + side.count; i++) assert.ok(!tagged(shop.index[i]), "side walls kept");
  assert.ok(roofG.length && roofG.every((gr) => { for (let i = gr.start; i < gr.start + gr.count; i++) if (!tagged(shop.index[i])) return false; return true; }), "roof and front details tagged");
  assert.equal(shop.tanks.length % 5, 0);
  for (let i = 0; i < shop.tanks.length; i += 5) assert.deepEqual([shop.tanks[i + 3], shop.tanks[i + 4]], [o.x, o.y]);
  const wide = buildings([[100, 1, 0, 0, 30, 0, 30, 20, 0, 20]], () => 0, { roads: [[4, -20, -3, 60, -3]] });
  assert.equal(wide.kit.length, 0, "not a narrow front: no kit house");
}
// G1.7 kit blocks: a mid-rise block lists only its road-facing wall (the south one, by the road at y = -3), tagged; a
// tower lists every wall; the colonial rule wins over "mid" where it holds; a nhà ống is never a block
{
  const mid = buildings([[200, 1, 0, 0, 30, 0, 30, 40, 0, 40]], () => 0, { roads: [[4, -20, -3, 60, -3]] });
  assert.equal(mid.blocks.length, 1); const o = mid.blocks[0];
  assert.equal(o.kind, "block"); assert.deepEqual(o.walls, [0, 0, 30, 0]); assert.equal(o.h, 20);
  let nTag = 0; for (let i = 0; i < mid.kitc.length; i += 2) if (mid.kitc[i] !== kitq(NO_KIT)) { nTag++; assert.deepEqual([mid.kitc[i], mid.kitc[i + 1]], [kitq(o.x), kitq(o.y)]); }
  assert.equal(nTag, 4, "the front wall's four corners tagged, nothing else");
  const tw = buildings([[600, 1, 0, 0, 30, 0, 30, 20, 0, 20]], () => 0, { roads: [] });
  assert.equal(tw.blocks[0].kind, "tower"); assert.equal(tw.blocks[0].walls.length, 16);
  const co = buildings([[200, 1, 0, 0, 30, 0, 30, 20, 0, 20]], () => 0, { roads: [[4, -20, -3, 60, -3]], colonial: () => true });
  assert.equal(co.blocks[0].kind, "colonial");
  assert.equal(shop.blocks.length, 0);
  assert.equal(buildings([[200, 1, 0, 0, 30, 0, 30, 20, 0, 20]], () => 0, { roads: [] }).blocks.length, 0, "no road: no block");
}
{ // G1.7: a 40 m street between two junctions drives on into the straightest street at each end (not the side street)
  const a = [3, -200, 0, 0, 0], b = [3, 0, 0, 40, 0], c = [3, 40, 0, 100, 0], side = [3, 40, 0, 40, 200], ends = L.roadEnds([a, b, c, side]);
  const e = L.extendRow(b, ends);
  assert.deepEqual([e[1], e[2], e.at(-2), e.at(-1)], [-200, 0, 100, 0]);
  assert.equal(L.extendRow(a, ends), a, "long enough: unchanged");
  const v = L.planVehicles([b], 1, 99, 0.22, ends);
  assert.ok(v.length >= 1 && v.every((o) => o.p.len === 300), "on the joined path");
  assert.equal(v.length, L.planVehicles([b], 1, 99, 0.22).length, "count from the street's own length");
}
assert.ok(L.planVehicles([[3, 0, 0, 100, 0]], 1, 99, 0.22).length >= 4 && L.planVehicles([[3, 0, 0, 100, 0]], 1, 99).length === 0, "local spacing × 0.22");
const dist = roadIndex([[4, 0, 0, 100, 0]]);
near(dist(50, 7), 7); near(dist(-3, 4), 5);
// old fabric: a cell full of small low houses (or a data zone) is "old"
const small = []; for (let i = 0; i < 14; i++) small.push([60, 1, i * 4, 0, i * 4 + 3, 0, i * 4 + 3, 8, i * 4, 8]);
assert.ok(oldFabric(small)(2, 2)); assert.ok(!oldFabric(small)(500, 500));
assert.ok(oldFabric([], [{ kind: "old_quarter", ring: [0, 0, 10, 0, 10, 10, 0, 10] }])(5, 5));

// G1: collision and camera rays against the footprints
const B = L.blocker([[100, 1, ...sq], [0, 0, 30, 0, 40, 0, 40, 10, 30, 10]], 100);
{ // a wall that stands on an edge of the grid's cells is met from both sides (the camera stood 5 cm from one at Hoàn Kiếm)
  const W = L.blocker([[126, 1, 20, 0, 40, 0, 40, 30, 20, 30]], 100); assert.ok(W.ray(19.3, 10, 1.4, 19.95, 14.3, 2.9, 0.05, 0.3, 0.7) < 1); assert.ok(W.ray(40.7, 10, 1.4, 40.05, 14.3, 2.9, 0.05, 0.3, 0.7) < 1); assert.equal(W.ray(18, 10, 1.4, 18, 14, 2.9, 0.05, 0.3, 0.7), 1);
}
assert.ok(B.hit(5, 5) && !B.hit(20, 5) && B.hit(10.3, 5, 0.4) && !B.hit(10.5, 5, 0.4));
near(B.ray(20, 5, 2, -10, 5, 2), 10 / 30, 0.05); // enters the 10 m square at x = 10
assert.equal(B.ray(20, 5, 12, -10, 5, 12), 1, "over the roof (10 m)");
assert.equal(B.ray(35, 5, 6, 35, 5, 6), 0, "inside the default-height block (7 m)");
assert.ok(B.ray(10.3, 5, 1.5, 9.5, 5, 11.5) < 1, "a steep arm (0.8 m across, 10 m up) through the wall under the roof");
assert.equal(B.ray(10.2, -3, 2, 10.2, 13, 2), 1, "past the wall, 0.2 m off");
assert.ok(B.ray(10.2, -3, 2, 10.2, 13, 2, 0.25, 0.3) < 1, "…not for one 0.3 m round");
assert.deepEqual(L.slide(12, 5, 9, 5, B.hit), [12, 5]); // straight into the wall: stays
assert.deepEqual(L.slide(10.27, 5, 10.35, 5, B.hit), [10.35, 5]); assert.deepEqual(L.slide(10.27, 5, 10.27, 5.1, B.hit), [10.27, 5.1]); { const q = L.slide(10.27, 5, 10.1, 5, B.hit); assert(q[0] >= 10.2 && Math.abs(q[1] - 5) < 0.1, `${q}`); } // shoved nearer to the wall than one walks: away from it and along it, never closer
assert.deepEqual(L.slide(12, 5, 10.2, 7, B.hit, 0.4), [12, 7]); // slides along it (y only)
// (round a post, whatever the heading and wherever it is met; straight at a wall, square or askew, one stays, no trembling)
for (let h = 0; h < 6.28; h += 0.3927 / 4) for (const off of [-0.37, -0.2, 0, 0.2, 0.37]) {
  const c = Math.cos(h), s = Math.sin(h), post = (x, y, r) => Math.hypot(x, y) < 0.12 + r, wall = (x, y, r) => x * c + y * s > -r;
  let p = [-2 * c - off * s, -2 * s + off * c], n = 0; while (p[0] * c + p[1] * s < 2 && n++ < 60) p = L.slide(...p, p[0] + 0.1 * c, p[1] + 0.1 * s, post);
  assert(n < 60, `a post at heading ${h.toFixed(2)}, ${off} m off`);
  let q = [-2 * c, -2 * s]; for (let i = 0; i < 60; i++) q = L.slide(...q, q[0] + 0.1 * c, q[1] + 0.1 * s, wall); assert(Math.abs(q[1] * c - q[0] * s) < 0.35, `a wall straight ahead at ${h.toFixed(2)}: ${Math.abs(q[1] * c - q[0] * s)}`);
}
const fs = L.freeSpot(5, 5, B.hit);
assert.ok(!B.hit(fs[0], fs[1], 0.5));
// G1: where a session starts, and the link key
const MAN = JSON.parse(readFileSync(new URL("../../../data/game/manifest.json", import.meta.url)));
const cities = MAN.cities;
assert.equal(L.startCity({ link: "dn", save: { char: null }, cities }), null, "a link never moves the player (no teleport)");
assert.equal(L.startCity({ link: "dn", save: { char: { home: "HCM" }, city: "hn" }, cities }), "hn", "a link: the player's own scene");
assert.equal(L.startCity({ link: null, save: { char: null, city: "hn" }, cities }), null, "a first visit never guesses a city");
assert.equal(L.startCity({ save: { char: null, city: "hn", pos: { city: "hn", x: 1, y: 2, yaw: 0 } }, cities }), "hn", "no character, but they came down by the zoom and stood there: back to it");
assert.equal(L.startCity({ link: null, save: { char: { home: "HCM" }, city: null }, cities }), "hcm", "the home city");
{ // the place kept every 30 s: only where one can come back to
  const at = (o = {}) => L.worthKeeping({ save: { pos: { city: "hn", x: 0, y: 0 } }, cityId: "hn", world: { water: () => null }, px: 9, py: 0, livingData: { vitals: { state: "ok" } }, ...o });
  assert.ok(at()); assert.ok(at({ save: { pos: null } })); assert.ok(at({ live: { car: {} }, air: true }), "riding");
  for (const o of [{ px: 4 }, { air: true }, { feetZ: 6 }, { flying: true }, { flight: {} }, { world: null }, { world: { water: () => 0 } }, { livingData: { vitals: { state: "getup" } } }, { livingData: { playerRagdoll: {}, vitals: { state: "ok" } } }, { phys: { returns: { heaps: new Set([1]) } } }]) assert.ok(!at(o), JSON.stringify(o));
}
assert.equal(L.startCity({ link: null, save: { char: { home: "NAN" }, city: null }, cities }), "vinh", "any province: its centre");
assert.equal(L.startCity({ link: null, save: { char: { home: "HCM" }, city: "dn" }, cities }), "dn", "the last city played");
assert.equal(L.startCity({ start: "dn", save: { char: { home: "HCM" }, city: null }, cities }), "dn", "a button of the atlas: its scene while no place is kept");
assert.equal(L.startCity({ start: "dn", save: { char: { home: "HCM" }, city: "hn" }, cities }), "hn", "a kept place wins");
assert.equal(L.startCity({ link: "nowhere", save: { char: { home: "XX" }, city: "gone" }, cities }), null, "unknown everything: ask");
// every one of the 34 provinces has exactly one centre scene
const states = JSON.parse(readFileSync(new URL("../../../data/states.json", import.meta.url)));
for (const st of states) assert.equal(cities.filter((c) => c.kind === "centre" && c.state_abbr === st.abbr).length, 1, st.abbr);
assert.equal(L.hashCity("#at=1,2,3&game=hn"), "hn"); assert.equal(L.hashCity("#game=buon-ma-thuot"), "buon-ma-thuot");
assert.equal(L.hashCity("#game=<x>"), null); assert.equal(L.hashCity(""), null);
// travel legs from a scene: the other end, the path turned to start here, rail first
const legs = [{ mode: "air", a: "hn", b: "hcm", km: 1140, path: [1, 1, 9, 9] }, { mode: "rail", a: "vinh", b: "hn", km: 290, path: [5, 5, 1, 1] }, { mode: "ferry", a: "hn", b: "island-port", km: 3, path: [0, 0, 1, 1] }];
const lf = L.legsFrom(legs, "hn", cities);
assert.deepEqual(lf.map((o) => o.to), ["vinh", "hcm"]);
assert.deepEqual(lf[0].path, [[1, 1], [5, 5]]);
const tr = JSON.parse(readFileSync(new URL("../../../data/game/travel.json", import.meta.url)));
assert.ok(L.legsFrom(tr.legs, "hn", cities).some((o) => o.to === "hcm" && o.leg.mode === "air"));
assert.ok(L.legsFrom(tr.legs, "hcm", cities).length >= 2);
assert.deepEqual(L.toLocal({ map: { x: 100, y: 200, m_per_unit: 200 } }, 102, 199), [400, 200]);
assert.equal(L.withGame("#lens=pop&at=1,2,0", "dn"), "#lens=pop&at=1,2,0&game=dn");
assert.equal(L.withGame("#lens=pop&game=dn", null), "#lens=pop");
assert.equal(L.withGame("#game=dn", null), "");

const pg = polygons([sq], "#3f8ea6", 0.1);
assert.equal(pg.index.length, 6);
{ // a pavement's sides (style.sides): 2 faces a segment, d m down from its lift, none on a bridge; its normal looks outward
  const sty = (br) => () => ({ w: 4, c: "#ffffff", lift: 0.1, bridgeLift: br && (() => 1), sides: { w: 6, lift: 0.14, d: 0.5, c: "#888888" } });
  const g = ribbons([[1, 0, 0, 10, 0]], sty(false)), p = g.position, ix = g.index;
  assert.equal(ix.length, 18); assert.equal(ribbons([[1, 0, 0, 10, 0]], sty(true)).index.length, 6);
  for (let f = 6; f < 18; f += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [...p.slice(ix[f + k] * 3, ix[f + k] * 3 + 3)]);
    const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    assert.ok(nz * a[2] > 0 && Math.abs(Math.abs(a[2]) - 3) < 1e-6, "outward, on the band's edge");
    assert.ok(Math.min(a[1], b[1], c[1]) > -0.361 && Math.max(a[1], b[1], c[1]) < 0.141);
  }
}
{ // a country road across a hillside: its low side goes down an earth bank to the ground, drawn as it is walked on; a cliff beside it stays a wall
  const { surfaceOf, PAVE, widthOf, sideOf, BANK_S } = await import("../../core/space.js");
  const row = Object.assign([3, 0, 0, 40, 0], { soft: 1 }), W = widthOf(row), hw = (W + sideOf(row)) / 2;
  for (const [name, hill, out] of [["hill", (x, y) => 0.42 * y, 1], ["cliff", (x, y) => (y < -hw + 0.1 ? -30 : 0), 0]]) {
    const S = { w: 2 * hw, lift: PAVE.verge, d: 0.5, c: "#998866", low: "#668844" }, p = ribbons([row], () => ({ w: 2 * hw, c: "#998866", lift: PAVE.verge, sides: S }), hill).position, walk = surfaceOf([row], hill, { bank: hill });
    let reach = 0; for (let i = 0; i < p.length; i += 3) reach = Math.max(reach, p[i + 2] - hw);
    assert.equal(reach > 0.4, !!out, `${name}: the drawn bank reaches ${reach.toFixed(2)} m out`);
    for (let q = 0.1; q < reach; q += 0.2) assert.ok(Math.abs(walk(20, -hw - q) - Math.max(hill(20, -hw - q), walk(20, -hw + 1e-6) - q * BANK_S[0])) < 0.02, `${name}: walked ${q.toFixed(1)} m out`);
    assert.ok(Math.abs(walk(20, -hw - reach - 0.3) - hill(20, -hw - reach - 0.3)) < 1e-6, `${name}: past it the ground`);
  }
}
const rb = ribbons([[1, 0, 0, 100, 0], [9, 0, 0, 1, 1]], (c) => (c === 1 ? { w: 10, c: "#555555", lift: 0.2 } : null));
assert.equal(rb.index.length, 6);
assert.ok(inside(sq, 5, 5) && !inside(sq, 15, 5));
const pts = scatter([sq], 10, 100, L.rng(1));
assert.equal(pts.length, 10);
assert.ok(pts.every(([x, y]) => inside(sq, x, y)));
const far = [0, 0, 100, 0, 100, 100, 0, 100].map((v) => v + 500); // over the cap: both parks get their share
const two = scatter([sq, far], 10, 300, L.rng(1));
assert.ok(two.filter(([x]) => x > 400).length > 250 && two.length <= 300);

// G1.5 baked AO: a wall facing a tall neighbour across a lane is darker than one facing open ground; zebra crossings
const HG = heightGrid([[300, 1, 0, 0, 10, 0, 10, 10, 0, 10], [300, 1, 14, 0, 24, 0, 24, 10, 14, 10]], 100);
near(HG.at(5, 5), 30); assert.equal(HG.at(-50, 5), 0);
const shut = aoAt(HG, 10, 5, 0.5, 1, 0), open = aoAt(HG, 0, 5, 0.5, -1, 0), top = aoAt(HG, 10, 5, 29.5, 1, 0);
assert.ok(shut > 0.5 && open === 0 && top < 0.1, `${shut} ${open} ${top}`);
(await import("../../core/markings.js")).useMarks(JSON.parse((await import("node:fs")).readFileSync(new URL("../../../data/signs/markings.json", import.meta.url), "utf8")));
const zb = zebras([[2, -100, 0, 0, 0], [2, 0, 0, 100, 0], [4, 0, 0, 0, 80]], () => 10);
assert.ok(zb.index.length > 0 && zb.index.length % 6 === 0, "crossings at the junction");
assert.equal(zebras([[2, -100, 0, 0, 0]], () => 10).index.length, 0, "no junction, no crossing");
{ // on a road that bends (a crest of 8 cm over 3 m) no part of a stripe lies under it, halfway along each piece too; on a flat one a stripe is one piece
  const { zebraBands } = await import("./geom.js"), z = [{ x: 0, y: 0, ux: 1, uy: 0, w: 9.75, cls: 3, d: 4, stops: [] }], crest = (x) => 0.08 * Math.max(0, 1 - Math.abs(x) / 1.5), flat = zebraBands(z), b = zebraBands(z, crest), P = b.position, I = b.index;
  assert.ok(I.length > flat.index.length * 5, "laid in pieces"); let low = 1;
  for (let i = 0; i < I.length; i += 3) { const [q, r, s] = [I[i], I[i + 1], I[i + 2]].map((k) => k * 3); for (const [u, v] of [[q, r], [r, s], [s, q]]) low = Math.min(low, (P[u + 1] + P[v + 1]) / 2 - crest((P[u] + P[v]) / 2)); }
  assert.ok(low > 0, `a stripe lies ${(-low * 100).toFixed(1)} cm under the road`);
  const dip = (x) => -crest(x), over = (q, g) => { const P = q.position; let m = 1; for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i]) < 1) m = Math.min(m, P[i + 1] - g(P[i])); return m; }, up = over(zebraBands(z, dip), dip) - over(b, crest);
  assert.ok(up > 0.019 && up < 0.021, `in a dip the pieces lie 2 cm higher, not ${(up * 100).toFixed(1)}`);
}
const dbl = buildings([tubeRow], () => 0, { roads: [[4, -20, -3, 20, -3]], detail: true, grid: HG });
assert.equal(dbl.index.length % 3, 0);

// the shipped city files load into geometry within budget
for (const id of L.CITIES) {
  const C = JSON.parse(readFileSync(new URL(`game/${id}.json`, W)));
  assert.equal(L.homeCity(cities, C.state_abbr), id, `${id}: the centre scene of its province`);
  const t0 = performance.now(), b = buildings(C.buildings, () => 0, { roads: C.roads });
  const ms = performance.now() - t0;
  assert.ok(b.n > 1000, `${id}: ${b.n} buildings`);
  assert.ok(ms < 3000, `${id}: buildings in ${ms} ms`);
  assert.ok(C.map.m_per_unit > 0 && C.state_abbr && C.half_m > 0);
  const t1 = performance.now(), blk = L.blocker(C.buildings, C.half_m), st = L.startAt(C), free = L.freeSpot(st[0], st[1], blk.hit);
  assert.ok(!blk.hit(free[0], free[1], 0.5), `${id}: a free start`);
  console.log(`${id}: ${b.n} buildings ${JSON.stringify(b.styles)}, ${b.position.length / 3} vertices, ${Math.round(ms)} ms; blocker ${Math.round(performance.now() - t1)} ms; vehicles ${L.planVehicles(C.roads, 11, 420).length}`);
}
// far tiles: one oriented box per building, flat roofs, no details/kit/tanks; far fewer triangles
{
  const C = JSON.parse(readFileSync(new URL("../../../data/game/hn.json", import.meta.url))), rows = C.buildings.slice(0, 2000);
  const near = buildings(rows, () => 0, {}), far = buildings(rows, () => 0, { far: true, detail: false, blocks: false });
  assert.equal(far.n, near.n); assert.equal(far.kit.length, 0); assert.equal(far.tanks.length, 0);
  assert.ok(!far.groups.some((g) => g.mat === MAT.DETAIL || g.mat === MAT.PITCH), "far: no details, flat roofs");
  assert.ok(far.index.length <= near.index.length * 0.55, `far ${far.index.length / 3} vs near ${near.index.length / 3} triangles`);
  // withFar: the same far boxes from the near pass (world.js builds both in one), and the near mesh unchanged
  const grid = heightGrid(rows, 2000), ground = (x, y) => 0.01 * x;
  const both = buildings(rows, ground, { grid, withFar: true }), f2 = buildings(rows, ground, { grid, far: true, detail: false, blocks: false });
  for (const k of ["position", "color", "uv", "kitc", "index"]) assert.deepEqual(both.far[k], f2[k], `withFar ${k}`);
  assert.deepEqual(both.far.groups, f2.groups);
  assert.deepEqual(both.position, buildings(rows, ground, { grid }).position, "withFar: the near mesh as without it");
}
// ribbons and surfaceOf agree on sloped segmented terrain and the pavement stands above the carriageway, never over it
{
  const { surfaceOf, KERB_M, PAVE, SIDEWALK } = await import("../../core/space.js");
  const rows = [[3, 0, 0, 10, 0, 20, 0, 30, 0]];
  const sl = (x, y) => 0.08 * x + 0.04 * y;
  const gWalk = ribbons(rows, (c) => ({ w: 8 + SIDEWALK(c), in: 8 + 2 * KERB_M, c: "#cccccc", lift: PAVE.walk }), sl), gKerb = ribbons(rows, (c) => ({ w: 8 + 2 * KERB_M, in: 8, liftIn: PAVE.road(c), c: "#cccccc", lift: PAVE.walk }), sl);
  const gRoad = ribbons(rows, (c) => ({ w: 8, c: "#555555", lift: PAVE.road(c) }), sl);
  const top = G.topOf([gWalk, gKerb, gRoad]), topW = G.topOf([gWalk]), topR = G.topOf([gRoad]);
  const surf = surfaceOf(rows, sl, { drawn: (c) => c <= 5 });
  for (let x = 2; x <= 28; x += 2) {
    assert.equal(topW(x, 0), -Infinity); for (let y = -6.2; y <= 6.2; y += 0.05) near(surf(x, y), top(x, y), 1e-3); // (no pavement under or over the road; the foot on road, kerb and pavement alike)
    near(surf(x, 5.5), topW(x, 5.5), 1e-5);
    near(surf(x, 0), topR(x, 0), 1e-5);
  }
}
// a house without a typical front (heritage, temples, state buildings: world/typical.js): a plain block of its true outline and height, near and far alike, nothing invented on it
{
  const L = [100, 1, 0, 0, 12, 0, 12, 5, 5, 5, 5, 14, 0, 14], b = buildings0([L, [60, 5, 20, 0, 20, 8, 24, 8, 24, 0]], () => 2, { roads: [[4, -20, -3, 40, -3]], withFar: true, fronts: false }), P = b.position;
  assert.deepEqual([b.n, b.kit.length, b.blocks.length, b.tanks.length], [2, 0, 0, 0]);
  assert.ok([b, b.far].every((q) => q.groups.every((g) => g.mat === MAT.PITCH || g.mat === MAT.PLAIN)), "bare walls and a roof");
  const spot = b.uv.filter((_, i) => i % 2 && b.uv[i] * 8 < 7), foot = b.uv.filter((v, i) => i % 2 && v * 8 >= 7);
  assert.ok(spot.every((v) => v >= BARE[1] - 1e-7 && v <= BARE[1] + BLOCK_UV || !v) && b.far.uv.every((v, i) => v >= BARE[i % 2] - 1e-7 && v <= BARE[i % 2] + BLOCK_UV || !v || v === 3000) && !foot.length, "one spot of the picture, no windows, no hatched line at the foot");
  const plate = (q) => { const o = []; for (let i = 0; i < q.color.length / 3; i++) if (Math.abs(q.color[i * 3] - 0.12) < 1e-3 && Math.abs(q.color[i * 3 + 2] - 0.11) < 1e-3) o.push([q.position[i * 3], q.position[i * 3 + 1], -q.position[i * 3 + 2]]); return o; }; // (its three strokes, four corners each)
  assert.deepEqual([plate(b).length, plate(b.far).length], [24, 0], "the mark not measured yet: one plate a block, near by");
  assert.ok(plate(b).every(([, h, y]) => Math.abs(y + 0.018) < 1e-4 && h > 2.4 && h < 2.6), "on the wall that looks at the road, not on the longest one");
  { const tall = [300, 5, -40, -6, 50, -6, 50, -16, -40, -16], q = plate(buildings0([L], () => 2, { fronts: false, roads: [[4, -20, -3, 40, -3]], grid: heightGrid([L, tall], 60) })); assert.ok(q.length === 12 && q.every(([, , y]) => Math.abs(y + 0.018) < 1e-4), "in a narrow street with a tall house opposite too"); }
  const ys = [], up = (i) => P[i * 3 + 1]; for (let i = 0; i < P.length / 3; i++) ys.push(up(i));
  assert.ok(Math.abs(Math.min(...ys) - 1.65) < 1e-6, "its foot goes under the open land, 0.3 m lower than the pavement"); assert.equal(Math.max(...ys), 12);
  { const g = (x) => 2 + 0.1 * x, q = plate(buildings0([L], g, { slopedGround: true, fronts: false })); assert.ok(q.length === 12 && q.every(([x, h]) => h - g(x) > 0.2 && h - g(x) < 1.8), "on a slope: over the ground"); }
  let roof = 0; for (let t = 0; t < b.index.length; t += 3) { const [i, j, k] = [b.index[t], b.index[t + 1], b.index[t + 2]]; if ([i, j, k].every((q) => up(q) === 12)) { const a = ((P[j * 3] - P[i * 3]) * -(P[k * 3 + 2] - P[i * 3 + 2]) + (P[j * 3 + 2] - P[i * 3 + 2]) * (P[k * 3] - P[i * 3])) / 2; assert.ok(a > 0, "the roof looks up"); roof += a; } }
  assert.ok(Math.abs(roof - 105) < 0.01, `the whole L, not its box: ${roof}`);
}
{ // a drawn road in two pieces that join 0.49 m inside the square's edge has one end there, not two
  const a = [4, 0, 900, 0, 999.51], b = [4, 0, 999.51, 0, 1000], c = [4, -400, 5, -999.6, 5]; // (c stops short of the edge: still its road's end)
  assert.deepEqual(L.edgeEnds([a, b, c], 1000).map(([r, i]) => [r[i], r[i + 1]]), [[0, 1000], [-999.6, 5]]);
  assert.equal(L.edgeEnds([[4, 0, 500, 0, 999.7, 1, 1000], [4, 0, 999.7, 90, 500]], 1000).length, 1); // (it branches off the other one there: Hai Duong)
}
{ // the foot on the drawn layers: the height of the highest triangle there (every one asked), whether copied (topOf) or not, the old answer beside them, under a deck, under a cap and till they are made
  const bufs = [G.ribbons([[4, -50, -20, 0, 0, 40, 30], [4, -30, 40, 30, -40]], () => ({ w: 8, c: "#000000", lift: 0.14 }), (x, y) => x * 0.05 + y * 0.02)];
  const b = G.footTop(bufs), c = G.topOf(bufs), a = (x, y) => { let z = -Infinity; for (const { position: P, index: I } of bufs) for (let t = 0; t < I.length; t += 3) {
    const [p, q, r] = [0, 1, 2].map((k) => [P[3 * I[t + k]], -P[3 * I[t + k] + 2], P[3 * I[t + k] + 1]]), D = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]); if (Math.abs(D) < 1e-12) continue;
    const u = ((x - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (y - p[1])) / D, v = ((q[0] - p[0]) * (y - p[1]) - (x - p[0]) * (q[1] - p[1])) / D; if (u > -1e-9 && v > -1e-9 && u + v < 1 + 1e-9) z = Math.max(z, p[2] + u * (q[2] - p[2]) + v * (r[2] - p[2])); } return z; };
  let on = 0; for (let x = -55; x <= 45; x += 0.7) for (let y = -45; y <= 45; y += 0.7) { assert.equal(b(x, y) > -Infinity, a(x, y) > -Infinity); assert.equal(c(x, y), b(x, y)); if (b(x, y) > -Infinity) { near(b(x, y), a(x, y), 1e-4); on++; } }
  assert.ok(on > 1000); { const z = c(0, 0); bufs[0].position.fill(0); assert.equal(c(0, 0), z); } // (topOf's own copy: whoever gave the arrays may change them)
  let made = null; const f = G.footDrawn(() => -7, () => made, () => -9, (x) => (x > 10 ? 3 : 0));
  assert.equal(f(0, 0), -7); made = c; near(f(0, 0), c(0, 0)); assert.equal(f(0, 0, 5), -7); assert.equal(f(9.5, 6), -7); assert.equal(f(-55, 45), -7);
}
console.log("game tests ok");
