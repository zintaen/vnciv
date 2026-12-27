// The drawing of ext/sacred (loaded the first time one of its switches is on; see index.js). Static layers for the
// icons, routes and waterways (they claim the map's shared declutter, so nothing stacks on labels or other icons) and
// one motion item for what moves: lighthouse flashes at night and ferry boats, both only with Effects on (Effects
// off: a steady glow, no boats). Lunar days come from core/clock (plan.js clockTable), never from the data's table.
import "../../i18n/vi-n14-layers.js"; // (first: the layer's Vietnamese strings, merged before its modules run)
import { t, lang } from "../../i18n.js";
import { esc } from "../../format.js";
import { lunarToSolar } from "../../core/clock.js";
import { PRIORITY } from "../../app/declutter.js";
import { drawIcon } from "../../icons.js";
import { decodePath, bbox, riverLoader, lightCycle, lightOn, lightColour, beamUnits, ruleOn, vnDate,
  nightTouch, clockTable, SPRITES } from "./plan.js";
import { sheetReady, drawN } from "../nature/sheet.js";
import { atlasReady, drawSprite } from "../street/atlas.js";
import { glowSprite } from "../flows/pulse.js";
import { builtKey, landCovers } from "../../render/art/terrain.js";
import { waterDrawnAt } from "../../render/art/water.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const isNight = (h) => h >= 18 || h < 6; // lamps lit (illustrative hours)
const COL_LETTER = { white: "W", red: "R", green: "G", yellow: "Y" };
const BOAT = { pha: "motorboat", tau: "motorboat", do: "sampan", ferry: "ghe" };
const FERRY_KIND = { pha: "Car ferry (phà)", tau: "Passenger boat", do: "Rowing ferry (đò)", ferry: "Ferry" };
// sprites-n kinds for the worship types whose plan.js sprite lives in another sheet
const HAVE = { chua_khmer: "pagoda", thap_cham: "hindu_temple" };
const TOGGLE_IDS = ["lighthouses", "ferries", "waterfalls", "waterways", "worship-days", "heritage"];
const kindOf = (type) => SPRITES[type]?.need || HAVE[type] || "shrine";

export function mount(app, on) {
  const M = app.motion, R = app.w.grid.R;
  const now = () => app.daynight?.now?.() ?? Date.now();
  const perf = app.perf ? (app.perf.sacred = {}) : {};
  const D = {};
  const need = (n) => {
    if (!(n in D)) { D[n] = null; app.loadData(n).then((d) => { D[n] = d || null; app.requestDraw(); }, () => {}); }
    return D[n];
  };
  const states = app.data.world?.states || [];
  const prov = (abbr) => states.find((s) => s.abbr === abbr)?.name || "";
  const tipHtml = (title, kind, lines = []) => `<b>${esc(title)}</b><br><span class="muted">${esc(kind)}</span>${lines.filter(Boolean).map((l) => `<br>${esc(l)}`).join("")}`;
  const hour = () => Math.floor(now() / 36e5);

  // --- items (built once their files are in) ---------------------------------------------------------------------------
  const memo = (files, build) => { let v = null; return (load = true) => v || (files.every((f) => (load ? need(f) : D[f])) ? (v = build(...files.map((f) => D[f]))) : null); };
  const rows = (S, key) => S[key].map((r) => Object.fromEntries(S.cols[key].map((c, i) => [c, r[i]])));
  const lights = memo(["sacred"], (S) => rows(S, "lights").map((l) => {
    const char = [l.char + (l.group ? `(${l.group})` : ""), String(l.colour || "").split(";").map((c) => COL_LETTER[c] || "").join(""),
      l.period_s ? `${l.period_s}s` : ""].filter(Boolean).join(" ");
    return { x: l.x, y: l.y, kind: "lighthouse", lit: true, cycle: lightCycle({ ...l, period: l.period_s }), col: lightColour(l.colour),
      r: beamUnits(l.range_nm),
      tip: () => tipHtml(l.name || t("Lighthouse"), t("Lighthouse"), [prov(S.states[l.state]), l.char && `${t("Light character")}: ${char}`,
        l.range_nm && t("Range {n} nautical miles", { n: l.range_nm }), l.height_m && t("Height {n} m", { n: l.height_m }),
        !l.sequence && l.char && l.char !== "F" && t("Flash timing within the period is illustrative")]) };
  }));
  const falls = memo(["sacred"], (S) => rows(S, "waterfalls").map((r) => ({ x: r.x, y: r.y, kind: "waterfall",
    tip: () => tipHtml(r.name || t("Waterfall"), t("Waterfall"), [prov(S.states[r.state]), r.height_m && t("Height {n} m", { n: r.height_m })]) })));
  const HERITAGE = [["cemeteries", "martyrs_cemetery", "Martyrs' cemetery"], ["tombs", "royal_tomb", "Tomb"], ["cham_towers", "hindu_temple", "Cham tower"],
    ["flag_towers", "flag_tower", "Flag tower", true], ["old_houses", "old_house", "Old house", true], ["wells", "well", "Old well"]];
  const heritage = memo(["sacred", "sacred_relics"], (S, RL) => [
    ...HERITAGE.flatMap(([key, kind, label, lit]) => rows(S, key).map((r) => ({ x: r.x, y: r.y, kind, lit,
      tip: () => tipHtml(r.name || t(label), t(label), [prov(S.states[r.state]), r.ha && t("{n} ha", { n: r.ha })]) }))),
    ...RL.rows.map((r) => Object.fromEntries(RL.cols.map((c, i) => [c, r[i]]))).filter((r) => r.x != null && !r.special).map((r) => ({
      x: r.x, y: r.y, icon: "w-landmark",
      tip: () => tipHtml(r.name, t("National relic"), [r.category, prov(RL.states[r.state]), r.year && t("Listed in {y}", { y: r.year }),
        r.placed_by && r.placed_by !== "osm" && t("Placed at its article's coordinates, approximate")]) })),
  ]);
  const ferries = memo(["sacred"], (S) => S.ferries.map(([name, kind, path]) => {
    const p = decodePath(path, 0), cum = [0];
    for (let i = 2; i < p.length; i += 2) cum.push(cum.at(-1) + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
    return { p, b: bbox(p), cum, len: cum.at(-1), kind, name, ph: (cum.length * 0.37 + p[0] * 0.013) % 1,
      tip: () => tipHtml(name || t(FERRY_KIND[kind]), t(FERRY_KIND[kind]), [t("The boat and its timing are illustrative")]) };
  }));

  // --- worship days: the crowd level of each type this hour ------------------------------------------------------------
  let tables = {}, wKey = NaN, wLevels = null, wRule = null;
  const table = (ms) => { const y = vnDate(ms).y; return (tables[y] ||= clockTable(y, lunarToSolar)); };
  function worshipNow(load = true) {
    const Q = load ? need("sacred_quotes") : D.sacred_quotes, S = load ? need("sacred") : D.sacred;
    if (!Q || !S) return null;
    const k = hour();
    if (k === wKey) return wLevels;
    const ms = now(), T = table(ms);
    wKey = k; wLevels = {}; wRule = {};
    for (const type of S.worship.types) {
      for (const r of Q.crowd) if (r.types?.includes(type) && ruleOn(r, ms, T) && (r.level ?? 2) > (wLevels[type] || 1)) { wLevels[type] = r.level ?? 2; wRule[type] = r; }
    }
    wLevels._place = Q.place_crowd.filter((p) => ruleOn(p, ms, T));
    return wLevels;
  }

  // --- drawing: all in two motion items (the cached map's static layers sit under the living tiles at close zoom).
  // "sacred-lines" (z 45, above the living land, under traffic): the ferry routes; the canals and streams are the static
  // layer "sacred-waterways" (z 50, with the rivers: under the roads). "sacred" (z 94):
  // the icons (claimed in the shared declutter), worship crowds, lighthouse glows and ferry boats. Both draw only on
  // frames the map draws anyway; active() asks for frames only while a light flashes or a boat crosses in view.
  const dec = {}; // waterway class → {lines: [{p, b, n, cls}], tiles: Map(key → Path2D)}
  app.motion?.releasable?.({ id: "sacred-lines", release() { const n = Object.keys(dec).length; for (const k in dec) delete dec[k]; return n > 0; } }); // (covered: decoded again, in step, on the next draw)
  const TILE = 400;
  // per class, its tiers: [from Rpx, which lines (named; longer than km; the rest), stroke colour, min px, max px, px per Rpx]
  // (widening toward street zoom, so the Mekong still reads as canal country at L4/L5 under the 8% cover gate)
  const WW = {
    river: [[10, 20, "rgba(63,140,196,.95)", 1, 6, 0.03], [25, "named", "rgba(63,140,196,.9)", 0.9, 4, 0.016], [60, 0, "rgba(70,144,198,.8)", 0.7, 3, 0.008]],
    canal: [[10, "named", "rgba(44,110,168,.9)", 0.8, 5, 0.02], [60, 6, "rgba(52,120,176,.82)", 0.7, 4, 0.008], [150, 0, "rgba(70,134,188,.7)", 0.6, 2.5, 0.004]],
    stream: [[18, "named", "rgba(60,126,182,.82)", 0.7, 3.5, 0.015], [120, 8, "rgba(72,136,190,.7)", 0.6, 2.6, 0.005], [250, 0, "rgba(90,150,198,.6)", 0.5, 1.8, 0.0025]],
  };
  const tierOf = (cls, n, km) => WW[cls].findIndex(([, w]) => (w === "named" ? n >= 0 : km >= w));
  let get = null, fRoutes = null;
  const tiles = (lines) => {
    const m = new Map();
    for (const it of lines) {
      const k = Math.floor((it.b[0] + it.b[2]) / 2 / TILE) * 4096 + Math.floor((it.b[1] + it.b[3]) / 2 / TILE);
      let P = m.get(k);
      if (!P) m.set(k, (P = { p: new Path2D(), b: [...it.b] }));
      else P.b = [Math.min(P.b[0], it.b[0]), Math.min(P.b[1], it.b[1]), Math.max(P.b[2], it.b[2]), Math.max(P.b[3], it.b[3])];
      const q = it.p;
      P.p.moveTo(q[0], q[1]);
      for (let i = 2; i < q.length; i += 2) P.p.lineTo(q[i], q[i + 1]);
    }
    return [...m.values()];
  };
  const inView = (b, v) => !(b[2] < v.x0 || b[0] > v.x1 || b[3] < v.y0 || b[1] > v.y1);
  // The OSM rivers the base map leaves out (world.json keeps the river relations with a Wikidata link; Sông Hương,
  // Sông Chảy, Vàm Cỏ… ~83% of the river km went undrawn, loop 2D) are drawn here in the base rivers' colour; a stretch
  // within NEAR of a base-map river is that river's (one river drawn once). → runs of p off the base rivers
  const NEAR = 2.5, G = 4; // map units (500 m); index cell
  let baseIx = null;
  function offBase(p) {
    if (!baseIx) {
      baseIx = new Map();
      for (const r of app.w.raw?.rivers || []) for (let i = 0, q = r.pts; i + 3 < q.length; i += 2)
        for (let gx = Math.floor((Math.min(q[i], q[i + 2]) - NEAR) / G); gx <= Math.floor((Math.max(q[i], q[i + 2]) + NEAR) / G); gx++)
          for (let gy = Math.floor((Math.min(q[i + 1], q[i + 3]) - NEAR) / G); gy <= Math.floor((Math.max(q[i + 1], q[i + 3]) + NEAR) / G); gy++) {
            const k = gx * 65536 + gy; (baseIx.get(k) || baseIx.set(k, []).get(k)).push(q, i);
          }
    }
    const near = (x, y) => {
      const a = baseIx.get(Math.floor(x / G) * 65536 + Math.floor(y / G)) || [];
      for (let j = 0; j < a.length; j += 2) {
        const q = a[j], i = a[j + 1], dx = q[i + 2] - q[i], dy = q[i + 3] - q[i + 1], u = Math.max(0, Math.min(1, ((x - q[i]) * dx + (y - q[i + 1]) * dy) / (dx * dx + dy * dy || 1)));
        if (Math.hypot(x - q[i] - u * dx, y - q[i + 1] - u * dy) < NEAR) return true;
      }
      return false;
    };
    const runs = [];
    let cur = null;
    for (let i = 0; i + 3 < p.length; i += 2) {
      if (near((p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2)) { cur = null; continue; }
      if (!cur) runs.push((cur = [p[i], p[i + 1]]));
      cur.push(p[i + 2], p[i + 3]);
    }
    return runs.map((r) => new Float32Array(r));
  }
  // The canals and streams, in the cached map with the rivers (z 50: under the roads, a canal never over a road). Each
  // line by its class and size (WW): the named canals from the region zoom, the long ones from village zoom, the rest
  // and the small streams only closer in; the smaller, the thinner and paler
  // (loop 2D: the Mekong's 8 840 canals all drawn from Rpx 10 as 2.5 px lines, a blue net over Cần Thơ and Long An).
  let RV = null, rvLoad = null;
  const lineKm = (p) => { let d = 0; for (let i = 2; i < p.length; i += 2) d += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return d * 0.2; };
  app.registerStaticLayer({
    id: "sacred-waterways", z: 50, minRpx: WW.canal[0][0], snapshot: true,
    visible: () => !!on.waterways,
    sig: () => builtKey(),
    draw(ctx, vp) {
      const s = vp.s, Rpx = R * s, v = { x0: vp.x0, y0: vp.y0, x1: vp.x1, y1: vp.y1 };
      if (!RV) { rvLoad ??= app.loadData("sacred_rivers").then((d) => { RV = d; app.invalidate?.(); }, () => { rvLoad = null; }); return; }
      get ||= riverLoader({ rpx: RV.rpx, lines: { river: RV.lines.river }, parts: RV.parts },
        (f) => app.loadData(f.replace(/\.json$/, "")).then((d) => d || Promise.reject(new Error(f))), () => app.invalidate?.());
      if (landCovers(v, Rpx)) return; // (these lines lie on a 200 m grid: closer in the country tiles' own, ext/world land-cover)
      const L = get(Rpx);
      ctx.lineJoin = ctx.lineCap = "round";
      for (const cls of ["river", "canal", "stream"]) {
        if (!L[cls]) continue;
        if (!dec[cls]) {
          const lines = L[cls].flatMap((l) => { const p0 = decodePath(l, 1), tier = tierOf(cls, l[0], lineKm(p0)); return (cls === "river" ? offBase(p0) : [p0]).map((p) => ({ p, b: bbox(p), n: l[0], cls, tier })); });
          dec[cls] = { lines, tiers: WW[cls].map((_, k) => tiles(lines.filter((l) => l.tier === k))) };
        }
        WW[cls].forEach(([z, , col, lo, hi, k], i) => {
          if (Rpx < z) return;
          ctx.strokeStyle = col;
          ctx.lineWidth = Math.max(lo, Math.min(hi, k * Rpx)) / s;
          for (const T of dec[cls].tiers[i]) if (inView(T.b, v)) ctx.stroke(T.p);
        });
      }
    },
  });
  M.register({
    id: "sacred-lines", z: 45, belowLabels: true,
    active: () => false,
    draw(ctx, cam) {
      const s = cam.scale, Rpx = R * s, v = cam.view(), t0 = performance.now();
      let any = false;
      ctx.lineJoin = ctx.lineCap = "round";
      if (on.ferries && Rpx >= 6) {
        const list = ferries();
        if (list) {
          fRoutes ||= tiles(list);
          ctx.strokeStyle = "rgba(24,78,112,.85)"; ctx.lineWidth = 1.6 / s; ctx.setLineDash([5 / s, 4 / s]);
          for (const T of fRoutes) if (inView(T.b, v)) ctx.stroke(T.p);
          ctx.setLineDash([]);
          any = true;
        }
      }
      if (any) perf.lines = performance.now() - t0;
    },
  });

  const SETS = [{ id: "lighthouses", min: 3, k: 0.9, items: lights }, { id: "waterfalls", min: 6, k: 0.8, items: falls },
    { id: "heritage", min: 8, k: 0.8, items: heritage }];
  const hits = []; // what the last frame drew: {x, y (centre), r, tip()}
  const lampsDrawn = [];
  const cap = M.frameCap(1000 / 30);
  let anim = true;
  const icon = (ctx, f, it, x, y, S, kind, v, s) => { // S = framing size in map units
    if (f.claim && !f.claim(x - 0.32 * S, y - 0.75 * S, x + 0.32 * S, y + 0.08 * S, PRIORITY.icon)) return false;
    if (!(sheetReady(app) && drawN(ctx, kind, v, x, y, S))) { ctx.fillStyle = "#6b4f2a"; ctx.beginPath(); ctx.arc(x, y - S * 0.2, Math.max(S * 0.16, 3 / s), 0, 7); ctx.fill(); }
    return true;
  };
  M.register({
    id: "sacred", z: 94, belowLabels: true,
    active: () => anim && !M.idle && M.enabled && cap.due(),
    draw(ctx, cam, _a, f) {
      hits.length = 0; lampsDrawn.length = 0; anim = false;
      const s = cam.scale, Rpx = R * s, v = cam.view(), t0 = performance.now(), ms = now(), nt = isNight(vnDate(ms).h) ? 1 : 0;
      let n = 0;
      for (const S of SETS) {
        if (!on[S.id] || Rpx < S.min) continue;
        const list = S.items();
        if (!list) continue;
        const Z = clamp(Rpx * S.k, 22, 48) / s;
        for (const it of list) {
          if (it.x < v.x0 - Z || it.x > v.x1 + Z || it.y < v.y0 - Z || it.y > v.y1 + Z) continue;
          if (it.icon) {
            const h = 0.3 * Z;
            if (f.claim && !f.claim(it.x - h, it.y - h, it.x + h, it.y + h, PRIORITY.icon)) continue;
            drawIcon(ctx, it.icon, it.x, it.y, Z * 0.55);
            hits.push({ x: it.x, y: it.y, r: h * 1.2, tip: it.tip });
          } else {
            if (!icon(ctx, f, it, it.x, it.y, Z, it.kind, it.lit ? nt : 0, s)) continue;
            hits.push({ x: it.x, y: it.y - 0.35 * Z, r: 0.38 * Z, tip: it.tip });
            if (it.cycle) lampsDrawn.push([it, it.y - 0.62 * Z]);
          }
          n++;
        }
      }
      // worship crowds: only on a day (and hour) a quoted rule names; nothing otherwise
      if (on["worship-days"] && Rpx >= 9) {
        const L = worshipNow(), P = need("poi");
        if (L && P) {
          const Sd = D.sacred, types = Sd.worship.types, ty = Sd.worship.type, pts = P.points.worship, T = table(ms);
          const Z = clamp(Rpx * 0.75, 16, 34) / s, touchOf = {}; // (nightTouch per type, once a frame)
          const one = (x, y, type, lv, name, rule) => {
            if (x < v.x0 - Z || x > v.x1 + Z || y < v.y0 - Z || y > v.y1 + Z) return;
            if (f.claim && !f.claim(x - 0.7 * Z, y - 0.8 * Z, x + 0.7 * Z, y + 0.15 * Z, PRIORITY.crowd)) return;
            const touch = touchOf[type] ??= nightTouch(type, ms, T), g = Z * (lv >= 3 ? 1.1 : 0.8);
            ctx.globalAlpha = lv >= 3 ? 0.75 : 0.5;
            ctx.drawImage(glowSprite(touch === "christmas" ? "#ffd27a" : "#ffb347"), x - g, y - g * 1.1, 2 * g, 2 * g);
            ctx.globalAlpha = 1;
            const spr = sheetReady(app);
            if (!(spr && drawN(ctx, kindOf(type), touch || nt ? 1 : 0, x, y, Z))) { ctx.fillStyle = "#8a3b2a"; ctx.beginPath(); ctx.arc(x, y - Z * 0.2, Z * 0.15, 0, 7); ctx.fill(); }
            const k = lv >= 3 ? 2 : 1;
            if (spr) for (let j = 0; j < k; j++) drawN(ctx, "incense", 0, x + (j - (k - 1) / 2) * Z * 0.32, y + Z * 0.18, Z * 0.5, f.still ? NaN : f.t + j * 0.4);
            hits.push({ x, y: y - 0.35 * Z, r: 0.5 * Z, tip: () => worshipTip(type, name, rule) });
            n++;
          };
          for (let i = 0; i < pts.length; i++) {
            const type = types[ty[i]] ?? "other", lv = L[type];
            if (lv >= 2) one(pts[i][0], pts[i][1], type, lv, pts[i][2], wRule[type]);
          }
          for (const p of L._place) one(p.x, p.y, "chua", p.level ?? 3, lang === "vi" ? p.vi : p.en, p);
        }
      }
      // lighthouse glows at night: each light's own character with Effects on, a steady glow with them off
      if (on.lighthouses && nt) {
        for (const [it, lampY] of lampsDrawn) {
          const lit = f.still || lightOn(it.cycle, f.t), r = Math.max(it.r, 9 / s);
          ctx.globalAlpha = f.still ? 0.6 : lit ? 0.95 : 0.1;
          ctx.drawImage(glowSprite(it.col), it.x - r, lampY - r, 2 * r, 2 * r);
        }
        ctx.globalAlpha = 1;
        if (!f.still && lampsDrawn.length) anim = true;
      }
      // ferry boats crossing back and forth (Effects on only; illustrative timing)
      if (on.ferries && Rpx >= 6 && !f.still) {
        const list = ferries(), spr = atlasReady(app), u = 16 / s, h = u * 0.5;
        for (const it of list || []) {
          if (!it.len || !inView(it.b, v)) continue;
          const period = 20 + it.len * 0.6, q = (f.t / period + it.ph) % 2, back = q > 1, d = (back ? 2 - q : q) * it.len;
          let i = 1;
          while (i < it.cum.length - 1 && it.cum[i] < d) i++;
          const a = (d - it.cum[i - 1]) / ((it.cum[i] - it.cum[i - 1]) || 1), p = it.p;
          const dx = (p[2 * i] - p[2 * i - 2]) * (back ? -1 : 1), dy = (p[2 * i + 1] - p[2 * i - 1]) * (back ? -1 : 1);
          const x = p[2 * i - 2] + (p[2 * i] - p[2 * i - 2]) * a, y = p[2 * i - 1] + (p[2 * i + 1] - p[2 * i - 1]) * a;
          anim = true;
          if (!waterDrawnAt(app.w, x, y, s, 3 / s) || (f.claim && !f.claim(x - h, y - h, x + h, y + h, PRIORITY.moving))) continue; // (a ferry only on drawn water: its route ends on the quays)
          if (!(spr && drawSprite(ctx, BOAT[it.kind] || "ghe", 0, dx, dy, f.t, x, y, u))) { ctx.fillStyle = "#3b2a1a"; ctx.beginPath(); ctx.arc(x, y, 2.5 / s, 0, 7); ctx.fill(); }
          n++;
        }
      }
      if (anim) cap.drew();
      if (n) perf.icons = performance.now() - t0;
    },
  });
  function worshipTip(type, name, rule) {
    const lab = type && D.sacred.worship.labels[type], kind = lab ? (lang === "vi" ? lab[0] : lab[1]) : "";
    return tipHtml(name || kind, kind, [rule ? (lang === "vi" ? rule.vi : rule.en) : "", t("The day is quoted; the crowd is illustrative")]);
  }

  // hover and click: one static layer that draws nothing and hits what the last frame drew (icons first, then lines)
  app.registerStaticLayer({
    id: "sacred", z: 96, snapshot: false,
    visible: () => TOGGLE_IDS.some((id) => on[id]),
    draw() {},
    hit(x, y, Rpx) {
      let best = null, bd = Infinity;
      for (const it of hits) { const d = (it.x - x) ** 2 + (it.y - y) ** 2; if (d < it.r * it.r && d < bd) { bd = d; best = it; } }
      return best;
    },
    tooltip: (it) => it.tip(),
  });
  // the lines (ferry routes, canals, streams) are hit from under every figure layer (people 95, wildlife and regions 96):
  // a person or a buffalo standing on a 1-2 px canal is what the pointer is on, the canal only within 3 px of its stroke
  const KIND = { river: () => t("River"), canal: () => t("Canal"), stream: () => t("Stream") };
  app.registerStaticLayer({
    id: "sacred-lines-hit", z: 50, snapshot: false,
    visible: () => !!(on.ferries || on.waterways),
    draw() {},
    hit(x, y, Rpx) {
      const r = 3 * R / Rpx;
      if (on.ferries && Rpx >= 6 && ferries(false)) { const f = nearLine(ferries(false), x, y, r); if (f) return f; }
      if (on.waterways) for (const cls of ["river", "canal", "stream"]) {
        if (!dec[cls] || !RV || Rpx < WW[cls][0][0]) continue;
        const it = nearLine(dec[cls].lines.filter((l) => Rpx >= WW[cls][l.tier][0]), x, y, r);
        if (it) return { tip: () => { const nm = it.n >= 0 ? RV.names[it.n] : "", k = KIND[cls](); return tipHtml(nm || k, k); } };
      }
      return null;
    },
    tooltip: (it) => it.tip(),
  });
  if (app.sacred) Object.assign(app.sacred, { data: D, perf, hits });
  app.requestDraw();
  return { D, perf };
}

/** The drawn line nearest (x, y) within r map units, or null. */
function nearLine(list, x, y, r) {
  let best = null, bd = r * r;
  for (const it of list) {
    const b = it.b, p = it.p;
    if (x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r) continue;
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2], ay = p[i - 1], dx = p[i] - ax, dy = p[i + 1] - ay, L = dx * dx + dy * dy || 1;
      const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)), d = (ax + u * dx - x) ** 2 + (ay + u * dy - y) ** 2;
      if (d < bd) { bd = d; best = it; }
    }
  }
  return best;
}
