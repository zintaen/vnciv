// Regional life (phase R, Anh 2026-11-29: "the 2D mode is an all-round atlas … the diversity of every region's
// entities at every zoom, not only on hover"). Each region's own landscapes, architecture, people at work, weather and
// food, at real places from regions.json (pipeline/build/ext_regions.py: every item quoted from a source, placed from
// Wikipedia / Wikidata coordinates), always animated with Effects on:
//   land      seasonal landscapes: terraces by the month's stage, buckwheat and coffee blossom in their months, karst
//             mist, drifting dunes, lagoon and salt-field glints, mangroves, orchards, the Mekong flood season
//   arch      regional architecture at real places: nhà sàn, nhà rông, nhà rường, phố cổ, Khmer pagodas, Cham towers;
//             hearth smoke by day, warm windows and lanterns by night (computed sun at the place)
//   life      periodic highland markets on their real weekday, floating markets at dawn, basket boats, ghe and xuồng,
//             cyclos in Hà Nội's old quarter, horses in the northern highlands, coffee pickers in the harvest months
//   weather   the regions' seasonal weather (typical months from the sources, not a forecast): drizzle in the
//             northern spring as soft haze and slow specks (no streaks), the hot dry gió Lào over the North Central coast
//   food      each region's dishes at their home town, steaming at meal hours (breakfast dishes in the morning)
// Click (or tap) anything → a culture card (data, the quoted sentence, sources) with "Đến đây trong Nhập vai".
// LOD: national view = glyphs and soft pulses (decluttered on a screen grid, most important first); from hex radius
// MID_RPX the Blender sprites (sprites-r + the main atlas's boats, cyclos, stalls, vendors) and a few figures;
// from NEAR_RPX small clusters (a village, a row of shophouses, more boats). One motion item (z 93), 30 fps cap, still
// while the window is unfocused; Effects off = still glyphs (every item stays clickable). Places and months are data;
// the motion, the figures and hours without a quote are illustrative (the switches' titles say so).
// No person is labelled with an ethnic group; figures wear ordinary clothes.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { sunState, elevationAt } from "../daynight/sun.js";
import { atlasReady } from "../street/atlas.js";
import { glowSprite } from "../flows/pulse.js";
import { gaitT, swayDist } from "../../core/util.js";
import { waterDrawnAt } from "../../render/art/water.js";
import { cityHexes } from "../../render/art/city.js";
import { clock, marketLevel, steamLevel, dayLevel, pickLevel, stageOf, iconPx, MID_RPX, NEAR_RPX, hash01, declutter, smooth, inSeason } from "./plan.js";
import { regionsReady, hasKind, queue } from "./sprites.js";
import { createCard, itemName, kindLabel } from "./card.js";

const TAU = Math.PI * 2;
const COL = {
  water: "#7cc8f0", plant: "#a6e07a", ripe: "#f2c94c", bloom: "#ffffff", harvest: "#c8382c",
  terrace: "#9fd36a", buckwheat: "#e889b5", karst: "#5f8f6e", dunes: "#e8c88a", lagoon: "#5fb4c9", salt: "#f4f6f7",
  basalt: "#a4553a", coffee: "#2f6b3a", floating_season: "#4a9fd6", orchard: "#5aa845", mangrove: "#2e6b4f", canal: "#3d8fb8",
};
const WEATHER_COL = { nom: "#dfe7ec", drizzle: "#dfe7ec", giolao: "#f0b060", mist: "#f2f4f5", flood: "#5aa7d8" };
const SPRITE = { stilt: "stilt", rong: "rong", ruong: "ruong", oldtown: "phoco", khmer: "khmer", cham: "cham" };
const RING = { architecture: "#8a5a33", landscape: "#4f8a3a", market: "#d0762c", activity: "#2f7fb0", food: "#c0392b" };
const PRIO = { architecture: 0, market: 1, food: 2, activity: 3, landscape: 4 }; // declutter order (first wins a cell)
const CAT_OF_TOGGLE = { land: ["landscape"], arch: ["architecture"], life: ["market", "activity"], food: ["food"] };
const CAP_HITS = 600;

export function install(app) {
  const M = app.motion, w = app.w, grid = w.grid, R = grid.R;
  if (!M?.register) return;
  const on = { land: true, arch: true, life: true, weather: true, food: true };
  const now = () => app.daynight?.now?.() ?? Date.now();
  const card = createCard(app);

  // --- data (lazy: after the first frame, in an idle moment) -------------------------------------------------------------
  let D = null, items = [], loading = null, wx = [];
  const ensure = () => (loading ||= app.loadData("regions").then((d) => {
    if (!d?.items) { if (typeof navigator !== "undefined" && !navigator.onLine) addEventListener("online", () => { loading = null; }, { once: true }); return; }
    D = d;
    items = d.items.filter((it) => Number.isFinite(it.x) && Number.isFinite(it.y))
      .map((it, k) => ({ ...it, k, ph: hash01(k, 7), el: 30, lv: 0, st: it.stage || null, stage: null })) // st: the data's stage
      .sort((a, b) => PRIO[a.cat] - PRIO[b.cat] || a.k - b.k);
    wx = buildWeather(d.weather || []);
    key = NaN;
    app.requestDraw?.();
  }, () => null));

  // weather samples: hexes of the record's former provinces on a ~20 km lattice (one per lattice cell), ranked by hash
  function buildWeather(list) {
    const raw = w.raw, N = raw.owner.length, step = 4 * R; // 4 hex radii ≈ 20 km
    return list.map((r, j) => {
      const set = new Set(r.counties || []), seen = new Set(), xs = [], ys = [], rk = [];
      for (let i = 0; i < N; i++) {
        if (raw.owner[i] < 0 || !set.has(raw.county?.[i])) continue;
        const x = grid.cx(i), y = grid.cy(i), q = `${Math.floor(x / step)},${Math.floor(y / step)}`;
        if (seen.has(q)) continue;
        seen.add(q); xs.push(x); ys.push(y); rk.push(hash01(i, 31 + j));
      }
      return { r, x: Float32Array.from(xs), y: Float32Array.from(ys), rank: Float32Array.from(rk), lv: 0 };
    });
  }

  // --- the clock: levels recomputed when the (simulated) minute changes ---------------------------------------------------
  let key = NaN;
  const T = { h: 12, m: 1, wd: 0, y: 2026 };
  function update() {
    const ms = now(), k = Math.floor(ms / 6e4);
    if (k === key) return;
    key = k;
    const c = clock(ms), st = sunState(ms);
    Object.assign(T, c);
    for (const it of items) {
      it.el = Number.isFinite(it.lat) ? elevationAt(it.lat, it.lon, st) : 30;
      const day = dayLevel(it.el);
      it.stage = null;
      if (it.cat === "landscape") { it.stage = stageOf(it, c.m); it.lv = it.stage ? 1 : 0; }
      else if (it.cat === "architecture") it.lv = 1;
      else if (it.cat === "market") it.lv = marketLevel(it, c);
      else if (it.cat === "food") it.lv = steamLevel(it, c.h);
      else if (it.kind === "coffee_pick") it.lv = pickLevel(it, c) * day;
      else it.lv = inSeason(it, c.m) ? day : 0;
      it.night = 1 - day;
    }
    for (const g of wx) {
      const inM = g.r.months?.includes(c.m);
      // mist lifts as the sun climbs (morning only); the others hold all day in their months
      g.lv = !inM ? 0 : g.r.kind === "mist" ? 1 - smooth(4, 9.5, c.h) * (c.h < 20 ? 1 : 0) : 1;
    }
  }

  // --- hits: last frame's drawn items (the static layer below answers hover and click with them) -------------------------
  const hx = new Float32Array(CAP_HITS), hy = new Float32Array(CAP_HITS), hr = new Float32Array(CAP_HITS), hi = new Int32Array(CAP_HITS);
  let nh = 0;
  const hit = (x, y, r, k) => { if (nh < CAP_HITS) { hx[nh] = x; hy[nh] = y; hr[nh] = r; hi[nh] = k; nh++; } };

  // --- drawing ---------------------------------------------------------------------------------------------------------
  const Q = queue(900), dc = declutter();
  let s = 1, px = 1, Rpx = 4, tm = 0, still = false, animated = 0, drawn = 0, spr = false, rspr = false;
  const isShown = (it) => it.cat !== "landscape" ? true : !lensOn();
  const lensOn = () => !!(app.state?.lens || app.shownLens?.());
  const catOn = (cat) => (cat === "landscape" ? on.land : cat === "architecture" ? on.arch : cat === "food" ? on.food : on.life);

  function puff(ctx, x, y, r, a, col = "#f6f3ec") {
    if (a < 0.03) return;
    ctx.globalAlpha = a; ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  // rising wisps (steam over a pot, smoke from a hearth): n puffs climbing and fading, swaying
  function wisps(ctx, x, y, S, lv, ph, col, n = 3) {
    if (lv < 0.03) return;
    for (let j = 0; j < n; j++) {
      const p = still ? (j + 0.5) / n : (tm * 0.45 + j / n + ph) % 1;
      puff(ctx, x + Math.sin(p * 5 + j * 2 + ph * 6) * S * 0.12, y - p * S * 0.9, S * (0.07 + p * 0.12), lv * (1 - p) * 0.75, col);
    }
  }
  function glow(ctx, x, y, rpx, col, a) {
    if (a < 0.03) return;
    ctx.globalAlpha = a;
    const r = rpx * px;
    ctx.drawImage(glowSprite(col), x - r, y - r, 2 * r, 2 * r);
  }
  // the plate behind a far glyph: cream disc, a ring in the category's colour, a soft shadow
  function plate(ctx, x, y, r, ring) {
    ctx.globalAlpha = 0.25; ctx.fillStyle = "#1a140e";
    ctx.beginPath(); ctx.ellipse(x, y + r * 0.95, r * 0.8, r * 0.22, 0, 0, TAU); ctx.fill();
    ctx.globalAlpha = 0.92; ctx.fillStyle = "#fbf5e6";
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.lineWidth = Math.max(1.6 * px, r * 0.14); ctx.strokeStyle = ring; ctx.stroke();
  }
  const breathe = (ph, T0 = 4) => (still ? 0.75 : 0.62 + 0.38 * Math.sin((tm / T0 + ph) * TAU));

  // vector glyphs (the national view, and the fallback until the sprites load); S = icon size in world units
  function tri(ctx, x0, y0, x1, y1, x2, y2) { ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.closePath(); }
  function fillPath(ctx, col, a, fn) { ctx.globalAlpha = a; ctx.fillStyle = col; ctx.beginPath(); fn(); ctx.fill(); }
  function strokePath(ctx, col, a, lw, fn) { ctx.globalAlpha = a; ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); fn(); ctx.stroke(); }
  const DARK = "#3b2a1c", STRAWC = "#e3cf8a";
  function buildingGlyph(ctx, kind, x, y, S, a) {
    const h = S * 0.5;
    if (kind === "stilt") {
      strokePath(ctx, DARK, a, S * 0.07, () => { for (const dx of [-0.32, 0, 0.32]) { ctx.moveTo(x + dx * h, y); ctx.lineTo(x + dx * h, y - h * 0.45); } });
      fillPath(ctx, "#8a5a33", a, () => ctx.rect(x - h * 0.45, y - h * 0.75, h * 0.9, h * 0.3));
      fillPath(ctx, "#c9a55a", a, () => tri(ctx, x - h * 0.65, y - h * 0.7, x, y - h * 1.35, x + h * 0.65, y - h * 0.7));
    } else if (kind === "rong") {
      strokePath(ctx, DARK, a, S * 0.07, () => { ctx.moveTo(x - h * 0.2, y); ctx.lineTo(x - h * 0.2, y - h * 0.4); ctx.moveTo(x + h * 0.2, y); ctx.lineTo(x + h * 0.2, y - h * 0.4); });
      fillPath(ctx, "#b58d4a", a, () => { ctx.moveTo(x - h * 0.42, y - h * 0.4); ctx.lineTo(x - h * 0.1, y - h * 1.9); ctx.lineTo(x + h * 0.1, y - h * 1.9); ctx.lineTo(x + h * 0.42, y - h * 0.4); ctx.closePath(); });
    } else if (kind === "ruong") {
      fillPath(ctx, "#8b5e3c", a, () => ctx.rect(x - h * 0.6, y - h * 0.45, h * 1.2, h * 0.45));
      fillPath(ctx, "#4a3a35", a, () => { ctx.moveTo(x - h * 0.95, y - h * 0.4); ctx.quadraticCurveTo(x, y - h * 0.62, x + h * 0.95, y - h * 0.4); ctx.lineTo(x + h * 0.55, y - h * 1.0); ctx.lineTo(x - h * 0.55, y - h * 1.0); ctx.closePath(); });
    } else if (kind === "oldtown") {
      for (let j = -1; j <= 1; j++) {
        fillPath(ctx, j ? "#e9b949" : "#f0cf6a", a, () => ctx.rect(x + (j * 0.42 - 0.2) * h, y - h * 0.8, h * 0.4, h * 0.8));
        fillPath(ctx, "#7a3b2a", a, () => tri(ctx, x + (j * 0.42 - 0.24) * h, y - h * 0.78, x + j * 0.42 * h, y - h * 1.08, x + (j * 0.42 + 0.24) * h, y - h * 0.78));
      }
    } else if (kind === "khmer") {
      fillPath(ctx, "#f3ead6", a, () => ctx.rect(x - h * 0.55, y - h * 0.45, h * 1.1, h * 0.45));
      fillPath(ctx, "#e08a1e", a, () => { tri(ctx, x - h * 0.8, y - h * 0.42, x, y - h * 0.95, x + h * 0.8, y - h * 0.42); tri(ctx, x - h * 0.5, y - h * 0.8, x, y - h * 1.25, x + h * 0.5, y - h * 0.8); });
      fillPath(ctx, "#f2c94c", a, () => tri(ctx, x - h * 0.08, y - h * 1.15, x, y - h * 1.8, x + h * 0.08, y - h * 1.15));
    } else if (kind === "cham") {
      fillPath(ctx, "#b5523b", a, () => {
        ctx.rect(x - h * 0.38, y - h * 0.8, h * 0.76, h * 0.8); ctx.rect(x - h * 0.28, y - h * 1.2, h * 0.56, h * 0.42); ctx.rect(x - h * 0.18, y - h * 1.5, h * 0.36, h * 0.32);
        tri(ctx, x - h * 0.12, y - h * 1.48, x, y - h * 1.85, x + h * 0.12, y - h * 1.48);
      });
      fillPath(ctx, "#6e2a1c", a, () => ctx.rect(x - h * 0.1, y - h * 0.5, h * 0.2, h * 0.5));
    }
  }
  function landGlyph(ctx, it, x, y, S, a) {
    const h = S * 0.5, col = COL[it.stage] || COL[it.kind] || "#88aa66", ph = it.ph, k = it.kind;
    if (k === "terrace") {
      strokePath(ctx, col, a, S * 0.11, () => { for (let j = 0; j < 3; j++) { ctx.moveTo(x - h * (0.9 - j * 0.15), y - j * h * 0.32); ctx.quadraticCurveTo(x, y - j * h * 0.32 - h * 0.35, x + h * (0.9 - j * 0.15), y - j * h * 0.32); } });
    } else if (k === "karst") {
      fillPath(ctx, col, a, () => { tri(ctx, x - h * 0.9, y, x - h * 0.45, y - h * 1.2, x, y); tri(ctx, x - h * 0.2, y, x + h * 0.25, y - h * 1.5, x + h * 0.7, y); tri(ctx, x + h * 0.4, y, x + h * 0.75, y - h * 0.8, x + h * 1.0, y); });
      const p = still ? 0.5 : (tm * 0.05 + ph) % 1; // a band of mist drifting through the peaks
      fillPath(ctx, "#ffffff", a * 0.45 * Math.sin(p * Math.PI), () => ctx.ellipse(x + (p - 0.5) * S, y - h * 0.5, h * 0.7, h * 0.16, 0, 0, TAU));
    } else if (k === "dunes") {
      fillPath(ctx, col, a, () => { ctx.moveTo(x - h, y); ctx.quadraticCurveTo(x - h * 0.4, y - h * 0.9, x + h * 0.1, y); ctx.quadraticCurveTo(x + h * 0.55, y - h * 0.6, x + h, y); ctx.closePath(); });
      for (let j = 0; j < 3; j++) { const p = still ? j / 3 : (tm * 0.12 + j / 3 + ph) % 1; puff(ctx, x - h + p * 2 * h, y - h * (0.35 + 0.25 * Math.sin(p * 9 + j)), S * 0.04, a * 0.8 * Math.sin(p * Math.PI), "#fff3d6"); }
    } else if (k === "lagoon" || k === "floating_season" || k === "canal") {
      fillPath(ctx, col, a * 0.85, () => ctx.ellipse(x, y - h * 0.3, h, h * 0.42, 0, 0, TAU));
      const sw = still ? 0 : Math.sin(tm * 1.3 + ph * TAU) * h * 0.08;
      strokePath(ctx, "#e8f6fb", a * 0.8, S * 0.05, () => { for (let j = -1; j <= 1; j += 2) { ctx.moveTo(x - h * 0.55, y - h * 0.3 + j * h * 0.13 + sw); ctx.quadraticCurveTo(x, y - h * 0.3 + j * h * 0.13 - h * 0.1 + sw, x + h * 0.55, y - h * 0.3 + j * h * 0.13 + sw); } });
      if (k === "canal") { const p = still ? 0.5 : (tm * 0.08 + ph) % 1; puff(ctx, x - h * 0.6 + p * h * 1.2, y - h * 0.3, S * 0.07, a, "#7a4b2a"); }
    } else if (k === "salt") {
      for (let j = 0; j < 4; j++) {
        const gx = x + ((j & 1) - 0.5) * h * 0.75, gy = y - h * 0.3 + ((j >> 1) - 0.5) * h * 0.55;
        fillPath(ctx, "#dfe7ea", a, () => ctx.rect(gx - h * 0.33, gy - h * 0.22, h * 0.66, h * 0.44));
        strokePath(ctx, "#7f98a6", a, S * 0.035, () => ctx.rect(gx - h * 0.33, gy - h * 0.22, h * 0.66, h * 0.44));
        const tw = still ? 0.6 : 0.5 + 0.5 * Math.sin(tm * 2.1 + j * 1.7 + ph * 9);
        puff(ctx, gx, gy, S * 0.05 * (0.5 + tw), a * tw * (1 - it.night), "#ffffff");
      }
    } else if (k === "basalt") {
      fillPath(ctx, col, a, () => ctx.ellipse(x, y - h * 0.3, h * 0.95, h * 0.5, 0, 0, TAU));
      strokePath(ctx, "#6d2f1c", a * 0.8, S * 0.05, () => { for (let j = -2; j <= 2; j++) { ctx.moveTo(x + j * h * 0.3 - h * 0.15, y - h * 0.05); ctx.lineTo(x + j * h * 0.3 + h * 0.15, y - h * 0.55); } });
    } else if (k === "coffee" || k === "orchard" || k === "buckwheat" || k === "mangrove") {
      const leaf = k === "mangrove" ? "#2e6b4f" : k === "buckwheat" ? "#6f9e4a" : k === "orchard" ? "#4f9a3e" : "#2f6b3a";
      for (let j = 0; j < 3; j++) {
        const bx = x + (j - 1) * h * 0.6, by = y - (j === 1 ? h * 0.25 : h * 0.1), sway = still ? 0 : Math.sin(tm * 1.6 + j + ph * 7) * h * 0.04;
        if (k === "mangrove") strokePath(ctx, "#4a3a2a", a, S * 0.04, () => { ctx.moveTo(bx - h * 0.2, by + h * 0.12); ctx.lineTo(bx, by - h * 0.1); ctx.lineTo(bx + h * 0.2, by + h * 0.12); });
        fillPath(ctx, leaf, a, () => ctx.arc(bx + sway, by - h * 0.25, h * 0.32, 0, TAU));
        const dot = k === "buckwheat" ? COL.buckwheat : k === "orchard" ? "#f2a33a" : it.stage === "bloom" ? "#ffffff" : it.stage === "harvest" ? "#c8382c" : null;
        if (dot) for (let q = 0; q < 3; q++) {
          const tw = still ? 1 : 0.65 + 0.35 * Math.sin(tm * 2.4 + q * 2 + j + ph * 5);
          puff(ctx, bx + sway + Math.cos(q * 2.1 + j) * h * 0.18, by - h * 0.28 + Math.sin(q * 2.1 + j) * h * 0.15, S * 0.055 * tw, a, dot);
        }
      }
      if (k === "mangrove") { const p = still ? 0.5 : (tm * 0.3 + ph) % 1; strokePath(ctx, "#bfe3ee", a * (1 - p), S * 0.03, () => ctx.ellipse(x, y + h * 0.15, h * (0.4 + p * 0.6), h * (0.1 + p * 0.12), 0, 0, TAU)); }
    } else {
      fillPath(ctx, col, a, () => ctx.arc(x, y - h * 0.3, h * 0.5, 0, TAU));
    }
  }
  // far glyphs of the activities, each moving a little (bobbing boats, turning wheels, a walking horse)
  function actGlyph(ctx, it, x, y, S, a) {
    const h = S * 0.5, k = it.kind, b = still ? 0 : Math.sin(tm * 2 + it.ph * 9);
    if (k === "thung") {
      for (let j = -1; j <= 1; j += 2) {
        const cx = x + j * h * 0.38, cy = y - h * 0.35 + b * j * h * 0.04;
        fillPath(ctx, "#6b4425", a, () => ctx.ellipse(cx, cy, h * 0.3, h * 0.2, 0, 0, TAU));
        strokePath(ctx, "#c99a5b", a, S * 0.04, () => ctx.ellipse(cx, cy - h * 0.03, h * 0.22, h * 0.13, 0, 0, TAU));
      }
      strokePath(ctx, "#5fb4c9", a, S * 0.04, () => { ctx.moveTo(x - h * 0.8, y - h * 0.05); ctx.quadraticCurveTo(x, y - h * 0.15 + b * h * 0.05, x + h * 0.8, y - h * 0.05); });
    } else if (k === "ghe") {
      const dx = still ? 0 : Math.sin(tm * 0.5 + it.ph * 6) * h * 0.2;
      fillPath(ctx, "#7a4b2a", a, () => { ctx.moveTo(x - h * 0.8 + dx, y - h * 0.45); ctx.quadraticCurveTo(x + dx, y - h * 0.05, x + h * 0.8 + dx, y - h * 0.45); ctx.closePath(); });
      fillPath(ctx, "#e3cf8a", a, () => tri(ctx, x - h * 0.15 + dx, y - h * 0.4, x + dx, y - h * 0.75, x + h * 0.15 + dx, y - h * 0.4));
      strokePath(ctx, "#5fb4c9", a, S * 0.04, () => { ctx.moveTo(x - h * 0.85, y - h * 0.1); ctx.lineTo(x + h * 0.85, y - h * 0.1); });
    } else if (k === "xichlo") {
      const r = h * 0.22, sp = still ? 0 : tm * 3;
      for (const wx0 of [-0.45, 0.45]) strokePath(ctx, DARK, a, S * 0.05, () => { ctx.arc(x + wx0 * h, y - r, r, 0, TAU); ctx.moveTo(x + wx0 * h, y - r); ctx.lineTo(x + wx0 * h + Math.cos(sp) * r, y - r + Math.sin(sp) * r); });
      fillPath(ctx, "#c0392b", a, () => ctx.rect(x - h * 0.6, y - h * 0.85, h * 0.6, h * 0.4));
      strokePath(ctx, DARK, a, S * 0.05, () => { ctx.moveTo(x - h * 0.45, y - r); ctx.lineTo(x + h * 0.45, y - r); ctx.lineTo(x + h * 0.3, y - h * 0.8); });
    } else if (k === "horse") {
      const st = still ? 0 : Math.sin(tm * 5 + it.ph * 9) * h * 0.12;
      strokePath(ctx, "#5b3a22", a, S * 0.07, () => { for (const lx of [-0.4, -0.25, 0.25, 0.4]) { ctx.moveTo(x + lx * h, y - h * 0.5); ctx.lineTo(x + lx * h + (lx > 0 ? st : -st), y - h * 0.05); } });
      fillPath(ctx, "#7a5232", a, () => { ctx.ellipse(x, y - h * 0.6, h * 0.5, h * 0.22, 0, 0, TAU); ctx.moveTo(x + h * 0.4, y - h * 0.7); ctx.lineTo(x + h * 0.7, y - h * 1.15); ctx.lineTo(x + h * 0.85, y - h * 1.05); ctx.lineTo(x + h * 0.55, y - h * 0.55); ctx.closePath(); });
    } else { // coffee picking: a bush in fruit and a picker's hat bobbing beside it
      fillPath(ctx, "#2f6b3a", a, () => ctx.arc(x - h * 0.2, y - h * 0.45, h * 0.42, 0, TAU));
      for (let q = 0; q < 4; q++) puff(ctx, x - h * 0.2 + Math.cos(q * 1.7) * h * 0.25, y - h * 0.45 + Math.sin(q * 1.7) * h * 0.22, S * 0.05, a, "#c8382c");
      fillPath(ctx, STRAWC, a, () => tri(ctx, x + h * 0.2, y - h * 0.55 + b * h * 0.06, x + h * 0.5, y - h * 0.9 + b * h * 0.06, x + h * 0.8, y - h * 0.55 + b * h * 0.06));
      fillPath(ctx, "#3d5a80", a, () => ctx.rect(x + h * 0.38, y - h * 0.55, h * 0.24, h * 0.5));
    }
  }
  function bowl(ctx, x, y, S, a) {
    const h = S * 0.5;
    fillPath(ctx, "#e8dcc2", a, () => { ctx.moveTo(x - h * 0.75, y - h * 0.5); ctx.quadraticCurveTo(x, y + h * 0.45, x + h * 0.75, y - h * 0.5); ctx.closePath(); });
    strokePath(ctx, DARK, a, S * 0.05, () => { ctx.moveTo(x - h * 0.75, y - h * 0.5); ctx.quadraticCurveTo(x, y + h * 0.45, x + h * 0.75, y - h * 0.5); ctx.closePath(); });
    fillPath(ctx, "#c97b3a", a, () => ctx.ellipse(x, y - h * 0.5, h * 0.7, h * 0.13, 0, 0, TAU));
    strokePath(ctx, "#2f6db0", a, S * 0.05, () => { ctx.moveTo(x - h * 0.5, y - h * 0.3); ctx.lineTo(x + h * 0.5, y - h * 0.3); });
    strokePath(ctx, DARK, a, S * 0.04, () => { ctx.moveTo(x + h * 0.15, y - h * 0.5); ctx.lineTo(x + h * 0.7, y - h * 1.0); });
  }

  // --- per category ------------------------------------------------------------------------------------------------------
  const unitM = (icon) => (0.55 * icon) / 1.7 * px; // one metre of the main atlas's people, in world units
  function drawLandscape(ctx, it, sx, sy, icon) {
    const S = icon * px, col = COL[it.stage] || COL[it.kind];
    glow(ctx, it.x, it.y - S * 0.2, icon * 1.5, col, 0.28 * breathe(it.ph, 5));
    if (Rpx >= NEAR_RPX) { // a patch: a few more of the same around the place
      for (let j = 0; j < 4; j++) {
        const a = j * 1.5708 + it.ph * 3, d = S * 0.95;
        landGlyph(ctx, it, it.x + Math.cos(a) * d, it.y + Math.sin(a) * d * 0.6, S * 0.7, 0.85);
      }
    }
    landGlyph(ctx, it, it.x, it.y, S, 1);
    return !still;
  }
  function drawArch(ctx, it, icon) {
    const S = icon * px, night = it.night, sp = rspr && Rpx >= MID_RPX && hasKind(SPRITE[it.kind]);
    if (night > 0.05) glow(ctx, it.x, it.y - S * 0.3, icon * 0.9, "#ffc56a", 0.55 * night * breathe(it.ph, 3));
    // a row of three (a village, a street of shophouses) only once the row (≈ 2.8 icons) is under the hex radius, so it
    // stays smaller than its town's city tile (before that one sprite, the size of the other regional icons)
    const spots = Rpx >= NEAR_RPX && 2.8 * icon <= Rpx && (it.kind === "stilt" || it.kind === "oldtown") ? 3 : 1;
    for (let j = 0; j < spots; j++) {
      const ox = j ? (j === 1 ? -1 : 1) * S * 0.75 : 0, oy = j ? -S * 0.25 : 0;
      if (sp) Q.push(true, SPRITE[it.kind], (it.k + j) % 2, 0, 0, NaN, it.x + ox, it.y + oy, S / 12);
      else buildingGlyph(ctx, it.kind, it.x + ox, it.y + oy, S, 1);
    }
    // alive: hearth smoke from stilt houses and nhà rông by day, a sun glint on spires and towers, lanterns in the old towns at night
    if (it.kind === "stilt" || it.kind === "rong") wisps(ctx, it.x + S * 0.12, it.y - S * 0.75, S * 0.9, 0.55 * (1 - night) + 0.25, it.ph, "#e9e6e0");
    else if (it.kind === "khmer" || it.kind === "cham") { const g = still ? 0.4 : Math.max(0, Math.sin((tm / 6 + it.ph) * TAU)) ** 6; glow(ctx, it.x, it.y - S * 0.85, icon * 0.35, "#fff2c0", g * (1 - night) * 0.9); }
    else if (it.kind === "oldtown" && night > 0.2) for (let j = -1; j <= 1; j++) glow(ctx, it.x + j * S * 0.3, it.y - S * 0.35 + (still ? 0 : Math.sin(tm * 1.7 + j) * S * 0.02), icon * 0.22, "#ff6a3a", night * 0.9);
    return !still;
  }
  function drawMarket(ctx, it, icon) {
    const S = icon * px, lv = it.lv;
    if (lv <= 0.02) { // not today: a quiet marker from the region view (clickable: the card says which day)
      if (Rpx >= MID_RPX) fillPath(ctx, "#b0843f", 0.55, () => ctx.arc(it.x, it.y - S * 0.15, S * 0.12, 0, TAU));
      return false;
    }
    glow(ctx, it.x, it.y - S * 0.2, icon * 1.3, it.kind === "floating" ? "#ffb347" : "#ff9a3c", 0.45 * lv * breathe(it.ph, 2.4));
    if (Rpx < MID_RPX || !spr) { // far: a ring going out and a basket / boat glyph
      const p = still ? 0.5 : (tm / 2.8 + it.ph) % 1;
      strokePath(ctx, "#ffcf7a", lv * (1 - p) * 0.9, 1.6 * px, () => ctx.arc(it.x, it.y - S * 0.2, (6 + p * 16) * px, 0, TAU));
      fillPath(ctx, it.kind === "floating" ? "#7a4b2a" : "#d08a2c", lv, () => ctx.ellipse(it.x, it.y - S * 0.15, S * 0.32, S * 0.18, 0, 0, TAU));
      return !still;
    }
    const u = unitM(icon), n = Math.round((Rpx >= NEAR_RPX ? 9 : 5) * lv);
    for (let j = 0; j < n; j++) {
      const a0 = j * 2.399 + it.ph * 6, r0 = S * (0.35 + 0.5 * hash01(it.k * 31 + j, 3));
      if (it.kind === "floating") { // boats drifting slowly round the market, bobbing
        const sd = j % 2 ? 1 : -1, a = a0 + (still ? 0 : tm * 0.05 * sd), bx = it.x + Math.cos(a) * r0, by = it.y + Math.sin(a) * r0 * 0.55;
        Q.push(false, j % 3 ? "sampan" : "ghe", j, -Math.sin(a) * sd, Math.cos(a) * 0.55 * sd, NaN, bx, by + (still ? 0 : Math.sin(tm * 2 + j) * px * 0.6), u); // the atlas is metre-scaled: boats at the people's scale
      } else { // stalls in a ring, people walking between them
        if (j < 4) Q.push(false, "stall", j, 0, 0, NaN, it.x + Math.cos(a0) * S * 0.45, it.y + Math.sin(a0) * S * 0.25, u);
        const sd = j % 2 ? 1 : -1, a = a0 + (still ? 0 : tm * 0.12 * sd), wx0 = it.x + Math.cos(a) * r0 * 0.8, wy0 = it.y + Math.sin(a) * r0 * 0.45;
        Q.push(false, j % 3 === 0 ? "vendor" : j % 3 === 1 ? "nonla" : "winter", 0, -Math.sin(a) * 0.8 * sd, Math.cos(a) * 0.45 * sd, still ? NaN : gaitT((tm * 0.12 * r0 * 0.63) / u) + j, wx0, wy0, u); // (faces the way it goes round; steps with the ground)
      }
    }
    return !still;
  }
  function drawActivity(ctx, it, icon) {
    const S = icon * px, lv = it.lv;
    if (lv <= 0.02) return false;
    const u = unitM(icon), near = Rpx >= NEAR_RPX;
    if (Rpx < MID_RPX || !spr) { // far: a small figure-dot moving on its little round
      actGlyph(ctx, it, it.x, it.y, S, Math.max(0.35, lv));
      return !still;
    }
    const n = near ? 3 : 2;
    for (let j = 0; j < n; j++) {
      const ph = it.ph * TAU + j * 2.1, tt = still ? 0 : tm;
      if (it.kind === "thung") { // basket boats turning slowly on the water
        const a = ph + tt * 0.2, bx = it.x + Math.cos(ph) * S * 0.4, by = it.y + Math.sin(ph) * S * 0.25;
        if (waterDrawnAt(w, bx, by, s, 3 / s)) Q.push(false, "thung", j, Math.cos(a), Math.sin(a), NaN, bx, by, u * 2.4, lv); // (a boat only on water the map draws)
      } else if (it.kind === "ghe") { // gliding up and down a reach
        const p = Math.sin(tt * 0.15 + ph), dx = Math.cos(it.ph * 6), dy = Math.sin(it.ph * 6) * 0.5;
        const gx = it.x + dx * p * S * 0.8 + j * S * 0.2, gy = it.y + dy * p * S * 0.8 + j * S * 0.15;
        if (waterDrawnAt(w, gx, gy, s, 3 / s)) Q.push(false, j % 2 ? "ghe" : "sampan", j, dx * Math.cos(tt * 0.15 + ph), dy * Math.cos(tt * 0.15 + ph), NaN, gx, gy, u, lv); // (a boat only on water the map draws)
      } else if (it.kind === "xichlo") { // (from MID_RPX on the street layer's VEH mix drives the cyclos on the drawn roads: a ring here ran
        continue; // over blocks, core/rules offRoad; the far glyph above still marks the old quarter)
      } else if (it.kind === "horse") {
        const p = Math.sin(tt * 0.12 + ph), dir = Math.cos(tt * 0.12 + ph), own = hasKind("horse");
        const hx0 = it.x + p * S * 0.6, hy0 = it.y + j * S * 0.25;
        if (own) Q.push(true, "horse", j % 2, dir || 1, 0, still ? NaN : gaitT((0.6 * S * swayDist(tt * 0.12 + ph)) / u) + j, hx0, hy0, u * 1.1, lv);
        else fillPath(ctx, "#7a5232", lv, () => ctx.ellipse(hx0, hy0 - S * 0.12, S * 0.18, S * 0.08, 0, 0, TAU));
      } else if (it.kind === "coffee_pick") {
        const bx = it.x + (j - 1) * S * 0.45, by = it.y + (j % 2) * S * 0.12;
        if (hasKind("picker")) Q.push(true, "picker", 0, 0, 0, still ? NaN : tt * 0.8 + j * 0.7, bx, by, u, lv);
        else { fillPath(ctx, "#2f6b3a", lv, () => ctx.arc(bx, by - S * 0.15, S * 0.16, 0, TAU)); puff(ctx, bx + S * 0.06, by - S * 0.18, S * 0.04, lv, "#c8382c"); }
      }
    }
    return !still;
  }
  function drawFood(ctx, it, icon) {
    const S = icon * px, lv = it.lv, sp = rspr && Rpx >= MID_RPX && hasKind("steamer");
    if (sp) Q.push(true, "steamer", it.k % 2, 0, 0, NaN, it.x, it.y, unitM(icon) * 1.1);
    else bowl(ctx, it.x, it.y, S * 0.8, 1);
    if (lv > 0.03) glow(ctx, it.x, it.y - S * 0.3, icon * 0.8, "#ffd59a", 0.35 * lv);
    return lv > 0.03 && !still;
  }

  function drawWeather(ctx, v, f) {
    if (!on.weather || lensOn()) return false;
    let any = false;
    const spacing = 4 * R * s, dens = Math.min(1, (spacing / 30) ** 2) * (app.isMobile?.() ? 0.6 : 1);
    const pad = 60 * px;
    for (const g of wx) {
      if (g.lv <= 0.02) continue;
      const kind = g.r.kind, col = WEATHER_COL[kind] || "#e6eef2", gl = glowSprite(col), rr = Math.min(60, Math.max(26, 2.4 * R * s)) * px; // (capped: a glow, not a 400 px wash at region zoom)
      for (let i = 0; i < g.x.length; i++) {
        if (g.rank[i] > dens) continue;
        const x0 = g.x[i], y0 = g.y[i];
        if (x0 < v.x0 - pad || x0 > v.x1 + pad || y0 < v.y0 - pad || y0 > v.y1 + pad) continue;
        any = true;
        const ph = g.rank[i] * 17;
        let dx = still ? 0 : (kind === "giolao" ? ((tm * 0.04 + ph) % 1 - 0.5) * rr : Math.sin(tm * 0.1 + ph) * rr * 0.15);
        const c = grid.cellAt(x0 + dx, y0);
        if (c < 0 || w.raw.owner[c] < 0) dx = 0; // (the drift never carries a region's weather across the border)
        ctx.globalAlpha = g.lv * (kind === "giolao" ? 0.16 : kind === "flood" ? 0.18 : 0.2) * (still ? 0.8 : 0.75 + 0.25 * Math.sin(tm * 0.4 + ph));
        ctx.drawImage(gl, x0 + dx - rr, y0 - rr, 2 * rr, 2 * rr);
        if (still) continue;
        if (kind === "nom" || kind === "drizzle") { // slow specks drifting down: drizzle, never streaks
          ctx.fillStyle = "#eef3f6";
          for (let q = 0; q < 4; q++) {
            const p = (tm * 0.18 + q / 4 + ph) % 1, a = g.lv * 0.55 * Math.sin(p * Math.PI);
            if (a < 0.05) continue;
            ctx.globalAlpha = a;
            ctx.fillRect(x0 + (hash01(i * 7 + q, 5) - 0.5) * rr * 1.2, y0 - rr * 0.5 + p * rr, 1.4 * px, 1.4 * px);
          }
        } else if (kind === "giolao") { // hot dry wind: thin warm wisps blowing east-north-east
          for (let q = 0; q < 2; q++) {
            const p = (tm * 0.09 + q / 2 + ph) % 1, a = g.lv * 0.5 * Math.sin(p * Math.PI);
            const qx = x0 + (p - 0.5) * rr * 1.6, qy = y0 + (hash01(i * 3 + q, 9) - 0.5) * rr - p * rr * 0.25;
            strokePath(ctx, "#f6c27a", a, 1.3 * px, () => { ctx.moveTo(qx - 7 * px, qy + 1.5 * px); ctx.quadraticCurveTo(qx, qy - 2 * px, qx + 7 * px, qy); });
          }
        }
      }
    }
    return any && !still;
  }

  function frame(ctx, cam, f, clockS) {
    update();
    s = cam.scale; px = 1 / s; Rpx = R * s; tm = clockS; still = f.still;
    nh = 0; animated = 0; drawn = 0;
    if (!items.length && !wx.length) return;
    const v = cam.view(), icon = iconPx(Rpx), pad = icon * 2 * px;
    spr = Rpx >= MID_RPX && atlasReady(app);
    rspr = Rpx >= MID_RPX && regionsReady(app);
    if (drawWeather(ctx, v, f)) animated++;
    dc.reset(f.cssW, f.cssH, Math.max(16, icon * (Rpx >= NEAR_RPX ? 1.9 : 1.05)));
    for (const it of items) {
      if (!catOn(it.cat) || !isShown(it)) continue;
      if (it.cat === "landscape" && !it.stage) continue;
      if ((it.cat === "activity") && it.lv <= 0.02) continue;
      // (an old town or a village's houses on a hex the map draws as a city tile: the city art is that place, drawn at
      // its true size; a regional sprite over it stood ~15x too tall, render/art/city.js cityHexes)
      if (it.cat === "architecture" && Rpx >= MID_RPX && cityHexes(w, Rpx).built.has(grid.cellAt(it.x, it.y))) continue;
      if (it.x < v.x0 - pad || it.x > v.x1 + pad || it.y < v.y0 - pad || it.y > v.y1 + pad) continue;
      const sx = (it.x - v.x0) * s, sy = (it.y - v.y0) * s;
      if (!dc.take(sx, sy - icon * 0.3)) continue;
      { const h = icon * px * 0.55, cy = it.y - icon * px * 0.4; // (the map's shared declutter: off the static icons and labels)
        if (f.claim && !f.claim(it.x - h, cy - h, it.x + h, cy + h, f.PRIORITY.icon)) continue; }
      drawn++;
      let a = false;
      const far = Rpx < MID_RPX;
      if (far) { // the national and region views: a small plate per item, its glyph drawn into it (scaled about the place)
        const S = icon * px, k = 0.78;
        // (the plate stands above its place; where that would put it over the border, it sits on the place instead)
        const up = grid.cellAt(it.x, it.y - S * 0.5);
        ctx.save();
        if (up < 0 || w.raw.owner[up] < 0) ctx.translate(0, S * 0.5);
        plate(ctx, it.x, it.y - S * 0.5, S * 0.56, RING[it.cat]);
        ctx.save();
        ctx.translate(it.x * (1 - k), it.y * (1 - k) - S * 0.15);
        ctx.scale(k, k);
      }
      if (it.cat === "landscape") a = drawLandscape(ctx, it, sx, sy, icon);
      else if (it.cat === "architecture") a = drawArch(ctx, it, icon);
      else if (it.cat === "market") a = drawMarket(ctx, it, icon);
      else if (it.cat === "activity") a = drawActivity(ctx, it, icon);
      else if (it.cat === "food") { a = drawFood(ctx, it, icon); if (!still) wisps(ctx, it.x, it.y - icon * px * 0.4, icon * px, it.lv, it.ph, "#fbf8f2"); }
      if (far) { ctx.restore(); ctx.restore(); }
      if (a) animated++;
      hit(it.x, it.y - icon * px * 0.35, icon * px * 0.75, it.k);
    }
    ctx.globalAlpha = 1;
    Q.flush(ctx);
  }

  // --- the motion item ------------------------------------------------------------------------------------------------------
  const cap = M.frameCap(1000 / 30);
  const perf = app.perf ? (app.perf.regions = []) : [];
  let clockMs = 0, clockAt = 0, wasAnimated = false;
  const anyOn = () => on.land || on.arch || on.life || on.weather || on.food;
  const running = () => anyOn() && wasAnimated && !M.idle && M.enabled;
  if (anyOn()) (globalThis.requestIdleCallback || ((fn) => setTimeout(fn, 400)))(() => ensure(), { timeout: 3000 });
  M.register({
    id: "regions", z: 93, belowLabels: true,
    active: () => running() && cap.due(),
    draw(ctx, cam, _a, f) {
      if (!anyOn()) { nh = 0; wasAnimated = false; return; }
      if (!D) { ensure(); return; }
      const t0 = performance.now();
      if (running()) { clockMs += clockAt ? Math.min(t0 - clockAt, 250) : 0; clockAt = t0; } else clockAt = 0;
      cap.drew();
      frame(ctx, cam, f, clockMs / 1000);
      wasAnimated = animated > 0;
      if (drawn && perf.push(performance.now() - t0) > 240) perf.shift();
    },
  });

  // --- hover and click: a static layer that draws nothing and hits last frame's items -------------------------------------
  const byK = () => { const m = new Map(); for (const it of items) m.set(it.k, it); return m; };
  let index = null;
  function tipLine(it) {
    if (it.cat === "market" && it.lv <= 0.02) return t("Not market time now: see the card for its day");
    if (it.cat === "market") return t("Market in session now");
    if (it.cat === "food" && it.lv > 0.03) return t("Steaming at meal time (illustrative)");
    return "";
  }
  app.registerStaticLayer({
    id: "regions", z: 96, snapshot: false,
    visible: anyOn,
    draw() {},
    hit(x, y) {
      let best = -1, bd = Infinity;
      for (let k = 0; k < nh; k++) { const d = (x - hx[k]) ** 2 + (y - hy[k]) ** 2; if (d < hr[k] * hr[k] && d < bd) { bd = d; best = k; } }
      if (best < 0) return null;
      if (!index || index.size !== items.length) index = byK();
      return index.get(hi[best]) || null;
    },
    tooltip: (it) => {
      const line = tipLine(it);
      return `<b>${esc(itemName(it))}</b><br><span class="muted">${esc(kindLabel(it))}${line ? ` · ${esc(line)}` : ""}</span><br>${esc(t("Click: culture card"))}`;
    },
    click(it) { card.open(it); return true; },
  });

  // --- switches ---------------------------------------------------------------------------------------------------------------
  const TOG = [
    ["land", "nature", "🏞", "Seasonal landscapes", "Each region's landscapes in their season, at the places the sources name: terraced rice by the month's stage, buckwheat and coffee blossom in their months, karst, dunes, lagoons, salt fields, red basalt, orchards, mangroves and the Mekong flood season. Months from the quoted sources; the patches, colours and motion are illustrative. Hidden under a theme."],
    ["arch", "culture", "🛖", "Regional architecture", "Stilt houses, nhà rông, nhà rường, old towns, Khmer pagodas and Cham towers at real places (Wikipedia, Wikidata): hearth smoke by day, warm windows and lanterns at night by the computed sun. Icons, smoke and lights are illustrative."],
    ["life", "living", "🛶", "Regional life", "Highland markets on their real weekday, floating markets at dawn, basket boats, ghe and xuồng, cyclos in Hà Nội's old quarter, horses in the northern highlands and coffee pickers in the harvest months, at places the sources name. The figures, their number, motion and any hours without a quote are illustrative."],
    ["weather", "weather", "🌫", "Seasonal weather by region", "The typical weather of each region's season from the sources (not a forecast): drizzle over the north in February and March as a soft haze with slow specks, the hot dry gió Lào over the North Central coast from April to September. Illustrative motion. Hidden under a theme."],
    ["food", "culture", "🍜", "Regional food", "Each region's dishes at their home town (quoted sources), steaming at meal hours: breakfast dishes in the morning. The hours and steam are illustrative."],
  ];
  for (const [id, group, icon, lbl, title] of TOG) {
    app.ui?.addMapToggle?.({ id: `regions-${id}`, group, icon, default: true, nature: "measured", label: t(lbl), title: t(title),
      get: () => on[id], set: (val) => { on[id] = !!val; if (anyOn()) ensure(); key = NaN; wasAnimated = true; app.requestDraw(); } });
  }

  app.regions = { on, card, get items() { return items; }, get data() { return D; }, get weather() { return wx; },
    get state() { return { ...T, drawn, hits: nh, animated }; }, at: (k) => (k < nh ? { x: hx[k], y: hy[k], k: hi[k] } : null),
    CAT_OF_TOGGLE };
}
