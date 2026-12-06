// The intermediate 2.5D atlas (owner, 2026-11-30 / 2026-12-01 option B): the map stays the 2D map up to its old closest
// zoom (OLD_MAX); past it the map zooms on to MAX_25 and tilts, over the band, into a plan-oblique orthographic view of
// the role-play's own world: the country stream (game/stream.js: terrain, land use, roads, rail, rivers, houses, trees)
// and the C14 street tiles (OSM footprints), the same modules, models and caches as the role-play. One engine: the 2.5D
// layer's renderer and canvas (ext/twofive, layer.js), which A1 (twofive/street.js) also builds the 3D street into;
// two cameras: this plan-oblique one (twofive/proj.js: the ground at the base height lies exactly on the 2D map, height
// rises straight up the screen by q × the scale, so the map's pan, zoom, labels, hover and click are unchanged) and
// A1's perspective one, whose flight starts at this tilt's pitch (pitch()).
// The tilt q eases from 0 to OBLIQUE (the figures' own, ~51°) over the band: flat at its start, no pop. The world draws
// at z 94, under the map's labels (belowLabels) and the 2.5D figures (z 95), which stand on its ground (layer.setGround).
// The map's switches decide what shows (PARTS). Nothing of it exists below the band, on a device without WebGL 2 or
// one the 2.5D layer found too slow (its baked sprites then, and the 2D map's own zoom limit): the 2D map as it was.
import { Scene, Group, Camera, DirectionalLight, HemisphereLight, Color, Mesh, MeshLambertMaterial } from "../../vendor/three/three.module.js";
import { obliqueMatrix, sunDir, azimuthAt, OBLIQUE } from "../twofive/proj.js";
import { sunState, elevationAt, nightness, mapToLonLat } from "../daynight/sun.js";
import { archetypesOf, visualOf, loadCatalog, loadDomain } from "../../core/entities.js";
import { decodePath } from "../sacred/plan.js";
import { t } from "../../i18n.js";

export const OLD_MAX = 40, MAX_25 = 160; // css px per map unit (200 m): the 2D map's closest zoom, the 2.5D band's
export const BAND = [OLD_MAX, 100]; // the tilt eases in over this zoom range (log scale), full past it
const M = 200; // m per map unit
const H_SPAN = 4000; // m: the depth range above and below the base (Fansipan 3,143 m over a valley at 0)
const EYE = 3000; // m: the eye's distance up the view's ray (shading only: an orthographic view)
const REFRAME = 60;
const LINE_LIFT = 3; // m: the country layer's roads, rail and rivers over its ground (an orthographic depth has no near-camera bias) // map units: a new frame of reference past this (small float32 numbers on the GPU)
const COVER_MIN = 0.95, QUIET_MS = 2000, IDLE_MS = 30000, SLOW_MS = 14, SLOW_N = 40;
// the stream's rings for the map's view (map units; stream.js RINGS): the view's ground, not a walker's
const RINGS = {
  desk: { far: 60, split5: 25, split7: 14, treeRange: 14, houseRange: 14, fine: 4, fineCells: 256 },
  phone: { far: 12, split5: 7, split7: 4, treeRange: 4, houseRange: 4, fine: 0 }, // (a phone's view at the band's start is ~10 × 21 map units, at 160 ~2.4 × 5.3; heap ≤ 240 across the switches)
};
// the land-use classes (game/country.json) in the 2D map's own terrain tones, so the world cross-fades into the map at
// zoom 40 without a colour step (the role-play keeps its own; the sea, rivers, ponds and salt fields as they are)
const GROUND_2D = { 2: "#8fa86c", 3: "#a4a676", 4: "#56744f", 5: "#6f8a5c", 6: "#82996a", 7: "#878f74", 8: "#8f8c8c", 11: "#6a8a6a", 12: "#4b6e56", 13: "#b5a988", 14: "#8f9480", 15: "#8c9378" };
// the atlas's own waterways (data/sacred_rivers*.json, OSM: the 2D map's rivers, canals and streams) as water ribbons
// draped on the ground, smoothed, at a width by class (OSM has no width for most: an illustrative one, about a typical
// channel's; streams only from zoom 100; a calm tone, so the houses and fields read), replacing the country layer's coarse river strokes; where a street tile is in, its OSM water areas and
// waterways at their mapped width draw too (game/detail/draw.js)
const WATERWAY_M = { river: 40, canal: 10, stream: 3 }, WATERWAY_MIN = { river: 0, canal: 0, stream: 100 }, WATERWAY_C = "#79a3b4", WATERWAY_ON = { river: "rivers", canal: "waterways", stream: "waterways" };
// the world's parts and the map switch that shows each (the ground and its tree cover are the base map: always)
const PARTS = { houses: "regions-arch", line1: "roads", line2: "rail", line3: null, line4: null, sea: null }; // (the sea plane never: where no tile is yet, the 2D map shows, not a blank)
const STREETS = "streets"; // the C14 street tiles (OSM buildings and streets)
// the catalog's domains the world itself draws (its houses, structures and plants): their map symbols step aside in
// the band (the moving and living figures stay)
const WORLD_DOMAINS = ["building", "structure", "flora", "vessel", "prop"]; // (the domains whose rows the step-aside reads: drawnByWorld below picks what the world draws itself)

const smooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
/** Band position 0..1 of a zoom (css px per map unit). */
export const bandOf = (s) => Math.max(0, Math.min(1, Math.log(s / BAND[0]) / Math.log(BAND[1] / BAND[0])));
/** The tilt (height px per ground px at the same scale) at zoom s: 0 up to the old max, OBLIQUE past the band. */
export const tiltOf = (s) => OBLIQUE * smooth(bandOf(s));
/** The world's opacity at zoom s: it fades in over the band's first third (flat there, over the 2D map). */
export const alphaOf = (s) => smooth(bandOf(s) * 3);
/** Map point (mx, my) of where the ground at height h (m over the base) is drawn, for tilt q: up the screen by q·h. */
export const liftOf = (h, q) => (q * h) / M; // map units

/** Fills out (column-major 4×4) for the plan-oblique view: twofive's matrix, its depth over ±H_SPAN m. */
export function viewMatrix(cam, A, q, out = new Array(16)) {
  obliqueMatrix(cam, A, out, q);
  out[6] = -1 / H_SPAN; out[14] = 0; // (clip z = −height / H_SPAN: the higher point is the nearer, as in obliqueMatrix)
  return out;
}

export function start(app) {
  const Mo = app.motion, cam0 = app.cam;
  if (!Mo || !cam0 || app.atlas25d) return;
  const phone = !!(app.isMobile?.() || matchMedia("(pointer: coarse)").matches);
  const forced = new URLSearchParams(location.search).get("twofive") === "1"; // (?twofive=1, as twofive: the world even where it is slow; tests)
  const stats = { cover: 0, mode: "off", why: "", tiles: 0, queued: 0, detail: 0, ms: 0, q: 0, alpha: 0, base: 0, max: cam0.maxScale };
  let ready = 0, coverAt = 0, W = null, noW = 0, building = null, L = null, usedAt = 0, kickUntil = 0, lastT = 0, readyAt = 0, opts = "", maxOld = null;
  const times = [];
  const kick = () => { kickUntil = performance.now() + 1000; app.requestDraw?.(); };
  if (!app.twofive) import("../twofive/run.js").then((m) => { m.start(app); app.requestDraw?.(); }).catch((e) => { stats.why = "no 2.5D layer"; console.warn("atlas25d", e); });

  const on = (id) => { const x = app.ui?.mapToggles?.().find((y) => y.id === id); return x ? !!x.on : true; };
  let vis = {}, visAt = 0;
  function switches(tn) {
    if (tn - visAt < 500) return vis;
    visAt = tn; vis = Object.fromEntries(Object.entries(PARTS).map(([p, id]) => [p, !!id && on(id)])); vis.streets = on(STREETS); vis.rivers = on("rivers"); vis.waterways = on("waterways");
    return vis;
  }

  async function build(layer) {
    const S = await import("../game/stream.js");
    if (L !== layer || W) return;
    const scene = new Scene(), holder = new Group(), camera = new Camera();
    const sun = new DirectionalLight(0xffffff, 2.4), hemi = new HemisphereLight(0xf2efe6, 0x8c8270, 1.1); // (a neutral sky light: the map's own colours, no blue cast)
    scene.add(holder, sun, sun.target, hemi);
    const frame = { x: cam0.x, y: cam0.y }, v = switches(performance.now());
    opts = `${v.streets}`;
    const stream = S.createStream({ scene: holder }, { frame, base: 0, half: 0, phone, kick, life: false, cover: false, detail: v.streets, rings: RINGS[phone ? "phone" : "desk"] || undefined });
    stream.setColors(GROUND_2D);
    for (const c of stream.root.children) if (c.userData.part === "sea") c.visible = false; // (never drawn here)
    W = { stripGeo: S.stripGeo, wwMat: new MeshLambertMaterial({ color: WATERWAY_C, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), ww: null, scene, holder, camera, sun, hemi, stream, frame, base: null, A: [1 / M, 0, 0, -1 / M, frame.x, frame.y], mat: new Array(16) };
    layer.setGround?.(groundUnits);
    app.twofive?.hold("atlas25d", true);
  }
  function drop(keepMax = false) {
    if (W) { W.stream.dispose(); W.ww?.geometry.dispose(); W.wwMat.dispose(); W.scene.clear(); W = null; }
    wwKey = "";
    L?.setGround?.(null);
    app.twofive?.hold("atlas25d", false);
    readyAt = 0; ready = 0; times.length = 0; stats.mode = "off"; stats.q = 0; stats.tiles = stats.queued = stats.detail = 0;
    if (app.lift) { app.lift = null; liftSig = ""; app.invalidate?.(); }
    if (!keepMax) unmax(); // (A1 opening: the map stays at its zoom under the street view, and comes back there)
  }
  // the zoom past the old max, only while the world can draw (the 2D map's limit otherwise, as before)
  function max() {
    if (maxOld == null) { maxOld = cam0.maxScale; cam0.maxScale = Math.max(maxOld, MAX_25); }
    stats.max = cam0.maxScale;
    // a link's zoom past the old limit (#at=…: main.js clamped it at load): taken up whenever the limit opens while the
    // camera is still where the link put it (the user moving forgets it; a world let go and built again, on a slow
    // device or after an idle drop, comes back to it rather than staying at 40)
    const k = cam0.link;
    if (k && k.s > cam0.scale && Math.abs(cam0.x - k.x) + Math.abs(cam0.y - k.y) < 1e-6) { cam0.stop?.(); cam0.scale = Math.min(k.s, cam0.maxScale); cam0.clamp?.(); app.requestDraw?.(); }
  }
  function unmax() {
    if (maxOld == null) return;
    cam0.maxScale = maxOld; maxOld = null; stats.max = cam0.maxScale;
    if (cam0.scale > cam0.maxScale) { cam0.stop?.(); cam0.scale = cam0.maxScale; cam0.clamp?.(); app.requestDraw?.(); }
  }
  // the waterways around the view, rebuilt as the view moves on or finer ground comes in
  let wwData = null, wwLoad = null, wwKey = "", wwAt = 0;
  const WW_R = 14; // map units around the view's centre
  function waterways(cam, v, tn) {
    if (!W) return;
    if (!wwData) {
      wwLoad ??= app.loadData("sacred_rivers").then(async (R) => {
        if (!R) return;
        const parts = await Promise.all(Object.entries(R.parts || {}).map(([c, f]) => app.loadData(f.replace(/\.json$/, "")).then((d) => [c, d?.lines || []], () => [c, []])));
        wwData = { ...R.lines, ...Object.fromEntries(parts) };
      }).catch(() => { wwLoad = null; });
      return;
    }
    const key = `${Math.round(cam.x / 4)},${Math.round(cam.y / 4)},${W.stream.stats.tiles},${v.rivers},${v.waterways},${cam.scale >= 100}`;
    if (key === wwKey || tn - wwAt < 1500) return;
    wwKey = key; wwAt = tn;
    const S = W.stream, fx = W.frame.x, fy = W.frame.y, list = [];
    for (const [cls, lines] of Object.entries(wwData)) {
      if (!WATERWAY_M[cls] || !v[WATERWAY_ON[cls]] || cam.scale < WATERWAY_MIN[cls]) continue; // (the small streams and ditches only close up)
      for (const l of lines) {
        const p = decodePath(l, 1);
        let near = false;
        for (let i = 0; i < p.length && !near; i += 2) near = Math.abs(p[i] - cam.x) < WW_R && Math.abs(p[i + 1] - cam.y) < WW_R;
        if (!near) continue;
        // smoothed (two corner-cutting passes: the data's 100 m steps read as a channel's bends), then laid every ≤ 40 m
        let q = Array.from(p);
        for (let k = 0; k < 2; k++) { const o = [q[0], q[1]]; for (let i = 0; i + 3 < q.length; i += 2) o.push(0.75 * q[i] + 0.25 * q[i + 2], 0.75 * q[i + 1] + 0.25 * q[i + 3], 0.25 * q[i] + 0.75 * q[i + 2], 0.25 * q[i + 1] + 0.75 * q[i + 3]); o.push(q[q.length - 2], q[q.length - 1]); q = o; }
        const P = [];
        for (let i = 0; i + 1 < q.length; i += 2) {
          const n = i + 3 < q.length ? Math.max(1, Math.ceil((Math.hypot(q[i + 2] - q[i], q[i + 3] - q[i + 1]) * M) / 40)) : 1;
          for (let k = 0; k < n; k++) {
            const x = q[i] + ((q[i + 2] ?? q[i]) - q[i]) * (k / n), y = q[i + 1] + ((q[i + 3] ?? q[i + 1]) - q[i + 1]) * (k / n);
            const h = S.heightAt((x - fx) * M, (fy - y) * M);
            if (h == null) { if (P.length > 5) list.push([Float32Array.from(P), WATERWAY_M[cls], LINE_LIFT]); P.length = 0; continue; }
            P.push((x - fx) * M, h, (y - fy) * M);
          }
        }
        if (P.length > 5) list.push([Float32Array.from(P), WATERWAY_M[cls], LINE_LIFT]);
      }
    }
    if (W.ww) { W.holder.remove(W.ww); W.ww.geometry.dispose(); W.ww = null; }
    if (!list.length) return;
    W.ww = new Mesh(W.stripGeo(list), W.wwMat);
    W.ww.renderOrder = 1; W.holder.add(W.ww);
    kick();
  }
  /** The share (0..1) of the view's own land (the country's hexes; the sea and abroad show the 2D map) with a built
   *  tile under it, on a 12 × 8 grid of points (ascending the screen too: what rises into view from below). */
  function coverage(cam) {
    const w = app.w, g = w?.grid, own = w?.raw?.owner;
    if (!W || !g || !own) return 0;
    let n = 0, k = 0;
    for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) {
      const x = cam.x + ((i + 0.5) / 12 - 0.5) * (cam.w / cam.scale), y = cam.y + ((j + 0.5) / 8 - 0.5) * (cam.h / cam.scale), c = g.cellAt(x, y);
      if (!(c >= 0 && own[c] >= 0)) continue;
      n++; if (W.stream.heightAt((x - W.frame.x) * M, (W.frame.y - y) * M) != null) k++;
    }
    return n ? k / n : 1;
  }
  /** The base-relative height (map units, × the tilt) of the drawn ground under map point (x, y): the figures' lift. */
  function groundUnits(x, y) {
    if (!W || W.base == null || !stats.q) return 0;
    const h = W.stream.heightAt((x - W.frame.x) * M, (W.frame.y - y) * M);
    return h == null ? 0 : ((h - W.base) / M) * (stats.q / OBLIQUE); // (layer.js: map units, drawn at the tilt OBLIQUE)
  }
  /** The height (m over the base) the 2.5D view draws map point (x, y) at, or 0 (ext/atlas25d lift: labels, icons). */
  function heightAt(x, y) {
    if (!W || W.base == null) return 0;
    const h = W.stream.heightAt((x - W.frame.x) * M, (W.frame.y - y) * M);
    return h == null ? 0 : h - W.base;
  }

  // the one lift helper (app.lift): how far up the screen the drawn ground at map point (x, y) is, in map units; the
  // static map's labels and icons (render/map.js toScreen) stand on it, and its hit test (main.js hitLayer) asks
  // ground(): the map point whose lifted label is under the pointer (a fixed point: the lift varies slowly)
  const lift = (x, y) => (stats.q > 0 ? liftOf(heightAt(x, y), stats.q) : 0);
  lift.ground = (x, y) => { let g = y; if (stats.q > 0) for (let i = 0; i < 4; i++) g = y + lift(x, g); return [x, g]; };
  let liftSig = "";
  function relabel(cam) { // the static map's labels again once the tilt or the base settled somewhere new
    const sig = stats.q > 0 ? `${stats.q.toFixed(2)},${Math.round(stats.base / 5)}` : "";
    if (sig === liftSig || cam.moving) return;
    liftSig = sig; app.lift = sig ? lift : null; app.invalidate?.();
  }

  // a device too slow, the role-play or A1 opening, an idle half-minute: the world goes (the layer's renderer stays
  // twofive's; A1 builds into it, then twofive releases it)
  // covered: the world goes at once, before the role-play or A1 builds; uncovered, it is built again only after a quiet
  // moment (QUIET_MS: the idle collector takes the other view's freed world first, so the two never add up)
  let quietUntil = 0;
  // (A1 opening, "twofive-street": the street-tile cache goes too, ~7 MB on the phone; the city loads its own, and back
  // at the band they come again from the archive; the country tiles stay, < 1 MB, the band's ground comes back from them)
  Mo.releasable?.({ id: "atlas25d", release: (who) => { const had = !!W; drop(true); if (who === "twofive-street") import("../game/detail/tiles.js").then((m) => m.forget()); return had; }, restore() { quietUntil = performance.now() + QUIET_MS; setTimeout(() => app.requestDraw?.(), QUIET_MS + 20); } });
  const poll = setInterval(() => {
    const tf = app.twofive;
    if (!W) return;
    const a1 = !!tf?.street || tf?.stats.a1 === "loading";
    const idle = performance.now() - usedAt;
    if (a1 || Mo.paused()) drop(true); // (covered: the map's last frame holds; back at this zoom, built again)
    else if (idle > IDLE_MS || (cam0.scale < 30 && idle > 3000)) drop();
  }, 1000);
  void poll;

  // the cue while the band's world loads at the old max (a link's closer zoom waits for it there; a wheel stops there):
  // never held at 40 with no sign; its progress is the view's tiles in
  let cueEl = null;
  function cue(on, pct) {
    if (!on) { if (cueEl && !cueEl.hidden) cueEl.hidden = true; return; }
    if (!cueEl) {
      cueEl = document.createElement("div"); cueEl.className = "a25-cue"; cueEl.setAttribute("role", "status");
      cueEl.style.cssText = "position:fixed;left:50%;bottom:calc(72px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:30;pointer-events:none;white-space:nowrap;"
        + "padding:6px 14px;border-radius:16px;background:rgba(8,12,18,.86);border:1px solid rgba(201,164,92,.55);color:#f3e6c4;font:13px var(--sans,sans-serif)";
      document.body.append(cueEl);
    }
    const txt = t("Loading the 2.5D view… {pct}%", { pct: Math.round(pct / 10) * 10 });
    if (cueEl.textContent !== txt) cueEl.textContent = txt;
    cueEl.hidden = false;
  }
  app.atlas25dCue = () => (cueEl && !cueEl.hidden ? cueEl.textContent : "");

  Mo.register({
    id: "atlas25d", z: 94, belowLabels: true,
    active: () => performance.now() < kickUntil && !Mo.idle,
    draw(ctx, cam, _app, f) {
      const tf = app.twofive, layer = tf?.layer ?? null, tn = performance.now();
      stats.q = 0; stats.alpha = 0;
      cue(!stats.why && maxOld == null && cam.scale >= OLD_MAX * 0.95 && tf?.stats.mode === "models" && !tf.street, W ? (100 * stats.tiles) / Math.max(1, stats.tiles + stats.queued) : 0);
      if (stats.why === "slow" || !tf || tf.street || tf.stats.a1 === "loading") { if (W) drop(true); return; }
      if (layer !== L) { drop(true); L = layer; } // (A1 closed, or a lost context: built again on the new one)
      if (W || maxOld == null || !(stats.why || tf.stats.why)) noW = 0; else if (!noW) noW = tn; else if (tn - noW > 5000) unmax(); // (no world to come back, a weak or failed renderer: the 2D map's limit)
      if (!L || cam.scale < 30) return; // (out of the band: the world goes after a few seconds, the poll above)
      usedAt = tn;
      if (!W && tn < quietUntil) return;
      if (!W) { building ??= build(L).catch((e) => { stats.why = "failed"; console.warn("atlas25d: world", e); }).finally(() => { building = null; }); return; }
      const v = switches(tn);
      if (`${v.streets}` !== opts) { drop(true); return; } // (the street tiles' switch: built again with or without them)
      const st = W.stream, dt = Math.min(0.1, (tn - (lastT || tn)) / 1000); lastT = tn;
      if (Math.hypot(cam.x - W.frame.x, cam.y - W.frame.y) > REFRAME) { W.frame = { x: cam.x, y: cam.y }; st.setFrame(W.frame, 0, 0); W.A[4] = W.frame.x; W.A[5] = W.frame.y; wwKey = ""; wwAt = 0; }
      st.update(cam.x, cam.y, "walk");
      waterways(cam, switches(tn), tn);
      stats.tiles = st.stats.tiles; stats.queued = st.stats.queued; stats.detail = st.detail?.count ?? 0;
      if (!readyAt && stats.tiles && !stats.queued) readyAt = tn;
      if (!readyAt) { kick(); return; }
      max(); // (the zoom on past the old max: the world is in)
      // the base: the ground under the view's centre, eased (that ground lies exactly on the 2D map)
      const h = st.heightAt((cam.x - W.frame.x) * M, (W.frame.y - cam.y) * M);
      if (h != null) { W.base = W.base == null ? h : W.base + (h - W.base) * Math.min(1, dt * 4); if (Math.abs(h - W.base) > 0.5) kick(); }
      stats.base = W.base ?? 0;
      // the world shows only where it is in: its alpha follows the share of the view's land with a tile under it (an
      // unloaded world never shows; the 2D map stays meanwhile), eased so it never pops
      if (tn - coverAt > 250) { coverAt = tn; stats.cover = coverage(cam); }
      const want = stats.cover >= COVER_MIN || (ready > 0.5 && stats.cover >= 0.7) ? 1 : 0; // (hysteresis: a finer tile replacing a coarser one leaves a brief gap; the shown world does not flicker out for it)
      ready += (want - ready) * Math.min(1, dt * 5); if (Math.abs(want - ready) > 0.01) kick(); else ready = want;
      const q = tiltOf(cam.scale), a = alphaOf(cam.scale) * ready;
      if (a <= 0.01 || W.base == null) { relabel(cam); return; }
      stats.q = q; stats.alpha = a;
      relabel(cam);
      for (const g of st.root.children) for (const m of g.isMesh ? [g] : g.children) {
        const p = m.userData.part;
        if (!p) continue;
        m.visible = v[p] !== false;
        if (p[0] === "l" && m.position.y !== LINE_LIFT) { m.position.y = LINE_LIFT; m.updateMatrix(); } // (over the finer terrain they were not draped on: unbroken rivers and canals)
      }
      W.holder.position.y = -W.base;
      // the camera: the map's view, plan-oblique
      // (the eye: far up the view's ray over the centre, for the ground's shading: water, distance)
      const n = Math.hypot(1, q), ex = (cam.x - W.frame.x) * M, ey = EYE / n, ez = (cam.y - W.frame.y) * M + (EYE * q) / n;
      viewMatrix({ x: cam.x, y: cam.y, scale: cam.scale, w: cam.w, h: cam.h }, W.A, q, W.mat);
      const P = W.mat; for (let r = 0; r < 4; r++) P[12 + r] += P[r] * ex + P[4 + r] * ey + P[8 + r] * ez; // (× translate(eye): the camera stands there)
      W.camera.position.set(ex, ey, ez);
      W.camera.projectionMatrix.fromArray(P); W.camera.projectionMatrixInverse.copy(W.camera.projectionMatrix).invert();
      // the sun of the hour at the view (as twofive's layer); at night dim (it draws over the map's night shade)
      const [lon, lat] = mapToLonLat(cam.x, cam.y), now = app.daynight?.now?.() ?? Date.now(), ss = sunState(now), elev = elevationAt(lat, lon, ss);
      const d = sunDir(elev, azimuthAt(lat, lon, ss)), day = Math.max(0, Math.min(1, (elev + 4) / 10)), dark = 1 - 0.72 * nightness(elev);
      W.sun.position.set(d[0] * 1000, d[1] * 1000, d[2] * 1000); W.sun.target.position.set(0, 0, 0);
      W.sun.intensity = (0.45 + 1.35 * day) * dark; W.hemi.intensity = (0.7 + 0.25 * day) * dark;
      W.sun.color.set(day > 0.5 ? 0xffffff : NIGHT);
      const t0 = performance.now();
      L.renderer.render(W.scene, W.camera);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = a;
      ctx.drawImage(L.canvas, 0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.restore();
      stats.ms = performance.now() - t0; stats.mode = "world";
      // a device too slow for it: the 2D map (and its own zoom limit) for the rest of the visit
      times.push(stats.ms); if (times.length > SLOW_N) times.shift();
      if (phone && !forced && times.length === SLOW_N && [...times].sort((x, y) => x - y)[SLOW_N >> 1] > SLOW_MS) { stats.why = "slow"; drop(); }
      void f;
    },
  });

  // the models of the catalog's archetypes in WORLD_DOMAINS (the catalog registers its domains as layers load them)
  // (the domains registered here too: a layer may place a catalog model without having loaded its domain's rows)
  let still = new Set(), stillAt = 0;
  // only what the world draws itself steps aside (zoom brief, owner 2026-12-06: the band kept no boats, stalls or vendors'
  // things at all): its buildings, structures and plants, and of the props the street tiles' mapped furniture (prop.street,
  // prop.sign: detail/draw.js); the world is built without life (life: false), so boats and the stalls, carts and wares of
  // the life stay, true size (twofive/run.js isTrue) or on the law
  const drawnByWorld = (a) => a.domain !== "vessel" && (a.domain !== "prop" || /^prop\.(street|sign)\./.test(a.id));
  loadCatalog().then(() => Promise.all(WORLD_DOMAINS.map((d) => loadDomain(d).catch(() => null)))).then(() => { stillAt = 0; app.requestDraw?.(); }).catch(() => {});
  const stillSet = () => {
    const tn = performance.now();
    if (tn - stillAt > 1000) { stillAt = tn; still = new Set(WORLD_DOMAINS.flatMap((d) => archetypesOf(d)).filter(drawnByWorld).flatMap((a) => [a.visual?.model ?? visualOf(a.id)?.model].flat()).filter(Boolean)); } // (every variant a kind's model list holds)
    return still;
  };
  /** twofive's sticker seam: should this figure ({asset, unit}, models.js) step aside for the world? Map-symbol
   *  buildings and plants (unit "h") and the catalog's buildings, structures and plants, once the world is drawn. */
  const aside = (m) => stats.alpha > 0.5 && (m.unit === "h" || stillSet().has(m.asset));

  app.atlas25d = {
    stats, heightAt, tiltOf, bandOf, alphaOf, aside,
    /** The tilt now (0 off the band or with no world drawn). */
    get q() { return stats.q; },
    /** A1's first pitch for this tilt (rad): a perspective camera pitched atan(1 / q) shows heights q × the ground. */
    pitch: () => (stats.q > 0.05 ? Math.atan(1 / stats.q) : undefined),
    get world() { return W; },
    drop,
  };
}
const NIGHT = new Color(0.62, 0.7, 0.95);
