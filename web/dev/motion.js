// Dev probe (tools/regress.py "motion2d"): does every moving map figure face where it goes, and do walkers step with
// the ground (no sliding, no moonwalk)? It watches every figure the sheets draw (ext/twofive/hook.js setProbe: the
// main, v, regions and nature sheets and wildlife), matches each to itself 4/60 s later (same kind and variant, facing
// within 45°, mutually nearest, unambiguous), and checks:
//   heading  the drawn heading (dx, dy) against the screen displacement: within TOL° for any figure moving ≥ MIN_V px/s
//            (flying egrets left out: their height above the ground moves them on screen too)
//   gait     a walker (people, buffalo, horse; unit 1 m) moving ≥ MIN_V px/s has a gait clock (t not NaN) whose rate ×
//            WALK_V is within ×/÷ 2 of its ground speed in its own metres; one standing still does not walk on the spot
// await frame({x, y, s, ms}) → {checked, moving, walkers, bad: [...], kinds: {id: n}}.
import { setProbe } from "../js/ext/twofive/hook.js";
import { WALK_V } from "../js/core/util.js";

const TOL = 40, MIN_V = 3, GAP = 4 / 60; // degrees (a keep-right offset round a bend reads ~30° over 4 frames); css px / s; s between the frames compared
// (GAP in time, not frames: models mode draws ~7 frames a second headless, and 4 frames there were 0.6 s, so a platoon's
// motorbike moved past the one ahead and was matched to it: "moves backwards")
const WALKERS = /^(main|r):(nonla|aodai|aodai_red|baba|school|elder|office|vendor|worker|rain|winter|pattern|carry|buffalo|horse)$/;

export async function frame(o) {
  const app = window.__app, cam = app.cam, dpr = devicePixelRatio || 1;
  if (o.s != null) cam.scale = cam.clampScale ? cam.clampScale(o.s) : o.s;
  if (o.x != null) { cam.x = o.x; cam.y = o.y; }
  app.requestDraw?.();
  await new Promise((r) => setTimeout(r, o.settle ?? 2500)); // (sheets, models and layers load; the sim catches up)
  // (the map's clock goes on GAP for every frame drawn, however long that takes: on a slow machine frames came 0.3 to 0.8 s
  // apart, a vehicle had gone as far as the next one of its kind was ahead, and was matched to that: "moves backwards")
  const pn = performance.now, dn = Date.now, raf = window.requestAnimationFrame, real = () => pn.call(performance), p0 = real(), d0 = Date.now();
  let gone = 0;
  performance.now = () => p0 + gone; Date.now = () => d0 + gone; window.requestAnimationFrame = (cb) => raf(() => cb(p0 + gone));
  const frames = [];
  let cur = [];
  setProbe((sheet, ctx, id, v, dx, dy, x, y, unit, t) => {
    const T = ctx.getTransform(), k = Math.hypot(T.a, T.b) / dpr;
    cur.push({ key: `${sheet}:${id}`, v, x: (T.a * x + T.c * y + T.e) / dpr, y: (T.b * x + T.d * y + T.f) / dpr,
      hx: T.a * dx + T.c * dy, hy: T.b * dx + T.d * dy, u: unit * k, t, at: performance.now() });
  });
  await new Promise((done) => {
    const start = real();
    const tick = () => {
      if (cur.length) { frames.push(cur); cur = []; gone += GAP * 1000; app.requestDraw?.(); } else gone += 5; // (none drawn: the map waits for its next frame's time)
      if (frames.length < (o.frames ?? 24) && real() < start + 20000) raf(tick);
      else done();
    };
    raf(tick);
  });
  setProbe(null); performance.now = pn; Date.now = dn; window.requestAnimationFrame = raf;
  const out = { cam: [cam.x, cam.y, cam.scale], frames: frames.length, pairs: 0, checked: 0, moving: 0, walkers: 0, bad: [], kinds: {} };
  // the nearest of the same kind and variant in the other frame, facing within 45° of it (the other lane's motorbike
  // faces the other way; a figure that turns more between the samples is left out, as a U-turn was): {m, d1, d2}
  // (match, its distance, the runner-up's)
  const facing = (f, o) => !(f.hx || f.hy) || !(o.hx || o.hy) || f.hx * o.hx + f.hy * o.hy >= 0.7 * Math.hypot(f.hx, f.hy) * Math.hypot(o.hx, o.hy);
  const group = (F) => { const g = new Map(); for (const f of F) { const k = f.key + "|" + f.v; (g.get(k) || g.set(k, []).get(k)).push(f); } return g; };
  const nearest = (f, G) => {
    let m = null, d1 = Infinity, d2 = Infinity;
    for (const o of G.get(f.key + "|" + f.v) || []) {
      if (!facing(f, o)) continue;
      const d = Math.hypot(f.x - o.x, f.y - o.y);
      if (d < d1) { d2 = d1; d1 = d; m = o; } else if (d < d2) d2 = d;
    }
    return { m, d1, d2 };
  };
  for (let i = 0, j = 1; j < frames.length; i = j, j++) {
    while (j < frames.length - 1 && (frames[j][0].at - frames[i][0].at) / 1000 < GAP - 1e-6) j++;
    const A = frames[i], B = frames[j], GA = group(A), GB = group(B);
    out.pairs++;
    for (const b of B) {
      const { m: best, d1, d2 } = nearest(b, GA);
      if (!best || d1 > 12 || d2 < 3 * d1 + 2) continue; // (no unambiguous match)
      // mutual: b must be its match's nearest too. (One way only, a figure whose own earlier self was not drawn took a
      // herd mate's or the other lane's: a grazing buffalo read as moving sideways, a motorbike as moving backwards;
      // ~1% of the moving figures in models mode, where frames come ~0.5 s apart, loop 2D backlog)
      if (nearest(best, GB).m !== b) continue;
      const dt = (b.at - best.at) / 1000, vx = (b.x - best.x) / dt, vy = (b.y - best.y) / dt, sp = Math.hypot(vx, vy);
      out.checked++;
      const walker = WALKERS.test(b.key) && Math.abs(b.u - best.u) < 0.01 * b.u;
      if (sp < MIN_V) {
        // standing: a walker does not tread on the spot (its gait clock stands still or is NaN)
        if (walker && sp < 0.3 && b.t === b.t && best.t === best.t && Math.abs(b.t - best.t) / dt > 0.25) out.bad.push({ why: "treads on the spot", key: b.key, sp: +sp.toFixed(2), rate: +((b.t - best.t) / dt).toFixed(2) });
        continue;
      }
      out.moving++; out.kinds[b.key] = (out.kinds[b.key] || 0) + 1;
      if (b.key === "main:egret") continue; // (in flight: its height moves it on screen)
      const turn = (best.hx || best.hy) && (b.hx || b.hy) ? (best.hx * b.hx + best.hy * b.hy) / (Math.hypot(best.hx, best.hy) * Math.hypot(b.hx, b.hy)) : 1;
      if (turn < 0.7) { out.turns = (out.turns || 0) + 1; continue; } // (turning between the samples: a U-turn at a path's end)
      if (b.hx || b.hy) {
        const h1 = Math.hypot(best.hx, best.hy), h2 = Math.hypot(b.hx, b.hy);
        let mx = (h1 ? best.hx / h1 : 0) + (h2 ? b.hx / h2 : 0);
        let my = (h1 ? best.hy / h1 : 0) + (h2 ? b.hy / h2 : 0);
        if (Math.hypot(mx, my) < 1e-3) { mx = b.hx; my = b.hy; }
        const ang = (Math.acos(Math.max(-1, Math.min(1, (mx * vx + my * vy) / (Math.hypot(mx, my) * sp)))) * 180) / Math.PI;
        if (ang > TOL) out.bad.push({ why: ang > 120 ? "moves backwards" : "faces off its way", key: b.key, ang: Math.round(ang), sp: +sp.toFixed(1), at: [Math.round(b.x), Math.round(b.y)] });
      }
      if (walker) {
        out.walkers++;
        const mps = sp / b.u; // its own metres a second
        if (b.t !== b.t || best.t !== best.t) { out.bad.push({ why: "slides (no steps)", key: b.key, mps: +mps.toFixed(2) }); continue; }
        const ratio = (((b.t - best.t) / dt) * WALK_V) / mps;
        if (!(ratio > 0.5 && ratio < 2)) out.bad.push({ why: ratio < 0.5 ? "feet slide (steps too slow)" : "steps too fast for the ground", key: b.key, ratio: +ratio.toFixed(2), mps: +mps.toFixed(2) });
      }
    }
  }
  return out;
}
