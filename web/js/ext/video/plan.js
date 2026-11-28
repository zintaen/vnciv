// Timing of a 15-second video (pure; video.test.mjs checks it in node).
export const FPS = 30;
export const TOTAL_S = 15;
export const END_S = 1.5; // the branded end card
export const CONTENT_FRAMES = Math.round((TOTAL_S - END_S) * FPS); // 405

/** Frames per segment, proportional to `weights`, adding up to exactly `total` (largest remainders get the rest). */
export function planFrames(weights, total = CONTENT_FRAMES) {
  const ws = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 1));
  const sum = ws.reduce((a, b) => a + b, 0);
  const exact = ws.map((w) => (w / sum) * total);
  const out = exact.map(Math.floor);
  let rest = total - out.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]);
  for (let j = 0; rest > 0; j = (j + 1) % order.length, rest--) out[order[j][1]]++;
  return out;
}

/** The virtual-time scale that plays `contentS` seconds of animation in `frames` video frames (ending on the last). */
export const fitScale = (contentS, frames) => Math.max(0.25, contentS / Math.max(1, (frames - 1) / FPS));

/** "vietnam-story-yagi-9x16.mp4": the share PNG's naming (vietnam-<subject>), with the format. */
export const slug = (s) => String(s).replace(/[đĐ]/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const fileName = (subject, fmt) => `vietnam-${slug(subject)}-${fmt}.mp4`;

/** The years a timeline series has any value for (lens_values, else levels: {frame: {code: {year: v}}}), oldest
 *  first: a theme's year-by-year video covers only those (exports: 2024–2025), never years it has no figure for. */
export function seriesYears(series) {
  const ys = new Set();
  for (const by of [series?.lens_values, series?.levels]) {
    for (const lv of Object.values(by || {})) for (const p of Object.values(lv || {}))
      for (const [y, v] of Object.entries(p || {})) if (v != null && Number.isFinite(+v) && /^\d{4}$/.test(y)) ys.add(+y);
    if (ys.size) break;
  }
  return [...ys].sort((a, b) => a - b);
}
