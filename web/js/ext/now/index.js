// "Việt Nam lúc này / Vietnam right now": air quality, earthquakes and active tropical cyclones (all OFF by default).
// The "Lúc này" chip in the status row is the one home of every live feed (owner, 2026-11-30: Sinh động is life only):
// its details list the switches of app/mapitems.js tier "live" (weather figures, wind and lightning from ext/atmos,
// these three, the fires of ext/nature) and each feed's update time and source. Severe events show in every preset
// with their switch off: an active storm, or an earthquake of M ≥ SEVERE_MAG in the last SEVERE_H hours (a mark on the
// map and an alert chip at the front of the row).
//
// Three small files made every 3 hours by .github/workflows/weather.yml (pipeline/live/now.py) and served from the
// project's public Supabase Storage bucket, next to the weather file: aq.json (OpenAQ PM2.5 stations in Vietnam whose
// licence allows commercial reuse; the OpenAQ key stays in the workflow), quakes.json (USGS, M 2.5+ in the last 30
// days, public domain) and storms.json (JMA / RSMC Tokyo tropical cyclones being tracked now). Each file is fetched
// on first switch-on only. Every file states its rule; the badge shows each layer's update time and source, the
// tooltips each item's own time ("outdated" when core/clock feedState says stale; then no storm alert). Missing file or
// offline with no cached copy: the switch says "unavailable", nothing is thrown.
import { t, lang } from "../../i18n.js";
import { esc, fixed, int } from "../../format.js";
import { lonLatToMap } from "../atmos/geo.js";
import { FEED_BASE, loadFeed } from "../../core/clock.js";
import { quakePlace } from "./place.js";

const BASE = FEED_BASE;
const GROUP = "now";
export const SEVERE_MAG = 5, SEVERE_H = 48; // a quake this strong this recently is an alert, whatever the switches
// US EPA AQI for PM2.5 (2024 breakpoints, µg/m³, 24-hour; here applied to the latest hourly value: indicative only)
export const AQ_BANDS = [[9.0, "#4caf50", "Good"], [35.4, "#e8d33f", "Moderate"], [55.4, "#f08c2e", "Unhealthy for sensitive groups"],
  [125.4, "#d93a3a", "Unhealthy"], [225.4, "#8e44ad", "Very unhealthy"], [Infinity, "#7e1f2e", "Hazardous"]];
export const aqBand = (v) => AQ_BANDS.find((b) => v <= b[0]);

const LAYERS = [
  { id: "now-aq", file: "aq.json", icon: "😷", items: (d) => d.stations,
    label: () => t("Air quality now (stations)"),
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
      // core/clock loadFeed: offline, the service worker answers with the last copy it saw (sw.js); stale = too old
      const live = await loadFeed(l.file), d = live.value, items = d && l.items(d);
      if (!Array.isArray(items)) throw new Error("no file");
      l.doc = d;
      l.stale = live.stale;
      l.pts = items.filter((o) => Number.isFinite(o.lat) && Number.isFinite(o.lon)).map((o) => ({
        ...proj(o), layer: l.id, track: (o.forecast || []).map(proj) }));
      l.status = "ok";
    } catch (err) {
      l.status = "fail";
      console.debug(`${l.file} unavailable (${err.message || err})`); // offline / not published yet: not an error
    }
    queueMicrotask(() => toggle(l)); // re-registering re-applies layers=: after the current set() (see atmos relabel)
    renderBadge();
    if (l.id === "now-storms" || l.id === "now-quakes") renderAlert();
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
  badge.innerHTML = `<button type="button" class="cond-btn" aria-expanded="false" aria-controls="now-more" data-opens="now"></button>`
    + `<div class="cond-more" id="now-more" hidden><div class="now-sw" role="group"></div><div class="now-rows"></div><div id="now-slot"></div></div>`;
  (document.getElementById("conditions") || document.body).appendChild(badge);
  const sw = badge.querySelector(".now-sw");
  // a switch row: the item's whole switch (app.ui.setMapItem), as the Map panel's rows
  sw.addEventListener("click", (e) => {
    const b = e.target.closest("[data-item]");
    if (b) app.ui?.setMapItem?.(b.dataset.item, b.getAttribute("aria-pressed") !== "true");
  });
  LAYERS.forEach((l) => toggle(L[l.id]));
  app.ui?.onMapToggles?.(() => renderBadge());
  // A quake is severe while it is M ≥ SEVERE_MAG and at most SEVERE_H hours old; a storm while JMA tracks it (fresh file).
  const severe = (l) => l.status !== "ok" || l.stale ? []
    : l.id === "now-storms" ? l.pts
      : l.id === "now-quakes" ? l.pts.filter((p) => p.mag >= SEVERE_MAG && Date.now() - Date.parse(p.time) <= SEVERE_H * 3600e3) : [];
  // what the map draws per feed: everything with its switch on, its severe events with it off
  const marks = () => Object.values(L).map((l) => [l, l.on && l.status === "ok" ? l.pts : severe(l)]).filter(([, pts]) => pts.length);
  const shown = () => marks().map(([l]) => l);

  // --- drawing (screen px; a handful of items) ------------------------------------------------------------------------
  const inView = (p, vp, pad) => p.x > vp.x0 - pad && p.x < vp.x1 + pad && p.y > vp.y0 - pad && p.y < vp.y1 + pad;
  const quakeR = (m) => 4 + Math.max(0, m - 2.5) * 3;
  // Drawn as a motion item that never asks for frames (active() is false): it paints on whatever frame the map draws,
  // above the night shade (z 90) and under the city banners, so stations in cities stay visible at night. Hover and
  // click go through a static layer that draws nothing (hit + tooltip only).
  app.motion?.register?.({
    id: "now-marks", z: 96, active: () => false,
    draw(ctx, cam, _a, f) {
      const list = marks();
      if (!list.length) return;
      const vp = cam.view(), pad = 400 / cam.scale, Rpx = cam.scale * app.w.grid.R;
      ctx.save();
      ctx.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
      ctx.lineJoin = "round";
      for (const [l, pts] of list) {
        for (const p of pts) {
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
    visible: () => marks().length > 0,
    draw() {},
    hit(x, y, Rpx) {
      const tol = 14 / (Rpx / app.w.grid.R);
      let best = null, bd = tol;
      for (const [, pts] of marks()) for (const p of pts) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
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
      return `<b>${esc(t("Earthquake M {mag}", { mag: fixed(p.mag, 1) }))}</b>${depth}<br>${esc(quakePlace(p.place, lang === "vi"))}<br>`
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
      rows.push(`<div><b>${esc(what)}</b>${key} <span class="now-src">${esc(t("updated {time} · {source}", { time: fmt(d.generated), source: src }))}${l.stale ? ` · ${esc(t("outdated"))}` : ""}</span></div>`);
    }
    badge.querySelector(".now-rows").innerHTML = rows.join("");
    // the live switches (app/mapitems.js tier "live"), each one item as in the Map panel
    const items = (app.ui?.mapItems?.() || []).filter((x) => x.tier === "live");
    const on = items.filter((x) => x.on).length;
    sw.innerHTML = items.map((x) => `<button type="button" class="now-t" data-item="${esc(x.id)}" aria-pressed="${x.on}" title="${esc(x.title || "")}">`
      + `<span class="now-ic" aria-hidden="true">${esc(x.icon || "")}</span><span class="now-l">${esc(x.label)}</span><span class="now-sw-k" aria-hidden="true"></span></button>`).join("");
    // the chip: how many live feeds are on
    badge.querySelector(".cond-btn").innerHTML = `<span class="now-dot${on ? "" : " now-off"}" aria-hidden="true">●</span>`
      + `${esc(t("Right now"))} <b class="now-n" title="${esc(t("{n} live feeds on", { n: int(on) }))}">${int(on)}</b>`
      + `<span class="sr-only"> ${esc(t("{n} live feeds on", { n: int(on) }))}</span><span class="cond-caret" aria-hidden="true">▾</span>`;
  }

  // --- severe-event alert --------------------------------------------------------------------------------------------
  // storms.json and quakes.json (small) are read once shortly after start even with their switches off: while JMA
  // tracks a tropical cyclone, or after an earthquake of M ≥ SEVERE_MAG in the last SEVERE_H hours, a chip at the front
  // of the status row names it, with "Fly to it" (turns that feed on and frames the event, a storm with its forecast
  // track) and ✕ (hidden for those events for the rest of the session). Nothing severe, no file or offline: no chip.
  const alert = document.createElement("div");
  alert.className = "panel cond-chip now-alert";
  alert.hidden = true;
  alert.setAttribute("role", "status");
  (document.getElementById("conditions") || document.body).appendChild(alert);
  const DISMISS = "vnciv-storm-alert";
  const dismissed = () => { try { return sessionStorage.getItem(DISMISS) || ""; } catch { return ""; } };
  const eventKey = (list) => list.map((p) => p.id || p.name || `${p.time}|${p.mag}`).join(",");
  function renderAlert() {
    const storms = severe(L["now-storms"]), quakes = severe(L["now-quakes"]), list = [...storms, ...quakes];
    alert.hidden = !list.length || dismissed() === eventKey(list);
    if (alert.hidden) { alert.replaceChildren(); return; }
    const txt = [
      storms.length ? t("Active storm: {name}", { name: storms.map((p) => p.name || p.number || p.id).join(", ") }) : "",
      ...quakes.map((p) => t("Strong earthquake M {mag}: {place}", { mag: fixed(p.mag, 1), place: quakePlace(p.place, lang === "vi") })), // (USGS writes "73 km NNW of X": in Vietnamese "73 km phía bắc tây bắc X")
    ].filter(Boolean).join(" · ");
    alert.innerHTML = `<span class="na-txt"><span class="na-ic" aria-hidden="true">${storms.length ? "🌀" : "〰️"}</span>${esc(txt)}</span>`
      + `<button type="button" class="na-fly">${esc(t("Fly to it"))}</button>`
      + `<button type="button" class="na-x" aria-label="${esc(t("Dismiss"))}" title="${esc(t("Dismiss"))}">✕</button>`;
    alert.title = storms.length ? t("Tropical cyclones the Japan Meteorological Agency (RSMC Tokyo) is tracking now. Updated every 3 hours.")
      : t("Earthquakes of magnitude {mag} or more in the last {h} hours, from the USGS catalogue. Updated every 3 hours.", { mag: SEVERE_MAG, h: SEVERE_H });
    alert.querySelector(".na-fly").onclick = () => flyTo(list, storms.length ? "now-storms" : "now-quakes");
    alert.querySelector(".na-x").onclick = () => {
      try { sessionStorage.setItem(DISMISS, eventKey(list)); } catch { /* storage off: hidden until reload */ }
      alert.hidden = true;
      document.getElementById("map")?.focus({ preventScroll: true });
    };
  }
  function flyTo(list, id) {
    app.ui?.setMapToggle?.(id, true);
    const xs = [], ys = [];
    for (const p of list) for (const q of [p, ...p.track]) { xs.push(q.x); ys.push(q.y); }
    const pad = 6 * app.w.grid.R; // (room for the event's mark and name)
    app.fitBounds?.(Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad, { padTop: 110, padLeft: 60, padRight: 60, padBottom: 90 });
  }
  setTimeout(() => { load(L["now-storms"]); load(L["now-quakes"]); }, 1500); // after the first paint; the switches stay off
  renderBadge();

  const s = document.createElement("style");
  s.id = "now-style";
  s.textContent = `
.now-dot { color: #e0552b; font-size: 11px; }
.now-dot.now-off { color: var(--ink-dim); }
.now-sw { display: flex; flex-direction: column; gap: 2px; margin-bottom: 4px; }
.now-t { display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 2px 6px; border: 0; border-radius: 6px; background: none; color: var(--ink); font: inherit; cursor: pointer; text-align: left; }
.now-t:hover { background: rgba(201,164,92,.12); }
.now-t .now-ic { width: 18px; text-align: center; }
.now-t .now-l { flex: 1; }
.now-sw-k { width: 28px; height: 16px; border-radius: 8px; background: #3a4554; position: relative; flex: none; }
.now-sw-k::after { content: ""; position: absolute; left: 2px; top: 2px; width: 12px; height: 12px; border-radius: 50%; background: #c9cfd8; transition: left .12s; }
.now-t[aria-pressed="true"] .now-sw-k { background: #c9a45c; }
.now-t[aria-pressed="true"] .now-sw-k::after { left: 14px; background: #fff; }
#now-slot .at-badge { flex-basis: 100%; }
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
