// Marching ants: the focused region's outline (province, commune) in black and white dashes moving along it (owner,
// 2026-12-03), drawn by the per-frame overlays over the cached map; main.js "selection-flow" asks for the frames while
// ants.on (the ambient cap; none unfocused or with Effects off, where the dashes stand still).
import { reducedMotion } from "../../app/motion.js";

const DASH = 4, SPEED = 16; // css px; css px a second
// The width eases with the zoom (owner, 2026-12-04): 2.5 css px at the country and region zooms (scale ≤ 3.2), on a log
// scale down to 1.5 close up (scale ≥ 12), where the fine borders it rides are thin.
export const antsWidth = (s) => 2.5 - Math.min(1, Math.max(0, Math.log(s / 3.2) / Math.log(12 / 3.2)));
const focus = new Set();

export const ants = {
  focus(fn) { focus.add(fn); },
  get on() { for (const f of focus) if (f()) return true; return false; },
  // (tools/regress/checks/240_ants.py: the last dash offset and width, css px, and the strokes so far)
  offset: 0, width: 0, n: 0,
};

/** Stroke P (world transform, scale s) as ants, width × k; now: the clock (ms), or -1 still (a share image). */
export function strokeAnts(ctx, P, s, k = 1, now = performance.now()) {
  const off = now >= 0 && !reducedMotion.matches ? ((now / 1000) * SPEED) % (2 * DASH) : 0;
  ants.offset = off;
  ants.width = antsWidth(s);
  ants.n++;
  ctx.setLineDash([]);
  ctx.lineWidth = (k * antsWidth(s)) / s;
  ctx.strokeStyle = "#000";
  ctx.stroke(P);
  const cap = ctx.lineCap;
  ctx.lineCap = "butt"; // (round caps would eat into the black)
  ctx.setLineDash([DASH / s, DASH / s]);
  ctx.lineDashOffset = -off / s;
  ctx.strokeStyle = "#fff";
  ctx.stroke(P);
  ctx.setLineDash([]);
  ctx.lineCap = cap;
}
