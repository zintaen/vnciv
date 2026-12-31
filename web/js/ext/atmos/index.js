// Atmosphere: the weather now from the NOAA GFS model, and optional ambient sound.
//
// Clouds and rain (switch "weather", a member of Display → "Lively effects", ON by default) and the live weather feeds
// (switches "weather-figures", "wind", "lightning": the "Lúc này" chip only, OFF by default; owner 2026-11-30: Sinh động
// shows no data numbers or arrows): one small file, now.json, made every
// 3 hours by .github/workflows/weather.yml (pipeline/live/gfs.py: the latest GFS 0.25° forecast for the current hour,
// sampled every 0.5° over 7.5–24° N, 101.5–118° E) and served from the project's public Supabase Storage bucket. NOAA
// data is public domain. It is model data (a forecast, or the analysis at hour 0), not observations, and every label
// says so with the run and valid times. Drawn as a static layer, kept subtle so the map stays readable under it (owner,
// round 16: the first version fogged the whole map): a soft haze only where cloud cover is CLOUD_MIN % or more (one
// saturating mask, so overlapping points never stack into fog; fainter at night), wind arrows and temperatures only
// once zoomed in (LABEL_RPX), thinned with collision avoidance, over Vietnam's land and nearby sea; at any zoom hover
// or tap a point for its values. Plus, while Effects are on, rain streaks drifting with the wind where the model has
// rain (core/clock.js rainLevel, as in the game; app.motion, frame-capped, still while the window is unfocused, still streaks
// under reduced motion). Offline or no file: nothing drawn, the switch quietly says "unavailable", and it is tried again
// every 10 minutes (and when the browser comes back online); nothing is thrown or logged as an error. (A 404 from
// Storage is still listed by the browser itself as a failed resource: page code cannot hide that. The workflow keeps
// the last good file in place, so this only happens before its first run.)
import { t, lang } from "../../i18n.js";
import { esc, fixed, int } from "../../format.js";
import { lonLatToMap, parseGfs, LIGHTNING_MM, freezingCells } from "./geo.js";
import { setFreezing, snowSeason } from "../../render/art/terrain.js";
import { createSound } from "./sound.js";
import { createWind } from "./wind.js";

export { WEATHER_URL as DATA } from "../../core/clock.js";
import { WEATHER_URL as DATA, RAIN_MM, freshDoc, fetchWeather, pickHour, rainLevel, now as clockNow } from "../../core/clock.js";
const GROUP = "weather"; // app/api.js GROUPS ("Weather")
const STREAKS = 12; // rain streaks per rainy 0.5° point at full strength
const RETRY_MS = 10 * 60e3; // a missing / failed file is tried again this often while the layer is on
const STALE_MS = 12 * 3600e3; // older than this (valid time): shown, but marked as old
const CLOUD_MIN = 60; // % cover: below it, no haze
const CLOUD_A = 0.22, CLOUD_A_NIGHT = 0.1; // the haze's alpha by day and at night (where the view's centre is dark)
const CPX = 25; // map units per pixel of the cloud mask
const LABEL_RPX = 5; // hex radius in px from which wind arrows and temperatures are drawn (national views are 1–3)

export function install(app) {
  const M = app.motion, w = app.w, grid = w.grid, raw = w.raw;
  // label points: Vietnam's land, and sea within 2 grid steps (~1°) of it; clouds and rain are drawn everywhere
  const land = (x, y) => { const c = grid.cellAt(x, y); return c >= 0 && !w.water[c] && raw.owner[c] >= 0; };
  const wet0 = (x, y) => { const c = grid.cellAt(x, y); return c >= 0 && !!w.water[c]; };

  // on: clouds and rain (a member of the Display "Lively effects" item); figOn / windOn / boltOn: the temperatures and wind
  // arrows, the wind flow and the lightning, live feeds switched from the "Lúc này" chip (app/mapitems.js tier live)
  let on = true, status = "idle", cur = null, doc = null, spacing = 1, retry = 0;
  let figOn = false, windOn = false, boltOn = false;
  const wanted = () => on || figOn || windOn || boltOn; // the file loads when anything shows it
  const wind = createWind(app);
  // the status row exists before the first addMapToggle (a layers= link calls set() right away)
  const badge = document.createElement("div");
  badge.className = "at-badge"; // a row in the "Lúc này" chip's details (renderBadge)
  badge.hidden = true;
  addEventListener("online", () => { if (wanted() && status === "fail") load(); });
  // the world clock moved into or out of the cold season: the peaks' snow changes (render/art/terrain.js snowSeason)
  let cold = snowSeason(clockNow());
  app.on?.("clock", () => { if (snowSeason(clockNow()) !== cold) { cold = !cold; app.invalidate?.(); } });
  // --- data ---------------------------------------------------------------------------------------------------------
  async function load() {
    if (status === "loading" || status === "ok") return;
    status = "loading";
    relabel();
    try {
      if (navigator.onLine === false) throw new Error("offline");
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 12000);
      const d = pickHour(await fetchWeather(fetch, { credentials: "omit", referrerPolicy: "no-referrer", signal: ctl.signal }));
      clearTimeout(to);
      if (!d) throw new Error("no weather file");
      accept(d, parseGfs(d));
    } catch (err) {
      status = "fail";
      console.debug(`weather unavailable (${err.message || err}); retry in 10 min`); // offline / not published yet: not an error
      clearTimeout(retry);
      retry = setTimeout(() => { if (wanted() && status === "fail") load(); }, RETRY_MS); // a timer, not frames
      relabel();
      renderBadge();
      app.requestDraw();
    }
  }
  function accept(d, pts) {
    doc = d;
    const s = d.grid.step;
    spacing = Math.hypot(...[0, 1].map((k) => lonLatToMap(106 + s, 16)[k] - lonLatToMap(106, 16)[k])); // ~55 km, map units
    cur = [];
    for (const p of pts) {
      const [x, y] = lonLatToMap(p.lon, p.lat);
      if (x < 0 || y < 0 || x > raw.width || y > raw.height) continue;
      const e = Math.min(p.i, p.j, d.grid.nlat - 1 - p.i, d.grid.nlon - 1 - p.j); // grid steps to the box edge
      cur.push({ ...p, x, y, rain: rainLevel(p.mm), label: land(x, y), edge: Math.min(1, (e + 0.5) / 4) });
    }
    const vn = cur.filter((p) => p.label);
    for (const p of cur) if (!p.label && wet0(p.x, p.y)) p.label = vn.some((q) => Math.abs(q.i - p.i) <= 2 && Math.abs(q.j - p.j) <= 2);
    cloudMask = null;
    // the peaks' snow: where the live weather says the summit freezes (render/art/terrain.js), only from a fresh file
    if (setFreezing(freshDoc(d, clockNow()) ? freezingCells(d, w) : null)) app.invalidate?.();
    status = "ok";
    wind.setDoc(d);
    buildStreaks();
    relabel();
    renderBadge();
    app.requestDraw();
  }

// --- static layer: clouds, wind, temperatures ---------------------------------------------------------------------
  // the cloud haze: one mask painted once per file, opaque where cover is high and feathered at the edges; drawn over
  // the map at CLOUD_A, so a solid deck is a light veil, never fog
  let cloudMask = null;
  function makeCloudMask() {
    const spr = document.createElement("canvas");
    spr.width = spr.height = 64;
    const sg = spr.getContext("2d"), rg = sg.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, "#e8eef5ff"); rg.addColorStop(0.5, "#e8eef5aa"); rg.addColorStop(1, "#e8eef500");
    sg.fillStyle = rg; sg.fillRect(0, 0, 64, 64);
    const cv = document.createElement("canvas");
    cv.width = Math.ceil(raw.width / CPX); cv.height = Math.ceil(raw.height / CPX);
    const g = cv.getContext("2d"), r = (spacing * 1.2) / CPX;
    for (const p of cur) {
      const f = (p.cloud - CLOUD_MIN) / (100 - CLOUD_MIN); // 0 at CLOUD_MIN %, 1 at overcast
      if (!(f > 0)) continue;
      g.globalAlpha = (0.35 + 0.65 * f) * p.edge;
      g.drawImage(spr, p.x / CPX - r, p.y / CPX - r, 2 * r, 2 * r);
    }
    // the mask ends at the world's rectangle: fade it out over the edge fog's band (render/map.js, 260 map units) so
    // the haze has no straight cut there
    const m = 260 / CPX;
    g.globalAlpha = 1;
    g.globalCompositeOperation = "destination-in";
    for (const [L, hz] of [[cv.width, true], [cv.height, false]]) {
      const gr = hz ? g.createLinearGradient(0, 0, L, 0) : g.createLinearGradient(0, 0, 0, L), q = Math.min(0.5, m / L);
      gr.addColorStop(0, "#0000"); gr.addColorStop(q, "#000f"); gr.addColorStop(1 - q, "#000f"); gr.addColorStop(1, "#0000");
      g.fillStyle = gr;
      g.fillRect(0, 0, cv.width, cv.height);
    }
    return cv;
  }
  // 0 (night) … 1 (day) at the middle of the view (1 without day–night)
  const dayAt = (vp) => app.daynight?.daylight?.((vp.x0 + vp.x1) / 2, (vp.y0 + vp.y1) / 2) ?? 1;
  const near = (p, vp, pad) => p.x > vp.x0 - pad && p.x < vp.x1 + pad && p.y > vp.y0 - pad && p.y < vp.y1 + pad;
  const tempColor = (v) => (v >= 33 ? "#ffb08a" : v >= 27 ? "#ffd59a" : v >= 20 ? "#fff3c4" : v >= 12 ? "#cfe8ff" : "#a9cbff");
  app.registerStaticLayer({
    id: "atmos-weather", z: 87, snapshot: true,
    visible: () => wanted() && status === "ok",
    // (the view's day/night in quarters: the haze dims at night; it changes at most once a minute)
    sig: () => `${doc?.generated}|${M?.enabled ? 1 : 0}|${app.daynight?.on ? Math.round(dayAt(app.cam.view()) * 4) : 4}|${on ? 1 : 0}${figOn ? 1 : 0}${windOn ? 1 : 0}${boltOn ? 1 : 0}`,
    draw(ctx, vp, _w, o) {
      // (from the city view in the map looks from under the clouds: the veil goes over s 6 to 15, where all of a view lay in
      // one sheet of it and a village read as faded beside a town in the sun)
      const veil = Math.max(0, Math.min(1, (375 - o.Rpx) / 225));
      if (on) {
        cloudMask ||= makeCloudMask();
        ctx.globalAlpha = veil * (CLOUD_A_NIGHT + (CLOUD_A - CLOUD_A_NIGHT) * dayAt(vp));
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(cloudMask, 0, 0, cloudMask.width * CPX, cloudMask.height * CPX);
        ctx.globalAlpha = 1;
        if (!M?.enabled) drawRain(ctx, o.s, 0, vp); // still streaks (motion off): where it rains is still shown
      }
      if (!M?.enabled && (windOn || boltOn)) { o.screen(); if (windOn) wind.drawStill(ctx, vp, o); if (boltOn) drawBoltMarks(ctx, vp, o); o.world(); } // still streamlines
      for (const p of cur) p.shown = false;
      if (!figOn || o.Rpx < LABEL_RPX) return; // figures off, or national views: no labels or arrows (hover or tap a point for its values)
      o.screen();
      const fs = 12, gap = Math.max(90, 7 * o.Rpx); // px between labels: at least ~4 hexes, and roomy
      ctx.font = `600 ${fs}px Be Vietnam Pro, -apple-system, "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
      const placed = [], r = spacing;
      for (const p of cur) {
        if (!p.label || !near(p, vp, r)) continue;
        const [x, y] = o.toScreen(p.x, p.y);
        if (placed.some(([a, b]) => Math.abs(a - x) < gap && Math.abs(b - y) < gap)) continue; // (a dozen or two on screen)
        const tb = [x - 16, y - fs * 1.6, x + 16, y + 12]; // the value and its arrow
        if (o.taken?.(...tb)) continue; // (another layer's label is there: plates, place names)
        placed.push([x, y]);
        o.label?.(...tb);
        p.shown = true;
        // wind: an arrow pointing downwind (wd is the direction it blows FROM), length by speed
        const a = ((p.wd + 180) * Math.PI) / 180, L = 7 + Math.min(14, p.ws * 0.7);
        const dx = Math.sin(a) * L, dy = -Math.cos(a) * L;
        ctx.strokeStyle = "#0b1a2acc"; ctx.lineWidth = 3.2;
        arrow(ctx, x, y, dx, dy);
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.4;
        arrow(ctx, x, y, dx, dy);
        const txt = `${Math.round(p.t)}°`;
        ctx.strokeStyle = "#0b1a2ae0"; ctx.lineWidth = 3;
        ctx.strokeText(txt, x, y - fs);
        ctx.fillStyle = tempColor(p.t);
        ctx.fillText(txt, x, y - fs);
      }
      o.world();
    },
    // Over the sea: the nearest point. Over land: only a drawn label (zoomed in), so the hex's own tooltip (its theme
    // value, terrain) is not taken over by the weather, whose points are a few px apart at national zoom.
    hit(x, y, Rpx) {
      if (!cur || !figOn || status !== "ok") return null; // (the values are the figures' tooltip: off with them)
      const c = grid.cellAt(x, y), sea = c >= 0 && !!w.water[c];
      const tol = 16 / (Rpx / grid.R);
      let best = null, bd = tol;
      for (const p of cur) {
        if (!sea && !p.shown) continue;
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bd) { bd = d; best = p; }
      }
      return best;
    },
    tooltip: (p) => tipHtml(p),
  });
  function arrow(ctx, x, y, dx, dy) {
    const L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, h = 4;
    ctx.beginPath();
    ctx.moveTo(x - dx / 2, y - dy / 2); ctx.lineTo(x + dx / 2, y + dy / 2);
    ctx.moveTo(x + dx / 2 - ux * h - uy * h * 0.7, y + dy / 2 - uy * h + ux * h * 0.7);
    ctx.lineTo(x + dx / 2, y + dy / 2);
    ctx.lineTo(x + dx / 2 - ux * h + uy * h * 0.7, y + dy / 2 - uy * h - ux * h * 0.7);
    ctx.stroke();
  }
  const vnTime = new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit",
    day: "numeric", month: "numeric", hour12: false });
  const fmt = (iso) => { const d = new Date(iso); return Number.isFinite(+d) ? vnTime.format(d) : "–"; };
  function tipHtml(p) {
    const rain = p.mm >= 0.1 ? t("Rain {mm} mm/h", { mm: fixed(p.mm, 1) }) : t("No rain");
    const rh = p.rh == null ? "" : ` · ${esc(t("Humidity {pct}", { pct: `${int(p.rh)}%` }))}`;
    const storm = p.mm >= LIGHTNING_MM ? `<br>⚡ ${esc(t("Heavy rain in the model ({mm} mm/h or more), the kind a thunderstorm gives. The flashes are illustrative.", { mm: LIGHTNING_MM }))}` : "";
    return `<b>${esc(t("Weather (GFS model)"))}</b> <span class="muted">${esc(fixed(p.lat, 2))}° N, ${esc(fixed(p.lon, 2))}° E</span><br>`
      + `${esc(fixed(p.t, 1))} °C · ${esc(rain)}${rh}${storm}<br>`
      + `${esc(t("Cloud cover {pct}", { pct: `${int(p.cloud)}%` }))} · ${esc(t("Wind {speed} km/h from {dir}", { speed: int(p.ws), dir: compass(p.wd) }))}<br>`
      + `<span class="muted">${esc(t("GFS forecast for {time} (Vietnam time), model run {run}. A model estimate for a 0.5° box, not a measurement. NOAA, public domain.", { time: fmt(doc.valid), run: fmt(doc.run) }))}</span>`;
  }
  const DIRS = ["the north", "the north-east", "the east", "the south-east", "the south", "the south-west", "the west", "the north-west"];
  const compass = (deg) => t(DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]);

  // --- rain streaks (animated with Effects on, still otherwise) ------------------------------------------------------
  let streaks = null; // Float32Array [dx, dy, phase] per streak; rainy points listed in `wet`
  let wet = [];
  function buildStreaks() {
    wet = cur.filter((p) => p.rain > 0);
    bolts = storms();
    const n = wet.reduce((s, p) => s + Math.ceil(STREAKS * p.rain), 0);
    streaks = new Float32Array(n * 3);
    let k = 0;
    for (const p of wet) {
      p.s0 = k;
      p.n = Math.ceil(STREAKS * p.rain); // (drizzle: one)
      const a = ((p.wd + 180) * Math.PI) / 180;
      p.vx = Math.sin(a); p.vy = -Math.cos(a); // downwind unit vector (map y is down = south)
      for (let j = 0; j < p.n; j++, k++) {
        // denser at the point, thinning out past half the grid step: neighbouring rainy points blend, and a rainy
        // patch ends softly instead of as a block of streaks with straight sides
        const rr = Math.random() * spacing * 0.85, th = Math.random() * 6.283;
        streaks[3 * k] = Math.cos(th) * rr; streaks[3 * k + 1] = Math.sin(th) * rr; streaks[3 * k + 2] = Math.random();
      }
    }
  }
  function drawRain(ctx, s, time, vp) {
    if (!wet.length) return;
    ctx.strokeStyle = "#a8d4ff";
    ctx.lineWidth = 1.5 / s;
    ctx.lineCap = "round";
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    const len = 9 / s, drift = spacing * 0.25;
    // far out a 0.5° point is a few css px wide: its streaks thin with its screen area (down to a fifth), so a rainy
    // sea at national zoom shows where it rains without a curtain of streaks (owner: heavy streaks read as noise)
    const thin = Math.min(1, Math.max(0.2, ((spacing * s) / 48) ** 2));
    for (const p of wet) {
      if (!near(p, vp, spacing)) continue;
      // streaks fall "down" the screen, slanted by the wind and drifting downwind as they go
      const sx = p.vx * 0.6, sy = 1 + Math.max(-0.5, p.vy * 0.6);
      for (let j = 0, m = Math.ceil(p.n * thin); j < m; j++) {
        const k = 3 * (p.s0 + j), ph = (streaks[k + 2] + time * (0.5 + 0.5 * p.rain)) % 1;
        const x = p.x + streaks[k] + p.vx * drift * (ph - 0.5), y = p.y + streaks[k + 1] + (p.vy * drift + spacing * 0.15) * (ph - 0.5);
        ctx.moveTo(x, y); ctx.lineTo(x + sx * len, y + sy * len);
      }
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  const cap = M?.frameCap ? M.frameCap(1000 / 30) : { due: () => true, drew() {} };
  let clock = 0, clockAt = 0, rainInView = false;
  const running = () => on && status === "ok" && rainInView && !M.idle;
  M?.register?.({
    id: "atmos-rain", z: 88,
    active: () => running() && cap.due(),
    draw(ctx, cam, _a, f) {
      // still: the static layer draws them; a stale file (core/clock.js freshDoc): the map keeps its OLD-labelled
      // shading, but no falling rain and no rain sound (the neutral state, never a guess)
      if (!on || status !== "ok" || f.still || !freshDoc(doc)) { rainInView = false; return; }
      const v = cam.view();
      rainInView = wet.some((p) => near(p, v, spacing));
      if (!rainInView) return;
      const now = performance.now();
      if (running()) { clock += clockAt ? Math.min(now - clockAt, 250) : 0; clockAt = now; } else clockAt = 0;
      cap.drew();
      drawRain(ctx, cam.scale, clock / 1000, v);
    },
  });

  // --- wind flow (wind.js; its still state is drawn by the static layer above) ---------------------------------------
  const perf = app.perf ? (app.perf.wind = []) : [];
  const wcap = M?.frameCap ? M.frameCap(1000 / 30) : { due: () => true, drew() {} };
  let windAt = 0;
  const windShown = () => windOn && status === "ok" && wind.ready;
  M?.register?.({
    id: "atmos-wind", z: 89,
    // the GFS box covers the whole map, so the flow is on screen whenever it is shown
    active: () => windShown() && !M.idle && wcap.due(),
    draw(ctx, cam, _a, f) {
      if (!windShown() || f.still) { windAt = 0; return; }
      const now = performance.now(), moving = !M.idle;
      const dt = moving && windAt ? Math.min(now - windAt, 100) / 1000 : 0; // (a long gap: one 0.1 s step, no jump)
      windAt = moving ? now : 0;
      if (dt > 0) wcap.drew();
      wind.draw(ctx, cam, f, dt);
      if (dt > 0 && perf.push(performance.now() - now) > 240) perf.shift();
    },
  });

  // --- lightning: brief flashes where the model rains at least LIGHTNING_MM mm/h (illustrative timing and place) -----
  // Each such point flashes on its own deterministic cycle (6–16 s, a third of the cycles skipped), one flash with a slight flicker
  // of ~0.3 s: a soft glow, plus a small forked bolt once zoomed in. Drawn above the night shade (z 92) on the frames
  // the rain streaks already ask for (those points always rain); nothing with Effects off (the still layer marks
  // the points with a small bolt instead).
  const storms = () => (boltOn && cur ? wet.filter((p) => p.mm >= LIGHTNING_MM) : []);
  let bolts = [];
  const glowSpr = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d"), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, "#f4f8ffff"); rg.addColorStop(0.3, "#c9dcffa0"); rg.addColorStop(1, "#9fbfff00");
    g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    return c;
  })();
  const ihash = (a, b) => ((Math.imul(a * 374761393 + b * 668265263, 2246822519) ^ (a + b * 3266489917)) >>> 0) / 4294967296;
  // flash brightness 0..1 at time tm (s) for point q
  function flash(q, tm) {
    const P = 6 + 10 * ihash(q, 1), c = Math.floor((tm + P * ihash(q, 2)) / P), u = tm + P * ihash(q, 2) - c * P;
    if (u > 0.32 || ihash(q, c + 7) < 0.34) return 0;
    return u < 0.06 ? 1 : u < 0.11 ? 0.7 : u < 0.18 ? 0.75 : 0.75 * (1 - (u - 0.18) / 0.14);
  }
  M?.register?.({
    id: "atmos-lightning", z: 92, active: () => false,
    draw(ctx, cam, _a, f) {
      if (!boltOn || status !== "ok" || f.still || !bolts.length) return;
      const v = cam.view(), s = cam.scale, tm = clock / 1000, Rpx = app.w.grid.R * s;
      for (let q = 0; q < bolts.length; q++) {
        const p = bolts[q];
        if (!near(p, v, spacing)) continue;
        const a = flash(q, tm);
        if (!a) continue;
        const r = spacing * 0.75;
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.34 * a;
        ctx.drawImage(glowSpr, p.x - r, p.y - r, 2 * r, 2 * r);
        ctx.globalCompositeOperation = "source-over";
        if (Rpx >= LABEL_RPX) drawBolt(ctx, cam, f.dpr, p, q, Math.floor(tm / 0.32), a);
      }
      ctx.globalAlpha = 1;
    },
  });
  // a forked bolt (screen px, ~46 px tall) hanging over point p; its shape changes with each flash cycle
  function drawBolt(ctx, cam, dpr, p, q, c, a) {
    const [x, y] = cam.toScreen(p.x, p.y);
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? "#ffffff" : "#bcd4ff";
      ctx.globalAlpha = (pass ? 0.9 : 0.3) * a;
      ctx.lineWidth = pass ? 1.3 : 4;
      ctx.beginPath();
      let bx = x + (ihash(q, c) - 0.5) * 20, by = y - 46;
      ctx.moveTo(bx, by);
      for (let k = 1; k <= 6; k++) {
        bx += (ihash(q * 31 + k, c) - 0.5) * 12; by += 46 / 6;
        ctx.lineTo(bx, by);
        if (k === 3) { ctx.lineTo(bx + 9 * (ihash(q, c + k) - 0.3), by + 10); ctx.moveTo(bx, by); } // one short fork
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  // the still state: a small bolt glyph at each storm point (static layer, screen coordinates)
  function drawBoltMarks(ctx, vp, o) {
    ctx.fillStyle = "#fff6c8"; ctx.strokeStyle = "#0b1a2acc"; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.9;
    const placed = [];
    for (const p of bolts) {
      if (!near(p, vp, spacing)) continue;
      const [x, y] = o.toScreen(p.x, p.y);
      if (placed.some(([a, b]) => Math.abs(a - x) < 48 && Math.abs(b - y) < 48)) continue; // one glyph per ~48 px
      placed.push([x, y]);
      ctx.beginPath();
      ctx.moveTo(x + 1, y - 8); ctx.lineTo(x - 4, y + 1); ctx.lineTo(x - 0.5, y + 1); ctx.lineTo(x - 2, y + 8);
      ctx.lineTo(x + 4, y - 1.5); ctx.lineTo(x + 0.5, y - 1.5); ctx.closePath();
      ctx.stroke(); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // --- the switch and the badge -------------------------------------------------------------------------------------
  function setWeather(v) {
    on = !!v;
    if (on) load();
    renderBadge();
    app.requestDraw();
  }
  const setLive = (fn) => (v) => { fn(!!v); if (wanted()) load(); renderBadge(); app.requestDraw(); };
  // A new label means registering the toggle again, which re-applies the URL's layers= list; so it waits for the
  // microtask after the current set() (a preset or a link finishes updating that list synchronously first).
  let relabelQueued = false;
  function relabel() {
    if (relabelQueued) return;
    relabelQueued = true;
    queueMicrotask(() => { relabelQueued = false; renderToggle(); });
  }
  function renderToggle() {
    app.ui?.addMapToggle?.({
      id: "weather", group: GROUP, icon: status === "fail" ? "⚠" : "🌦", default: true, nature: "modelled", natureNote: "NOAA GFS model forecast",
      label: status === "fail" ? t("Clouds and rain (unavailable)") : status === "loading" ? t("Clouds and rain (loading…)") : t("Clouds and rain (GFS model)"),
      title: status === "fail"
        ? t("The weather file could not be loaded (offline, or not published yet). Reload the page to try again.")
        : t("Clouds and rain now over Vietnam and the sea, from the NOAA GFS weather model (a forecast for this hour, not observations), sampled every 0.5° and updated every 3 hours. NOAA data, public domain."),
      get: () => on,
      set: setWeather,
    });
    // the live feeds of the weather (the "Lúc này" chip): temperatures and wind arrows, the wind flow, lightning
    app.ui?.addMapToggle?.({
      id: "weather-figures", group: GROUP, icon: "🌡️", default: false, nature: "modelled", natureNote: "NOAA GFS model forecast",
      label: t("Temperature and wind (GFS model)"),
      title: t("Temperatures and wind arrows over Vietnam and the nearby sea once zoomed in, from the NOAA GFS weather model (a forecast for this hour, not observations); point at the map for a point's values. NOAA data, public domain."),
      get: () => figOn,
      set: setLive((v) => { figOn = v; }),
    });
    app.ui?.addMapToggle?.({
      id: "wind", group: GROUP, icon: "🌬", default: false, nature: "modelled", natureNote: "NOAA GFS model forecast",
      label: t("Wind flow"),
      title: t("Moving trails that follow the 10 m wind of the NOAA GFS model (model data, not observations): their direction and relative speed are the model's, their pace on screen is illustrative. Short still streamlines with Effects off."),
      get: () => windOn,
      set: setLive((v) => { windOn = v; if (!windOn) wind.clear(); }),
    });
    app.ui?.addMapToggle?.({
      id: "lightning", group: GROUP, icon: "⚡", default: false, nature: "illustrative",
      label: t("Lightning"),
      title: t("Brief flashes where the GFS model rains heavily ({mm} mm/h or more; the file has the total rain rate only, no convective rain or storm-energy (CAPE) field). Model-based and illustrative: not lightning observations.", { mm: LIGHTNING_MM }),
      get: () => boltOn,
      set: setLive((v) => { boltOn = v; bolts = storms(); }),
    });
  }
  renderToggle();
  setTimeout(() => { if (wanted()) load(); }, 0); // ON by default: after a layers= link had its say (api.js sets toggles in a microtask)
  M?.on?.("change", () => app.requestDraw());

  // The weather's status (the honesty label MODEL / OLD, the valid time, the key and the source) is a row of the "Lúc
  // này" chip's details (ext/now: #now-slot), shown while the file is in; no chip of its own (one opener per feature).
  function renderBadge() {
    const host = document.getElementById("now-slot");
    if (host && badge.parentNode !== host) host.appendChild(badge);
    badge.hidden = !wanted() || status !== "ok";
    if (badge.hidden) return;
    const stale = Date.now() - Date.parse(doc.valid) > STALE_MS;
    badge.innerHTML = `<span class="at-tag${stale ? " at-old" : ""}">${esc(stale ? t("OLD") : t("MODEL"))}</span> <b>${esc(t("Weather"))}</b> `
      + `<span class="at-short"><span class="at-gfs">GFS (NOAA) · </span>${esc(fmt(doc.valid))}</span><br>`
      + `<span class="at-key">${on ? `<i class="at-cloud"></i>${esc(t("clouds ≥ {pct}", { pct: `${CLOUD_MIN}%` }))} <i class="at-rain"></i>${esc(t("rain ≥ {mm} mm/h", { mm: fixed(RAIN_MM, 1) }))}` : ""}`
      + `${windOn ? ` <i class="at-wind"></i>${esc(t("wind flow (model wind, illustrative pace)"))}` : ""}`
      + `${boltOn && bolts.length ? ` ⚡ ${esc(t("lightning (illustrative): rain ≥ {mm} mm/h", { mm: LIGHTNING_MM }))}` : ""}`
      + `${figOn ? `<span class="at-k3"> · ${esc(t("zoom in for wind and temperature, or point at the map"))}</span>` : ""}</span><br>`
      + `<span class="at-src">${esc(t("For {time} · model run {run} · NOAA, public domain", { time: fmt(doc.valid), run: fmt(doc.run) }))}</span>`;
  }

  // --- sound --------------------------------------------------------------------------------------------------------
  const sound = createSound(app);
  app.ui?.addMapToggle?.({
    id: "atmos-sound", group: "display", icon: "🔈", default: false, hash: false, nature: "illustrative", // a setting (Display), not weather
    label: t("Ambient sound"),
    title: t("Quiet sound synthesised in the browser: surf near the coast, wind over the mountains, a city hum when zoomed into a city, mixed by what is on screen. Off with Effects off or when the tab is hidden."),
    get: () => sound.on,
    set: (v) => sound.set(v),
  });

  injectStyle();
  app.atmos = { wind, get bolts() { return bolts; }, get status() { return status; }, get data() { return cur; }, get doc() { return doc; }, url: DATA, sound, get rainInView() { return rainInView; } };
}

function injectStyle() {
  const s = document.createElement("style");
  s.id = "atmos-style";
  s.textContent = `
.at-tag { font-weight: 700; font-size: 10.5px; letter-spacing: .06em; color: #fff; background: #2c5f8a; border-radius: 3px; padding: 1px 5px; }
.at-tag.at-old { background: #7a6a4a; }
.at-key { color: var(--ink-dim); }
.at-key i { display: inline-block; width: 11px; height: 9px; margin: 0 3px 0 6px; border-radius: 5px; vertical-align: -1px; }
.at-key i.at-cloud { background: #dfe7f0; opacity: .8; }
.at-key i.at-wind { background: linear-gradient(90deg, #ffffff00, #ffffff); height: 2px; width: 14px; vertical-align: 2px; border-radius: 1px; box-shadow: 0 0 0 1px #0b1a2a55; }
.at-key i.at-rain { background: repeating-linear-gradient(100deg, #a8d4ff 0 1.5px, transparent 1.5px 4px); border-radius: 0; }
.at-key b { margin-left: 6px; }
.at-src { color: var(--ink-dim); font-size: 10.5px; }`; /* placed by css/style.css .conditions (a chip of the status row) */
  document.head.appendChild(s);
}
