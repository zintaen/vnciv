// The drawing half of ext/nature (imported the first time one of its switches is on): five cached static layers.
// Nothing animates; a layer re-renders only when its sig() changes (data in, the map's hour / month / history year,
// the sprite sheet arriving). Each file is fetched the first time its layer is drawn (on, and at a zoom that shows it).
import "../../i18n/vi-n14-layers.js"; // (first: the layer's Vietnamese strings, merged before its modules run)
import { t, lang } from "../../i18n.js";
import { esc, fixed, int } from "../../format.js";
import { lonLatToMap, mapToLonLat, hash01 } from "../../core/util.js";
import { vnTimeText } from "../../core/clock.js";
import { glowSprite } from "../flows/pulse.js";
import { sheetReady, drawN, kindN } from "./sheet.js";
import { clock, ramp, FIRE_AGES, fireAgeH, fireStyle, fireCells, LIGHT_RAMP, lightLevel, lightChange, pmBand, pmAt, worstMonths,
  quakeR, quakeColor, quakeShown, reefDot } from "./plan.js";

const TAU = Math.PI * 2;
const MID = 6, NEAR = 20; // hex radius css px (plan.js LAYERS: country < 6, region 6–20, near ≥ 20)
const muted = (s) => `<span class="muted">${s}</span>`;
const monthName = (m) => new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-GB", { month: "long", timeZone: "UTC" }).format(Date.UTC(2001, m - 1, 15));

export function attach(app, on) {
  const w = app.w, grid = w.grid, R = grid.R;
  const now = () => app.daynight?.now?.() ?? Date.now();
  const month = () => app.living?.month?.() ?? clock(now()).m;
  const provOf = (x, y) => { const i = grid.cellAt(x, y), o = i >= 0 ? w.raw.owner[i] : -1; return o >= 0 ? w.raw.states[o] : null; };
  const D = {}, loading = {};
  const load = (name, prep) => {
    if (D[name] || loading[name]) return D[name];
    loading[name] = app.loadData(name).then((d) => { if (d) { D[name] = prep(d); app.requestDraw?.(); } else loading[name] = null; },
      () => { loading[name] = null; });
    return null;
  };
  const nearest = (list, x, y, rad) => { // rad(it) → hit radius in map units
    let best = null, bd = Infinity;
    for (const it of list) { const d = (it.x - x) ** 2 + (it.y - y) ** 2, r = rad(it); if (d <= r * r && d < bd) { bd = d; best = it; } }
    return best;
  };
  const ms = {}; // last draw time per layer (debugging: app.natureLayers.ms)
  const reg = (L) => { const d = L.draw; L.draw = (...a) => { const t0 = performance.now(); d(...a); ms[L.id] = performance.now() - t0; }; app.registerStaticLayer(L); };
  app.natureLayers = { ms, data: D };
  const inView = (vp, x, y, m) => x > vp.x0 - m && x < vp.x1 + m && y > vp.y0 - m && y < vp.y1 + m;

  // --- fires --------------------------------------------------------------------------------------------------------
  let fireDrawn = [];
  const fireDoc = () => load("nature_fires", (d) => {
    const rows = (d.fires || []).map((r) => { const [x, y] = lonLatToMap(r[1], r[0]); return { r, x, y }; }).sort((a, b) => (a.r[2] < b.r[2] ? -1 : 1));
    const cells = fireCells(d.fires || [], (lat, lon) => grid.cellAt(...lonLatToMap(lon, lat)));
    return { d, rows, cells: [...cells].map(([c, e]) => ({ c, e, x: grid.cx(c), y: grid.cy(c) })) };
  });
  // dots by age; close in a flame sprite for fresh detections (+ smoke when strong). ctx null = hit list only.
  function fireMarks(ctx, v, px, near, claim) {
    const out = [], ms = now(), ready = near && sheetReady(app), S = 22 * px;
    for (const it of D.nature_fires.rows) {
      if (!inView(v, it.x, it.y, 30 * px)) continue;
      const st = fireStyle(it.r, ms, near), r = st.r * px * (near ? 1.4 : 1);
      if (!ctx) { out.push({ kind: "fire", ...it, rad: Math.max(r, 5 * px) }); continue; }
      if (st.sprite && ready && (!claim || claim(it.x - S * 0.3, it.y - S * 0.8, it.x + S * 0.3, it.y))) { // (a dot when the spot is taken)
        if (st.smoke) { ctx.globalAlpha = 0.7; drawN(ctx, "smoke", 0, it.x + S * 0.1, it.y - S * 0.55, S * 1.3); }
        ctx.globalAlpha = 1;
        drawN(ctx, "fire", Math.floor(hash01(Math.round(it.x * 10) ^ Math.round(it.y * 10), 7) * 3), it.x, it.y, S);
        out.push({ kind: "fire", ...it, rad: S * 0.5 });
        continue;
      }
      ctx.globalAlpha = st.alpha; ctx.fillStyle = st.color;
      ctx.beginPath(); ctx.arc(it.x, it.y, r, 0, TAU); ctx.fill();
      if (near) { ctx.globalAlpha = 1; ctx.lineWidth = px; ctx.strokeStyle = "#3a1a08"; ctx.stroke(); }
      out.push({ kind: "fire", ...it, rad: Math.max(r, 5 * px) });
    }
    ctx && (ctx.globalAlpha = 1);
    return out;
  }
  reg({
    id: "nature-fires", z: 69,
    visible: () => on["nature-fires"],
    sig: () => `${!!D.nature_fires}|${Math.floor(now() / 3.6e6)}|${!!kindN("fire")}`,
    draw(ctx, vp, _w, o) {
      const F = fireDoc();
      fireDrawn = [];
      if (!F) return;
      const ms = now(), px = 1 / o.s;
      if (o.Rpx < MID) { // one glow per hex with fires, stronger with more detections
        for (const c of F.cells) {
          if (!inView(vp, c.x, c.y, R * 2)) continue;
          const size = Math.max(R * 2.4, 14 * px) * Math.min(1.6, 0.8 + 0.15 * Math.log2(1 + c.e.n));
          ctx.globalAlpha = Math.min(0.95, 0.45 + 0.12 * Math.log2(1 + c.e.n));
          ctx.drawImage(glowSprite(fireAgeH([0, 0, c.e.newest], ms) <= 24 ? "#ff5a1f" : "#d9822b"), c.x - size / 2, c.y - size / 2, size, size);
          fireDrawn.push({ kind: "cell", ...c, rad: size / 3 });
        }
        ctx.globalAlpha = 1;
        return;
      }
      // close in, ext/land's fields (motion z 40) cover the cached map: the marks are drawn by the motion item below
      fireDrawn = fireMarks(o.Rpx < NEAR ? ctx : null, vp, px, false, o.claim && ((...b) => o.claim(...b)));
    },
    hit: (x, y) => nearest(fireDrawn, x, y, (it) => it.rad),
    tooltip(it) {
      const F = D.nature_fires, ms = now();
      const foot = `<br>${muted(esc(t("NASA FIRMS snapshot of {d}", { d: vnTimeText(Date.parse(F.d.generated), lang) })))}`;
      if (it.kind === "cell") {
        return `<b>${esc(t("{n} fire detections in this hex", { n: int(it.e.n) }))}</b><br>${esc(t("Newest {h} hours ago", { h: int(fireAgeH([0, 0, it.e.newest], ms)) }))} · ${esc(t("{n} MW in all", { n: int(it.e.frp) }))}${foot}`;
      }
      const r = it.r, age = fireAgeH(r, ms), band = FIRE_AGES.find((b) => Math.max(0, age) <= b[0]);
      return `<b>${esc(t("Fire detection"))}</b> · ${esc(t(band[2]))}<br>${esc(vnTimeText(Date.parse(r[2]), lang))} · ${esc(r[3])}${r[6] ? " · " + esc(t("night pass")) : ""}<br>`
        + `${esc(t("Fire radiative power {n} MW", { n: fixed(r[4] ?? 0, 1) }))}${foot}`;
    },
  });

  // --- night lights ------------------------------------------------------------------------------------------------
  const lightDoc = () => load("nature_lights", (d) => {
    // 24 colour buckets, each one Path2D of its hexes built once: a render is 24 fills (the canvas culls)
    const top = d.domain[1], paths = Array.from({ length: 24 }, () => new Path2D()), C = grid.corners;
    for (let i = 0; i < d.v2024.length; i++) {
      if (d.v2024[i] == null) continue;
      const P = paths[Math.round(lightLevel(d.v2024[i], top) * 23)], x = grid.cx(i), y = grid.cy(i);
      P.moveTo(x + C[0][0], y + C[0][1]);
      for (let c = 1; c < 6; c++) P.lineTo(x + C[c][0], y + C[c][1]);
      P.closePath();
    }
    return { d, paths, colors: Array.from({ length: 24 }, (_, k) => ramp(LIGHT_RAMP, k / 23)) };
  });
  reg({
    id: "nature-lights", z: 25, maxRpx: NEAR, // (close in the city's own lamps and fields take over)
    visible: () => on["nature-lights"],
    sig: () => `${!!D.nature_lights}`,
    draw(ctx) {
      const L = lightDoc();
      if (!L) return;
      ctx.globalAlpha = 0.85;
      L.paths.forEach((P, k) => { ctx.fillStyle = L.colors[k]; ctx.fill(P); });
      ctx.globalAlpha = 1;
    },
    hit(x, y) { const L = D.nature_lights, i = grid.cellAt(x, y); return L && i >= 0 && L.d.v2024[i] != null ? { i } : null; },
    tooltip({ i }) {
      const d = D.nature_lights.d, a = d.v2014[i], b = d.v2024[i], ch = lightChange(a, b);
      const CH = { new: "Newly lit since 2014", brighter: "Brighter than in 2014", dimmer: "Dimmer than in 2014", same: "About as bright as in 2014" };
      return `<b>${esc(t("Night lights"))}</b><br>2024: ${esc(fixed(b, 1))} · 2014: ${esc(a == null ? "–" : fixed(a, 1))} ${esc(d.unit)}`
        + (ch ? `<br>${esc(t(CH[ch]))}` : "") + `<br>${muted(esc(t("VIIRS, Earth Observation Group")))}`;
    },
  });

  // --- PM2.5 by month ------------------------------------------------------------------------------------------------
  const airDoc = () => load("nature_air", (d) => {
    const res = d.res || 0.25, key = (lon, lat) => `${Math.floor(lon / res + 1e-6)},${Math.floor(lat / res + 1e-6)}`;
    const cells = d.cells.map((c) => {
      const [lon, lat] = c, p = [[lon, lat], [lon + res, lat], [lon + res, lat + res], [lon, lat + res]].map(([a, b]) => lonLatToMap(a, b));
      return { c, p, x: (p[0][0] + p[2][0]) / 2, y: (p[0][1] + p[2][1]) / 2 };
    });
    return { d, cells, key, by: new Map(cells.map((o) => [key(o.c[0], o.c[1]), o])) };
  });
  reg({
    id: "nature-air", z: 26, maxRpx: NEAR,
    visible: () => on["nature-air"],
    sig: () => `${!!D.nature_air}|${month()}`,
    draw(ctx, vp) {
      const A = airDoc();
      if (!A) return;
      const m = month(), groups = new Map();
      for (const o of A.cells) {
        if (!inView(vp, o.x, o.y, 150)) continue;
        const b = pmBand(pmAt(o.c, m));
        if (!b) continue;
        (groups.get(b[1]) || groups.set(b[1], []).get(b[1])).push(o);
      }
      ctx.globalAlpha = 0.42;
      for (const [col, list] of groups) {
        ctx.beginPath();
        for (const o of list) { ctx.moveTo(o.p[0][0], o.p[0][1]); for (let k = 1; k < 4; k++) ctx.lineTo(o.p[k][0], o.p[k][1]); ctx.closePath(); }
        ctx.fillStyle = col; ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
    hit(x, y) { const A = D.nature_air; if (!A) return null; const [lon, lat] = mapToLonLat(x, y); const o = A.by.get(A.key(lon, lat)); return o ? { o, st: provOf(x, y) } : null; },
    tooltip({ o, st }) {
      const A = D.nature_air, m = month(), v = pmAt(o.c, m), b = pmBand(v);
      let h = `<b>PM2.5 · ${esc(monthName(m))} ${A.d.year}</b><br>${esc(fixed(v, 1))} ${esc(A.d.unit)} · ${esc(t(b[2]))}`;
      const row = st && A.d.provinces[st.abbr];
      if (row) h += `<br>${esc(t("{p}: worst months {m}", { p: st.name, m: worstMonths(row).slice(0, 3).map(monthName).join(", ") }))}`;
      return h + `<br>${muted(esc(t("Satellite-derived monthly mean, indicative only")))}`;
    },
  });

  // --- earthquakes in history ----------------------------------------------------------------------------------------
  let quakeDrawn = [];
  const quakeDoc = () => load("nature_quakes", (d) => ({ d, ev: d.events.map((e) => { const [x, y] = lonLatToMap(e[2], e[1]); return { e, x, y }; }).sort((a, b) => b.e[4] - a.e[4]) }));
  const quakeRing = (ctx, x, y, r, mag) => {
    ctx.strokeStyle = quakeColor(mag); ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 0.18; ctx.fillStyle = ctx.strokeStyle; ctx.fill(); ctx.globalAlpha = 1;
  };
  const year = () => (Number.isFinite(app.timeline?.year) ? app.timeline.year : null);
  reg({
    id: "nature-quakes", z: 68,
    visible: () => on["nature-quakes"],
    sig: () => `${!!D.nature_quakes}|${year()}`,
    draw(ctx, vp, _w, o) {
      const Q = quakeDoc();
      quakeDrawn = [];
      if (!Q) return;
      const y = year(), s = o.s;
      o.screen();
      ctx.lineWidth = 2;
      for (const it of [...Q.ev].reverse()) { // small first, the biggest rings on top
        if (y != null && !quakeShown(it.e, y)) continue;
        const r = quakeR(it.e[4]);
        if (!inView(vp, it.x, it.y, r / s)) continue;
        if (o.Rpx < NEAR) quakeRing(ctx, ...o.toScreen(it.x, it.y), r, it.e[4]); // (close in: the motion item draws them)
        quakeDrawn.push({ ...it, rad: Math.max(r, 5) / s });
      }
      ctx.globalAlpha = 1;
      if (o.Rpx >= 4) { // labels for M ≥ 6, biggest first, clear of other labels and icons
        ctx.font = "600 11px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
        for (const it of Q.ev) {
          if (it.e[4] < 6 || (y != null && !quakeShown(it.e, y)) || !inView(vp, it.x, it.y, 0)) continue;
          const text = `M${fixed(it.e[4], 1)} · ${it.e[0].slice(0, 4)}`, [sx, sy0] = o.toScreen(it.x, it.y), sy = sy0 + quakeR(it.e[4]) + 8;
          const tw = ctx.measureText(text).width, b = [sx - tw / 2 - 2, sy - 7, sx + tw / 2 + 2, sy + 7];
          if (o.taken?.(...b)) continue;
          if (o.claim && !o.claim(b[0] / s + vp.x0, b[1] / s + vp.y0, b[2] / s + vp.x0, b[3] / s + vp.y0)) continue;
          o.label?.(...b);
          ctx.strokeStyle = "rgba(255,248,230,.9)"; ctx.lineWidth = 3; ctx.strokeText(text, sx, sy);
          ctx.fillStyle = "#4a1420"; ctx.fillText(text, sx, sy);
        }
      }
      o.world();
    },
    hit: (x, y) => nearest(quakeDrawn, x, y, (it) => it.rad),
    tooltip({ e }) {
      const place = (lang === "vi" && e[9]) || e[6] || "";
      const prov = e[8] ? w.raw.states.find((s) => s.abbr === e[8])?.name : null;
      return `<b>${esc(t("Earthquake M{m}", { m: fixed(e[4], 1) }))}</b> (${esc(e[5])}) · ${esc(e[0])}<br>${esc(t("Depth {n} km", { n: int(e[3]) }))}`
        + (place ? `<br>${esc(place)}` : "") + (prov ? `<br>${esc(prov)}` : "") + `<br>${muted("USGS ComCat")}`;
    },
  });

  // --- coral reefs and seagrass ---------------------------------------------------------------------------------------
  let reefDrawn = [];
  const reefDoc = () => load("nature_reefs", (d) => {
    const h = (d.res || 0.05) / 2;
    return { d, cells: d.cells.map((c, k) => { const [x, y] = lonLatToMap(c[0] + h, c[1] + h); return { c, k, x, y, dot: reefDot(c) }; }) };
  });
  reg({
    id: "nature-reefs", z: 27, minRpx: MID,
    visible: () => on["nature-reefs"],
    sig: () => `${!!D.nature_reefs}|${!!kindN("coral")}`,
    draw(ctx, vp, _w, o) {
      const F = reefDoc();
      reefDrawn = [];
      if (!F) return;
      const px = 1 / o.s, near = o.Rpx >= NEAR && sheetReady(app);
      for (const it of F.cells) {
        if (!inView(vp, it.x, it.y, 20 * px)) continue;
        const r = it.dot.r * px;
        ctx.globalAlpha = 0.75; ctx.fillStyle = it.dot.color;
        ctx.beginPath(); ctx.arc(it.x, it.y, r, 0, TAU); ctx.fill();
        reefDrawn.push({ ...it, rad: Math.max(r, 4 * px) });
        if (near) { // one coral head or seagrass tuft placed by hash inside the cell, when nothing else is there
          const S = 16 * px, jx = (hash01(it.k, 11) - 0.5) * 10 * px, jy = (hash01(it.k, 12) - 0.5) * 10 * px;
          if (o.claim && !o.claim(it.x + jx - S * 0.35, it.y + jy - S * 0.6, it.x + jx + S * 0.35, it.y + jy, 70)) continue;
          ctx.globalAlpha = 1;
          drawN(ctx, it.dot.kind === "coral" ? "coral" : "seagrass", 0, it.x + jx, it.y + jy, S);
        }
      }
      ctx.globalAlpha = 1;
    },
    hit: (x, y) => nearest(reefDrawn, x, y, (it) => it.rad),
    tooltip({ c }) {
      return `<b>${esc(t("Coral reefs and seagrass"))}</b><br>${esc(t("Coral/algae hardbottom {a} km²", { a: fixed(c[2], 2) }))}<br>${esc(t("Seagrass {a} km²", { a: fixed(c[3], 2) }))}`
        + `<br>${muted(esc(t("Allen Coral Atlas, shallow water only")))}`;
    },
  });
  // --- close in (hex radius >= NEAR): fire marks and quake rings above ext/land's fields (motion z 40). Never animates
  // (active() false): it only paints on the frames the map draws anyway.
  app.motion?.register({
    id: "nature", z: 95, active: () => false,
    draw(ctx, cam, _a, f) {
      const s = cam.scale;
      if (R * s < NEAR) return;
      const v = cam.view(), px = 1 / s;
      if (on["nature-quakes"] && D.nature_quakes) {
        const y = year();
        ctx.lineWidth = 2 * px;
        for (const it of D.nature_quakes.ev) {
          const r = quakeR(it.e[4]) * px;
          if ((y == null || quakeShown(it.e, y)) && inView(v, it.x, it.y, r)) quakeRing(ctx, it.x, it.y, r, it.e[4]);
        }
      }
      if (on["nature-fires"] && D.nature_fires) fireMarks(ctx, v, px, true, f.claim && ((x0, y0, x1, y1) => f.claim(x0, y0, x1, y1, f.PRIORITY.icon)));
    },
  });
  app.requestDraw?.();
}
