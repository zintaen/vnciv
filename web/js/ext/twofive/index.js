// The 2.5D entity layer (owner decision 2026-11-30): over the 65 role-play squares at street zoom, the map's moving and
// standing things are the role-play's own 3D models, driven by the same world core (core/sim's agents at this time,
// the scene's landmarks), seen through a fixed plan-oblique orthographic camera that lays the ground exactly on the
// map (proj.js) and lit by the sun of the hour. Drawn into the map between the cached map and its labels (a motion
// item, belowLabels), decluttered with the other icons (app/declutter.js). three.js and the models load only when a
// square is in view at street zoom (./layer.js); a device without WebGL, a software renderer, or one too slow for it
// keeps the flat sprites (ext/world's vehicles), as does ?twofive=0.
import { sunState, elevationAt, nightness } from "../daynight/sun.js";
import { azimuthAt, unitsPerM, symbolScale, localOf } from "./proj.js";
import { hash01 } from "../../core/util.js";
import { VEH, agentPaint } from "../street/mix.js";

const LEVEL = 3; // the kit's coarsest LOD (lod.json): a vehicle is a few px here
const VEH_ASSET = VEH.map((k) => `veh_${k.id}`);
const LEN = VEH.map((k) => ({ bike: 1.9, car: 4.5, big: 11 })[k.cls] * (k.cls === "big" ? k.len / 3.4 : 1)); // m (the models' own lengths, about)
const SLOW_MS = 8; // median render ms over SLOW_N frames above this: the sprites instead (this visit)
const SLOW_N = 40, IDLE_FREE_MS = 30000;

export function install(app) {
  const M = app.motion, S = app.streets;
  if (!M || !S) return;
  const force = new URLSearchParams(location.search).get("twofive"); // "0" sprites, "1" models even on a weak device
  const phone = !!(app.isMobile?.() || matchMedia("(pointer: coarse)").matches);
  let L = null, loading = null, why = force === "0" ? "off" : "", ready = null, usedAt = 0, freeTimer = 0;
  const times = [];
  const stats = { mode: "off", why: "", drawn: 0, ms: 0, blitMs: 0, calls: 0, tris: 0, lamps: 0 };
  const cap = M.frameCap(1000 / 30);
  let shown = 0;
  const lamps = []; // [x, y (map units), dx, dy (unit heading), half length (map units)] of the vehicles drawn this frame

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
      try { L = m.createLayer({ phone, shadows: true }); } catch (e) { why = "WebGL failed"; console.info("twofive: sprites,", e.message); }
      L?.canvas.addEventListener("webglcontextlost", () => { L = null; loading = null; ready = null; }); // (asked again next frame)
      app.requestDraw?.();
    }).catch((e) => { loading = null; console.warn("twofive: layer did not load", e); });
  }
  function release() { if (street || opening) return; L?.dispose(); L = null; loading = null; ready = null; } // (long out of street zoom: the GPU memory goes)
  const scheduleFree = () => { clearTimeout(freeTimer); freeTimer = setTimeout(() => { if (performance.now() - usedAt >= IDLE_FREE_MS) release(); }, IDLE_FREE_MS + 50); };

  // landmarks.json (the role-play's registry of famous places, ~140 kB gz): read once a square is drawn in 3D
  let lmRows = null, lmLoad = null;
  const siteCache = new Map();
  function sitesOf(sc) {
    if (!lmRows) { lmLoad ??= fetch(new URL("data/game/landmarks.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)).then((d) => { lmRows = d?.landmarks || []; app.requestDraw?.(); }).catch(() => { lmLoad = null; }); return null; }
    if (!L && !atlas) return null;
    let out = siteCache.get(sc.id);
    if (!out) {
      const places = L ? L.kitPlaces(sc.id).map(([name, e]) => ({ name, x: e.place.x, y: e.place.y }))
        : Object.entries(atlas.index.landmarks).filter(([, e]) => e.place?.scene === sc.id).map(([name, e]) => ({ name, x: e.place.x, y: e.place.y }));
      out = lmRows.filter((r) => r.scene === sc.id && r.asset && r.tier !== "C" && Number.isFinite(r.x)).map((r) => ({ name: r.asset, x: r.x, y: r.y })).concat(places);
      if (!L || L.radius(out[0]?.name ?? "") || !out.length) siteCache.set(sc.id, out); // (kit.json / lod.json in: final)
    }
    return out;
  }
  // the sprites baked from the same models (tools/twofive_bake.py: assets/twofive/sprites.json + .webp, ~220 kB), for a
  // device that does not draw the models; loaded the first time it needs them
  let atlas = null, atlasLoad = null;
  function needAtlas() {
    atlasLoad ??= fetch(new URL("assets/twofive/sprites.json", document.baseURI)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then((index) => {
      const img = new Image();
      img.decoding = "async";
      img.src = new URL(`assets/twofive/${index.file}`, document.baseURI).href;
      return img.decode().then(() => { atlas = { index, img }; siteCache.clear(); app.requestDraw?.(); });
    }).catch((e) => { console.warn("twofive: no sprites", e); });
    return atlas;
  }
  const TAU = 2 * Math.PI;
  /** One baked cell drawn with its model origin at map (x, y), u map units per sprite px (world transform). */
  const stamp = (ctx, c, x, y, u) => ctx.drawImage(atlas.img, c[0], c[1], c[2], c[3], x - c[4] * u, y - c[5] * u, c[2] * u, c[3] * u);
  /** Does the layer draw this scene's vehicles (its models are in)? ext/world's flat vehicles step aside then. */
  const owns = (sc) => !!sc && ready === sc;
  const Rpx = (cam) => (app.w?.grid?.R ?? 25) * cam.scale;

  M.register({
    id: "twofive", z: 86, belowLabels: true,
    active: () => shown > 0 && !M.idle && cap.due(),
    draw(ctx, cam, _a, f) {
      shown = 0; lamps.length = 0;
      stats.why = why;
      if (street || opening) return; // (A1: the renderer is the street view's)
      if (!S.on || Rpx(cam) < S.SIM_RPX) { ready = null; stats.mode = "off"; return; }
      const v = cam.view(), sc = S.inView(v);
      if (!sc) { ready = null; stats.mode = "off"; return; }
      usedAt = performance.now(); scheduleFree();
      ensure();
      // models when the layer runs and the vehicles' level is in; else the baked sprites (a weak device, or while the
      // models load); else ext/world's flat vehicles
      const gl = !!L && L.need(VEH_ASSET, LEVEL), spr = !gl && why ? needAtlas() : null;
      ready = gl || spr ? sc : null;
      stats.mode = gl ? "models" : spr ? "sprites" : "flat";
      if (!ready) return;
      const A = sc.art.aff, k = unitsPerM(A), pxPerM = k * cam.scale;
      const now = app.daynight?.now?.() ?? Date.now(), st = sunState(now), elev = elevationAt(sc.lat, sc.lon, st);
      stats.night = nightness(elev);
      const sites = sitesOf(sc);
      if (gl) L.begin(cam, A, { w: cam.w, h: cam.h, dpr: Math.min(f.dpr, 2), sun: [elev, azimuthAt(sc.lat, sc.lon, st)], tall: 300, noShadow: pxPerM < 0.08 });
      // the scene's modelled landmarks (landmarks.json tier A/B rows with a kit model, and kit.json places), unturned at
      // their x, y as the role-play stands them: part of the map's fabric (under the labels, no declutter claim, drawn
      // with Effects off too); the coarsest level that still reads at this size
      stats.sites = 0;
      for (const o of sites || []) {
        const cell = spr && atlas.index.landmarks[o.name], r = gl ? L.radius(o.name) : cell ? Math.max(cell.cell[2], cell.cell[3]) / cell.pxPerM / 2 : 0;
        const [mx, my] = [A[0] * o.x + A[1] * o.y + A[4], A[2] * o.x + A[3] * o.y + A[5]], rm = (r || 50) * k;
        if (mx + rm < v.x0 || mx - rm > v.x1 || my + rm < v.y0 || my - rm > v.y1 + 300 * k) continue;
        if (cell) { stamp(ctx, cell.cell, mx, my, k / cell.pxPerM); stats.sites++; continue; }
        if (!gl) continue;
        const px = 2 * r * pxPerM, lv = px > 90 ? 1 : px > 40 ? 2 : 3;
        let got = false;
        for (let l = lv; l <= 3 && !got; l++) if (L.need([o.name], l)) got = L.put(`${o.name}@${l}`, o.x, o.y, -Math.PI / 2, 1, null, 0);
        if (!got && L.need([o.name], 0)) got = L.put(o.name, o.x, o.y, -Math.PI / 2, 1, null, 0); // (a model with one level: its pack)
        if (got) stats.sites++;
      }
      const sim = !f.still ? S.simFor(sc) : null;
      if (!f.still) cap.drew();
      if (sim && !sim.advance(Date.now() / 1000, 4)) shown = 1; // (catching up in 4 ms slices)
      else if (sim) {
        const keep = S.keepAt(Rpx(cam)), P = f.PRIORITY?.moving ?? 30;
        for (const a of sim.agents) {
          if (a.alpha <= 0.02 || hash01(a.id % 1e5, 3) > keep) continue;
          const x = A[0] * a.x + A[1] * a.y + A[4], y = A[2] * a.x + A[3] * a.y + A[5];
          if (x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1) continue;
          const fade = a.alpha * S.edgeFade(sc, x, y);
          if (fade <= 0.02) continue;
          const len = LEN[a.kind] ?? 4.5, m = symbolScale(len, pxPerM, 4.5, 3), hl = (len * m * k) / 2;
          if (f.claim && !f.claim(x - hl, y - hl, x + hl, y + hl, P)) continue;
          const sc3 = m * (fade < 1 ? fade * fade * (3 - 2 * fade) : 1); // (in and out by scale, as the role-play)
          const paint = agentPaint(a.kind, a.id);
          if (gl) { if (!L.put(`${VEH_ASSET[a.kind]}@${LEVEL}`, a.x, a.y, a.h, sc3, paint)) continue; }
          else {
            const e = atlas.index.vehicles[VEH_ASSET[a.kind]];
            if (!e) continue;
            const hk = ((Math.round((a.h / TAU) * atlas.index.headings) % atlas.index.headings) + atlas.index.headings) % atlas.index.headings;
            stamp(ctx, e.cells[Math.max(0, e.paints.indexOf(paint[0])) * atlas.index.headings + hk], x, y, (k * sc3) / e.pxPerM);
          }
          const c = Math.cos(a.h), s = Math.sin(a.h), dx = A[0] * c + A[1] * s, dy = A[2] * c + A[3] * s, d = Math.hypot(dx, dy);
          lamps.push(x, y, dx / d, dy / d, hl * (sc3 / m), VEH[a.kind].cls === "bike" ? 0 : 1);
          shown++;
        }
      }
      if (!gl) return;
      const r = L.end();
      Object.assign(stats, r);
      const t0 = performance.now();
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0); // (the label clip set in the world transform stays)
      ctx.drawImage(L.canvas, 0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.restore();
      stats.blitMs = performance.now() - t0;
      // a device too slow for the models: the sprites for the rest of the visit
      times.push(r.ms + stats.blitMs); if (times.length > SLOW_N) times.shift();
      if (times.length === SLOW_N && !force && [...times].sort((p, q) => p - q)[SLOW_N >> 1] > SLOW_MS) { why = "slow"; release(); }
    },
  });

  // head- and tail-lamps above the night shade (z 90), from the vehicles the layer drew this frame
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
    id: "twofive-lights", z: 91, belowLabels: true,
    active: () => false, // (drawn on the frames the layer asks for)
    draw(ctx, cam) {
      const n = stats.night || 0;
      stats.lamps = 0;
      if (n < 0.05 || !lamps.length || !owns(ready)) return;
      const head = glowOf("#fff1c8"), tail = glowOf("#ff3b2f"), s = cam.scale;
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < lamps.length; i += 6) {
        const x = lamps[i], y = lamps[i + 1], dx = lamps[i + 2], dy = lamps[i + 3], hl = lamps[i + 4], r = Math.max(1.6 / s, hl * (lamps[i + 5] ? 0.55 : 0.8));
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
  let street = null, opening = false, over = 0, overT = 0;
  const cam0 = app.cam;
  function overzoom(sx, sy, f) {
    if (street || opening || why || !L || !ready || f <= 1.0001 || cam0.scale < cam0.maxScale * 0.98) return;
    const tn = performance.now();
    if (tn - overT > OVER_MS) over = 0;
    overT = tn; over += Math.log(f);
    if (over < OVER) return;
    over = 0;
    const sc = ready, [mx, my] = cam0.toWorld(sx, sy), [x, y] = localOf(sc.art.aff, mx, my), half = sc.doc?.half_m ?? 1500;
    if (Math.max(Math.abs(x), Math.abs(y)) > half - EDGE_M) return; // (the city is built inside the square only)
    opening = true; stats.a1 = "loading";
    document.body.style.cursor = "progress";
    const layer = L;
    import("./street.js").then((m) => m.openStreet(app, { layer, sc, x, y, phone, onState(t) {
      stats.a1 = t === -1 ? "" : t;
      if (t !== -1) return;
      street = null; M.pause(false, "twofive-street"); release(); app.requestDraw?.(); // (the renderer carried the street scene's state: a fresh one next time)
    } })).then((v) => { street = v; M.pause(true, "twofive-street"); }).catch((e) => { console.warn("twofive: street view did not open", e); stats.a1 = "failed"; })
      .finally(() => { opening = false; document.body.style.cursor = ""; });
  }
  for (const k of ["zoomBy", "zoomAt"]) {
    const fn = cam0?.[k];
    if (typeof fn === "function") cam0[k] = function (sx, sy, f) { try { overzoom(sx, sy, f); } catch (e) { console.warn(e); } return fn.call(this, sx, sy, f); };
  }

  app.twofive = { owns, stats, get shown() { return shown; }, get layer() { return L; }, release, get street() { return street; }, closeStreet: (anim) => street?.close(anim), overzoom };
}
