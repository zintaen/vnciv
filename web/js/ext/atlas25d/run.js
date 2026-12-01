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
import { Scene, Group, Camera, DirectionalLight, HemisphereLight, Color } from "../../vendor/three/three.module.js";
import { obliqueMatrix, sunDir, azimuthAt, OBLIQUE } from "../twofive/proj.js";
import { sunState, elevationAt, nightness, mapToLonLat } from "../daynight/sun.js";
import { archetypesOf, visualOf } from "../../core/entities.js";

export const OLD_MAX = 40, MAX_25 = 160; // css px per map unit (200 m): the 2D map's closest zoom, the 2.5D band's
export const BAND = [OLD_MAX, 100]; // the tilt eases in over this zoom range (log scale), full past it
const M = 200; // m per map unit
const H_SPAN = 4000; // m: the depth range above and below the base (Fansipan 3,143 m over a valley at 0)
const EYE = 3000; // m: the eye's distance up the view's ray (shading only: an orthographic view)
const REFRAME = 60;
const LINE_LIFT = 3; // m: the country layer's roads, rail and rivers over its ground (an orthographic depth has no near-camera bias) // map units: a new frame of reference past this (small float32 numbers on the GPU)
const IDLE_MS = 30000, SLOW_MS = 14, SLOW_N = 40;
// the stream's rings for the map's view (map units; stream.js RINGS): the view's ground, not a walker's
const RINGS = {
  desk: { far: 60, split5: 25, split7: 14, treeRange: 14, houseRange: 14, fine: 4, fineCells: 256 },
  phone: null, // (the role-play's phone rings: a phone's view at the band's start is ~10 × 21 map units)
};
// the world's parts and the map switch that shows each (the ground and its tree cover are the base map: always)
const PARTS = { houses: "regions-arch", line1: "roads", line2: "rail", line3: "rivers", line4: "waterways" };
const STREETS = "streets"; // the C14 street tiles (OSM buildings and streets)
// the catalog's domains the world itself draws (its houses, structures and plants): their map symbols step aside in
// the band (the moving and living figures stay)
const WORLD_DOMAINS = ["building", "structure", "flora"];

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
  const stats = { mode: "off", why: "", tiles: 0, queued: 0, detail: 0, ms: 0, q: 0, alpha: 0, base: 0, max: cam0.maxScale };
  let W = null, noW = 0, building = null, L = null, usedAt = 0, kickUntil = 0, lastT = 0, readyAt = 0, opts = "", maxOld = null;
  const times = [];
  const kick = () => { kickUntil = performance.now() + 1000; app.requestDraw?.(); };
  if (!app.twofive) import("../twofive/run.js").then((m) => { m.start(app); app.requestDraw?.(); }).catch((e) => { stats.why = "no 2.5D layer"; console.warn("atlas25d", e); });

  const on = (id) => { const x = app.ui?.mapToggles?.().find((y) => y.id === id); return x ? !!x.on : true; };
  let vis = {}, visAt = 0;
  function switches(tn) {
    if (tn - visAt < 500) return vis;
    visAt = tn; vis = Object.fromEntries(Object.entries(PARTS).map(([p, id]) => [p, on(id)])); vis.streets = on(STREETS);
    return vis;
  }

  async function build(layer) {
    const S = await import("../game/stream.js");
    if (L !== layer || W) return;
    const scene = new Scene(), holder = new Group(), camera = new Camera();
    const sun = new DirectionalLight(0xffffff, 2.4), hemi = new HemisphereLight(0xdfe8f2, 0x8c8270, 1.1);
    scene.add(holder, sun, sun.target, hemi);
    const frame = { x: cam0.x, y: cam0.y }, v = switches(performance.now());
    opts = `${v.streets}`;
    const stream = S.createStream({ scene: holder }, { frame, base: 0, half: 0, phone, kick, life: false, cover: false, detail: v.streets, rings: RINGS[phone ? "phone" : "desk"] || undefined });
    W = { scene, holder, camera, sun, hemi, stream, frame, base: null, A: [1 / M, 0, 0, -1 / M, frame.x, frame.y], mat: new Array(16) };
    layer.setGround?.(groundUnits);
    app.twofive?.hold("atlas25d", true);
  }
  function drop(keepMax = false) {
    if (W) { W.stream.dispose(); W.scene.clear(); W = null; }
    L?.setGround?.(null);
    app.twofive?.hold("atlas25d", false);
    readyAt = 0; times.length = 0; stats.mode = "off"; stats.q = 0; stats.tiles = stats.queued = stats.detail = 0;
    if (app.lift) { app.lift = null; liftSig = ""; app.invalidate?.(); }
    if (!keepMax) unmax(); // (A1 opening: the map stays at its zoom under the street view, and comes back there)
  }
  // the zoom past the old max, only while the world can draw (the 2D map's limit otherwise, as before)
  function max() { if (maxOld == null) { maxOld = cam0.maxScale; cam0.maxScale = Math.max(maxOld, MAX_25); } stats.max = cam0.maxScale; }
  function unmax() {
    if (maxOld == null) return;
    cam0.maxScale = maxOld; maxOld = null; stats.max = cam0.maxScale;
    if (cam0.scale > cam0.maxScale) { cam0.stop?.(); cam0.scale = cam0.maxScale; cam0.clamp?.(); app.requestDraw?.(); }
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

  let snap = null;
  function blitSnap(ctx, cam) {
    const [x, y, sc, a] = snap.at, k = ctx.canvas.width / cam.w, dx = (x - cam.x) * cam.scale * k, dy = (y - cam.y) * cam.scale * k, z = cam.scale / sc;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = a;
    ctx.drawImage(snap, dx + (ctx.canvas.width * (1 - z)) / 2, dy + (ctx.canvas.height * (1 - z)) / 2, ctx.canvas.width * z, ctx.canvas.height * z);
    ctx.restore();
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
  const poll = setInterval(() => {
    const tf = app.twofive;
    if (!W) return;
    const a1 = !!tf?.street; // (while A1 loads the world stays drawn: no step back to the flat map under the flight's start)
    const idle = performance.now() - usedAt;
    if (a1 || Mo.paused() || idle > IDLE_MS || (cam0.scale < 30 && idle > 3000)) drop(a1);
  }, 1000);
  void poll;

  Mo.register({
    id: "atlas25d", z: 94, belowLabels: true,
    active: () => performance.now() < kickUntil && !Mo.idle,
    draw(ctx, cam, _app, f) {
      const tf = app.twofive, layer = tf?.layer ?? null, tn = performance.now();
      stats.q = 0; stats.alpha = 0;
      if (stats.why === "slow" || !tf || tf.street) { if (W) drop(true); snap = null; return; }
      // a phone while A1 loads its city: the last frame of the world held (a picture, moved with the map), the world
      // itself let go, so the two worlds are never in a phone's heap together
      if (phone && tf.stats.a1 === "loading" && (snap || !W)) { if (snap) blitSnap(ctx, cam); return; }
      if (!tf.stats.a1) snap = null;
      if (layer !== L) { drop(true); L = layer; } // (A1 closed, or a lost context: built again on the new one)
      if (W || maxOld == null) noW = 0; else if (!noW) noW = tn; else if (tn - noW > 5000) unmax(); // (no world for a while: the 2D map's limit)
      if (!L || cam.scale < 30) return; // (out of the band: the world goes after a few seconds, the poll above)
      usedAt = tn;
      if (!W) { building ??= build(L).catch((e) => { stats.why = "failed"; console.warn("atlas25d: world", e); }).finally(() => { building = null; }); return; }
      const v = switches(tn);
      if (`${v.streets}` !== opts) { drop(true); return; } // (the street tiles' switch: built again with or without them)
      const st = W.stream, dt = Math.min(0.1, (tn - (lastT || tn)) / 1000); lastT = tn;
      if (Math.hypot(cam.x - W.frame.x, cam.y - W.frame.y) > REFRAME) { W.frame = { x: cam.x, y: cam.y }; st.setFrame(W.frame, 0, 0); W.A[4] = W.frame.x; W.A[5] = W.frame.y; }
      st.update(cam.x, cam.y, "walk");
      stats.tiles = st.stats.tiles; stats.queued = st.stats.queued; stats.detail = st.detail?.count ?? 0;
      if (!readyAt && stats.tiles && !stats.queued) readyAt = tn;
      if (!readyAt) { kick(); return; }
      max(); // (the zoom on past the old max: the world is in)
      // the base: the ground under the view's centre, eased (that ground lies exactly on the 2D map)
      const h = st.heightAt((cam.x - W.frame.x) * M, (W.frame.y - cam.y) * M);
      if (h != null) { W.base = W.base == null ? h : W.base + (h - W.base) * Math.min(1, dt * 4); if (Math.abs(h - W.base) > 0.5) kick(); }
      stats.base = W.base ?? 0;
      const q = tiltOf(cam.scale), a = alphaOf(cam.scale) * Math.min(1, (tn - readyAt) / 600);
      if (tn - readyAt < 600) kick();
      if (a <= 0.01 || W.base == null) { relabel(cam); return; }
      stats.q = q; stats.alpha = a;
      relabel(cam);
      for (const g of st.root.children) for (const m of g.children) {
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
      if (phone && tf.stats.a1 === "loading") { // (see above: this frame kept, then the world goes)
        snap = Object.assign(document.createElement("canvas"), { width: ctx.canvas.width, height: ctx.canvas.height });
        snap.getContext("2d")?.drawImage(L.canvas, 0, 0); snap.at = [cam.x, cam.y, cam.scale, a]; snap.dataset.composite = "1";
        drop(true); return;
      }
      stats.ms = performance.now() - t0; stats.mode = "world";
      // a device too slow for it: the 2D map (and its own zoom limit) for the rest of the visit
      times.push(stats.ms); if (times.length > SLOW_N) times.shift();
      if (phone && times.length === SLOW_N && [...times].sort((x, y) => x - y)[SLOW_N >> 1] > SLOW_MS) { stats.why = "slow"; drop(); }
      void f;
    },
  });

  // the models of the catalog's archetypes in WORLD_DOMAINS (the catalog registers its domains as layers load them)
  let still = new Set(), stillAt = 0;
  const stillSet = () => {
    const tn = performance.now();
    if (tn - stillAt > 1000) { stillAt = tn; still = new Set(WORLD_DOMAINS.flatMap((d) => archetypesOf(d)).map((a) => visualOf(a.id)?.model).filter(Boolean)); }
    return still;
  };
  /** twofive's sticker seam: should this figure ({asset, unit}, models.js) step aside for the world? Map-symbol
   *  buildings and plants (unit "h") and the catalog's buildings, structures and plants, once the world is drawn. */
  const aside = (m) => stats.alpha > 0.5 && (m.unit === "h" || stillSet().has(m.asset));

  app.atlas25d = {
    stats, heightAt, tiltOf, bandOf, aside,
    /** The tilt now (0 off the band or with no world drawn). */
    get q() { return stats.q; },
    /** A1's first pitch for this tilt (rad): a perspective camera pitched atan(1 / q) shows heights q × the ground. */
    pitch: () => (stats.q > 0.05 ? Math.atan(1 / stats.q) : undefined),
    get world() { return W; },
    drop,
  };
}
const NIGHT = new Color(0.62, 0.7, 0.95);
