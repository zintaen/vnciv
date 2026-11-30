// Flora layers (loaded by ./index.js the first time a flora switch is on):
//   flora-green  z 41 (over the terrain glyphs, under rivers and borders): each land hex filled with greenColor(ndviAt(row, month)),
//                hexes batched into one path per colour step; redrawn only when the month changes
//   flora-plants a motion item (z 45, over ext/land's fields; no animation, so no frames of its own) with a hit-only
//                static layer: crops and mangroves from MID zoom, in-season sights from a regional zoom,
//                tree rows and landmark trees from NEAR zoom; sprites-n art (dots until the sheet is in), every icon
//                claims its box in the shared declutter (crops / mangroves / trees as crowd, sights and landmark trees
//                as regional icons), so nothing sits on a label or another layer's icon
// The month is the map's (the season calendar's pick, else this month); rice takes its stage from living.json's crop
// calendar for that month (core/clock riceStage).
import "../../i18n/vi-n14-layers.js"; // (first: the layer's Vietnamese strings, merged before its modules run)
import { t, lang } from "../../i18n.js";
import { esc, int } from "../../format.js";
import { PRIORITY } from "../../app/declutter.js";
import { riceStage, riceRegion } from "../../core/clock.js";
import { hash01, mapToLonLat } from "../../core/util.js";
import { ndviAt, greenColor, mainCrop, scatterCount, mangroveTrend, bloomLevel, ZOOM, monthFrac, HEX_HA } from "./plan.js";
import { sheetReady, drawN } from "../nature/sheet.js";

const CROP_LABEL = { rice: "Rice", coffee: "Coffee", tea: "Tea", sugarcane: "Sugarcane", cassava: "Cassava", maize: "Maize",
  coconut: "Coconut", banana: "Banana", tropical_fruit: "Tropical fruit", vegetables: "Vegetables" };
const CROP_DOT = { rice: "#9cc451", coffee: "#3f6b34", tea: "#5f9a48", sugarcane: "#8fb65a", cassava: "#7aa35a", maize: "#c9b54a",
  coconut: "#4f8a3c", banana: "#86b84a", tropical_fruit: "#e09a3a", vegetables: "#6fb35a" };
const RICE_V = { plant: 1, grow: 2, ripe: 3, harvest: 3, fallow: 4 }; // sprite variants: flooded, transplanted, green, ripe, stubble
const NEAR = [[0, 2.4], [2, 1.2], [-2, 1.2], [0, 4.8], [3.5, 3], [-3.5, 3], [2.5, -2.5], [-2.5, -2.5]]; // (in icon half-heights)
const STEPS = 2; // NDVI × 100 per colour step of the green tint (one path per step)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function install(app, st) {
  const grid = app.w.grid, R = grid.R;
  let D = null, loading = null;
  const ensure = () => (loading ||= app.loadData("flora").then((d) => { if (d?.ndvi) { D = d; app.requestDraw(); } else loading = null; }, () => { loading = null; }));
  const month = () => app.living?.month?.() ?? Math.floor(monthFrac(app.daynight?.now?.() ?? Date.now())) + 1;
  const hexPath = (p, x, y, k = 1) => {
    const c = grid.corners;
    p.moveTo(x + c[0][0] * k, y + c[0][1] * k);
    for (let i = 1; i < 6; i++) p.lineTo(x + c[i][0] * k, y + c[i][1] * k);
    p.closePath();
  };

  // --- greenness tint ----------------------------------------------------------------------------------------------
  app.registerStaticLayer({
    id: "flora-green", z: 41, // (over the terrain glyphs, under rivers and borders: the tint reads clearly, the glyphs show through)
    visible: () => st.green,
    sig: () => `${month()}|${D ? 1 : 0}`,
    draw(ctx, vp) {
      if (!D) { ensure(); return; }
      const t0 = performance.now(), mf = month() - 0.5, N = D.ndvi, pad = R * 1.2;
      const paths = new Map();
      for (let k = 0; k < N.cells.length; k++) {
        const i = N.cells[k], x = grid.cx(i), y = grid.cy(i);
        if (x < vp.x0 - pad || x > vp.x1 + pad || y < vp.y0 - pad || y > vp.y1 + pad) continue;
        const v = ndviAt(N.m[k], mf);
        if (v == null) continue;
        const q = Math.round(v / STEPS) * STEPS;
        let p = paths.get(q);
        if (!p) paths.set(q, (p = new Path2D()));
        hexPath(p, x, y, 1.01); // (a hair over the hex: no seams between neighbours)
      }
      ctx.globalAlpha = 0.62;
      for (const [q, p] of paths) { ctx.fillStyle = greenColor(q); ctx.fill(p); }
      ctx.globalAlpha = 1;
      perf.green = performance.now() - t0;
    },
  });

  // --- crops, mangroves, sights, trees --------------------------------------------------------------------------------
  let drawn = [];
  const perf = {};
  // a motion item, not a static layer: close in, ext/land's motion item (z 40) paints the fields over the cached map.
  // Nothing animates (active() false: an idle map still draws no frames); it draws on the frames the map draws anyway.
  const mains = new Map(); // crop row → mainCrop (computed once)
  app.motion.register({
    id: "flora-plants", z: 45,
    active: () => false,
    draw(ctx, cam, _a, f) {
      drawn = [];
      const s = cam.scale, Rpx = R * s;
      if (!st.plants || Rpx < ZOOM.sights) return;
      if (!D) { ensure(); return; }
      const t0 = performance.now(), spr = sheetReady(app), m = month(), vp = cam.view();
      const pad = R * 1.5, inView = (x, y) => x > vp.x0 - pad && x < vp.x1 + pad && y > vp.y0 - pad && y < vp.y1 + pad;
      const icon = (id, v, x, y, px, p, kind, data, dot, frame = 1) => { // one sprite at map (x, y), px css px tall, if its box is free
        // (frame: the sheet's framing over the plant's own size, for the trees that fill only the middle of theirs)
        const h = px / 2 / s;
        const free = (dx, dy) => !f.claim || f.claim(x + dx - h * 0.7, y + dy - h * 1.6, x + dx + h * 0.7, y + dy + h * 0.2, p);
        if (!free(0, 0)) { // a named place under a city plate, label or site: the nearest free spot around it, else left out
          if (p < PRIORITY.icon) return false;
          const k = NEAR.find(([a, b]) => free(a * h, b * h));
          if (!k) return false;
          x += k[0] * h; y += k[1] * h;
        }
        if (!(spr && drawN(ctx, id, v, x, y, (px * frame) / s))) { ctx.fillStyle = dot; ctx.beginPath(); ctx.arc(x, y - h * 0.5, Math.max(2 / s, h * 0.4), 0, 7); ctx.fill(); }
        if (kind) drawn.push({ kind, data, x, y: y - h * 0.6, r: h });
        return true;
      };
      if (Rpx >= ZOOM.crops) {
        const near = Rpx >= 20, C = D.crops, L = app.living?.data, stage = {};
        const riceV = (y) => {
          const reg = riceRegion(mapToLonLat(0, y)[1]); // (latitude from y alone is enough for the north / south split)
          if (!(reg in stage)) stage[reg] = L?.crop_calendar?.regions?.[reg] ? RICE_V[riceStage(L.crop_calendar.regions[reg].seasons, m)] ?? 2 : 2;
          return stage[reg];
        };
        const px = near ? clamp(Rpx * 0.3, 12, 34) : clamp(Rpx * 0.9, 11, 18);
        for (let k = 0; k < C.cells.length; k++) {
          const i = C.cells[k], cx = grid.cx(i), cy = grid.cy(i);
          if (!inView(cx, cy)) continue;
          let mc = mains.get(k);
          if (mc === undefined) mains.set(k, (mc = mainCrop(C.names, C.ha[k])));
          if (!mc || (!near && mc.ha < HEX_HA * 0.15)) continue; // (region view: only hexes where the crop covers 15 %+)
          const id = mc.crop, v = id === "rice" ? riceV(cy) : 0;
          const n = near ? scatterCount(mc.ha, 7) : 1;
          for (let j = 0; j < n; j++) {
            const a = hash01(i * 13 + j, 7) * 6.283, r = n > 1 ? R * 0.65 * Math.sqrt(hash01(i * 13 + j, 9)) : R * 0.15;
            icon(id, v, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8, px, PRIORITY.crowd, j ? null : "crop", { i, k, mc }, CROP_DOT[id]);
          }
        }
        const M = D.mangroves;
        for (let k = 0; k < M.cells.length; k++) {
          const i = M.cells[k], cx = grid.cx(i), cy = grid.cy(i);
          if (!inView(cx, cy)) continue;
          const n = near ? scatterCount(M.ha_2020[k], 6) : M.ha_2020[k] >= 1 ? 1 : 0;
          for (let j = 0; j < n; j++) {
            const a = hash01(i * 7 + j, 11) * 6.283, r = n > 1 ? R * 0.6 * Math.sqrt(hash01(i * 7 + j, 12)) : 0;
            icon("mangrove", 0, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8, px, PRIORITY.crowd, j ? null : "mangrove", { k }, "#2f5a34");
          }
        }
      }
      if (Rpx >= ZOOM.trees) {
        const T = D.trees, px = clamp(Rpx * 0.12, 8, 22);
        for (const [x, y] of T.rows) if (inView(x, y)) icon("street_tree", 0, x, y, px, PRIORITY.crowd, "row", null, "#4c7a3d");
        for (const lm of T.landmarks) if (inView(lm.x, lm.y)) icon("landmark_tree", 0, lm.x, lm.y, clamp(Rpx * 0.5, 22, 44), PRIORITY.icon, "tree", lm, "#355f2e", 1.8);
      }
      // the quoted flower and fruit seasons, only in their months (fading over the half month around them)
      const mf = monthFrac(app.daynight?.now?.() ?? Date.now()), at = Math.floor(mf) + 1 === m ? mf : m - 0.5; // (a picked month: its middle)
      for (const sg of D.sights) {
        const lv = bloomLevel(sg.months, at);
        if (lv <= 0 || !inView(sg.x, sg.y)) continue;
        ctx.globalAlpha = Math.max(0.35, lv);
        const px = clamp(Rpx * 1.1, 26, 48), city = (app.data.cities || []).some((c) => Math.abs(c.x - sg.x) < R && Math.abs(c.y - sg.y) < R);
        // (a sight quoted for a whole city sits at its centre, under the city's banner: drawn just below the banner)
        icon(sg.sprite, 0, sg.x, sg.y + (city && Rpx >= 8 ? px / s : 0), px, PRIORITY.icon, "sight", sg, "#e05a7a", 2.2);
        ctx.globalAlpha = 1;
      }
      perf.plants = performance.now() - t0;
    },
  });
  // hover and click: a static layer that draws nothing and hits what the last frame drew
  app.registerStaticLayer({
    id: "flora-plants", z: 45, snapshot: false,
    visible: () => st.plants,
    draw() {},
    hit(x, y) {
      let best = null, bd = Infinity;
      for (const it of drawn) {
        const d = (it.x - x) ** 2 + (it.y - y) ** 2;
        if (d <= it.r * it.r * 1.6 && d < bd) { best = it; bd = d; }
      }
      return best;
    },
    tooltip: (it) => tip(it),
  });

  const muted = (s) => `<span class="muted">${esc(s)}</span>`;
  function tip(it) {
    if (it.kind === "crop") {
      const { mc } = it.data;
      return `<b>${esc(t(CROP_LABEL[mc.crop]))}</b><br>${esc(t("Largest crop of this hex: {ha} ha ({p}% of its mapped crops)", { ha: int(mc.ha), p: Math.round(mc.share * 100) }))}<br>${muted(t("MapSPAM 2010 (IFPRI), modelled; the number of plants drawn is illustrative"))}`;
    }
    if (it.kind === "mangrove") {
      const M = D.mangroves, k = it.data.k, a = M.ha_1996[k], b = M.ha_2020[k], tr = mangroveTrend(a, b);
      const key = tr <= -0.1 ? "lost since 1996" : tr >= 0.1 ? "grown since 1996" : "about the same as in 1996";
      return `<b>${esc(t("Mangroves"))}</b><br>${esc(t("{b} ha in 2020, {a} ha in 1996", { a: int(a), b: int(b) }))} · ${esc(t(key))}<br>${muted(t("Global Mangrove Watch v3 (satellite)"))}`;
    }
    if (it.kind === "sight") {
      const sg = it.data, name = lang === "vi" ? sg.vi : sg.en || sg.vi;
      return `<b>${esc(name)}</b><br>${esc(t("In season: month {list}", { list: sg.months.join(", ") }))}<br><i>“${esc(sg.quote)}”</i><br>${muted(`${t("Source")}: ${sg.source_title} (Wikipedia)`)}`;
    }
    if (it.kind === "tree") {
      const lm = it.data, name = (lang === "vi" ? lm.name : lm.name_en || lm.name) || t(lm.monument ? "Heritage tree" : "Landmark tree");
      const extra = [lm.species, lm.height && `${lm.height} m`, lm.circumference && `⌀ ${lm.circumference} m`].filter(Boolean).join(" · ");
      return `<b>${esc(name)}</b>${extra ? `<br>${esc(extra)}` : ""}<br>${muted(t("OpenStreetMap"))}`;
    }
    if (it.kind === "row") return `<b>${esc(t("Tree row"))}</b><br>${muted(t("OpenStreetMap"))}`;
    return null;
  }
  Object.defineProperties(st, { data: { get: () => D }, perf: { value: perf }, drawn: { get: () => drawn.length }, items: { get: () => drawn } }); // (app.flora, for tests)
  app.requestDraw();
}

