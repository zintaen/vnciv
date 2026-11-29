// Flora & seasons (phase N1): pure rules for how web/data/flora.json should look and move on the 2D atlas and in the
// role-play mode (no DOM, no install(): the wiring stream builds the layer on stream K's base). flora.test.mjs checks
// them in node against the data. Months, places and numbers come from flora.json (its rules and sources say how);
// colours, fades, densities and the sprite / kit choices below are presentation, not data.

/** Fractional month 0 ≤ mf < 12 in Vietnam time (UTC+7): 0 = 1 January 00:00, 11.5 ≈ mid-December. */
export function monthFrac(ms) {
  const d = new Date(ms + 7 * 3600e3);
  const y = d.getUTCFullYear(), m = d.getUTCMonth();
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return m + (d.getUTCDate() - 1 + d.getUTCHours() / 24) / days;
}

/** Index of a hex in a {cells: [...]} block (cells are sorted ascending), −1 if absent. */
export function cellIndex(block, cell) {
  const a = block.cells;
  let lo = 0, hi = a.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid] === cell) return mid;
    if (a[mid] < cell) lo = mid + 1; else hi = mid - 1;
  }
  return -1;
}

// --- seasonal greenness (ndvi) ------------------------------------------------------------------------------------------
/** NDVI × 100 of a land hex at month mf, linear between mid-months (the monthly means sit at the middle of each month),
 * wrapping over the new year; a missing month borrows its nearest neighbour. null if the hex has no value at all. */
export function ndviAt(row, mf) {
  if (!row || row.every((v) => v == null)) return null;
  const val = (m) => {
    for (let d = 0; d <= 6; d++) {
      const a = row[(m + d) % 12], b = row[(m - d + 12) % 12];
      if (a != null) return a;
      if (b != null) return b;
    }
    return null;
  };
  const t = mf - 0.5, m0 = Math.floor(t), f = t - m0;
  const a = val((m0 + 12) % 12), b = val((m0 + 13) % 12);
  return a + (b - a) * f;
}

/** Greenness ramp (6 stops, NDVI × 100 at 10, 25, 40, 55, 70, 85): dry brown → deep green. Presentation only. */
export const GREEN_RAMP = ["#b9a57a", "#c3b77c", "#a7b766", "#7ea455", "#558c45", "#336f37"];
const STOPS = [10, 25, 40, 55, 70, 85];
const hex2 = (n) => Math.round(n).toString(16).padStart(2, "0");
export function greenColor(v) {
  if (v == null) return null;
  const x = Math.max(STOPS[0], Math.min(STOPS.at(-1), v));
  let i = 0;
  while (i < STOPS.length - 2 && x > STOPS[i + 1]) i++;
  const f = (x - STOPS[i]) / (STOPS[i + 1] - STOPS[i]);
  const c0 = GREEN_RAMP[i], c1 = GREEN_RAMP[i + 1];
  let out = "#";
  for (let k = 1; k < 7; k += 2) out += hex2(parseInt(c0.slice(k, k + 2), 16) * (1 - f) + parseInt(c1.slice(k, k + 2), 16) * f);
  return out;
}
/** How far a hex is from its own greenest month: 0 = at its lowest, 1 = at its peak (drives the "greening" tint
 * strength, so the dry-season Central Highlands visibly brown and green again while evergreen forest barely moves). */
export function greenPhase(row, mf) {
  const vals = row?.filter((v) => v != null);
  if (!vals?.length) return null;
  const lo = Math.min(...vals), hi = Math.max(...vals), v = ndviAt(row, mf);
  return hi - lo < 1 ? 1 : (v - lo) / (hi - lo);
}

// --- flower and fruit seasons ---------------------------------------------------------------------------------------
/** 0..1 bloom level of a sight at month mf: 1 through its quoted months, fading in over the half month before and out
 * over the half month after (no popping). Months wrap over the new year ([11, 12, 1] works). */
export function bloomLevel(months, mf, fade = 0.5) {
  if (!months?.length) return 0;
  let best = 0;
  for (const m of months) {
    // distance (in months) from mf to the month interval [m−1, m)
    const a = m - 1, b = m;
    for (const x of [mf - 12, mf, mf + 12]) {
      const d = x < a ? a - x : x > b ? x - b : 0;
      best = Math.max(best, d === 0 ? 1 : Math.max(0, 1 - d / fade));
    }
  }
  return best;
}
/** Sights in season at mf (level > 0), most in bloom first. */
export function activeSights(sights, mf) {
  return sights.map((s) => ({ s, level: bloomLevel(s.months, mf) })).filter((o) => o.level > 0).sort((p, q) => q.level - p.level);
}

// --- crops ----------------------------------------------------------------------------------------------------------
/** {crop, ha, share} of the largest crop of a crop row (flora.crops.ha[i] in flora.crops.names order). */
export function mainCrop(names, haRow) {
  let k = 0, tot = 0;
  haRow.forEach((v, i) => { tot += v; if (v > haRow[k]) k = i; });
  return tot > 0 ? { crop: names[k], ha: haRow[k], share: haRow[k] / tot } : null;
}

// --- density (sprites per hex; illustrative counts scaled from the data) ---------------------------------------------
/** Hex area of the map: 5 km radius → 3√3/2 · 25 km² ≈ 64.95 km² = 6,495 ha. */
export const HEX_HA = 1.5 * Math.sqrt(3) * 25 * 100;
/** Sprites to scatter in a hex for a cover of `ha` hectares: 0 under 1 ha, then √-scaled, capped (keeps 2D cheap). */
export function scatterCount(ha, cap = 12) {
  if (!(ha >= 1)) return 0;
  return Math.max(1, Math.min(cap, Math.round(cap * Math.sqrt(Math.min(1, ha / HEX_HA)))));
}
/** Mangrove trend of a hex: (2020 − 1996) / max(1996, 2020), −1 … 1 (lost … new). */
export const mangroveTrend = (ha96, ha20) => (Math.max(ha96, ha20) > 0 ? (ha20 - ha96) / Math.max(ha96, ha20) : 0);

// --- level of detail: screen pixels per hex radius (same scale as ext/wildlife: MID 6, NEAR 30) ----------------------
export const ZOOM = {
  greenTint: 0,     // NDVI tint of land hexes: every zoom (a cached static layer, redrawn when the month changes)
  forestNumbers: 0, // province forest cover in the Almanac / hex card: every zoom
  crops: 6,         // crop sprites per hex from MID zoom
  mangroves: 6,     // mangrove clumps from MID zoom
  sights: 3,        // flower / fruit markers from a regional zoom
  trees: 30,        // OSM single trees and landmark trees from NEAR zoom (street level)
};
export const visible = (layer, Rpx) => Rpx >= ZOOM[layer];

// --- what the wiring stream must draw with ----------------------------------------------------------------------------
/** 2D atlas sprite kinds needed (none of them exists yet in web/data/sprites.json; to render in Blender like the rest). */
export const SPRITES_2D = {
  mangrove: "low dark-green mangrove clump on stilt roots, at the water's edge",
  rice: "paddy tile in 5 states: flooded, transplanted (light green), green, ripe (gold), stubble (living.json riceStage)",
  coffee: "coffee shrub rows (dark glossy green; white blossom variant for the flowering months, if a sight says so)",
  tea: "rounded tea bush rows on a slope",
  sugarcane: "tall sugarcane clump",
  cassava: "cassava shrub",
  maize: "maize stalks (green / dry variant)",
  coconut: "coconut palm (the 3D kit has palm_coconut)",
  banana: "banana plant",
  tropical_fruit: "round fruit tree (orchard), with a fruit-colour variant",
  vegetables: "vegetable beds",
  street_tree: "round-crowned street tree (the 3D kit has tree_bang / tree_dau / tree_sao)",
  landmark_tree: "large banyan-like tree with an aerial-root skirt (landmark trees)",
  blossom_white: "white blossom canopy (hoa ban, mận, cải trắng)",
  blossom_pink: "pink blossom canopy (đào, mai anh đào, tam giác mạch)",
  blossom_red: "red flame canopy (phượng)",
  blossom_yellow: "yellow canopy (dã quỳ, hoa sưa)",
  blossom_purple: "purple canopy (bằng lăng)",
  fields_gold: "terraced fields gold (ripe rice)",
};
/** Role-play 3D kit: what exists (web/assets/game/kit.json) and what is missing. */
export const KIT_3D = {
  existing: ["tree_bang", "tree_dau", "tree_sao", "palm_coconut", "palm_royal", "bamboo_clump", "pot_plant", "planter_box"],
  needed: ["mangrove_clump", "tea_bush_row", "coffee_shrub", "rubber_tree_row", "rice_paddy_patch (5 stages)",
           "banyan_landmark", "blossom_tree (white / pink / red / yellow / purple material variants)", "banana_plant",
           "sugarcane_clump"],
};
