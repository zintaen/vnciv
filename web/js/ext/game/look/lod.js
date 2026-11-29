// Role-play look: which LOD level of an asset to draw (web/assets/game/lod.json, made by tools/lod.py; pure, node-tested
// in tier.test.mjs). The rule is the manifest's: a level is used while the asset's bounding-sphere diameter covers at
// least its `screen` fraction of the view height, the fractions scaled down by viewH / refViewH on smaller views;
// the clean tier draws one level coarser (lodBias 1).
//
//   const lv = lodLevel(man.assets.lm_ducba, {dist, fovY, viewH, tier: "clean", refViewH: man.budgets.refViewH})
//   → the entry of lods[] to draw ({level, file, tris, …})

/** entry = lod.json assets[name]; dist = metres from the camera; fovY in radians; viewH in CSS px. */
export function lodLevel(entry, { dist, fovY, viewH, tier = "real", refViewH = 1080 }) {
  const lods = entry.lods, frac = (2 * entry.radius) / (2 * Math.max(dist, 1e-3) * Math.tan(fovY / 2)), k = Math.min(1, viewH / refViewH);
  let i = lods.findIndex((l) => frac >= l.screen * k);
  if (i < 0) i = lods.length - 1;
  return lods[Math.min(lods.length - 1, i + (tier === "clean" ? 1 : 0))];
}
