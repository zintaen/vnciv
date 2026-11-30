// core/scale: the 2D figures' size law (the catalog's scale.symbol_px_by_zoom; scale.test.mjs keeps them equal).
export const SYMBOL_PX_BY_ZOOM = [[8, 1.3], [25, 1.7], [50, 3.3], [75, 4.6], [150, 6.5], [300, 9], [1000, 14]];

/** Css px per true metre at hex radius Rpx (log-log between rows, clamped). */
export function symbolPxPerM(Rpx, t = SYMBOL_PX_BY_ZOOM) {
  if (!(Rpx > t[0][0])) return t[0][1];
  for (let i = 1; i < t.length; i++) if (Rpx <= t[i][0]) {
    const [r0, p0] = t[i - 1], [r1, p1] = t[i], u = Math.log(Rpx / r0) / Math.log(r1 / r0);
    return p0 * (p1 / p0) ** u;
  }
  return t[t.length - 1][1];
}
