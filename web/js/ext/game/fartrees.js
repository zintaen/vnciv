// The far city's trees, laid in the browser (owner 2026-12-25: a file of them would weigh more than the country's houses):
// along both sides of the wider streets and where the ground picture is green, not in a house, on a street or in water, the
// same at every visit. Trees that the map knows one by one (OpenStreetMap) come from the area's file, at their true places.
const GRID = 9, CELL = 3, HOUSE = 0.6; // m: a place to try every GRID; the cells the houses are marked in; how far a trunk keeps off a wall

/** A random row of its own per tile. */
export function dice(seed) {
  let a = seed | 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Trees of the tile (tx, ty), S m a side → {xy: Float32Array [east, north of its centre …], b: Uint8Array [radius × 25, height × 10 …], n}.
 *  green(x, y) → [street, green, water] 0 … 255 of the ground picture there; boxes: [x, y, width, depth, angle] of its houses;
 *  ways: [ax, ay, bx, by, width, lanes] of its streets on the ground; own: its known trees [x, y, …]. */
export function treesOf(tx, ty, S, green, boxes, ways, own = [], wild = false) {
  const rnd = dice(tx * 73856093 ^ ty * 19349663), H = S / 2, n = Math.ceil(S / CELL), taken = new Uint8Array(n * n), xy = [], b = [];
  const cell = (x, y) => Math.floor((y + H) / CELL) * n + Math.floor((x + H) / CELL);
  for (const [x, y, w, d, a] of boxes) {
    const c = Math.cos(a), s = Math.sin(a), u = w / 2 + HOUSE, v = d / 2 + HOUSE, k = CELL * 0.7;
    for (let p = -u; ; p = Math.min(u, p + k)) {
      for (let q = -v; ; q = Math.min(v, q + k)) {
        const X = x + p * c - q * s, Y = y + p * s + q * c;
        if (Math.abs(X) < H && Math.abs(Y) < H) taken[cell(X, Y)] = 1;
        if (q >= v) break;
      }
      if (p >= u) break;
    }
  }
  const plant = (x, y, r, h) => { xy.push(x, y); b.push(Math.min(255, Math.round(r * 25)), Math.min(255, Math.round(h * 10))); };
  const put = (x, y, share, lo, hi, tall) => {
    if (Math.abs(x) >= H || Math.abs(y) >= H || rnd() > share || taken[cell(x, y)]) return;
    const g = green(x, y);
    if (g[0] > 60 || g[2] > 60) return;
    const r = lo + rnd() * (hi - lo);
    plant(x, y, r, r * tall * (0.85 + rnd() * 0.35));
  };
  for (let i = 0; i < own.length; i += 2) { const r = 2.5 + rnd() * 2.5; plant(own[i], own[i + 1], r, r * 1.9); }
  for (const [ax, ay, bx, by, w, lanes] of ways) {
    const L = Math.hypot(bx - ax, by - ay), wide = w >= 9;
    if (!(lanes % 16) || w < 7 || L <= 6) continue;
    const ux = (bx - ax) / L, uy = (by - ay) / L, o = w / 2 + 2.2;
    for (let t = rnd() * 12; t < L; t += wide ? 12 : 20) for (const s of [-o, o]) put(ax + ux * t - uy * s, ay + uy * t + ux * s, wide ? 0.75 : 0.35, 2.2, 4.6, 2);
  }
  const step = wild ? 2 * GRID : GRID, big = wild ? 1.7 : 1; // (a forest without a house: fewer and wider crowns, seen from afar as one roof)
  for (let y = -H + step / 2; y < H; y += step) for (let x = -H + step / 2; x < H; x += step) {
    const X = x + (rnd() - 0.5) * (step - 1), Y = y + (rnd() - 0.5) * (step - 1), g = green(X, Y)[1] / 255;
    put(X, Y, g > 0.95 ? 0.62 : g > 0.75 ? 0.4 : g > 0.65 ? 0.07 : g > 0.3 ? 0.05 : 0.07, 1.8 * big, 4.8 * big, 1.7 / big);
  }
  // (mixed: far away only the first share of the row is drawn, and that must be some of everything)
  const N = b.length / 2, at = Uint32Array.from({ length: N }, (_, i) => i);
  for (let i = N - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [at[i], at[j]] = [at[j], at[i]]; }
  const A = new Float32Array(2 * N), B = new Uint8Array(2 * N);
  at.forEach((j, i) => { A[2 * i] = xy[2 * j]; A[2 * i + 1] = xy[2 * j + 1]; B[2 * i] = b[2 * j]; B[2 * i + 1] = b[2 * j + 1]; });
  return { xy: A, b: B, n: N };
}
