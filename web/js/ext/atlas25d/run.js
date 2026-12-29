// The intermediate 2.5D atlas (owner, 2026-11-30 / 2026-12-01 option B): the map stays the 2D map up to its old closest
// zoom (OLD_MAX); past it the map zooms on to MAX_25 and tilts, over the band, into a plan-oblique orthographic view: the
// C14 street tiles (real buildings with heights, streets, windows) and the landmark models, the role-play's own
// modules, stand on the 2D map, which stays the ground everywhere. So the countryside, where there is no street tile, is
// the 2D map as at the closest city zoom (its fields, trees, roads, water, houses), and no colour changes on the way in.
// (Until 2026-12-24 the country stream's terrain replaced the map there: without street tiles a bare grey-green plane.)
// One engine: the 2.5D layer's renderer and canvas (ext/twofive, layer.js), which A1 (twofive/street.js) also builds the
// 3D street into; two cameras: this plan-oblique one (twofive/proj.js: the ground lies exactly on the 2D map, height
// rises straight up the screen by q × the scale, so the map's pan, zoom, labels, hover and click are unchanged) and
// A1's perspective one, whose flight starts at this tilt's pitch (pitch()).
// The tilt q eases from 0 to OBLIQUE (the figures' own, ~51°) over the band: flat at its start, no pop. The world draws
// at z 94, under the map's labels (belowLabels) and the 2.5D figures (z 95). Nothing of it exists below the band, on a
// device without WebGL 2 or one the 2.5D layer found too slow (its baked sprites then, and the 2D map's own zoom limit).
import { Scene, Group, Camera, DirectionalLight, HemisphereLight, Color } from "../../vendor/three/three.module.js";
import { obliqueMatrix, sunDir, azimuthAt, OBLIQUE } from "../twofive/proj.js";
import { NIGHT_A, sunState, elevationAt, nightness, warmth, mapToLonLat } from "../daynight/sun.js";
import { archetypesOf, visualOf, loadCatalog, loadDomain } from "../../core/entities.js";
import { litShare } from "../world/built.js";
import { SEEN } from "../../render/art/improvements.js";
import { t } from "../../i18n.js";
import { createRim, N } from "./rim.js";

export const OLD_MAX = 40, MAX_25 = 160; // css px per map unit (200 m): the 2D map's closest zoom, the 2.5D band's
export const BAND = [OLD_MAX, 150]; // the tilt eases in over this zoom range (log scale), full past it
const M = 200; // m per map unit
const H_SPAN = 4000; // m: the depth range above and below the base (Fansipan 3,143 m over a valley at 0)
const EYE = 3000; // m: the eye's distance up the view's ray (shading only: an orthographic view)
const REFRAME = 60;
// the street tiles drawn: the whole view's, not a walker's ring (its edge stood inside the view: the city ended on a
// straight line), up to a 1440 × 900 view at s 54, where the world is whole
const REACH = [14, 9];
// its street tiles' carriageways and sidewalks drawn this much wider than true (zoom brief: at s 160 a true street is a
// thin line; the 2D map's roads are drawn up to 2× too, core/scale.js roadGrowth); its lanes carry vehicles that much bigger
export const ROAD_K = 1.6;
const DETAIL_WAIT_MS = 15000, LEAD_S = 2;
const EARLY_MS = 25000, QUIET_MS = 2000, IDLE_MS = 30000, SLOW_MS = 14, SLOW_N = 40;
const STREETS = "streets"; // the C14 street tiles (OSM buildings and streets)
// the catalog's domains the world itself draws (its houses and structures): their map symbols step aside in
// the band (the moving and living figures stay)
const WORLD_DOMAINS = ["building", "structure", "vessel", "prop"]; // (the domains whose rows the step-aside reads: drawnByWorld below picks what the world draws itself)

const smooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
/** Band position 0..1 of a zoom (css px per map unit). */
export const bandOf = (s) => Math.max(0, Math.min(1, Math.log(s / BAND[0]) / Math.log(BAND[1] / BAND[0])));
/** The tilt (height px per ground px at the same scale) at zoom s: 0 up to the old max, OBLIQUE past the band. */
export const tiltOf = (s) => OBLIQUE * smooth(bandOf(s));
/** The world's opacity at zoom s: its blocks take the map's flat houses' place from 44 to 66, in the map's own roof colours (toneOf). */
export const alphaOf = (s) => smooth(Math.log(s / 44) / Math.log(66 / 44));
/** How much the world's own ground (its picture, water, streets) covers the 2D map's at zoom s: the map lies exactly under it
 *  and shows alone up to 48; from there the true street takes over, step by step (render/art/improvements.js paving: the same scales). */
export const groundOf = (s) => smooth(Math.log(s / 48) / Math.log(150 / 48));
/** How much its blocks wear the map's roof colours at zoom s: wholly till they have taken over, their own plaster at the end (detail/draw.js mapTone). */
export const toneOf = (s) => 1 - smooth(Math.log(s / 60) / Math.log(150 / 60));
/** The look (tilt, colours, ground) goes over in its own time, SWEEP s for the whole band: a wheel that runs through it in half a second
 *  put the whole change into one picture. No picture moves it by more than 0.15 s of that. */
export const SWEEP = 3.5;
export const lookNext = (look, scale, dt) => Math.min(scale, Math.max(look, OLD_MAX) * (MAX_25 / OLD_MAX) ** (Math.min(dt, 0.15) / SWEEP));
/** Fills out (column-major 4×4) for the plan-oblique view: twofive's matrix, its depth over ±H_SPAN m. */
export function viewMatrix(cam, A, q, out = new Array(16)) {
  obliqueMatrix(cam, A, out, q);
  out[6] = -1 / H_SPAN; out[14] = 0; // (clip z = −height / H_SPAN: the higher point is the nearer, as in obliqueMatrix)
  return out;
}

export function start(app) {
  const rim = createRim(); let cut = null, mid = 1, edge = 0; // (edge: how much the flat map in view beside it gives it its own light)
  const Mo = app.motion, cam0 = app.cam;
  if (!Mo || !cam0 || app.atlas25d) return;
  const forced = new URLSearchParams(location.search).get("twofive") === "1"; // (?twofive=1, as twofive: the world even where it is slow; tests)
  const stats = { mode: "off", why: "", tiles: 0, queued: 0, detail: 0, ms: 0, q: 0, alpha: 0, base: 0, max: cam0.maxScale };
  let look = 0, sudden = false; // (look: the zoom whose look is shown)
  let lead = [0, 0], leadAt = 0, leadX = 0, leadY = 0;
  let lookT = 0; const at0 = (cam) => cam.link && cam.link.x === cam.x && cam.link.y === cam.y && cam.link.s >= cam.scale; // (a link's view opens as it is)
  let ready = 0, W = null, noW = 0, building = null, L = null, usedAt = 0, kickUntil = 0, lastT = 0, readyAt = 0, opts = true, maxOld = null;
  const times = [];
  const kick = () => { kickUntil = performance.now() + 1000; app.requestDraw?.(); };
  if (!app.twofive) import("../twofive/run.js").then((m) => { m.start(app); app.requestDraw?.(); }).catch((e) => { stats.why = "no 2.5D layer"; console.warn("atlas25d", e); });

  const on = (id) => { const x = app.ui?.mapToggles?.().find((y) => y.id === id); return x ? !!x.on : true; };
  let streetsOn = true, onAt = 0;
  const streets = (tn) => { if (tn - onAt > 500) { onAt = tn; streetsOn = on(STREETS); } return streetsOn; };

  // the share of a kind of building's windows lit at the map's hour: shops to 22:00, offices to about 20:00, homes by litShare
  let hr = 12;
  const windows = (kind) => (kind === "shop" ? (hr > 6 && hr < 21.5 ? 0.95 : 0.15) : kind === "glass" ? (hr > 6 && hr < 18.5 ? 0.9 : hr >= 18.5 && hr < 23 ? 0.9 - (hr - 18.5) * 0.18 : 0.06) : litShare(hr));

  async function build(layer) {
    const S = await import("../game/stream.js");
    if (L !== layer || W) return;
    const scene = new Scene(), holder = new Group(), camera = new Camera();
    const sun = new DirectionalLight(0xffffff, 2.4), hemi = new HemisphereLight(0xf2efe6, 0x8c8270, 1.1); // (a neutral sky light: the map's own colours, no blue cast)
    scene.add(holder, sun, sun.target, hemi);
    const facade = { emissiveIntensity: 0 }; // (MAT.SHOP's place in the role-play's look: its windows' light)
    const frame = { x: cam0.x, y: cam0.y };
    opts = streets(performance.now());
    const near = () => (cam0.link?.x === cam0.x && cam0.link.y === cam0.y ? Math.max(cam0.scale, Math.min(cam0.link.s, MAX_25)) : cam0.scale); // (a link that waits to go closer needs the closer view's tiles)
    const stream = S.createStream({ scene: holder, look: { facadeMats: [facade] } }, { frame, base: 0, half: 0, kick, life: false, cover: false, flat: true, water: false, windows, detail: opts, roadK: ROAD_K, paint: true, hurry: () => !ready && cam0.scale >= 30 && (!early || performance.now() > early - EARLY_MS + 800), /* (on the street's way up: once its camera has set out) */
      reach: () => { const rx = Math.min(REACH[0], cam0.w / near() / 2 + 1 + Math.abs(lead[0])), ry = Math.min(REACH[1], cam0.h / near() / 2 + 2 + Math.abs(lead[1])); return [rx, ry, Math.hypot(rx, ry)]; } });
    for (const c of stream.root.children) if (c.userData.part === "sea") c.visible = false; // (the map's own sea)
    W = { facade, scene, holder, camera, sun, hemi, stream, frame, A: [1 / M, 0, 0, -1 / M, frame.x, frame.y], mat: new Array(16) };
    app.twofive?.hold("atlas25d", true);
  }
  function drop(keepMax = false) {
    if (W) { app.game?.mode?.keepPrograms?.(L?.renderer); /* (its shaders stay for the way back from the street: compiled again, the first picture stood 1.6 s) */ W.stream.dispose(); W.scene.clear(); W = null; making.list = []; }
    app.twofive?.hold("atlas25d", false);
    readyAt = 0; ready = 0; look = 0; SEEN.s = Infinity; times.length = 0; stats.mode = "off"; stats.q = 0; stats.tiles = stats.queued = stats.detail = 0;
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
    if (k && Math.min(k.s, cam0.maxScale) > cam0.scale && // (not k.s: a link past the limit asked for a picture every frame for ever)
      Math.abs(cam0.x - k.x) + Math.abs(cam0.y - k.y) < 1e-6) { cam0.stop?.(); cam0.scale = Math.min(k.s, cam0.maxScale); cam0.clamp?.(); app.requestDraw?.(); }
  }
  function unmax() {
    if (maxOld == null) return;
    cam0.maxScale = maxOld; maxOld = null; stats.max = cam0.maxScale;
    if (cam0.scale > cam0.maxScale) { cam0.stop?.(); cam0.scale = cam0.maxScale; cam0.clamp?.(); app.requestDraw?.(); }
  }
  // a device too slow, the role-play or A1 opening, an idle half-minute: the world goes (the layer's renderer stays
  // twofive's; A1 builds into it, then twofive releases it)
  // covered: the world goes at once, before the role-play or A1 builds; uncovered, it is built again only after a quiet
  // moment (QUIET_MS: the idle collector takes the other view's freed world first, so the two never add up)
  // under the street's way up: once its tiles are in, the world's shaders are made beside the frame, then its pictures go to the graphics one a turn
  // (all in the first picture: 2.3 s at Tôn Thất Thiệp)
  function warm() {
    if (W.warm === true || W.asked < 10 || (opts && W.stream.detail?.waiting !== 0)) return;
    const R = L.renderer, w = W;
    if (!W.warm) {
      const mats = new Set(); W.scene.traverse((o) => { for (const m of [o.material].flat()) if (m) mats.add(m); });
      W.warm = { made: false, pics: [...new Set([...mats].flatMap((m) => Object.values(m).filter((x) => x?.isTexture && x.image && x.version)))] };
      const ok = () => { if (w.warm) w.warm.made = true; };
      L.own?.(); if (R.extensions.has("KHR_parallel_shader_compile")) R.compileAsync(W.scene, W.camera).then(ok, ok); else ok();
    } else if (W.warm.made) { const pic = W.warm.pics.pop(); if (pic) R.initTexture(pic); else W.warm = true; }
  }
  // What the world adds is made ready out of sight before it shows: its shaders beside the frame, one picture a frame, then its shapes a few a
  // frame (all in the first draw it held the map up for 100 to 700 ms at the tilt). Until then it lies on a layer the camera does not see.
  const HID = 5, WARM_MS = 8;
  const making = { list: [], pics: [], made: false, n: 4 }; // (n: how many shapes the next frame takes)
  function readying(R, at_once) {
    if (!making.list.length) {
      W.scene.traverse((o) => { if (o.material && !o.userData.shown25) { o.userData.shown25 = 1; if (!at_once && o.layers.test(W.camera.layers)) { o.layers.disable(0); o.layers.enable(HID); making.list.push(o); } } });
      if (!making.list.length) return false;
      making.made = false; making.pics = [...new Set(making.list.flatMap((o) => [o.material].flat()).flatMap((m) => Object.values(m).filter((x) => x?.isTexture && x.image && x.version)))];
      const w = W, ok = () => { if (W === w) { making.made = true; kick(); } };
      // (without the extension nothing is made beside the frame: then each shape brings its shader when its turn comes)
      if (R.extensions.has("KHR_parallel_shader_compile")) R.compileAsync(W.scene, W.camera).then(ok, ok); else making.made = true;
    }
    if (!making.made) return true;
    const pic = making.pics.pop();
    if (pic) { R.initTexture(pic); return true; }
    for (const o of making.list.splice(0, making.n)) { o.layers.enable(0); o.layers.disable(HID); }
    return making.list.length > 0;
  }
  let quietUntil = 0, early = 0; // (early: until when a world built under the street's way up stays though the map is covered, come())
  // (A1 opening, "twofive-street": the street-tile cache goes too, ~7 MB on the phone; the city loads its own, and back
  // at the band they come again from the archive; the country tiles stay, < 1 MB, the band's ground comes back from them)
  Mo.releasable?.({ id: "atlas25d", release: (who) => { const had = !!W; drop(true); if (who === "twofive-street") import("../game/detail/tiles.js").then((m) => m.forget()); return had; }, restore() { if (early) { app.requestDraw?.(); return; } quietUntil = performance.now() + QUIET_MS; setTimeout(() => app.requestDraw?.(), QUIET_MS + 20); } });
  let polled = performance.now();
  const poll = setInterval(() => {
    const tf = app.twofive;
    const now = performance.now(); if (now - polled > 4000) usedAt = now; polled = now; // (the page itself stood still: not an idle map)
    const idle = cam0.scale >= 30 && /building|ready/.test(app.seam?.state) ? 0 : now - usedAt; // (the street is built under this view: it stays, and with it a step down already asked for)
    if (!W) { if (cam0.scale < 30 && idle > 3000) unmax(); return; } // (let go by a switch and zoomed out before it was built again: the limit stayed at 160 with no world)
    const a1 = !!tf?.street || tf?.stats.a1 === "loading";
    if (a1 || (Mo.paused() && now > early)) { early = 0; drop(true); } // (covered: the map's last frame holds; back at this zoom, built again)
    else if (idle > IDLE_MS || (cam0.scale < 30 && idle > 3000)) drop();
  }, 1000);
  void poll;

  // the sign while the band's world loads over the flat map (ext/loadsign.js); its progress is the view's tiles in
  let said = "";
  function cue(on, pct) {
    if (!on && !said) return;
    said = on ? t("Loading the 2.5D view… {pct}%", { pct: Math.round(pct / 10) * 10 }) : "";
    import("../loadsign.js").then((m) => m.report("view", on ? { share: pct / 100, place: t("the 2.5D view") } : null));
  }
  app.atlas25dCue = () => said;

  Mo.register({
    id: "atlas25d", z: 94, belowLabels: true,
    active: () => performance.now() < kickUntil && !Mo.idle,
    draw(ctx, cam, _app, f) {
      const tf = app.twofive, layer = tf?.layer ?? null, tn = performance.now();
      stats.q = 0; stats.alpha = 0;
      cue(!stats.why && ready < 0.5 && cam.scale >= OLD_MAX * 0.95 && tf?.stats.mode === "models" && !tf.street, W ? (100 * stats.tiles) / Math.max(1, stats.tiles + stats.queued) : 0);
      if (stats.why === "slow" || !tf || tf.street || tf.stats.a1 === "loading") { if (W) drop(true); return; }
      if (layer !== L) { drop(true); L = layer; } // (A1 closed, or a lost context: built again on the new one)
      if (W || maxOld == null || !(stats.why || tf.stats.why)) noW = 0; else if (!noW) noW = tn; else if (tn - noW > 5000) unmax(); // (no world to come back, a weak or failed renderer: the 2D map's limit)
      if (!L || cam.scale < 30) return; // (out of the band: the world goes after a few seconds, the poll above)
      usedAt = tn;
      if (!stats.why && !tf.stats.why) max(); // (the zoom goes on past the old max at once, over the map's own streets and houses, while the world comes in: it stood still at 40 for as long as that took)
      if (!W && tn < quietUntil) return;
      if (!W) { building ??= build(L).catch((e) => { stats.why = "failed"; console.warn("atlas25d: world", e); }).finally(() => { building = null; }); return; }
      if (streets(tn) !== opts) { drop(true); return; } // (the street tiles' switch: built again with or without them)
      const st = W.stream, dt = Math.min(0.1, (tn - (lastT || tn)) / 1000); lastT = tn;
      if (Math.hypot(cam.x - W.frame.x, cam.y - W.frame.y) > REFRAME) { W.frame = { x: cam.x, y: cam.y }; st.setFrame(W.frame, 0, 0); W.A[4] = W.frame.x; W.A[5] = W.frame.y; }
      // a moving map loads ahead of itself: what it will show in LEAD_S at this pace (a square of the way at most)
      if (tn - leadAt > 200) { const k = (LEAD_S * 1000) / (tn - leadAt); lead = tn - leadAt > 1000 ? [0, 0] : [cam.x - leadX, cam.y - leadY].map((d) => Math.max(-6, Math.min(6, d * k))); leadAt = tn; leadX = cam.x; leadY = cam.y; }
      st.update(cam.x + lead[0], cam.y + lead[1], "walk");
      const det = st.detail;
      stats.tiles = stats.detail = det?.count ?? 0; stats.queued = opts ? det?.waiting ?? 1 : 0; stats.drawn = det?.stats.drawn ?? 0;
      if (!readyAt) readyAt = tn;
      // first shown once its street tiles are in (the 2D map's streets and buildings meanwhile); then as they come
      L.own?.(); // (the shaders are made for this layer's light and colours)
      const pend = readying(L.renderer, !!early); if (pend) kick(); // (early: built on the way up from the street, whose shaders are there: whole in the first picture)
      const v0 = cam.view(), want = pend && ready < 0.5 ? 0 : !stats.queued || ready > 0.5 || det?.whole(v0.x0, v0.y0, v0.x1, v0.y1) || tn - readyAt > DETAIL_WAIT_MS ? 1 : 0;
      const whole = !!early && !!want; early = 0; if (whole) { ready = 1; stats.ahead = true; } // (built on the way up: it stands in the first picture)
      ready += (want - ready) * Math.min(1, dt * 5); if (!want || Math.abs(want - ready) > 0.01) kick(); else ready = want;
      const l0 = look; look = !want && ready < 0.5 ? Math.min(cam.scale, OLD_MAX) : sudden || at0(cam) ? cam.scale : lookNext(look, cam.scale, (tn - lookT) / 1000); lookT = tn; if (look > OLD_MAX) sudden = false;
      if (look < cam.scale || l0 !== look) kick();
      SEEN.s = look; stats.look = look; det?.veil(groundOf(look)); det?.tone(toneOf(look));
      // no square under the middle: the flat map everywhere; else the world, and its rim fades into the map (rim.js)
      const U = 4, cx = Math.floor(cam.x / U), cy = Math.floor(cam.y / U), on = !opts || !det?.bare(cx, cy) ? 1 : 0;
      mid = ready < 0.05 || whole ? on : mid + Math.sign(on - mid) * Math.min(Math.abs(on - mid), dt * 2.5); if (mid !== on) kick();
      let side = 0; if (opts && det) { const v = cam.view(); for (let y = Math.floor(v.y0 / U); y * U < v.y1; y++) for (let x = Math.floor(v.x0 / U); x * U < v.x1; x++) if (det.bare(x, y)) side = 1; }
      edge = ready < 0.05 || whole ? side : edge + Math.sign(side - edge) * Math.min(Math.abs(side - edge), dt * 1.5); if (edge !== side) kick();
      const q = tiltOf(look), a = alphaOf(look) * ready * mid * mid * (3 - 2 * mid);
      if (a <= 0.01 && !(pend && making.made)) { if (stats.whole) { stats.whole = false; app.requestDraw?.(); } return; }
      stats.q = q; stats.alpha = a;
      // the 2D map's own streets and houses stay under the view until all its squares stand (ext/world/index.js): never bare ground
      { const v = cam.view(), was = stats.whole; stats.whole = a > 0.01 && on > 0 && (was || !pend) && (!opts || !!det?.whole(v.x0, v.y0, v.x1, v.y1)); if (was !== stats.whole) app.requestDraw?.(); }
      // the camera: the map's view, plan-oblique
      // (the eye: far up the view's ray over the centre, for the ground's shading: water, distance)
      const n = Math.hypot(1, q), ex = (cam.x - W.frame.x) * M, ey = EYE / n, ez = (cam.y - W.frame.y) * M + (EYE * q) / n;
      viewMatrix({ x: cam.x, y: cam.y, scale: cam.scale, w: cam.w, h: cam.h }, W.A, q, W.mat);
      const P = W.mat; for (let r = 0; r < 4; r++) P[12 + r] += P[r] * ex + P[4 + r] * ey + P[8 + r] * ez; // (× translate(eye): the camera stands there)
      W.camera.position.set(ex, ey, ez);
      W.camera.projectionMatrix.fromArray(P); W.camera.projectionMatrixInverse.copy(W.camera.projectionMatrix).invert();
      // the sun of the hour at the view (as twofive's layer); at night dim (it draws over the map's night shade)
      const [lon, lat] = mapToLonLat(cam.x, cam.y), now = app.daynight?.now?.() ?? Date.now(), ss = sunState(now), elev = elevationAt(lat, lon, ss);
      const d = sunDir(elev, azimuthAt(lat, lon, ss)), day = Math.max(0, Math.min(1, (elev + 4) / 10)), n0 = nightness(elev), dark = 1 - 0.32 * n0;
      W.sun.position.set(d[0] * 1000, d[1] * 1000, d[2] * 1000); W.sun.target.position.set(0, 0, 0);
      W.sun.intensity = (0.75 + 1.05 * day) * dark; W.hemi.intensity = (0.9 + 0.05 * day) * dark; // (dusk is not night: as light as the 2D map's own)
      W.sun.color.set(day > 0.5 ? 0xffffff : NIGHT); W.hemi.color.set(0xf2efe6).lerp(NIGHT, n0 * 0.25); // (the map's shade is hardly blue)
      // (at night what faces up is as light as the map's own ground under its shade, as twofive's layer: a sun at the horizon
      // gives it nothing, and the zoom in jumped from a bright map to a nearly black city)
      const luma = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, up = ((2.1 + 0.4 * Math.min(1, n0 / 0.2)) * (1 - NIGHT_A * n0) ** 2.2 - W.sun.intensity * luma(W.sun.color) * Math.max(0, d[1])) / luma(W.hemi.color);
      // (a low sun likewise, while the map fades into this: at 17:12 the city went 40 of 255 darker between 54 and 95 px; by the
      // street's own zoom the light is the hour's again)
      W.hemi.intensity += Math.max(0, up - W.hemi.intensity) * Math.max(Math.min(1, n0 / 0.2), edge, 1 - Math.max(0, Math.min(1, Math.log(look / 60) / Math.log(160 / 60))));
      hr = ((now / 36e5 + 7) % 24 + 24) % 24;
      W.facade.emissiveIntensity = n0 * 1.5; // (the street tiles' windows, by the hour: detail/draw.js syncGlass)
      const t0 = performance.now();
      L.own?.(); W.stream.detail?.mask();
      L.renderer.render(W.scene, W.camera);
      if (pend) making.n = performance.now() - t0 > WARM_MS ? Math.max(1, making.n >> 1) : Math.min(64, making.n + 2);
      if (a <= 0.01) return; // (drawn out of sight: what is new is on the graphics chip now)
      if (q > 0.05) L.keepDepth?.((M * OBLIQUE) / q / H_SPAN); // (twofive's figures, next at z 95, hide behind its towers)
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const v = cam.view(), fresh = new Map((det?.fading?.() ?? []).map(([x, y, , fa]) => [`${Math.round(x / U)}/${Math.round(y / U)}`, fa])); if (fresh.size) kick();
      const x0 = Math.floor(v.x0 / U), y0 = Math.floor(v.y0 / U), m = opts ? rim(x0, y0, Math.floor(v.x1 / U), Math.floor(v.y1 / U), (x, y) => fresh.get(`${x}/${y}`) ?? (det?.shown(x, y) ? 1 : 0)) : { whole: true };
      let pic = L.canvas;
      if (!m.whole) {
        pic = cut ??= document.createElement("canvas"); if (pic.width !== L.canvas.width || pic.height !== L.canvas.height) { pic.width = L.canvas.width; pic.height = L.canvas.height; }
        const g = pic.getContext("2d"), k = (pic.width / cam.w) * cam.scale, kh = (pic.height / cam.h) * cam.scale;
        g.globalCompositeOperation = "copy"; g.drawImage(L.canvas, 0, 0); g.globalCompositeOperation = "destination-in"; g.imageSmoothingEnabled = true;
        g.drawImage(m.canvas, (x0 * U - cam.x) * k + pic.width / 2, (y0 * U - cam.y) * kh + pic.height / 2, (m.canvas.width / N) * U * k, (m.canvas.height / N) * U * kh);
        const [rgb, wa] = warmth(elev, lon, ss); if (wa * edge > 0.004) { g.globalCompositeOperation = "source-atop"; g.globalAlpha = wa * edge * (1 - NIGHT_A * n0); g.fillStyle = `rgb(${rgb})`; g.fillRect(0, 0, pic.width, pic.height); g.globalAlpha = 1; }
      }
      ctx.globalAlpha = a; ctx.drawImage(pic, 0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.restore();
      stats.ms = performance.now() - t0; stats.mode = "world";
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
  const aside = (m) => stats.alpha > 0.5 && stats.drawn > 0 && (m.unit === "h" || stillSet().has(m.asset));

  app.atlas25d = {
    stats, tiltOf, bandOf, alphaOf, aside, roadK: ROAD_K, limit: MAX_25,
    /** The tilt now (0 off the band or with no world drawn). */
    get q() { return stats.q; },
    /** A1's first pitch for this tilt (rad): a perspective camera pitched atan(1 / q) shows heights q × the ground. */
    pitch: () => (stats.q > 0.05 ? Math.atan(1 / stats.q) : undefined),
    get world() { return W; },
    /** Does this square fade into the flat map (whose own houses stay under it then)? */
    rims: (x, y) => { const d = W?.stream.detail; return !!d && [-1, 0, 1].some((i) => [-1, 0, 1].some((j) => d.bare(x + i, y + j))); },
    /** Does the view stand (its squares are in)? Until then the flat map shows through at any zoom. */
    get stands() { return ready > 0.5; },
    drop,
    /** Is the look at the zoom shown (the way down starts from it)? */
    get settled() { return !W || look >= cam0.scale - 0.01; },
    /** The next view is no zoom (the street's way up ends in it): its look at once. */
    settle() { sudden = true; },
    /** Is the world for the way up built (or not to be waited for)? */
    get built() { return !early || performance.now() > early || !L || W?.warm === true; },
    /** The street's way up to the camera's place has begun: the world for it is built meanwhile, on the CPU (the renderer is the street's until the map draws). */
    come() {
      early = performance.now() + EARLY_MS; stats.ahead = false;
      const step = () => {
        if (!early || !Mo.paused() || performance.now() > early || !L) return;
        if (W) { W.stream.update(cam0.x, cam0.y, "walk"); W.asked = (W.asked || 0) + 1; warm(); if (W.warm === true) app.paintAhead?.(); setTimeout(step, 30); } else { building ??= build(L).catch((e) => { early = 0; console.warn("atlas25d: world", e); }).finally(() => { building = null; }); building.then(step); }
      };
      step();
    },
  };
}
const NIGHT = new Color(0.62, 0.7, 0.95);
