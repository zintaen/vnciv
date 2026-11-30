// Day–night: shades the map by the real sun position for the current time (sun.js, NOAA's solar formulas) and, where
// it is night, lets the hexes glow by night_lights.json (derived from WorldPop population density, NOT satellite night
// lights; the switch, the clock and the docs say so). A small clock shows Vietnam time; "▶ 24 h" plays one day in ~20 s.
// Cost: the shade is a tiny (48×38) canvas of sun elevations, redone at most once a minute and merged with the lights
// (one pre-rendered canvas masked by the shade) into one layer; a frame blits a screen-sized copy of it (see draw).
import { t, lang } from "../../i18n.js";
import { esc } from "../../format.js";
import { mapToLonLat, sunState, elevationAt, nightness } from "./sun.js";
import { vnTimeLabel, now as clockNow, simulated } from "../../core/clock.js";

const GX = 48, GY = 38; // shade grid (one sun computation per pixel)
const LPX = 12.5; // map units per lights-canvas pixel (half a hex radius)
const MOVE_MS = 250; // the shade is drawn at css-pixel resolution until the camera has rested this long
const DAY_S = 20; // "▶ 24 h" plays a day in this many seconds
// NIGHT_A: how dark the deepest night gets (0 = no shade, 1 = the night colour). 0.6 hid the lens colours and labels;
// at 0.38 the map stays readable and the city lights still glow.
const NIGHT_RGB = [8, 14, 40], NIGHT_A = 0.38;
// Golden hours: a warm tint while the sun is low (−6° … +14°, strongest near +1°), gold at dawn, orange at dusk;
// the high sun (midday) leaves the map neutral. WARM_A: its strongest alpha.
const DAWN_RGB = [255, 196, 92], DUSK_RGB = [255, 124, 48], WARM_A = 0.2;

export function install(app) {
  const M = app.motion, raw = app.w.raw, grid = app.w.grid;
  const W = raw.width, H = raw.height;
  const cap = M.frameCap(1000 / 30);
  const perf = app.perf ? (app.perf.daynight = []) : [];
  let on = false, playing = false, playT0 = 0, simMs = 0, timer = 0, lights = null, loading = null;

  // --- shade: sun elevation per grid pixel -------------------------------------------------------------------------
  const lat = new Float32Array(GX * GY), lon = new Float32Array(GX * GY);
  for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) {
    const [lo, la] = mapToLonLat(((i + 0.5) * W) / GX, ((j + 0.5) * H) / GY);
    lat[j * GX + i] = la; lon[j * GX + i] = lo;
  }
  const shade = canvas(GX, GY), mask = canvas(GX, GY);
  const sctx = shade.getContext("2d"), mctx = mask.getContext("2d");
  const simg = sctx.createImageData(GX, GY), mimg = mctx.createImageData(GX, GY);
  // comp: the shade with the masked lights added, at the lights' resolution: one layer to blit per frame
  let view = null, vctx = null, small = null, sctx2 = null, viewKey = "", lastCam = "", movedAt = -1e9, restTimer = 0; // small: the css-pixel copy used while the camera moves
  let comp = null, cctx = null, lit = null, lctx = null, maxNight = 0, maxA = 0, shadedAt = -1, shadeSig = 0;
  const night = new Float32Array(GX * GY); // nightness per grid pixel (daylight() reads it for the cloud shadows)
  // A fixed time instead of the clock: app.daynight.preview(ms) (the intro) or the hidden ?daynight=t2026-11-28T06:30
  // (Vietnam time) for screenshots.
  const dbg = /^t(\d{4}-\d\d-\d\dT\d\d:\d\d)$/.exec(new URLSearchParams(location.search).get("daynight") || "");
  let override = dbg ? Date.parse(`${dbg[1]}:00+07:00`) : null;

  // → true when the shade changed (a minute of full day or deep night changes nothing: no frame is drawn for it)
  function reshade(ms) {
    const st = sunState(ms);
    maxNight = 0; maxA = 0;
    let sig = 0;
    const d = simg.data;
    for (let k = 0; k < GX * GY; k++) {
      const e = elevationAt(lat[k], lon[k], st), n = nightness(e);
      night[k] = n;
      if (n > maxNight) maxNight = n;
      // warm light: 0 below −6° and above +14°, 1 at +1°; dawn before local solar noon, dusk after
      const up = Math.min(1, Math.max(0, (e + 6) / 7)), down = Math.min(1, Math.max(0, (14 - e) / 13));
      const g = up * up * (3 - 2 * up) * down * down * (3 - 2 * down);
      const warm = ((((st.utcMin + st.eqt + 4 * lon[k]) % 1440) + 1440) % 1440) < 720 ? DAWN_RGB : DUSK_RGB;
      const an = NIGHT_A * n, aw = WARM_A * g * (1 - an), a = an + aw;
      const o = k * 4;
      for (let c = 0; c < 3; c++) d[o + c] = a > 0 ? Math.round((NIGHT_RGB[c] * an + warm[c] * aw) / a) : 0;
      // the raster ends at the world's rectangle: its outer ring is left clear, so the scaled-up shade fades out
      // towards the edge (under the edge fog) instead of ending there on a straight line (dawn and dusk showed it)
      const rim = k % GX === 0 || k % GX === GX - 1 || k < GX || k >= GX * (GY - 1);
      d[o + 3] = rim ? 0 : Math.round(255 * a);
      if (d[o + 3] > maxA) maxA = d[o + 3];
      sig = (sig * 31 + d[o + 3] * 7 + d[o]) | 0;
      mimg.data[o + 3] = Math.round(255 * n);
    }
    if (maxNight > 0.005) ensureLights(); // (fetched the first time it is dark somewhere on the map)
    sctx.putImageData(simg, 0, 0);
    mctx.putImageData(mimg, 0, 0);
    if (lights) {
      lctx.globalCompositeOperation = "copy";
      lctx.drawImage(lights, 0, 0);
      lctx.globalCompositeOperation = "destination-in";
      lctx.imageSmoothingEnabled = true;
      lctx.drawImage(mask, 0, 0, lit.width, lit.height);
      cctx.globalCompositeOperation = "copy";
      cctx.imageSmoothingEnabled = true;
      cctx.drawImage(shade, 0, 0, comp.width, comp.height);
      cctx.globalCompositeOperation = "lighter"; // premultiplied add: the glow over the shade
      cctx.drawImage(lit, 0, 0);
    }
    shadedAt = ms;
    const changed = sig !== shadeSig;
    shadeSig = sig;
    return changed;
  }

  // --- lights: one canvas, painted once from night_lights.json ------------------------------------------------------
  function paintLights(NL) {
    const cv = canvas(Math.ceil(W / LPX), Math.ceil(H / LPX)), c = cv.getContext("2d");
    const dot = glow(6), big = glow(32);
    c.globalCompositeOperation = "lighter";
    const vals = NL.values || [];
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i];
      if (!(v > 0.45)) continue; // sparsely settled land stays dark (fields and forest)
      c.globalAlpha = Math.min(1, ((v - 0.45) / 0.55) ** 2.2);
      c.drawImage(dot, grid.cx(i) / LPX - 6, grid.cy(i) / LPX - 6);
    }
    const pmax = Math.max(1, ...(NL.seats || []).map((s) => s.population || 0));
    for (const s of NL.seats || []) {
      const r = 4 + 18 * Math.sqrt((s.population || 0) / pmax);
      c.globalAlpha = 0.35;
      c.drawImage(big, s.x / LPX - r, s.y / LPX - r, 2 * r, 2 * r);
    }
    lights = cv;
    comp = canvas(cv.width, cv.height);
    cctx = comp.getContext("2d");
    lit = canvas(cv.width, cv.height);
    lctx = lit.getContext("2d");
    shadedAt = -1;
  }
  const ensureLights = () => (loading ||= app.loadData("night_lights").then((NL) => {
    if (NL?.values) paintLights(NL);
    else if (!NL && !navigator.onLine) addEventListener("online", () => { loading = null; }, { once: true }); // asked again at the next shade
    else console.warn("night_lights.json missing: day–night shows the shade only");
    app.requestDraw();
  }));

  // --- time ---------------------------------------------------------------------------------------------------------
  const now = () => override ?? (playing ? simMs : clockNow()); // (clockNow: the year bar's time machine when set)
  // On each minute boundary (+50 ms), so the clock never shows the previous minute (an interval from the switch-on
  // time lagged up to 59 s).
  function schedule() { timer = setTimeout(() => { tick(); schedule(); }, 60050 - (Date.now() % 60000)); }
  function tick() {
    if (!on || playing || override != null) return;
    const changed = reshade(now());
    renderClock();
    if (changed) app.requestDraw();
  }

  M.register({
    id: "daynight", z: 90, ambient: false,
    // Real time: never active (a timer redraws on each minute). "▶ 24 h": capped at 30 fps like
    // ext/motion; between capped frames active() is false and a timer asks for the next one. The play lasts DAY_S
    // (20 s), well under ext/motion's 60 s no-input pause, so it always ends by itself.
    active: () => on && playing && cap.due(), // a frame drawn meanwhile (traffic, hover) counts, so the cap holds
    draw(ctx, cam, a, f) {
      if (!on) return;
      const t1 = performance.now();
      if (playing) {
        cap.drew();
        const p = (performance.now() - playT0) / 1000 / DAY_S;
        if (p >= 1 || !M.enabled) stopPlay(); // back to now (reshaded), drawn in this frame: no shadeless frame
        else {
          simMs = playStart + p * 864e5;
          reshade(simMs);
          renderClock();
        }
      } else if (shadedAt < 0) reshade(now());
      if (maxA > 0) { // (full day, high sun: the shade is clear everywhere, nothing to draw)
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        // The shade is soft and the screen's every pixel is blended, which cost ~47 ms a frame on a 4x-throttled
        // phone (stretching two layers with smoothing): now one merged layer, upscaled once into a screen-sized
        // copy while the camera and the minute stay the same (the Living map's motion case), then blitted 1:1, ~3 ms.
        // While the camera moves (pan, zoom, flights) that copy changes every frame, and a full-resolution rebuild
        // cost ~28 ms (fly-along ran at 14 fps): then it is rebuilt at css-pixel resolution (R = dpr, ~2 ms) and
        // blown up without smoothing (~6 ms); the shade varies over tens of css px, so the blocks never show.
        // The glow is a national-scale picture (a city's halo spans tens of km): up close it washed whole screens in
        // orange (a search pick at a commune, a story step over Hà Nội), so it fades out between hex radius 5 and 15 px
        // (national views are 1–3 px); the shade stays.
        const lf = comp ? Math.max(0, Math.min(1, (15 - grid.R * cam.scale) / 10)) : 0;
        const src = lf === 1 ? comp : shade, k = lf === 1 ? LPX : W / GX; // (no comp: lights still loading)
        // (a drag pans the camera directly and a fly-along steers it per frame, so f.moving misses them: compare)
        // (a drag pans the camera directly and a fly-along steers it per frame, so f.moving misses them: compare,
        // and count the camera as moving for 250 ms after it last moved, as pointer moves come between frames)
        const camKey = `${cam.x},${cam.y},${cam.scale}`;
        if (camKey !== lastCam || f?.moving) {
          lastCam = camKey; movedAt = t1;
          clearTimeout(restTimer);
          restTimer = setTimeout(app.requestDraw, MOVE_MS + 10); // once the camera rests: the full-resolution copy
        }
        const R = t1 - movedAt < MOVE_MS ? Math.max(1, Math.round(f?.dpr || 1)) : 1;
        const cw = Math.ceil(ctx.canvas.width / R), ch = Math.ceil(ctx.canvas.height / R);
        const key = `${cam.x},${cam.y},${cam.scale},${shadedAt},${cw},${ch},${lf},${R}`;
        if (R > 1 && !small) { small = canvas(cw, ch); sctx2 = small.getContext("2d"); }
        if (R === 1 && !view) { view = canvas(cw, ch); vctx = view.getContext("2d"); }
        const tgt = R > 1 ? small : view, tctx = R > 1 ? sctx2 : vctx;
        if (key !== viewKey) {
          viewKey = key;
          if (tgt.width !== cw || tgt.height !== ch) { tgt.width = cw; tgt.height = ch; }
          const m = ctx.getTransform();
          tctx.setTransform(m.a / R, m.b / R, m.c / R, m.d / R, m.e / R, m.f / R);
          tctx.globalCompositeOperation = "copy";
          tctx.globalAlpha = 1;
          tctx.imageSmoothingEnabled = true;
          tctx.drawImage(src, 0, 0, src.width * k, src.height * k);
          if (lf > 0 && lf < 1) { // in the fade band: the shade, then the lights at lf
            tctx.globalCompositeOperation = "lighter";
            tctx.globalAlpha = lf;
            tctx.drawImage(lit, 0, 0, lit.width * LPX, lit.height * LPX);
          }
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tgt, 0, 0, cw * R, ch * R);
        ctx.restore();
      }
      if (perf.push(performance.now() - t1) > 120) perf.shift();
    },
  });

  // --- the clock ----------------------------------------------------------------------------------------------------
  const fmt = new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hour12: false });
  const el = document.createElement("div");
  el.className = "panel dn-clock cond-chip";
  el.hidden = true;
  // A chip in the status row (css/style.css .conditions; main.js opens one chip at a time): the icon and the time;
  // a click shows the rest (time zone, ▶ 24 h, the data note).
  el.innerHTML = `<button type="button" class="cond-btn" aria-expanded="false" aria-controls="dn-more"><span class="dn-ic" aria-hidden="true"></span><time class="dn-time"></time>
    <span class="dn-tzs" title="${esc(vnTimeLabel(lang))}">${esc(vnTimeLabel(lang, true))}</span><span class="cond-caret" aria-hidden="true">▾</span></button>
    <div class="cond-more" id="dn-more" hidden><span class="dn-tz">${esc(vnTimeLabel(lang))}</span>
    <button type="button" class="dn-play"></button>
    <span class="dn-note">${esc(t("Lights derived from population, not satellite data"))}</span></div>`;
  (document.getElementById("conditions") || document.body).appendChild(el);
  const timeEl = el.querySelector(".dn-time"), icEl = el.querySelector(".dn-ic"), playBtn = el.querySelector(".dn-play");
  let playStart = 0;
  function renderClock() {
    const ms = now();
    timeEl.textContent = fmt.format(ms);
    timeEl.dateTime = new Date(ms).toISOString();
    const hn = elevationAt(21.03, 105.85, sunState(ms)); // Hà Nội's sky for the icon
    icEl.textContent = hn > 0 ? "☀" : "☾";
    // the time machine's moment is not the real clock: the chip says so (the year bar's ⟲ goes back to now)
    el.classList.toggle("dn-sim", simulated() && override == null);
    el.querySelector(".dn-tzs").textContent = simulated() && override == null ? `${vnTimeLabel(lang, true)} · ${t("simulated")}` : vnTimeLabel(lang, true);
  }
  // the year bar's time machine moved the clock (ext/timeline/clock.js)
  app.on("clock", () => { if (!on) return; playing = false; reshade(now()); renderClock(); renderPlay(); app.requestDraw(); });
  function renderPlay() {
    playBtn.hidden = !M.enabled && !playing;
    playBtn.textContent = playing ? t("Back to now") : t("▶ 24 h");
    playBtn.title = playing ? t("Back to now") : t("Play one day in about 20 seconds");
  }
  function stopPlay() {
    playing = false;
    reshade(now());
    renderClock(); renderPlay();
    app.requestDraw();
  }
  playBtn.addEventListener("click", () => {
    if (playing) return stopPlay();
    if (!M.enabled) return;
    override = null; // (a ?daynight= preview ends: the play starts from now)
    playing = true; playStart = clockNow(); simMs = playStart; playT0 = performance.now();
    renderPlay();
    app.requestDraw();
  });
  M.on?.("change", () => { if (playing && !M.enabled) stopPlay(); else renderPlay(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });

  function set(v) {
    on = !!v;
    el.hidden = !on;
    clearTimeout(timer);
    if (on) {
      schedule();
      shadedAt = -1;
      renderClock(); renderPlay();
    } else {
      playing = false;
      view = small = null; viewKey = ""; // (screen-sized canvases: free them)
    }
    app.requestDraw();
  }

  set(true); // on by default (Anh, 2026-11-28); a layers= link without it turns it off as the toggle arrives
  app.ui?.addMapToggle?.({
    id: "daynight", group: "display", icon: "🌓", default: true, nature: "modelled", natureNote: "The sun's position is computed; the night lights are derived from population, not satellite data",
    label: t("Day–night"),
    title: t("Shades the map by the real position of the sun right now, with a Vietnam-time clock. The night lights are derived from population density (WorldPop), not satellite data."),
    get: () => on,
    set,
  });
  injectStyle();
  // preview(ms): show that time (the intro's dusk-to-now sweep); preview(null): back to the clock.
  function preview(ms) {
    override = ms == null ? null : +ms;
    if (!on) return;
    reshade(now());
    renderClock();
    app.requestDraw();
  }
  // daylight(x, y) → 0 (night) … 1 (day) at a map point, from the last shade (1 while day–night is off): the cloud
  // shadows of ext/motion/ambient.js fade out at night.
  function daylight(x, y) {
    if (!on || shadedAt < 0) return 1;
    const i = Math.min(GX - 1, Math.max(0, Math.floor((x / W) * GX))), j = Math.min(GY - 1, Math.max(0, Math.floor((y / H) * GY)));
    return 1 - night[j * GX + i];
  }
  app.daynight = { get on() { return on; }, reshade, get maxNight() { return maxNight; }, now, preview, daylight };
}

function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}
function glow(r) {
  const c = canvas(2 * r, 2 * r), g = c.getContext("2d");
  const grd = g.createRadialGradient(r, r, 0, r, r, r);
  grd.addColorStop(0, "#fff1c8"); grd.addColorStop(0.35, "#ffc867b0"); grd.addColorStop(1, "#ff9b3000");
  g.fillStyle = grd;
  g.fillRect(0, 0, 2 * r, 2 * r);
  return c;
}

function injectStyle() {
  const css = `
.dn-ic { color: var(--gold-bright); font-size: 15px; }
.dn-time { font: 600 16px var(--serif); color: var(--gold-bright); font-variant-numeric: tabular-nums; }
.dn-tz { color: var(--ink-dim); }
.dn-tzs { margin-left: 4px; font-size: 11px; color: var(--ink-dim); white-space: nowrap; }
.dn-play { background: none; border: 1px solid var(--line); border-radius: 4px; color: var(--gold-bright); cursor: pointer; height: 24px; padding: 0 7px; font: inherit; }
.dn-play:hover { background: rgba(201,164,92,.15); }
.dn-play[hidden] { display: none; }
.dn-note { flex-basis: 100%; color: var(--ink-dim); font-size: 10.5px; }
@media (max-width: 700px), (max-height: 500px) and (max-width: 1000px) { .dn-time { font-size: 15px; } }`; /* placed by css/style.css .conditions */
  const s = document.createElement("style");
  s.id = "dn-style";
  s.textContent = css;
  document.head.appendChild(s);
}
