// The 2.5D entity layer (owner decision 2026-11-30): the map's entities are the role-play's own 3D models instead of
// flat stickers, at the stickers' own on-screen size (map symbols; life size only in the A1 street view). Every layer
// keeps placing its figures as before (ext/people, street, flows, hexlife, regions, the N1–N4 layers, the shared
// traffic of ext/world); their sticker calls come here first (hook.js viaModel): a kind with a model (models.js) is
// queued into this frame's one 3D pass and the sticker is left out; a kind without one keeps its sticker. Over the 65
// role-play squares the shared sim's vehicles and the scene's modelled landmarks join the same pass.
// One fixed plan-oblique orthographic camera lays the ground exactly on the map (proj.js); light by the sun of the hour
// at the view, shadows on the map, lit landmarks and head/tail lamps at night. Drawn by the motion item `twofive`
// (z 95, belowLabels: under the map's labels) after every layer has queued (`twofive-begin`, z −1000, opens the frame).
// three.js and the models load the first time a figure with a model is asked for; meanwhile, and on a device without
// WebGL 2, a software renderer or one too slow for it (and with ?twofive=0), the figures are drawn from sprites baked
// from the same models (tools/twofive_bake.py), else their old stickers.
import { createStep } from "./step.js";
import { touchOnly } from "../../core/touch.js";
import { sunState, elevationAt, nightness, mapToLonLat } from "../daynight/sun.js";
import { azimuthAt, unitsPerM, localOf, OBLIQUE } from "./proj.js";
import { VEH } from "../street/mix.js";
import { lookOf } from "../street/fleet.js";
import { modelFor, metresPerUnit, yawOf, BOOST, cueOf, figScale, syncPersonScales } from "./models.js";
import { goesDown, setModelDraw, setAside, setOut, setFit, CARRIER } from "./hook.js";
import { archetypesOf, buildingHeight, loadDomain } from "../../core/entities.js";
import { symbolPxPerM, worldLaw, carrierFit, trueScale, FIGURE_MAX_PX, uprightFit, UPRIGHT_MAX_M, TRUE_MIN_PX, buildingPx } from "../../core/scale.js";

const LANE_M = 3.5; // m: a lane's width (a vehicle's own size: street/mix.js VEH lenM, wM, the catalog's)
const SLOW_MS = 8, SLOW_N = 40, IDLE_FREE_MS = 30000, LAMP_MIN_PX = 0.8;
const TAU = 2 * Math.PI;

/** Starts the layer (ext/twofive/index.js loads this module the first time the map asks for a model). */
export function start(app) {
  const M = app.motion, S = app.streets;
  if (!M || app.twofive) return; // (ext/atlas25d may start it first)
  for (const d of ["building", "structure", "person"]) loadDomain(d).then((ok) => { if (ok) { if (d === "person") syncPersonScales(); app.requestDraw?.(); } }); // (their true heights: buildingHeight, personLodK, below)
  const force = new URLSearchParams(location.search).get("twofive"); // "0" stickers / baked sprites, "1" models even on a weak device
  let L = null, loading = null, why = force === "0" ? "off" : "", ready = null, usedAt = 0, freeTimer = 0;
  const times = [];
  const stats = { mode: "off", why: "", drawn: 0, queued: 0, baked: 0, ms: 0, blitMs: 0, calls: 0, tris: 0, lamps: 0, sites: 0, declined: 0 };
  const cap = M.frameCap?.(1000 / 30);
  let shown = 0;
  const lamps = []; // [x, y (map units), dx, dy (unit heading), half length, car?] of the shared-sim vehicles drawn

  function weak() {
    if (force === "1") return "";
    try {
      const g = document.createElement("canvas").getContext("webgl2");
      if (!g) return "no WebGL 2";
      const r = g.getParameter(g.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? g.RENDERER) || "";
      g.getExtension("WEBGL_lose_context")?.loseContext();
      return /swiftshader|llvmpipe|software|basic render/i.test(r) ? "software renderer" : "";
    } catch { return "no WebGL 2"; }
  }
  function ensure() {
    if (L || loading || why) return;
    why = weak();
    if (why) return;
    loading = import("./layer.js").then((m) => {
      try { L = m.createLayer({ shadows: true, strong: !!step }); // (strong: the street is built in it too)
      } catch (e) { why = "WebGL failed"; console.info("twofive: sprites,", e.message); }
      const mine = L;
      L?.canvas.addEventListener("webglcontextlost", () => { if (L !== mine) return; /* (a released layer's own loss comes late: the next one stays) */ L = null; loading = null; ready = null; street?.close(false); app.requestDraw?.(); }); // (asked again next frame; the 3D street in it was a black picture: back to the map)
      L?.ready.then(() => app.requestDraw?.());
      app.requestDraw?.();
    }).catch((e) => { loading = null; console.warn("twofive: layer did not load", e); });
  }
  const holds = new Set(); // (ext/atlas25d draws the 2.5D world with this renderer: kept while it does)
  function release() { if (street || opening || holds.size) return; L?.dispose(); L = null; loading = null; ready = null; frame.on = false; }
  const scheduleFree = () => { clearTimeout(freeTimer); freeTimer = setTimeout(() => { if (performance.now() - usedAt >= IDLE_FREE_MS) release(); }, IDLE_FREE_MS + 50); };

  // the sprites baked from the same models (assets/twofive/sprites.json + .webp): the weak devices' figures, and every
  // device's while the models load
  let atlas = null, atlasLoad = null, spriteGen = 0;
  function needAtlas() {
    const gen = spriteGen;
    atlasLoad ??= fetch(new URL("assets/twofive/sprites.json", document.baseURI)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then((index) => {
      const img = new Image();
      img.decoding = "async";
      img.src = new URL(`assets/twofive/${index.files?.[0] ?? index.file}`, document.baseURI).href;
      // (copied once into a canvas: drawing from the <img> makes the map canvas convert the whole atlas each frame,
      // street/atlas.js's finding: 5–12 ms on a 4×-throttled phone)
      return img.decode().then(() => {
        if (gen !== spriteGen) return;
        const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; c.dataset.composite = "1";
        const g = c.getContext("2d");
        if (g) g.drawImage(img, 0, 0);
        atlas = { index, img: g ? c : img }; siteCache.clear(); app.requestDraw?.();
      });
    }).catch((e) => { if (gen === spriteGen) console.warn("twofive: no baked sprites", e); });
    return atlas;
  }
  /** One baked cell drawn with its model origin at (x, y) of ctx's current space, u ctx units per sprite px. */
  const MAX_UP = 1.8; // css px per baked cell px
  // (while the camera moves, nearest-pixel: a weak phone's software canvas spends most of a pinch frame filtering the
  // law-sized figures; filtered again once it settles)
  // At night the baked figures are drawn from a dimmed copy of their sheet, as the models light themselves (layer.js: a
  // bluish key at NIGHT_SPRITE of the day's): the day-lit sheet over the map's night shade read as bright white ghosts
  // (loop 2D, sprites mode at 21:30). One copy a sheet, made the first night it is used.
  const NIGHT_SPRITE = [150, 160, 195], nightCopy = new WeakMap(), nightCanvases = new Set();
  const nightOf = (img) => {
    let c = nightCopy.get(img);
    if (!c) {
      c = document.createElement("canvas"); c.width = img.width; c.height = img.height; c.dataset.composite = "1";
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      g.globalCompositeOperation = "multiply"; g.fillStyle = `rgb(${NIGHT_SPRITE})`; g.fillRect(0, 0, c.width, c.height);
      g.globalCompositeOperation = "destination-in"; g.drawImage(img, 0, 0); // (its own alpha back)
      nightCopy.set(img, c);
      nightCanvases.add(c);
    }
    return c;
  };
  const stamp = (ctx, c, x, y, u, img = atlas.img) => {
    if (frame.moving) ctx.imageSmoothingEnabled = false;
    if (frame.night > 0.5) img = nightOf(img);
    ctx.drawImage(img, c[0], c[1], c[2], c[3], x - c[4] * u, y - c[5] * u, c[2] * u, c[3] * u);
    ctx.imageSmoothingEnabled = true;
  };
  // the figures' finer sheets (sprites.json mips: pages sprites-<ppm>-<page>.webp), each page loaded the first time a
  // figure on it is drawn big enough to need it (a figure is drawn from the coarsest sheet with ≥ 1 cell px per 1.5 css px)
  const mipImg = new Map();
  function pageOf(file) {
    let o = mipImg.get(file);
    if (o === undefined) {
      const gen = spriteGen;
      mipImg.set(file, (o = null));
      const img = new Image();
      img.decoding = "async";
      img.src = new URL(`assets/twofive/${file}`, document.baseURI).href;
      img.decode().then(() => {
        if (gen !== spriteGen) return;
        const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; c.dataset.composite = "1";
        c.getContext("2d")?.drawImage(img, 0, 0); mipImg.set(file, c); app.requestDraw?.();
      }, () => {});
    }
    return o;
  }
  /** The baked cell of an asset for a heading (dx, dy map space) and a body paint, or null; pxm: the css px per metre it
   *  is drawn at (a finer sheet when one covers it). → {c, ppm, img} */
  function cellOf(asset, dx, dy, paint, pxm = 0) {
    const e = atlas?.index.models?.[asset];
    if (!e) return null;
    const H = e.headings, h = !dx && !dy ? Math.round(H * 0.75) % H : ((Math.round((Math.atan2(-dy, dx) / TAU) * H) % H) + H) % H; // (k × 360°/H from east, counter-clockwise; still = facing the viewer)
    const pi = paint ? Math.max(0, e.paints.indexOf(paint)) : 0, i = (pi % e.paints.length) * H + h;
    let best = null;
    if (pxm / 1.5 > e.pxPerM) for (const m of atlas.index.mips || []) {
      const c = m.cells[asset]?.[i];
      if (!c || m.pxPerM < e.pxPerM) continue;
      const img = pageOf(m.files[c[6] ?? 0]);
      if (img) best = { c, ppm: m.pxPerM, img };
      if (m.pxPerM >= pxm / 1.5) break; // (it covers the size: done; while it loads, the finest loaded meanwhile)
    }
    if (best) return best;
    const c = e.cells[i];
    if (!c) return null;
    const pg = c[6] ?? 0, img = pg > 0 && atlas.index.files?.[pg] ? pageOf(atlas.index.files[pg]) : atlas.img;
    return img ? { c, ppm: e.pxPerM, img } : null;
  }

  // --- the frame: opened before every layer draws, rendered after they all queued ------------------------------------
  const frame = { on: false, moving: false, cam: null, dpr: 1, w: 0, h: 0, night: 0 };
  const lvCache = new Map();
  const levelOf = (asset) => { let l = lvCache.get(asset); if (l === undefined) lvCache.set(asset, (l = L.coarsest(asset))); return l; };
  /** The sticker seam (hook.js): queue the model, or stamp its baked sprite; false = the sticker draws. */
  const CUE = [0, 0, 0];
  // The one size law for every figure any layer hands the seam (core/scale.js, the catalog's scale.symbol_px_by_zoom):
  // css px per model metre at this zoom, whatever unit the layer passed (buildings and plants, unit "h", keep their own
  // map-symbol size). BOOST.m: the law's px are the people's sticker scale. stats.trace (tools): [sheet, id, px per m,
  // carrier px, width m, length m, unit ("true": at true size, off the law), height m].
  const lawAt = (r) => worldLaw(BOOST.m * symbolPxPerM(r), r, Math.max((app.atlas25d?.stats?.q || 0) / OBLIQUE, (app.atlas25d?.stats?.alpha || 0) / 2)); /* (its houses stand before it tilts: true size with them) */ // (the law's band fade is already the fastest core/rules scaleContinuity allows; in the 2.5D world eased to true size, core/scale.js worldLaw)
  const lawPx = () => lawAt((app.w?.grid?.R ?? 25) * app.cam.scale);
  // a figure's css px per model metre: the law (an upright thing at most UPRIGHT_MAX_M tall on it, core/scale.js
  // uprightFit), fitted to its carrier when it has one (core/scale.js carrierFit: its width, the model's size[0], at
  // most 0.8 of the lane or river drawn under it)
  const figPx = (size) => Math.min(carrierFit(uprightFit(lawPx(), size), size?.[0] ?? 0, CARRIER.px), FIGURE_MAX_PX / Math.max(1, size?.[0] ?? 0, size?.[2] ?? 0));
  const scaledSize = (sz, lk) => (lk === 1 || !sz ? sz : [sz[0] * lk, sz[1] * lk, sz[2] * lk]);
  // The catalog's buildings, structures and stalls (market stalls, food carts, a row of parked motorbikes) at their true
  // size, never on the figures' law: a 2.5 m market stall on it stood 50 px wide over TP.HCM's markets, larger than the
  // houses beside it (loop 2D); and whatever the catalog itself sizes by its true height (scale.unit "h": a village
  // well, road signs), the well stood 58 px as a dark blob over TP.HCM at night. By model, refreshed while the domains land.
  const TRUE_RE = /^(building|structure)\.|^prop\.(stall|street_trade)\./, M_PER_U = 200, FLOOR_RPX = 110, FLOOR_PX = 6;
  // (a fixed pole of a prop, upright and taller than UPRIGHT_MAX_M: a street lamp, a flag; a structure, never a figure)
  const pole = (a) => { const m = a.visual?.scale?.true_m; return a.domain === "prop" && a.motion?.mover === "static" && Array.isArray(m) && m[1] > UPRIGHT_MAX_M && m[1] > Math.max(m[0], m[2]); };
  let trueSet = new Map(), trueAt = -1e9; // model → a prop (street furniture, a stall)?
  const isTrue = (asset) => {
    const now = performance.now();
    if (now - trueAt > 2000) { trueAt = now; trueSet = new Map(); for (const d of ["building", "structure", "prop"]) for (const a of archetypesOf(d)) if (TRUE_RE.test(a.id) || a.visual?.scale?.unit === "h" || pole(a)) for (const n of [a.visual?.model].flat()) if (n) trueSet.set(n, a.domain === "prop"); }
    return trueSet.has(asset);
  };
  // what a vehicle of the traffic looks like (street/fleet.js), kept by kind, number and service; on a weak device by what its sprites were baked in
  const looks = new Map(), rowOf = (n) => { if (L?.tableIn) return L.info(n); const p = atlas?.index.models[n]?.paints; return p && { colours: p }; };
  const lookAt = (kind, n, svc = null) => {
    const key = `${kind}|${n}|${svc}|${L?.tableIn ? 1 : 0}`; let l = looks.get(key);
    if (!l) { if (looks.size > 5000) looks.clear(); looks.set(key, (l = lookOf(kind, n, rowOf, svc))); }
    return l;
  };
  function viaModel(sheet, ctx, id, v, dx, dy, x, y, unit, t) {
    const m0 = modelFor(sheet, id, v);
    if (!m0) return false;
    // (not the regions' sheet "r" below the street zoom: its regional figures are map symbols at the national and region
    // views, main 2026-12-01; from FLOOR_RPX its food stall stood 30 px among the true-size houses of TP.HCM)
    const m = m0.unit !== "h" && (sheet !== "r" || Rpx(app.cam) >= FLOOR_RPX) && isTrue(m0.asset) ? { ...m0, unit: "true" } : m0;
    // (under TRUE_MIN_PX tall at its true size: not drawn; but a prop, street furniture or a stall, from the street zoom
    // FLOOR_RPX keeps a FLOOR_PX marker: the lamps, signs and stalls the owner liked there stay visible, small)
    let tup = 1;
    if (m.unit === "true") {
      const ks = (L?.info(m.asset) ?? atlas?.index.models[m.asset])?.size, hpx = ((ks?.[1] ?? 2) * app.cam.scale) / M_PER_U;
      if (hpx < TRUE_MIN_PX) { if (!(trueSet.get(m.asset) && Rpx(app.cam) >= FLOOR_RPX)) { stats.trace?.push([sheet, id, 0, 0, 0, 0, "true", 0]); return true; } tup = FLOOR_PX / hpx; }
    }
    const a = ctx.globalAlpha, lk = figScale(m);
    const look = m.fleet && lookAt(m.fleet, v), paint = look?.paints || m.paints || (L?.info(m.asset)?.life?.paints?.[0] ?? null); // (kit.json life.paints[0]: a tinted model's default colours)
    if (frame.on && L?.tableIn && L.info(m.asset)) {
      const lv = levelOf(m.asset);
      if (L.need(m.asset, lv)) {
        if (a < 0.08) return true;
        const T = ctx.getTransform(), px = T.a * x + T.c * y + T.e, py = T.b * x + T.d * y + T.f, f = frame, s = f.cam.scale;
        const ks = L.info(m.asset)?.size, ts = scaledSize(ks, lk), size = m.unit === "true" ? tup / M_PER_U : m.unit !== "h" ? (figPx(ts) * lk) / s : (BOOST[m.unit] * unit * Math.hypot(T.a, T.b)) / f.dpr / s / metresPerUnit(m, ks); // map units per model metre
        if (stats.trace && m.unit !== "h") stats.trace.push([sheet, id, (size * s) / lk, CARRIER.px, ts?.[0] ?? 0, Math.max(ts?.[0] ?? 0, ts?.[2] ?? 0), m.unit, ts?.[1] ?? 0]);
        const k = a < 1 ? a * a * (3 - 2 * a) : 1;
        cueOf(m, id, t, CUE);
        L.put(m.asset, lv, f.cam.x + (px / f.dpr - f.w / 2) / s, f.cam.y + (py / f.dpr - f.h / 2) / s, yawOf(dx, dy), size * k, paint, false, CUE[0], CUE[1], CUE[2], look?.adds);
        stats.queued++;
        return true;
      }
      // (its level is on the way: its baked sprite meanwhile)
    }
    if (!needAtlas()) return false;
    const as = atlas.index.models[m.asset]?.size, ts = scaledSize(as, lk), pxm = m.unit === "true" ? (tup * app.cam.scale) / M_PER_U : m.unit !== "h" ? figPx(ts) * lk : 0;
    const c = cellOf(m.asset, dx, dy, paint?.[0], pxm);
    if (!c) return false;
    // (the cell holds the model at ppm px per metre: the sticker's size is unit ctx units per `mpu` model metres)
    const mpu = metresPerUnit(m, as);
    // (a baked cell holds ppm px per metre; past MAX_UP css px per cell px it reads as a blurred block, so a building or
    // plant asked bigger than that is drawn at MAX_UP: a little smaller, still sharp)
    const T = ctx.getTransform(), d = ctx.canvas.width / app.cam.w, hy = Math.hypot(T.a, T.b);
    const k = m.unit !== "h" ? (pxm * d) / hy / c.ppm : (BOOST[m.unit] * unit) / mpu / c.ppm, up = (k * hy) / d; // (up: css px per cell px)
    if (stats.trace && m.unit !== "h") stats.trace.push([sheet, id, (k * hy * c.ppm) / d / lk, CARRIER.px, ts?.[0] ?? 0, Math.max(ts?.[0] ?? 0, ts?.[2] ?? 0), m.unit, ts?.[1] ?? 0]);
    const u = up > MAX_UP && m.unit === "h" ? (k * MAX_UP) / up : k, q = c.c, X = T.a * x + T.c * y + T.e - q[4] * u * hy, Y = T.b * x + T.d * y + T.f - q[5] * u * hy;
    // (culled off the canvas: an unseen stamp still costs a software canvas its draw call)
    if (X > ctx.canvas.width || Y > ctx.canvas.height || X + q[2] * u * hy < 0 || Y + q[3] * u * hy < 0) return true;
    stamp(ctx, q, x, y, u, c.img); // (a figure: from the sheet that covers its size)
    stats.baked++;
    return true;
  }
  setModelDraw(viaModel);
  // a building or structure handed over by its height (unit "h": the regions', the heritage and worship places') is never
  // drawn over its true size (owner 2026-12-05, core/scale.js buildingPx): asked taller, at its true height; under
  // TRUE_MIN_PX there, not at all (0: its layer draws its map symbol instead)
  setFit((sheet, ctx, id, v, unit) => {
    const m = modelFor(sheet, id, v);
    if (m?.unit !== "h") return unit;
    const H = buildingHeight(m.asset);
    if (!(H > 0)) return unit;
    const T = ctx.getTransform(), ask = (BOOST.h * unit * Math.hypot(T.a, T.b)) / (ctx.canvas.width / app.cam.w), b = buildingPx(ask, H, Rpx(app.cam));
    return b && (unit * b) / ask;
  });
  // (beyond the land border's line, up close, nothing of Vietnam's life is drawn: ext/islands2d/border.js, the line the
  // land is clipped to; the layers place it by the grid's 5 km hexes. The canvas's camera: this frame's while it is
  // open, as L.put reads it; else the map's)
  setOut((ctx, x, y) => {
    const bAt = app.w.borderAt;
    if (!bAt) return false;
    const T = ctx.getTransform(), c = frame.on ? frame.cam : app.cam, d = frame.on ? frame.dpr : ctx.canvas.width / c.w, s = c.scale;
    return !bAt(c.x + ((T.a * x + T.c * y + T.e) / d - ctx.canvas.width / d / 2) / s, c.y + ((T.b * x + T.d * y + T.f) / d - ctx.canvas.height / d / 2) / s);
  });
  setAside((sheet, id, v) => { const a = app.atlas25d; if (!a?.stats.alpha) return false; const m = modelFor(sheet, id, v); return !!m && a.aside(m); }); // (the 2.5D atlas's world draws the real houses, plants and boats: their map symbols step aside)

  // landmarks.json (the role-play's registry of famous places): read once a square is drawn close up
  let lmRows = null, lmLoad = null;
  const siteCache = new Map();
  function sitesOf(sc) {
    if (!lmRows) { lmLoad ??= fetch(new URL("data/game/landmarks.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)).then((d) => { lmRows = d?.landmarks || []; app.requestDraw?.(); }).catch(() => { lmLoad = null; }); return null; }
    let out = siteCache.get(sc.id);
    if (!out) {
      const places = L ? L.kitPlaces(sc.id).map(([name, e]) => ({ name, x: e.place.x, y: e.place.y }))
        : atlas ? Object.entries(atlas.index.models).filter(([, e]) => e.place?.scene === sc.id).map(([name, e]) => ({ name, x: e.place.x, y: e.place.y })) : null;
      if (!places) return null;
      out = lmRows.filter((r) => r.scene === sc.id && r.asset && r.tier !== "C" && Number.isFinite(r.x)).map((r) => ({ name: r.asset, x: r.x, y: r.y, wd: r.wd })).concat(places);
      if (!L || L.radius(out[0]?.name ?? "") || !out.length) siteCache.set(sc.id, out); // (kit.json / lod.json in: final)
    }
    return out;
  }
  // one entity, drawn once: the Wikidata ids drawn as a model this frame (w.modelled: ext/layers' glyph steps aside)
  let wdNow = new Set();
  function publish() {
    const w = app.w, was = w.modelled;
    if ([...wdNow].join() === [...(was || [])].join()) return;
    w.modelled = wdNow; w.modelledV = (w.modelledV || 0) + 1; app.requestDraw?.();
  }
  /** Does the layer draw this square's shared-sim vehicles? ext/world's flat ones step aside then. */
  const owns = (sc) => !!sc && ready === sc;
  const Rpx = (cam) => (app.w?.grid?.R ?? 25) * cam.scale;

  M.register({
    id: "twofive-begin", z: -1000, ambient: true,
    active: () => false,
    draw(ctx, cam, _a, f) {
      frame.on = false; frame.moving = f.moving; lamps.length = 0; shown = 0;
      stats.why = why; stats.queued = stats.baked = stats.sites = 0; wdNow = new Set();
      if (street || opening) return; // (A1: the renderer is the street view's)
      ensure();
      const [lon, lat] = mapToLonLat(cam.x, cam.y), now = app.daynight?.now?.() ?? Date.now(), st = sunState(now), elev = elevationAt(lat, lon, st);
      frame.night = nightness(elev);
      if (!L) { stats.mode = why ? "sprites" : "off"; ready = null; drawSquare(ctx, cam, f, false); publish(); return; }
      frame.on = true; frame.cam = cam; frame.dpr = f.dpr; frame.w = cam.w; frame.h = cam.h;
      L.begin(cam, { w: cam.w, h: cam.h, dpr: Math.min(f.dpr, 2), sun: [elev, azimuthAt(lat, lon, st)], night: frame.night, tall: 300 / 200, noShadow: cam.scale < 6 });
      stats.mode = "models";
      drawSquare(ctx, cam, f, true);
      publish();
    },
  });
  /** The square in view at street zoom: the shared sim's vehicles and the scene's modelled landmarks. */
  function drawSquare(ctx, cam, f, gl) {
    if (!S?.on || Rpx(cam) < S.SIM_RPX) { ready = null; return; }
    const v = cam.view(), sc = S.inView(v);
    if (!sc) { ready = null; return; }
    usedAt = performance.now(); scheduleFree();
    // (weak devices: ext/world's flat vehicles stay, the cheapest; a stamp per vehicle cost the phone ~10 % a pan step)
    const vehOk = gl && L.need("add_box", 3); // (one file holds every vehicle's far copy)
    if (!gl && why) needAtlas();
    ready = vehOk ? sc : null;
    const A = sc.art.aff, k = unitsPerM(A), pxPerM = k * cam.scale;
    // landmarks: unturned at their x, y (the role-play's rule), life size, lit at night where the real one is; map
    // fabric (no declutter claim, drawn with Effects off too)
    for (const o of sitesOf(sc) || []) {
      const mx = A[0] * o.x + A[1] * o.y + A[4], my = A[2] * o.x + A[3] * o.y + A[5], r = (gl ? L.radius(o.name) : 300) * k;
      if (mx + r < v.x0 || mx - r > v.x1 || my + r < v.y0 || my - r > v.y1 + 300 * k) continue;
      if (gl) {
        L.onTop?.(o.name);
        const rad = L.radius(o.name), px = 2 * rad * pxPerM, top = app.atlas25d?.stats.alpha > 0.5 ? 2 : 3; // (in the 2.5D atlas's world no card level: a solid model beside its houses)
        const want = Math.min(top, px > 90 ? 1 : px > 40 ? 2 : 3), lit = frame.night > 0.05 && !!L.info(o.name)?.night;
        let got = false;
        for (let l = want; l <= top && !got; l++) if (L.need(o.name, l)) got = L.put(o.name, l, mx, my, 0, k, null, lit);
        if (!got && L.need(o.name, 0)) got = L.put(o.name, 0, mx, my, 0, k, null, lit);
        if (got) { stats.sites++; if (o.wd) wdNow.add(o.wd); }
      } else if (atlas) {
        const c = cellOf(o.name, 0, 0, null);
        if (c) { stamp(ctx, c.c, mx, my, k / c.ppm); stats.sites++; if (o.wd) wdNow.add(o.wd); }
      }
    }
    if (!ready || f.still) return;
    const sim = S.simFor(sc);
    cap?.drew();
    if (!sim) return;
    if (!sim.advance(Date.now() / 1000, 4)) { shown = 1; return; } // (catching up in 4 ms slices)
    const rpx = Rpx(cam), P = f.PRIORITY?.moving ?? 30, laneM = LANE_M * (app.atlas25d?.stats.alpha > 0.5 ? app.atlas25d.roadK || 1 : 1);
    for (const a of sim.agents) {
      const sa = a.alpha * S.showAt(rpx, a.id); // (the map's own fade in by zoom and sample: ext/world showAt)
      if (sa <= 0.02) continue;
      const x = A[0] * a.x + A[1] * a.y + A[4], y = A[2] * a.x + A[3] * a.y + A[5];
      if (x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1) continue;
      const fade = sa * S.edgeFade(sc, x, y);
      if (fade <= 0.02) continue;
      // (the square's streets are drawn at true width: a vehicle fits a 3.5 m lane drawn there, core/scale.js carrierFit;
      // the 2.5D world's are drawn roadK wider)
      const vk = VEH[a.kind], len = a.len, m = carrierFit(lawAt(rpx), a.w, laneM * trueScale(rpx)) / pxPerM, hl = (len * m * k) / 2;
      if (f.claim && !f.claim(x - hl, y - hl, x + hl, y + hl, P)) { if (stats.trace) stats.declined++; continue; } // (stats.declined, while tracing: given up to a label or icon, the shared declutter; the trace holds drawn figures only)
      const sc3 = m * (fade < 1 ? fade * fade * (3 - 2 * fade) : 1); // (in and out by scale, as the role-play)
      if (stats.trace) stats.trace.push(["sim", vk.id, m * pxPerM, laneM * trueScale(rpx), a.w, len]);
      const c = Math.cos(a.h), s = Math.sin(a.h), dx = A[0] * c + A[1] * s, dy = A[2] * c + A[3] * s, d = Math.hypot(dx, dy);
      const look = lookAt(vk.id, a.id, a.svc), asset = `st_${look.model}`;
      if (gl) L.put(asset, 3, x, y, yawOf(dx / d, dy / d), k * sc3, look.paints, false, 0, 0, 0, look.adds);
      else { const cl = cellOf(asset, dx, dy, look.hex); if (!cl) continue; stamp(ctx, cl.c, x, y, (k * sc3) / cl.ppm, cl.img); }
      // (lamps only on a vehicle drawn at least LAMP_MIN_PX long: at s 12 the square's true-size traffic is a tenth of a pixel
      // and its lamps' glows, each held at 1.2 css px, piled into a white speckle cloud over District 1 at night, loop 2D)
      if (2 * hl * (sc3 / m) * cam.scale >= LAMP_MIN_PX) lamps.push(x, y, dx / d, dy / d, hl * (sc3 / m), vk.cls === "bike" ? 0 : 1);
      shown++;
    }
  }

  M.register({
    id: "twofive", z: 95, belowLabels: true,
    active: () => shown > 0 && !M.idle && (app.atlas25d?.stats.alpha > 0.05 || (cap ? cap.due() : true)),
    draw(ctx) {
      if (!frame.on || !L) return;
      const r = L.end();
      Object.assign(stats, r); if (r.wait) app.requestDraw?.();
      if (!r.drawn) return;
      const t0 = performance.now();
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0); // (the label clip set in the world transform stays)
      ctx.drawImage(L.canvas, 0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.restore();
      stats.blitMs = performance.now() - t0;
      // a device too slow for the models: the baked sprites for the rest of the visit
      times.push(r.ms + stats.blitMs); if (times.length > SLOW_N) times.shift();
      if (times.length === SLOW_N && !force && [...times].sort((p, q) => p - q)[SLOW_N >> 1] > SLOW_MS) { why = "slow"; release(); }
    },
  });

  // head- and tail-lamps of the shared-sim vehicles, above the night shade
  const glow = new Map();
  const glowOf = (col) => {
    let c = glow.get(col);
    if (!c) {
      c = document.createElement("canvas"); c.width = c.height = 32; c.dataset.composite = "1";
      const g = c.getContext("2d"), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, col); gr.addColorStop(0.3, col + "aa"); gr.addColorStop(1, col + "00");
      g.fillStyle = gr; g.fillRect(0, 0, 32, 32); glow.set(col, c);
    }
    return c;
  };
  M.register({
    id: "twofive-lights", z: 96, belowLabels: true,
    active: () => false, // (drawn on the frames the layer asks for)
    draw(ctx, cam) {
      const n = frame.night;
      stats.lamps = 0;
      if (n < 0.05 || !lamps.length) return;
      const head = glowOf("#fff1c8"), tail = glowOf("#ff3b2f"), s = cam.scale;
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < lamps.length; i += 6) {
        const x = lamps[i], y = lamps[i + 1], dx = lamps[i + 2], dy = lamps[i + 3], hl = lamps[i + 4], r = Math.max(1.2 / s, hl * (lamps[i + 5] ? 0.32 : 0.45));
        ctx.globalAlpha = n * 0.9;
        ctx.drawImage(head, x + dx * hl * 1.1 - r, y + dy * hl * 1.1 - r, 2 * r, 2 * r);
        ctx.globalAlpha = n * 0.7;
        ctx.drawImage(tail, x - dx * hl - r * 0.6, y - dy * hl - r * 0.6, 1.2 * r, 1.2 * r);
        stats.lamps++;
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    },
  });

  // --- A1, the seamless zoom: zooming in past the map's closest zoom over a square flies into the 3D street view ----
  // (./street.js; a view only, the player is never moved). Wheel, keys and pinch all zoom through the camera: an
  // attempt beyond maxScale worth OVER × in OVER_MS starts it at the zoom's anchor. The zoom is the opener: no button.
  const OVER = Math.log(1.8), OVER_MS = 1200, EDGE_M = 250;
  let street = null, opening = false, over = 0, overT = 0, turnT = -1e9, turnAtEnd = false;
  const cam0 = app.cam;
  // on a computer (hook.js goesDown): one step past the last level instead (./step.js), and the A1 view is not opened
  const step = goesDown() ? createStep() : null;
  const FAR = 600; // map units: 120 km
  // the nearest scene lends its session, wherever in the country the place is (game/farcity.js lays the city view round it)
  const inFar = () => { let id, min = FAR; for (const sc of S?.scenes.values() ?? []) { const d = Math.hypot((sc.box[0] + sc.box[2]) / 2 - cam0.x, (sc.box[1] + sc.box[3]) / 2 - cam0.y); if (d < min) { min = d; id = sc.id; } } return id; };
  // far from every town's square an empty scene lends it (game/cities.js openRow): a town 50 km away was built first for nobody, 15 s
  const OFF = 30; let openAt = null; // (map units past a square's edge: 6 km)
  const bare = (x, y) => [-1, 0, 1].every((i) => [-1, 0, 1].every((j) => B.squareState(Math.floor(x / 4) + i, Math.floor(y / 4) + j) === 0));
  const lender = () => {
    if ([...(S?.scenes.values() ?? [])].some(({ box: b }) => Math.max(b[0] - cam0.x, cam0.x - b[2], b[1] - cam0.y, cam0.y - b[3]) < OFF)) return inFar();
    if (openAt && Math.hypot(openAt.x - cam0.x, openAt.y - cam0.y) < 60) return openAt.id;
    if (openId === false) return S?.scenes.size ? inFar() || null : undefined; // (it did not load: the nearest town after all, nobody waits for ever)
    if (!openId || !S?.scenes.size) return undefined;
    if (!inFar() && bare(cam0.x, cam0.y)) return null; // (the open sea, abroad: nothing to go down to, and the zoom says so; a far island with houses is somewhere)
    openAt = { x: cam0.x, y: cam0.y, id: openId(cam0.x, cam0.y, bare) }; return openAt.id;
  };
  let openId = null, B = null; if (step) Promise.all([import("../game/cities.js"), import("../../core/build_level.js").then((m) => (B = m).loadLevels())]).then(([m]) => { openId = m.openId; }).catch((e) => { openId = false; console.warn("seamless zoom: no open country", e); });
  const seam = step ? import("./seam.js").then((m) => m.createSeam(app, { layer: () => L, weak: (now) => { if (now) ensure(); return why; }, // (now: someone waits for it: load the layer, no model has to be drawn first)
     hold: (on) => hold("seam", on), release, toward: () => lender() ? [0, lender()] : [...(S?.scenes.values() ?? [])].map((sc) => [Math.max(sc.box[0] - cam0.x, cam0.x - sc.box[2], sc.box[1] - cam0.y, cam0.y - sc.box[3]) * cam0.scale, sc.id]).sort((a, b) => a[0] - b[0])[0], at() {
    const { x: mx, y: my } = cam0, sc = [...(S?.scenes.values() ?? [])].find(({ box: b }) => mx > b[0] && mx < b[2] && my > b[1] && my < b[3]);
    if (!S?.scenes.size) return undefined; // (the list of cities is on its way)
    if (!sc) { const id = lender(); return id ? { id } : id; }
    if (sc.state !== 2 || !sc.art) return undefined;
    const [x, y] = localOf(sc.art.aff, mx, my), half = sc.doc?.half_m ?? 1500;
    return Math.max(Math.abs(x), Math.abs(y)) > half - EDGE_M && !inFar() ? null : { id: sc.id, x, y };
  } })).then((s) => { app.seam = s; if (app.seamWish) s.wish(...app.seamWish); }).catch((e) => console.warn("seamless zoom", e)) : null;
  void seam;
  function overzoom(sx, sy, f) {
    // (the wheel's own time: on a held-up page two notches of one turn arrive far apart and would pass for a new step)
    // (a turn of the wheel or of two fingers that began farther out ends at the map's last level: its swing opened the street)
    const at = window.event?.timeStamp || performance.now(), a25 = app.atlas25d;
    const end = cam0.scale >= Math.max(cam0.maxScale, a25 && !a25.stats.why ? a25.limit : 0) * 0.98; // (at 40 the 2.5D world still loads: not the end)
    if (step) { if (step.feed(at, f, end)) { stats.step = { x: sx, y: sy, n: (stats.step?.n || 0) + 1 }; app.seam?.go(sx, sy); } return; }
    if (at - turnT > 300) turnAtEnd = end;
    turnT = at;
    if (street || opening || why || touchOnly() || !L || !ready || !S || f <= 1.0001 || !end || !turnAtEnd) return;
    const tn = performance.now();
    if (tn - overT > OVER_MS) over = 0;
    overT = tn; over += Math.log(f);
    if (over < OVER) return;
    over = 0;
    const sc = ready, [mx, my] = cam0.toWorld(sx, sy), [x, y] = localOf(sc.art.aff, mx, my), half = sc.doc?.half_m ?? 1500;
    if (Math.max(Math.abs(x), Math.abs(y)) > half - EDGE_M) return; // (the city is built inside the square only)
    opening = true; stats.a1 = "loading";
    const pitch0 = app.atlas25d?.pitch() ?? undefined; // (taken before the cover drops the 2.5D atlas's world; the city builds once what the cover let go is collected: M.settled)
    M.pause(true, "twofive-street"); // (covered from the start: the map's last frame holds while the city builds, its layers' close-zoom memory let go)
    document.body.style.cursor = "progress";
    const layer = L;
    (M.settled?.() ?? Promise.resolve()).then(() => import("./street.js")).then((m) => m.openStreet(app, { layer, sc, x, y, pitch0, onState(t) {
      stats.a1 = t === -1 ? "" : t;
      if (t !== -1) return;
      street = null; M.pause(false, "twofive-street"); release(); app.requestDraw?.(); // (the renderer carried the street scene's state: a fresh one next time)
    } })).then((v) => { street = v; if (v && layer.renderer.getContext().isContextLost()) v.close(false); if (!v) { stats.a1 = "failed"; M.pause(false, "twofive-street"); } }).catch((e) => { console.warn("twofive: street view did not open", e); stats.a1 = "failed"; M.pause(false, "twofive-street"); })
      .finally(() => { opening = false; document.body.style.cursor = ""; });
  }
  for (const k of ["zoomBy", "zoomAt"]) {
    const fn = cam0?.[k];
    if (typeof fn === "function") cam0[k] = function (sx, sy, f) { try { overzoom(sx, sy, f); } catch (e) { console.warn(e); } return fn.call(this, sx, sy, f); };
  }

  function releaseSprites() {
    const had = !!(atlas || atlasLoad || nightCanvases.size || mipImg.size);
    spriteGen++;
    if (atlas?.img && typeof atlas.img.getContext === "function") { atlas.img.width = 0; atlas.img.height = 0; }
    atlas = null; atlasLoad = null;
    for (const c of nightCanvases) { c.width = 0; c.height = 0; }
    nightCanvases.clear();
    for (const [, c] of mipImg) if (c) { c.width = 0; c.height = 0; }
    mipImg.clear();
    siteCache.clear();
    return had;
  }
  M?.releasable?.({ id: "twofive-sprites", release: releaseSprites });
  const hold = (who, on) => { if (on) holds.add(who); else { holds.delete(who); scheduleFree(); } };
  app.twofive = { owns, stats, hold, get shown() { return shown; }, get layer() { return L; }, release, releaseSprites, get street() { return street; }, closeStreet: (anim) => street?.close(anim), overzoom };
}
