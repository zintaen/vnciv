import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildTile } from "./country.js";
import { collectTileTransferables, handleWorkerMessage } from "./countryworker.js";

test("countryworker handleWorkerMessage matches synchronous buildTile and collects transferables", () => {
  const G = 4;
  const P = G + 1;
  const h = new Int16Array(P * P).fill(50);
  const cls = new Uint8Array(G * G).fill(3);
  const tile = {
    z: 9,
    x: 10,
    y: 20,
    G,
    side: 4,
    h,
    cls,
    lines: [{ kind: 1, attr: 0, flags: 0, xy: new Uint16Array([1000, 1000, 2000, 2000]) }],
    houses: {
      x: new Uint16Array([3000]),
      y: new Uint16Array([4000]),
      size: new Uint8Array([8]),
      angle: new Uint8Array([64]),
    },
    meta: { points: [] },
  };
  const origin = { x: tile.x * tile.side, y: tile.y * tile.side };
  const opts = { trees: true, houses: true, treeDensity: 2 };

  const sync = buildTile(tile, origin, opts);
  const { built, transfer } = handleWorkerMessage({ cmd: "build", tile, origin, opts });

  assert.equal(built.key, sync.key);
  assert.deepEqual(built.mesh.positions, sync.mesh.positions);
  assert.deepEqual(built.mesh.normals, sync.mesh.normals);
  assert.deepEqual(built.mesh.indices, sync.mesh.indices);
  assert.deepEqual(built.trees, sync.trees);
  assert.deepEqual(built.houses, sync.houses);
  assert.equal(built.lines.length, 1);
  assert.deepEqual(built.lines[0].pts, sync.lines[0].pts);

  assert.ok(transfer.includes(built.mesh.positions.buffer));
  assert.ok(transfer.includes(built.mesh.normals.buffer));
  assert.ok(transfer.includes(built.mesh.colors.buffer));
  assert.ok(transfer.includes(built.mesh.indices.buffer));
  assert.ok(transfer.includes(built.trees.buffer));
  assert.ok(transfer.includes(built.houses.buffer));
  assert.ok(transfer.includes(built.lines[0].pts.buffer));
  assert.equal(new Set(collectTileTransferables(built)).size, transfer.length);
});

test("stream.js keeps stats.queued and stats.tiles live across async worker builds", () => {
  const src = readFileSync(new URL("./stream.js", import.meta.url), "utf8");
  assert.ok(src.includes("get queued() { return queue.length + cInflightKeys.size; }"), "stats.queued dynamically reflects pending queue and in-flight worker builds");
  assert.ok(src.includes("stats.tiles = tiles.size;"), "stats.tiles updates inside finishBuild when async worker tiles land");
});

test("round a scene's square the land's height is its own, not the one of the corners pushed under the square", async () => {
  await import("./systems/tile-ground.js"); const { registered } = await import("./registry.js"), { rimCell } = await import("./stream.js");
  // 3 x 3 corners 100 m apart at 125 m; the square takes the first row of them
  const at = [0, 1, 2].flatMap((j) => [0, 1, 2].map((i) => [i * 100, -j * 100, 125])).flat(), b = { mesh: { positions: new Float32Array(at), normals: new Float32Array(27), colors: new Float32Array(27), indices: new Uint16Array([0, 1, 3]) } };
  const tile = { t: {}, b, g: { add() {} }, x0: 0, y0: 0, side: 1, ox: 0, oy: 0, base: 0, edge: 60, sq: (X, Y) => Y > -60, mats: [] };
  registered("tile").find((s) => s.id === "ground").build(tile, { uploadOnce() {} });
  const P = b.mesh.positions; assert.equal(P[1], -4); assert.equal(P[3 * 3 + 1], 125);
  assert.ok(tile.own.every((h) => h === 125)); assert.equal(rimCell(P, tile.own, 0, 3), true); assert.equal(rimCell(P, tile.own, 3, 3), false);
});
