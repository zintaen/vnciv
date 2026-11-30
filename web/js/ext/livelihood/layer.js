// Livelihoods drawn (loaded by ./index.js the first time a switch needs it). Static: the market icons and the fishing
// effort grid (cached map). Motion (one item, 30 fps cap): market crowds, artisans at work, fishing boats. Crowds,
// work hours, boats and their drift are illustrative (plan.js); days, places and fishing hours are the files' own.
import "../../i18n/vi-n14-layers.js"; // (first: the layer's Vietnamese strings, merged before its modules run)
import { t, lang } from "../../i18n.js";
import { esc, int } from "../../format.js";
import { conflictHtml } from "../../app/provenance.js";
import { freshWeather, weatherAt, rainLevel } from "../../core/clock.js";
import { hash01, mapToLonLat, gaitT, swayDist } from "../../core/util.js";
import { atlasReady, drawSprite } from "../street/atlas.js";
import { glowSprite } from "../flows/pulse.js";
import { sheetReady, drawN, kindN } from "../nature/sheet.js";
import { clock, marketState, marketCrowd, MARKET_HOURS, DOW_VI, DOW_EN, monthWeight, heatClass, HEAT_RAMP, isNight, boatsIn,
  craftState, MID_RPX, NEAR_RPX } from "./plan.js";

const TAU = Math.PI * 2;
const STATE_COL = { open: "#d9822b", eve: "#c9a45c", day: "#9c8a6a" };
const hhmm = (h) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;

export function create(app, st) {
  const M = app.motion, R = app.w.grid.R;
  const now = () => app.daynight?.now?.() ?? Date.now();
  let D = null, F = null, dLoad = null, fLoad = null;
  const ensureD = () => (dLoad ||= app.loadData("livelihood").then((d) => { if (!d?.markets) { dLoad = null; return; } D = d; key = NaN; app.requestDraw(); }, () => { dLoad = null; }));
  const ensureF = () => (fLoad ||= app.loadData("livelihood_fishing").then((d) => { if (!d?.cells) { fLoad = null; return; } prepFish(d); app.requestDraw(); }, () => { fLoad = null; }));

  // --- the clock, once a minute: market states, craft states (with the live rain, neutral when stale) ------------------
  let key = NaN, c = clock(Date.now()), states = "", month = c.m;
  const mstate = new Map(), cstate = [];
  function update() {
    const ms = now(), m = app.living?.month?.() ?? clock(ms).m, k = Math.floor(ms / 6e4) * 13 + m;
    if (k === key || !D) return;
    key = k; c = clock(ms); month = m;
    states = "";
    for (const mk of D.markets) { const s = mk.at ? marketState(mk, c) : null; mstate.set(mk, s); states += s ? s[0] : "-"; }
    const doc = app.atmos?.doc;
    D.crafts.placed.forEach((p, i) => {
      const act = D.crafts.acts[p[1]] || D.crafts.acts._;
      let rain = false;
      if (act.out || act.fx === "drying") { const [lon, lat] = mapToLonLat(p[2], p[3]); rain = rainLevel(freshWeather(weatherAt(doc, lon, lat, ms))?.mm) > 0; }
      cstate[i] = craftState(act, c, rain);
    });
  }

  // --- markets: the static icons ----------------------------------------------------------------------------------------
  let mdrawn = [];
  const nameOf = (mk) => (lang === "vi" ? mk.vi : mk.en || mk.vi);
  app.registerStaticLayer({
    id: "highland-markets", z: 65, minRpx: 3,
    visible: () => st.markets,
    sig: () => (update(), `${D ? 1 : 0}${states}`),
    draw(ctx, vp, w, o) {
      if (!D) { ensureD(); return; }
      mdrawn = [];
      const size = Math.max(14, Math.min(22, o.Rpx * 0.8)), hr = (size * 0.55) / o.s;
      o.screen();
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      for (const mk of D.markets) {
        const a = mk.at;
        if (!a || a.x < vp.x0 - hr || a.x > vp.x1 + hr || a.y < vp.y0 - hr || a.y > vp.y1 + hr) continue;
        if (o.claim && !o.claim(a.x - hr, a.y - hr, a.x + hr, a.y + hr)) continue;
        const s = mstate.get(mk), [sx, sy] = o.toScreen(a.x, a.y);
        ctx.globalAlpha = s ? 1 : 0.75;
        ctx.fillStyle = "#fbf4e4"; ctx.strokeStyle = STATE_COL[s] || "#7a6a52"; ctx.lineWidth = s === "open" ? 2.5 : 1.5;
        ctx.beginPath(); ctx.arc(sx, sy, size / 2, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.font = `${Math.round(size * 0.6)}px system-ui, sans-serif`; ctx.fillStyle = "#000";
        ctx.fillText("🧺", sx, sy + 0.5);
        ctx.globalAlpha = 1;
        mdrawn.push({ mk, x: a.x, y: a.y, r: hr * 1.2 });
        if (o.Rpx >= 10) {
          const text = nameOf(mk), fs = 12;
          ctx.font = `600 ${fs}px system-ui, sans-serif`;
          const tw = ctx.measureText(text).width, ly = sy + size / 2 + fs * 0.8;
          const b = [sx - tw / 2 - 2, ly - fs * 0.6, sx + tw / 2 + 2, ly + fs * 0.6];
          if (o.taken?.(...b)) continue;
          o.label?.(...b);
          ctx.strokeStyle = "rgba(255,248,230,.9)"; ctx.lineWidth = 3; ctx.strokeText(text, sx, ly);
          ctx.fillStyle = "#2b2116"; ctx.fillText(text, sx, ly);
        }
      }
      o.world();
    },
    hit(x, y) {
      for (const it of mdrawn) if ((it.x - x) ** 2 + (it.y - y) ** 2 <= it.r * it.r) return it;
      return null;
    },
    tooltip(it) {
      const mk = it.mk, s = mstate.get(mk), dow = lang === "vi" ? DOW_VI : DOW_EN;
      const lines = [`<b>${esc(nameOf(mk))}</b>`];
      if (mk.kind === "annual") {
        lines.push(esc(t("Once a year: day {d} of lunar month {m}", { d: mk.lunar.day, m: mk.lunar.month })));
        const next = Object.values(mk.solar || {}).find((d) => d >= c.date);
        if (next) lines.push(esc(t("Next: {date}", { date: next })));
      } else {
        const days = [...new Set([...(mk.days || []), ...(mk.osm_days || [])])].sort();
        lines.push(esc(t("Market day: {days}", { days: days.map((d) => dow[d]).join(", ") })));
      }
      const h = mk.hours || MARKET_HOURS;
      lines.push(`<span class="muted">${esc(mk.hours ? t("{a}–{b} (OpenStreetMap)", { a: hhmm(h[0]), b: hhmm(h[1]) }) : t("Early morning to past noon (typical hours, illustrative)"))}</span>`);
      const now_ = { open: "Meeting now", eve: "Tomorrow is market day: people walk in this afternoon", day: "Market day today (outside its hours)" }[s];
      if (now_) lines.push(`<b>${esc(t(now_))}</b>`);
      if (mk.quote) lines.push(`<q>${esc(mk.quote)}</q>`);
      const cf = conflictHtml(mk.conflict, app.data.sources || []);
      return lines.join("<br>") + cf;
    },
    click(it) { app.flyTo(it.x, it.y, Math.max(app.cam.scale, 40 / R), 700); return true; },
  });

  // --- fishing: the effort grid -------------------------------------------------------------------------------------------
  let cw = 0, ch = 0, maxF = 1, maxC = 1, coarseOf = null, finesOf = null;
  function prepFish(d) {
    F = d; [cw, ch] = d.cell_units;
    maxF = Math.max(...d.cells.map((r) => r[1]));
    maxC = Math.max(...d.coarse.map((r) => Math.max(...r[2]))) * 12;
    // each 0.1° cell into its 0.5° cell (nearest centre), the busiest first: where boats are drawn close in
    const B = new Map(), bk = (x, y) => Math.floor(x / 300) * 65536 + Math.floor(y / 300);
    d.coarse.forEach((r, i) => { const k = bk(r[0], r[1]); (B.get(k) || B.set(k, []).get(k)).push(i); });
    finesOf = d.coarse.map(() => []);
    coarseOf = new Int32Array(d.cells.length).fill(-1);
    d.cells.forEach((r, j) => {
      let best = -1, bd = Infinity;
      const gx = Math.floor(r[0] / 300), gy = Math.floor(r[1] / 300);
      for (let a = gx - 1; a <= gx + 1; a++) for (let b = gy - 1; b <= gy + 1; b++) for (const i of B.get(a * 65536 + b) || []) {
        const dd = (d.coarse[i][0] - r[0]) ** 2 + (d.coarse[i][1] - r[1]) ** 2;
        if (dd < bd) { bd = dd; best = i; }
      }
      if (best >= 0 && bd < 300 * 300) { coarseOf[j] = best; finesOf[best].push(j); }
    });
    for (const l of finesOf) l.sort((a, b) => d.cells[b][1] - d.cells[a][1]);
  }
  const grid = (coarse) => ({
    id: coarse ? "fishing-coarse" : "fishing", z: 12, snapshot: true,
    ...(coarse ? { maxRpx: MID_RPX } : { minRpx: MID_RPX }),
    visible: () => st.fishing,
    sig: () => `${F ? 1 : 0}${coarse ? month : ""}`,
    draw(ctx, vp) {
      if (!F) { ensureF(); return; }
      const rows = coarse ? F.coarse : F.cells, w = (coarse ? cw * 5 : cw) * 1.08, h = (coarse ? ch * 5 : ch) * 1.08; // (0.1° cells are not square in the projection: a little overlap, no seams)
      const paths = HEAT_RAMP.map(() => new Path2D());
      for (const r of rows) {
        if (r[0] + w < vp.x0 || r[0] - w > vp.x1 || r[1] + h < vp.y0 || r[1] - h > vp.y1) continue;
        const v = coarse ? r[2][month - 1] * 12 : r[1];
        if (coarse && v <= 0) continue;
        paths[heatClass(v, coarse ? maxC : maxF)].rect(r[0] - w / 2, r[1] - h / 2, w, h);
      }
      const a = coarse ? 0.5 : 0.55 * Math.min(1.2, Math.max(0.6, monthWeight(F.months, month)));
      ctx.globalAlpha = a;
      paths.forEach((p, k) => { ctx.fillStyle = HEAT_RAMP[k]; ctx.fill(p); });
      ctx.globalAlpha = 1;
    },
    hit(x, y) {
      if (!F) return null;
      const rows = coarse ? F.coarse : F.cells, w = (coarse ? cw * 5 : cw) / 2, h = (coarse ? ch * 5 : ch) / 2;
      for (const r of rows) if (Math.abs(r[0] - x) <= w && Math.abs(r[1] - y) <= h && (!coarse || r[2][month - 1] > 0)) return { r, coarse };
      return null;
    },
    tooltip(it) {
      const v = it.coarse ? it.r[2][month - 1] : it.r[1];
      return `<b>${esc(t("Fishing effort"))}</b><br>${esc(t(it.coarse ? "{n} apparent fishing hours this month (0.5° cell)" : "{n} apparent fishing hours in 2024 (0.1° cell)", { n: int(v) }))}`
        + `<br><span class="muted">${esc(t("AIS-equipped vessels only; most small Vietnamese boats carry no AIS."))}</span>`
        + `<br><span class="muted">${esc(F.attribution)} · ${esc(t(F.license_label))}</span>`;
    },
  });
  app.registerStaticLayer(grid(true));
  app.registerStaticLayer(grid(false));

  // --- motion: crowds, artisans, boats ------------------------------------------------------------------------------------
  let s = 1, px = 1, Rpx = 4, tm = 0, still = false, animated = 0, drawn = 0, P = null, fc = null;
  const claim = (x, y, hw, hh, p) => !fc || fc(x - hw, y - hh, x + hw, y, p);

  function crowds(ctx, v) {
    if (!st.markets || !D || Rpx < MID_RPX || !atlasReady(app)) return;
    const H = Math.max(10, Math.min(24, Rpx * 0.45)), unit = (H / 1.8) * px, ring = (Rpx < NEAR_RPX ? 24 : 44) * px;
    for (const mk of D.markets) {
      const a = mk.at, state = mstate.get(mk), n = marketCrowd(state, Rpx);
      if (!a || !n || a.x < v.x0 - ring * 2 || a.x > v.x1 + ring * 2 || a.y < v.y0 - ring * 2 || a.y > v.y1 + ring * 2) continue;
      for (let j = 0; j < n; j++) {
        const ph = hash01(j, mk.at.cell), ang = ph * TAU + j * 2.4;
        let x, y, dx = 0, dy = 0, tt = NaN, kind = ["vendor", "nonla", "baba", "carry"][j % 4];
        if (state === "eve") { // walking in from out of town along the path, with goods on a pole
          const p = still ? 0.5 : (tm * 0.02 + ph) % 1, r = ring * (2.2 - 1.6 * p);
          x = a.x + Math.cos(ang) * r; y = a.y + Math.sin(ang) * r * 0.6; dx = -Math.cos(ang); dy = -Math.sin(ang) * 0.6;
          kind = j % 2 ? "carry" : "nonla"; tt = still ? NaN : gaitT((ring * 1.6 * (tm * 0.02 + ph) * Math.hypot(Math.cos(ang), 0.6 * Math.sin(ang))) / unit);
        } else { // milling between the stalls
          // (a stall-to-stall stroll, back and forth along an arc: facing the way it goes, its steps on the ground walked)
          const r = ring * (0.5 + 0.5 * hash01(j, 7)), th = tm * 0.15 + ph * 9, w = still ? 0 : Math.sin(th) * 0.25, go = Math.cos(th) >= 0 ? 1 : -1;
          x = a.x + Math.cos(ang + w) * r; y = a.y + Math.sin(ang + w) * r * 0.55;
          dx = -Math.sin(ang + w) * go; dy = Math.cos(ang + w) * 0.55 * go; tt = still ? NaN : gaitT((0.25 * r * 0.8 * swayDist(th)) / unit);
        }
        if (!claim(x, y, H * 0.3 * px, H * px, P.crowd)) continue;
        if (drawSprite(ctx, kind, 0, dx, dy, tt, x, y, unit)) drawn++;
      }
      if (Rpx >= NEAR_RPX && state === "open") for (let k = 0; k < 3; k++) { // a row of stalls under the icon
        const x = a.x + (k - 1) * ring * 0.4, y = a.y + ring * 0.55;
        if (claim(x, y, ring * 0.2, ring * 0.3, P.crowd)) drawSprite(ctx, "stall", k, 0, 0, NaN, x, y, unit * 0.35);
      }
      if (!still) animated++;
    }
  }

  function crafts(ctx, v) {
    if (!st.crafts || !D || Rpx < NEAR_RPX || still || !sheetReady(app)) return;
    const S = Math.max(34, Math.min(64, Rpx * 0.7)) * px, off = Math.max(12, Math.min(20, Rpx * 0.6)) * px; // (beside ext/geo's icon)
    D.crafts.placed.forEach((p, i) => {
      const x = p[2] + off * 1.2, y = p[3] + off * 0.3, cs = cstate[i]; // (to the right of the icon: its name sits under it)
      if (x < v.x0 - S || x > v.x1 + S || y < v.y0 - S || y > v.y1 + S || cs === "rest") return;
      const act = D.crafts.acts[p[1]] || D.crafts.acts._;
      if (cs === "glow") { ctx.globalAlpha = 0.6 + 0.2 * Math.sin(tm * 2 + i); ctx.drawImage(glowSprite("#ff8a3c"), x - S * 0.4, y - S * 0.6, S * 0.8, S * 0.8); ctx.globalAlpha = 1; drawn++; animated++; return; }
      if (!claim(x, y, S * 0.3, S * 0.7, P.crowd)) return;
      if (cs === "dry") { // racks out in the sun (no sprite: three slats)
        ctx.fillStyle = "#c8a46a";
        for (let k = 0; k < 3; k++) ctx.fillRect(x - S * 0.3 + k * S * 0.22, y - S * 0.35, S * 0.14, S * 0.32);
        drawn++; return;
      }
      const kind = kindN(act.sprite) ? act.sprite : "artisan";
      if (kindN(kind)) drawN(ctx, kind, 0, x, y, S, tm + i * 0.37);
      else drawSprite(ctx, act.sprite, 0, 0, 1, tm + i, x, y, (S / 3.6)); // (plant / reap: the street atlas)
      if (act.fx === "smoke" && kindN("smoke")) { ctx.globalAlpha = 0.55; drawN(ctx, "smoke", 0, x + S * 0.15, y - S * (0.5 + 0.1 * Math.sin(tm * 0.7 + i)), S * 0.8); ctx.globalAlpha = 1; }
      drawn++; animated++;
    });
  }

  function boats(ctx, v, f) {
    if (!st.fishing || !F || !coarseOf || Rpx < NEAR_RPX || still) return;
    const night = isNight(c.h), L = (night ? 14 : 22) * px, light = glowSprite("#ffe9a0");
    const ready = atlasReady(app);
    F.coarse.forEach((r, i) => {
      const n = Math.min(finesOf[i].length, boatsIn(r[2], month, Rpx));
      const W = cw * 2.5, H = ch * 2.5;
      if (!n || r[0] + W < v.x0 || r[0] - W > v.x1 || r[1] + H < v.y0 || r[1] - H > v.y1) return;
      for (let k = 0; k < n; k++) {
        const fr = F.cells[finesOf[i][k]], ph = hash01(k, i);
        const a = ph * TAU + tm * 0.01, x = fr[0] + Math.cos(a) * cw * 0.35, y = fr[1] + Math.sin(a) * ch * 0.35;
        if (x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1) continue;
        if (!claim(x, y, L * 0.5, L * 0.5, P.moving)) continue;
        if (night) { ctx.globalAlpha = 0.75 + 0.25 * Math.sin(tm * 1.3 + k); ctx.drawImage(light, x - L * 0.5, y - L * 0.5, L, L); ctx.globalAlpha = 1; }
        else if (ready) drawSprite(ctx, "trawler", 0, -Math.sin(a) * cw, Math.cos(a) * ch, tm + k, x, y, L); // (along its slow round; afloat)
        drawn++;
      }
      animated++;
    });
    if (f.lowPower) animated = Math.max(animated, 1);
  }

  const cap = M.frameCap(1000 / 30);
  const perf = app.perf ? (app.perf.livelihood = []) : [];
  let clockMs = 0, clockAt = 0, wasAnimated = false;
  const running = () => wasAnimated && !M.idle && M.enabled;
  return {
    active: () => running() && cap.due(),
    frame(ctx, cam, f) {
      const t0 = performance.now();
      if (running()) { clockMs += clockAt ? Math.min(t0 - clockAt, 250) : 0; clockAt = t0; } else clockAt = 0;
      cap.drew();
      update();
      s = cam.scale; px = 1 / s; Rpx = R * s; tm = clockMs / 1000; still = f.still; animated = 0; drawn = 0;
      P = f.PRIORITY || { crowd: 50, moving: 30 }; fc = f.claim ? f.claim.bind(f) : null;
      if (st.crafts && Rpx >= NEAR_RPX && !D) ensureD();
      const v = cam.view();
      boats(ctx, v, f); crowds(ctx, v); crafts(ctx, v);
      wasAnimated = animated > 0;
      if (drawn && perf.push(performance.now() - t0) > 240) perf.shift();
    },
    get state() { return { month, clock: c, markets: states, drawn, animated, fish: !!F, data: !!D }; },
  };
}
