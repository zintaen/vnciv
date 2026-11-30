// Role-play look: which LOD level of an asset to draw (web/assets/game/lod.json, made by tools/lod.py; pure, node-tested
// in tier.test.mjs). The rule is the manifest's: a level is used while the asset's bounding-sphere diameter covers at
// least its `screen` fraction of the view height, the fractions scaled down by viewH / refViewH on smaller views;
// the clean tier draws one level coarser (lodBias 1).
//
//   const lv = lodLevel(man.assets.lm_ducba, {dist, fovY, viewH, tier: "clean", refViewH: man.budgets.refViewH})
//   → the entry of lods[] to draw ({level, file, tris, …})
//   lodBands(entry, {fovY, viewH, tier, minD}) → [{level, from, to}] in metres from the camera (lodLevel's rule; no edge
//   nearer than minD)
//   lodFade(band, w) → [in0, in1, out0, out1]: the dithered crossfade (assets.js kitPatch reads it as "lodF")

/** entry = lod.json assets[name]; dist = metres from the camera; fovY in radians; viewH in CSS px. */
export function lodLevel(entry, { dist, fovY, viewH, tier = "real", refViewH = 1080 }) {
  const lods = entry.lods, frac = (2 * entry.radius) / (2 * Math.max(dist, 1e-3) * Math.tan(fovY / 2)), k = Math.min(1, viewH / refViewH);
  let i = lods.findIndex((l) => frac >= l.screen * k);
  if (i < 0) i = lods.length - 1;
  return lods[Math.min(lods.length - 1, i + (tier === "clean" ? 1 : 0))];
}

/** The distance bands of lodLevel: [{level, from, to}] nearest first (to = Infinity for the last). */
export function lodBands(entry, { fovY, viewH, tier = "real", refViewH = 1080, minD = 0 }) {
  const lods = entry.lods, k = Math.min(1, viewH / refViewH), t = Math.tan(fovY / 2), n = lods.length;
  // lods[j] (real) from D(j-1) to D(j): D(j) = the distance where the diameter covers lods[j].screen
  // (minD: no edge nearer than this: a crossfade right in front of the camera shows its dither)
  const D = (j) => (j < 0 ? 0 : j >= n - 1 || !(lods[j].screen > 0) ? Infinity : Math.max(minD, entry.radius / (lods[j].screen * k * t)));
  const out = [];
  for (let j = 0; j < n; j++) {
    const e = lods[Math.min(n - 1, j + (tier === "clean" ? 1 : 0))], from = D(j - 1), to = D(j);
    if (!(to > from)) continue;
    const last = out[out.length - 1];
    if (last && last.level === e.level) last.to = to; else out.push({ level: e.level, from, to });
  }
  return out;
}

/** A band's crossfade over ±w × its edges (±3 %: a narrow band, and assets.js lodRest settles it at rest): [in0, in1, out0, out1] (0 = no fade at that end). */
export const lodFade = (b, w = 0.03) => [b.from > 0 ? b.from * (1 - w) : 0, b.from > 0 ? b.from * (1 + w) : 0, isFinite(b.to) ? b.to * (1 - w) : 0, isFinite(b.to) ? b.to * (1 + w) : 0];
