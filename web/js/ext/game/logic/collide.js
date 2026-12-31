// The role-play's collisions (G1): buildings as obstacles and occluders, and a ring's oriented box (logic.js re-exports them).
import { heightOf } from "../logic.js";

// --- G1: buildings as obstacles (walking) and as occluders (the camera) ---------------------------------------------
const NEAR = 1; // m round a building in which a cell lists it (the ray looks into one cell a step: a wall on a cell's edge was seen from inside that cell alone, and the camera stood 5 cm from it)
/**
 * A grid over the footprints rows [h_dm, src, x0, y0, …] (cell m): hit(x, y, r) → does a circle of radius r touch a
 * building; ray(ax, ay, az, bx, by, bz) → the share 0..1 of the segment before it first enters a building below its
 * roof (1 = clear), or passes within r0 (at its start) … r1 m (at its end) of one (up to NEAR). Heights from heightOf, so the default-height ones block too.
 * how: {level(row) → its roof as drawn, m in the scene; base(x, y) → the ground there, which the heights of top() and ray() are over; shaped(row): its roof is no flat
 *  block, ask shape(x, y) (world/shaped.js)}: a house stands level on a slope, so one height over the ground of the place does not do. Without: flat land at 0.
 */
export function blocker(rows, half, cell = 10, tags = null, how = null) {
  // (typed and flat: a cell list per 10 m was ~160k arrays, mostly empty, and a box object per building; the scene keeps
  // this all its life) cells: CSR (at[c]..at[c + 1] into ks); boxes and heights per building k; the
  // rings one flat array from rs[k] to rs[k + 1]
  const n = Math.max(1, Math.ceil((2 * half + 2 * cell) / cell)), o = half + cell;
  const ci = (v) => Math.max(0, Math.min(n - 1, Math.floor((v + o) / cell)));
  const use = rows.filter((row) => row.length >= 8), N = use.length;
  const bb = new Float64Array(4 * N), bh = new Float64Array(N), lv = how?.level ? new Float64Array(N) : bh, sh = how?.shape ? new Uint8Array(N) : null, base = how?.base || (() => 0), sr = new Int16Array(N), rs = new Uint32Array(N + 1), at = new Uint32Array(n * n + 1);
  let nr = 0;
  use.forEach((row, k) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 2; i + 1 < row.length; i += 2) { x0 = Math.min(x0, row[i]); x1 = Math.max(x1, row[i]); y0 = Math.min(y0, row[i + 1]); y1 = Math.max(y1, row[i + 1]); }
    bb[4 * k] = x0; bb[4 * k + 1] = y0; bb[4 * k + 2] = x1; bb[4 * k + 3] = y1; bh[k] = heightOf(row); if (how?.level) lv[k] = how.level(row); if (sh) sh[k] = how.shaped(row) ? 1 : 0; sr[k] = row.posts ? -1 : row[1]; // (-1: on posts over the water)
    nr += row.length - 2; rs[k + 1] = nr;
    for (let j = ci(y0 - NEAR); j <= ci(y1 + NEAR); j++) for (let i = ci(x0 - NEAR); i <= ci(x1 + NEAR); i++) at[j * n + i + 1]++;
  });
  for (let c = 0; c < n * n; c++) at[c + 1] += at[c];
  const ks = new Uint32Array(at[n * n]), fill = at.slice(0, n * n), R = new Float64Array(nr);
  use.forEach((row, k) => {
    for (let i = 2; i < row.length; i++) R[rs[k] + i - 2] = row[i];
    for (let j = ci(bb[4 * k + 1] - NEAR); j <= ci(bb[4 * k + 3] + NEAR); j++) for (let i = ci(bb[4 * k] - NEAR); i <= ci(bb[4 * k + 2] + NEAR); i++) ks[fill[j * n + i]++] = k;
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
  /** The roof of k at (x, y) as it is drawn; where a shaped one has nothing over the point (a court), the ground; not drawn yet: its height. */
  const over = (k, x, y) => { const h = sh?.[k] ? how.shape(x, y) : null; return h == null ? lv[k] : Math.max(h, base(x, y)); };
  const ray = (ax, ay, az, bx, by, bz, ...q) => rayAt(ax, ay, az + base(ax, ay), bx, by, bz + base(bx, by), ...q);
  /** ray with its heights in the scene, not over the ground. */
  function rayAt(ax, ay, az, bx, by, bz, stepM = 0.8, r0 = 0, r1 = r0) {
    const L = Math.hypot(bx - ax, by - ay, bz - az), steps = Math.max(1, Math.ceil(L / stepM)); // (its whole length: a steep one stepped over a thin building)
    for (let s = 1; s <= steps; s++) {
      const f = s / steps, x = ax + (bx - ax) * f, y = ay + (by - ay) * f, z = az + (bz - az) * f, r = r0 + (r1 - r0) * f;
      for (let q = at[ci(y) * n + ci(x)], qe = at[ci(y) * n + ci(x) + 1]; q < qe; q++) {
        const k = ks[q];
        if ((sh?.[k] || z < lv[k]) && x + r >= bb[4 * k] && x - r <= bb[4 * k + 2] && y + r >= bb[4 * k + 1] && y - r <= bb[4 * k + 3] && (inRing(k, x, y) || (r && edgeD2(k, x, y) < r * r)) && z < over(k, x, y)) return (s - 1) / steps;
      }
    }
    return 1;
  }
  /** The highest roof a circle of radius r at (x, y) touches over the ground there (0: none), the floor a jump lands on. */
  const top = (x, y, r = 0.4) => { const h = roof(x, y, r); return h === -Infinity ? 0 : Math.max(0, h - base(x, y)); };
  /** That roof's height in the scene (−Infinity: none). A sloped one: at (x, y) itself. */
  function roof(x, y, r = 0.4) {
    stamp++;
    let h = -Infinity;
    for (let j = ci(y - r); j <= ci(y + r); j++) for (let i = ci(x - r); i <= ci(x + r); i++) for (let q = at[j * n + i], qe = at[j * n + i + 1]; q < qe; q++) {
      const k = ks[q];
      if (seen[k] === stamp) continue;
      seen[k] = stamp;
      if ((!sh?.[k] && lv[k] <= h) || x + r < bb[4 * k] || x - r > bb[4 * k + 2] || y + r < bb[4 * k + 1] || y - r > bb[4 * k + 3]) continue;
      if (inRing(k, x, y) || edgeD2(k, x, y) < r * r) h = Math.max(h, over(k, x, y));
    }
    return h;
  }
  /** The nearest wall within r of (x, y), seen from outside: {d, nx, ny (unit, from the wall toward the point),
   *  h (its roof over the ground at (x, y)), top (in the scene)}, else null. */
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
        if (d < r && (!best || d < best.d)) best = { d, nx: ex / (d || 1), ny: ey / (d || 1), k, x: ax + dx * t - (ex / (d || 1)) * 0.1, y: ay + dy * t - (ey / (d || 1)) * 0.1 };
      }
    }
    if (best) { const { k, x: u, y: v, ...o } = best; best = { ...o, top: over(k, u, v) }; best.h = best.top - base(x, y); }
    return best;
  }
  /** The house whose wall is nearest within r of (x, y): {d, a, b (that wall's ends), nx, ny (out of the house), h, ring: [x, y, …], src, tags}, else null (physics/breach.js). */
  function house(x, y, r = 1) {
    let best = null;
    for (let j = ci(y - r); j <= ci(y + r); j++) for (let i = ci(x - r); i <= ci(x + r); i++) for (let q = at[j * n + i], qe = at[j * n + i + 1]; q < qe; q++) {
      const k = ks[q], s0 = rs[k], m = (rs[k + 1] - s0) >> 1; if (x + r < bb[4 * k] || x - r > bb[4 * k + 2] || y + r < bb[4 * k + 1] || y - r > bb[4 * k + 3]) continue;
      for (let a = 0, b = m - 1; a < m; b = a++) {
        const ax = R[s0 + b * 2], ay = R[s0 + b * 2 + 1], dx = R[s0 + a * 2] - ax, dy = R[s0 + a * 2 + 1] - ay, L = Math.hypot(dx, dy); if (L < 0.3) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (L * L))), d = Math.hypot(x - ax - dx * t, y - ay - dy * t); if (d > r || (best && d >= best.d - 1e-6)) continue;
        let nx = dy / L, ny = -dx / L; if (inRing(k, ax + dx / 2 + nx * 0.05, ay + dy / 2 + ny * 0.05)) { nx = -nx; ny = -ny; }
        best = { d, a: [ax, ay], b: [ax + dx, ay + dy], nx, ny, h: bh[k], k };
      }
    }
    return best && { ...best, ring: Array.from(R.subarray(rs[best.k], rs[best.k + 1])), src: sr[best.k], tags };
  }
  return { hit, ray, rayAt, top, roof, wall, house, count: N };
}
/** Move from (x0, y0) toward (x1, y1) without entering a building: the whole step, else slide along x or y, else along what is there, else stay.
 *  Who stands nearer to a wall than r already (shoved there) goes on with the berth they have: along it or away, never nearer than the next smaller one. */
export function slide(x0, y0, x1, y1, hit, r = 0.4) {
  if (hit(x0, y0, r)) r = [0.3, 0.2, 0.1].find((q) => q < r && !hit(x0, y0, q)) ?? r;
  if (!hit(x1, y1, r)) return [x1, y1];
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy), axis = (least) => (Math.abs(dx) > least && !hit(x1, y0, r) ? [x1, y0] : Math.abs(dy) > least && !hit(x0, y1, r) ? [x0, y1] : null);
  const p = axis(d / 4); if (p) return p;
  // (neither gets on: along what stands askew or is round, the way that turns least; dead ahead of a post, aside at half the pace to where the way is
  // open within 0.6 m. Due east at a post the walk stood still for good)
  if (d < 1e-6 || d > 1) return axis(0) || [x0, y0];
  for (let a = 0.2618; a < 1.4; a += 0.2618) for (const t of [a, -a]) {
    const c = Math.cos(a) * Math.cos(t), n = Math.cos(a) * Math.sin(t), x = x0 + dx * c - dy * n, y = y0 + dy * c + dx * n; if (!hit(x, y, r)) return [x, y];
  }
  for (const s of [0.3, -0.3, 0.6, -0.6]) {
    const ux = dx / d, uy = dy / d, a = x0 - uy * s, b = y0 + ux * s, k = (Math.sign(s) * Math.min(d, Math.abs(s))) / 2, x = x0 - uy * k, y = y0 + ux * k;
    if (!hit(x, y, r) && !hit(a, b, r) && !hit(a + ux * 0.5, b + uy * 0.5, r)) return [x, y];
  }
  return axis(0) || [x0, y0];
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

/** Is who stands at (x, y) shut in: no way on foot to more than `most` cells of STEP m, and what stops him is, somewhere, an edge(x, y, r) (what a landmark's
 *  model has beyond the map's outline: systems/landmarks.js lowEdges), not walls(x, y, r) alone (a yard among houses is a place to be)? */
export function shutIn(x, y, walls, edge, r = 0.4, most = 1200) {
  const STEP = 0.5, seen = new Set(["0,0"]), todo = [[0, 0]]; let ours = false;
  while (todo.length) {
    const [i, j] = todo.pop();
    for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
      const k = `${a},${b}`; if (seen.has(k)) continue; const u = x + a * STEP, v = y + b * STEP;
      if (edge(u, v, r)) { ours = true; continue; } if (walls(u, v, r)) continue;
      if (seen.size > most) return false; seen.add(k); todo.push([a, b]);
    }
  }
  return ours;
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
/** Does what stands on a roof (a tower on its podium: one shape, which top() knows at the very point alone) reach over the height z in the scene within r of (x, y)? roof(x, y) → m in
 *  the scene. From (fx, fy), where it is nearer than r already (set down beside it), one goes along it and away. */
export function overHim(roof, x, y, r, z, fx = x, fy = y) {
  const n = (px, py) => { let c = 0; for (let i = 0; i < 8; i++) c += roof(px + r * Math.cos((i * Math.PI) / 4), py + r * Math.sin((i * Math.PI) / 4)) > z; return c; }, c = n(x, y);
  return c > 0 && ((fx === x && fy === y) || c > n(fx, fy));
}
