// Far-zoom pulses shared by flows, land and people (owner, 2026-11-29: the country must read as alive at the national
// view, not only up close): soft glows and thin rings in css px, so they keep their size however far out the map is,
// fading out as the close-up detail (cranes, plumes, people) takes over. Sprites are painted once per colour. By day
// glows are tints drawn over the map (added light would bleach a city into a white blob), by night added light.

export const FAR = [5, 14]; // hex radius in css px: full strength below FAR[0], gone from FAR[1]
export const farAmount = (Rpx) => Math.max(0, Math.min(1, (FAR[1] - Rpx) / (FAR[1] - FAR[0])));

const sprites = new Map();
/** A 64 px radial glow in colour hex ("#rrggbb"), painted once. */
export function glowSprite(hex) {
  let c = sprites.get(hex);
  if (c) return c;
  c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  const n = parseInt(hex.slice(1), 16), rgb = `${n >> 16},${(n >> 8) & 255},${n & 255}`;
  r.addColorStop(0, `rgba(${rgb},0.9)`); r.addColorStop(0.35, `rgba(${rgb},0.4)`); r.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  sprites.set(hex, c);
  return c;
}

/** A pulse's phase 0..1 at time tm (s) for period T (s) and a per-place offset ph (0..1). */
export const phase = (tm, T, ph) => { const p = tm / T + ph; return p - Math.floor(p); };

// One "ping" ring per place, batched in 3 alpha bands: rings(ctx, n, X, Y, P, R, colour, alpha, dpr) strokes, for each
// k < n, a circle at css px (X[k], Y[k]) of radius R[k] × P[k] whose alpha falls as P[k] (0..1) grows.
export function rings(ctx, n, X, Y, P, R, colour, alpha, dpr) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1.2;
  for (let band = 0; band < 3; band++) {
    ctx.beginPath();
    let any = false;
    for (let k = 0; k < n; k++) {
      const p = P[k];
      if (Math.min(2, Math.floor(p * 3)) !== band) continue;
      const r = 2 + R[k] * p;
      ctx.moveTo(X[k] + r, Y[k]); ctx.arc(X[k], Y[k], r, 0, 6.2832);
      any = true;
    }
    if (any) { ctx.globalAlpha = alpha * (0.8 - 0.3 * band); ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
}
