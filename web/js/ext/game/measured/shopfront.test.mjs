// node web/js/ext/game/measured/shopfront.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Group, Mesh, MeshBasicMaterial } from "../../../vendor/three/three.module.js";
import { Mesh3 } from "./mesh.js";
import { Face } from "./fronts.js";
import { chipAt, createShopfronts, slats } from "./shopfront.js";

const J0 = JSON.parse(readFileSync(new URL("../../../../data/game/physics.json", import.meta.url))).materials, MAT = Object.fromEntries(Object.entries(J0).map(([k, o]) => [k, Object.fromEntries(Object.entries(o).map(([n, v]) => [n, v?.v ?? v]))]));
const f = new Face([10, 20, 5], [1, 0], [0, -1]), h = { u0: 1, u1: 4, y0: 0, y1: 2.6, r: 0.1 }, root = new Group(), st = { root, T: null }, mat = new MeshBasicMaterial();
const put = (_, m, name) => { const x = new Mesh(m.build(0, null), mat); x.name = name; root.add(x); return x; };
const clear = new Mesh3(), stone = new Mesh3(), panes = [0, 1].map((i) => ({ id: `a/shop0/pane${i}`, u0: 1 + 1.5 * i, u1: 2.5 + 1.5 * i, y0: 0.28, y1: 2.6 }));
clear.tag("a"); f.rect(clear, 0, 1, 0, 1, 0, [1, 1, 1]); for (const P of panes) { clear.tag(P.id); f.rect(clear, P.u0, P.u1, 0, 2.6, -0.1, [1, 1, 1]); } clear.tag("a");
stone.tag("shut0"); slats(f, stone, h, -0.07, [0.4, 0.4, 0.4]); stone.tag("street"); const grime = new Mesh3(); grime.tag("shut0"); f.rect(grime, 1.4, 2.2, 0.9, 1.6, -0.03, [1, 1, 1], 0, [0, 0, 1, 1]); f.rect(stone, 0, 1, 0, 1, 0, [1, 1, 1]);
const glass = put(st, clear, "panes"), sheet = put(st, stone, "shutters"), dirt = put(st, grime, "street-grime"), row = { f, h, id: "a/shop0", panes, shut: null, paint: [0.4, 0.4, 0.4] }, shops = createShopfronts({ add: put, glass: mat, scene: root });
shops.add(st, [row], [glass]); shops.living(st, [sheet, dirt]);
const was = [glass, sheet, dirt].map((m) => [...m.geometry.index.array]), same = () => [glass, sheet, dirt].forEach((m, i) => assert.deepEqual([...m.geometry.index.array], was[i])), W = { surface: () => 4.8 };
const blow = (J, u = 1.75, o = {}, w = W) => shops.strike({ p: [10 + u, 19, 6.2], dir: [0, 1, 0], J, r: 2, ...o }, MAT, w), run = (s, ...a) => { for (let t = 0; t < s; t += 1 / 30) shops.step(1 / 30, ...a); };

assert.equal(blow(1).state, "stands"); assert.equal(shops.broken.size, 0); // a knock on the pane
assert.equal(blow(3000, 1.75, { r: 0.5 }), null); assert.equal(blow(3000, 1.75, { dir: [0, -1, 0], p: [11.75, 21, 6.2] }), null); assert.equal(blow(3000, 7), null); // out of reach, from inside, beside it
assert.equal(blow(3000, 1.75, {}, { ...W, kept: () => true }), null); assert.equal(shops.broken.size, 0);
const hit = blow(3000); assert.equal(hit.kind, "glass"); assert.equal(hit.state, "broken"); assert.ok(shops.busy(st)); assert.equal(shops.broken.size, 1); // one pane, not its neighbour
assert.notDeepEqual([...glass.geometry.index.array], was[0]); assert.equal(blow(3000), null); // (through the empty frame)
{ const B = [...shops.broken][0], floor = B.floor; for (let k = 0; k < 1100; k++) { const a = chipAt(B.P, k, 0, floor), b = chipAt(B.P, k, 3, floor); assert.ok(a[0] >= 1 && a[0] <= 2.5 && a[1] <= 2.61 && Math.abs(a[2] + 0.1) < 1e-9); assert.ok(b[1] <= 0.02 && b[1] >= floor(b[0], b[2]) && !b[3] && Math.hypot(b[0] - a[0], b[2] - a[2]) < 1.2, `${b}`); } } // each lies on the shop's floor or the footpath, none under it, none far off
run(20, 6, false); assert.ok(shops.busy(st)); // while blows still fall nothing goes back
run(10, 6, true); assert.ok(!shops.busy(st)); same();

assert.equal(shops.strike({ p: [12.5, 18.5, 5.7], dir: [0, 1, 0], J: 1200 * 25, r: 3, share: 0.15, wide: 0.8 }, MAT, W).state, "broken"); assert.equal(shops.broken.size, 2); run(20); same(); // a car at 25 km/h takes both

row.shut = "shut0"; assert.equal(blow(5).state, "stands"); const deep = () => { let d = 0; const p = root.getObjectByName("street-dented").geometry.attributes.position; for (let i = 0; i < p.count; i++) d = Math.max(d, -p.getZ(i) - 20.07); return d; }; // (it lies along y = 20.1 there)
const s1 = blow(2000); assert.equal(s1.kind, "shutter"); assert.equal(s1.state, "dented"); const d1 = deep(); assert.ok(d1 > 0.1 && d1 < 0.35, `${d1}`); { const p = root.getObjectByName("street-dented-grime").geometry.attributes.position, z = [...Array(p.count).keys()].map((i) => -p.getZ(i) - 20.03); assert.ok(Math.max(...z) > 0.08 && Math.max(...z) < d1 + 0.01 && Math.min(...z) >= -1e-5, `${Math.max(...z)}`); } // (the paint on it bends with it) assert.notDeepEqual([...glass.geometry.index.array], was[0]); // (the panes close behind it go too)
run(4); assert.ok(Math.abs(deep() - d1) < 1e-6); blow(2000); assert.ok(deep() > d1); assert.equal(shops.broken.size, 1); run(20); same(); assert.equal(root.getObjectByName("street-dented"), undefined); // it stays bent, deeper with the next blow, and is itself again
{ // a hard blow parts the slats: along the middle of the blow there is a gap one sees through, a light one leaves none; and some ends are out of the guide
  const gap = (u) => { const p = root.getObjectByName("street-dented").geometry.attributes.position, Y = []; for (let i = 0; i < p.count; i += 4) { const U = [0, 1, 2, 3].map((k) => p.getX(i + k) - 10); if (Math.min(...U) <= u && Math.max(...U) >= u) { const V = [0, 1, 2, 3].map((k) => p.getY(i + k) - 5); Y.push([Math.min(...V), Math.max(...V)]); } } Y.sort((a, b) => a[0] - b[0]); let top = 0, most = 0; for (const [a, b] of Y) { most = Math.max(most, a - top); top = Math.max(top, b); } return most; };
  blow(800); assert.ok(gap(1.75) < 0.01); run(20); blow(3000); assert.ok(gap(1.75) > 0.1 && gap(1.75) < 0.3, `${gap(1.75)}`); assert.ok(gap(3.6) < 0.02);
  const p = root.getObjectByName("street-dented").geometry.attributes.position; let out = 0; for (let i = 0; i < p.count; i++) out = Math.max(out, p.getZ(i) + 19.95); assert.ok(out < 0.3); run(20); same(); }
row.shut = false; assert.equal(blow(9000), null); // leaves of wood
{ // through the empty frame and into the shop: what fits, and nothing where a pane, the plinth's height, the bar or the furniture is
  row.shut = null; const at = (u, d, r = 0.3, z = 0, ...a) => shops.open(() => 5, 10 + u, 20 - d, r, z, ...a), near = (a, b) => assert.ok(a && Math.abs(a.floor - b) < 1e-9, JSON.stringify(a?.floor));
  row.room = { back: -4, n: 30, top: new Uint8Array(30 * 39) }; for (let i = 0; i < 10; i++) row.room.top[20 * 30 + i] = 9; // a counter 0.9 m high along the left, 2 m in
  assert.equal(at(1.75, -1), null); assert.equal(shops.gap(11.75, 21), null); // whole: nothing is open
  blow(3000); assert.equal(shops.ways.length, 1); near(at(1.75, 0), 0.28); near(at(1.75, -0.1), 0.28); near(at(1.75, -1), 0); near(at(3.6, -3), 0); // over the plinth in, and about the whole shop
  for (const [u, d, ...a] of [[1.2, 0], [3.2, 0], [1.75, -3.9], [3.9, -1], [1.75, -2.1], [1.75, 0, 0.8]]) assert.equal(at(u, d, ...a), null, `${u} ${d} ${a}`); // the frame's edge, the pane beside, the back, the side, the counter, too broad
  assert.ok(at(1.75, -2.1, 0.1, 1.2, 0.3, true)); assert.equal(at(1.75, -2.1, 0.1, 0.5, 0.3, true), null); assert.equal(at(1.75, 0, 0.1, 2.2, 0.3), null); assert.ok(at(1.75, 0, 0.05, 1, 0.3)); // the view over the counter; under the bar
  assert.deepEqual(shops.gap(11.75, 20.1), [-Infinity, 7.6]); assert.deepEqual(shops.gap(13.8, 21), [-Infinity, 7.6]); assert.equal(shops.gap(13.2, 20.1), null);
  const L = shops.boxes(shops.ways[0]); assert.equal(L.length, 7); near({ floor: shops.floor(11.75, 21) }, 5 + row.h.y0); assert.equal(shops.floor(11.75, 19.9), null); assert.ok(L.some(([s, m]) => Math.abs(s[1] * 2 - 0.9) < 1e-6 && Math.abs(m[2] + 2.17) < 0.01));
  run(20, 6, true, () => true); assert.ok(shops.busy(st)); run(20); assert.ok(!shops.busy(st)); assert.equal(shops.ways.length, 0); assert.equal(at(1.75, -1), null); same(); } // who is in there keeps it open
row.shut = null; blow(3000); shops.drop(st); assert.equal(shops.ways.length, 0); assert.ok(!shops.broken.size); assert.equal(root.children.length, 4); // (the splinter that is kept ready is one)
console.log("ok shopfront");
