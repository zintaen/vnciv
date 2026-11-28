// "Đi được bao xa / How far can I go" (phase F, depth): an estimated travel-time map. Pick a point and car or
// motorbike; the hexes reachable within 30 / 60 / 120 / 240 min are filled. Times: Dijkstra over the hex graph
// (iso.js) in a module worker, along infrastructure.json's roads (expressway / national road) and hex to hex elsewhere,
// at the legal maximum speeds of Circular 38/2024/TT-BGTVT read from travel.json (pipeline/build/ext_depth_travel.py).
// The "Thời gian đi / Travel time" tab of "Đo & phạm vi" (ext/explore/index.js: the head, the tabs, the right dock and
// the "More" menu item). Mode "travel" (owns map clicks; Esc leaves). Hash key: travel=x,y,mode.
import { t } from "../../i18n.js";
import { esc, int, compact } from "../../format.js";
import { travelTimes } from "./iso.js";

const MODES = ["car", "motorbike"];
// colour-blind-safe sequential (viridis stops), nearest band brightest
const COLORS = ["#fde725", "#5ec962", "#21918c", "#3b528b"];

export function install(app) {
  const w = app.w, grid = w.grid, raw = w.raw, cam = app.cam;
  const kmPerUnit = raw.km_per_unit || 0.2;
  const stepKm = grid.W * kmPerUnit;
  const hexKm2 = ((3 * Math.sqrt(3)) / 2) * (grid.R * kmPerUnit) ** 2;
  const st = { on: false, start: null, mode: "car", times: null, paths: null, busy: false, sig: "", stats: null };
  let cfg = null, infra = null, worker = null, seq = 0, opener = null;

  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  const panel = document.createElement("div");
  panel.className = "tv-panel";
  panel.hidden = true;
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", t("How far can I go"));
  document.body.appendChild(panel);
  // in the right dock (a bottom sheet on phones: the map's usable area ends above it and the 2-hour area is framed where
  // it can be seen); without ext/explore, a floating panel
  let dock = null;

  const fmtMin = (m) => (m >= 60 ? t("{h} h", { h: m / 60 }) : t("{m} min", { m }));
  function render() {
    const tab = panel.contains(document.activeElement) && document.activeElement.dataset.tab; // (keep focus on a tab across re-renders)
    draw();
    if (tab) panel.querySelector(`[data-tab="${tab}"]`)?.focus({ preventScroll: true });
  }
  function draw() {
    const sp = cfg?.speeds?.[st.mode];
    const bands = cfg?.bands || [];
    const rows = bands.map((b, k) => {
      const s = st.stats?.[k];
      return `<tr><th scope="row"><span class="tv-sw" style="background:${COLORS[k]}" aria-hidden="true"></span>${esc(t("within {t}", { t: fmtMin(b) }))}</th>
        <td>${s ? `${esc(int(s.km2))} km²` : "—"}</td><td>${s?.pop != null ? `≈ ${esc(compact(s.pop))} ${esc(t("people"))}` : ""}</td></tr>`;
    }).join("");
    const spRow = (k, label) => (sp ? `<li>${esc(t(label))}: <b>${sp[k] ? `${esc(int(sp[k]))} km/h` : esc(t("not allowed"))}</b></li>` : "");
    panel.innerHTML = `${app.explore?.toolHead ? app.explore.toolHead("travel") : `<div class="xp-head"><b>🚗 ${esc(t("How far can I go"))}</b>
        <button type="button" class="icon-btn tv-x" aria-label="${esc(t("Close"))}" title="${esc(t("Close (Esc)"))}">✕</button></div>`}
      <p class="tv-q"><b>${esc(t("How far can I go"))}</b> <span class="tv-est">${esc(t("Estimate"))}</span></p>
      <div class="tv-modes" role="group" aria-label="${esc(t("Travel by"))}">${MODES.map((m) => `<button type="button" class="tl-btn tv-mode" data-mode="${m}" aria-pressed="${st.mode === m}">${m === "car" ? "🚗" : "🛵"} ${esc(t(m === "car" ? "Car" : "Motorbike"))}</button>`).join("")}</div>
      <p class="tv-help" aria-live="polite">${esc(!cfg ? t("Loading…") : st.busy ? t("Calculating…") : st.start ? t("Click the map to move the starting point.") : t("Click the map to choose a starting point."))}</p>
      <div class="xp-row"><button type="button" class="tl-btn tv-centre">${esc(t("Start at map centre"))}</button></div>
      <table class="xp-tab tv-tab"><caption class="tv-cap">${esc(t("Reachable land of Vietnam"))}</caption><tbody>${rows}</tbody></table>
      <p class="xp-note"><b>${esc(t("Speeds used"))}</b></p><ul class="tv-sp">${spRow("expressway", "Expressway")}${spRow("national", "National road")}${spRow("local", "Elsewhere (hex to hex)")}</ul>
      <p class="xp-note">${esc(t("Legal maximum speeds of Circular 38/2024/TT-BGTVT (in force 1 January 2025): expressways Article 9 (120 km/h); national roads Table 2, two-way roads outside populated areas; elsewhere Table 1, two-way roads in populated areas. Motorbikes may not use expressways (Law 36/2024/QH15, Article 25.3)."))}
        ${cfg?.links ? `<a href="${esc(cfg.links.tt38_2024)}" target="_blank" rel="noopener">${esc(t("Circular 38/2024"))} ↗</a> · <a href="${esc(cfg.links.law36_2024)}" target="_blank" rel="noopener">${esc(t("Law 36/2024"))} ↗</a>` : ""}</p>
      <p class="xp-note">${esc(t("An optimistic estimate: the legal maximum all the way, no traffic, stops, ferries, towns or mountain bends, and straight hex-to-hex steps (about {k} km) off the main roads. Roads: OpenStreetMap expressways and national roads. Real trips take longer.", { k: stepKm.toFixed(1) }))}</p>`;
  }

  panel.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.classList.contains("tv-x")) return app.setMode(null);
    if (b.dataset.mode) { st.mode = b.dataset.mode; compute(); return refocus(`[data-mode="${st.mode}"]`); }
    if (b.classList.contains("tv-centre")) {
      const a = app.visibleArea?.() || { x0: 0, y0: 0, x1: cam.w, y1: cam.h };
      setStart(...cam.toWorld((a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2));
      refocus(".tv-centre");
    }
  });
  const refocus = (sel) => panel.querySelector(sel)?.focus({ preventScroll: true });

  async function ensure() {
    if (cfg && infra) return true;
    const [c, i] = await Promise.all([app.loadData("travel"), app.loadData("infrastructure")]);
    cfg = c; infra = i;
    return !!(cfg && infra);
  }

  // nearest Vietnamese land hex within 2 rings (a click on the coast's water still works)
  function landCell(x, y) {
    const c = grid.cellAt(x, y);
    if (c >= 0 && raw.owner[c] >= 0) return c;
    let best = -1, bd = Infinity;
    const g = grid.range(x - grid.W * 2.5, y - grid.H * 2.5, x + grid.W * 2.5, y + grid.H * 2.5);
    for (let r = g.r0; r <= g.r1; r++) for (let q = g.c0; q <= g.c1; q++) {
      const i = r * grid.cols + q, d = Math.hypot(grid.cx(i) - x, grid.cy(i) - y);
      if (raw.owner[i] >= 0 && d < bd && d < grid.W * 2.5) { bd = d; best = i; }
    }
    return best;
  }
  function setStart(x, y) {
    const c = landCell(x, y);
    if (c < 0) { app.ui.toast?.(t("Pick a point on Vietnam's land.")); return; }
    st.start = c;
    compute();
  }

  function run(args) {
    if (!worker && worker !== false) {
      try {
        worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
        worker.postMessage({ base: { grid: raw.grid, owner: raw.owner, roads: infra.roads } });
      } catch { worker = false; }
    }
    if (!worker) return new Promise((res) => setTimeout(() => res(travelTimes({ grid: raw.grid, owner: raw.owner, roads: infra.roads, ...args })), 0));
    const id = ++seq, w = worker;
    return new Promise((res, rej) => {
      // both listeners go when either fires (an "error" one left behind per run piled up on the worker)
      const off = () => { w.removeEventListener("message", on); w.removeEventListener("error", err); };
      const on = (e) => { if (e.data.id === id) { off(); res(e.data.T); } };
      const err = (e) => { off(); worker = false; rej(e); };
      w.addEventListener("message", on);
      w.addEventListener("error", err);
      w.postMessage({ id, ...args });
    });
  }

  async function compute() {
    if (!st.on) return;
    render();
    if (!(await ensure()) || st.start == null || !st.on) { render(); return; }
    const my = ++compute.n;
    st.busy = true; render();
    const args = { start: st.start, sp: cfg.speeds[st.mode], stepKm, maxMin: cfg.bands[cfg.bands.length - 1] };
    let T;
    try { T = await run(args); } catch { T = travelTimes({ grid: raw.grid, owner: raw.owner, roads: infra.roads, ...args }); }
    if (my !== compute.n || !st.on) return;
    st.times = T;
    buildPaths();
    if (st.fit) frame();
    st.busy = false;
    app.hash.update?.();
    render();
    app.requestDraw();
    population();
  }
  compute.n = 0;

  function buildPaths() {
    const bands = cfg.bands, T = st.times, C = grid.corners;
    const paths = bands.map(() => new Path2D()), stats = bands.map(() => ({ km2: 0, n: 0, pop: null }));
    for (let i = 0; i < T.length; i++) {
      const v = T[i];
      if (!(v <= bands[bands.length - 1])) continue;
      const k = bands.findIndex((b) => v <= b);
      const x = grid.cx(i), y = grid.cy(i), p = paths[k];
      p.moveTo(x + C[0][0], y + C[0][1]);
      for (let d = 1; d < 6; d++) p.lineTo(x + C[d][0], y + C[d][1]);
      p.closePath();
      if (raw.owner[i] >= 0) for (let j = k; j < bands.length; j++) stats[j].n++;
    }
    for (const s of stats) s.km2 = s.n * hexKm2;
    st.paths = paths;
    st.stats = stats;
    st.sig = `${st.start}:${st.mode}`;
  }
  // a shared link without a camera (no at=): frame the 2-hour area
  function frame() {
    st.fit = false;
    const T = st.times, lim = cfg.bands[2];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < T.length; i++) if (T[i] <= lim) { const x = grid.cx(i), y = grid.cy(i); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (!(x1 > x0)) return;
    const a = app.visibleArea?.() || { x0: 0, y0: 0, x1: cam.w, y1: cam.h };
    app.flyTo?.((x0 + x1) / 2, (y0 + y1) / 2, 0.85 * Math.min((a.x1 - a.x0) / (x1 - x0), (a.y1 - a.y0) / (y1 - y0)));
  }
  async function population() {
    const sig = st.sig;
    const dens = await (app.lensValues ? app.lensValues("density") : Promise.resolve(null)).catch(() => null);
    if (!dens || sig !== st.sig || !st.times) return;
    const bands = cfg.bands, T = st.times, pop = bands.map(() => 0);
    for (let i = 0; i < T.length; i++) {
      if (!(T[i] <= bands[bands.length - 1]) || raw.owner[i] < 0 || !(dens[i] > 0)) continue;
      const k = bands.findIndex((b) => T[i] <= b);
      for (let j = k; j < bands.length; j++) pop[j] += dens[i] * hexKm2;
    }
    st.stats.forEach((s, k) => { s.pop = Math.round(pop[k] / 1000) * 1000; });
    render();
  }

  app.registerStaticLayer({
    id: "travel", z: 52, snapshot: true,
    visible: () => st.on && !!st.paths,
    sig: () => st.sig,
    draw(ctx) {
      ctx.globalAlpha = 0.55;
      st.paths.forEach((p, k) => { ctx.fillStyle = COLORS[k]; ctx.fill(p); });
      ctx.globalAlpha = 1;
      const x = grid.cx(st.start), y = grid.cy(st.start);
      ctx.beginPath(); ctx.arc(x, y, grid.R * 0.55, 0, 7);
      ctx.fillStyle = "#ffffff"; ctx.fill();
      ctx.lineWidth = grid.R * 0.18; ctx.strokeStyle = "#101923"; ctx.stroke();
    },
  });

  app.registerMode("travel", {
    enter() {
      st.on = true;
      if (!panel.contains(document.activeElement) && !document.activeElement?.closest?.(".xp-dock")) opener = document.activeElement; // (not a tab of the tool)
      dock ||= app.explore?.dock?.(panel, t("Measure & range")) || null;
      if (dock) dock.enter(); else if (!panel.isConnected) document.body.appendChild(panel);
      panel.hidden = false;
      document.body.classList.add("xp-tool-on");
      compute();
      if (!document.activeElement?.closest?.(".xp-dock")) panel.querySelector(".tv-mode[aria-pressed=true]")?.focus({ preventScroll: true });
    },
    exit() {
      st.on = false;
      const had = panel.contains(document.activeElement);
      if (dock) dock.exit(); else panel.hidden = true;
      document.body.classList.remove("xp-tool-on");
      app.hash.update?.();
      app.requestDraw();
      if (had) queueMicrotask(() => { // (not when another tab of the tool opens next)
        if (!["measure", "radius", "travel"].includes(app.mode)) (opener?.isConnected && opener !== document.body && opener.getClientRects().length ? opener : document.getElementById("btn-more"))?.focus?.({ preventScroll: true });
      });
    },
  });
  app.on("mapclick", (ev) => {
    if (!st.on) return false;
    setStart(...cam.toWorld(ev.x, ev.y));
    return true;
  });
  app.hash.register("travel", {
    get: () => (st.on && st.start != null ? `${Math.round(grid.cx(st.start))},${Math.round(grid.cy(st.start))},${st.mode}` : st.on ? "1" : null),
    set: (v) => {
      if (!v) { if (st.on) app.setMode(null); return; }
      const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,(car|motorbike))?$/.exec(v);
      if (m) { st.mode = m[3] || "car"; const c = landCell(+m[1], +m[2]); st.start = c >= 0 ? c : null; st.fit = !/[#&]at=/.test(location.hash); }
      if (!st.on) app.setMode("travel"); else compute();
    },
  });
  app.travel = { get state() { return st; }, open: (x, y, mode) => { if (mode) st.mode = mode; if (!st.on) app.setMode("travel"); if (x != null) setStart(x, y); } };
}

const CSS = `
.tv-panel { position: fixed; right: 10px; top: calc(var(--topbar-h, 40px) + 10px); z-index: 21; width: min(340px, calc(100vw - 20px)); padding: 8px 12px 10px; font-size: 12.5px; color: var(--ink); box-sizing: border-box; max-height: calc(100vh - var(--topbar-h, 40px) - 110px); overflow: auto; } /* (without ext/explore; in its dock: static) */
.tv-q { margin: 0 0 2px; color: var(--gold-bright); font: 600 14px var(--serif); }
.tv-panel[hidden] { display: none; }
.tv-panel .xp-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; font: 600 14px var(--serif); color: var(--gold-bright); }
.tv-est { font: 600 10.5px var(--sans); color: #101923; background: #ecd08e; border-radius: 3px; padding: 1px 5px; margin-left: 4px; text-transform: uppercase; letter-spacing: .04em; }
.tv-modes { display: flex; gap: 5px; margin: 6px 0 4px; }
.tv-panel .tl-btn { background: none; border: 1px solid var(--line); border-radius: 4px; color: var(--gold-bright); cursor: pointer; min-height: 30px; padding: 0 10px; font: inherit; }
.tv-panel .tl-btn:hover, .tv-panel .tl-btn:focus-visible { background: rgba(201,164,92,.15); }
.tv-panel .tl-btn[aria-pressed=true] { background: rgba(201,164,92,.28); border-color: var(--gold-bright); }
.tv-help { margin: 4px 0 6px; color: var(--ink-dim); }
.tv-cap { text-align: left; color: var(--ink-dim); font-size: 11px; padding-top: 6px; }
.tv-tab th { font-weight: normal; text-align: left; padding: 1px 6px 1px 0; white-space: nowrap; }
.tv-tab td { text-align: right; padding: 1px 0 1px 6px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.tv-sw { display: inline-block; width: 11px; height: 11px; border-radius: 2px; margin-right: 6px; vertical-align: -1px; border: 1px solid rgba(0,0,0,.4); }
.tv-sp { margin: 2px 0 4px; padding-left: 18px; }
.tv-panel .xp-note { margin: 6px 0 0; color: var(--ink-dim); font-size: 10.5px; line-height: 1.4; }
.tv-panel .xp-note a { color: var(--gold-bright); }
.tv-panel .xp-row { display: flex; flex-wrap: wrap; gap: 5px; }`;
