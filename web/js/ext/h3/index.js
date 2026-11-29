// "Lưới chi tiết / Detailed grid" (phase I-3): H3 hexagons at resolutions 6–9 over the 5 km board, filled from
// WorldPop 2025 (100 m), GHSL 2020 (100 m) and OpenStreetMap (27 Nov 2026), read tile by tile from one PMTiles
// archive (pipeline/build/h3grid.py; data/stats/h3/manifest.json = web/data/h3.json). Off by default: nothing is loaded
// until the switch is on, and no tile before the coarsest level fits the screen (at most budget.max_cells cells in
// view). The finest level that fits is drawn into the cached map (z 45: over the terrain art, under rivers, borders and cities), a level change fades the
// old one out (app.motion, 350 ms), a missing tile shows its coarser parent meanwhile. Hover: a tooltip; tap (touch):
// the same as a small card (app.layout "h3-card"). Theme ("Mật độ chi tiết"): a radio row; hash keys layers=h3, h3t.
// Archive: tiles.atlasvn.online (Cloudflare R2); on localhost the local build (web/dev/h3/), `?h3=r2|dev` overrides.
import { shoreRegions } from "../../render/art/water.js";
import { t } from "../../i18n.js";
import { esc, int, fixed, pct } from "../../format.js";
import { h3Index } from "./decode.js";

const THEMES = [ // ids, labels as in h3grid.py THEMES (breaks and ramps come from the manifest)
  ["density", "Population density"], ["built", "Built-up share"], ["buildings", "Buildings"],
  ["roads", "Road density"], ["services", "Schools, health and markets"],
];
const KINDS = { school: "Schools", health: "Health facilities", market: "Markets", port: "Ports", factory: "Factories",
  power: "Power plants", wind: "Wind turbines", solar: "Solar plants", salt: "Salt fields", aqua: "Aquaculture areas" };
const ALPHA = 0.82, FADE_MS = 350, MAX_TILES = 160, CONCURRENT = 6, DEEP_SCALE = 14; // css px per map unit

export function install(app) {
  const st = { on: false, theme: "density", man: null, lv: null, drawnRes: null, ver: 0, fade: null, card: null, maxScale: null };
  const tiles = new Map(); // "z/x/y" → {state: "loading" | "ok" | "none" | "err", tile, at, used}
  const queue = [];
  let worker = null, url = null, loading = 0, seq = 0, bumpT = 0;
  const pending = new Map();

  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  // --- data -------------------------------------------------------------------------------------------------------
  const theme = () => st.man?.themes.find((x) => x.id === st.theme) || st.man?.themes[0];
  const scaleOf = Object.create(null);
  const attrIndex = Object.create(null);
  function ensureManifest() {
    if (st.man) return Promise.resolve(st.man);
    return app.loadData("h3").then((m) => {
      if (!m || !Array.isArray(m.levels)) return null;
      st.man = m;
      m.attrs.forEach((a, k) => { scaleOf[a.id] = a.scale; attrIndex[a.id] = k; });
      const q = new URLSearchParams(location.search).get("h3");
      const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
      url = q === "r2" || (!local && q !== "dev") ? m.archive.url : new URL(m.archive.dev_url, document.baseURI).href;
      legendRender();
      redraw();
      return m;
    });
  }
  const val = (tl, i, id) => tl.attrs[attrIndex[id] * tl.n + i] / scaleOf[id];
  function themeValue(tl, i, th) {
    let v = 0;
    for (const a of th.attrs) v += val(tl, i, a);
    v /= tl.area[i];
    return th.id === "built" ? (v / 1e6) * 100 : th.id === "roads" ? v / 1000 : v;
  }
  function pickLevel() {
    const m = st.man, cam = app.cam;
    if (!m || !(cam.scale > 0)) return null;
    const max = (app.isMobile?.() && m.budget.max_cells_phone) || m.budget.max_cells;
    let best = null;
    for (const lv of m.levels) if ((cam.w * cam.h) / (lv.avg_cell_km2 * 25 * cam.scale ** 2) <= max) best = lv;
    return best;
  }

  // --- tiles ------------------------------------------------------------------------------------------------------
  function startWorker() {
    if (worker || worker === false) return worker;
    try {
      worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
      worker.postMessage({ url });
      worker.onmessage = (e) => { const done = pending.get(e.data.id); pending.delete(e.data.id); done?.(e.data); };
      // the worker did not start (offline when worker.js was asked for): its tiles fail (asked again after 10 s, as
      // any failed tile) and the next ask starts a new one; otherwise they stayed "loading" for good
      worker.onerror = () => {
        worker = null;
        const fail = [...pending.values()];
        pending.clear();
        for (const done of fail) done({ tile: null, error: "the tile worker did not start" });
      };
    } catch { worker = false; }
    return worker;
  }
  function request(z, x, y) {
    const key = `${z}/${x}/${y}`, e = tiles.get(key);
    if (e && (e.state !== "err" || performance.now() - e.at < 10000)) { if (e) e.used = ++seq; return e; }
    const ne = { state: "loading", tile: null, at: performance.now(), used: ++seq };
    tiles.set(key, ne);
    queue.push([z, x, y, key]);
    pump();
    return ne;
  }
  function pump() {
    const w = startWorker();
    if (!w) return;
    while (loading < CONCURRENT && queue.length) {
      const [z, x, y, key] = queue.shift();
      const id = ++seq;
      loading++;
      pending.set(id, (d) => {
        loading--;
        const e = tiles.get(key);
        if (e) { e.at = performance.now(); e.state = d.tile ? "ok" : d.error ? "err" : "none"; e.tile = d.tile || null; }
        if (d.error) { console.info(`detailed grid: tile ${key} not loaded (${d.error})`); setTimeout(bump, 10100); } // (then a redraw asks again)
        evict();
        bump();
        pump();
      });
      w.postMessage({ id, z, x, y, world: st.man.tiling.world });
    }
  }
  function evict() {
    if (tiles.size <= MAX_TILES) return;
    const old = [...tiles].filter(([, e]) => e.state !== "loading").sort((a, b) => a[1].used - b[1].used);
    for (const [k] of old.slice(0, tiles.size - MAX_TILES)) tiles.delete(k);
  }
  function bump() { // tiles arriving together re-render the cached map once
    clearTimeout(bumpT);
    bumpT = setTimeout(() => { st.ver++; app.requestDraw(); }, 60);
  }
  const tileRange = (lv, x0, y0, x1, y1) => {
    const s = st.man.tiling.world / 2 ** lv.z, n = 2 ** lv.z, c = (v) => Math.max(0, Math.min(n - 1, Math.floor(v / s)));
    return { s, tx0: c(x0), ty0: c(y0), tx1: c(x1), ty1: c(y1) };
  };

  // --- drawing ----------------------------------------------------------------------------------------------------
  // A smooth heatmap, not hexagons (phase K: no hex look on the 2D map): each tile's cells are painted once per theme
  // into a small raster (HEAT_PX pixels per cell spacing), softened, and drawn scaled up with bilinear smoothing.
  // The cells stay for the tooltip and the card (hit-testing).
  const HEAT_PX = 2.5;
  function heat(tl, th) {
    tl.h ??= Object.create(null);
    if (tl.h[th.id] !== undefined) return tl.h[th.id];
    const s = st.man.tiling.world / 2 ** tl.z, x0 = tl.x * s, y0 = tl.y * s, v = tl.verts;
    let a = 0;
    for (let i = 0; i < tl.n; i++) a += tl.area[i];
    const cell = Math.sqrt((a / Math.max(1, tl.n)) * 25); // map units between cell centres (about)
    const N = Math.max(16, Math.min(1024, Math.ceil((s / cell) * HEAT_PX)));
    const c = document.createElement("canvas");
    c.width = c.height = N;
    const g = c.getContext("2d");
    g.setTransform(N / s, 0, 0, N / s, -x0 * N / s, -y0 * N / s);
    const byStep = [[], [], [], [], [], []];
    for (let i = 0; i < tl.n; i++) {
      const val = themeValue(tl, i, th);
      if (!(val > 0)) continue;
      let b = 0;
      while (b < 5 && val >= th.breaks[b]) b++;
      byStep[b].push(i);
    }
    for (let b = 0; b < 6; b++) {
      if (!byStep[b].length) continue;
      g.fillStyle = th.ramp[b];
      g.beginPath();
      for (const i of byStep[b]) {
        const o = 12 * i;
        g.moveTo(v[o], v[o + 1]);
        for (let j = 2; j < 12; j += 2) g.lineTo(v[o + j], v[o + j + 1]);
        g.closePath();
      }
      g.fill();
    }
    // Cells whose centre is in the next tile leave a zigzag of clear pixels along the edge: grow the painted area by
    // two pixels under itself (the shore clip trims it at the coast).
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "destination-over";
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) g.drawImage(c, dx, dy);
    g.globalCompositeOperation = "source-over";
    let out = c, pad = 0;
    if ("filter" in g) { // soften the cell steps (where canvas filters exist; elsewhere the scaling alone smooths)
      // The tile's edge pixels are stretched P px outward first, so the blur does not fade to clear at the tile's
      // border (a seam between neighbouring tiles).
      const P = 4, e = document.createElement("canvas");
      e.width = e.height = N + 2 * P;
      const ge = e.getContext("2d");
      ge.drawImage(c, P, P);
      ge.drawImage(c, 0, 0, 1, N, 0, P, P, N);
      ge.drawImage(c, N - 1, 0, 1, N, N + P, P, P, N);
      ge.drawImage(c, 0, 0, N, 1, P, 0, N, P);
      ge.drawImage(c, 0, N - 1, N, 1, P, N + P, N, P);
      // one extended pixel kept round the result: the scaled-up draw samples it instead of clear at the tile's edge
      const c2 = document.createElement("canvas");
      c2.width = c2.height = N + 2;
      const g2 = c2.getContext("2d");
      g2.filter = `blur(${(HEAT_PX * 0.45).toFixed(2)}px)`;
      g2.drawImage(e, 1 - P, 1 - P);
      out = c2; pad = 1;
    }
    return (tl.h[th.id] = { img: out, pad, N, x0, y0, s });
  }
  function drawTile(ctx, tl, th, edges, box) {
    const H = heat(tl, th);
    if (H.x0 > box[2] || H.y0 > box[3] || H.x0 + H.s < box[0] || H.y0 + H.s < box[1]) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(H.img, H.pad, H.pad, H.N, H.N, H.x0, H.y0, H.s, H.s);
  }
  function visibleTiles(lv, vp) {
    const r = tileRange(lv, vp.x0, vp.y0, vp.x1, vp.y1), out = [];
    for (let ty = r.ty0; ty <= r.ty1; ty++) for (let tx = r.tx0; tx <= r.tx1; tx++) out.push([lv.z, tx, ty, r.s]);
    return out;
  }
  function draw(ctx, vp, w, o) {
    const lv = pickLevel(), th = theme();
    st.lv = lv;
    if (!lv || !th) return;
    if (st.drawnRes != null && st.drawnRes !== lv.res && !o.snapshot) startFade(st.drawnRes, vp, th);
    if (!o.snapshot) st.drawnRes = lv.res;
    const box = [vp.x0, vp.y0, vp.x1, vp.y1];
    ctx.save();
    ctx.clip(shoreRegions(w).land, "evenodd"); // the heatmap's soft edge stays on the map's land
    ctx.globalAlpha = ALPHA;
    const edges = false; // (no cell outlines: a smooth heatmap)
    for (const [z, x, y, s] of visibleTiles(lv, vp)) {
      const e = o.snapshot ? tiles.get(`${z}/${x}/${y}`) : request(z, x, y);
      if (e?.state === "ok") { drawTile(ctx, e.tile, th, edges, box); continue; }
      // meanwhile: the nearest coarser level already loaded, clipped to this tile
      for (let zz = z - 1; zz >= st.man.levels[0].z; zz--) {
        const p = tiles.get(`${zz}/${x >> (z - zz)}/${y >> (z - zz)}`);
        if (p?.state !== "ok") continue;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x * s, y * s, s, s);
        ctx.clip();
        drawTile(ctx, p.tile, th, false, [Math.max(box[0], x * s), Math.max(box[1], y * s), Math.min(box[2], (x + 1) * s), Math.min(box[3], (y + 1) * s)]);
        ctx.restore();
        break;
      }
    }
    ctx.restore();
    legendRender();
  }

  function startFade(res, vp, th) {
    if (!app.motion.enabled) return;
    const old = st.man.levels.find((l) => l.res === res);
    const list = visibleTiles(old, vp).map(([z, x, y]) => tiles.get(`${z}/${x}/${y}`)).filter((e) => e?.state === "ok").map((e) => e.tile);
    if (list.length) { st.fade = { list, th, t0: performance.now(), box: [vp.x0, vp.y0, vp.x1, vp.y1] }; app.requestDraw(); }
  }
  app.motion.register({
    id: "h3-fade", z: 20, ambient: false,
    active: () => !!st.fade,
    draw(ctx, cam, a, f) {
      const fd = st.fade;
      if (!fd) return;
      const p = (performance.now() - fd.t0) / FADE_MS;
      if (p >= 1 || f.still || !st.on) { st.fade = null; return; }
      ctx.save();
      ctx.globalAlpha = ALPHA * (1 - p);
      const v = cam.view?.(), box = v ? [v.x0, v.y0, v.x1, v.y1] : fd.box;
      for (const tl of fd.list) drawTile(ctx, tl, fd.th, false, box);
      ctx.restore();
    },
  });

  // --- hit, tooltip, card -----------------------------------------------------------------------------------------
  function hit(x, y) {
    const lv = st.lv;
    if (!lv || !st.man) return null;
    const r = tileRange(lv, x, y, x, y);
    let best = null, bd = Infinity;
    for (let ty = r.ty0 - 1; ty <= r.ty0 + 1; ty++) {
      for (let tx = r.tx0 - 1; tx <= r.tx0 + 1; tx++) {
        const e = tiles.get(`${lv.z}/${tx}/${ty}`);
        if (e?.state !== "ok") continue;
        const tl = e.tile;
        for (let i = 0; i < tl.n; i++) {
          const d = (tl.xy[2 * i] - x) ** 2 + (tl.xy[2 * i + 1] - y) ** 2;
          if (d < bd) { bd = d; best = { tl, i }; }
        }
      }
    }
    // inside the hexagon: nearer than its circumradius (its centre is the nearest one, as cells tile the plane)
    return best && bd <= best.tl.area[best.i] * 25 * 0.77 ? best : null;
  }
  const num = (v) => (v >= 100 ? int(v) : fixed(v, v >= 10 ? 0 : v >= 1 ? 1 : 2));
  function cellHtml(it) {
    const { tl, i } = it, a = tl.area[i], y = st.man.years;
    const pop = val(tl, i, "pop"), built = val(tl, i, "built"), bldg = val(tl, i, "bldg"), road = val(tl, i, "road");
    const msb = attrIndex.msb != null ? val(tl, i, "msb") : null;
    const rows = [
      [t("Population ({year})", { year: y.pop }), `${int(pop)} · ${num(pop / a)} ${t("people/km²")}`],
      [t("Built-up ({year})", { year: y.built }), pct(built / (a * 1e6))],
      ...(msb != null ? [[t("Building footprints (Microsoft)"), int(msb)]] : []),
      [t("Buildings mapped"), int(bldg)],
      [t("Roads mapped"), `${fixed(road / 1000, road >= 10000 ? 0 : 1)} km`],
    ];
    const places = Object.keys(KINDS).map((k) => [k, val(tl, i, k)]).filter(([, v]) => v > 0)
      .map(([k, v]) => `${esc(t(KINDS[k]))} ${int(v)}`).join(" · ");
    return `<div class="h3-h"><b>${esc(t("Detailed grid"))}</b> <span>${esc(t("H3 level {res}", { res: tl.res }))} · ${fixed(a, a >= 10 ? 0 : 2)} km²</span></div>`
      + `<table class="h3-t">${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>`
      + (places ? `<div class="h3-p">${places}</div>` : "")
      + `<div class="h3-s">${esc(t("WorldPop {a} · GHSL {b} · Microsoft building footprints · © OpenStreetMap contributors ({c}); what is mapped or detected, not an official count", { a: y.pop, b: y.built, c: y.osm }))} · H3 ${esc(h3Index(tl, i))}</div>`;
  }

  const card = document.createElement("div");
  card.className = "panel h3-card";
  card.hidden = true;
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", t("Detailed grid"));
  card.innerHTML = `<button type="button" class="h3-x" aria-label="${esc(t("Close"))}">✕</button><div class="h3-body"></div>`;
  document.body.appendChild(card);
  const closeCard = () => { card.hidden = true; st.card = null; };
  card.querySelector(".h3-x").addEventListener("click", closeCard);
  app.ui.esc?.register({ id: "h3-card", isOpen: () => !card.hidden, close: closeCard, el: card });
  app.layout?.add({ id: "h3-card", el: card, slot: "tr", order: 6, kind: "user", minW: 220, close: closeCard });

  app.registerStaticLayer({
    id: "h3", z: 45, snapshot: true,
    visible: () => st.on && !!st.man,
    sig: () => `${st.theme}:${pickLevel()?.res ?? "-"}:${st.ver}`,
    draw,
    hit: (x, y) => (st.on ? hit(x, y) : null),
    tooltip: (it) => cellHtml(it),
    click(it, ev) { // touch has no hover: the same as a card (a mouse keeps its clicks for the provinces)
      if (ev?.pointerType === "mouse") return false;
      card.querySelector(".h3-body").innerHTML = cellHtml(it);
      card.hidden = false;
      return true;
    },
  });

  // --- legend -----------------------------------------------------------------------------------------------------
  const legend = document.createElement("div");
  legend.className = "panel h3-legend";
  legend.hidden = true;
  legend.setAttribute("role", "status");
  document.body.appendChild(legend);
  app.layout?.add({ id: "h3-legend", el: legend, slot: "tr", order: 5, kind: "ambient", priority: 3, minW: 200 });
  let legendSig = "";
  function legendRender() {
    const th = theme(), lv = st.on ? pickLevel() : null;
    const sig = `${st.on}:${th?.id}:${lv?.res}`;
    if (sig === legendSig) return;
    legendSig = sig;
    legend.hidden = !st.on || !th;
    if (legend.hidden) return;
    const fmt = (v) => num(v);
    const sw = th.ramp.map((c, k) => `<span class="h3-sw"><i style="background:${esc(c)}"></i>${k ? esc(fmt(th.breaks[k - 1])) : ""}</span>`).join("");
    legend.innerHTML = `<div class="h3-h"><b>${esc(t("Detailed density"))}</b> <span>${esc(t(th.label))}</span></div>`
      + `<div class="h3-ramp">${sw}</div><div class="h3-u">${esc(t(th.unit))}</div>`
      + `<div class="h3-s">${lv ? esc(t("H3 level {res}, about {a} km² per cell", { res: lv.res, a: fixed(lv.avg_cell_km2, lv.avg_cell_km2 >= 1 ? 0 : 2) }))
        : esc(t("Zoom in to see the grid"))}</div>`;
  }
  app.on?.("camera", () => { if (st.on) legendRender(); if (!st.on) card.hidden = true; });

  // --- switches ---------------------------------------------------------------------------------------------------
  function redraw() { legendSig = ""; legendRender(); app.requestDraw(); }
  app.ui.addMapToggle({
    id: "h3", group: "h3", groupLabel: t("Detailed grid"), icon: "pop", default: false, label: t("Detailed grid"),
    nature: "modelled", natureNote: "Population is WorldPop's model estimate; built-up area, buildings, roads and places are mapped",
    title: t("Small H3 hexagons that appear as you zoom in: population (WorldPop 2025), built-up area (GHSL 2020), buildings (Microsoft, OpenStreetMap), roads and places (OpenStreetMap)"),
    get: () => st.on,
    set(v) {
      st.on = !!v;
      // the finest level (res 9, ~0.1 km²) needs about twice the board's closest zoom to fit max_cells on a desktop
      const cam = app.cam;
      if (st.on && st.maxScale == null) { st.maxScale = cam.maxScale; cam.maxScale = Math.max(cam.maxScale, DEEP_SCALE); }
      if (!st.on && st.maxScale != null) {
        cam.maxScale = st.maxScale;
        // a flight under way (a search pick) aimed past the board's zoom: it lands at the board's closest instead
        if (cam.flight?.s1 > st.maxScale) cam.flyTo(cam.flight.x1, cam.flight.y1, st.maxScale, 700);
        else if (cam.scale > st.maxScale) app.flyTo(cam.x, cam.y, st.maxScale, 300);
        st.maxScale = null;
      }
      if (!st.on) { closeCard(); st.fade = null; }
      if (st.on) ensureManifest();
      redraw();
    },
  });
  app.ui.addMapToggle({
    id: "h3-theme", group: "h3", groupLabel: t("Detailed grid"), icon: "l-developed", label: t("Detailed density"),
    title: t("What colours the detailed grid"),
    options: THEMES.map(([value, label]) => ({ value, label: t(label) })),
    get: () => st.theme,
    set(v) { if (THEMES.some(([id]) => id === v)) { st.theme = v; closeCard(); redraw(); app.hash.update?.(); } },
  });
  app.hash.register("h3t", {
    get: () => (st.on && st.theme !== THEMES[0][0] ? st.theme : null),
    set(v) { // no h3t in a link with the grid on = the default theme (Back from a picked one)
      const nv = THEMES.some(([id]) => id === v) ? v : v == null && !st.on ? st.theme : THEMES[0][0];
      if (nv !== st.theme) { st.theme = nv; closeCard(); redraw(); }
    },
  });
  app.h3 = { st, tiles, pickLevel, hit }; // debugging and tests
}

const CSS = `
.h3-legend, .h3-card { position: fixed; z-index: 30; font-size: 12px; line-height: 1.35; padding: 8px 10px; max-width: 280px; }
.h3-legend { top: 120px; right: 12px; pointer-events: none; }
.h3-card { top: 120px; right: 12px; padding-right: 30px; }
.h3-h span { opacity: .75; }
.h3-ramp { display: flex; gap: 2px; margin: 6px 0 2px; }
.h3-sw { flex: 1; display: flex; flex-direction: column; font-size: 10px; min-width: 30px; }
.h3-sw i { height: 9px; border-radius: 2px; margin-bottom: 2px; }
.h3-u, .h3-s { font-size: 11px; opacity: .75; }
.h3-s { margin-top: 4px; }
.h3-t { border-collapse: collapse; margin-top: 4px; }
.h3-t th { text-align: left; font-weight: 400; opacity: .8; padding: 1px 10px 1px 0; }
.h3-t td { text-align: right; font-variant-numeric: tabular-nums; }
.h3-p { margin-top: 4px; }
.h3-x { position: absolute; top: 4px; right: 4px; width: 26px; height: 26px; border: 0; background: none; color: inherit; cursor: pointer; font-size: 14px; }
`;
