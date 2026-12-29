// The city view and the flight down (features/flight.js opens it). Plan: the game's own renderer, scene and camera all the
// way. High up the scene's things are hidden and the far city (farcity.js) stands for them; the player is put on the chosen
// spot at once, so the world around it loads and runs while the camera is on its way; the far city dissolves into the real
// one as it comes near; the path (logic/flightpath.js) ends exactly on the third-person camera the mode has set.
import { keepPrograms } from "./mode.js";
import { Color, DoubleSide, MathUtils, MeshLambertMaterial, Raycaster, Vector2 } from "../../vendor/three/three.module.js";
import { FAIR } from "./systems/sky.js";
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import * as L from "./logic.js";
import * as P from "./logic/flightpath.js";
import { keyName, keyOf } from "./keys.js";
import { createFarCity } from "./farcity.js";
import { freshWeather, now as clockNow, rainLevel, vnHour } from "../../core/clock.js";
import { GB, HOLE } from "./world/materials.js";
import { rootedKey } from "./world/place.js";
import { FAR_LEAF } from "./assets.js";
import { woodsFromAbove } from "./detail/mask.js";
import { SURF } from "./lmdraw.js";
import { original, sweep } from "./look/shade.js";
import { sunAt } from "./systems/sky.js";
import "../../i18n/vi-flight.js";

const TONE = [0.91, 0.45, 3.84, 0.9]; // the picture's light where the map hands over (the 2.5D layer is drawn darker), the share of the way it is gone by, and both again at night (the map's night is a light one: the eye gets used to the dark all the way down)
const SAND = new Color("#a89a80"); // (the map's night is sand-coloured, the scene's blue)
const SOON = 0.3, SLOW = 30; // from this share of the way back up on it rises at this pace (s for all of it) until the map's own houses stand: it goes on, and never stops over a still picture
const SECS = 9; // the flight's length when nothing has to load
const HIGH = 4200, LOW = 700, TOP = 8000; // m from the point looked at: the first view, and how near and far it can be moved
const REAL = 1600, THROUGH = 800, SWAP = 560, HOLD = 900, NEARBY = 120, LEAVE = 110; // m: the real world is drawn below REAL (under the far city: its shaders take a second), its street tiles are shown through below THROUGH and its square below SWAP (as low as it reads well: the scene has a third of the far city's buildings); an unready place is waited for at HOLD, the last metres' own way (clear) at NEARBY; under LEAVE the last of the far city goes
const WAIT = 25; // s: a place whose streets do not come by then is landed on all the same
const DRY = new Color("#7d7a55"), WHITE = new Color(1, 1, 1), DULL = new Color().setRGB(1.05, 0.42, 0.85); // (DULL: over world/materials.js PARK it makes the far city's grass)
const LIFT = { [SURF.grass]: new Color(3, 1.15, 5), [SURF.asphalt]: new Color(3, 2.9, 2.7) }, TOLD = 0.5; // (over the scene's lawns and roads: the 2.5D map's own pale ones at the hand-over, gone by TOLD of the way)
const BLUE = new MeshLambertMaterial({ color: new Color().setRGB(0.26, 0.48, 0.51, "srgb").multiplyScalar(0.9), side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }); // the scene's river in a flight from the map, as farcity.js uBlue
BLUE.userData.look = false;
const SEA0 = BLUE.color.clone(), SEA1 = new Color().setRGB(0.27, 0.56, 0.78, "srgb").multiplyScalar(0.9);
const POOL = new Color("#ffcf90"); // (systems/lamps.js: the light under a lamp)
const WARM = new Color("#ffd9ae"); // the haze in that light
const LOWSUN = [7.4, 16.5]; // Vietnam hours of the light from above
const RISE = 0.7; // rad the first view looks down
const CSS = `
.gm.gm-aloft > :not(.gm-c, .gm-fly, .gm-loading, .gm-dialog, .gm-toast, .gm-set, .gm-top, .gm-note, .gm-srclist, style) { visibility: hidden !important; }
.gm.gm-aloft:has(> .gm-fly.map) > .gm-toast { visibility: hidden !important; }
.gm-fly { position: absolute; inset: 0; cursor: grab; touch-action: none; }
.gm-fly.drag { cursor: grabbing; } .gm-fly.going { pointer-events: none; }
.gm-fly.map .gm-flybox { display: none; } .gm-fly.map.going { pointer-events: auto; cursor: default; }
.gm-flybox { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); width: min(460px, calc(100% - 140px)); cursor: default; }
.gm-flybox input { box-sizing: border-box; width: 100%; height: 46px; padding: 0 16px; font: 15px var(--sans, system-ui); color: #f6eef2; background: rgba(8,12,22,.62); border: 1px solid rgba(246,238,242,.28); border-radius: 23px; -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px); }
.gm-flybox input::placeholder { color: #f6eef2c4; } .gm-flybox input:focus-visible { outline: 2px solid #ecd08e; outline-offset: 1px; }
.gm-flylist { margin: 6px 0 0; padding: 6px; list-style: none; max-height: 50vh; overflow: auto; background: rgba(8,12,22,.86); border: 1px solid rgba(246,238,242,.18); border-radius: 14px; } .gm-flylist:empty { display: none; }
.gm-flylist li { padding: 8px 10px; border-radius: 8px; cursor: pointer; font-size: 14px; color: #f6eef2; } .gm-flylist li small { display: block; font-size: 12px; color: #f6eef2b8; }
.gm-flylist li[aria-selected="true"] { background: rgba(236,208,142,.24); } .gm-flylist .none { cursor: default; color: #f6eef2c4; }
.gm-flyfoot { position: absolute; left: 50%; bottom: 40px; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; max-width: calc(100% - 32px); }
.gm-flyfoot p { margin: 0; padding: 7px 14px; border-radius: 16px; background: rgba(8,12,22,.55); color: #f6eef2; font-size: 13px; }
/* from the map: no word on the way (screen readers get it), and the way to skip it only after 2 s */
.gm-fly.map .gm-flyfoot p { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.gm-fly.map.going .gm-flyfoot .gm-btn { animation: gm-flyin .5s 2s both; } @keyframes gm-flyin { from { opacity: 0; } }
.gm-flyfoot .gm-btn { pointer-events: auto; border-radius: 20px; padding: 8px 18px; background: rgba(8,12,22,.72); color: #f6eef2; }
.gm.gm-flycut .gm-c { opacity: 0; transition: opacity .25s; }`;
// what a place is, for the search's second line (game_far.py PLACE's kinds; any other kind goes without a word)
const KIND = () => ({ street: t("Street"), house: t("House number"), marketplace: t("Market"), market: t("Market"), station: t("Station"), museum: t("Museum"), attraction: t("Sight"), park: t("Park"), school: t("School"), university: t("University"), hospital: t("Hospital"),
  place_of_worship: t("Place of worship"), hotel: t("Hotel"), restaurant: t("Restaurant"), cafe: t("Café"), bus_stop: t("Bus stop"), mall: t("Shopping centre"), supermarket: t("Supermarket"), apartments: t("Apartments"), bridge: t("Bridge"), cinema: t("Cinema"), theatre: t("Theatre"), post_office: t("Post office") });
const still = () => document.documentElement.classList.contains("no-motion") || matchMedia("(prefers-reduced-motion: reduce)").matches;
const mix = (a, b, k) => a + (b - a) * k, unit = (v) => Math.max(0, Math.min(1, v));

/** The far city in the look the scene wears (else its programs are others on the way up than they were on the way down). */
async function city(S, at) {
  const world = S.world, far = await createFarCity((S.farAt = at), { world, stream: S.stream, C: S.C });
  sweep(far.root, world.lodTier !== "clean");
  return far;
}
/** The far city laid out while the rest of the scene is warmed: unseen, its programs compiled with the scene's own. */
export function beginCity(S) {
  S.cityP = city(S, S.opts.under?.at || [S.C.map.x, S.C.map.y]).then((far) => { far.root.visible = false; return far; });
  S.cityP.catch(() => {}); // (openCityView says so)
}
/** Put session S (its scene `id` built, the loading screen still up) into the city view. */
export async function openCityView(S, id) {
  const world = S.world, C = S.C, far = await (S.cityP || city(S, S.opts.under?.at || [C.map.x, C.map.y]));
  S.cityP = null; far.root.visible = true;
  if (S.world !== world) { far.dispose(); return; }
  if (S.below) while (world.feed()) { await new Promise((ok) => setTimeout(ok)); if (S.world !== world) { far.dispose(); return; } }
  S.flight = new Flight(S, id, far);
  try { S.update(0, performance.now() / 1000); S.render(); } // (the first picture, before the loading screen goes)
  catch (e) { S.flight.land(); throw e; } // (no city view, then: the player stands where the mode has put him)
}

/** The way back up to the map (ext/twofive/seam.js over, up). */
export async function openRise(S) {
  const world = S.world, at = L.toMap(S.C, S.px, S.py), K = S.farKept; S.farKept = null;
  const same = K && K.world === world && Math.hypot(at[0] - K.at[0], at[1] - K.at[1]) < 5 && K.frame === String(S.stream.root.matrix.elements); // (the one he came down through, a kilometre about: up at once)
  if (K && !same) K.far.dispose();
  const far = same ? K.far : await city(S, at);
  if (S.world !== world || S.flight) { far.dispose(); return; }
  far.root.visible = false; // (until its sun's shadow is drawn: a street frame in between would draw it without)
  world.renderer.initTexture(far.U.uMask.value); await new Promise(requestAnimationFrame); // (its picture in a frame of its own)
  if (S.world !== world || S.flight) { far.dispose(); return; }
  far.root.visible = true; S.flight = new Flight(S, S.cityId, far); S.flight.rise(S.app.seam.over(S));
}

class Flight {
  constructor(S, id, far) {
    this.S = S; this.id = id; this.far = far; this.hidden = []; this.water = new Set(); this.lawns = new Set();
    const home = S.flightHad?.city === id ? L.savedSpot(S.C, S.flightHad) : null;
    // over the centre, looking north-east across the river's bend
    this.a = { x: 350, y: 150, z: 0, d: HIGH, yaw: 0.5, pitch: RISE }; this.goal = { ...this.a };
    this.p = { ...this.a }; this.go = null; this.clock = { s: 0, v: 0 };
    this.fov = S.world.camera.fov; this.near0 = S.world.camera.near; this.lawn = GB.uGrass.value.clone();
    const el = (this.el = document.createElement("div"));
    el.className = "gm-fly";
    el.innerHTML = `<style>${CSS}</style><div class="gm-flybox" role="search"><input type="search" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="gm-flylist" autocomplete="off" spellcheck="false" maxlength="80" placeholder="${esc(t("Search a street, a place, a house number…"))}" aria-label="${esc(t("Search a street, a place, a house number…"))}"><ul class="gm-flylist" id="gm-flylist" role="listbox" aria-label="${esc(t("Search results"))}"></ul></div>
      <div class="gm-flyfoot"><p role="status">${esc(t("Click a place on the map, or search for one, to go down there"))}</p>${home ? `<button type="button" class="gm-btn" data-fly="home">${esc(t("Continue where you were"))}</button>` : ""}<button type="button" class="gm-btn" data-fly="skip" hidden>${esc(t("Skip"))} (Esc)</button></div>`;
    S.canvas.after(el);
    S.el.classList.add("gm-aloft");
    this.$ = (q) => el.querySelector(q);
    this.input = this.$("input"); this.list = this.$("ul");
    this.bind(home);
    this.input.focus({ preventScroll: true });
  }
  bind(home) {
    const { el, input, S } = this;
    this.$("[data-fly=home]")?.addEventListener("click", () => this.fly({ ...home, exact: true }));
    this.$("[data-fly=skip]").addEventListener("click", () => this.skip());
    if (!S.opts.under) input.addEventListener("focus", () => this.names(), { once: true }); // (from and to the map there is no search box: its index cost 0.13 s just as he set out)
    input.addEventListener("input", () => this.search());
    this.onKey = (e) => { // (on the window, as the mode's own listener, which lets no key through to the box)
      if (e.target !== input) return;
      const n = this.hits?.length || 0;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { if (n) this.pick(((this.sel ?? 0) + (e.key === "ArrowDown" ? 1 : n - 1)) % n); e.preventDefault(); }
      else if (e.key === "Enter" && !e.isComposing) { const h = this.hits?.[this.sel ?? 0]; if (h) this.fly(h); e.preventDefault(); }
    };
    addEventListener("keydown", this.onKey, true);
    this.list.addEventListener("click", (e) => { const i = e.target.closest("[data-i]")?.dataset.i; if (i) this.fly(this.hits[i]); });
    // the map: drag to move over the city, the wheel to come nearer, a click to go down
    let at = null, far = 0;
    el.addEventListener("pointerdown", (e) => { if (e.target !== el || e.button) return; if (this.go) { if (this.map) this.skip(); return; } at = [e.clientX, e.clientY]; far = 0; el.setPointerCapture(e.pointerId); el.classList.add("drag"); });
    el.addEventListener("pointermove", (e) => {
      if (!at) return;
      const dx = e.clientX - at[0], dy = e.clientY - at[1];
      far += Math.abs(dx) + Math.abs(dy); at = [e.clientX, e.clientY];
      if (far > 5) this.pan(-dx, dy);
    });
    el.addEventListener("pointerup", (e) => { if (!at) return; at = null; el.classList.remove("drag"); if (far <= 5) this.click(e.clientX, e.clientY); });
    el.addEventListener("pointercancel", () => { at = null; el.classList.remove("drag"); });
    el.addEventListener("wheel", (e) => { if (e.target.closest(".gm-flybox")) return; e.preventDefault(); if (this.map) this.push(e); else if (!this.go) { this.goal.d = Math.max(LOW, Math.min(TOP, this.goal.d * Math.exp(e.deltaY * 0.001))); S.kick(); } }, { passive: false });
  }
  /** The wheel on the way between the map and the street: 40 px one way within a tenth of a second turns it (a notch does; the
   *  tail of the swipe that began it, or a trembling finger, does not). */
  push(e) {
    const t = e.timeStamp, l = (this.pushed ||= []); this.S.wheelAt = t;
    l.push([t, e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY]); while (t - l[0][0] > 100) l.shift();
    const sum = l.reduce((a, q) => a + q[1], 0);
    if (this.go && Math.abs(sum) >= 40) { l.length = 0; this.turn(sum > 0 ? -1 : 1); }
  }
  /** Another area's far city under a view that has gone elsewhere (map units). → was it put in? */
  async move(at) {
    const { S } = this, far = await city(S, at);
    if (S.flight !== this || S.farAt !== at || this.go) { far.dispose(); return false; }
    far.root.visible = this.far.root.visible; this.far.dispose(); this.far = far; this.namesP = this.index = null;
    return true;
  }
  /** Move the view by pixels (right, up). */
  pan(dx, dy) {
    const g = this.goal, k = (2 * g.d * Math.tan((this.fov * Math.PI) / 360)) / innerHeight, u = dx * k, v = (dy * k) / Math.sin(g.pitch), s = Math.sin(g.yaw), c = Math.cos(g.yaw);
    const x = g.x + u * c + v * s, y = g.y - u * s + v * c;
    if (Math.hypot(x, y) < 9000) { g.x = x; g.y = y; }
    this.S.kick();
  }
  click(cx, cy) {
    const ray = new Raycaster(), cam = this.S.world.camera;
    ray.setFromCamera(new Vector2((cx / innerWidth) * 2 - 1, 1 - (cy / innerHeight) * 2), cam);
    const { origin: o, direction: d } = ray.ray, k = -o.y / d.y, x = o.x + d.x * k, y = -(o.z + d.z * k);
    if (k > 0 && this.far.inside(x, y)) this.fly({ x, y });
  }
  // --- the search ----------------------------------------------------------------------------------------------------
  names() {
    return (this.namesP ||= import("./places.js").then(async (m) => { this.find = m.find; this.index = await m.loadPlaces(this.S.farAt, this.S.C); this.search(); }).catch((e) => { this.namesP = null; console.warn("game: no search index", e); this.say(t("The search could not load. Check the connection and try again.")); }));
  }
  search() {
    const q = this.input.value;
    if (!this.index) { this.names(); return; }
    const toL = this.S.stream.F.toL, kind = KIND();
    this.hits = q.trim().length < 2 ? [] : this.find(this.index, q).map((h) => { const [x, y] = toL(h.x, h.y); return { ...h, x, y }; });
    this.list.innerHTML = this.hits.map((h, i) => `<li role="option" id="gm-fly-${i}" data-i="${i}" aria-selected="false">${esc(h.name)}<small>${esc([h.missing ? t("House number {n} is not on the map: to the street", { n: h.missing }) : kind[h.kind], h.ward].filter(Boolean).join(" · "))}</small></li>`).join("")
      || (q.trim().length > 1 ? `<li class="none" role="presentation">${esc(t("Nothing by that name in this area"))}</li>` : "");
    this.input.setAttribute("aria-expanded", String(!!this.hits.length));
    this.pick(this.hits.length ? 0 : null);
  }
  pick(i) {
    this.sel = i;
    [...this.list.children].forEach((li, k) => li.setAttribute("aria-selected", String(k === i)));
    if (i == null) this.input.removeAttribute("aria-activedescendant"); else { this.input.setAttribute("aria-activedescendant", `gm-fly-${i}`); this.list.children[i].scrollIntoView({ block: "nearest" }); }
  }
  say(text) { this.$("p").textContent = text; }
  // --- the flight ----------------------------------------------------------------------------------------------------
  /** The view the map shows (ext/twofive/seam.js): a pose whose d is for this camera's own lens. The flight begins there. */
  over(pose) { this.map = true; this.el.classList.add("map"); this.p = { ...pose }; this.a = { ...pose }; this.goal = { ...pose }; }
  /** Go down to {x, y} (scene metres; exact: that very spot and yaw, the saved one). */
  fly(to) {
    if (this.go) return;
    const { S } = this;
    this.go = { ...to, t: 0, placed: false }; this.a = { ...this.p }; this.clock = { s: 0, v: 0 };
    this.cut = still();
    this.el.classList.add("going");
    this.$(".gm-flybox").hidden = true; this.$("[data-fly=home]")?.remove(); this.$("[data-fly=skip]").hidden = this.cut;
    this.say(to.name || t("Going down…"));
    S.canvas.focus({ preventScroll: true });
    this.stand(to.x, to.y, to.yaw ?? S.yaw);
    if (!to.exact) this.dry(false); // (a place in the sea: the shore nearest to it)
    this.way = null; if (!this.map) this.settle(); // (from the map: in the frame after the first, which has enough to do)
    S.kick();
  }
  /** A landing in the sea (in a river: water) goes to the land nearest to it. */
  dry(water) {
    const { S, go } = this; go.dry = false;
    S.stream.ashore(...L.toMap(S.C, go.x, go.y), water).then((m) => { if (this.go !== go || go.placed) return; if (m) { go.sea = [go.x, go.y]; [go.x, go.y] = L.toLocal(S.C, ...m); this.stand(go.x, go.y, S.yaw); } go.dry = true; }).catch(() => { go.dry = true; });
  }
  /** Unseen, under the map (ext/twofive/seam.js): one picture of the way down at share s, so that its programs, its pictures
   *  and the vehicles about are there before anyone flies → what of it still waits for the GPU. */
  rehearse(s) {
    const { S, p, a } = this, W = S.world;
    if (this.go || !S.below) return 0;
    const pic = W.feed(); if (pic) return pic;
    this.go = { x: p.x, y: p.y, t: 0, placed: true }; this.stand(p.x, p.y, a.yaw); this.way = { yaw: a.yaw, over: () => 0 }; this.clock = { s, v: 0 };
    let left = 0; const U = this.far.U, was = [U.uSquare.value, U.uAll.value]; // (the picture the map hands over to is not touched)
    // (a turn for what stands there, the next for its picture)
    try { W.sliced = true; const first = this.stoodAt !== s; this.stoodAt = s; S.update(first ? 0.016 : 0, performance.now() / 1000); left = first ? 1 : (W.owed() || W.warm(S.camD)); } finally { W.sliced = false; this.go = this.b = null; this.clock = { s: 0, v: 0 }; this.p = p; [U.uSquare.value, U.uAll.value] = was; }
    return left;
  }
  /** From behind the player up to the map's picture of the place (pose, as over()): the same way, backwards. */
  rise(pose) {
    const { S } = this;
    this.over(pose); this.go = { x: S.px, y: S.py, t: 0, placed: true }; this.dir = -1; this.clock = { s: 1, v: 0 };
    this.way = this.wayIn(S.px, S.py, S.yaw); this.held = 1; this.lay = this.clear(this.way, true); this.lay.next(); this.cut = still(); // (held: how far he may rise before the rest of the way is laid)
    this.el.classList.add("going"); this.$("[data-fly=home]")?.remove(); this.$("[data-fly=skip]").hidden = this.cut;
    this.say(t("Back up to the map…"));
    S.kick();
  }
  /** Up at the map again: as it was before the way down, for the next one. */
  wait() {
    Object.assign(this, { go: null, done: false, dir: 1, cut: false, fade: 0, way: null, lay: null, b: null, stoodAt: null, clock: { s: 0, v: 0 } });
    this.el.classList.remove("going"); this.$("[data-fly=skip]").hidden = true;
  }
  /** Turn round on the way (only between the map and the street): 1 down, −1 up. */
  turn(dir) {
    if (!this.map || !this.go || this.cut || (this.dir || 1) === dir) return;
    this.dir = dir; this.say(dir < 0 ? t("Back up to the map…") : this.go.name || t("Going down…")); this.S.kick();
  }
  stand(x, y, yaw) {
    const { S } = this;
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    Object.assign(S, { px: x, py: y, yaw, ph: yaw, face: yaw, pitch: L.CAM.pitch, dist: L.CAM.dist, vel: [0, 0], fresh: true, camT: null, camArm: null, camF: undefined, camFg: undefined, fall: null, sink: 0, swim: false });
  }
  /** The point of a measured street within 40 m of (x, y), unless another street is pointed at squarely; else (x, y) itself. */
  measured(x, y) {
    const { S } = this; let best = [x, y], d = 40;
    if ((S.C.roads || []).some((r) => r[0] <= 4 && r.length > 4 && P.off(r, x, y) < 6)) return best;
    for (const { f } of S.C.measured?.streets || []) { const [a] = f.inv(x, y), q = f.at(Math.max(0, Math.min(f.length, a)), 0), n = Math.hypot(q[0] - x, q[1] - y); if (n < d) { d = n; best = q; } }
    return best;
  }
  /** The chosen place's own footpath, as soon as its streets are there (the scene's square: at once). */
  settle() {
    if (this.go.dry === false) return;
    const { S, go } = this, W = S.world, h = S.C.half_m, inSq = (x, y) => Math.max(Math.abs(x), Math.abs(y)) < h, D = S.stream.detail;
    if ((!inSq(go.x, go.y) || Math.hypot(go.x, go.y) > (S.stream.built ?? Infinity)) && !this.tileAt(go.x, go.y) && go.t < WAIT) return;
    if (!go.exact) {
      const edge = (x, y) => { if (inSq(x, y)) return W.space.clear(x, y); const p = D?.piece(x, y, 6); return p ? p.d - p.hw : Infinity; };
      const rows = [...(S.C.roads || []).filter((r) => r[0] <= 4 && r.length > 4), ...(inSq(go.x, go.y) && h - Math.max(Math.abs(go.x), Math.abs(go.y)) > 100 ? [] : D?.foot(go.x, go.y, 60).rows || [])];
      const still = (x, y, r) => W.block.hit(x, y, r) || !!W.space.occ?.hit(x, y, r, rootedKey) || (!inSq(x, y) && !!D?.solid(x, y, r)); // (walls, trunks and posts: not the stalls and the traffic of the hour, or the same place would land elsewhere by night)
      const w = { edge, wet: (x, y) => !!W.space.wet?.(x, y) || W.water?.(x, y) != null, hit: still, busy: (x, y) => W.solid(x, y, 0.6), on: P.streetOf(rows, ...this.measured(go.x, go.y)), cost: ({ x, y, yaw }) => this.wayIn(x, y, yaw, 0).cost + (go.head == null ? 0 : 4 * Math.abs(Math.sin(yaw - (go.head * Math.PI) / 180))), rail: (x, y) => W.space.rail?.(x, y) ?? Infinity, path: (x, y) => W.space.walkway?.clear(x, y, 6) ?? Infinity }, f = (go.sea && P.footpath(...go.sea, { ...w, on: null }, 150)) /* (pointed at in the water: the promenade beside it, not a slope 60 m inland) */ || (go.head == null && P.pointedSpot(go.x, go.y, w)) || P.footpath(go.x, go.y, w) || P.footpath(go.x, go.y, { ...w, on: null }); // (a street that was asked for: along that one, not the one that crosses it)
      if (f) {
        this.stand(f.x, f.y, f.yaw);
      } else if (!go.river && W.water?.(go.x, go.y) != null) { go.river = true; this.dry(true); return;
      } else { const [x, y] = L.freeSpot(go.x, go.y, W.block.hit, 1.5); this.stand(x, y, S.yaw); }
    }
    this.way = this.wayIn(S.px, S.py, S.yaw); this.lay = this.clear(this.way);
    go.placed = true;
  }
  /** What a camera within 80 m of the player could run into: crowns, wires, walls and the ground, here and in the street squares. */
  around() {
    const { S } = this, W = S.world, D = S.stream.detail, x = S.px, y = S.py;
    return P.inTheWay({ crowns: this.crowns(x, y, 80), wires: [...(W.wires?.() || []), ...(D?.wires(x, y, 80) || [])].map((w) => w.filter((_, i, a) => { const j = i - (i % 6); return Math.abs(a[j] - x) < 90 && Math.abs(a[j + 2] + y) < 90; })),
      wall: (u, v) => W.block.roof(u, v, 0.6), floor: (u, v) => Math.max(W.surface(u, v), W.water?.(u, v) ?? -Infinity) });
  }
  /** Where the mode has put the camera, as a pose: what it looks at lies on its axis, at the player's distance. */
  rest() {
    const { S } = this, cam = S.world.camera; cam.updateMatrixWorld();
    const e = cam.matrixWorld.elements, fx = -e[8], fy = e[10], fz = -e[9];
    const d = Math.max(0.5, Math.hypot(cam.position.x - S.px, cam.position.y - S.me.position.y - L.CAM.aim, -cam.position.z - S.py));
    return { x: cam.position.x + fx * d, y: -cam.position.z + fy * d, z: cam.position.y + fz * d, d, yaw: Math.atan2(fx, fy), pitch: Math.asin(-fz) };
  }
  /** Every crown near (x, y): the square's, the street tiles' and the measured streets' → [[x, z, y, r]]. */
  crowns(x, y, R) { return this.S.crowns(x, y, R); }
  /** Lay the last metres of `way` through free air, a slice at a time. */
  * clear(way, up) {
    const { S } = this, W = S.world, z = S.me.position.y + L.CAM.aim, b = { ...this.rest(), x: S.px, y: S.py, z }, a = this.a;
    const g = yield* P.glide((this.bad = this.around()), b, (d) => { const q = P.poseAt(a, b, P.shareAt(a, b, d), way); return [Math.atan2(Math.sin(q.yaw - b.yaw), Math.cos(q.yaw - b.yaw)), q.pitch - b.pitch]; }, 64, up && ((d) => { Object.assign(way, { from: 64, end: [b.yaw, b.pitch], path: () => [0, 0] }); this.held = P.shareAt(a, b, d); }));
    if (this.way === way) Object.assign(way, g); this.lay = null;
  }
  /** The way in to a player at (x, y) facing yaw: up to 35° off it where that stays clearer of the roofs and of the trees
   *  behind him (most: headings tried) → {yaw, over(m), cost}. */
  wayIn(x, y, yaw, most = 14) {
    const { S } = this, G = S.world.ground, z0 = G(x, y), trees = this.crowns(x, y, 45).map(([a, , b, r]) => [a, b, r]);
    const rows = [...(S.world.space.inputs.b || []), ...(S.world.space.inputs.ms || [])].filter((q) => Math.hypot(q[2] - x, q[3] - y) < 200); // (within 120 m the scene's own houses, not the far city's boxes: they are where the camera meets them)
    const last = P.through(trees, x, y, yaw, 9); // (the last metres are straight behind him, whatever the heading)
    let best = null;
    for (let k = 0; k <= most; k++) {
      const off = Math.ceil(k / 2) * (k % 2 ? 1 : -1) * 0.087, over = P.roofs(P.onGround([...this.far.lane(x, y, yaw + off + Math.PI).filter(([q]) => !rows.length || q > 120), ...P.behind(rows, x, y, yaw + off)], (m) => G(x - Math.sin(yaw + off) * m, y - Math.cos(yaw + off) * m) - z0)), turn = Math.abs(Math.atan2(Math.sin(yaw + off - this.a.yaw), Math.cos(yaw + off - this.a.yaw)));
      const cost = 2 * over(12) + over(25) + over(60) + over(150) + over(500) + Math.abs(off) * 0.4 + 0.3 * turn + P.through(trees, x, y, yaw + off) + last;
      if (!best || cost < best.cost) best = { yaw: yaw + off, over, cost };
    }
    return best;
  }
  /** Is the ground under the view in (the square as far as it is built; off it the street tile)? */
  there() { const { x, y } = this.goal, { S } = this, r = Math.max(Math.abs(x), Math.abs(y)); return r < S.C.half_m ? Math.hypot(x, y) < (S.stream.built ?? Infinity) : this.tileAt(x, y); }
  tileAt(x, y) { const { S } = this, [mx, my] = L.toMap(S.C, x, y); const D = S.stream.detail, q = [Math.floor(mx / 4), Math.floor(my / 4)]; return !!(D?.shown(...q) || D?.bare(...q)); }
  skip() { if (this.go) { this.cut = true; this.$("[data-fly=skip]").hidden = true; this.S.kick(); } }
  key(k) {
    if (this.go) { if (k === " " || k === "enter" || (k === "escape" && !this.map)) this.skip(); else if (k === "-") this.turn(-1); else if (k === "+" || k === "=") this.turn(1); return true; }
    const d = { arrowleft: [-90, 0], arrowright: [90, 0], arrowup: [0, 90], arrowdown: [0, -90] }[k];
    if (d) this.pan(...d);
    else if (k === "+" || k === "=" || k === "-") { this.goal.d = Math.max(LOW, Math.min(TOP, this.goal.d * (k === "-" ? 1.25 : 0.8))); this.S.kick(); }
    else if (k === "enter") this.fly({ x: this.goal.x, y: this.goal.y }); // (the middle of the view)
    else if (k === "/") this.input.focus();
    return true;
  }
  /** Esc: empties the search, or skips the flight; else the mode's own way (out to the atlas). */
  back() {
    if (this.go) { if (this.map && this.dir !== -1) this.turn(-1); else this.skip(); return true; }
    if (this.input.value) { this.input.value = ""; this.search(); return true; }
    return undefined;
  }
  /** Before the mode's own frame: → true: this frame is the city view's alone. */
  before(dt) {
    for (const o of this.hidden) o.visible = true;
    this.hidden.length = 0;
    if (this.go) { this.S.keys.clear(); return undefined; }
    if (this.done) return true;
    const g = this.goal, p = this.p, k = 1 - Math.exp(-7 * dt);
    p.x = mix(p.x, g.x, k); p.y = mix(p.y, g.y, k); p.d = p.d * (g.d / p.d) ** k;
    this.show(dt);
    return true;
  }
  /** After it (the player stands, the world ticks, the camera hangs behind him): the camera on its way there. */
  after(dt) {
    const { S, go } = this;
    if (!go) return;
    go.t += dt;
    if (!go.placed && go.t > 0) this.settle();
    else if (this.lay) for (const t0 = performance.now(); this.lay && performance.now() - t0 < (this.dir < 0 ? 8 : this.clock.v < 0.05 ? 12 : 5); ) this.lay.next();
    const b = this.rest();
    if (this.cut) { // (skipped, or motion is not wanted: a short fade over the cut)
      this.fade = (this.fade || 0) + dt; S.el.classList.add("gm-flycut");
      if (this.dir < 0) { if (this.fade > 0.3) { this.clock.s = 0; this.p = { ...this.a }; this.show(dt); S.el.classList.remove("gm-flycut"); return this.up(); } }
      else if (go.placed && this.fade > 0.3) { this.clock.s = 1; this.p = b; return this.land(); }
      return this.show(dt);
    }
    // (the end of the way settles late: the spot moves to its footpath, the arm to the walls behind it. High up the way leads
    // to an eased copy of it, and in the last part to the thing itself)
    const c = (this.b ||= { ...b }), k = 1 - Math.exp(-4 * dt), u = P.ease(unit((this.clock.s - 0.55) / 0.3)), to = { ...b };
    c.d = L.CAM.dist; c.pitch = L.CAM.pitch;
    for (const q of ["x", "y", "z"]) { c[q] = mix(c[q], b[q], k); to[q] = mix(c[q], b[q], u); }
    c.yaw += Math.atan2(Math.sin(b.yaw - c.yaw), Math.cos(b.yaw - c.yaw)) * k; to.yaw = c.yaw + Math.atan2(Math.sin(b.yaw - c.yaw), Math.cos(b.yaw - c.yaw)) * u;
    to.d = mix(c.d, b.d, u); to.pitch = mix(c.pitch, b.pitch, u);
    const s0 = this.clock.s, there = P.advance(this.clock, dt, !this.map ? SECS : this.dir < 0 && this.clock.s < SOON && !S.app.seam.stands() ? SLOW : 7, go.placed && !this.lay ? 1 : P.shareAt(this.a, c, go.placed ? NEARBY : HOLD), this.dir);
    if (this.dir < 0 && this.lay && this.clock.s < this.held) Object.assign(this.clock, { s: Math.min(s0, this.held), v: 0 });
    this.p = P.poseAt(this.a, to, this.clock.s, this.way);
    if (there && !(this.dir < 0)) return this.land();
    this.show(dt);
    if (there) this.up();
  }
  /** At the map's own picture: the map goes on from here (ext/twofive/seam.js), once this frame is drawn. */
  up() { const { S } = this; this.go = null; this.done = true; S.render(); S.app.seam.up(S); }
  /** Set the camera, the haze and what is drawn for the pose this.p. */
  show(dt) {
    this.light(); // (first: it sets the hour's own haze)
    const { S, p, far, go } = this, W = S.world, cam = W.camera, fog = W.scene.fog, real = this.map || (!!go && p.d < REAL), hz = W.scene.userData.haze || [150, 3000], F = S.stream.F;
    const lens = this.map ? P.lensAt(go ? this.clock.s : 0, this.fov, this.a.pitch) : { fov: this.fov, k: 1, tall: 1 }, D = p.d * lens.k;
    const [x, y, z] = P.eyeOf({ ...p, d: D }), up = unit(Math.log(p.d / 40) / Math.log(450 / 40));
    cam.position.set(x, z, -y); cam.lookAt(p.x, p.z, -p.y);
    fog.near = mix(hz[0], D * 1.5, up); fog.far = mix(hz[1], 14000 + D * 2, up);
    cam.near = Math.max(this.near0, Math.min(60, D * 0.02)); cam.far = fog.far + 150; cam.fov = lens.fov; cam.updateProjectionMatrix();
    if (lens.tall > 1) { cam.projectionMatrix.elements[5] *= lens.tall; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); }
    cam.updateMatrixWorld();
    W.scene.userData.flying = !!go; W.scene.userData.fogTarget = [fog.near, fog.far]; // (the country stream's own easing holds still)
    GB.uGrass.value.lerpColors(this.lawn, DRY, this.map ? 0 : go ? unit((p.d - 15) / 200) : 1); // (the lawn patches of the open ground, as dull as the far city's until he stands there)
    W.follow(p.x, p.y, 0); HOLE.uClear.value = go ? unit((p.d - 6) / 12) : 0; if (!go || p.d > 60) HOLE.uFocus.value.copy(cam.position); else if (p.d > 12) HOLE.uFocus.value.set(p.x, p.z, -p.y); /* (low down the crowns open round the eye and along the view; from high up none) */ S.camD = p.d; this.seen = real ? (this.seen || 0) + dt : 0; FAR_LEAF.uFarLeaf.value = go ? unit((p.d - 40) / 260) : 1;
    // the scene's own river (turquoise) stays out until the far city's brown one goes with its whole layer; its lawns are dulled like uGrass
    const near = !!go && p.d < LEAVE; S.stream.detail?.water(near); far.U.uBlue.value = this.map ? 1 : 0; // (one river: the scene's lies half clear over the tiles', and each tile's comes in at its own time)
    const high = go ? unit((p.d - 25) / 120) : 1;
    if (go && this.sea == null) { const [X, Y] = L.toMap(S.C, go.x, go.y), c = (i, j) => S.stream.classAt(X + i, Y + j), R = [-6, -3, 0, 3, 6]; if (c(0, 0) != null) this.sea = R.some((i) => R.some((j) => c(i, j) === 0)); } // (by the open sea, 1.2 km, the water stays the map's blue all the way: a river turns turquoise)
    BLUE.color.lerpColors(SEA0, SEA1, far.U.uSea.value = Math.max(this.sea ? 0.85 : 0, MathUtils.smoothstep(p.d, 0.3 * this.a.d, 0.95 * this.a.d))); // (one blue for the far city's water and the scene's)
    if (this.map && !this.cut) this.asMap(go ? P.ease(unit(this.clock.s / TOLD)) : 0, dt);
    woodsFromAbove(go ? unit((p.d - 150) / 130) : 0);
    for (const o of W.scene.children) {
      if (o.visible && (o.isSprite || (o.name === "lampGlow" && high > 0.2))) { o.visible = false; this.hidden.push(o); } // (no names over the city, and no halo discs: they are drawn for a walker)
      else if (o.name === "lampPools") original(o.material).color.copy(POOL).multiplyScalar(mix(1, 0.4, high));
      const m = o.isMesh && o.material;
      if (o.userData.river) { if (near) this.river(o); } // (flat until then)
      else if (m?.userData?.gm?.kind === "water") { if (near) { if (this.water.delete(o)) o.visible = true; } else if (this.map) { o.userData.river = m; o.material = BLUE; o.visible = true; this.water.add(o); } else if (o.visible) { o.visible = false; this.water.add(o); } }
      else if (!this.map && m?.userData?.surf === SURF.grass) { const g = original(m); this.lawns.add(g); g.color.lerpColors(WHITE, DULL, go ? unit((p.d - 15) / 200) : 1); }
    }
    const puffs = z > 300 && W.scene.getObjectByName("vfxClouds"); if (puffs?.visible) { puffs.visible = false; this.hidden.push(puffs); } // (they hang low, for a walker)
    const sudden = this.map && (!go || (this.dir < 0 ? this.clock.s > 0.97 : this.clock.s < 0.03)); // (at both ends of a way from or to the map the far city is only where nothing real stands, at once: its roofs dissolved in dots round the walker, its water in a patch on the river)
    far.update(cam, sudden ? Math.max(dt, 1e-3) : dt, p, { square: this.map || (!!go && p.d < SWAP), tile: this.map || (real && p.d < THROUGH && this.seen > 1) ? (tx, ty) => S.stream.detail?.shown(tx, ty) : null, all: !!go && p.d < LEAVE,
      height: go ? (X, Y) => { const [u, v] = F.toL(X, Y); const r = Math.max(Math.abs(u), Math.abs(v)) - S.C.half_m; return r < 0 ? S.world.ground(u, v) - 1 : r < 560 && !S.world.slopedGround ? -1 : S.stream.heightAt(u, v); } : null, at: go && { x: F.toM(S.px, S.py)[0], y: F.toM(S.px, S.py)[1] } }, sudden ? 1e-3 : undefined);
    if (!real) for (const o of W.scene.children) if (o.visible && o !== far.root && !o.isLight && o.name !== "sky" && !/^lm(a-|Batch|TrimBatch)/.test(o.name)) { o.visible = false; this.hidden.push(o); }
  }
  /** The picture as the 2.5D map leaves it (k 0) to the world's own (1): lawns and roads by LIFT, the far water and green by S.asMap[3], [4] (ext/twofive/seam.js tints), all of it by S.asMap (alike: light, contrast, saturation). */
  asMap(k, dt) {
    const { S } = this, q = S.asMap, { uWaterT, uLeafT } = this.far.U; for (const [u, t] of [[uWaterT, q?.[3]], [uLeafT, q?.[4]]]) u.value.setRGB(...(t || [1, 1, 1]).map((v) => mix(v, 1, k)));
    BLUE.color.multiply(uWaterT.value); // (the scene's river with the far city's)
    if ((this.looked = (this.looked ?? 1) + dt) > 0.4 && k < 1) { this.looked = 0; S.world.scene.traverse((o) => { const m = o.isMesh && !Array.isArray(o.material) && o.material, c = LIFT[m?.userData?.surf]; if (c) { const g = original(m); if (!g.userData.asMap) g.userData.asMap = c; this.lawns.add(g); } }); }
    for (const g of this.lawns) if (g.userData.asMap) g.color.lerpColors(g.userData.asMap, WHITE, k);
    S.canvas.style.filter = q && k < 1 ? `saturate(${mix(q[2], 1, k).toFixed(3)}) contrast(${mix(q[1], 1, k).toFixed(3)}) brightness(${mix(q[0], 1, k).toFixed(3)})` : "";
  }
  /** From above, by day: the sun of a clear early morning or late afternoon, whichever is nearer (long shadows show what
   *  stands); the hour and the weather of the scene come back on the way down. By night: the night. */
  light(end = false) {
    const { S, p, go } = this, W = S.world, real = S.hour ?? vnHour(clockNow()), wx = S.clock && freshWeather(S.clock.weather), rain = S.rainFix ?? (wx ? rainLevel(wx.mm) : 0), cloud = wx?.cloud ?? FAIR;
    const up = end || this.map ? 0 : !go ? 1 : P.ease(unit((p.d - 250) / 1100)), elev = sunAt(clockNow(), real, S.C.origin).elev, film = elev < 0 ? real : real < 11 ? Math.min(real, LOWSUN[0]) : Math.max(real, LOWSUN[1]);
    const h = mix(real, film, up), key = `${h.toFixed(2)},${up.toFixed(2)},${rain},${cloud}`;
    const dark = unit((-0.05 - Math.sin((elev * Math.PI) / 180)) / 0.1); // (night, a little after sunset)
    const R = W.renderer, sky = W.scene.children.find((o) => o.isHemisphereLight), dim = () => { const k = end || !this.map ? 1 : P.ease(unit((go ? this.clock.s : 0) / mix(TONE[1], TONE[3], dark))); R.toneMappingExposure = mix(mix(TONE[0], TONE[2], dark), this.exp, k); if (sky) sky.color.copy(this.sky).lerp(SAND, dark * (1 - k) * 0.8).multiplyScalar(1 + 2.5 * (1 - k) * (1 - dark)); /* (more light in the shade while the picture is held alike the map: that contrast made every shaded wall a black slab) */ };
    if (key === this.lit && !end) return dim();
    this.lit = key;
    W.setDay(h); W.setWeather({ rain: rain * (1 - up), cloud: mix(cloud, Math.min(cloud, 15), up) }); this.exp = R.toneMappingExposure; if (sky) (this.sky ||= sky.color.clone()).copy(sky.color); dim(); // (the weather sets the day again, its exposure too: the way's own comes after both, or one picture of it was dark)
    this.far.U.uFilm.value = elev < 0 ? 0 : up;
    if (this.far.U.uFilm.value) W.scene.fog.color.lerp(WARM, 0.3 * up);
  }
  /** The camera is behind the player: the mode goes on from here, and the spot is the player's now. */
  land() {
    keepPrograms(this.S.world.renderer); // (the far city's: the way back up needs them again)
    const { S } = this, cam = S.world.camera;
    S.flight = null; S.rising = false;
    cam.near = this.near0; cam.updateProjectionMatrix();
    delete S.world.scene.userData.fogTarget; delete S.world.scene.userData.flying;
    this.light(true);
    this.dispose(this.map);
    S.stands?.(); S.keepPos();
    let told = null; try { told = localStorage.getItem("vnciv-game-hint"); localStorage.setItem("vnciv-game-hint", "1"); } catch { /* private mode */ }
    const say = this.map ? t("WASD to walk · Esc or scroll out for the map") : told ? "" : t("WASD or the arrow keys to walk · drag to look around · {k} to get on a vehicle · {m} for the map · Esc for the menu", { k: keyName(keyOf("use")), m: keyName(keyOf("map")) });
    if (say) S.toast(say, told ? undefined : { label: t("Close"), run() {} }); // (the first time it stays 15 s)
    requestAnimationFrame(() => S.el.classList.remove("gm-flycut"));
  }
  /** The scene's river back in its own water. */
  river(o) { if (o.userData.river) { o.material = o.userData.river; o.visible = true; delete o.userData.river; this.water.delete(o); } }
  dispose(keep = false) {
    woodsFromAbove(0);
    for (const o of [...this.hidden, ...this.water]) { o.visible = true; this.river(o); } this.S.stream?.detail?.water(true);
    for (const m of this.lawns) m.color.copy(WHITE);
    this.S.canvas.style.filter = "";
    const pools = this.S.world?.scene.getObjectByName("lampPools"); if (pools) original(pools.material).color.copy(POOL);
    removeEventListener("keydown", this.onKey, true);
    GB.uGrass.value.copy(this.lawn); FAR_LEAF.uFarLeaf.value = 0; HOLE.uClear.value = 0;
    this.el.remove(); this.S.el.classList.remove("gm-aloft");
    if (keep) { this.far.root.visible = false; this.S.farKept?.far.dispose(); this.S.farKept = { far: this.far, world: this.S.world, at: this.S.farAt, frame: String(this.S.stream.root.matrix.elements) }; } else this.far.dispose();
  }
}
