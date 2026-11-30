// Every tile of a local PMTiles v3 archive (a Buffer) → [[z, x, y]] (the validator walks the country layer with it).
import { gunzipSync } from "node:zlib";
import { parseHeader, parseDirectory, zxyToTileId } from "../web/js/ext/h3/pmtiles.js";

/** Tile id → [z, x, y] (the inverse of zxyToTileId: Hilbert order within a zoom). */
export function idToZxy(id) {
  let z = 0, acc = 0;
  while (acc + 4 ** z <= id) { acc += 4 ** z; z++; }
  let t = id - acc, x = 0, y = 0;
  for (let s = 1; s < 2 ** z; s *= 2) {
    const rx = 1 & (t / 2), ry = 1 & (t ^ rx);
    if (ry === 0) { if (rx === 1) { x = s - 1 - x; y = s - 1 - y; } [x, y] = [y, x]; }
    x += s * rx; y += s * ry; t = Math.floor(t / 4);
  }
  return [z, x, y];
}

export async function listTiles(body) {
  const ab = body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength), h = parseHeader(ab.slice(0, 127));
  const dir = (off, len) => parseDirectory(new Uint8Array(gunzipSync(body.subarray(off, off + len))));
  const out = [];
  const walk = (d) => { for (const e of d) { if (e.runLength > 0) for (let k = 0; k < e.runLength; k++) out.push(idToZxy(e.tileId + k)); else walk(dir(h.leafOffset + e.offset, e.length)); } };
  walk(dir(h.rootOffset, h.rootLength));
  for (const [z, x, y] of out.slice(0, 50)) if (zxyToTileId(z, x, y) < 0) throw new Error("bad id");
  return out;
}
