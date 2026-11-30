// P5 own photos: the GPS position and the time a JPEG was taken, read from its EXIF block on the device (the file is
// never uploaded). Pure: an ArrayBuffer in, {lat, lon, taken} out (each null when the file does not say).
// EXIF 2.32 (CIPA DC-008): APP1 "Exif\0\0" → TIFF header → IFD0; tag 0x8825 points to the GPS IFD (1 LatRef, 2 Lat,
// 3 LonRef, 4 Lon: three RATIONALs each), tag 0x8769 to the Exif IFD (0x9003 DateTimeOriginal "YYYY:MM:DD HH:MM:SS").

/** → {lat, lon, taken (ms, the camera's clock read as Vietnam time when it carries no offset)}; nulls when absent. */
export function readExif(buf) {
  const out = { lat: null, lon: null, taken: null };
  const v = new DataView(buf);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return out; // not a JPEG
  let p = 2;
  while (p + 4 <= v.byteLength) {
    const mark = v.getUint16(p), len = v.getUint16(p + 2);
    if ((mark & 0xff00) !== 0xff00 || mark === 0xffda) break; // start of scan: no more metadata
    if (mark === 0xffe1 && p + 10 <= v.byteLength && v.getUint32(p + 4) === 0x45786966 && v.getUint16(p + 8) === 0) {
      try { tiff(v, p + 10, Math.min(v.byteLength, p + 2 + len), out); } catch { /* a broken block: what was read stays */ }
      return out;
    }
    p += 2 + len;
  }
  return out;
}

function tiff(v, t0, end, out) {
  const le = v.getUint16(t0) === 0x4949; // "II" little-endian, "MM" big
  const u16 = (o) => v.getUint16(t0 + o, le), u32 = (o) => v.getUint32(t0 + o, le);
  if (u16(2) !== 42) return;
  const ifd = (o) => {
    const tags = new Map();
    if (t0 + o + 2 > end) return tags;
    const n = u16(o);
    for (let i = 0; i < n && t0 + o + 2 + i * 12 + 12 <= end; i++) {
      const e = o + 2 + i * 12;
      tags.set(u16(e), { type: u16(e + 2), count: u32(e + 4), at: e + 8 });
    }
    return tags;
  };
  const valOff = (tg, size) => (tg.count * size <= 4 ? tg.at : u32(tg.at)); // inline when it fits in 4 bytes
  const ascii = (tg) => { const o = valOff(tg, 1); let s = ""; for (let i = 0; i < tg.count && t0 + o + i < end; i++) { const c = v.getUint8(t0 + o + i); if (!c) break; s += String.fromCharCode(c); } return s; };
  const rats = (tg) => { const o = valOff(tg, 8), r = []; for (let i = 0; i < tg.count && t0 + o + i * 8 + 8 <= end; i++) { const d = u32(o + i * 8 + 4); r.push(d ? u32(o + i * 8) / d : NaN); } return r; };
  const dms = (tg) => { const [d = NaN, m = 0, s = 0] = rats(tg); return d + m / 60 + s / 3600; };
  const top = ifd(u32(4));
  const gp = top.get(0x8825);
  if (gp) {
    const g = ifd(u32(gp.at));
    if (g.get(2) && g.get(4)) {
      let lat = dms(g.get(2)), lon = dms(g.get(4));
      if (g.get(1) && ascii(g.get(1)) === "S") lat = -lat;
      if (g.get(3) && ascii(g.get(3)) === "W") lon = -lon;
      if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat || lon)) { out.lat = lat; out.lon = lon; }
    }
  }
  const ep = top.get(0x8769);
  const dt = ep && ifd(u32(ep.at)).get(0x9003) || top.get(0x0132); // DateTimeOriginal, else DateTime
  const m = dt && /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(ascii(dt));
  if (m) { const ms = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+07:00`); if (Number.isFinite(ms)) out.taken = ms; }
}
