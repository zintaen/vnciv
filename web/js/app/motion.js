// app.motion: the shared animation engine (docs/DATA_CONTRACTS.md "Motion"). main.js owns the frame loop; this
// module keeps the registered motion items and tweens, says whether the loop must keep running, and draws the items.
// An idle map still draws no frames: frames are requested only while a tween runs or an item's active() is true,
// and only while motion is enabled (the Effects switch, tab visible). The system's reduced-motion setting is the
// switch's default until the reader picks (owner, 2026-11-29): Effects then start off, and turning them on is honoured.

import { createDeclutter, PRIORITY } from "./declutter.js";

const KEY = "vnciv-motion";
const BUDGET_MS = 6; // average motion draw time per frame above which ambient items drop to half rate (lowPower)
const WINDOW_MS = 2000;
const MAX_STEP_MS = 50;
const DBG = () => globalThis.__mapDebug; // set only by tools/sweep2d.py

export const EASE = {
  linear: (p) => p,
  out: (p) => 1 - (1 - p) ** 3,
  in: (p) => p * p * p,
  inOut: (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2),
};

// The Effects switch is off (the reader's choice, or by default the system's reduced-motion setting). Code that used
// to read matchMedia("(prefers-reduced-motion: reduce)") reads this, so a reader who turns Effects on gets them.
let off = (() => { // (from the first line on, also where no createMotion runs: /travel)
  try { const saved = localStorage.getItem(KEY); return saved === "0" || (saved !== "1" && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch { return false; }
})();
export const reducedMotion = { get matches() { return off; } };

let covered = () => false;
const line = [];
const nextTurn = () => (document.hidden ? setTimeout : requestAnimationFrame)(() => setTimeout(() => { line.shift()(); if (line.length) nextTurn(); }));
/** → Promise: a task of its own for a piece of the map's work. While the map is covered these pieces, whoever's they are, come one a frame:
 *  coming up from the street the map wakes, and three or four of 30 ms each in one frame held the flight up for 100 ms and more. */
export const turn = () => new Promise((ok) => { if (!covered()) setTimeout(ok); else if (line.push(ok) === 1) nextTurn(); });

export function createMotion({ requestDraw }) {
  const reduce = (() => {
    try { return matchMedia("(prefers-reduced-motion: reduce)"); } catch { return { matches: false }; }
  })();
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* storage blocked: the default */ }
  let chosen = saved === "0" || saved === "1";
  let user = chosen ? saved === "1" : !reduce.matches;
  off = !user;
  const items = []; // sorted by z
  const tweens = new Set();
  const listeners = new Set();
  const t0 = performance.now();
  let lastNow = 0, lastOn = null;
  let lowPower = false, winStart = 0, winMs = 0, winN = 0, frameMs = 0;
  // Reused every frame (no garbage per frame).
  // the frame's icon declutter (app/declutter.js): f.claim(x0, y0, x1, y1, p) in map units before an icon draws; false =
  // leave it out this frame (another item's icon, a static icon or a label is there). f.free(...) tests without claiming.
  const dc = createDeclutter();
  let owner = "";
  const f = { t: 0, dt: 0, dpr: 1, w: null, raw: null, cssW: 0, cssH: 0, lowPower: false, moving: false, still: false, active: false,
    claim: (x0, y0, x1, y1, p = PRIORITY.icon) => dc.claim(x0, y0, x1, y1, p, owner),
    free: (x0, y0, x1, y1, p = PRIORITY.icon, pmax = Infinity) => dc.free(x0, y0, x1, y1, p, owner, pmax),
    declutter: dc, PRIORITY };

  const enabled = () => user && !document.hidden;

  function finishAll() {
    // (an onDone may cancel or start other tweens: end only the ones still running)
    for (const tw of [...tweens]) if (tweens.has(tw)) end(tw);
  }
  function end(tw) {
    tweens.delete(tw);
    try { tw.onUpdate?.(tw.to, 1); tw.onDone?.(); } catch (err) { console.error("motion tween failed", err); }
  }
  function check() {
    const on = enabled();
    off = !user;
    document.documentElement.classList.toggle("no-motion", !user);
    // Effects off or reduced motion: every tween lands. A hidden tab only pauses them (no frames run), so a replay
    // or a fade carries on when the tab comes back (a frame advances a tween by at most MAX_STEP_MS).
    if (!user) finishAll();
    if (on === lastOn) return;
    lastOn = on;
    lastNow = 0;
    for (const fn of [...listeners]) {
      try { fn(on); } catch (err) { console.error("motion change handler failed", err); }
    }
    requestDraw();
  }
  document.addEventListener("visibilitychange", check);
  reduce.addEventListener?.("change", () => { if (!chosen) user = !reduce.matches; check(); }); // no pick yet: follow the system

  // Ambient motion runs for as long as the page is being looked at (owner, 2026-11-29: no battery saving, no pause after
  // a minute): it holds still only while the window is not focused (another app or tab in front; a hidden tab already
  // stops the loop through enabled()). An embed in someone's article counts as looked at while it is visible.
  const framed = (() => { try { return window.top !== window; } catch { return true; } })();
  // Starts as looked at whenever the tab shows: right after typing the address and Enter, the focus is still in the
  // browser's address bar (hasFocus() false), and the map stood still until the first scroll or click. Only a real
  // blur (another app or tab in front) stops it; a hidden tab stops through enabled().
  let focused = true;
  const wake = () => { if (!focused) { focused = true; requestDraw(); } };
  globalThis.addEventListener?.("focus", wake);
  if (!framed) globalThis.addEventListener?.("blur", () => { focused = false; });
  for (const ev of ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"]) globalThis.addEventListener?.(ev, wake, { passive: true, capture: true });

  const isActive = (it) => {
    try { return !!it.active?.(); } catch (err) { warn(it, err); return false; }
  };
  function warn(it, err) {
    if (it._warned) return;
    it._warned = true;
    console.error(`motion item "${it.id}" failed`, err);
  }

  const motion = {
    get enabled() { return enabled(); },
    get lowPower() { return lowPower; },
    /** The user switch (persisted). */
    get userEnabled() { return user; },
    setEnabled(on) {
      user = !!on;
      chosen = true;
      try { localStorage.setItem(KEY, user ? "1" : "0"); } catch { /* ignore */ }
      check();
    },
    on(name, fn) {
      if (name !== "change" || typeof fn !== "function") return () => {};
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    register(it) {
      if (!it || !it.id || typeof it.draw !== "function") throw new Error("motion.register({id, z, active(), draw(ctx, cam, app, f)})");
      const k = items.findIndex((x) => x.id === it.id);
      if (k >= 0) items.splice(k, 1);
      items.push(it);
      items.sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
      requestDraw();
      return () => {
        const j = items.indexOf(it);
        if (j >= 0) items.splice(j, 1);
        requestDraw();
      };
    },
    tween({ from = 0, to = 1, ms = 400, ease = "inOut", onUpdate, onDone } = {}) {
      const tw = { from: +from, to: +to, ms: Math.max(1, +ms || 1), ease: typeof ease === "function" ? ease : EASE[ease] || EASE.inOut, onUpdate, onDone, last: performance.now(), elapsed: 0 };
      if (!enabled()) { end(tw); return () => {}; }
      tweens.add(tw);
      requestDraw();
      return () => { tweens.delete(tw); };
    },
    /** Count an element's text from its last number to `to`, formatted by fmt(v) (the end shows fmt(to) exactly). */
    countTo(el, to, fmt = String, ms = 650) {
      if (!el) return;
      const from = parseFloat(el.dataset.motionNum);
      el.dataset.motionNum = String(to);
      counting.get(el)?.();
      if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) { el.textContent = fmt(to); return; }
      counting.set(el, motion.tween({
        from, to, ms, ease: "out",
        onUpdate: (v, p) => { el.textContent = fmt(p >= 1 ? to : v); },
        onDone: () => counting.delete(el),
      }));
    },
    items: () => items.map((x) => x.id),
    /** True while the window is not focused: ambient motion holds still (zero frames) until it is again. */
    get idle() { return !focused; },
    /** A frame cap for an ambient item: at most one frame per `gap` ms. due() says whether this frame may draw; when
     *  not, a timer asks for one (request()) ~8 ms before the next slot (rAF then waits for vsync), re-checking when
     *  it fires, since a frame drawn meanwhile by anything else counts (drew()). */
    frameCap(gap, request = requestDraw) {
      let last = 0, timer = 0;
      const arm = (wait) => {
        if (timer) return;
        timer = setTimeout(() => {
          timer = 0;
          if (focused === false) return; // unfocused: no frame (wake() on focus draws again, and due() re-arms)
          const w = last + gap - performance.now();
          if (w <= 9) request(); else arm(w);
        }, Math.max(0, wait - 8));
      };
      return {
        due() {
          const wait = last + gap - performance.now();
          if (wait <= 9) return true; // within about half a 60 Hz frame: the next one is close enough
          arm(wait);
          return false;
        },
        // A capped frame that came up to 9 ms early (due() allows it, and a 120 Hz screen or a slow main thread
        // lands it there) counts from its slot, not from now: else the frames ran every ~25 ms, 40 fps.
        drew() {
          const d = performance.now() - last;
          if (d < 0) return; // this frame already counted (two items share a cap)
          last = d >= gap - 9 && d < gap ? last + gap : last + d;
        },
      };
    },
  };
  const counting = new WeakMap();

  // --- called by main.js -----------------------------------------------------------------------------------------
  /** Advance the tweens (before drawing). */
  motion._step = (now) => {
    if (lastOn === null) check();
    f.t = (now - t0) / 1000;
    f.dt = lastNow && now - lastNow < 250 ? (now - lastNow) / 1000 : 1 / 60;
    lastNow = now;
    if (frameMs > 0) {
      // Frame budget: the 2 s average of the time spent in active items' draws, per frame that drew them.
      winMs += frameMs;
      winN++;
      frameMs = 0;
      if (!winStart) winStart = now;
      if (now - winStart >= WINDOW_MS) {
        const avg = winMs / winN;
        if (!lowPower && avg > BUDGET_MS) lowPower = true;
        else if (lowPower && avg < BUDGET_MS / 2) lowPower = false;
        winStart = winMs = winN = 0;
      }
    }
    for (const tw of [...tweens]) {
      // Each frame advances a tween by at most MAX_STEP_MS, so a slow frame (a static re-render right after a lens
      // change, a 4x-throttled phone) stretches the animation instead of skipping it.
      tw.elapsed += Math.min(MAX_STEP_MS, Math.max(0, now - tw.last));
      tw.last = now;
      const p = Math.min(1, tw.elapsed / tw.ms);
      if (p >= 1) { end(tw); continue; }
      try { tw.onUpdate?.(tw.from + (tw.to - tw.from) * tw.ease(p), p); } catch (err) { console.error("motion tween failed", err); tweens.delete(tw); }
    }
  };
  /** 0 = nothing to animate, 1 = full rate (tweens, non-ambient items), 2 = ambient items only (half rate if lowPower). */
  // pause(true, who) while a view covers the map: DATA_CONTRACTS "Motion"
  const pausedBy = new Set();
  let paused = false;
  const covers = new Set();
  let freedAt = 0;
  const each = (f) => [...covers].map((h) => { try { return f(h); } catch (e) { console.warn(e); } });
  motion.pause = (v, who = "") => {
    const was = pausedBy.size > 0;
    if (v) pausedBy.add(who); else pausedBy.delete(who);
    paused = pausedBy.size > 0;
    if (paused) { if (!was && each((h) => h.release(who)).some(Boolean)) freedAt = performance.now(); return; }
    if (!was) return;
    paused = true;
    const go = () => { if (!pausedBy.size) { paused = false; requestDraw(); } };
    const all = each((h) => h.restore?.()).filter((r) => r?.then);
    if (!all.length) go(); else Promise.race([Promise.allSettled(all), new Promise((r) => setTimeout(r, 2500))]).then(go);
  };
  /** The cover is about to go: what the layers marked `early` let go comes back now (→ a promise), not in the first frames of the map; their restore() at the uncovering then finds it done. */
  motion.soon = () => Promise.allSettled(each((h) => (h.early ? h.restore?.() : null)));
  motion.releasable = (h) => { covers.add(h); return () => covers.delete(h); };
  motion.settled = (w = freedAt && freedAt + 800 - performance.now()) => new Promise((r) => (w > 0 ? setTimeout(() => (globalThis.requestIdleCallback ? requestIdleCallback(r, { timeout: 400 }) : r()), w) : r()));
  /** Is a view covering the map? (main.js draws nothing then: no frames, no stepped static render) */
  covered = motion.paused = () => paused;
  motion._wants = () => {
    if (!enabled() || paused) return 0;
    if (tweens.size) return 1;
    let want = 0;
    for (const it of items) if (isActive(it)) { if (it.ambient === false) return 1; want = 2; }
    return want;
  };
  /** Draw the items with zMin <= z < zMax in the world transform; labelClip (Path2D in km, evenodd) clips the
   * items flagged belowLabels so the cached map's labels show above them. */
  motion._draw = (ctx, cam, app, { dpr, zMin = -Infinity, zMax = Infinity, moving = false, labelClip = null, seeds = null }) => {
    if (!items.length) return;
    if (zMin === -Infinity) { // a new frame: the declutter starts from the static map's labels and icons in view
      const s0 = cam.scale;
      dc.reset(48 / s0);
      // (labels and icons keep their css px size: while a gesture shows the cached map stretched, their boxes are taken
      // at the size the settled map will draw them, so a figure drawn through a pinch is the one drawn at rest there,
      // core/rules.js countKept; loop 2D: the v2 street tiles' lamps and signs along named streets, 40% hidden mid-pinch)
      const v = seeds && cam.view(), k = seeds?.s ? seeds.s / s0 : 1;
      for (const [list, p] of [[seeds?.[0], PRIORITY.label], [seeds?.[1], PRIORITY.site]]) {
        for (const b of list || []) {
          if (!(b[2] > v.x0 && b[0] < v.x1 && b[3] > v.y0 && b[1] < v.y1)) continue;
          if (k === 1) { dc.claim(b[0], b[1], b[2], b[3], p, "static"); continue; }
          const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, hx = ((b[2] - b[0]) / 2) * k, hy = ((b[3] - b[1]) / 2) * k;
          dc.claim(cx - hx, cy - hy, cx + hx, cy + hy, p, "static");
        }
      }
    }
    const on = enabled();
    f.dpr = dpr; f.w = app.w; f.raw = app.w?.raw ?? null; f.cssW = cam.w; f.cssH = cam.h;
    f.lowPower = lowPower; f.moving = moving; f.still = !on;
    const s = cam.scale, tStart = performance.now();
    let drew = false;
    for (const it of items) {
      const z = it.z ?? 0;
      if (z < zMin || z >= zMax || it.hidden) continue;
      f.active = on && isActive(it);
      drew ||= f.active;
      owner = it.id;
      if (DBG()) { DBG().layer = it.id; DBG().clipped = !!(labelClip && it.belowLabels); } // (tools/sweep2d.py tags what each item draws)
      ctx.save();
      ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (cam.w / 2 - cam.x * s), dpr * (cam.h / 2 - cam.y * s));
      if (labelClip && it.belowLabels) ctx.clip(labelClip, "evenodd"); // (world km: everything outside the map labels)
      try { it.draw(ctx, cam, app, f); } catch (err) { warn(it, err); }
      ctx.restore();
    }
    if (DBG()) { DBG().layer = null; DBG().clipped = false; }
    if (drew) frameMs += performance.now() - tStart || 1e-3;
  };
  return motion;
}
