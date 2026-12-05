// Seasons on the cached static map (static layers: re-rendered only when the month changes, never per frame):
//   rice paddies take the colour of the month's crop stage by region (living.json rice + crop_calendar)
//   the Mekong flood season (mùa nước nổi) spreads water over the delta's low-lying hexes (living.json flood):
//   illustrative of the season, not a forecast or a flood map.
import { hexAt } from "../../render/art/lod.js";
import { smoothRegions } from "../../render/art/base.js";
import { riceStage } from "./calendar.js";

import { STAGE_COLOR } from "../../core/clock.js";
export { STAGE_COLOR };

export function createSeasons(app, L, getMonth) {
  const grid = app.w.grid, R = grid.R;
  const rice = L.rice, regions = L.crop_calendar.regions;
  const regionIds = Object.keys(regions);
  const riceIdx = new Map(rice.cells.map((c, k) => [c, k]));
  const flood = L.flood, floodIdx = new Map(flood.cells.map((c, k) => [c, k]));

  const stageOf = (m) => regionIds.map((id) => riceStage(regions[id].seasons, m));
  const floodLevel = (m) => flood.months?.[String(m)] ?? 0;

  const inView = (o) => o.cells; // visible cells (the map's own culling)
  // With the seamless base map (render/art/base.js, terrain view) each region × band is one soft-edged area instead of
  // a mosaic of hexes (phase K); keys depend only on the data, so the outlines are built once.
  // A cell whose key no neighbour shares takes its neighbours' most common key, or none (loop 2D: a lone rice hex
  // smoothed alone is a hard round disc of tint, 19 of the 889 rice hexes; a lone band one a darker disc in its field).
  const despeckle = (cells, keyOf) => {
    const K = new Map(cells.map((i) => [i, keyOf(i)]));
    for (let pass = 0, moved = 1; moved && pass < 8; pass++) {
      moved = 0;
      for (const [i, k] of K) {
        if (k == null) continue;
        const c = new Map();
        let shared = false;
        for (let d = 0; d < 6 && !shared; d++) { const q = K.get(grid.neighbour(i, d)); if (q === k) shared = true; else if (q != null) c.set(q, (c.get(q) || 0) + 1); }
        if (shared) continue;
        let best = null, bn = 0;
        for (const [q, n] of c) if (n > bn) { best = q; bn = n; }
        K.set(i, best); moved++;
      }
    }
    return (i) => K.get(i) ?? null;
  };
  const riceKey = despeckle(rice.cells, (i) => { const k = riceIdx.get(i); return k == null ? null : `${rice.region[k]}|${rice.share[k] >= 60 ? 1 : 0}`; });
  const floodKey = despeckle(flood.cells, (i) => { const k = floodIdx.get(i); if (k == null) return null; const d = flood.share[k]; return d >= 60 ? 2 : d >= 30 ? 1 : 0; });
  function smoothFill(ctx, w, o, name, keyOf, style) {
    const P = smoothRegions(w, name, keyOf), seen = new Set();
    for (const i of inView(o)) { const k = keyOf(i); if (k != null) seen.add(k); }
    for (const k of seen) {
      const st = style(k);
      if (!st) continue;
      ctx.globalAlpha = st[1];
      ctx.fillStyle = st[0];
      ctx.fill(P.get(k), "evenodd");
    }
    ctx.globalAlpha = 1;
  }
  // the rice stage is a soft tint of the paddies (owner, 2026-11-30: Sinh động shows the season as a subtle tint, not a
  // checker of gold): the alpha of the "color" blend over hexes mostly (≥ 60 %) and partly in cropland
  const RICE_A = [0.18, 0.28];
  function drawRice(ctx, vp, w, o) {
    const st = stageOf(getMonth());
    ctx.globalCompositeOperation = "color";
    if (w.smoothBase) {
      smoothFill(ctx, w, o, "rice", riceKey, (k) => { const [r, band] = k.split("|"), c = STAGE_COLOR[st[r]]; return c ? [c, RICE_A[+band]] : null; });
      ctx.globalCompositeOperation = "source-over";
      return;
    }
    for (const stage of Object.keys(STAGE_COLOR)) {
      // two alpha bands (share of the hex in cropland) keep it to a few fills
      for (const band of [0, 1]) {
        ctx.beginPath();
        let any = false;
        for (const i of inView(o)) {
          const k = riceIdx.get(i);
          if (k == null || st[rice.region[k]] !== stage || (rice.share[k] >= 60 ? 1 : 0) !== band) continue;
          hexAt(ctx, grid.cx(i), grid.cy(i), R, 1.01);
          any = true;
        }
        if (!any) continue;
        ctx.globalAlpha = RICE_A[band];
        ctx.fillStyle = STAGE_COLOR[stage];
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }

  function drawFlood(ctx, vp, w, o) {
    const lv = floodLevel(getMonth());
    if (!lv) return;
    if (w.smoothBase) return smoothFill(ctx, w, o, "flood", floodKey, (band) => ["#5f95ad", lv * [0.22, 0.36, 0.5][band]]);
    for (const band of [0, 1, 2]) {
      ctx.beginPath();
      let any = false;
      for (const i of inView(o)) {
        const k = floodIdx.get(i);
        if (k == null) continue;
        const d = flood.share[k];
        if ((d >= 60 ? 2 : d >= 30 ? 1 : 0) !== band) continue;
        hexAt(ctx, grid.cx(i), grid.cy(i), R, 1.01);
        any = true;
      }
      if (!any) continue;
      ctx.globalAlpha = lv * [0.22, 0.36, 0.5][band];
      ctx.fillStyle = "#5f95ad";
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  return { drawRice, drawFlood, stageOf, floodLevel, regionIds, riceKey, floodKey, riceCells: rice.cells.length, floodCells: flood.cells.length };
}
