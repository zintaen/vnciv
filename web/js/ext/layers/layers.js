// Static map layers for the map art, as factories over a model (model.js) and a switch state, so the app
// (index.js) and the art gallery (web/dev/gallery.js) draw exactly the same thing.
//
//   makeLayers(model, on, {tips}) → [layer, …]   on = {roads, rail, hubs, military, wonders, trade} (booleans, read live)
//
// z (render/map.js Z): roads 55, rail 56, protected 57, restricted 58, hubs 65, forts 66, wonders 67, plates 68, trade
// 85. All in the cached static map; nothing animates.
import { drawRoads, drawRail, drawPort, drawAirport, drawTradeRoutes, hitRoute, ROAD_MIN_RPX } from "../../render/art/improvements.js";
import { drawFort, drawRestricted, drawProtected, drawWonder, drawPlaque } from "../../render/art/sites.js";
import { visibleSites, siteSize, hitSites } from "./model.js";
import { esc } from "../../format.js";
import { SYM } from "../../render/art/sprites.js";
import { t, lang } from "../../i18n.js";

// parks and ranges are drawn as rings round their 5 km cells: from the city view on such a ring reads as a true boundary, so it goes
const AREA_MAX_RPX = 200;

const inVp = (it, vp, padKm) => it.x > vp.x0 - padKm && it.x < vp.x1 + padKm && it.y > vp.y0 - padKm && it.y < vp.y1 + padKm;

/** Draw a list of sites with their painter (world transform, sizes from css px). Each claims its box first (the
 *  map's shared declutter, o.claim): a site under another layer's icon or a label is left out, and `hidden` keeps it
 *  out of the hit test too. */
function drawSites(ctx, vp, o, list, paint, hidden) {
  const s = vp.s;
  const pad = 90 / s;
  for (const it of list) {
    if (!inVp(it, vp, pad)) continue;
    const size = siteSize(it, o.Rpx) / s, r = size * 0.65; // (the drawn glyph, with its plinth and shadow, is wider than its nominal size)
    if (o.claim && !o.claim(it.x - r, it.y - 1.4 * r, it.x + r, it.y + r)) { hidden.add(it); continue; } // (the glyph stands a little above its point)
    hidden.delete(it);
    if (it.dim) ctx.globalAlpha = 0.5;
    // (its size law through a gesture: sprites.js SYM)
    const s0 = siteSize(it, o.Rpx);
    SYM.law = (rpx) => siteSize(it, rpx) / s0;
    paint(it, size);
    SYM.law = null;
    ctx.globalAlpha = 1;
  }
}
const wdOf = (it) => /-(Q\d+)$/.exec(it.data.id)?.[1]; // (lm-Q2670019)
const shown = (list, hidden) => (hidden.size ? list.filter((it) => !hidden.has(it)) : list);

export function makeLayers(model, on, { tips = {}, app = null, wantLines = null } = {}) {
  const m = model;
  const ver = () => `v${m.version}`;
  const grid = () => m.w.grid;
  // While a lens colours the map, roads and rail fade so the data stays readable.
  const lensAlpha = (o) => (o.lens ? 0.55 : 1);

  // From BORDER_CLIP_RPX the roads stop at the national border (the lines are cut by hex, and a border hex lies partly
  // abroad: QL.22 drawn ~1.5 km into Cambodia, loop 2D L3). The clip:
  // the provinces' real outlines (ext/basemap) and the water hexes (a causeway over a bay stays). Cached per outline set.
  const BORDER_CLIP_RPX = 30;
  let clipOf = null, clipPath = null;
  function nationClip(w) {
    const A = w.admin?.["34"];
    if (!A) return null;
    if (clipOf === A) return clipPath;
    // (every ring wound the same way, so the nonzero fill is their union: a province ring and a water hex wound
    // against each other would cut a hole where they overlap)
    const P = new Path2D(), g = w.grid;
    const ring = (pts) => {
      let a = 0;
      for (let k = 0, n = pts.length; k < n; k += 2) { const j = (k + 2) % n; a += pts[k] * pts[j + 1] - pts[j] * pts[k + 1]; }
      const n = pts.length >> 1, at = (k) => (a >= 0 ? k : n - 1 - k);
      P.moveTo(pts[2 * at(0)], pts[2 * at(0) + 1]);
      for (let k = 1; k < n; k++) P.lineTo(pts[2 * at(k)], pts[2 * at(k) + 1]);
      // (no closePath: a clip closes its shapes, and over 100,000 rings Chromium's cost 3.4 s)
    };
    for (const L of A.loops.values()) for (const pts of L) ring(pts);
    const hex = g.corners.flat(), q = new Float64Array(12);
    for (let i = 0; i < g.size; i++) {
      if (!w.water[i]) continue;
      const x = g.cx(i), y = g.cy(i);
      for (let k = 0; k < 12; k += 2) { q[k] = x + hex[k]; q[k + 1] = y + hex[k + 1]; }
      ring(q);
    }
    clipOf = A; clipPath = P;
    return P;
  }
  const roads = {
    id: "roads", z: 55, minRpx: ROAD_MIN_RPX,
    visible: () => { if (on.roads) wantLines?.(); return !!on.roads && !!m.net; }, // (minRpx is checked first)
    sig: ver,
    draw(ctx, vp, w, o) {
      ctx.globalAlpha = lensAlpha(o);
      if (o.Rpx >= BORDER_CLIP_RPX) { const c = nationClip(w); if (c) ctx.clip(c); } // (the layer's own save/restore: map.js)
      drawRoads(ctx, m.net, vp, o, w.bridgeDecks);
    },
  };
  const rail = {
    id: "rail", z: 56, minRpx: ROAD_MIN_RPX,
    visible: () => { if (on.rail) wantLines?.(); return !!on.rail && !!m.net; },
    sig: ver,
    draw(ctx, vp, w, o) {
      w.offRivers?.(ctx, vp, o.Rpx); // (a street tile draws its own, true to the metre: this line is up to 34 m off, and lay under the tile's ground)
      ctx.globalAlpha = lensAlpha(o);
      drawRail(ctx, m.net, vp, o);
    },
  };
  if (app?.w) app.w.tileRail = (ctx, vp, o, tiles) => { if (on.rail) drawRail(ctx, { rail: tiles }, vp, o); }; // (ext/world footprints)
  const protectedLand = {
    id: "protected", z: 57, minRpx: 3,
    visible: () => !!on.wonders && m.parks.length > 0,
    sig: ver,
    draw(ctx, vp, w, o) {
      if (o.lens || o.Rpx >= AREA_MAX_RPX) return; // a lens owns the hex colours
      drawProtected(ctx, m.parks, vp, o);
    },
    hit(x, y, Rpx) {
      if (app?.state?.lens || Rpx >= AREA_MAX_RPX) return null; // not drawn (draw above): no tooltip either
      const cell = grid().cellAt(x, y);
      if (cell < 0) return null;
      for (const p of m.parks) if (p.cells.has(cell)) return { kind: "park", data: p.wonder };
      return null;
    },
    tooltip: (it) => tips.park?.(it.data, m) ?? null,
  };
  const restricted = {
    id: "restricted", z: 58, minRpx: 3,
    visible: () => !!on.military && m.ranges.length > 0,
    sig: ver,
    draw(ctx, vp, w, o) {
      if (o.Rpx < AREA_MAX_RPX) drawRestricted(ctx, m.ranges, vp, o);
    },
    hit(x, y, Rpx) {
      if (Rpx >= AREA_MAX_RPX) return null;
      const cell = grid().cellAt(x, y);
      if (cell < 0) return null;
      // forts on top get their own hit first (higher z); here, the range whose hexes hold the pointer
      for (const r of m.ranges) if (r.cells.has(cell)) return { kind: "range", data: r.range };
      return null;
    },
    tooltip: (it) => tips.range?.(it.data, m) ?? null,
  };
  const hubs = {
    id: "hubs", z: 67, minRpx: 10, // (z: wonders, forts, then hubs claim their spots, render/map.js o.claim)
    visible: () => !!on.hubs && (m.ports.length > 0 || m.airports.length > 0),
    sig: ver,
    list: (Rpx) => visibleSites(m, "hubs", [...m.ports, ...m.airports], Rpx),
    draw(ctx, vp, w, o) {
      drawSites(ctx, vp, o, hubs.list(o.Rpx), (it, size) => {
        if (it.kind === "port") drawPort(ctx, it.x, it.y, size, { tier: it.tier, type: it.data.type });
        else drawAirport(ctx, it.x, it.y, size, { tier: it.tier });
      }, hubs.hidden);
    },
    warm(ctx, vp, w, o) { hubs.draw(ctx, vp, w, o); },
    hidden: new Set(),
    hit: (x, y, Rpx) => hitSites(shown(hubs.list(Rpx), hubs.hidden), x, y, Rpx, grid()),
    tooltip: (it) => (it.kind === "port" ? tips.port?.(it.data, m) : tips.airport?.(it.data, m)) ?? null,
  };
  const forts = {
    id: "forts", z: 66, minRpx: 8,
    visible: () => !!on.military && m.installations.length > 0,
    sig: ver,
    list: (Rpx) => visibleSites(m, "forts", m.installations, Rpx),
    draw(ctx, vp, w, o) {
      drawSites(ctx, vp, o, forts.list(o.Rpx), (it, size) => {
        drawFort(ctx, it.fort, it.x, it.y, size, { tier: it.tier, joint: !!it.data.joint, muted: !!it.muted, coastal: it.coastal, airfield: !!it.airfield });
      }, forts.hidden);
    },
    warm(ctx, vp, w, o) { forts.draw(ctx, vp, w, o); },
    hidden: new Set(),
    hit: (x, y, Rpx) => hitSites(shown(forts.list(Rpx), forts.hidden), x, y, Rpx, grid()),
    tooltip: (it) => tips.fort?.(it.data, m) ?? null,
  };
  const wonders = {
    id: "wonders", z: 65, minRpx: 2.4,
    visible: () => !!on.wonders && m.wonders.length > 0,
    sig: () => ver() + (m.w.modelledV || ""),
    list: (Rpx) => visibleSites(m, "wonders", m.wonders, Rpx),
    draw(ctx, vp, w, o) {
      // (a site the 2.5D layer draws as a model, w.modelled by Wikidata id: no glyph, its plate stays)
      const mod = m.w.modelled, list = wonders.drawn = wonders.list(o.Rpx).filter((it) => !mod?.has(wdOf(it)));
      drawSites(ctx, vp, o, list, (it, size) => {
        drawWonder(ctx, it.wkind, it.x, it.y, size, { variant: it.variant, motif: it.motif, rank: it.data.rank });
      }, wonders.hidden);
    },
    warm(ctx, vp, w, o) { wonders.draw(ctx, vp, w, o); },
    hidden: new Set(),
    hit: (x, y, Rpx) => hitSites(shown(wonders.list(Rpx), wonders.hidden), x, y, Rpx, grid()),
    tooltip: (it) => tips.wonder?.(it.data, m) ?? null,
  };
  const trade = {
    id: "trade", z: 85, minRpx: 2,
    visible: () => !!on.trade && m.routes.length > 0,
    sig: ver,
    draw(ctx, vp, w, o) {
      drawTradeRoutes(ctx, m.routes, vp, o);
    },
    hit: (x, y, Rpx) => {
      const rt = hitRoute(m.routes, x, y, Rpx, Rpx / grid().R);
      return rt ? { kind: "route", data: rt } : null;
    },
    tooltip: (it) => tips.route?.(it.data, m) ?? null,
  };
  // International arcs (trade.json international, in the map frame), under the domestic routes, on the same switch.
  const intl = {
    id: "trade-intl", z: 84, minRpx: 2,
    visible: () => !!on.trade && m.intl.length > 0,
    sig: ver,
    draw(ctx, vp, w, o) {
      drawTradeRoutes(ctx, m.intl, vp, o);
    },
    hit: (x, y, Rpx) => {
      const rt = hitRoute(m.intl, x, y, Rpx, Rpx / grid().R);
      return rt ? { kind: "route", data: rt } : null;
    },
    tooltip: (it) => tips.intlRoute?.(it.data, m) ?? null,
  };

  // Name plates under the forts (major ones, close in) and wonders, laid out together in one pass (wonders first, by
  // rank), so no two overlap; each keeps clear of where city banners stand and, in the City View, of the hexes that
  // hold a district plaque.
  const cvKey = () => {
    const cv = app?.cityView;
    const city = cv?.city;
    if (!city) return "";
    const mm = cv.model;
    return `${city.id}:${(mm?.placed || []).length}:${(mm?.inCity || []).length}:${(mm?.units || []).length}`;
  };
  const plates = {
    id: "plates", z: 68, minRpx: 30,
    visible: () => (!!on.wonders && m.wonders.length > 0) || (!!on.military && m.installations.length > 0),
    sig: () => `v${m.version}|${on.wonders ? 1 : 0}${on.military ? 1 : 0}|${cvKey()}`,
    draw(ctx, vp, w, o) {
      const list = [];
      if (on.wonders) list.push(...wonders.list(o.Rpx));
      if (on.military && o.Rpx >= 60) list.push(...forts.list(o.Rpx).filter((it) => it.tier === "major"));
      if (list.length) plaques(ctx, vp, o, list);
    },
  };

  // Screen rects (css px) where banner plates stand, a box above each sizeable city tile (a stand-in: banners follow hover).
  function bannerRects(o, vp) {
    const out = [];
    const floor = o.Rpx < 40 ? 1e5 : o.Rpx < 70 ? 4e4 : 0;
    const pad = 2 * m.w.grid.R;
    for (const [cell, city] of m.w.cityByCell) {
      if (!(city.population >= floor)) continue;
      const x = m.w.grid.cx(cell), y = m.w.grid.cy(cell);
      if (x < vp.x0 - pad || x > vp.x1 + pad || y < vp.y0 - pad || y > vp.y1 + pad) continue;
      const [sx, sy] = o.toScreen(x, y);
      const half = Math.min(110, 40 + String(city.name || "").length * 4);
      out.push([sx - half, sy - o.Rpx * 0.75 - (o.Rpx > 24 ? 52 : 30), sx + half, sy - o.Rpx * 0.35]);
    }
    return out;
  }

  function districtCells() {
    const mm = app?.cityView?.city ? app.cityView.model : null;
    const out = new Set();
    if (!mm) return out;
    for (const d of mm.placed || []) if (d && d.cell != null) out.add(d.cell);
    if ((mm.inCity || []).length && mm.city?.cell != null) out.add(mm.city.cell);
    return out;
  }

  // Name plates under the sites (screen space), skipping any that would overlap one already placed or a banner.
  function plaques(ctx, vp, o, list) {
    o.screen();
    const busy = districtCells();
    const placed = bannerRects(o, vp);
    // (City View: no plate on the open province's district plaques; the dock lists those sites)
    const mm = app?.cityView?.city ? app.cityView.model : null;
    for (const t of mm?.units || []) {
      if (t?.x == null || t?.y == null) continue;
      const [hx, hy] = o.toScreen(t.x, t.y);
      placed.push([hx - o.Rpx * 0.95, hy - o.Rpx, hx + o.Rpx * 0.95, hy + o.Rpx * 1.05]);
    }
    const scale = Math.min(1.2, 0.85 + o.Rpx / 200);
    const g = m.w.grid;
    for (const it of list) {
      if (!inVp(it, vp, 0)) continue;
      if (busy.size && (busy.has(g.cellAt(it.x, it.y)))) continue;
      const [sx, sy] = o.toScreen(it.x, it.y);
      const size = siteSize(it, o.Rpx);
      const text = (lang !== "vi" && it.data.short_en) || it.data.short || it.data.name || ""; // short_en: "VNU Hà Nội" for "ĐHQG Hà Nội"
      if (!text) continue;
      const kind = it.kind === "fort" ? "fort" : it.wkind;
      const y = sy + size * 0.42;
      const box = drawPlaque(ctx, text, sx, y, { kind, scale, measureOnly: true });
      if (placed.some((p) => box[0] < p[2] && p[0] < box[2] && box[1] < p[3] && p[1] < box[3])) continue;
      placed.push(box);
      drawPlaque(ctx, text, sx, y, { kind, scale });
      o.label?.(...box);
    }
    o.world();
  }

  return [roads, rail, protectedLand, restricted, hubs, forts, wonders, plates, intl, trade];
}
