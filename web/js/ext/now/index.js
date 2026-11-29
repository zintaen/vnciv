// "Việt Nam lúc này / Vietnam right now": air quality, earthquakes and active tropical cyclones (all OFF by default).
//
// Three small files made every 3 hours by .github/workflows/weather.yml (pipeline/live/now.py) and served from the
// project's public Supabase Storage bucket, next to the weather file: aq.json (OpenAQ PM2.5 stations in Vietnam whose
// licence allows commercial reuse; the OpenAQ key stays in the workflow), quakes.json (USGS, M 2.5+ in the last 30
// days, public domain) and storms.json (JMA / RSMC Tokyo tropical cyclones being tracked now). Each file is fetched
// on first switch-on only. Every file states its rule; the badge shows each layer's update time and source, the
// tooltips each item's own time. Missing file or offline: the switch says "unavailable", nothing is thrown.
import { t, lang } from "../../i18n.js";
import { esc, fixed, int } from "../../format.js";
import { lonLatToMap } from "../atmos/geo.js";

const BASE = "https://lvnzcwjxreamelewdwql.supabase.co/storage/v1/object/public/vnciv-weather/";
const GROUP = "now";
// US EPA AQI for PM2.5 (2024 breakpoints, µg/m³, 24-hour; here applied to the latest hourly value: indicative only)
export const AQ_BANDS = [[9.0, "#4caf50", "Good"], [35.4, "#e8d33f", "Moderate"], [55.4, "#f08c2e", "Unhealthy for sensitive groups"],
  [125.4, "#d93a3a", "Unhealthy"], [225.4, "#8e44ad", "Very unhealthy"], [Infinity, "#7e1f2e", "Hazardous"]];
export const aqBand = (v) => AQ_BANDS.find((b) => v <= b[0]);

const LAYERS = [
  { id: "now-aq", file: "aq.json", icon: "😷", items: (d) => d.stations,
    label: () => t("Air quality (PM2.5)"),
    title: () => t("Latest hourly PM2.5 at air-quality stations in Vietnam, from OpenAQ (only stations whose data licence allows reuse). Coloured by the US EPA PM2.5 index bands, which are meant for 24-hour averages: indicative only. Updated every 3 hours.") },
  { id: "now-quakes", file: "quakes.json", icon: "〰️", items: (d) => d.events,
    label: () => t("Earthquakes (30 days)"),
    title: () => t("Earthquakes of magnitude 2.5 or more in and around Vietnam in the last 30 days, from the USGS catalogue (public domain). Smaller quakes in the region may be missing. Updated every 3 hours.") },
  { id: "now-storms", file: "storms.json", icon: "🌀", items: (d) => d.storms,
    label: () => t("Tropical storms now"),
    title: () => t("Tropical cyclones the Japan Meteorological Agency (RSMC Tokyo) is tracking now, with its forecast track. Source: Japan Meteorological Agency. Updated every 3 hours.") },
];

export function install(app) {
  const L = Object.fromEntries(LAYERS.map((l) => [l.id, { ...l, on: false, status: "idle", doc: null, pts: [] }]));
  const proj = (o) => { const [x, y] = lonLatToMap(o.lon, o.lat); return { ...o, x, y }; };

  async function load(l) {
    if (l.status === "loading" || l.status === "ok") return;
    l.status = "loading";
    queueMicrotask(() => toggle(l)); // re-registering re-applies layers=: after the current set() (see atmos relabel)
    try {
      if (navigator.onLine === false) throw new Error("offline");
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 12000);
      const r = await fetch(BASE + l.file, { credentials: "omit", referrerPolicy: "no-referrer", signal: ctl.signal });
      clearTimeout(to);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json(), items = l.items(d);
      if (d?.schema !== 1 || !Array.isArray(items)) throw new Error("bad file");
      l.doc = d;
      l.pts = items.filter((o) => Number.isFinite(o.lat) && Number.isFinite(o.lon)).map((o) => ({
        ...proj(o), layer: l.id, track: (o.forecast || []).map(proj) }));
      l.status = "ok";
    } catch (err) {
      l.status = "fail";
      console.debug(`${l.file} unavailable (${err.message || err})`); // offline / not published yet: not an error
    }
    queueMicrotask(() => toggle(l)); // re-registering re-applies layers=: after the current set() (see atmos relabel)
    renderBadge();
    if (l.id === "now-storms") renderAlert();
    app.requestDraw();
  }
  function toggle(l) {
    app.ui?.addMapToggle?.({
      id: l.id, group: GROUP, groupLabel: t("Vietnam right now"), icon: l.status === "fail" ? "⚠" : l.icon, default: false, nature: l.nature || "measured",
      label: l.status === "fail" ? t("{layer} (unavailable)", { layer: l.label() }) : l.status === "loading" ? t("{layer} (loading…)", { layer: l.label() }) : l.label(),
      title: l.title(),
      get: () => l.on,
      set: (v) => { l.on = !!v; if (l.on) load(l); renderBadge(); app.requestDraw(); }, // after a failure: tried again on the next switch-on
    });
  }
  // the badge exists before the first addMapToggle: a layers= link with one of these calls set(true) right away
  const badge = document.createElement("div");
  badge.className = "panel now-badge cond-chip"; // a chip in the status row (css/style.css .conditions, main.js)
  badge.hidden = true;
  (document.getElementById("conditions") || document.body).appendChild(badge);
  LAYERS.forEach((l) => toggle(L[l.id]));
  const shown = () => Object.values(L).filter((l) => l.on && l.status === "ok");

  // --- drawing (screen px; a handful of items) ------------------------------------------------------------------------
  const inView = (p, vp, pad) => p.x > vp.x0 - pad && p.x < vp.x1 + pad && p.y > vp.y0 - pad && p.y < vp.y1 + pad;
  const quakeR = (m) => 4 + Math.max(0, m - 2.5) * 3;
  // Drawn as a motion item that never asks for frames (active() is false): it paints on whatever frame the map draws,
  // above the night shade (z 90) and under the city banners, so stations in cities stay visible at night. Hover and
  // click go through a static layer that draws nothing (hit + tooltip only).
  app.motion?.register?.({
    id: "now-marks", z: 96, active: () => false,
    draw(ctx, cam, _a, f) {
      const list = shown();
      if (!list.length) return;
      const vp = cam.view(), pad = 400 / cam.scale, Rpx = cam.scale * app.w.grid.R;
      ctx.save();
      ctx.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
      ctx.lineJoin = "round";
      for (const l of list) {
        for (const p of l.pts) {
          if (!inView(p, vp, pad) && !p.track.some((q) => inView(q, vp, pad))) continue;
          const [x, y] = cam.toScreen(p.x, p.y);
          if (l.id === "now-aq") {
            ctx.beginPath(); ctx.arc(x, y, 6.5, 0, 6.2832);
            ctx.fillStyle = aqBand(p.pm25)[1]; ctx.fill();
            ctx.lineWidth = 1.6; ctx.strokeStyle = "#ffffff"; ctx.stroke();
            if (Rpx >= 4) label(ctx, `${int(p.pm25)}`, x, y - 13);
          } else if (l.id === "now-quakes") {
            ctx.beginPath(); ctx.arc(x, y, quakeR(p.mag), 0, 6.2832);
            ctx.fillStyle = "#e0552b55"; ctx.fill();
            ctx.lineWidth = 2; ctx.strokeStyle = "#e0552b"; ctx.stroke();
            ctx.beginPath(); ctx.arc(x, y, 1.8, 0, 6.2832); ctx.fillStyle = "#e0552b"; ctx.fill();
            if (p.mag >= 4) label(ctx, `M${fixed(p.mag, 1)}`, x, y - quakeR(p.mag) - 7);
          } else {
            const tr = p.track.map((q) => cam.toScreen(q.x, q.y));
            if (tr.length) { // forecast track: dashed, through the forecast centres
              ctx.setLineDash([5, 4]); ctx.lineWidth = 2; ctx.strokeStyle = "#ffffffd0";
              ctx.beginPath(); ctx.moveTo(x, y); for (const [a, b] of tr) ctx.lineTo(a, b); ctx.stroke();
              ctx.setLineDash([]);
              for (const [a, b] of tr) { ctx.beginPath(); ctx.arc(a, b, 3, 0, 6.2832); ctx.fillStyle = "#ffffff"; ctx.fill(); }
            }
            spiral(ctx, x, y);
            label(ctx, p.name || p.id, x, y - 20);
          }
        }
      }
      ctx.restore();
    },
  });
  app.registerStaticLayer({
    id: "now", z: 99, snapshot: false,
    visible: () => shown().length > 0,
    draw() {},
    hit(x, y, Rpx) {
      const tol = 14 / (Rpx / app.w.grid.R);
      let best = null, bd = tol;
      for (const l of shown()) for (const p of l.pts) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
      return best;
    },
    tooltip: (p) => tip(p),
  });
  function label(ctx, s, x, y) {
    ctx.font = `600 11px Be Vietnam Pro, -apple-system, "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.strokeStyle = "#0b1a2ae0"; ctx.lineWidth = 3; ctx.strokeText(s, x, y);
    ctx.fillStyle = "#ffffff"; ctx.fillText(s, x, y);
  }
  function spiral(ctx, x, y) { // a cyclone mark: a disc with two curved arms
    ctx.fillStyle = "#c0392b"; ctx.strokeStyle = "#c0392b"; ctx.lineWidth = 3; ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(x, y, 5, 0, 6.2832); ctx.fill();
    for (const s of [0, Math.PI]) { ctx.beginPath(); ctx.arc(x, y, 10, s - 0.3, s + 1.5); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(x, y, 2, 0, 6.2832); ctx.fillStyle = "#ffffff"; ctx.fill();
  }

  // --- tooltips and the badge -----------------------------------------------------------------------------------------
  const vnTime = new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit",
    day: "numeric", month: "numeric", hour12: false });
  const fmt = (iso) => { const d = new Date(iso); return iso && Number.isFinite(+d) ? vnTime.format(d) : "–"; };
  function tip(p) {
    if (p.layer === "now-aq") {
      const b = aqBand(p.pm25);
      return `<b>${esc(p.name || t("Air-quality station"))}</b><br>PM2.5 ${esc(fixed(p.pm25, 1))} µg/m³ · <span style="color:${b[1]}">●</span> ${esc(t(b[2]))}<br>`
        + `<span class="muted">${esc(t("Hourly value at {time} (Vietnam time). Provider: {provider} · licence {licence}, via OpenAQ.", { time: fmt(p.time), provider: p.provider || "–", licence: p.license || "–" }))}</span>`;
    }
    if (p.layer === "now-quakes") {
      const depth = p.depth == null ? "" : ` · ${esc(t("depth {km} km", { km: fixed(p.depth, 0) }))}`;
      return `<b>${esc(t("Earthquake M {mag}", { mag: fixed(p.mag, 1) }))}</b>${depth}<br>${esc(p.place)}<br>`
        + `<span class="muted">${esc(t("{time} (Vietnam time) · USGS, public domain", { time: fmt(p.time) }))}</span>`;
    }
    return `<b>${esc(t("Tropical cyclone {name}", { name: p.name || p.id }))}</b> <span class="muted">${esc(p.number || "")}</span><br>`
      + `${esc(fixed(p.lat, 1))}° N, ${esc(fixed(p.lon, 1))}° E · ${esc(t("analysed {time}", { time: fmt(p.time) }))}<br>`
      + `<span class="muted">${esc(t("Dashed: the forecast track ({n} points). Source: Japan Meteorological Agency, issued {time} (Vietnam time).", { n: int(p.track.length), time: fmt(p.issued) }))}</span>`;
  }
  function renderBadge() {
    const rows = [];
    for (const l of Object.values(L)) {
      if (!l.on || l.status !== "ok") continue;
      const n = l.pts.length, d = l.doc;
      const what = l.id === "now-aq" ? t("PM2.5: {n} stations", { n: int(n) })
        : l.id === "now-quakes" ? t("Earthquakes M2.5+, 30 days: {n}", { n: int(n) })
          : n ? t("Tropical cyclones now: {n}", { n: int(n) }) : t("No active tropical cyclone");
      const src = l.id === "now-aq" ? "OpenAQ" : l.id === "now-quakes" ? "USGS" : t("Japan Meteorological Agency");
      const key = l.id === "now-aq" ? `<span class="now-key">${AQ_BANDS.map((b) => `<i style="background:${b[1]}" title="${esc(t(b[2]))}"></i>`).join("")}</span>` : "";
      rows.push(`<div><b>${esc(what)}</b>${key} <span class="now-src">${esc(t("updated {time} · {source}", { time: fmt(d.generated), source: src }))}</span></div>`);
    }
    badge.hidden = !rows.length;
    // the chip: how many live sources are on; a click lists each with its count, update time and source
    const open = !!badge.querySelector(".cond-more:not([hidden])");
    badge.innerHTML = `<button type="button" class="cond-btn" aria-expanded="${open}" aria-controls="now-more"><span class="now-dot" aria-hidden="true">●</span>`
      + `${esc(t("Right now"))} <b class="now-n" title="${esc(t("{n} live sources", { n: int(rows.length) }))}">${int(rows.length)}</b>`
      + `<span class="sr-only"> ${esc(t("{n} live sources", { n: int(rows.length) }))}</span><span class="cond-caret" aria-hidden="true">▾</span></button>`
      + `<div class="cond-more" id="now-more"${open ? "" : " hidden"}>${rows.join("")}</div>`;
  }

  // --- active-storm alert ---------------------------------------------------------------------------------------------
  // storms.json (a few hundred bytes) is read once shortly after start even with the layer off: while JMA tracks a
  // tropical cyclone, a chip at the front of the status row names it, with "Fly to it" (turns the storms layer on and
  // frames the storm and its forecast track) and ✕ (hidden for that storm for the rest of the session). No storm, no
  // file or offline: no chip.
  const alert = document.createElement("div");
  alert.className = "panel cond-chip now-alert";
  alert.hidden = true;
  alert.setAttribute("role", "status");
  (document.getElementById("conditions") || document.body).appendChild(alert);
  const DISMISS = "vnciv-storm-alert";
  const dismissed = () => { try { return sessionStorage.getItem(DISMISS) || ""; } catch { return ""; } };
  const stormKey = (list) => list.map((p) => p.id || p.name).join(",");
  function renderAlert() {
    const l = L["now-storms"], list = l.status === "ok" ? l.pts : [];
    alert.hidden = !list.length || dismissed() === stormKey(list);
    if (alert.hidden) { alert.replaceChildren(); return; }
    const names = list.map((p) => p.name || p.number || p.id).join(", ");
    alert.innerHTML = `<span class="na-txt"><span class="na-ic" aria-hidden="true">🌀</span>${esc(t("Active storm: {name}", { name: names }))}</span>`
      + `<button type="button" class="na-fly">${esc(t("Fly to it"))}</button>`
      + `<button type="button" class="na-x" aria-label="${esc(t("Dismiss"))}" title="${esc(t("Dismiss"))}">✕</button>`;
    alert.title = t("Tropical cyclones the Japan Meteorological Agency (RSMC Tokyo) is tracking now. Updated every 3 hours.");
    alert.querySelector(".na-fly").onclick = () => flyToStorms(list);
    alert.querySelector(".na-x").onclick = () => {
      try { sessionStorage.setItem(DISMISS, stormKey(list)); } catch { /* storage off: hidden until reload */ }
      alert.hidden = true;
      document.getElementById("map")?.focus({ preventScroll: true });
    };
  }
  function flyToStorms(list) {
    app.ui?.setMapToggle?.("now-storms", true);
    const xs = [], ys = [];
    for (const p of list) for (const q of [p, ...p.track]) { xs.push(q.x); ys.push(q.y); }
    const pad = 6 * app.w.grid.R; // (room for the storm's mark and name)
    app.fitBounds?.(Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad, { padTop: 110, padLeft: 60, padRight: 60, padBottom: 90 });
  }
  setTimeout(() => load(L["now-storms"]), 1500); // after the first paint; the layer itself stays off

  const s = document.createElement("style");
  s.id = "now-style";
  s.textContent = `
.now-dot { color: #e0552b; font-size: 11px; }
.now-src { color: var(--ink-dim); font-size: 10.5px; }
.now-key { margin-left: 6px; white-space: nowrap; }
.now-alert { order: -1; display: flex; align-items: center; gap: 6px; padding: 2px 4px 2px 10px; border-color: #c0392b; }
.now-alert .na-txt { display: flex; align-items: center; gap: 5px; font-weight: 600; }
.now-alert .na-ic { font-size: 13px; }
.now-alert button { min-height: 26px; border-radius: 13px; border: 1px solid var(--line); background: none; color: var(--gold-bright); cursor: pointer; font: inherit; padding: 0 9px; }
.now-alert button:hover { background: rgba(201,164,92,.15); }
.now-alert .na-x { border: 0; color: var(--ink-dim); padding: 0 7px; }
.now-key i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 2px; vertical-align: -1px; }`; /* placed by css/style.css .conditions */
  document.head.appendChild(s);
  app.now = { layers: L, base: BASE, alert };
}
