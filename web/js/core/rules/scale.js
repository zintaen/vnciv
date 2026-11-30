// core/rules/scale.js: sizes follow the zoom.
// core/rules.js collects every family's per-entity RULES (by their order) into its one RULES list.
/**
 * Sizes follow the zoom continuously. frames [{s (scale this frame), sizes {id: px}}] in drawing order (an id: one
 * figure, or one quantile of all figures' sizes); eps: relative tolerance. A violation: a size that changes while the
 * scale holds (a step at the gesture's end), or that changes by more than the scale did (a jump). → [{i, id, why, from, to}]
 */
export function scaleContinuity(frames, eps = 0.03) {
  const out = [];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1], b = frames[i], ds = Math.abs(Math.log(b.s / a.s));
    for (const id of Object.keys(b.sizes)) {
      const u0 = a.sizes[id], u1 = b.sizes[id];
      if (!(u0 > 0 && u1 > 0)) continue;
      const d = Math.abs(Math.log(u1 / u0));
      if (d > ds + eps) out.push({ i, id, why: ds < 1e-4 ? "step at rest" : "jumps past the zoom", from: u0, to: u1 });
    }
  }
  return out;
}
