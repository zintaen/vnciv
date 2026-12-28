// A minimal PMTiles v3 reader (https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md): header, root and
// leaf directories, one tile by z/x/y, all by HTTP range. Written for the detailed grid's archive (gzip internal and
// tile compression, which the browser's DecompressionStream reads); no other compression is supported.
// `read(offset, length) → Promise<ArrayBuffer>` is the caller's range fetch (worker.js adds the offline cache).

export function zxyToTileId(z, x, y) {
  const n = 2 ** z;
  if (x < 0 || y < 0 || x >= n || y >= n) throw new Error("tile out of range");
  let d = 0;
  const xy = [x, y];
  for (let s = n / 2; s >= 1; s /= 2) {
    const rx = (xy[0] & s) > 0 ? 1 : 0, ry = (xy[1] & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) { // rotate
      if (rx === 1) { xy[0] = s - 1 - xy[0]; xy[1] = s - 1 - xy[1]; }
      const t = xy[0]; xy[0] = xy[1]; xy[1] = t;
    }
  }
  return (4 ** z - 1) / 3 + d;
}

const u64 = (v, o) => Number(v.getBigUint64(o, true));

export function parseHeader(buf) {
  const v = new DataView(buf);
  if (new TextDecoder().decode(new Uint8Array(buf, 0, 7)) !== "PMTiles" || v.getUint8(7) !== 3) throw new Error("not a PMTiles v3 archive");
  return {
    rootOffset: u64(v, 8), rootLength: u64(v, 16), metadataOffset: u64(v, 24), metadataLength: u64(v, 32),
    leafOffset: u64(v, 40), leafLength: u64(v, 48), dataOffset: u64(v, 56), dataLength: u64(v, 64),
    internalCompression: v.getUint8(97), tileCompression: v.getUint8(98), minZoom: v.getUint8(100), maxZoom: v.getUint8(101),
  };
}

/** Directory bytes (already decompressed) → [{tileId, offset, length, runLength}]. */
export function parseDirectory(bytes) {
  let p = 0;
  const varint = () => {
    let r = 0, m = 1, b;
    do { if (p >= bytes.length) throw new Error("truncated directory"); b = bytes[p++]; r += (b & 0x7f) * m; m *= 128; } while (b & 0x80);
    return r;
  };
  const n = varint();
  if (n * 4 > bytes.length - p) throw new Error("bad directory size"); // 4 varints of ≥ 1 byte per entry: a bogus count cannot allocate
  const out = new Array(n);
  let id = 0;
  for (let i = 0; i < n; i++) { id += varint(); out[i] = { tileId: id, offset: 0, length: 0, runLength: 1 }; }
  for (let i = 0; i < n; i++) out[i].runLength = varint();
  for (let i = 0; i < n; i++) out[i].length = varint();
  for (let i = 0; i < n; i++) {
    const v = varint();
    out[i].offset = v === 0 && i > 0 ? out[i - 1].offset + out[i - 1].length : v - 1;
  }
  return out;
}

/** The entry covering tileId (a tile or a leaf directory), or null. */
export function findEntry(dir, tileId) {
  let lo = 0, hi = dir.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, c = tileId - dir[mid].tileId;
    if (c > 0) lo = mid + 1;
    else if (c < 0) hi = mid - 1;
    else return dir[mid];
  }
  if (hi >= 0) {
    const e = dir[hi];
    if (e.runLength === 0 || tileId - e.tileId < e.runLength) return e;
  }
  return null;
}

export async function gunzip(buf) {
  const s = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(s).arrayBuffer();
}

/** Reads of a whole archive (`read(url, offset, length, signal)`) from a store that holds it cut every `slice` bytes (pipeline/slices.py):
 *  <name>.0.pmtiles, <name>.1.pmtiles, …; without `slice`, from the one file. */
export const sliced = (url, slice, read) => async (offset, length, signal) => {
  if (!slice) return read(url, offset, length, signal);
  const at = (k) => url.replace(/\.pmtiles$/, `.${k}.pmtiles`), a = Math.floor(offset / slice), b = Math.floor((offset + length - 1) / slice);
  if (a === b) return read(at(a), offset - a * slice, length, signal);
  const got = await Promise.all(Array.from({ length: b - a + 1 }, (_, i) => { const k = a + i, from = Math.max(offset, k * slice); return read(at(k), from - k * slice, Math.min(offset + length, (k + 1) * slice) - from, signal); }));
  return new Blob(got).arrayBuffer();
};

export function openArchive(read, unzip = gunzip) {
  const head = read(0, 16384).then(async (b) => {
    const h = parseHeader(b);
    if (h.internalCompression !== 2 || h.tileCompression !== 2) throw new Error("only gzip archives are supported");
    const root = parseDirectory(new Uint8Array(await unzip(b.slice(h.rootOffset, h.rootOffset + h.rootLength))));
    return { h, root };
  });
  const leaves = new Map(); // leaf offset → Promise<directory>
  return {
    header: () => head.then((x) => x.h),
    /** → Promise<ArrayBuffer | null> (the tile, still gzip-compressed), null when the archive has no such tile. signal
     *  (an AbortSignal) is passed to the tile's own read, not to the shared directories'. */
    async tile(z, x, y, signal) {
      const { h, root } = await head;
      const id = zxyToTileId(z, x, y);
      let dir = root;
      for (let depth = 0; depth < 4; depth++) {
        const e = findEntry(dir, id);
        if (!e) return null;
        if (e.runLength > 0) return read(h.dataOffset + e.offset, e.length, signal);
        const at = h.leafOffset + e.offset;
        if (!leaves.has(at)) {
          leaves.set(at, read(at, e.length).then(async (b) => parseDirectory(new Uint8Array(await unzip(b))))
            .catch((err) => { leaves.delete(at); throw err; })); // offline now: ask again next time
        }
        dir = await leaves.get(at);
      }
      throw new Error("directory too deep");
    },
  };
}
