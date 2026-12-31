// node web/js/ext/game/systems/landmark_floor.test.mjs — the ground a tier-A model brings with it is stood on (systems/landmarks.js lowTops): at places round each of
// them the foot is where the model's own geometry is, seen from above.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as A from "../assets.js";
import { topOf } from "../geom.js";
import { deckLift } from "../landmarks.js";
import { segGrid } from "../../../core/space.js";
import { shutIn } from "../logic/collide.js";
import { railWall } from "../world/bridges.js";
import { bridgeEdges, largest, lowEdges, lowTops } from "./landmarks.js";

const WEB = new URL("../../../../", import.meta.url), file = (u) => readFileSync(fileURLToPath(u));
A.configure({ base: WEB.href, fetch: async (u) => { try { const b = file(u); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; } catch { return { ok: false, status: 404 }; } } });
const kit = JSON.parse(file(new URL("assets/game/kit.json", WEB))); let models = 0, on = 0, off = 0; await A.initKit?.();
for (const [name, a] of Object.entries(kit.assets)) {
  if (!a.landmark || a.lod) continue; await A.loadPack(a.pack); const g = A.getAsset(name)?.geometry; if (!g) continue; models++;
  const p = g.attributes.position, position = Array.from({ length: p.count * 3 }, (_, i) => [p.getX(i / 3 | 0), p.getY(i / 3 | 0), p.getZ(i / 3 | 0)][i % 3]), all = topOf([{ position, index: g.index.array }], 4), lift = deckLift([{ asset: name, x: 0, y: 0 }], () => a), low = topOf([lowTops(g, { x: 0, y: 0, g: 0 }, lift)], 4); let mine = 0, bad = 0;
  for (let x = -a.size[0] / 2; x < a.size[0] / 2; x += 1.7) for (let y = -a.size[2] / 2; y < a.size[2] / 2; y += 1.7) { const h = all(x, y), d = lift?.(x, y) || 0; if (h > d + 0.6 || h < d + 0.02 || (lift && !d)) continue; mine++; if (!(Math.abs(low(x, y) - h) < 0.02)) bad++; }
  on += mine; off += bad; if (process.env.ALL) console.log(name, mine, bad, low(36, 0));
}
// what comes before the first picture: in view, the largest first, three at most, nothing tiny
assert.deepEqual(largest([["far", 5, 0, 400], ["near", 5, 10, 60], ["behind", 50, 0, -90], ["big", 60, 0, 300], ["under", 40, 0, -5]], 0, 1).map((o) => o[0]), ["under", "big", "near"]); assert.equal(largest(Array.from({ length: 9 }, (_, i) => [i, 9, 0, 50 + i]), 0, 1).length, 3); assert.equal(largest(Array.from({ length: 9 }, (_, i) => [i, 9, 0, 50 + i]), 0, 1, (i) => i < 2).length, 5);
// what is too high to step on stops a walker at its own edge (Bến Thành's podium, 0.9 m: his leg was in it); not where the ground reaches its top, nor overhead
{ const { BoxGeometry } = await import("../../../vendor/three/three.core.js"), box = (y) => { const g = new BoxGeometry(20, 0.9, 10); g.translate(0, y + 0.45, 0); return g; }, at = { x: 100, y: 50, g: 6 };
  const E = lowEdges(box(0), at, () => 6.25), side = (x, y) => Math.abs(Math.abs(x - 100) - 10) < 0.01 || Math.abs(Math.abs(y - 50) - 5) < 0.01; assert.ok(E.length >= 4 && E.every((r) => side((r[1] + r[3]) / 2, (r[2] + r[4]) / 2)), JSON.stringify(E));
  assert.equal(lowEdges(box(0), at, () => 6.85).length, 0); assert.equal(lowEdges(box(2), at, () => 6).length, 0); assert.equal(lowEdges(box(0), at, () => 6, () => false).length, 0);
  // (0.45 m under its top the ground is near enough to step on to it: one stands on it there, and nothing stops him; from a ground 0.8 m under it neither)
  { const h = (y) => topOf([lowTops(box(0), at, null, () => y)], 4)(100, 50), n = (y) => lowEdges(box(0), at, () => y).length; assert.ok(Math.abs(h(6.45) - 6.9) < 1e-6 && n(6.45) === 0); assert.ok(h(6.1) === -Infinity && n(6.1) > 0); }
  // set down in there, between its edge and the walls of the map: shut in; beside it, and in a yard of plain walls: not
  const G = segGrid(E, () => 0.01), edge = (x, y, r) => G.clear(x, y, r) < r, walls = (x, y, r) => Math.abs(x - 100) < 8 + r && Math.abs(y - 50) < 3 + r, yard = (x, y, r) => Math.max(Math.abs(x - 100), Math.abs(y - 50)) > 12 - r;
  assert.ok(shutIn(91, 50, walls, edge)); assert.ok(!shutIn(89, 50, walls, edge)); assert.ok(!shutIn(89, 50, yard, () => false)); }
// a modelled bridge's parapet, 1.1 m high on the edge of a deck 6 m up, stops who walks on the deck and not who walks under it (Cầu Rồng's stopped nobody)
{ const { BoxGeometry } = await import("../../../vendor/three/three.core.js"), g = new BoxGeometry(40, 1.1, 0.3); g.translate(0, 6.55, 5);
  const R = bridgeEdges(g, { x: 0, y: 0, g: 0 }, (x, y) => (Math.abs(y) < 5 ? 6 : 0)), hit = railWall(R); assert.ok(R.length && R.every((q) => q[2] === 6 && q[5] === 6), JSON.stringify(R));
  assert.ok(hit(3, -4.8, 0.3, [3, -4, 6])); assert.ok(!hit(3, -4.8, 0.3, [3, -4, 0])); assert.ok(!hit(3, -3, 0.3, [3, -2.5, 6])); }
assert.ok(models > 5 && on > 500, `${models} models, ${on} places`); assert.ok(off < 0.02 * on, `${off} of ${on} places over 2 cm off`);
console.log(`landmark floors ok: ${models} models, ${on} places on their own paving, ${off} over 2 cm off`);
