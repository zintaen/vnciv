// Never stuck: whoever tries to walk on in several directions, is held each time and gets nowhere, or stands inside a
// solid, is due on the nearest free ground. One way that lets them go is enough: then they are not stuck. No DOM, no engine.
const PENS = [[0.35, 1, 3], [1, 3, 5]]; // held within so many m, for `after` × this long, in at least so many of the 8 directions: pressed in on all sides; walking up and down in a small pen

/** → {step(x, y, dir: the heading tried (rad) or null, pace: the speed it asks for, inside, dt, after: s, way(): is there an open way out? then it takes 1.8 times as long) → due?, moved(x, y): it was set down
 *  there, away: how far (m) the next spot must be at least (more each time it did not help)}. */
export function watchStuck() {
  const pens = PENS.map(([m, k, n]) => ({ m, k, n, at: null, t: 0, dirs: new Set() })), clear = (p, at) => { p.at = at; p.t = 0; p.dirs.clear(); };
  const w = {
    /** s held on the spot so far. */
    get held() { return pens[0].t; },
    last: null, in: 0, away: 0.5, why: null,
    step(x, y, dir, pace, inside, dt, after, way = null) {
      const v = w.last ? Math.hypot(x - w.last[0], y - w.last[1]) / dt : 0; w.last = [x, y]; w.in = inside ? w.in + dt : 0; let due = w.in > after; if (due) w.why = "inside";
      for (const p of pens) {
        if (!p.at || Math.hypot(x - p.at[0], y - p.at[1]) > p.m) { clear(p, [x, y]); if (p.m >= 1) w.away = 0.5; }
        if (dir != null && v < pace * 0.3) { p.t += dt; p.dirs.add(((Math.round(dir / (Math.PI / 4)) % 8) + 8) % 8); }
        if (p.t > after * p.k && p.dirs.size >= p.n && (p.t > after * p.k * 1.8 || !way?.())) { due = true; w.why = [p.m, p.dirs.size, +p.t.toFixed(1)]; }
      }
      return due;
    },
    rest() { w.last = null; w.in = 0; for (const p of pens) p.t = 0; },
    moved(x, y) { w.last = [x, y]; w.in = 0; for (const p of pens) clear(p, [x, y]); w.away = Math.min(20, w.away * 2); },
  };
  return w;
}
