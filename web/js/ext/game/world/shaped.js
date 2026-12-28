// The roofs that are no flat block: landmarks (their models, or the form shaped from their parts) and the measured streets' fronts. What stands, lands or flies there asks the
// triangles that are drawn (geom.js topOf), so a tiled roof carries at every point where it is seen; the grid over a model is made when somebody first asks within its box.
import { topOf } from "../geom.js";

/** → {add({box: [x0, y0, x1, y1], tris: () → [{position, index, x?, y?, z?}]}) → its key (drop(key)), at(x, y) → the highest drawn point there, m; −Infinity: within its box, but nothing over the point; null: nothing drawn stands there}. Scene metres; x, y, z: where the piece stands. */
export function shapedRoofs() {
  const all = new Set();
  const grid = (q) => {
    const bufs = q.tris().map(({ position: P, index: I, x = 0, y = 0, z = 0 }) => {
      const out = [], n = I ? I.length : P.length / 3;
      for (let t = 0; t + 2 < n; t += 3) { // (no upright faces; either winding: some are drawn from both sides)
        const v = [0, 1, 2].map((k) => 3 * (I ? I[t + k] : t + k)), [a, b, c] = v; if (Math.abs((P[b] - P[a]) * (P[c + 2] - P[a + 2]) - (P[b + 2] - P[a + 2]) * (P[c] - P[a])) < 1e-4) continue;
        for (const i of v) out.push(P[i] + x, P[i + 1] + z, P[i + 2] - y);
      }
      return { position: out, index: { length: out.length / 3 } };
    });
    for (const b of bufs) b.index = Uint32Array.from({ length: b.index.length }, (_, i) => i);
    return topOf(bufs, 3);
  };
  return {
    add: (q) => { all.add(q); return q; }, drop: (q) => { all.delete(q); },
    at(x, y) { let h = null; for (const q of all) if (x >= q.box[0] && x <= q.box[2] && y >= q.box[1] && y <= q.box[3]) h = Math.max(h ?? -Infinity, (q.top ||= grid(q))(x, y)); return h; },
  };
}
/** For add(): a drawn geometry standing at {x, y, g}. */
export function piece(g, { x = 0, y = 0, g: z = 0 } = {}) {
  g.boundingBox || g.computeBoundingBox(); const b = g.boundingBox, position = g.attributes.position.array, index = g.index?.array; // (the arrays themselves: the geometry may leave the processor's side once it is on the card)
  return { box: [b.min.x + x, y - b.max.z, b.max.x + x, y - b.min.z], tris: () => [{ position, index, x, y, z }] };
}
