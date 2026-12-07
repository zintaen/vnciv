// The map's five zoom tiers (owner, 2026-12-06: "5 tiers, one style"), by the camera's scale s (css px per map unit,
// 200 m): each a name (vi, en), its upper bound and the scale the zoom buttons and the +/− keys land on (rep). The
// home view is the country's own (rep: the fitted scale, never past the tier's bound).
export const TIERS = [
  { id: "country", vi: "Quốc gia", en: "Country", to: 0.4, rep: 0.2 },
  { id: "region", vi: "Vùng", en: "Region", to: 1.5, rep: 0.8 },
  { id: "province", vi: "Tỉnh", en: "Province", to: 6, rep: 3 },
  { id: "city", vi: "Thành phố", en: "City", to: 30, rep: 13 },
  { id: "street", vi: "Phố", en: "Street", to: Infinity, rep: 40 },
];

/** The tier index of scale s. */
export const tierOf = (s) => TIERS.findIndex((t) => s < t.to);

/** The scale tier i's button lands on: the home view for the country (cam.fitScale, under the bound). */
export const repOf = (i, cam) => (i === 0 && cam?.fitScale > 0 ? Math.min(cam.fitScale, TIERS[0].to * 0.95) : TIERS[i].rep);

/**
 * The scale one tier in (dir 1) or out (dir −1) from where the camera is going (a zoom already easing counts from its
 * target, so two presses go two tiers), clamped to the camera's limits; null at either end.
 */
export function stepScale(cam, dir) {
  const s = cam.zoomTarget?.scale ?? cam.scale, i = tierOf(s) + dir;
  if (i < 0 || i >= TIERS.length) return null;
  const to = cam.clampScale ? cam.clampScale(repOf(i, cam)) : repOf(i, cam);
  return Math.abs(Math.log(to / s)) < 1e-3 ? null : to;
}

/** A scale bar for scale s: the longest round length (1, 2 or 5 × 10ⁿ m) at most maxPx css px → {m, px, label}. */
export function scaleBar(s, maxPx = 96) {
  const mPerPx = 200 / s, raw = mPerPx * maxPx, p = 10 ** Math.floor(Math.log10(raw));
  const m = [5, 2, 1].map((k) => k * p).find((v) => v <= raw) ?? p;
  return { m, px: m / mPerPx, label: m >= 1000 ? `${+(m / 1000).toFixed(1)} km` : `${m} m` };
}
