// The detailed grid's tile layout (pipeline/build/h3grid.py encode_tile; data/stats/h3/manifest.json "tiling"):
// "VH3\x01", u32 n, u8 res, u8 nattr, u16 0, u32 0 | u32 h3_hi[n] | u32 h3_lo[n] | u16 cx[n] | u16 cy[n] |
// i16 dv[n × 12] | u32 attr[nattr][n]. With s = world / 2^z and k = 65535 / s, a centre is the tile origin + c / k and
// vertex j the tile origin + (c + dv) / k (map units). Pure: used by worker.js and the tests.

export function decodeTile(buf, z, x, y, world = 16384) {
  const v = new DataView(buf);
  if (v.getUint32(0, true) !== 0x01334856) throw new Error("not a VH3 tile"); // "VH3\x01"
  const n = v.getUint32(4, true), res = v.getUint8(8), na = v.getUint8(9);
  if (buf.byteLength < 16 + n * (36 + 4 * na)) throw new Error("truncated VH3 tile"); // before allocating n-sized arrays
  const s = world / 2 ** z, k = s / 65535, x0 = x * s, y0 = y * s;
  let p = 16;
  const hi = new Uint32Array(buf.slice(p, p + 4 * n)); p += 4 * n;
  const lo = new Uint32Array(buf.slice(p, p + 4 * n)); p += 4 * n;
  const cx = new Uint16Array(buf.slice(p, p + 2 * n)); p += 2 * n;
  const cy = new Uint16Array(buf.slice(p, p + 2 * n)); p += 2 * n;
  const dv = new Int16Array(buf.slice(p, p + 24 * n)); p += 24 * n;
  const attrs = new Uint32Array(buf.slice(p, p + 4 * na * n));
  const xy = new Float32Array(2 * n), verts = new Float32Array(12 * n), area = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    xy[2 * i] = x0 + cx[i] * k;
    xy[2 * i + 1] = y0 + cy[i] * k;
    let a = 0;
    for (let j = 0; j < 6; j++) {
      verts[12 * i + 2 * j] = x0 + (cx[i] + dv[12 * i + 2 * j]) * k;
      verts[12 * i + 2 * j + 1] = y0 + (cy[i] + dv[12 * i + 2 * j + 1]) * k;
    }
    for (let j = 0; j < 6; j++) { // shoelace: the map is equal-area, so map units² / 25 = km²
      const j2 = (j + 1) % 6;
      a += verts[12 * i + 2 * j] * verts[12 * i + 2 * j2 + 1] - verts[12 * i + 2 * j2] * verts[12 * i + 2 * j + 1];
    }
    area[i] = Math.abs(a) / 2 / 25;
  }
  return { z, x, y, n, res, na, hi, lo, xy, verts, area, attrs };
}

/** The H3 index of cell i as 15 hex digits. */
export const h3Index = (t, i) => t.hi[i].toString(16) + t.lo[i].toString(16).padStart(8, "0");
