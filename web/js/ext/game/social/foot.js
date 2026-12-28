// The way on foot from one spot to another round what stands between: a search over a grid of CELL m, asked once a leg. Pure.
const CELL = 0.6, MOST = 2600; // m; cells looked at before it gives up
/** blocked(x, y) → may nobody stand there? → [{x, y}, ...] to walk along, the last one (bx, by) or the nearest that can be reached; [] when it cannot leave. */
export function footWay(ax, ay, bx, by, blocked, most = MOST) { const s = footSearch(ax, ay, bx, by, most); let r = s.next(); while (!r.done) r = s.next(blocked(...r.value)); return r.value; }
/** The same a spot at a time: it yields each [x, y] it wants to know about and takes the answer, so that the world is asked only so many times a frame (planner). */
export function* footSearch(ax, ay, bx, by, most = MOST) {
  const clear = function* (x0, y0, x1, y1) { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.25); for (let k = 1; k <= n; k++) if (yield [x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]) return false; return true; };
  if (yield* clear(ax, ay, bx, by)) return [{ x: bx, y: by }];
  const key = (i, j) => (i + 512) * 1024 + j + 512, at = (i, j) => [ax + i * CELL, ay + j * CELL], far = (i, j) => { const [x, y] = at(i, j); return Math.hypot(x - bx, y - by); };
  const known = new Map(), step = function* (c, i, j) { for (let k = 1; k < 4; k++) { const I = c.i * 3 + i * k, J = c.j * 3 + j * k, q = (I + 1536) * 4096 + J + 1536; let b = known.get(q); if (b === undefined) known.set(q, (b = !!(yield [ax + (I * CELL) / 3, ay + (J * CELL) / 3]))); if (b) return false; } return true; }; // (from cell to cell every 20 cm, each spot asked for once)
  const seen = new Map([[key(0, 0), { i: 0, j: 0, g: 0, f: far(0, 0), up: null }]]), open = [seen.get(key(0, 0))]; let best = open[0], bd = far(0, 0);
  for (let n = 0; open.length && n < most; n++) {
    let k = 0; for (let q = 1; q < open.length; q++) if (open[q].f < open[k].f) k = q; // ponytail: a plain scan, the open list stays short; a heap if the way gets long
    const c = open[k]; open[k] = open[open.length - 1]; open.pop(); if (c.shut) continue; c.shut = true;
    const d = far(c.i, c.j), [x, y] = at(c.i, c.j); if (d < bd) { bd = d; best = c; } if (d < CELL) break;
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) if ((i || j) && Math.abs(c.i + i) < 500 && Math.abs(c.j + j) < 500) {
      const q = key(c.i + i, c.j + j), g = c.g + Math.hypot(i, j) * CELL, o = seen.get(q); if (o && o.g <= g + 1e-9) continue;
      const [u, v] = at(c.i + i, c.j + j); if (!(yield* step(c, i, j))) continue;
      const m = { i: c.i + i, j: c.j + j, g, f: g + far(c.i + i, c.j + j), up: c }; seen.set(q, m); open.push(m);
    }
  }
  if (bd >= CELL && far(0, 0) - bd < CELL) return []; // (no way there, and nothing gained by going: they stay, or each new search sent them to another side of the same wall)
  const P = []; for (let c = best; c.up; c = c.up) { const [x, y] = at(c.i, c.j); P.unshift({ x, y }); } if (bd < CELL && !(yield [bx, by])) P.push({ x: bx, y: by });
  const out = []; for (let k = 0, x = ax, y = ay; k < P.length; ) { let m = k; for (let o = P.length - 1; o > k; o = k + Math.floor((o - k) / 2)) if (yield* clear(x, y, P[o].x, P[o].y)) { m = o; break; } out.push(P[m]); ({ x, y } = P[m]); k = m + 1; } // (straight on as far as it is clear)
  return out;
}
/** Whoever looks for a way shares one allowance: `calls` questions to the world a frame for all of them together, one after the other. begin(): a new frame; ask(who, way, blocked) → true once way.search (footSearch) is done and way.list there (until then they wait). */
export function planner(calls = 240) {
  let left = calls, turn = null, seen = true;
  return { begin() { if (!seen) turn = null; seen = false; left = calls; }, get left() { return left; },
    ask(who, way, blocked) {
      if (!way.search) return true; if (turn && turn !== who) return false; turn = who; seen = true; way.r ||= way.search.next();
      while (!way.r.done && left > 0) { left--; way.r = way.search.next(blocked(...way.r.value)); } if (!way.r.done) return false; way.list = way.r.value; way.search = way.r = null; turn = null; return true;
    } };
}
