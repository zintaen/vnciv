// The role-play's collisions (G1): buildings as obstacles and occluders, and a ring's oriented box (logic.js re-exports them).
import { heightOf } from "../logic.js";

// --- G1: buildings as obstacles (walking) and as occluders (the camera) ---------------------------------------------
/**
 * A grid over the footprints rows [h_dm, src, x0, y0, …] (cell m): hit(x, y, r) → does a circle of radius r touch a
 * building; ray(ax, ay, az, bx, by, bz) → the share 0..1 of the segment before it first enters a building below its
 * roof (1 = clear), or passes within r0 (at its start) … r1 m (at its end) of one (a cell's own buildings only: well under the cell). Heights from heightOf, so the default-height ones block too.
 */
export function blocker(rows, half, cell = 10) {
  // (typed and flat: a cell list per 10 m was ~160k arrays, mostly empty, and a box object per building; the scene keeps
  // this all its life) cells: CSR (at[c]..at[c + 1] into ks); boxes and heights per building k; the
  // rings one flat array from rs[k] to rs[k + 1]
  const n = Math.max(1, Math.ceil((2 * half + 2 * cell) / cell)), o = half + cell;
  const ci = (v) => Math.max(0, Math.min(n - 1, Math.floor((v + o) / cell)));
  const use = rows.filter((row) => row.length >= 8), N = use.length;
  const bb = new Float64Array(4 * N), bh = new Float64Array(N), rs = new Uint32Array(N + 1), at = new Uint32Array(n * n + 1);
  let nr = 0;
  use.forEach((row, k) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 2; i + 1 < row.length; i += 2) { x0 = Math.min(x0, row[i]); x1 = Math.max(x1, row[i]); y0 = Math.min(y0, row[i + 1]); y1 = Math.max(y1, row[i + 1]); }
    bb[4 * k] = x0; bb[4 * k + 1] = y0; bb[4 * k + 2] = x1; bb[4 * k + 3] = y1; bh[k] = heightOf(row);
    nr += row.length - 2; rs[k + 1] = nr;
    for (let j = ci(y0); j <= ci(y1); j++) for (let i = ci(x0); i <= ci(x1); i++) at[j * n + i + 1]++;
  });
  for (let c = 0; c < n * n; c++) at[c + 1] += at[c];
  const ks = new Uint32Array(at[n * n]), fill = at.slice(0, n * n), R = new Float64Array(nr);
  use.forEach((row, k) => {
    for (let i = 2; i < row.length; i++) R[rs[k] + i - 2] = row[i];
    for (let j = ci(bb[4 * k + 1]); j <= ci(bb[4 * k + 3]); j++) for (let i = ci(bb[4 * k]); i <= ci(bb[4 * k + 2]); i++) ks[fill[j * n + i]++] = k;
  });
  const inRing = (k, x, y) => {
    let c = false;
    const s0 = rs[k], m = (rs[k + 1] - s0) >> 1;
    for (let i = 0, j = m - 1; i < m; j = i++) {
      const xi = R[s0 + i * 2], yi = R[s0 + i * 2 + 1], xj = R[s0 + j * 2], yj = R[s0 + j * 2 + 1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const edgeD2 = (k, x, y) => {
    let best = Infinity;
    const s0 = rs[k], m = (rs[k + 1] - s0) >> 1;
    for (let i = 0, j = m - 1; i < m; j = i++) {
      const ax = R[s0 + j * 2], ay = R[s0 + j * 2 + 1], dx = R[s0 + i * 2] - ax, dy = R[s0 + i * 2 + 1] - ay, L = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)), ex = ax + dx * t - x, ey = ay + dy * t - y;
      best = Math.min(best, ex * ex + ey * ey);
    }
    return best;
  };
  let stamp = 0;
  const seen = new Uint32Array(N);
  function hit(x, y, r = 0.4) {
    stamp++;
    for (let j = ci(y - r); j <= ci(y + r); j++) for (let i = ci(x - r); i <= ci(x + r); i++) for (let q = at[j * n + i], qe = at[j * n + i + 1]; q < qe; q++) {
      const k = ks[q];
      if (seen[k] === stamp) continue;
      seen[k] = stamp;
      if (x + r < bb[4 * k] || x - r > bb[4 * k + 2] || y + r < bb[4 * k + 1] || y - r > bb[4 * k + 3]) continue;
      if (inRing(k, x, y) || edgeD2(k, x, y) < r * r) return true;
    }
    return false;
  }
  function ray(ax, ay, az, bx, by, bz, stepM = 0.8, r0 = 0, r1 = r0) {
    const L = Math.hypot(bx - ax, by - ay, bz - az), steps = Math.max(1, Math.ceil(L / stepM)); // (its whole length: a steep one stepped over a thin building)
    for (let s = 1; s <= steps; s++) {
      const f = s / steps, x = ax + (bx - ax) * f, y = ay + (by - ay) * f, z = az + (bz - az) * f, r = r0 + (r1 - r0) * f;
      for (let q = at[ci(y) * n + ci(x)], qe = at[ci(y) * n + ci(x) + 1]; q < qe; q++) {
        const k = ks[q];
        if (z < bh[k] && x + r >= bb[4 * k] && x - r <= bb[4 * k + 2] && y + r >= bb[4 * k + 1] && y - r <= bb[4 * k + 3] && (inRing(k, x, y) || (r && edgeD2(k, x, y) < r * r))) return (s - 1) / steps;
      }
    }
    return 1;
  }
  /** Fun mode: the highest roof a circle of radius r at (x, y) touches (0: none), the floor a jump lands on. */
  function top(x, y, r = 0.4) {
    stamp++;
    let h = 0;
    for (let j = ci(y - r); j <= ci(y + r); j++) for (let i = ci(x - r); i <= ci(x + r); i++) for (let q = at[j * n + i], qe = at[j * n + i + 1]; q < qe; q++) {
      const k = ks[q];
      if (seen[k] === stamp) continue;
      seen[k] = stamp;
      if (bh[k] <= h || x + r < bb[4 * k] || x - r > bb[4 * k + 2] || y + r < bb[4 * k + 1] || y - r > bb[4 * k + 3]) continue;
      if (inRing(k, x, y) || edgeD2(k, x, y) < r * r) h = bh[k];
    }
    return h;
  }
  /** Fun mode: the nearest wall within r of (x, y), seen from outside: {d, nx, ny (unit, from the wall toward the point),
   *  h (its roof)}, else null. */
  function wall(x, y, r = 1) {
    stamp++;
    let best = null;
    for (let j = ci(y - r); j <= ci(y + r); j++) for (let i = ci(x - r); i <= ci(x + r); i++) for (let q = at[j * n + i], qe = at[j * n + i + 1]; q < qe; q++) {
      const k = ks[q];
      if (seen[k] === stamp) continue;
      seen[k] = stamp;
      if (x + r < bb[4 * k] || x - r > bb[4 * k + 2] || y + r < bb[4 * k + 1] || y - r > bb[4 * k + 3] || inRing(k, x, y)) continue;
      const s0 = rs[k], m = (rs[k + 1] - s0) >> 1;
      for (let a = 0, b = m - 1; a < m; b = a++) {
        const ax = R[s0 + b * 2], ay = R[s0 + b * 2 + 1], dx = R[s0 + a * 2] - ax, dy = R[s0 + a * 2 + 1] - ay, L = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)), ex = x - ax - dx * t, ey = y - ay - dy * t, d = Math.hypot(ex, ey);
        if (d < r && (!best || d < best.d)) best = { d, nx: ex / (d || 1), ny: ey / (d || 1), h: bh[k] };
      }
    }
    return best;
  }
  return { hit, ray, top, wall, count: N };
}
/** Move from (x0, y0) toward (x1, y1) without entering a building: the whole step, else slide along x or y, else stay. */
export function slide(x0, y0, x1, y1, hit, r = 0.4) {
  if (!hit(x1, y1, r)) return [x1, y1];
  if (!hit(x1, y0, r)) return [x1, y0];
  if (!hit(x0, y1, r)) return [x0, y1];
  return [x0, y0];
}
/** The free point nearest (x, y) on a growing spiral (a start that falls inside a building), else (x, y). */
export function freeSpot(x, y, hit, r = 0.5) {
  if (!hit(x, y, r)) return [x, y];
  for (let d = 1.5; d < 120; d += 1.5) for (let a = 0; a < 16; a++) {
    const px = x + Math.cos((a / 16) * 6.2832) * d, py = y + Math.sin((a / 16) * 6.2832) * d;
    if (!hit(px, py, r)) return [px, py];
  }
  return [x, y];
}

/** Oriented box of a ring (flat [x0, y0, …]) by its longest edge: {cx, cy, ux, uy (long axis), L (long), W (short)}. */
export function obb(ring) {
  const m = ring.length >> 1;
  let best = 0, ux = 1, uy = 0;
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m, dx = ring[j * 2] - ring[i * 2], dy = ring[j * 2 + 1] - ring[i * 2 + 1], d = Math.hypot(dx, dy);
    if (d > best) { best = d; ux = dx / d; uy = dy / d; }
  }
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (let i = 0; i < m; i++) {
    const x = ring[i * 2], y = ring[i * 2 + 1], a = x * ux + y * uy, b = -x * uy + y * ux;
    a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
  }
  let L = a1 - a0, W = b1 - b0, am = (a0 + a1) / 2, bm = (b0 + b1) / 2;
  const cx = am * ux - bm * uy, cy = am * uy + bm * ux;
  if (W > L) { [L, W] = [W, L]; [ux, uy] = [-uy, ux]; }
  return { cx, cy, ux, uy, L, W };
}
