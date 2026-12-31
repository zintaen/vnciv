// The edge between two kinds of open land (a wood, fields, ponds), for the country's ground (country.js vertexCls), its canopy (systems/tile-hills.js) and the street squares' trees (detail/tiles.js): the three bend alike. Test: systems/tile-hills.test.mjs.
const h2 = (i, j, k) => { const s = Math.sin((i % 4096) * 1.37 + (j % 4096) * 57.31 + k) * 43758.5453; return s - Math.floor(s); };
/** The edge of a wild wood at map metres X (east), Y (south) from the map's corner: how far off (m: x, y) the land's class is asked for there, up to 70 each way in bends of some 90 m. By its own 100 m cells every wood stood in squares. Pure. */
export function wander(X, Y) {
  const f = (t) => t * t * (3 - 2 * t), a = X / 90, b = Y / 90, p = Math.floor(a), q = Math.floor(b), u = f(a - p), v = f(b - q);
  return [17, 19].map((k) => Math.max(-70, Math.min(70, 200 * ((h2(p, q, k) * (1 - u) + h2(p + 1, q, k) * u) * (1 - v) + (h2(p, q + 1, k) * (1 - u) + h2(p + 1, q + 1, k) * u) * v - 0.5))));
}
/** The class of the ground where the cell's own is c and the one asked for by `wander` q: open land ends in bends; the sea, rivers, built land and salt fields at their cell. */
const HARD = new Set([0, 1, 7, 8, 10, 14]);
export const woodEdge = (c, q) => (q !== c && q > 1 && !HARD.has(c) && !HARD.has(q) ? q : c);
