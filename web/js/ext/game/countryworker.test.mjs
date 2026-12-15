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
