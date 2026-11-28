// world.bin → the same object as world.json (pipeline/build/pack.py pack_world documents the layout): a JSON header
// whose long number lists are {"$": k} references to typed arrays stored as byte planes after it. Returns plain
// arrays, so nothing downstream can tell the two files apart. The file is gzipped (hosts do not compress binary):
// gunzip() unpacks it with DecompressionStream (null where the browser has none: load world.json instead).
const BYTES = { i8: 1, i16: 2, i32: 4 };

export async function gunzip(buf) {
  const u8 = new Uint8Array(buf);
  if (u8[0] !== 0x1f || u8[1] !== 0x8b) return buf; // already unpacked (a server that sent it with Content-Encoding)
  if (typeof DecompressionStream !== "function") return null;
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

export function decodeWorld(buf) {
  const u8 = new Uint8Array(buf);
  if (String.fromCharCode(u8[0], u8[1], u8[2], u8[3]) !== "VNW1") throw new Error("world.bin: bad magic");
  const hlen = new DataView(buf).getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + hlen)));
  const arrays = head.$arrays;
  delete head.$arrays;
  const decode = ([type, off, n, delta, scale]) => {
    const k = BYTES[type], out = new Array(n);
    let prev = 0;
    for (let i = 0; i < n; i++) {
      let v;
      if (k === 1) v = (u8[off + i] << 24) >> 24;
      else if (k === 2) v = ((u8[off + i] | (u8[off + n + i] << 8)) << 16) >> 16;
      else v = u8[off + i] | (u8[off + n + i] << 8) | (u8[off + 2 * n + i] << 16) | (u8[off + 3 * n + i] << 24);
      if (delta) v = prev += v;
      out[i] = scale === 1 ? v : v / scale;
    }
    return out;
  };
  const walk = (o) => {
    if (Array.isArray(o)) return o.map(walk);
    if (o && typeof o === "object") {
      if (typeof o.$ === "number" && Object.keys(o).length === 1) return decode(arrays[o.$]);
      for (const key of Object.keys(o)) o[key] = walk(o[key]);
    }
    return o;
  };
  return walk(head);
}
