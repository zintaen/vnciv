// Travel times over the hex graph (pure; used by worker.js, by index.js when a worker is unavailable, and by
// iso.test.mjs). A step to a neighbouring hex goes at the best speed it allows: along an infrastructure.json road link
// at that class's speed (0 expressway, 1 national road; null = not allowed in this mode), else between two land hexes
// of Vietnam (owner >= 0) at the local speed. Foreign land is never entered; water only along a road link (bridges).
import { makeGrid } from "../../hex.js";

/** {grid: {radius, cols, rows}, owner: int[], roads: [[a, b, cls, name]], start: cell, sp: {expressway, national, local}
 *  (km/h, null = not allowed), stepKm, maxMin} → Float32Array minutes per cell (Infinity = beyond maxMin / unreachable). */
export function travelTimes({ grid, owner, roads, start, sp, stepKm, maxMin = 240 }) {
  const g = makeGrid(grid), n = g.size;
  const cls = [sp.expressway, sp.national];
  const link = new Map(); // a * n + b → best usable road speed
  for (const [a, b, c] of roads) {
    const v = cls[c];
    if (!v) continue;
    for (const k of [a * n + b, b * n + a]) if (!(link.get(k) >= v)) link.set(k, v);
  }
  const T = new Float32Array(n).fill(Infinity);
  if (!(start >= 0 && start < n) || owner[start] === -2) return T;
  // binary min-heap of (time, cell)
  let hk = new Float32Array(1024), hv = new Int32Array(1024), hn = 0;
  const push = (k, v) => {
    if (hn === hk.length) { const k2 = new Float32Array(hn * 2), v2 = new Int32Array(hn * 2); k2.set(hk); v2.set(hv); hk = k2; hv = v2; }
    let i = hn++;
    while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; }
    hk[i] = k; hv[i] = v;
  };
  const pop = () => {
    const v = hv[0], k = hk[--hn], last = hv[hn];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= hn) break;
      if (c + 1 < hn && hk[c + 1] < hk[c]) c++;
      if (hk[c] >= k) break;
      hk[i] = hk[c]; hv[i] = hv[c]; i = c;
    }
    hk[i] = k; hv[i] = last;
    return v;
  };
  T[start] = 0;
  push(0, start);
  const local = sp.local;
  while (hn) {
    const t0 = hk[0], i = pop();
    if (t0 > T[i]) continue;
    for (let d = 0; d < 6; d++) {
      const j = g.neighbour(i, d);
      if (j < 0 || owner[j] === -2) continue;
      let v = link.get(i * n + j) || 0;
      if (local > v && owner[i] >= 0 && owner[j] >= 0) v = local;
      if (!v) continue;
      const t = t0 + (stepKm / v) * 60;
      if (t < T[j] && t <= maxMin) { T[j] = t; push(t, j); }
    }
  }
  return T;
}
