// A1, the seamless zoom (owner decision 2026-11-30): zooming the 2D map in past its closest zoom over a role-play square
// carries on, without a cut, into the role-play's 3D city at that spot, time and weather. It is a VIEW (a spectator
// camera), not the game: the player's saved spot, stamps and progress are never touched (no teleport); 🎮 from here
// opens the role-play where the player last was, with the trip to this city offered (mode.js linkNote).
// The same renderer as the 2.5D layer: world.js builds the scene into the layer's own WebGL canvas, and the camera
// flies from the map's view (straight down, a narrow lens far away: the map's scale at the anchor) to a street-level
// overview, while the canvas fades in over the map. Zooming back out past FAR_EXIT reverses the flight to the map.
import { t } from "../../i18n.js";
import { vnHour, loadClockDocs, worldAt, freshWeather, rainLevel } from "../../core/clock.js";

const FLY_MS = 1700, END = { pitch: 0.55, fov: 50, dist: 90 }, START = { pitch: 1.43, fov: 20 }, NEAR_D = 12, FAR_EXIT = 900; // rad, °, m
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const CSS = `
.tf-street{position:fixed;left:0;right:0;bottom:0;z-index:40;overflow:hidden;opacity:0;touch-action:none;outline:none}
.tf-street canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab}
.tf-street .tf-back{position:absolute;left:10px;top:10px}
.tf-street .tf-hint{position:absolute;left:50%;bottom:30px;transform:translateX(-50%);max-width:min(560px,calc(100% - 32px));text-align:center;font-size:12px;padding:6px 10px;transition:opacity .6s}
.tf-street .tf-note{position:absolute;right:6px;bottom:4px;font-size:10px;color:#fff;text-shadow:0 0 3px #000a;max-width:70%;text-align:right}
.tf-street .tf-note a{color:inherit}
html.no-motion .tf-street .tf-hint{transition:none}
`;

/**
 * openStreet(app, {layer, sc (ext/world scene), x, y (local m: the anchor), phone, onState(t; −1 closed), pitch0 (rad: the
 * flight's first pitch; ext/atlas25d's tilt when the map was in 2.5D)}) → a promise of the view, or null
 * when the city could not load (the map stays). view: {id, close(animate), get t}
 */
export async function openStreet(app, { layer, sc, x, y, phone, onState, pitch0 = START.pitch }) {
  const [K, A, LM, W] = await Promise.all([import("../game/cities.js"), import("../game/assets.js"), import("../game/landmarks.js"), import("../game/world.js")]);
  A.setLite?.(phone);
  const id = sc.id, man = await K.listCities(), entry = man?.cities.find((c) => c.id === id);
  const reg = await K.loadLandmarks().catch(() => null), rows = reg?.landmarks.filter((r) => r.scene === id && r.tier !== "C") || [];
  const plan = await A.scenePlan(id, LM.buildModels(rows));
  const [C0, look, transit, travel] = await Promise.all([K.loadCity(id, { prefer: entry?.fallback ? "json" : "archive" }), K.loadLook(id).catch(() => null),
    K.loadTransit().catch(() => null), K.loadTravel().catch(() => null), A.loadKit(plan.first)]);
  const C = { ...C0, look, lmRows: rows };
  const world = await W.buildWorld(C, { phone, canvas: layer.canvas, post: false, stream: true, renderer: layer.renderer, transit, travel });
  // --- the view's element: the layer's canvas, a back button, a hint, the attribution -------------------------------
  if (!document.getElementById("tf-css")) document.head.append(Object.assign(document.createElement("style"), { id: "tf-css", textContent: CSS }));
  const el = document.createElement("div");
  el.className = "tf-street"; el.tabIndex = 0;
  el.setAttribute("role", "application");
  el.setAttribute("aria-label", t("Street view in 3D (a view only: zoom out or Esc to go back to the map)"));
  el.innerHTML = `<button type="button" class="btn tf-back" title="${t("Back to the map (Esc, or zoom out)")}">← ${t("Map")}</button>
    <div class="panel tf-hint" role="status">${t("Drag to move, scroll or pinch to come closer; zoom out to go back to the map. 🎮 Role-play starts where you last stopped.")}</div>
    <div class="tf-note">${t("3D city from OpenStreetMap footprints (heights from OSM or GHSL); traffic is the shared illustrative simulation.")} © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></div>`;
  const top = document.getElementById("topbar")?.getBoundingClientRect().bottom ?? 0;
  el.style.top = `${Math.round(top)}px`;
  const row = document.getElementById("btn-search-b")?.parentElement, rb = row?.offsetParent ? row.getBoundingClientRect() : null; // (phones: the bottom row stays, 🎮 in it)
  if (rb && rb.top > innerHeight / 2) el.style.bottom = `${Math.round(innerHeight - rb.top)}px`;
  el.prepend(layer.canvas);
  document.body.append(el);
  const W0 = () => [el.clientWidth || innerWidth, el.clientHeight || innerHeight];
  const fit = () => { const [w, h] = W0(); world.resize(w, h); };
  fit();
  const ro = new ResizeObserver(fit); ro.observe(el);
  // --- the clock and the weather of the map (its time, incl. a fixed hour for screenshots) -----------------------------
  const now = () => app.daynight?.now?.() ?? Date.now();
  const setDay = () => { world.setDay(vnHour(now())); world.renderer.setClearColor(world.scene.background); };
  setDay();
  loadClockDocs({ base: new URL("data/", document.baseURI).href }).then((docs) => {
    if (closed || !C.origin) return;
    const wx = freshWeather(worldAt(now(), C.origin, docs).weather);
    world.setWeather({ rain: wx ? rainLevel(wx.mm) : 0, cloud: wx?.cloud ?? 0 });
  }).catch(() => {});
  const dayT = setInterval(setDay, 60e3);
  // the same traffic the map showed (app.streets' shared sim for this square)
  const sim = app.streets?.simFor?.(sc) || null;
  if (sim) world.setTraffic(sim.agents, 4000);
  // --- camera: the flight, then a spectator orbit ----------------------------------------------------------------------
  const cam = world.camera, fog = world.scene.fog, fog0 = fog ? [fog.near, fog.far] : null, far0 = cam.far, near0 = cam.near;
  const mapCam = app.cam, mpp = 1 / (Math.hypot(sc.art.aff[0], sc.art.aff[2]) * mapCam.scale); // metres per css px at the anchor
  const half = C.half_m - 40;
  const S = { x, y, yaw: 0, pitch: END.pitch, dist: END.dist, t: 0, dir: 1, t0: performance.now(), closed: false };
  const [, h0] = W0(), D0 = (h0 * mpp) / (2 * Math.tan((START.fov * Math.PI) / 360));
  let closed = false, raf = 0, last = performance.now();
  const reduced = !app.motion?.userEnabled;
  function pose() {
    const u = ease(Math.max(0, Math.min(1, S.t))), fov = START.fov + (END.fov - START.fov) * u;
    const pitch = pitch0 + (S.pitch - pitch0) * u, dist = Math.exp(Math.log(D0) + (Math.log(S.dist) - Math.log(D0)) * u);
    const g = world.ground(S.x, S.y), tx = S.x, ty = g, tz = -S.y;
    cam.fov = fov;
    cam.far = Math.max(far0, dist * 2.5); cam.near = Math.max(near0, dist / 400);
    cam.updateProjectionMatrix();
    cam.position.set(tx - Math.sin(S.yaw) * dist * Math.cos(pitch), ty + dist * Math.sin(pitch), tz + Math.cos(S.yaw) * dist * Math.cos(pitch));
    cam.lookAt(tx, ty, tz);
    cam.layers[dist > 320 ? "disable" : "enable"](1); // (the place names: only near the street, not over the whole city from high up)
    if (fog) { const k = Math.max(1, dist / 300); fog.near = fog0[0] * k; fog.far = fog0[1] * k; }
    // high up the empty land beyond the square shows the map below (no sky); the sky comes in near the street
    world.scene.background = u > 0.85 ? world.scene.userData.bg ?? world.scene.background : null;
    el.style.opacity = String(Math.min(1, S.t / 0.35));
    world.view(S.x, S.y, g);
  }
  world.scene.userData.bg = world.scene.background;
  function frame(ts) {
    raf = 0;
    if (closed) return;
    const dt = Math.max(0, Math.min(0.1, (ts - last) / 1000)); last = Math.max(last, ts);
    if (S.t < 1 || S.dir < 0) {
      S.t += (S.dir * dt * 1000) / (reduced ? 1 : FLY_MS);
      if (S.dir < 0 && S.t <= 0) { finish(); return; }
      if (S.t > 1) S.t = 1;
    }
    if (sim && !document.hidden) sim.advance(Date.now() / 1000, 3);
    world.tick((Date.now() / 1000) % 86400);
    pose();
    if (S.t >= 1 && !uploaded) { uploaded = true; uploadAll(); } else world.draw(S.dist);
    onState?.(S.t);
    if (!document.hidden && document.hasFocus?.() !== false) raf = requestAnimationFrame(frame);
    else addEventListener("focus", kick, { once: true, signal: ac.signal });
  }
  // once the flight is in: one frame with nothing culled puts on the GPU the meshes whose own geometry goes once
  // uploaded (world/materials.js geo(), the stream's: an onUpload on its positions), so their CPU copies go (an A1 view
  // keeps the whole square built). The nearest first, UPLOAD_MB at most: on the phone ~7 MB less in ArrayBuffers for as
  // much more GPU (A1's GPU stays <= 70 MB). Instances of the kit's shared geometry, which keeps its copy anyway, and
  // the rest wait until they are in sight, as before.
  const UPLOAD_MB = 7;
  let uploaded = false;
  const frees = (a) => !!a?.array && Object.hasOwn(a, "onUploadCallback");
  function uploadAll() {
    const c = [], p = cam.position;
    world.scene.traverse((o) => {
      if (!o.frustumCulled || !(o.isMesh || o.isLine || o.isPoints) || !o.geometry || !frees(o.geometry.attributes.position)) return;
      const g = o.geometry, e = o.matrixWorld.elements;
      let bytes = g.index?.array?.byteLength ?? 0;
      for (const k in g.attributes) bytes += g.attributes[k].array?.byteLength ?? 0;
      c.push([Math.hypot(e[12] - p.x, e[13] - p.y, e[14] - p.z), bytes, o]);
    });
    c.sort((a, b) => a[0] - b[0]);
    const off = [];
    let left = UPLOAD_MB * 2 ** 20;
    for (const [, bytes, o] of c) { if (bytes > left) continue; left -= bytes; o.frustumCulled = false; off.push(o); }
    world.draw(S.dist);
    for (const o of off) o.frustumCulled = true;
  }
  const kick = () => { if (!raf && !closed) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  // --- input: drag pans the ground, shift/right drag or two fingers turn, wheel/pinch zooms; Esc / back leaves ---------
  const ac = new AbortController(), on = { signal: ac.signal }; // (every listener goes at close: the canvas outlives the view, it is the 2.5D layer's)
  const ptrs = new Map();
  let pinch0 = 0;
  const cv = layer.canvas;
  cv.addEventListener("pointerdown", (e) => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY, e.button === 2 || e.shiftKey]); pinch0 = 0; }, on);
  cv.addEventListener("pointermove", (e) => {
    const p = ptrs.get(e.pointerId);
    if (!p || S.t < 1) return;
    const dx = e.clientX - p[0], dy = e.clientY - p[1];
    p[0] = e.clientX; p[1] = e.clientY;
    if (ptrs.size === 2) { // two fingers: pinch zooms, sideways turns
      const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch0 && d) zoom(pinch0 / d);
      pinch0 = d; S.yaw -= dx * 0.003; kick(); return;
    }
    if (p[2]) { S.yaw -= dx * 0.005; S.pitch = Math.max(0.18, Math.min(1.35, S.pitch + dy * 0.004)); }
    else { // pan: the ground under the pointer follows it (right = (cos yaw, −sin yaw), forward = (sin yaw, cos yaw))
      const k = (S.dist * 2 * Math.tan((cam.fov * Math.PI) / 360)) / W0()[1], c = Math.cos(S.yaw), s = Math.sin(S.yaw), sp = Math.sin(S.pitch);
      S.x = Math.max(-half, Math.min(half, S.x + (-c * dx + (s * dy) / sp) * k));
      S.y = Math.max(-half, Math.min(half, S.y + (s * dx + (c * dy) / sp) * k));
    }
    kick();
  }, on);
  const up = (e) => { ptrs.delete(e.pointerId); pinch0 = 0; };
  cv.addEventListener("pointerup", up, on); cv.addEventListener("pointercancel", up, on);
  cv.addEventListener("contextmenu", (e) => e.preventDefault(), on);
  function zoom(f) {
    if (S.t < 1 || S.dir < 0) return;
    const d = S.dist * f;
    if (d > FAR_EXIT) { close(); return; }
    S.dist = Math.max(NEAR_D, d); kick();
  }
  el.addEventListener("wheel", (e) => { e.preventDefault(); zoom(Math.exp(Math.max(-300, Math.min(300, e.deltaY)) * 0.0022)); }, { passive: false, signal: ac.signal });
  el.addEventListener("keydown", (e) => {
    const st = 0.08 * S.dist, c = Math.cos(S.yaw), s = Math.sin(S.yaw);
    const mv = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (mv) { S.x = Math.max(-half, Math.min(half, S.x + (mv[0] * c + mv[1] * s) * st)); S.y = Math.max(-half, Math.min(half, S.y + (-mv[0] * s + mv[1] * c) * st)); kick(); e.preventDefault(); }
    else if (e.key === "+" || e.key === "=") zoom(1 / 1.3);
    else if (e.key === "-" || e.key === "_") zoom(1.3);
  }, on);
  el.querySelector(".tf-back").addEventListener("click", () => close(), on);
  const esc = app.ui?.esc?.register?.({ id: "twofive-street", isOpen: () => !closed, close: () => close(), el });
  esc?.opened?.();
  setTimeout(() => { const h = el.querySelector(".tf-hint"); if (h) h.style.opacity = "0"; }, 6000);
  function close(anim = true) { if (closed) return; if (!anim) { finish(); return; } if (S.dir < 0) return; S.dir = -1; S.t = Math.min(S.t, 1); kick(); }
  function finish() {
    closed = true;
    cancelAnimationFrame(raf); clearInterval(dayT); ro.disconnect(); ac.abort(); // (its listeners: a waiting focus one, and the canvas's, which the 2.5D layer's renderer keeps, held the whole street world)
    // the map comes back where the view ended (its camera never moved otherwise)
    const a = sc.art.aff;
    mapCam.stop?.(); mapCam.x = a[0] * S.x + a[1] * S.y + a[4]; mapCam.y = a[2] * S.x + a[3] * S.y + a[5]; mapCam.clamp?.();
    world.setTraffic(null);
    world.scene.background = world.scene.userData.bg;
    world.dispose(true); // (the renderer is the 2.5D layer's: released with it by the caller)
    el.remove(); esc?.remove?.();
    onState?.(-1);
  }
  el.focus({ preventScroll: true });
  kick();
  const view = { id, close, get t() { return S.t; }, get dir() { return S.dir; }, get closed() { return closed; }, world, state: S };
  return view;
}
