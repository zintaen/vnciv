// The journey stage (2D-8, Anh 2026-11-30: "journeys only zoom in and out"): what a shot SHOWS, on the map, on the
// journey's own clock (journeys.js frameAt → time()), in four beats (reel.js beatAt): establish (the flight), focus (the
// subject lights up: the rest of the land dims, the subject glows, its name is written large), event (its graphic
// plays), consequence (the end state). Every graphic is a file's own geometry, never drawn by hand:
//   * provinces (step hl, else fit): world.json hexes → stateOutline,
//   * a tour stop's place (its camera point),
//   * the flood season (step area: living.json flood cells, illustrative) spreading from upstream,
//   * festivals (step pts: geo.json festival places) as gatherings that pulse.
// Effects off / reduced motion: the end state, still. Labels and the caption are drawn in screen space (readable at
// any zoom); the card's facts follow the beats (journeys.js).
import { t } from "../../i18n.js";
import { stateIndex, stateOutline, LABEL_FONT } from "../../world.js";
import { strokeOnLand } from "../../render/art/water.js";
import { beatAt } from "./reel.js";

const GOLD = "#f2d27a", INK = "rgba(12,9,4,.85)";
const clamp = (x) => Math.max(0, Math.min(1, x));

export function createStage(app, { area }) {
  const w = app.w, grid = w.grid, raw = w.raw, M = app.motion;
  const remote = new Set(raw.remote || []);
  let X = null; // {s (shot), st (its step), states, point, beat, ev, still, area}

  // province centres (land hexes, Hoàng Sa / Trường Sa left out): one pass over the grid, the first time a shot needs them
  let centres = null;
  function scan() {
    const acc = new Map();
    for (let i = 0; i < grid.size; i++) {
      const o = raw.owner[i];
      if (o < 0 || remote.has(i)) continue;
      const a = acc.get(o) || [0, 0, 0]; a[0] += grid.cx(i); a[1] += grid.cy(i); a[2]++; acc.set(o, a);
    }
    centres = new Map([...acc].map(([o, [x, y, n]]) => [o, { x: x / n, y: y / n }]));
  }
  const centre = (si) => { if (!centres) scan(); return centres.get(si) || null; };
  const dimCache = new Map();
  function dimPath(states) {
    const key = states.join(",") + (w.stateOutlines ? "" : "h"); // (hex outlines until admin_geo.json is in: not kept after)
    if (!dimCache.has(key)) {
      const p = new Path2D();
      p.rect(-1e5, -1e5, 2e5 + raw.width, 2e5 + raw.height);
      for (const si of states) p.addPath(stateOutline(w, si).path);
      dimCache.set(key, p);
    }
    return dimCache.get(key);
  }

  /** The shot being played: j (journey), k (shot index). */
  function shot(j, k) {
    const s = j.shots[k], st = s.step || {};
    const refs = st.hl?.length ? st.hl : st.fit || [];
    const states = refs.map((a) => stateIndex(w, a)).filter((i) => i >= 0);
    const point = s.stop && s.cam?.x != null ? { x: s.cam.x, y: s.cam.y, place: s.title } : null;
    X = { s, st, states, point, beat: 0, ev: 0, still: false, area: null };
    if (st.area?.length) {
      // from upstream (the northernmost cell) outward
      const c = st.area.map((i) => [grid.cx(i), grid.cy(i)]), top = c.reduce((a, b) => (b[1] < a[1] ? b : a));
      X.area = c.map((p) => [p[0], p[1], Math.hypot(p[0] - top[0], p[1] - top[1])]).sort((a, b) => a[2] - b[2]);
    }
    app.requestDraw();
  }
  /** The clock: `local` ms into a shot of `dur`, the first `fly` ms the flight; still = the end state. */
  function time(local, dur, fly, still = false) {
    if (!X) return;
    const b = beatAt(local, dur, fly, still);
    X.beat = b.beat; X.ev = b.ev; X.still = still; X.local = local; X.fly = fly;
    return b.beat;
  }
  const clear = () => { X = null; app.requestDraw(); };
  // the focus fades in over the first part of the focus beat (whole at once when still)
  const focusK = () => (X.still ? 1 : X.beat === 0 ? clamp((X.local / Math.max(1, X.fly) - 0.6) / 0.4) * 0.5 : X.beat === 1 ? 0.5 + 0.5 * clamp(X.ev + 0.5) : 1);
  const pulse = () => (X.still || !M.enabled ? 0.5 : (performance.now() % 1600) / 1600);

  // --- world space: the dimming under the map's plates and moving things; glow and event graphics over them ----------
  function drawDim(ctx, cam) {
    if (!X) return;
    const f = focusK();
    if (f <= 0) return;
    if (X.states.length) { ctx.fillStyle = `rgba(6,10,18,${0.5 * f})`; ctx.fill(dimPath(X.states), "evenodd"); }
    else if (X.point && X.beat >= 1) {
      // a place: the land around it darkens away from it (a vignette of ~a fifth of the screen)
      const r = Math.min(cam.w, cam.h) / cam.scale, g = ctx.createRadialGradient(X.point.x, X.point.y, r * 0.12, X.point.x, X.point.y, r * 0.45);
      g.addColorStop(0, "rgba(6,10,18,0)"); g.addColorStop(1, `rgba(6,10,18,${0.45 * f})`);
      ctx.fillStyle = g; ctx.fillRect(X.point.x - 2 * r, X.point.y - 2 * r, 4 * r, 4 * r);
    }
  }
  function drawWorld(ctx, cam) {
    if (!X) return;
    const s = cam.scale, f = focusK();
    ctx.lineJoin = ctx.lineCap = "round";
    if (X.states.length && f > 0) {
      for (const si of X.states) {
        strokeOnLand(ctx, w, stateOutline(w, si).path, (p, k) => { // on the province's land only (owner, 2026-12-01)
          ctx.strokeStyle = `rgba(242,210,122,${0.22 * f})`; ctx.lineWidth = (k * 12) / s; ctx.stroke(p);
          ctx.strokeStyle = INK; ctx.lineWidth = (k * 4.5) / s; ctx.stroke(p);
          ctx.strokeStyle = GOLD; ctx.globalAlpha = f; ctx.lineWidth = (k * 2.4) / s; ctx.stroke(p); ctx.globalAlpha = 1;
        });
      }
    }
    if (X.area) {
      const n = X.area.length, lim = X.ev * X.area[n - 1][2];
      ctx.fillStyle = "rgba(64,140,230,.55)";
      ctx.beginPath();
      for (const [x, y, d] of X.area) { if (d > lim) break; ctx.moveTo(x + grid.R, y); ctx.arc(x, y, grid.R, 0, Math.PI * 2); }
      ctx.fill();
    }
    if (X.point && X.beat >= 1) ring(ctx, s, X.point.x, X.point.y, 9, GOLD);
    if (X.st.pts && X.beat >= 1) for (const p of X.st.pts) ring(ctx, s, p.x, p.y, 7, "#ff8a5c");
  }
  function ring(ctx, s, x, y, r, color) {
    const ph = pulse();
    ctx.beginPath(); ctx.arc(x, y, (r + 14 * ph) / s, 0, Math.PI * 2);
    ctx.strokeStyle = color; ctx.globalAlpha = 1 - ph; ctx.lineWidth = 2.5 / s; ctx.stroke(); ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(x, y, r / s, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2 / s; ctx.stroke();
  }
  // --- screen space: labels and the caption ---------------------------------------------------------------------------
  function label(ctx, cam, x, y, text, px, alpha = 1, color = "#fff6dc") {
    if (!text || alpha <= 0) return;
    const sx = (x - cam.x) * cam.scale + cam.w / 2, sy = (y - cam.y) * cam.scale + cam.h / 2;
    ctx.globalAlpha = alpha;
    ctx.font = `600 ${px}px ${LABEL_FONT}`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.lineJoin = "round"; ctx.strokeStyle = INK; ctx.lineWidth = px / 4; ctx.strokeText(text, sx, sy);
    ctx.fillStyle = color; ctx.fillText(text, sx, sy);
    ctx.globalAlpha = 1;
  }
  const big = () => (cam().w < 700 ? 19 : 26), small = () => (cam().w < 700 ? 13 : 15);
  const cam = () => app.cam;
  function caption() {
    const s = X.s, st = X.st;
    if (X.beat === 0) return s.title;
    if (X.beat === 1) return s.title;
    if (X.area) return t("The flood season spreads (illustrative)");
    if (st.pts) return t("{n} festivals begin in the first lunar month", { n: st.pts.length });
    return s.title;
  }
  function drawScreen(ctx) {
    if (!X) return;
    const c = cam(), f = focusK();
    // subject names, large (up to six provinces), or the event's place
    if (X.states.length && X.states.length <= 6 && X.beat >= 1) {
      for (const si of X.states) { const o = centre(si); if (o) label(ctx, c, o.x, o.y, raw.states[si]?.name, X.states.length > 3 ? small() + 3 : big(), f); }
    }
    if (X.point && X.beat >= 1) {
      const p = X.point;
      label(ctx, c, p.x, p.y - 26 / c.scale, p.place, big(), f);
    }
    // the caption: top of the map area, one line, the beat's dots before it
    const text = caption();
    if (!text) return;
    const A = area(), px = c.w < 700 ? 15 : 19, x = (A.x0 + A.x1) / 2, y = c.w < 700 ? A.y1 - 20 : A.y0 + 34; // (a phone's top-left chips take the top)
    ctx.font = `600 ${px}px ${LABEL_FONT}`;
    const maxW = A.x1 - A.x0 - 32;
    let tx = text;
    while (ctx.measureText(tx).width > maxW - 60 && tx.length > 8) tx = tx.slice(0, -2);
    if (tx !== text) tx = tx.trimEnd() + "…";
    const tw = ctx.measureText(tx).width, bw = tw + 60, bh = px + 16;
    ctx.fillStyle = "rgba(10,14,22,.78)";
    ctx.beginPath(); ctx.roundRect(x - bw / 2, y - bh / 2, bw, bh, bh / 2); ctx.fill();
    ctx.strokeStyle = "rgba(201,164,92,.6)"; ctx.lineWidth = 1; ctx.stroke();
    for (let b = 0; b < 4; b++) { ctx.beginPath(); ctx.arc(x - bw / 2 + 14 + b * 9, y, 3, 0, Math.PI * 2); ctx.fillStyle = b <= X.beat ? GOLD : "rgba(255,255,255,.25)"; ctx.fill(); }
    ctx.fillStyle = "#fff3cf"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillText(tx, x - bw / 2 + 50, y + 1);
  }

  app.registerOverlay({ id: "journey-dim", z: 60, draw: (ctx, c) => drawDim(ctx, c) });
  app.registerOverlay({ id: "journey-stage", z: 120, draw: (ctx, c) => drawWorld(ctx, c) });
  app.registerOverlay({ id: "journey-stage-labels", z: 140, space: "screen", draw: (ctx) => drawScreen(ctx) });
  return { shot, time, clear, get active() { return !!X; }, get animating() { return !!X && !X.still && (X.beat >= 1); } };
}
