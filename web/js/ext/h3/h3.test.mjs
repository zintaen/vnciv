// node web/js/ext/h3/h3.test.mjs — the PMTiles reader and tile decoder against the Python writer
// (pipeline/build/h3grid.py, pmtiles 3.8.1). With a local build (web/dev/h3/*.pmtiles) every tile is read back.
import assert from "node:assert/strict";
import { readFileSync, existsSync, openSync, readSync, fstatSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { zxyToTileId, parseDirectory, findEntry, openArchive } from "./pmtiles.js";
import { decodeTile, h3Index } from "./decode.js";

// tile ids from pmtiles.tile.zxy_to_tileid
assert.deepEqual([zxyToTileId(0, 0, 0), zxyToTileId(1, 1, 0), zxyToTileId(4, 5, 7), zxyToTileId(7, 77, 60), zxyToTileId(5, 20, 13)],
  [0, 4, 129, 19040, 1184]);

// directory: ids 3 (run 2), 4, a leaf at 10; offset 0 = right after the previous entry
const varints = (a) => a.flatMap((v) => { const o = []; do { let b = v % 128; v = Math.floor(v / 128); if (v) b |= 128; o.push(b); } while (v); return o; });
const dir = parseDirectory(Uint8Array.from(varints([3, 3, 1, 6, 2, 1, 0, 100, 50, 30, 1, 0, 1000])));
assert.deepEqual(dir.map((e) => [e.tileId, e.runLength, e.length, e.offset]), [[3, 2, 100, 0], [4, 1, 50, 100], [10, 0, 30, 999]]);
assert.equal(findEntry(dir, 3).tileId, 3);
assert.equal(findEntry(dir, 4).tileId, 4); // an exact entry wins over the run before it
assert.equal(findEntry(dir, 5), null);
assert.equal(findEntry(dir, 99).tileId, 10); // a leaf directory covers everything after it
// malformed input throws instead of allocating (round 22: a 5-byte directory claiming 2^28 entries ran out of memory)
assert.throws(() => parseDirectory(Uint8Array.from([0x80, 0x80, 0x80, 0x80, 0x01])), /bad directory size/);
assert.throws(() => parseDirectory(Uint8Array.from([2, 1])), /bad directory size/);
assert.throws(() => parseDirectory(Uint8Array.from([0x80])), /truncated/);
{
  const b = new ArrayBuffer(16), v = new DataView(b);
  v.setUint32(0, 0x01334856, true); v.setUint32(4, 1 << 26, true); v.setUint8(9, 4);
  assert.throws(() => decodeTile(b, 10, 1, 1), /truncated VH3 tile/);
}
assert.equal(findEntry(dir, 2), null);

const ROOT = new URL("../../../", import.meta.url);
const man = JSON.parse(readFileSync(new URL("data/h3.json", ROOT)));
const file = new URL(`dev/h3/${man.archive.file}`, ROOT);
if (!existsSync(file)) {
  console.log("h3 ok (no local archive: reader checks only)");
} else {
  const fd = openSync(file, "r");
  assert.equal(fstatSync(fd).size, man.archive.bytes);
  const read = async (o, n) => { const b = Buffer.alloc(n); readSync(fd, b, 0, n, o); return b.buffer.slice(b.byteOffset, b.byteOffset + n); };
  const unzip = async (b) => { const u = gunzipSync(Buffer.from(b)); return u.buffer.slice(u.byteOffset, u.byteOffset + u.length); };
  const arch = openArchive(read, unzip);
  const counts = {};
  let maxBytes = 0, checked = 0;
  for (const lv of man.levels) {
    const n = 2 ** lv.z;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const gz = await arch.tile(lv.z, x, y);
        if (!gz) continue;
        maxBytes = Math.max(maxBytes, gz.byteLength);
        const t = decodeTile(await unzip(gz), lv.z, x, y, man.tiling.world);
        assert.equal(t.res, lv.res);
        assert.equal(t.na, man.attrs.length);
        counts[t.res] = (counts[t.res] || 0) + t.n;
        const s = man.tiling.world / n;
        for (let i = 0; i < t.n; i++) { // centres inside their tile, a hexagon's area near the level's average
          assert.ok(t.xy[2 * i] >= x * s - 1e-3 && t.xy[2 * i] <= (x + 1) * s + 1e-3);
          assert.ok(t.area[i] > lv.avg_cell_km2 * 0.6 && t.area[i] < lv.avg_cell_km2 * 1.4, `${t.area[i]} km² at res ${t.res}`);
        }
        assert.match(h3Index(t, 0), new RegExp(`^8${t.res.toString(16)}[0-9a-f]{13}$`));
        checked++;
      }
    }
  }
  for (const lv of man.levels) { assert.equal(counts[lv.res], lv.cells, `cells at res ${lv.res}`); }
  assert.equal(maxBytes, Math.max(...man.levels.map((l) => l.tile_bytes.max)));
  console.log(`h3 ok (${checked} tiles read back)`);
}
