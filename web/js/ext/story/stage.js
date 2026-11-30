// The journey stage (2D-8, Anh 2026-11-30: "journeys only zoom in and out"): what a shot SHOWS, on the map, on the
// journey's own clock (journeys.js frameAt → time()), in four beats (reel.js beatAt): establish (the flight), focus (the
// subject lights up: the rest of the land dims, the subject glows, its name is written large), event (its graphic
// plays), consequence (the end state). Every graphic is a file's own geometry, never drawn by hand:
//   * provinces (step hl, else fit): world.json hexes → stateOutline,
//   * an event's place (step ev: history.json x/y, place, date), and an arrow from the previous event's place (date to
//     date: the order of the events, not a route; none to or from a nationwide event shown at the capital),
//   * a storm (step storm: storm_tracks.json, the IBTrACS best track): the track grows fix by fix coloured by wind,
//     the 100 km reach the Typhoons lens counts (stretches of 34 kt or more) as a swath, the eye with its reach circle,
//   * the 2025 merger (step replay "merger": merger.json + world.json county per hex): the former provinces' inner
//     borders fade out, their names glide to the new name, the new outline glows,
//   * expressways (step grow: living_roads.json links that opened in the step's years) drawn growing north to south,
//   * the flood season (step area: living.json flood cells, illustrative) spreading from upstream,
//   * festivals (step pts: geo.json festival places) as gatherings that pulse.
// Effects off / reduced motion: the end state, still. Labels and the caption are drawn in screen space (readable at
// any zoom); the card's facts follow the beats (journeys.js).
import { t } from "../../i18n.js";
import { int } from "../../format.js";
import { stateIndex, stateOutline, LABEL_FONT } from "../../world.js";
import { stormColor, REACH_KM } from "../timeline/replay.js";
import { fmtDate } from "./chapters.js";
import { beatAt } from "./reel.js";

const GOLD = "#f2d27a", INK = "rgba(12,9,4,.85)";
const clamp = (x) => Math.max(0, Math.min(1, x));
const ease = (k) => k * k * (3 - 2 * k);

export function createStage(app, { area }) {
  const w = app.w, grid = w.grid, raw = w.raw, M = app.motion;
  const kmu = raw.km_per_unit || 0.2, reach = REACH_KM / kmu;
  const remote = new Set(raw.remote || []);
  let X = null; // {s (shot), prev (the shot before's ev), states, beat, ev, still, storm, merger}
  let tracks = null, merger = null;

  // province centres (land hexes, Hoàng Sa / Trường Sa left out) and the inner borders of each 2025 province between
  // its former provinces (world.json county per hex): one pass over the grid, the first time a shot needs them
  let centres = null, inner = null;
  function scan() {
    const acc = new Map(), C = grid.corners;
    inner = new Map();
    for (let i = 0; i < grid.size; i++) {
      const o = raw.owner[i];
      if (o < 0) continue;
      if (!remote.has(i)) { const a = acc.get(o) || [0, 0, 0]; a[0] += grid.cx(i); a[1] += grid.cy(i); a[2]++; acc.set(o, a); }
      for (let d = 0; d < 6; d++) {
        const j = grid.neighbour(i, d);
        if (j < 0 || raw.owner[j] !== o || !raw.county || raw.county[j] === raw.county[i]) continue;
        const p = inner.get(o) || inner.set(o, new Path2D()).get(o);
        p.moveTo(grid.cx(i) + C[d][0], grid.cy(i) + C[d][1]);
        p.lineTo(grid.cx(i) + C[(d + 1) % 6][0], grid.cy(i) + C[(d + 1) % 6][1]);
      }
    }
    centres = new Map([...acc].map(([o, [x, y, n]]) => [o, { x: x / n, y: y / n }]));
  }
  const centre = (si) => { if (!centres) scan(); return centres.get(si) || null; };
  const innerPath = (si) => { if (!inner) scan(); return inner.get(si) || new Path2D(); };
  const dimCache = new Map();
  function dimPath(states) {
    const key = states.join(",");
    if (!dimCache.has(key)) {
      const p = new Path2D();
      p.rect(-1e5, -1e5, 2e5 + raw.width, 2e5 + raw.height);
      for (const si of states) p.addPath(stateOutline(w, si).path);
      dimCache.set(key, p);
    }
    return dimCache.get(key);
  }

  /** The shot being played: j (journey), k (shot index). Loads what its event reads (storm, merger). */
  function shot(j, k) {
    const s = j.shots[k], st = s.step || {};
    const refs = st.hl?.length ? st.hl : st.fit || [];
    const states = refs.map((a) => stateIndex(w, a)).filter((i) => i >= 0);
    let prev = null;
    for (let i = k - 1; i >= 0 && !prev; i--) prev = j.shots[i].step?.ev || null;
    if (prev?.nation || st.ev?.nation || (prev && st.ev && Math.hypot(prev.x - st.ev.x, prev.y - st.ev.y) < 3 * grid.R)) prev = null;
    const point = st.ev || (s.stop && s.cam?.x != null ? { x: s.cam.x, y: s.cam.y, place: s.title } : null);
    X = { s, st, states, prev, point, beat: 0, ev: 0, still: false, storm: null, merger: null, grow: null, area: null };
    // a storm shot plays its track; the shot after it (its cost, the same season) keeps the whole track on
    const before = k > 0 ? j.shots[k - 1].step : null;
    const si = st.replay === "storm" ? st.storm : before?.replay === "storm" && before.year === st.year && st.replay == null ? before.storm : -1;
    if (si >= 0) {
      const want = X;
      (tracks ? Promise.resolve(tracks) : app.loadData("storm_tracks").then((d) => (tracks = d))).then((d) => {
        const pts = d?.storms?.[si]?.points;
        if (X === want && pts?.length) { X.storm = { name: d.storms[si].name, pts, done: st.replay !== "storm" }; app.requestDraw(); }
      }, () => {});
    }
    if (st.replay === "merger") {
      const want = X;
      (merger ? Promise.resolve(merger) : app.loadData("merger").then((d) => (merger = d))).then((d) => {
        if (X !== want || !d?.provinces) return;
        const only = new Set(states);
        const ps = d.provinces.filter((p) => p.members.length > 1).map((p) => ({ ...p, si: stateIndex(w, p.abbr) }))
          .filter((p) => p.si >= 0 && (!only.size || only.has(p.si))).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
        X.merger = ps;
        app.requestDraw();
      }, () => {});
    }
    if (st.grow?.links?.length) {
      // north to south (the order a reader follows down the country)
      X.grow = st.grow.links.map((l) => [grid.cx(l[0]), grid.cy(l[0]), grid.cx(l[1]), grid.cy(l[1])]).sort((a, b) => a[1] - b[1]);
    }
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
        const p = stateOutline(w, si).path;
        ctx.strokeStyle = `rgba(242,210,122,${0.22 * f})`; ctx.lineWidth = 12 / s; ctx.stroke(p);
        ctx.strokeStyle = INK; ctx.lineWidth = 4.5 / s; ctx.stroke(p);
        ctx.strokeStyle = GOLD; ctx.globalAlpha = f; ctx.lineWidth = 2.4 / s; ctx.stroke(p); ctx.globalAlpha = 1;
      }
    }
    // the arrow from the previous event's place (establish → focus)
    if (X.prev && X.point) {
      const k = X.still ? 1 : ease(clamp(X.beat === 0 ? X.local / Math.max(1, X.fly) : 1));
      arrow(ctx, s, X.prev, X.point, k);
    }
    if (X.storm) drawStorm(ctx, s, cam);
    if (X.merger) drawMerger(ctx, s);
    if (X.grow) {
      const n = X.grow.length, e = X.ev;
      ctx.strokeStyle = INK; ctx.lineWidth = 8.5 / s;
      const seg = (draw) => X.grow.forEach((g, i) => { const p = clamp((e - 0.7 * (i / n)) / 0.3); if (p > 0) draw(g, p); });
      ctx.beginPath(); seg((g, p) => { ctx.moveTo(g[0], g[1]); ctx.lineTo(g[0] + (g[2] - g[0]) * p, g[1] + (g[3] - g[1]) * p); }); ctx.stroke();
      ctx.strokeStyle = "#ffb347"; ctx.lineWidth = 4.5 / s; ctx.stroke();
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
  function arrow(ctx, s, a, b, k) {
    if (k <= 0) return;
    // a gentle arc (the bend says "then", not a road)
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y, cx = mx - dy * 0.18, cy = my + dx * 0.18;
    const at = (u) => [(1 - u) ** 2 * a.x + 2 * (1 - u) * u * cx + u * u * b.x, (1 - u) ** 2 * a.y + 2 * (1 - u) * u * cy + u * u * b.y];
    ctx.beginPath();
    for (let i = 0; i <= 32; i++) { const [x, y] = at((i / 32) * k); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.strokeStyle = INK; ctx.lineWidth = 6 / s; ctx.setLineDash([]); ctx.stroke();
    ctx.strokeStyle = GOLD; ctx.lineWidth = 3 / s; ctx.setLineDash([10 / s, 7 / s]); ctx.stroke(); ctx.setLineDash([]);
    const [hx, hy] = at(k), [px, py] = at(Math.max(0, k - 0.02)), ang = Math.atan2(hy - py, hx - px), L = 16 / s;
    ctx.beginPath(); ctx.moveTo(hx, hy);
    ctx.lineTo(hx - L * Math.cos(ang - 0.45), hy - L * Math.sin(ang - 0.45)); ctx.lineTo(hx - L * Math.cos(ang + 0.45), hy - L * Math.sin(ang + 0.45));
    ctx.closePath(); ctx.fillStyle = GOLD; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.5 / s; ctx.stroke();
  }
  // the storm: fixes up to the head (fractional), swath, track, eye
  // the stretch the event plays: the fixes in view (the camera has landed by the event beat) and one either side
  function stormRange(cam) {
    const P = X.storm.pts, hw = cam.w / cam.scale * 0.65, hh = cam.h / cam.scale * 0.65;
    const inView = (p) => Math.abs(p[1] - cam.x) < hw && Math.abs(p[2] - cam.y) < hh;
    const a = P.findIndex(inView), b = P.findLastIndex(inView);
    return a < 0 ? [0, P.length - 1] : [Math.max(0, a - 1), Math.min(P.length - 1, b + 1)];
  }
  function stormHead() {
    const P = X.storm.pts, [a, b] = X.storm.range || [0, P.length - 1], f = a + X.ev * (b - a), i = Math.max(0, Math.min(P.length - 2, Math.floor(f))), u = f - i;
    const n = P.length;
    if (n < 2) return { i: 0, x: P[0][1], y: P[0][2], p: P[0] };
    return { i, x: P[i][1] + (P[i + 1][1] - P[i][1]) * u, y: P[i][2] + (P[i + 1][2] - P[i][2]) * u, p: P[u < 0.5 ? i : i + 1] };
  }
  function drawStorm(ctx, s, cam) {
    const P = X.storm.pts, done = X.storm.done;
    if (X.beat < 2 && !X.still && !done) { // focus: the whole track, faint (where it will go)
      ctx.beginPath(); P.forEach((p, i) => (i ? ctx.lineTo(p[1], p[2]) : ctx.moveTo(p[1], p[2])));
      ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 1.5 / s; ctx.setLineDash([6 / s, 6 / s]); ctx.stroke(); ctx.setLineDash([]);
      return;
    }
    if (!X.storm.range && !done) X.storm.range = stormRange(cam);
    const h = done ? { i: P.length - 1, x: P.at(-1)[1], y: P.at(-1)[2], p: P.at(-1) } : stormHead();
    const path = (from, to) => { ctx.beginPath(); ctx.moveTo(P[from][1], P[from][2]); for (let i = from + 1; i <= to; i++) ctx.lineTo(P[i][1], P[i][2]); };
    // the reach the lens counts: stretches where either end has 34 kt or more
    ctx.strokeStyle = "rgba(235,90,60,.16)"; ctx.lineWidth = 2 * reach;
    ctx.beginPath();
    for (let i = 0; i <= h.i && i + 1 < P.length; i++) {
      if (!((P[i][3] || 0) >= 34 || (P[i + 1][3] || 0) >= 34)) continue;
      const end = i === h.i ? [h.x, h.y] : [P[i + 1][1], P[i + 1][2]];
      ctx.moveTo(P[i][1], P[i][2]); ctx.lineTo(end[0], end[1]);
    }
    ctx.stroke();
    path(0, h.i); ctx.lineTo(h.x, h.y); ctx.strokeStyle = INK; ctx.lineWidth = 6 / s; ctx.stroke();
    for (let i = 0; i <= h.i && i + 1 < P.length; i++) {
      ctx.beginPath(); ctx.moveTo(P[i][1], P[i][2]);
      const end = i === h.i ? [h.x, h.y] : [P[i + 1][1], P[i + 1][2]];
      ctx.lineTo(end[0], end[1]); ctx.strokeStyle = stormColor(P[i][3]); ctx.lineWidth = 3.2 / s; ctx.stroke();
    }
    if (done) return;
    // the eye and its reach
    ctx.beginPath(); ctx.arc(h.x, h.y, reach, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,255,255,.75)"; ctx.lineWidth = 1.6 / s; ctx.setLineDash([8 / s, 6 / s]); ctx.stroke(); ctx.setLineDash([]);
    const rot = X.still || !M.enabled ? 0 : performance.now() / 300, r = 11 / s;
    ctx.save(); ctx.translate(h.x, h.y); ctx.rotate(rot);
    ctx.fillStyle = stormColor(h.p[3]); ctx.strokeStyle = INK; ctx.lineWidth = 2 / s;
    for (let a = 0; a < 2; a++) { ctx.beginPath(); ctx.arc(0, 0, r, a * Math.PI, a * Math.PI + Math.PI * 0.75); ctx.arc(r * 0.6, 0, r * 0.4, 0, Math.PI, true); ctx.closePath(); ctx.rotate(Math.PI); ctx.fill(); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2); ctx.fillStyle = "#fff"; ctx.fill();
    ctx.restore();
  }
  // the merger: per new province, staggered by its order
  const mk = (i, n) => (X.still ? 1 : ease(clamp((X.ev - (0.5 * i) / Math.max(1, n)) / 0.5)));
  function drawMerger(ctx, s) {
    const n = X.merger.length;
    X.merger.forEach((p, i) => {
      const k = X.beat < 2 && !X.still ? 0 : mk(i, n);
      if (k < 1) {
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = INK; ctx.lineWidth = 4 / s; ctx.stroke(innerPath(p.si));
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 2 / s; ctx.setLineDash([7 / s, 5 / s]); ctx.stroke(innerPath(p.si)); ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
      if (k > 0) {
        const o = stateOutline(w, p.si).path;
        // the new province lights up as it forms, then keeps a faint tint
        ctx.fillStyle = `rgba(242,210,122,${0.12 * k + 0.35 * Math.sin(Math.PI * k)})`; ctx.fill(o);
        ctx.strokeStyle = `rgba(242,210,122,${0.3 * k})`; ctx.lineWidth = 10 / s; ctx.stroke(o);
        ctx.strokeStyle = GOLD; ctx.globalAlpha = k; ctx.lineWidth = 2.4 / s; ctx.stroke(o); ctx.globalAlpha = 1;
      }
    });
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
    if (X.beat === 1) {
      if (st.ev) return [st.ev.place, st.ev.date && fmtDate(st.ev.date)].filter(Boolean).join(" · ");
      return s.title;
    }
    if (X.storm && !X.storm.done) {
      const h = stormHead(), d = new Date(Date.parse(h.p[0]) + 7 * 36e5);
      const when = `${fmtDate(d.toISOString().slice(0, 10))} ${String(d.getUTCHours()).padStart(2, "0")}:00`;
      return t("{name} · {when} (Vietnam time) · {kt}", { name: X.storm.name, when, kt: Number.isFinite(h.p[3]) ? `${int(h.p[3])} kt` : t("wind: no estimate") });
    }
    if (X.merger?.length === 1) { const p = X.merger[0]; return `${p.members.map((m) => m.name).join(" + ")} → ${p.name}`; }
    if (X.merger?.length) return t("{m} former provinces → {n} new ones", { m: X.merger.reduce((a, p) => a + p.members.length, 0), n: X.merger.length });
    if (X.grow) return st.grow.from ? t("+{km} km of expressway opened, {a}–{b}", { km: int(st.grow.km), a: st.grow.from + 1, b: st.grow.to }) : t("{km} km of expressway open by {y}", { km: int(st.grow.km), y: st.grow.to });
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
    if (X.merger && (X.beat >= 2 || X.still)) {
      const n = X.merger.length;
      X.merger.forEach((p, i) => {
        const k = mk(i, n), [cx, cy] = p.centroid;
        if (n <= 6) for (const m of p.members) { const [mx, my] = m.centroid; label(ctx, c, mx + (cx - mx) * k, my + (cy - my) * k, m.name, small(), 1 - k, "#e8e2d0"); }
        if (n <= 6 || !X.states.length) label(ctx, c, cx, cy, p.name, n <= 6 ? big() : small(), k);
      });
    }
    if (X.point && X.beat >= 1) {
      const p = X.point;
      label(ctx, c, p.x, p.y - 26 / c.scale, p.place + (p.nation ? ` (${t("nationwide")})` : ""), big(), f);
    }
    if (X.prev && X.point && X.beat <= 1 && X.prev.date) {
      label(ctx, c, X.prev.x, X.prev.y + 22 / c.scale, fmtDate(X.prev.date), small(), 0.9, "#e8e2d0");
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
