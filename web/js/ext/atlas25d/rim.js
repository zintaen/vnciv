// Where the 2.5D world ends: the squares that stand (4 map units, 800 m) fade into the flat map over RIM along every side
// where the next one does not, and a square that comes in fades without an edge of its own. node web/js/ext/atlas25d/rim.test.mjs
export const RIM = 0.5, N = 40; // map units: 100 m; mask cells a square's side
const smooth = (t) => (t = Math.max(0, Math.min(1, t))) * t * (3 - 2 * t);

/** The world's share 0..1 at (u, v) (0..1 inside a square), at(i, j) the share of the square i, j steps away (0: none stands
 *  there), size: its side. Two squares agree on the side they have in common. */
export function shareAt(u, v, at, size = 4) {
  let a = at(0, 0);
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const n = i || j ? at(i, j) : 1; if (n >= a) continue;
    const dx = i < 0 ? u : i ? 1 - u : 0, dy = j < 0 ? v : j ? 1 - v : 0;
    a = Math.min(a, n + (1 - n) * smooth((Math.hypot(dx, dy) * size) / RIM));
  }
  return a;
}
/** The other way round, for lines that run on past the last square: whole inside, gone RIM beyond its side. */
export function stubAt(u, v, at, size = 4) {
  if (at(0, 0)) return 1;
  let a = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if ((i || j) && at(i, j)) a = Math.max(a, 1 - smooth((Math.hypot(i < 0 ? u : i ? 1 - u : 0, j < 0 ? v : j ? 1 - v : 0) * size) / RIM));
  return a;
}
/** The mask of the squares x0..x1, y0..y1 (whole numbers, both in): share(x, y) → 0..1 → {canvas, whole: nothing fades} */
export function createRim(law = shareAt, make = () => document.createElement("canvas")) {
  let canvas = null, key = "", whole = true;
  return (x0, y0, x1, y1, share) => {
    const S = new Map(), of = (x, y) => { const k = `${x}/${y}`; let v = S.get(k); if (v === undefined) S.set(k, (v = share(x, y))); return v; };
    let k = `${x0},${y0},${x1},${y1}`; for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) k += `,${of(x, y).toFixed(2)}`;
    if (k === key) return { canvas, whole };
    key = k; whole = true; canvas ??= make(); const w = (x1 - x0 + 1) * N, h = (y1 - y0 + 1) * N; canvas.width = w; canvas.height = h;
    const g = canvas.getContext("2d"), d = g.createImageData(w, h);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const at = (i, j) => of(x + i, y + j), full = [-1, 0, 1].every((j) => [-1, 0, 1].every((i) => at(i, j) >= 1)); if (!full) whole = false;
      if (at(0, 0) || law !== shareAt) for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) d.data[(((y - y0) * N + r) * w + (x - x0) * N + c) * 4 + 3] = full ? 255 : 255 * law((c + 0.5) / N, (r + 0.5) / N, at);
    }
    g.putImageData(d, 0, 0); return { canvas, whole };
  };
}
