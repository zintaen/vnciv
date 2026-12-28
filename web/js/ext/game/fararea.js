// The far city's blocks (pipeline/build/game_fartiles.py) laid side by side as one area: its ground picture, its streets, its
// houses and trees by street tile, ready for farcity.js to put on the GPU. In a worker (./farworker.js): the map's frames and the
// street's build used to wait for it.
import { gunzip } from "../../app/worldbin.js";
import { treesOf } from "./fartrees.js";

export const SIX = 6; // blocks a side: 19.2 km, 8 km at least each way
/** A block unpacked → {tiles, ways, parts: [boxes, ways, trees, names, png, heights] as Uint8Array}. */
export async function openBlock(b) {
  const u = new Uint8Array(await gunzip(b)), n = new DataView(u.buffer).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(u.subarray(4, 4 + n)));
  let at = 4 + n;
  return { ...head, parts: head.parts.map((k) => u.subarray(at, (at += k))) };
}
/** The area of the blocks → [doc, boxes, ways, trees, picture, by tile {xy, b: its houses, txy, tb, trees}]. rest(): awaited between its parts. */
export async function areaIn({ man, bx, by, blocks }, rest = () => null) {
  const got = await Promise.all(blocks.map((b) => (b ? openBlock(b) : null))), px = man.px, pic = new OffscreenCanvas(px * SIX, px * SIX), ctx = pic.getContext("2d", { willReadFrequently: true }), half = man.n * man.side * man.m / 2, high = new Float32Array((SIX * 16) ** 2);
  ctx.fillStyle = "#00f"; ctx.fillRect(0, 0, pic.width, pic.height); // (no block: open sea)
  got.forEach((g, i) => { if (!g) return; const u = g.parts[5], v = new DataView(u.buffer, u.byteOffset, u.byteLength); for (let k = 0; k < 256; k++) high[(Math.floor(i / SIX) * 16 + (k >> 4)) * SIX * 16 + (i % SIX) * 16 + (k & 15)] = v.getInt16(2 * k, true) / 10; });
  for (const [i, g] of got.entries()) {
    if (!g) continue;
    const im = await createImageBitmap(new Blob([g.parts[4]], { type: "image/png" }), { colorSpaceConversion: "none" }), v = new DataView(g.parts[1].buffer, g.parts[1].byteOffset, 12 * g.ways), k = px / (4 * half);
    ctx.globalCompositeOperation = "copy"; ctx.save(); ctx.beginPath(); ctx.rect((i % SIX) * px, Math.floor(i / SIX) * px, px, px); ctx.clip(); ctx.drawImage(im, (i % SIX) * px, Math.floor(i / SIX) * px); im.close();
    // the streets into the red, from their lines (the widest first, so one width follows the other)
    ctx.globalCompositeOperation = "lighter"; ctx.strokeStyle = "#f00"; ctx.lineCap = "round"; ctx.translate(((i % SIX) + 0.5) * px, (Math.floor(i / SIX) + 0.5) * px);
    for (let w = 0; w < g.ways;) {
      const wide = v.getUint8(12 * w + 8); ctx.lineWidth = (wide / 2) * k; ctx.beginPath();
      for (; w < g.ways && v.getUint8(12 * w + 8) === wide; w++) { ctx.moveTo(v.getInt16(12 * w, true) * k, -v.getInt16(12 * w + 2, true) * k); ctx.lineTo(v.getInt16(12 * w + 4, true) * k, -v.getInt16(12 * w + 6, true) * k); }
      ctx.stroke();
    }
    ctx.restore(); await rest();
  }
  // (the widest streets first over the whole area, as in a block: the traffic and the drawing go by it)
  const rows = []; got.forEach((g, i) => { if (g) for (let k = 0; k < g.ways; k++) rows.push([g.parts[1][12 * k + 8], i, k]); }); rows.sort((a, b) => b[0] - a[0]);
  const ways = new Uint8Array(rows.length * 12), W = new DataView(ways.buffer);
  rows.forEach(([, i, k], r) => {
    const q = got[i].parts[1], v = new DataView(q.buffer, q.byteOffset + 12 * k, 12), dx = ((i % SIX) + 0.5 - SIX / 2) * 2 * half, dy = (SIX / 2 - 0.5 - Math.floor(i / SIX)) * 2 * half;
    for (let e = 0; e < 4; e++) W.setInt16(12 * r + 2 * e, Math.max(-32767, Math.min(32767, v.getInt16(2 * e, true) + 2 * (e % 2 ? dy : dx))), true);
    for (let e = 8; e < 12; e++) ways[12 * r + e] = q[12 * k + e];
  });
  const all = (n) => new Blob(got.filter(Boolean).map((g) => g.parts[n])).arrayBuffer(), tiles = got.flatMap((g) => g?.tiles || []);
  const doc = { ...man, map: [bx * 16, by * 16, SIX * 16], none: got.flatMap((g, i) => (g ? [] : [i])), tiles, ways: rows.length, high }, bin = await all(0), leaf = await all(2);
  const lots = await lotsOf(doc, bin, W, leaf, ctx, rest); // (before the picture leaves its canvas)
  return [doc, bin, ways.buffer, leaf, pic.transferToImageBitmap(), lots];
}
/** By street tile: its houses, and its trees where the ground picture (ctx) leaves room for them. */
async function lotsOf(doc, bin, wayV, leafBin, ctx, rest) {
  const S = doc.side * doc.m, [mx, my, span] = doc.map, n = span / doc.side, X0 = mx / doc.side, Y0 = my / doc.side, px = ctx.canvas.width, side = Math.round(px / n);
  const known = new Map(), dl = new DataView(leafBin), wide = new Map(), put = (M1, k, q) => { const l = M1.get(k); if (l) l.push(q); else M1.set(k, [q]); }; // by tile: the single trees of the map, the wider streets
  for (let i = 0; i < leafBin.byteLength; i += 8) put(known, `${dl.getInt16(i, true)},${dl.getInt16(i + 2, true)}`, [dl.getInt16(i + 4, true) / 40, dl.getInt16(i + 6, true) / 40]);
  for (let i = 0; i < doc.ways; i++) {
    const z = (k) => wayV.getUint8(12 * i + 8 + k); if (z(0) < 28 || !(z(1) % 16) || z(2)) continue;
    const e = [0, 1, 2, 3].map((k) => wayV.getInt16(12 * i + 2 * k, true) / 2 + (n * S) / 2), t = (v) => Math.floor(v / S);
    for (let u = t(Math.min(e[0], e[2])); u <= t(Math.max(e[0], e[2])); u++) for (let w = t(Math.min(e[1], e[3])); w <= t(Math.max(e[1], e[3])); w++)
      put(wide, `${u},${n - 1 - w}`, [e[0] - (u + 0.5) * S, e[1] - (w + 0.5) * S, e[2] - (u + 0.5) * S, e[3] - (w + 0.5) * S, z(0) / 4, z(1)]);
  }
  const out = []; let at = 0, band = NaN, ink = null;
  for (const [tx, ty, count] of doc.tiles) {
    if (band !== ty) { band = ty; ink = ctx.getImageData(0, Math.round((ty - Y0) * (px / n)), px, side).data; await rest(); } // (a row of tiles at a time)
    const left = Math.round((tx - X0) * (px / n)), rgb = [0, 0, 0];
    const green = (x, y) => { const i = 4 * (Math.min(side - 1, Math.max(0, Math.floor((0.5 - y / S) * side))) * px + left + Math.min(side - 1, Math.max(0, Math.floor((x / S + 0.5) * side)))); rgb[0] = ink[i]; rgb[1] = ink[i + 1]; rgb[2] = ink[i + 2]; return rgb; };
    const xy = new Float32Array(count * 2), b = new Uint8Array(count * 4), d = new DataView(bin, at, count * 8), box = [], sq = (v) => (v / 255) ** 2 * 300;
    for (let i = 0; i < count; i++) { xy[2 * i] = d.getInt16(8 * i, true) / 40; xy[2 * i + 1] = d.getInt16(8 * i + 2, true) / 40; for (let k = 0; k < 4; k++) b[4 * i + k] = d.getUint8(8 * i + 4 + k); box.push([xy[2 * i], xy[2 * i + 1], sq(b[4 * i]), sq(b[4 * i + 1]), (b[4 * i + 2] / 255) * Math.PI]); }
    at += count * 8;
    const { xy: txy, b: tb, n: trees } = treesOf(tx, ty, S, green, box, wide.get(`${tx - X0},${ty - Y0}`) || [], (known.get(`${tx},${ty}`) || []).flat(), !count);
    out.push({ xy, b, txy, tb, trees });
  }
  return out;
}
