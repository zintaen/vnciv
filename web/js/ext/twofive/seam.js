// The seamless zoom (on by default on computers, ?seamless=0 turns it off: hook.js goesDown; owner 2026-12-24: one world, drawn once, in one renderer): near the map's last level the
// role-play's session is built unseen in the 2.5D layer's own canvas and renderer (game/mode.js under), so that one more
// step (./step.js) goes on down from the very same picture. Built once the map rests over a scene from the street level on, let go
// after AWAY from it.
import { t } from "../../i18n.js";
import "../../i18n/vi-flight.js";
import { report } from "../loadsign.js";
import { loadLevels, nearestBuilt, unbuilt } from "../../core/build_level.js";
import { isSoftwareGpu, rendererName } from "../game/look/tier.js";

const LAST = 160, CREEP = 480, LONG = 25000, GROUND = 20000; // px a map unit: the map's last level, how far the view goes on down past it while the city is not ready (the 2.5D houses still read there), ms the 2.5D view may keep the build waiting, ms the way down waits for its ground
const NEAR = 41, STILL = 600; // px a map unit and ms: past the flat map's closest zoom (40) and resting over a city is when it starts to be built: who only looks at the map fetches no street
const SOON = 60; // px a map unit: from here a zoom that still goes in over one place counts as resting there: its streets are begun on the way
const CITY = 2.8, CLOSE = 250; // px a map unit: the city level (the link's 5); px from the middle of the view to a city's square
const AWAY = 60000, TICK = 500, AGAIN = 4000, TELL = 12000, FIRST = 15000; // ms (FIRST: the longest the street waits for the map's own 2.5D view to stand before it is built under it; TELL: who has waited so long for the street is told that it goes on by itself; AGAIN: until a build that failed is tried once more for someone who waits)

/** → {tick(), state, session}. o: {layer() → the 2.5D layer or null, weak(now) → why there will never be one ("" else; now: load it), at() → {id, x, y (scene metres)} of the scene under the
 *  view, undefined while its data is on the way, null where there is none, toward() → [px from the middle of the view, id] of the nearest scene, hold(on), release()}. state: "off" | "building" | "ready" | "failed". */
/** The middle of a canvas as 32 × 20 points, RGBA. */
function points(canvas) {
  const k = document.createElement("canvas"); k.width = 48; k.height = 30;
  const x = k.getContext("2d", { willReadFrequently: true }); x.drawImage(canvas, 0, 0, 48, 30);
  return x.getImageData(8, 5, 32, 20).data;
}
/** [mean brightness, its standard deviation, mean saturation] (0–255) of such points. */
function spread(d) {
  const n = d.length / 4; let y = 0, y2 = 0, c = 0;
  for (let i = 0; i < d.length; i += 4) { const [r, g, b] = [d[i], d[i + 1], d[i + 2]], l = 0.2126 * r + 0.7152 * g + 0.0722 * b; y += l; y2 += l * l; c += Math.max(r, g, b) - Math.min(r, g, b); }
  return [y / n, Math.sqrt(Math.max(0, y2 / n - (y / n) ** 2)), c / n];
}
/** CSS brightness, contrast and saturate that give a picture of spread `is` the spread `want` (kept within what still looks like the place). */
export function alike(want, is) {
  const lim = (v, a, b) => Math.min(b, Math.max(a, v)), C = 1.3, k = Math.min(lim(want[1] / is[1], 0.6, 1.5), (C * want[0]) / Math.max(60, 127.5 + C * (is[0] - 127.5))), b = lim((want[0] - k * is[0] + 127.5 * k) / 127.5, 0.6, 1.5); // (y → b ((y − ½) c + ½), k = b c; c at most C: all under ½ − ½ / c turns black, and at 1.8 every shaded wall of Ha Long was a black slab)
  return [b, k / b, lim(want[2] / Math.max(1, is[2] * k), 0.4, 2)];
}
const LIN = (v) => (Math.max(1, v) / 255) ** 2.2, WET = (r, g, b) => b - r > 30, LEAF = (r, g, b) => g - r > -5 && g - b > 25;
/** What the flight's water and its green are to be multiplied by (linear light) to look as the map's at the same points `want`, `is` being the flight's own and
 *  [b, c, s] what is laid over it (alike): → [water, green], each [r, g, b]; 1 where a place shows too little of it to tell. */
export function tints(want, is, [b, c, s]) {
  return [WET, LEAF].map((kind) => {
    const W = [0, 0, 0], I = [0, 0, 0]; let n = 0;
    for (let i = 0; i < is.length; i += 4) {
      const l = 0.2126 * is[i] + 0.7152 * is[i + 1] + 0.0722 * is[i + 2], p = [0, 1, 2].map((k) => b * ((l + s * (is[i + k] - l) - 127.5) * c + 127.5)), m = [want[i], want[i + 1], want[i + 2]];
      if (kind(...p) && kind(...m)) { n++; for (let k = 0; k < 3; k++) { W[k] += m[k]; I[k] += p[k]; } }
    }
    return W.map((w, k) => (n < 13 ? 1 : Math.min(2, Math.max(0.4, LIN(w / n) / LIN(I[k] / n)))));
  });
}
export function createSeam(app, o) {
  const cam = app.cam, st = { state: "off", session: null, id: null, ms: 0, quiet: 0 }; // (quiet: bytes fetched ahead of any wish)
  let frame = null; import("../game/logic/frame.js").then((m) => { frame = m; });
  let rest = 0, since = 0, away = 0, was = "", last = 0;
  // Asked to go down before the city is ready: the view creeps on towards the place, a line under it fills, and the flight goes
  // on from there, however long it takes: one scroll is enough. Moving the map or zooming out takes the wish back.
  const line = document.createElement("p"), hinted = () => { try { return localStorage.getItem("vnciv-seam-hint"); } catch { return 1; } };
  let ask = null, bye = 0, never = false, plus = null; // (plus: the zoom bar's +, when the step was made on it)
  const atEnd = () => cam.scale >= LAST * 0.98;
  const open = () => cam.maxScale >= LAST; // (the 2.5D view is coming; the flat map alone stops short of that zoom)
  line.className = "seam-line"; line.setAttribute("role", "status"); line.hidden = true;
  line.style.cssText = "position:fixed;left:50%;bottom:116px;transform:translateX(-50%);margin:0;padding:9px 16px 11px;border-radius:10px;background:#1c2024e6;color:#fff;font:500 15px/1.3 inherit;pointer-events:none;z-index:30;overflow:hidden";
  document.body.append(line);
  const LINK = "margin-left:10px;padding:2px 4px;border:0;background:none;color:#ffd98a;font:inherit;text-decoration:underline;cursor:pointer;pointer-events:auto";
  function say(text, ms = 0) {
    clearTimeout(bye); line.hidden = !text; if (line.dataset.t !== text) { line.dataset.t = text; line.textContent = text; }
    if (ms) bye = setTimeout(() => (line.contains(document.activeElement) ? say(text, ms) : say("")), ms); // (not from under the hand of who stands on its link)
  }
  let told = null; loadLevels().catch((e) => console.warn("seamless zoom: level.json", e));
  // Where a square has house outlines but its houses are not in the live archive yet (level.json, counted from the archive's own
  // list whenever another one goes live: pipeline/street/level.py follow), the zoom goes no lower than 2.5D. No switch: a full archive refuses nothing.
  /** Is the street under the map's point (sx, sy) one the zoom may not go down to? Says so, once per stop, with the nearest place that it may. */
  function shut(sx, sy) {
    const [x, y] = cam.toWorld(sx, sy); if (!unbuilt(x, y)) return false;
    if (!atEnd() || (told && Math.hypot(told[0] - cam.x, told[1] - cam.y) < 1)) return true;
    told = [cam.x, cam.y];
    const to = nearestBuilt(x, y); say(t("The street view has not reached this place yet"), 9000);
    if (to) Promise.resolve(app.communes?.load?.()).catch(() => null).then(() => {
      if (line.hidden || !told) return;
      const b = document.createElement("button"), km = Math.max(1, Math.round(Math.hypot(to[0] - x, to[1] - y) / 5)), name = app.communes?.at?.(...to)?.full;
      b.type = "button"; b.style.cssText = LINK;
      b.textContent = name ? t("Nearest: {place} ({km} km)", { place: name, km }) : t("To the nearest place ({km} km)", { km });
      b.addEventListener("click", () => { say(""); app.flyTo(...to, LAST); }); line.append(" ", b);
    });
    return true;
  }
  /** Why this computer never goes down, said, with the 3D page as the way that is left (it opens there too, slowly); "" where it may. */
  function cannot() {
    const w = never ? "software renderer" : o.weak(true);
    if (w) say(w === "off" ? t("The 3D view is turned off in this page's address: the map goes no closer") : w === "slow" ? t("The street view would run too slowly on this computer: the map goes no closer")
      : t("This computer has no graphics chip for the street view: the map goes no closer"), 20000);
    if (w && !line.querySelector("a")) { const a = document.createElement("a"); a.href = "travel"; a.style.cssText = LINK; a.textContent = t("Open the 3D page all the same"); line.append(" ", a); }
    return w;
  }
  function wish(sx, sy, link = cam.link) {
    if (cannot()) return false;
    const no = shut(sx, sy); if (no && atEnd()) return false; // (below the last level + still goes there: over a place without houses it stood at 46 for good)
    if (ask && !ask.full) { if (open()) drop1(); else return (ask.full = !no); } // (a second step while the last level is still loading, or after it was reached: this one is meant for the street)
    if (ask) return true;
    if (o.at() === null) { say(t("There is no street view around here"), 5000); return false; }
    // (full: at the last level, or on a link that waits for it. Else the zoom only waits at the flat map's end: it goes on to the last level, no farther)
    ask = { full: !no && (open() || link?.s >= LAST * 0.98), sx, sy, t0: performance.now(), s: cam.scale, x: cam.x, y: cam.y, calm: matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("no-motion") };
    if (st.state === "failed") st.state = "off";
    if (o.at() === undefined) say(t("On the way down to the street…")); // (the list of cities is not in yet: nothing else would show)
    tick(); requestAnimationFrame(creep); return true;
  }
  function drop1() { ask = null; cam.maxScale = Math.min(cam.maxScale, LAST); say(""); }
  function creep(now) {
    if (!ask) return;
    if (o.weak()) { drop1(); cannot(); return; } // (found out while it waited)
    const a = ask, s = now - a.t0, up = open();
    if (up && (!a.from || (a.full && cam.scale > a.from.s * (CREEP / a.from.s) ** (1 - Math.exp((a.from.t - now) / 9000))))) a.from = { t: now, s: cam.scale }; // (the wheel ran ahead of it: on from there, it stood at 160 until the creep had caught up)
    const w = up && !a.full ? a.from.s * (LAST / a.from.s) ** Math.min(1, (now - a.from.t) / 900) : up ? a.from.s * (CREEP / a.from.s) ** (1 - Math.exp((a.from.t - now) / 9000)) : 0;
    if (cam.scale < a.s - 0.01 || cam.flight || cam.zoomTarget?.scale < a.s - 0.01 || Math.hypot(cam.x - a.x, cam.y - a.y) * cam.scale > 2) return drop1();
    if (st.state !== "building" && o.at() === null) { drop1(); say(t("There is no street view around here"), 5000); return; }
    if (!a.full && w >= LAST * 0.999) { cam.zoomAt(a.sx, a.sy, LAST / cam.scale); app.markMoved?.(); app.requestDraw(); return drop1(); }
    if (a.full && up && st.near && st.state === "ready" && app.atlas25d?.settled !== false) { const { sx, sy } = a; drop1(); if (go(sx, sy)) return; }
    if (a.full && !a.heard && s > 1500) { a.heard = true; if (line.hidden) say(t("On the way down to the street…"), 4000); } // (who does not see the view creep on heard nothing for ten seconds after his step)
    if (a.full && !a.told && s > TELL) { a.told = true; say(t("The street is still loading: you go down by yourself as soon as it is here. On a slow connection this can take a few minutes.")); } // (by the wait itself: a browser calls a line of 1.6 Mbit/s fast)
    if (st.state === "failed" && now - st.failedAt > AGAIN) { st.state = "off"; say(t("The street view could not load yet. Trying again…"), 5000); tick(); }
    if (!a.calm && up && w > cam.scale * 1.002) { /* (a pixel at the picture's edge: as it slows the map is not drawn anew each frame for less, the build has the time) */ cam.maxScale = Math.max(LAST, w); cam.zoomTarget = null; cam.zoomAt(a.sx, a.sy, w / cam.scale); app.markMoved?.(); app.requestDraw(); }
    Object.assign(a, { s: cam.scale, x: cam.x, y: cam.y });
    requestAnimationFrame(creep);
  }
  // Ahead of the wish: the map resting over a city, from the city level on, fetches what its streets are built from, a file at
  // a time and behind everything else, in the order the build asks (tools/ahead.py); moving away stops it.
  // Who may never go down pays little: up to the flat map's closest zoom only the list's first files (`quiet` of them, 5 MB at most, the
  // same for every city), the rest and the city from above once the zoom goes past it; on a slow or a metered line nothing before he asks.
  const thrifty = () => { const c = navigator.connection; return !!c && (c.saveData || (c.effectiveType && c.effectiveType !== "4g")); }; // (not by c.downlink: a browser that has measured nothing yet gives 1.4 to 2.7 for a cable as well)
  let going = null, slowSaid = false; const had = new Set();
  function ahead(id) {
    const all = cam.scale >= NEAR;
    if (id && going?.id === id && going.all === all) return;
    going?.stop.abort(); going = null; if (!id || thrifty()) return;
    const job = going = { id, all, stop: new AbortController() }, get = (u) => fetch(new URL(u, document.baseURI), { priority: "low", signal: job.stop.signal });
    (async () => {
      const list = await get("data/game/ahead.json").then((r) => r.json());
      const fill = (q) => Promise.all([0, 1, 2].map(async () => { for (let u; !job.stop.signal.aborted && (u = q.shift());) { if (had.has(u)) continue; had.add(u); try { const b = await (await get(u)).arrayBuffer(); st.quiet += b.byteLength; } catch { had.delete(u); } } }));
      await fill(all ? [...list.files] : list.files.slice(0, list.quiet));
      if (all && !job.stop.signal.aborted) await (await import("../game/farcity.js")).farBytes(cam.x, cam.y);
    })().catch(() => { if (going === job) going = null; });
  }
  async function build(id) {
    const layer = o.layer(), t0 = performance.now();
    if (isSoftwareGpu(rendererName(layer.renderer))) { never = true; st.state = "failed"; if (ask) { drop1(); wish(); } return; } // (half a million houses: not without a GPU, features/flight.js; nothing is built, nobody waits)
    st.state = "building"; st.near = false; st.share = 0; st.id = id; o.hold(true);
    const lent = layer.lend(), under = { canvas: layer.canvas, renderer: layer.renderer, city: id, at: [cam.x, cam.y], surface: lent.surface, sink: lent.sink, busy: () => cam.scale >= 30 && !app.atlas25d?.stands && !app.atlas25d?.stats.why && performance.now() - t0 < LONG, still: () => !!ask || (!cam.moving && !cam.flight && !cam.zoomTarget), /* (somebody waits for it: the slow creep may drop a frame, the build must not wait for each) */ done() { lent.surface(); st.state = "off"; st.session = null; o.hold(false); o.release(); } };
    import("../game/farcity.js").then((m) => m.farFiles(cam.x, cam.y)).catch(() => {}); // (the way down starts over it: on its way while the street is built)
    await app.game.open({ under });
    const G = app.game.mode?.isOpen() ? window.__game : null;
    if (st.state !== "building") return; // (let go meanwhile)
    if (!G?.world) { G?.exit(); st.state = "failed"; st.failedAt = performance.now(); return; }
    st.session = G; st.state = "ready"; st.ms = Math.round(performance.now() - t0);
    follow(true);
    rehearse(G);
  }
  /** The way down once through, unseen, a picture at a time between the map's own frames (flight.js rehearse). */
  async function rehearse(G) {
    const t0 = performance.now();
    const here = async () => { for (const t1 = performance.now(); performance.now() - t1 < GROUND && st.session === G && G.below && !G.flight?.there(); ) await new Promise((ok) => setTimeout(ok, 100)); }; // (nobody sets out over ground that is not in yet: the sea's blue showed through, for ten seconds in the country)
    for (const s of [0, 0.3, 0.55, 0.75, 0.9, ...Array(20).fill(0.97)]) { st.share = s; if (s > 0.95 && !st.near) await here(); if (st.session !== G || !G.below) return; if (s > 0.95) st.near = G.near = true; for (let n = 0; n < 200; n++) {
      await new Promise((ok) => setTimeout(ok, s > 0.95 ? 250 : ask ? 4 : 16));
      if (st.session !== G || !G.below || !G.flight || G.flight.go) return;
      if (cam.moving || document.hidden) { n--; continue; }
      if (!G.flight.rehearse(s)) break;
    } }
    st.warm = Math.round(performance.now() - t0); // (how long it took: the checks wait for it)
  }
  /** What the map shows at window point (cx, cy), as the flight's pose (scene metres). */
  function poseAt(cx, cy, G = st.session) {
    const r = document.getElementById("map").getBoundingClientRect(), w = (x, y) => frame.toLocal(G.C, ...cam.toWorld(x - r.left, y - r.top));
    const [x, y] = w(cx, cy), [x1, y1] = w(cx, cy - 100), mpp = Math.hypot(x1 - x, y1 - y) / 100;
    return { x, y, z: G.world.ground(x, y), d: (innerHeight * mpp) / (2 * Math.tan(((G.flight?.fov ?? G.world.camera.fov) * Math.PI) / 360)), yaw: Math.atan2(x1 - x, y1 - y), pitch: Math.atan(1 / Math.max(0.05, app.atlas25d?.tiltOf(cam.scale) ?? 0)) };
  }
  // while it waits, the session looks at what the map looks at: the streets there load, and one picture sends them to the GPU
  let at = null, drawn = -1;
  function follow(force) {
    const G = st.session; if (!G?.flight || !G.below) return;
    const key = `${Math.round(cam.x * 2)},${Math.round(cam.y * 2)}`, S = G.stream, n = S.stats.builds + (S.detail?.count ?? 0);
    if (!cam.moving && G.farAt && Math.max(Math.abs(cam.x - G.farAt[0]), Math.abs(cam.y - G.farAt[1])) > 25 && !G.flight.go) { st.near = G.near = false; G.farAt = [cam.x, cam.y]; G.flight.move(G.farAt).then((ok) => ok && rehearse(G)).catch((e) => console.warn("seamless zoom: no far city here", e)); }
    if (key !== at || force) { at = key; G.flight.over(poseAt(innerWidth / 2, innerHeight / 2)); }
    S.update(cam.x, cam.y, "walk");
    if (!cam.moving && !S.stats.queued && n !== drawn) { drawn = n; G.update(0, performance.now() / 1000); G.render(); }
  }
  /** The step past the last level at the map's point (sx, sy): down there, if the city is ready. → is it on its way? */
  function go(sx, sy) {
    const G = st.session; if (shut(sx, sy) || st.state !== "ready" || !st.near || app.atlas25d?.settled === false) return wish(sx, sy);
    if (!G.below || !G.flight) return false;
    plus = document.activeElement?.closest?.(".zb-in");
    const r = document.getElementById("map").getBoundingClientRect(), a = poseAt(innerWidth / 2, innerHeight / 2), to = poseAt(sx + r.left, sy + r.top);
    // (a still of the map lies under the fade: the map itself is let go at surface() and pales)
    const map = document.getElementById("map"), want = points(map), still = document.createElement("canvas"); still.id = "seam-still"; still.width = map.width; still.height = map.height; still.getContext("2d").drawImage(map, 0, 0);
    still.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;pointer-events:none`; map.after(still);
    const lift = () => { G.lift(); setTimeout(() => still.remove(), 900); };
    G.surface(); G.flight.over(a); G.flight.fly({ x: to.x, y: to.y });
    G.update(0, performance.now() / 1000); G.render(); // (the canvas has its new size: its first picture before it is shown)
    // the flight's first picture, still unseen, beside the map's: the light, contrast and saturation that make it look alike (flight.js asMap)
    // then, in three more, the tint of its water and its green (tints: the picture's own tone curve bends the first guess)
    let n = 0, more = 3; G.asMap = null;
    const look = () => {
      const d = ++n > 1 && points(G.canvas), q = d && spread(d);
      if (q && (q[1] > 4 || n > 20)) { G.asMap ||= [...alike(spread(want), q), [1, 1, 1], [1, 1, 1]]; if (!more--) return lift(); tints(want, d, G.asMap).forEach((t, i) => { G.asMap[3 + i] = G.asMap[3 + i].map((v, k) => Math.min(2.5, Math.max(0.3, v * t[k]))); }); }
      else if (n > 40) return lift();
      requestAnimationFrame(look); // (its very first is the bare sky)
    };
    requestAnimationFrame(look);
    return true;
  }
  /** The way back up is asked for: the map goes to the player's place at its last level, unseen, and its 2.5D houses are built meanwhile. */
  function back(G) {
    [cam.x, cam.y] = frame.toMap ? frame.toMap(G.C, G.px, G.py) : G.stream.F.toM(G.px, G.py); cam.scale = cam.maxScale;
    app.atlas25d?.come?.();
  }
  /** → the pose of the map's picture there (the flight's way up ends in it). */
  function over(G) {
    return poseAt(innerWidth / 2, innerHeight / 2, G);
  }
  /** The session's last picture is the map's: the map takes over under a still of it, which fades once the houses stand. */
  function up(G) {
    app.atlas25d?.settle?.();
    const still = document.createElement("canvas"), t0 = performance.now(), { x, y, scale } = cam; still.id = "seam-up";
    still.width = G.canvas.width; still.height = G.canvas.height; still.getContext("2d").drawImage(G.canvas, 0, 0);
    still.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;transition:opacity .4s"; still.style.filter = G.canvas.style.filter;
    document.getElementById("map").after(still);
    // (the history entry the map comes back to carries the place it was left at, rounded: this one instead, before the map reads it)
    addEventListener("popstate", () => { const at = [cam.x, cam.y, cam.scale]; setTimeout(() => { cam.stop(); [cam.x, cam.y, cam.scale] = at; app.requestDraw(); }); /* (and it does not fly there: come late, on a busy machine, it slid the map 6 px aside once the still was gone. The page's own reading of the link, app/api.js, has begun a flight before this, and the link put right begins another) */ const h = location.hash.slice(1).split("&").filter((q) => q && !q.startsWith("at=")); history.replaceState(history.state, "", `#${[`at=${x.toFixed(2)},${y.toFixed(2)},${scale}`, ...h].join("&")}`); }, { once: true, capture: true });
    // the street stays built under the map: down again at once (tick() lets it go once the map has left it for AWAY)
    if (G.backUnder?.()) { st.near = G.near = true; at = null; drawn = -1; } else { G.stay = true; G.exit(); } // (stay: the map is where it belongs already)
    app.markMoved?.(); app.requestDraw();
    (plus?.isConnected ? plus : document.getElementById("map")).focus({ preventScroll: true }); // (back where he left the map, or the keyboard stood nowhere)
    const input = new AbortController(); // (the still goes at once when the map is moved)
    for (const k of ["wheel", "pointerdown", "keydown"]) addEventListener(k, () => input.abort(), { capture: true, signal: input.signal });
    const wait = setInterval(() => {
      const s = app.atlas25d?.stats, there = s?.mode === "world" && !s.queued && s.alpha > 0.97 && (s.detail ? s.drawn >= s.detail : s.ahead || performance.now() - t0 > 3000); // (its street tiles too, where it has any)
      if (!input.signal.aborted) { cam.stop(); cam.x = x; cam.y = y; cam.scale = scale; } // (a link's own way of setting the view is a few px off, and it flies there: a moving map paints itself whole, four times over at Hạ Long)
      if (!there && !input.signal.aborted && performance.now() - t0 < 12000) return;
      clearInterval(wait); input.abort(); still.style.opacity = 0; setTimeout(() => still.remove(), 450);
    }, 16);
  }
  const drawn25 = () => { const s = app.atlas25d?.stats; return !s || !!s.why || s.whole || (s.mode === "world" && !s.queued); };
  function drop() { if (st.state !== "off" && st.state !== "failed") window.__game?.exit(); }
  function tick() {
    const under = st.state === "building" || (st.state === "ready" && !st.near); // (what the way down still needs, on the one sign: ext/loadsign.js)
    report("down", under ? { share: st.state === "ready" ? 0.8 + 0.2 * st.share : 0.8 * (window.__game?.load?.share || 0), place: t("the way down to the street") } : null);
    if (app.motion.paused() || document.hidden) return;
    const tn = performance.now(), end = cam.scale >= LAST * 0.98, here = (ask || cam.scale >= NEAR) && (ask?.full || !unbuilt(cam.x, cam.y)) && o.at(), key = here ? here.id : "";
    if (told && (cam.scale < LAST * 0.7 || Math.hypot(told[0] - cam.x, told[1] - cam.y) > 1)) { told = null; say(""); } // (another stop: said again there)
    if (key !== was) { was = key; since = tn; }
    if (key) away = tn;
    const into = cam.scale >= SOON && cam.scale >= last; last = cam.scale;
    if (cam.moving && !into) rest = tn;
    if (tn - rest >= STILL && cam.scale >= CITY && !never && !o.weak()) { const [d, id] = o.toward() || [1e9]; ahead(d < CLOSE && !/^open-/.test(id) ? id : null); }
    if (st.state === "ready") follow();
    if (st.near && st.state === "ready" && end && key && !ask && !hinted()) { say(t("Scroll in once more, or press +, to go down to the street"), 7000); try { localStorage.setItem("vnciv-seam-hint", "1"); } catch { /* next time again */ } }
    // (on a slow or a metered line nothing is built before he asks: he is told that he can, and that it takes a while)
    if (st.state === "off" && end && key && !ask && !slowSaid && line.hidden && thrifty() && !o.weak()) { slowSaid = true; say(t("On a slow connection the street loads only when you ask: scroll in once more, or press +. It can take a few minutes."), 12000); }
    if (st.state === "failed" && !key && !never) st.state = "off"; // (another try the next time)
    if (st.state === "off" && key && (ask || (!thrifty() && tn - rest >= STILL && tn - since >= STILL && (drawn25() || tn - since > FIRST))) && o.layer() && app.game && !app.game.mode?.isOpen()) build(key).catch((e) => { console.warn("seamless zoom: no world", e); st.state = "failed"; st.failedAt = performance.now(); });
    else if ((st.state === "ready" && key && key !== st.id) || (st.state !== "off" && tn - away > AWAY)) drop();
  }
  setInterval(tick, TICK);
  return Object.assign(st, { able: () => !never && !o.weak(), tick, drop, go, wish, back, over, up, stands: () => app.atlas25d?.built ?? true });
}
