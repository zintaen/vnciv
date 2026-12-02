// City View map layer: the province's glowing border and its communes and wards (world space, on land only) and, in
// screen space, each unit's badge at its pole of inaccessibility (population 2025 + dominant land use), labels for the metro's resource sites and the district plaques (the
// metro's real districts from districts.json, at schematic positions: see model.js placeDistricts). The border sits under the banners; the marks draw over the faded neighbour banners but under the open
// city's own (see drawMarks). Share images get both (snapshot: true).
import { drawIcon, hasIcon } from "../../icons.js";
import { compact } from "./fmt.js";
import { fixed } from "../../format.js";
import { css } from "../../color.js";
import { LAND, resourceValue } from "./model.js";
import { stateOutline } from "../../world.js";
import { shoreRegions, strokeOnLand } from "../../render/art/water.js";
import { communePath } from "../communes/index.js";
import { t } from "../../i18n.js";

const SANS = "Be Vietnam Pro, -apple-system, 'Segoe UI', system-ui, sans-serif";
const SERIF = 'AtlasVN Serif, "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function hexScreen(ctx, sx, sy, r) {
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = ((60 * k - 30) * Math.PI) / 180;
    const x = sx + r * Math.cos(a), y = sy + r * Math.sin(a);
    if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.closePath();
}

// A district without an icon in the set (the Encampment): a small tent on a disc in its colour.
function tentMark(ctx, x, y, r) {
  const k = r * 0.5;
  ctx.beginPath();
  ctx.moveTo(x, y - k);
  ctx.lineTo(x + k * 0.95, y + k * 0.7);
  ctx.lineTo(x - k * 0.95, y + k * 0.7);
  ctx.closePath();
  ctx.fillStyle = "#f3e6c4";
  ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.06);
  ctx.strokeStyle = "#120d06";
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y - k * 0.1);
  ctx.lineTo(x + k * 0.32, y + k * 0.7);
  ctx.lineTo(x - k * 0.32, y + k * 0.7);
  ctx.closePath();
  ctx.fillStyle = "#3a2a1a";
  ctx.fill();
}

const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * createMapLayer(app, {focusRect}) registers the overlays; set(model) shows a city (null: none).
 * focusRect(ctx, cam) → the open city's banner rect on screen (css px) or null: the marks keep out of its way.
 * Returns {set, focus(cell), landColor(key), dispose()}.
 */
export function createMapLayer(app, { focusRect = () => null } = {}) {
  let view = null; // {model, lines: the communes' borders (Path2D) once they are in}
  let focusCell = -1;
  let hovered = null; // the commune or ward under the pointer (communes.json record)

  function set(model) {
    view = model ? { model, lines: null } : null;
    hovered = null;
  }
  // The communes' borders as one path, built once the units are attached (model.units).
  function lines(m) {
    if (view.lines?.n === m.units.length) return view.lines.path;
    const path = new Path2D();
    for (const u of m.units) path.addPath(communePath(m.cm, u.c));
    view.lines = { n: m.units.length, path };
    return path;
  }

  /** The unit's outline: the very path the selected province is outlined with (world.js stateOutline). */
  const unitPath = (m) => (m.unit.index >= 0 ? stateOutline(app.w, m.unit.index).path : null);

  const border = {
    id: "cityview-border", z: 6, space: "world", snapshot: true,
    draw(ctx, cam) {
      if (!view) return;
      const m = view.model, w = app.w, s = cam.scale;
      const P = unitPath(m);
      if (!P) return;
      const col = m.stateRGB;
      const land = shoreRegions(w).land;
      ctx.save();
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      // Everything but the province's land steps back (its bays and sea too: owner, 2026-12-01, land only).
      ctx.fillStyle = "rgba(6,10,18,.42)";
      if (view.dim?.P !== P) {
        const d = new Path2D();
        d.rect(-1e5, -1e5, 2e5 + w.raw.width, 2e5 + w.raw.height);
        d.addPath(P);
        view.dim = { P, d };
      }
      ctx.fill(view.dim.d, "evenodd");
      ctx.clip(P, "evenodd");
      ctx.fill(shoreRegions(w).water, "evenodd");
      ctx.restore();
      ctx.save();
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.clip(land, "evenodd");
      ctx.clip(P, "evenodd");
      ctx.fillStyle = css(col, 0.07);
      ctx.fill(P, "evenodd");
      // The communes and wards: thin, low-contrast borders inside the province, on land; the one under the pointer lit.
      if (m.units.length && s * app.w.grid.R >= 6) {
        if (hovered) {
          ctx.fillStyle = "rgba(255,244,210,.2)";
          ctx.fill(communePath(m.cm, hovered), "evenodd");
        }
        ctx.strokeStyle = "rgba(255,250,236,.5)";
        ctx.lineWidth = 2.4 / s;
        ctx.stroke(lines(m));
        ctx.strokeStyle = css(col.map((v) => v * 0.45), 0.95);
        ctx.lineWidth = 1.1 / s;
        ctx.stroke(lines(m));
        if (hovered) {
          ctx.strokeStyle = "#fff4cf";
          ctx.lineWidth = 2.2 / s;
          ctx.stroke(communePath(m.cm, hovered));
        }
      }
      ctx.restore();
      ctx.save();
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      // One clear, still outline (owner 2D-2: no dark under-line, no marching dashes): a soft glow under one line.
      strokeOnLand(ctx, w, P, (Q, k) => {
        ctx.strokeStyle = css(col, 0.22);
        ctx.lineWidth = (k * 10) / s;
        ctx.stroke(Q);
        ctx.strokeStyle = css(col, 1);
        ctx.lineWidth = (k * 2.6) / s;
        ctx.stroke(Q);
      });
      // The focused site (a resource row hovered in the city screen): a ring, not a hex (phase K).
      if (focusCell >= 0) {
        const g = app.w.grid;
        ctx.beginPath();
        ctx.arc(g.cx(focusCell), g.cy(focusCell), Math.max(g.R * 0.7, 14 / s), 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,230,150,.18)";
        ctx.fill();
        ctx.strokeStyle = "#ffe9a8";
        ctx.lineWidth = 2.5 / s;
        ctx.stroke();
      }
      ctx.restore();
    },
  };

  // The marks: unit badges, district plaques and site labels, laid out together so they keep clear of each
  // other and of the open city's banner. Live, they draw in two passes around the banners (render/banners.js runs
  // between overlay z < 100 and z >= 100): whatever overlaps the open city's banner goes under it (z 8), everything
  // else over the faded neighbour banners (z 120), so no other city's plate can bury the metro. Share images keep
  // a single pass under all banners (they only take overlays below z 100).
  function drawMarks(ctx, cam, pass) {
    if (!view) return;
    const m = view.model;
    const g = app.w.grid;
    const Rpx = g.R * cam.scale;
    if (Rpx < 7) return;
    const onScreen = (sx, sy, pad) => sx > -pad && sy > -pad && sx < cam.w + pad && sy < cam.h + pad;
    ctx.textBaseline = "middle";
    const banner = cam === app.cam ? focusRect(ctx, cam) : null; // measured for the live view only
    // Draw `fn` in this pass? Under the banner → the "under" pass; else the "over" pass; "all" draws both.
    const mine = (rect) => pass === "all" || (pass === "under") === !!(banner && overlaps(rect, banner));

    // 2. Districts (real, from districts.json; schematic positions): hex plaques with the industry icon and, nearer, its name and LQ. Their screen
    //    rects (with the label) and the open city's banner are the obstacles the site labels keep clear of.
    const obstacles = banner ? [{ x: banner.x - 2, y: banner.y - 2, w: banner.w + 4, h: banner.h + 4 }] : [];
    const plaques = []; // laid out first (they win every collision), drawn after the pills
    const plaque = (d, sx, sy, r, label) => plaques.push([d, sx, sy, r, label]);
    // A plaque's screen rect with its label text ("" = icon only), and its label width.
    const plaqueBox = (sx, sy, r, txt) => {
      if (!txt) return { rect: { x: sx - r, y: sy - r, w: 2 * r, h: 2 * r }, tw: 0 };
      ctx.font = `600 ${Math.round(Math.min(11, Math.max(9, r * 0.32)))}px ${SANS}`;
      const tw = ctx.measureText(txt).width + 10;
      return { rect: { x: Math.min(sx - r, sx - tw / 2), y: sy - r, w: Math.max(2 * r, tw), h: r * 0.98 + 7 + r }, tw };
    };
    const drawPlaque = (d, sx, sy, r, txt, rect, tw) => {
      const label = !!txt;
      if (!mine(rect)) return;
      hexScreen(ctx, sx, sy, r);
      const grd = ctx.createLinearGradient(sx, sy - r, sx, sy + r);
      grd.addColorStop(0, d.color);
      grd.addColorStop(1, "rgba(10,14,20,.92)");
      ctx.fillStyle = grd;
      ctx.globalAlpha = 0.92;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = Math.max(1.5, r * 0.09);
      ctx.strokeStyle = "#120d06";
      ctx.stroke();
      ctx.lineWidth = Math.max(1, r * 0.05);
      ctx.strokeStyle = "#e8c77a";
      ctx.stroke();
      const iy = sy - (label ? r * 0.08 : 0);
      if (!(d.icon && hasIcon(d.icon) && drawIcon(ctx, d.icon, sx, iy, r * 1.05, { bg: d.color }))) tentMark(ctx, sx, iy, r);
      if (label) {
        ctx.font = `600 ${Math.round(Math.min(11, Math.max(9, r * 0.32)))}px ${SANS}`;
        const ty = sy + r * 0.98;
        roundRect(ctx, sx - tw / 2, ty - 7, tw, 14, 7);
        ctx.fillStyle = "rgba(8,12,18,.92)";
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = "rgba(232,199,122,.7)";
        ctx.stroke();
        ctx.fillStyle = "#f3e6c4";
        ctx.textAlign = "center";
        ctx.fillText(txt, sx, ty + 0.5);
      }
    };
    if (Rpx >= 9) {
      const r = Math.max(9, Math.min(30, Rpx * 0.42));
      const label = Rpx >= 36;
      for (const d of m.placed) {
        const [sx, sy] = cam.toScreen(d.x, d.y);
        if (onScreen(sx, sy, r * 3)) plaque(d, sx, sy, r, label);
      }
      if (m.inCity.length && m.city.cell != null && Rpx >= 22) {
        // Small metros: the remaining districts in a row across the lower part of the city's hex.
        const [cx, cy] = cam.toScreen(g.cx(m.city.cell), g.cy(m.city.cell));
        const n = m.inCity.length;
        const rMax = Math.max(8, Math.min(15, Rpx * 0.17));
        const step = Math.min(rMax * 2.3, (Rpx * 1.6) / Math.max(1, n));
        const rr = Math.max(6, Math.min(rMax, step / 2.15));
        m.inCity.forEach((d, k) => plaque(d, cx + (k - (n - 1) / 2) * step, cy + Rpx * 0.62, rr, false));
      }
    }

    // Plaques collide with each other (in rank order): a label that would run into an earlier plaque shortens to
    // its LQ ("×4,2"), then to the icon alone.
    const laid = [];
    for (const [d, sx, sy, r, label] of plaques) {
      const lq = d.lq != null ? `×${fixed(d.lq, 1)}` : "";
      const tries = label ? [`${clip(d.short || "", 18)}${lq ? ` ${lq}` : ""}`, lq, ""] : [""];
      let box;
      for (const txt of tries) {
        box = { txt, ...plaqueBox(sx, sy, r, txt) };
        if (!txt || !laid.some((o) => overlaps(o.rect, box.rect))) break;
      }
      laid.push({ d, sx, sy, r, ...box });
    }
    const plaqueRects = laid.map((o) => o.rect);

    // 1. Unit badges: [people 12K | land 41%] at each commune's or ward's pole of inaccessibility (communes_land.json),
    //    most populous first; each gives way to the plaques, the open city's banner and the badges already placed
    //    (declutter), so zooming in shows more of them. Phones: at most a dozen.
    if (Rpx >= 9 && m.units.length) {
      const full = Rpx >= 30;
      const max = cam.w <= 700 ? 12 : Infinity;
      const taken = [];
      for (const u of m.units) {
        if (taken.length >= max) break;
        const [sx, sy] = cam.toScreen(u.x, u.y);
        if (!onScreen(sx, sy, 60)) continue;
        const W = pillWidth(ctx, u, full), h = full ? 16 : 13;
        const rect = { x: sx - W / 2 - 2, y: sy - h / 2 - 2, w: W + 4, h: h + 4 };
        if ((banner && overlaps(rect, banner)) || taken.some((o) => overlaps(o, rect)) || plaqueRects.some((o) => overlaps(o, rect))) continue;
        taken.push(rect);
        obstacles.push(rect);
        if (mine(rect)) pill(ctx, sx, sy, u, full);
      }
    }
    for (const o of laid) drawPlaque(o.d, o.sx, o.sy, o.r, o.txt, o.rect, o.tw);
    obstacles.push(...plaqueRects);

    // 3. Resource sites of the metro: a label per hex (the biggest site, "+N" more). Each label tries a few spots
    //    around its hex (above, higher, below the yield pill) and takes the first one clear of the plaques, the
    //    city's banner and the labels already placed; with no clear spot the name is left out (the site keeps its
    //    ring, and the Resources list names it). The focused site is placed first and always shown.
    if (Rpx >= 14) {
      const cells = [...m.siteCells.keys()];
      if (focusCell >= 0 && m.siteCells.has(focusCell)) cells.sort((a, b) => (b === focusCell) - (a === focusCell));
      for (const cell of cells) {
        const list = m.siteCells.get(cell);
        const [sx, sy0] = cam.toScreen(g.cx(cell), g.cy(cell));
        if (!onScreen(sx, sy0, 160)) continue;
        const top = list[0];
        const isCity = cell === m.city.cell;
        const name = clip(top.item.name || t(top.type?.name || ""), Rpx >= 40 ? 26 : 16);
        const val = Rpx >= 30 ? resourceValue(top.item, top.type, compact) : "";
        const more = list.length > 1 ? ` +${list.length - 1}` : "";
        const W = siteLabelWidth(ctx, name, val, more), H = 17;
        const below = sy0 + Rpx * 0.56 + H / 2;
        const spots = isCity
          ? [sy0 + Rpx * 0.98, sy0 + Rpx * 0.98 + H + 3]
          : [sy0 - Rpx * 0.56, sy0 - Rpx * 0.56 - H - 3, below];
        const focused = cell === focusCell;
        const boxAt = (y) => ({ x: sx - W / 2 - 2, y: y - H / 2 - 2, w: W + 4, h: H + 4 });
        let sy = spots.find((y) => !obstacles.some((o) => overlaps(o, boxAt(y))));
        if (sy == null && focused) sy = spots[0];
        if (sy == null) continue;
        const box = boxAt(sy);
        obstacles.push(box);
        // A focused label forced onto the banner still goes over it: it is what the viewer is pointing at.
        if (pass === "all" || (pass === "over") === (focused || !(banner && overlaps(box, banner)))) {
          siteLabel(ctx, sx, sy, name, val, more, top.type?.color || "#c9a45c", focused);
        }
      }
    }
  }

  const live = (cam) => cam === app.cam;
  const marksUnder = {
    id: "cityview-marks", z: 8, space: "screen", snapshot: true,
    draw(ctx, cam) { drawMarks(ctx, cam, live(cam) ? "under" : "all"); },
  };
  const marksOver = {
    id: "cityview-marks-over", z: 120, space: "screen",
    draw(ctx, cam) { if (live(cam)) drawMarks(ctx, cam, "over"); },
  };

  // A unit's population on its badge: the official 2025 figure, or "≈" a WorldPop estimate where there is none.
  const popTxt = (u) => (u.pop == null ? "–" : `${u.est ? "≈" : ""}${compact(u.pop)}`);

  function pillWidth(ctx, t, full) {
    const h = full ? 16 : 13;
    ctx.font = `600 ${full ? 10 : 9}px ${SANS}`;
    const resTxt = popTxt(t);
    const landTxt = t.land && full ? `${Math.round(t.land.share * 100)}%` : "";
    const ic = h - 4;
    const wRes = ic + 2 + ctx.measureText(resTxt).width;
    const wLand = t.land ? ic + (landTxt ? 2 + ctx.measureText(landTxt).width : 0) : 0;
    return 8 + wRes + (t.land ? 6 : 0) + wLand;
  }

  function pill(ctx, sx, sy, t, full) {
    const h = full ? 16 : 13;
    const fs = full ? 10 : 9;
    ctx.font = `600 ${fs}px ${SANS}`;
    const resTxt = popTxt(t);
    const landTxt = t.land && full ? `${Math.round(t.land.share * 100)}%` : "";
    const ic = h - 4;
    const wRes = ic + 2 + ctx.measureText(resTxt).width;
    const wLand = t.land ? ic + (landTxt ? 2 + ctx.measureText(landTxt).width : 0) : 0;
    const gap = t.land ? 6 : 0;
    const W = 8 + wRes + gap + wLand;
    const x = sx - W / 2, y = sy - h / 2;
    roundRect(ctx, x, y, W, h, h / 2);
    ctx.fillStyle = "rgba(8,12,18,.86)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(201,164,92,.55)";
    ctx.stroke();
    let px = x + 4;
    drawIcon(ctx, "pop", px + ic / 2, sy, ic, { medallion: false, color: "#dfe8f2", shadow: false });
    px += ic + 2;
    ctx.fillStyle = "#f3e6c4";
    ctx.textAlign = "left";
    ctx.fillText(resTxt, px, sy + 0.5);
    px += wRes - ic - 2 + gap;
    if (t.land) {
      const rgb = LAND_COLORS[t.land.key], lic = LAND_ICON[t.land.key];
      if (lic && hasIcon(lic)) {
        drawIcon(ctx, lic, px + ic / 2, sy, ic, { medallion: false, color: rgb, shadow: false });
      } else {
        ctx.beginPath();
        ctx.arc(px + ic / 2, sy, ic * 0.32, 0, Math.PI * 2);
        ctx.fillStyle = rgb;
        ctx.fill();
      }
      if (landTxt) {
        ctx.fillStyle = rgb;
        ctx.fillText(landTxt, px + ic + 2, sy + 0.5);
      }
    }
  }

  function siteLabelWidth(ctx, name, val, more) {
    ctx.font = `bold 11px ${SERIF}`;
    const nw = ctx.measureText(name).width;
    ctx.font = `600 10px ${SANS}`;
    const vw = val ? ctx.measureText(val).width + 6 : 0;
    const mw = more ? ctx.measureText(more).width + 2 : 0;
    return 14 + nw + vw + mw + 8;
  }

  function siteLabel(ctx, sx, sy, name, val, more, color, focused) {
    ctx.font = `bold 11px ${SERIF}`;
    const nw = ctx.measureText(name).width;
    ctx.font = `600 10px ${SANS}`;
    const vw = val ? ctx.measureText(val).width + 6 : 0;
    const mw = more ? ctx.measureText(more).width + 2 : 0;
    const W = 14 + nw + vw + mw + 8, h = 17;
    const x = sx - W / 2, y = sy - h / 2;
    roundRect(ctx, x, y, W, h, 3);
    ctx.fillStyle = focused ? "rgba(60,44,14,.95)" : "rgba(10,14,20,.9)";
    ctx.fill();
    ctx.lineWidth = focused ? 1.6 : 1;
    ctx.strokeStyle = focused ? "#ffe9a8" : "rgba(201,164,92,.75)";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + 8, sy, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(0,0,0,.6)";
    ctx.stroke();
    ctx.textAlign = "left";
    ctx.font = `bold 11px ${SERIF}`;
    ctx.fillStyle = "#f6dc96";
    ctx.fillText(name, x + 14, sy + 0.5);
    ctx.font = `600 10px ${SANS}`;
    if (val) {
      ctx.fillStyle = "#e9dfc6";
      ctx.fillText(val, x + 14 + nw + 6, sy + 0.5);
    }
    if (more) {
      ctx.fillStyle = "#b9ab88";
      ctx.fillText(more, x + 14 + nw + vw + 2, sy + 0.5);
    }
  }

  const LAND_COLORS = {}, LAND_ICON = Object.fromEntries(LAND.map((g) => [g.key, g.icon]));
  for (const g of LAND) {
    const rgb = app.w.coverRGB?.[g.cover];
    // Lifted a little so the glyph reads on the dark pill.
    LAND_COLORS[g.key] = rgb ? css(rgb.map((v) => Math.min(255, v * 0.55 + 255 * 0.45))) : "#d8cfb4";
  }

  const offs = [app.registerOverlay(border), app.registerOverlay(marksUnder), app.registerOverlay(marksOver)];
  return {
    set,
    hover(c) {
      if (c === hovered) return;
      hovered = c || null;
      app.requestDraw();
    },
    get hovered() { return hovered; },
    focus(cell) {
      if (cell === focusCell) return;
      focusCell = cell ?? -1;
      app.requestDraw();
    },
    landColor: (key) => LAND_COLORS[key],
    border, unitPath, // (the regress check draws the border alone: nothing it paints may fall on the sea)
    dispose() { offs.forEach((f) => f()); },
  };
}
