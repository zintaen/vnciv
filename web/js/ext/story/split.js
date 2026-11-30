// Split-screen compare (opened from the data hub, ext/analysis): two themes side by side. The live map is the left
// side (its lens is the app's own: app.setLens), the right side is the same view drawn with another lens. The right
// side is rendered once per view change into an offscreen canvas (render/snapshot.js renderToCanvas, with a shallow
// copy of the prepared world recoloured by world.js applyLens), and every frame only that canvas is drawn, clipped
// to the right of the divider, by a world-space overlay. Both sides show the latest data (no years).
import { t } from "../../i18n.js";
import { applyLens } from "../../world.js";
import { renderToCanvas } from "../../render/snapshot.js";

const SETTLE_MS = 220;
const CSS = `
.story-split { position: fixed; z-index: 11; width: 0; pointer-events: none; }
.story-split[hidden] { display: none; }
.story-split-line { position: absolute; top: 0; bottom: 0; left: -1px; width: 2px; background: #f2d27a; box-shadow: 0 0 0 1px rgba(0,0,0,.55); }
.story-split-knob { position: absolute; top: 50%; left: 0; transform: translate(-50%, -50%); width: 36px; height: 36px; border-radius: 50%; pointer-events: auto;
  cursor: ew-resize; touch-action: none; background: #223244; color: #f2d27a; border: 2px solid #f2d27a; font-size: 16px; padding: 0; }
.story-split-knob:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
.story-split-tag { position: absolute; top: 8px; white-space: nowrap; padding: 2px 7px; font-size: 12px; color: var(--ink); background: rgba(16,25,35,.88);
  border: 1px solid var(--line); border-radius: 4px; }
.story-split-l { right: 10px; } .story-split-r { left: 10px; }
@media (max-width: 700px), (max-height: 500px) and (max-width: 1000px) { .story-split-tag { top: auto; bottom: 8px; font-size: 11px; } .story-split-knob { top: 78%; } }`;

export function createSplit(app, { onRender } = {}) {
  const w = app.w, raw = w.raw;
  let on = false, frac = 0.5, moved = false, right = { lens: null };
  const off = { cv: document.createElement("canvas"), key: "", ready: false, x0: 0, y0: 0, wKm: 0, hKm: 0 };
  let timer = 0, pending = "";

  // --- render -------------------------------------------------------------------------------------------------
  const lensById = (id) => (id ? app.data.lenses?.lenses?.find((l) => l.id === id) || null : null);
  const layersSig = () => app.staticLayers().map((l) => (typeof l.visible === "function" ? (l.visible() ? 1 : 0) : 1)).join("");
  const keyNow = () => {
    const c = app.cam;
    return `${right.lens}|${c.x.toFixed(2)},${c.y.toFixed(2)},${c.scale.toFixed(5)},${c.w}x${c.h}|${layersSig()}|${app.state.selectedCity?.id || ""}|${app.state.selectedState ?? ""}`;
  };
  function render() {
    timer = 0;
    if (!on) return;
    const c = app.cam, dpr = Math.min(2, devicePixelRatio || 1);
    const W = Math.max(1, Math.round(c.w * dpr)), H = Math.max(1, Math.round(c.h * dpr));
    if (off.cv.width !== W || off.cv.height !== H) { off.cv.width = W; off.cv.height = H; }
    const base = lensById(right.lens);
    if (base && !base.values && app.lensValues) { app.lensValues(base).then((v) => { if (v && on) schedule(0); }); return; } // values load on demand
    const lens = base;
    const wB = { ...w };
    applyLens(wB, lens, null);
    const t0 = performance.now();
    renderToCanvas(off.cv, c, wB, { ...app.state, lens, band: null, hoverCell: -1 }, app.data.nation, {
      banners: false, dpr, fit: "same", app, staticLayers: app.staticLayers().filter((l) => l.snapshot !== false),
    });
    if (app.perf) app.perf.splitRender = performance.now() - t0;
    off.x0 = c.x - c.w / 2 / c.scale; off.y0 = c.y - c.h / 2 / c.scale; off.wKm = c.w / c.scale; off.hKm = c.h / c.scale;
    off.key = keyNow();
    off.ready = true;
    follow();
    app.requestDraw();
    onRender?.();
  }
  const schedule = (ms = SETTLE_MS) => { clearTimeout(timer); timer = setTimeout(render, ms); };

  // --- the divider --------------------------------------------------------------------------------------------
  if (!document.getElementById("split-style")) {
    const st = document.createElement("style");
    st.id = "split-style";
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  const bar = document.createElement("div");
  bar.className = "story-split";
  bar.hidden = true;
  bar.innerHTML = `<div class="story-split-line"></div><button type="button" class="story-split-knob" role="slider" aria-valuemin="0" aria-valuemax="100"
      aria-label="${t("Split position")}" title="${t("Drag, or use ← → (Shift for big steps)")}">⇔</button>
    <span class="story-split-tag story-split-l"></span><span class="story-split-tag story-split-r"></span>`;
  document.body.appendChild(bar);
  const knob = bar.querySelector(".story-split-knob"), tagL = bar.querySelector(".story-split-l"), tagR = bar.querySelector(".story-split-r");
  function place() {
    const a = app.visibleArea();
    const x = a.x0 + frac * (a.x1 - a.x0);
    bar.style.left = `${x}px`;
    bar.style.top = `${a.y0}px`;
    bar.style.height = `${Math.max(60, a.y1 - a.y0)}px`;
    knob.setAttribute("aria-valuenow", String(Math.round(frac * 100)));
    knob.setAttribute("aria-valuetext", t("{p}% of the map shows the left side", { p: Math.round(frac * 100) }));
  }
  const setFrac = (f, user = true) => { moved = moved || user; frac = Math.max(0.03, Math.min(0.97, f)); place(); app.requestDraw(); };
  // Until the user moves it, the divider sits on the mean x of the land hexes in view (Vietnam is narrow: the middle
  // of the screen is mostly sea).
  const rem = new Set(raw.remote || []);
  const follow = () => { if (!moved) setFrac(Math.max(0.1, Math.min(0.9, landFrac())), false); };
  function landFrac() {
    const a = app.visibleArea(), v = app.cam.view();
    let sum = 0, k = 0;
    raw.owner.forEach((o, i) => {
      if (o < 0 || rem.has(i)) return;
      const x = w.grid.cx(i), y = w.grid.cy(i);
      if (x >= v.x0 && x <= v.x1 && y >= v.y0 && y <= v.y1) { sum += x; k++; }
    });
    if (!k) return 0.5;
    const [sx] = app.cam.toScreen(sum / k, 0);
    return (sx - a.x0) / Math.max(1, a.x1 - a.x0);
  }
  knob.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    knob.setPointerCapture(e.pointerId);
    const move = (ev) => { const a = app.visibleArea(); setFrac((ev.clientX - a.x0) / Math.max(1, a.x1 - a.x0)); };
    const up = () => { knob.removeEventListener("pointermove", move); knob.removeEventListener("pointerup", up); knob.removeEventListener("pointercancel", up); };
    knob.addEventListener("pointermove", move);
    knob.addEventListener("pointerup", up);
    knob.addEventListener("pointercancel", up);
  });
  knob.addEventListener("keydown", (e) => {
    const step = e.shiftKey || e.key.startsWith("Page") ? 0.1 : 0.02;
    const f = { ArrowLeft: frac - step, ArrowDown: frac - step, PageDown: frac - step, ArrowRight: frac + step, ArrowUp: frac + step, PageUp: frac + step, Home: 0, End: 1 }[e.key];
    if (f == null) return;
    e.preventDefault();
    e.stopPropagation();
    setFrac(f);
  });

  // --- per frame: the cached right side, clipped --------------------------------------------------------------
  app.registerOverlay({
    id: "story-split", z: 5, snapshot: false,
    draw(ctx, cam) {
      if (!on) return;
      // (other motion can draw every frame: the debounce restarts only when the view itself changed)
      const k = keyNow();
      if (off.key !== k && pending !== k) { pending = k; schedule(off.ready ? SETTLE_MS : 0); }
      if (!off.ready) return;
      const a = app.visibleArea();
      const [wx] = cam.toWorld(a.x0 + frac * (a.x1 - a.x0), 0);
      const v = cam.view();
      if (wx >= v.x1) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(wx, v.y0, v.x1 - wx, v.y1 - v.y0);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(off.cv, off.x0, off.y0, off.wKm, off.hKm);
      ctx.restore();
    },
  });
  for (const ev of ["resize", "lens", "data"]) app.on(ev, () => { if (on) { follow(); tags(); schedule(60); } });

  const labelOf = (lensId) => { const l = lensById(lensId); return l ? t(l.name) : t("Terrain"); };
  function tags() {
    tagL.textContent = labelOf(app.state.lens?.id || null);
    tagR.textContent = labelOf(right.lens);
  }

  return {
    get on() { return on; },
    get right() { return { ...right }; },
    open(r) {
      on = true;
      right = { lens: r?.lens ?? null };
      off.ready = false; off.key = "";
      bar.hidden = false;
      moved = false;
      place(); tags();
      schedule(0);
    },
    setRight(r) { right = { lens: r?.lens ?? null }; off.key = ""; tags(); schedule(0); },
    tags,
    close() {
      on = false;
      clearTimeout(timer);
      bar.hidden = true;
      off.ready = false;
      off.cv.width = off.cv.height = 1; // free the pixels
      app.requestDraw();
    },
    knob,
  };
}
