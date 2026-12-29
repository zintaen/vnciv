// The curve of a country road through the points its line is told by: on a pass they lie 5 to 10 m apart with 20 to 40 degrees at each, and the road was a chain of straight pieces.
export const OFF_M = 0.5; // m the curve leaves the told line at the most
/** The row [cls, x0, y0, …] with points between: a cubic from point to point along the direction halfway between the two pieces that meet there; every told point stays (streets join there).
 *  Under 6 degrees nothing is added, at a corner of over 75 (a turn into another street, not a bend) it stays one. A row without bends is returned as it is. */
export function curved(r) {
  const n = (r.length - 1) >> 1, D = [], turn = new Float64Array(n); if (n < 3) return r;
  for (let i = 0; i + 1 < n; i++) { const dx = r[2 * i + 3] - r[2 * i + 1], dy = r[2 * i + 4] - r[2 * i + 2], L = Math.hypot(dx, dy); D.push([L > 0.05 ? Math.atan2(dy, dx) : (D.at(-1)?.[0] ?? 0), L]); }
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI)); let any = false;
  for (let i = 1; i + 1 < n; i++) { const a = wrap(D[i][0] - D[i - 1][0]); if (Math.abs(a) > 0.105 && Math.abs(a) < 1.31) { turn[i] = a; any = true; } } if (!any) return r;
  const out = [r[0], r[1], r[2]];
  for (let i = 0; i + 1 < n; i++) {
    const [h, L] = D[i], a = -turn[i] / 2, b = turn[i + 1] / 2, x = r[2 * i + 1], y = r[2 * i + 2], X = r[2 * i + 3], Y = r[2 * i + 4], m = Math.min(Math.floor(L / 1.2), Math.ceil((Math.abs(a) + Math.abs(b)) / 0.12));
    if (m > 1) { // (b against a: an S)
      const ta = Math.tan(a), tb = Math.tan(b), c = Math.cos(h), s = Math.sin(h), V = Array.from({ length: m - 1 }, (_, j) => { const t = (j + 1) / m; return L * (ta * t * (1 - t) * (1 - t) - tb * t * t * (1 - t)); }), k = Math.min(1, OFF_M / (Math.max(...V.map(Math.abs)) || 1));
      V.forEach((v, j) => { const u = ((j + 1) / m) * L; out.push(x + c * u - s * v * k, y + s * u + c * v * k); });
    }
    out.push(X, Y);
  }
  return Object.assign(out, Object.fromEntries(Object.entries(r).filter(([q]) => !(+q >= 0))));
}
