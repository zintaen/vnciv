// The city view's flight (../flight.js): the camera's way from high over the city down to the pose behind the player,
// its progress in time, and the footpath spot nearest the place that was chosen. Pure: tested by ../flight.test.mjs.
// A pose is {x, y, z, d, yaw, pitch}: the point looked at (scene metres, z up), the distance to it, the heading (0 north,
// clockwise, as the player's yaw) and how far the camera looks down (radians).

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const ease = (s) => s * s * s * (s * (6 * s - 15) + 10);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const GENTLE = 0.34; // rad: how far the camera looks down on its way in along the street
/** The pose at share s (0 … 1) of the way from a to b: the distance shrinks by the same factor per share (what a steady
 *  zoom looks like), the place comes to the middle and the view turns into the street (b's heading) while it is still
 *  high, and the look down flattens all the way, so the city rises round the camera. way: {yaw, over(m)}: the heading it
 *  comes in on, turned to b's in the last metres, and the least look down (radians) that clears the roofs within m metres
 *  behind the place (see roofs); path, from: glide()'s way for the last `from` metres. */
export function poseAt(a, b, s, way = null) {
  const p = ease(clamp(s / 0.42)), t = ease(clamp((s - 0.04) / 0.4)), low = ease(clamp((s - 0.7) / 0.3)), d = a.d * (b.d / a.d) ** s;
  const down = a.pitch + (GENTLE - a.pitch) * ease(clamp((s - 0.08) / 0.62)), pitch = down + (b.pitch - down) * low;
  const q = { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, z: a.z + (b.z - a.z) * p, d, yaw: a.yaw + wrap(b.yaw - a.yaw) * t + (way ? wrap(way.yaw - b.yaw) * (t - ease(clamp((s - 0.78) / 0.22))) : 0), pitch: Math.max(pitch, way ? way.over(d) : 0) };
  if (way?.path && d < way.from * 1.6) { const [y, l] = way.path(d), k = ease(clamp((way.from * 1.6 - d) / (way.from * 0.6))), e = ease(clamp((s - 0.9) / 0.1)); q.yaw += wrap(way.end[0] + wrap(b.yaw - way.end[0]) * e + y - q.yaw) * k; q.pitch += (way.end[1] + (b.pitch - way.end[1]) * e + l - q.pitch) * k; } // (off the pose it was laid to; the arm there now at the very end)
  return q;
}
/** The last `from` metres of the way to the pose b so that the camera meets nothing: bad(x, y, z) → 0 in free air, more the
 *  deeper it is in a crown, a wall, a wire or the ground. The cheapest of all ways over a lattice of distance × heading × look
 *  down, near want(d) → [heading off b's, look down off b's] at its beginning → {from, path(d) → the same two, bad: what it
 *  still meets (0: nothing)}. A generator: a slice of a millisecond or two at a time. straight(d): called first, when asked for: up to d metres the way
 *  leads straight back behind b, as far as that is free: who leaves can set out on it while the rest is laid. */
export function* glide(bad, b, want, from = 64, straight = null) {
  const N = 24, Y = 15, L = 15, dy = 0.12, dl = Math.max(0.04, (1.36 - b.pitch) / (L - 1)), mid = Y >> 1, q = from / b.d, D = (i) => b.d * q ** (i / N);
  const seen = new Map(), at = (i, y, l) => { // (half-metre cells: asked once)
    const e = eyeOf({ x: b.x, y: b.y, z: b.z, d: D(i), yaw: b.yaw + y, pitch: b.pitch + l }), u = Math.round((e[0] - b.x) * 2), v = Math.round((e[1] - b.y) * 2), w = Math.round((e[2] - b.z) * 2), k = ((u + 512) * 1024 + v + 512) * 256 + w + 64;
    let r = seen.get(k); if (r === undefined) seen.set(k, (r = bad(b.x + u / 2, b.y + v / 2, b.z + w / 2))); return r;
  };
  const span = (i, y0, l0, y1, l1) => { const n = Math.ceil(D(i + 1) * Math.max(q ** (1 / N) - 1, Math.abs(y1 - y0), Math.abs(l1 - l0)) / 0.6); let c = 0; for (let k = 1; k <= n; k++) c += at(i + k / n, y0 + ((y1 - y0) * k) / n, l0 + ((l1 - l0) * k) / n) / n; return c; };
  let hold = 0; if (straight) { const free = (i) => [0.25, 0.5, 0.75, 1].every((f) => at(i + f, 0, 0) <= 0.5); while (hold < 9 && free(hold)) hold++; straight(D(Math.max(0, hold - 1))); yield; } // (the curve bends a step before its corner)
  let cost = new Float64Array(Y * L).fill(Infinity); cost[mid * L] = 0;
  const back = []; let asked = 0;
  for (let i = 0; i < N; i++) {
    const next = new Float64Array(Y * L).fill(Infinity), from1 = new Int16Array(Y * L);
    for (let y = 0; y < Y; y++) { if (y % 3 === 2) yield; for (let l = 0; l < L; l++) { if (seen.size > asked + 40) { asked = seen.size; yield; } // (a slice is so many questions, not so many rows)
      const c0 = cost[y * L + l]; if (c0 === Infinity) continue;
      for (let y1 = Math.max(0, y - 1); y1 <= Math.min(Y - 1, y + 1); y1++) for (let l1 = Math.max(0, l - 2); l1 <= Math.min(L - 1, l + 2); l1++) {
        if (i < hold && (y1 !== mid || l1)) continue;
        const j = y1 * L + l1, c = c0 + 0.12 * (y1 - y) ** 2 + 0.06 * (l1 - l) ** 2 + 0.004 * ((y1 - mid) ** 2 + l1);
        if (c >= next[j]) continue;
        const k = c + 40 * span(i, (y - mid) * dy, l * dl, (y1 - mid) * dy, l1 * dl);
        if (k < next[j]) { next[j] = k; from1[j] = y * L + l; }
      }
    } }
    back.push(from1); cost = next;
  }
  const [wy, wl] = want(from); let j = 0;
  for (let k = 1; k < Y * L; k++) { const f = (m) => cost[m] + 6 * (wrap((Math.floor(m / L) - mid) * dy - wy) ** 2 + ((m % L) * dl - wl) ** 2); if (f(k) < f(j)) j = k; }
  let line = []; for (let i = N; i >= 0; i--) { line[i] = [(Math.floor(j / L) - mid) * dy, (j % L) * dl]; if (i) j = back[i - 1][j]; }
  const met = (w) => { let c = 0; for (let i = 0; i < N; i++) c += span(i, ...w[i], ...w[i + 1]); return c; };
  yield;
  for (let k = 0, now = met(line); k < 6; k++) { // (its corners rounded, as long as that meets no more)
    const w = line.map((p, i) => (i > hold && i < N ? [0, 1].map((m) => (line[i - 1][m] + 2 * p[m] + line[i + 1][m]) / 4) : p)), c = met(w);
    if (c > now + 1e-9) break; line = w; now = c;
  }
  return { from, end: [b.yaw, b.pitch], bad: met(line), path(d) {
    const u = clamp((Math.log(Math.max(d, 1e-3) / b.d) / Math.log(q)) * N, 0, N), i = Math.min(N - 1, Math.floor(u)), f = u - i, p = (k) => line[clamp(k, 0, N)];
    return [0, 1].map((m) => { const [o, r, s, t] = [p(i - 1)[m], p(i)[m], p(i + 1)[m], p(i + 2)[m]]; return r + 0.5 * f * (s - o + f * (2 * o - 5 * r + 4 * s - t + f * (3 * (r - s) + t - o))); });
  } };
}
/** How much of the way from (x, y, z) by (ex, ey, ez) is clear of the crowns [[x, z, y, r], …] and their trunks (0.5 m), m metres off them:
 *  → 0…1. A crown or trunk he stands in himself does not count: the camera's arm (mode.js) is only kept out of the others. */
export function crownRay(crowns, x, y, z, ex, ey, ez, m = 0.2) {
  let f = 1; const flat = ex * ex + ey * ey;
  for (const [u, h, v, r, tall = r] of crowns) {
    const e = r / tall, dx = x - u, dy = y - v, dz = (z - h) * e, g = dx * dx + dy * dy, R = (r + m) ** 2;
    const hit = (a, b, c) => { const D = b * b - a * c; if (c <= 0 || b >= 0 || D <= 0 || !a) return 1; return (-b - Math.sqrt(D)) / a; };
    f = Math.min(f, hit(flat + (ez * e) ** 2, dx * ex + dy * ey + dz * ez * e, g + dz * dz - R));
    const t = hit(flat, dx * ex + dy * ey, g - (0.5 + m) ** 2); if (t < f && z + ez * t < h) f = t;
  }
  return Math.max(0, f);
}
/** What a camera at (x, y, z) is in: crowns [[x, z, y, r, half its height (r)], …], wires [x, z, −y, x, z, −y, …] (pairs), wall(x, y) → the top of what stands
 *  there (−Infinity: nothing), floor(x, y) → the ground: → bad() for glide, metres deep, of which the first half metre is free air round it: over 0.5 it touches. */
export function inTheWay({ crowns = [], wires = [], wall = () => -Infinity, floor = () => -Infinity }) {
  const cell = (x, y, z) => ((Math.floor(x * 2) & 1023) * 1024 + (Math.floor(y * 2) & 1023)) * 256 + (Math.floor(z * 2) & 255), W = new Set();
  for (const w of wires) for (let i = 0; i + 5 < w.length; i += 6) {
    const n = Math.ceil(Math.hypot(w[i + 3] - w[i], w[i + 4] - w[i + 1], w[i + 5] - w[i + 2]) / 0.4);
    for (let k = 0; k <= n; k++) { const f = k / n, x = w[i] + (w[i + 3] - w[i]) * f, z = w[i + 1] + (w[i + 4] - w[i + 1]) * f, y = -(w[i + 2] + (w[i + 5] - w[i + 2]) * f); for (const a of [-0.3, 0.3]) for (const b of [-0.3, 0.3]) for (const c of [-0.3, 0.3]) W.add(cell(x + a, y + b, z + c)); }
  }
  const column = (f) => { const M = new Map(); return (x, y) => { const k = x * 65536 + y; let h = M.get(k); if (h === undefined) M.set(k, (h = f(x, y))); return h; }; }, ground = column(floor), top = column(wall); // (asked at many heights over one spot: once is enough)
  return (x, y, z) => {
    let c = Math.max(0, ground(x, y) + 0.7 - z);
    for (const [u, h, v, r, tall = r] of crowns) { const g = Math.hypot(x - u, y - v); if (g < r + 0.5) c = Math.max(c, r + 0.5 - Math.hypot(g, ((z - h) * r) / tall), z < h ? 0.8 - g : 0); }
    if (z < top(x, y) + 0.6) c = Math.max(c, 2);
    return Math.max(c, W.has(cell(x, y, z)) ? 0.6 : 0);
  };
}
/** What stands behind the place, as [[metres back, height], …] → over(m) for poseAt: beyond a roof the camera m metres away
 *  is `gap` metres and a tenth of that way higher than it (a roof skimmed far out fills the picture), over it the look down is what that takes, and nearer it eases off again. */
export function roofs(list, gap = 5) {
  const up = list.map(([q, h]) => { const r = Math.max(5.5, q); const top = h + gap + 0.1 * Math.max(0, r - 30); return [r, top, Math.atan2(top, r), Math.hypot(r, top)]; });
  return (m) => { let k = 0; for (const [r, h, a, l] of up) if (m > r * 0.4) k = Math.max(k, m > l ? Math.asin(h / m) : a * ease(clamp((m / r - 0.4) / 0.5))); return k; };
}
/** What stands behind the place on the ground's own shape: the list for roofs() again, each roof as much higher as the ground under it lies over the place's,
 *  and the ground itself where it rises. rise(m) → how far the ground m metres back is above the place. (Behind a hill's foot the camera came down inside the hill.) */
export function onGround(list, rise, far = 900) {
  const up = (m) => Math.max(0, rise(m) || 0), out = list.map(([q, h]) => [q, h + up(q)]);
  for (let m = 6; m < far; m += Math.max(6, m * 0.06)) { const h = up(m); if (h > 2) out.push([m, h]); }
  return out;
}
/** What of the building rows [h_dm, src, x0, y0, …] stands in a strip of 2 × half m behind (x, y) facing yaw → roofs()' list. */
export function behind(rows, x, y, yaw, half = 2, far = 120) {
  const s = Math.sin(yaw), c = Math.cos(yaw), out = [];
  for (const r of rows) {
    if (Math.abs(r[2] - x) > 2 * far || Math.abs(r[3] - y) > 2 * far) continue;
    let near = Infinity;
    for (let i = 2, j = r.length - 2; i < r.length; j = i, i += 2) {
      const bi = (x - r[i]) * s + (y - r[i + 1]) * c, qi = (x - r[i]) * c - (y - r[i + 1]) * s, bj = (x - r[j]) * s + (y - r[j + 1]) * c, qj = (x - r[j]) * c - (y - r[j + 1]) * s;
      if (Math.min(qi, qj) > half || Math.max(qi, qj) < -half) continue;
      const at = (q) => (Math.abs(qj - qi) < 1e-6 ? Math.min(bi, bj) : bi + (bj - bi) * clamp((q - qi) / (qj - qi))); // (the edge's ends inside the strip, or where it enters it)
      for (const b of [at(-half), at(half)]) if (b > 0) near = Math.min(near, b);
    }
    if (near < far) out.push([near, r[0] / 10 || 7]);
  }
  return out;
}
/** What trees [[x, y, crown radius], …] cost a camera that comes in to (x, y) heading yaw, over its last `far` metres: a trunk in
 *  the way most, a crown a little. */
export function through(trees, x, y, yaw, far = 40) {
  let c = 0;
  for (const [tx, ty, r] of trees) {
    const dx = x - tx, dy = y - ty, back = dx * Math.sin(yaw) + dy * Math.cos(yaw), off = Math.abs(dx * Math.cos(yaw) - dy * Math.sin(yaw));
    if (Math.hypot(dx, dy) < 2) c += 6; // (its bed, its roots: no place to stand)
    if (back < 1 || back > far) continue;
    if (off < 1.3 && back < 26) c += 4; // (farther back the camera is over the tree)
    if (off < r && back > 6) c += 0.3 * (1 - off / r);
  }
  return c;
}
/** Where a pose's camera stands (scene metres, z up). */
export const eyeOf = (p) => { const c = Math.cos(p.pitch) * p.d; return [p.x - Math.sin(p.yaw) * c, p.y - Math.cos(p.yaw) * c, p.z + Math.sin(p.pitch) * p.d]; };
const LENS = 12;
/** The lens at share s of a way that begins in the map's own 2.5D picture: a narrow one far off that opens to `fov` (degrees)
 *  in the first quarter → {fov, k: how much farther away the camera stands for the same width in view, tall: the picture's
 *  stretch upwards}. The map is plan-oblique: the ground lies flat at its scale and heights rise by 1 / tan(pitch), which
 *  is a far camera's picture made 1 / sin(pitch) taller. */
export function lensAt(s, fov, pitch) {
  const u = 1 - ease(clamp(s / 0.25)), f = fov + (LENS - fov) * u, h = Math.PI / 360;
  return { fov: f, k: Math.tan(fov * h) / Math.tan(f * h), tall: 1 + (1 / Math.sin(pitch) - 1) * u };
}
/** The share of the way at which the camera is d metres from the place. */
export const shareAt = (a, b, d) => clamp(Math.log(d / a.d) / Math.log(b.d / a.d));

/** One step of the flight's clock g = {s, v}: v (shares a second) eases to 1 / secs and down to nothing before `cap`
 *  (the share that is ready to be flown over: a camera ahead of the loading slows and hovers there). dir −1: the way back
 *  up, from wherever it is. → true on arrival at the end it heads for. */
export function advance(g, dt, secs, cap = 1, dir = 1) {
  if (dir < 0 || g.v < 0) { // (turned round it slows, stands and goes the other way: no jolt)
    g.v += ((dir < 0 ? -Math.min(1 / secs, g.s * 2 + 0.02) : 1 / secs) - g.v) * (1 - Math.exp(-3 * dt));
    g.s = Math.max(0, g.s + g.v * dt);
    return dir < 0 && g.s < 0.002;
  }
  const want = Math.min(1 / secs, Math.max(0, cap - g.s) * 2);
  g.v += (want - g.v) * (1 - Math.exp(-3 * dt));
  g.s = Math.max(g.s, Math.min(cap, g.s + g.v * dt)); // (never back)
  return cap >= 1 && g.s > 0.998;
}

const ROUND = 45; // m past the nearest footpath in which a better spot is looked for
/** The footpath spot for (x, y): w = {edge(x, y) → metres to the nearest carriageway's edge (negative on it), hit(x, y, r) →
 *  something stands there (walls, water, things, traffic), cost?(spot) → how hard the camera's way in is}. Rings outward to
 *  R m; of the spots found within ROUND m of the first, the one with the least cost and way to go, with nothing between him
 *  and the camera where there is one. w.on(x, y)?: only there (streetOf). All of this follows from the place alone; what
 *  stands about at this hour, busy?(x, y), only moves it to the nearest free one of the spots, looking the same way. sure: only where there is room and a view. → {x, y, yaw (along the street)} or null. */
export function footpath(x, y, w, R = 300, sure = false) {
  let got = [];
  for (let d = 0; d <= R && !(got.length && d > got[0].d + ROUND); d += Math.max(1, d * 0.05)) {
    const n = d ? Math.min(64, Math.max(8, Math.round(d * 4))) : 1;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 2 * Math.PI, u = x + Math.sin(a) * d, v = y + Math.cos(a) * d, e = w.edge(u, v);
      if (!(e >= 0.5 && e <= 2.5) || got.some((q) => Math.hypot(q.x - u, q.y - v) < 4) || w.wet?.(u, v) || w.hit(u, v, 0.6) || (w.on && !w.on(u, v))) continue;
      const one = along(u, v, w), two = one + Math.PI, road = (o) => [4, 6, 8].some((m) => w.edge(u + Math.cos(one) * m * o, v - Math.sin(one) * m * o) < -1), mid = road(1) && road(-1); // (mid: a strip between two carriageways)
      for (const yaw of [one, two]) { const free = clearAhead(u, v, yaw, w), open = clearBehind(u, v, yaw, w); got.push({ x: u, y: v, yaw, d, ok: free >= 5 && open && !mid, k: (free < 5 ? 8 : 0) + d * 0.03 + (yaw === two ? 0.1 : 0) + (open ? (clearBehind(u, v, yaw, w, 1.2) ? 0 : 1) : 3) + (AHEAD - free) * 0.3 + (mid ? 6 : 0) + (w.cost?.({ x: u, y: v, yaw }) ?? 0) }); } // (five free metres before him: the first steps must not end at a post)
    }
  }
  // (one lands near where one points: a prettier spot counts only up to half as far again as the nearest one with room and a view, or 3 m)
  const near = got.reduce((m, q) => (q.ok ? Math.min(m, q.d) : m), Infinity), far = Math.max(near * 1.5, near + 3); if (near < Infinity) got = got.filter((q) => q.d <= far); else if (sure) return null;
  const best = got.reduce((p, q) => (p && p.k <= q.k ? p : q), null);
  if (!best) return null;
  const free = w.busy ? got.filter((q) => Math.cos(q.yaw - best.yaw) > 0.8 && !w.busy(q.x, q.y)) : [], away = (q) => Math.hypot(q.x - best.x, q.y - best.y);
  const at = w.busy?.(best.x, best.y) ? free.reduce((p, q) => (p && away(p) <= away(q) ? p : q), null) || best : best;
  return { x: at.x, y: at.y, yaw: at.yaw };
}
/** Open ground (sand, grass, a square, a yard) at the pointed place itself or within R m of it → {x, y, yaw}, or null: the point lies in a house,
 *  in water, on a carriageway or tracks, or with no room there to stand and see 5 m ahead (then: footpath). The nearest ring with room decides. */
export function openSpot(x, y, w, R = 5) {
  for (let d = 0; d <= R; d++) {
    let best = null;
    for (let k = 0, n = d ? 8 : 1; k < n; k++) {
      const a = (k / n) * 2 * Math.PI, u = x + Math.sin(a) * d, v = y + Math.cos(a) * d;
      if (!(w.edge(u, v) >= 0.5) || w.wet?.(u, v) || w.rail?.(u, v) < 3 || w.hit(u, v, 0.6)) { if (d) continue; return null; } // (the point itself is no ground to stand on: the footway beside it, not a gap behind it)
      for (let q = 0; q < 16; q++) {
        const yaw = (q / 16) * 2 * Math.PI, free = clearAhead(u, v, yaw, w); if (free < 5 || !clearBehind(u, v, yaw, w)) continue;
        const c = (AHEAD - free) * 0.3 + (w.busy?.(u, v) ? 4 : 0) + (w.cost?.({ x: u, y: v, yaw }) ?? 0);
        if (!best || c < best.c) best = { x: u, y: v, yaw, c };
      }
    }
    if (best) return { x: best.x, y: best.y, yaw: best.yaw };
  }
  return null;
}
/** Where the one who points at (x, y) on the map comes down: right there on a road's edge, a pavement or a walkers' way (w.path?(x, y) → m off the nearest one);
 *  from a slope, a meadow or a yard at the street within R m, looking along it; there too where no street is that near. → {x, y, yaw} or null (then: footpath). */
export function pointedSpot(x, y, w, R = 60) {
  const paved = w.edge(x, y) <= 4 || w.path?.(x, y) <= 0.5;
  return (!paved && (footpath(x, y, w, R, true) || footpath(x, y, { ...w, on: null }, R, true))) || openSpot(x, y, w);
}
/** Nothing (a pole, a stall, a wall) between a player at (x, y) facing yaw and the camera behind him. */
export function clearBehind(x, y, yaw, w, r = 0.7) {
  for (let s = 1; s <= 5.6; s += 0.5) if (w.hit(x - Math.sin(yaw) * s, y - Math.cos(yaw) * s, r)) return false;
  return true;
}
/** m from (u, v) to the road row r [class, x0, y0, …]. */
export function off(r, u, v) { let b = Infinity; for (let i = 1; i + 3 < r.length; i += 2) { const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], k = clamp(((u - r[i]) * dx + (v - r[i + 1]) * dy) / (dx * dx + dy * dy || 1)); b = Math.min(b, Math.hypot(r[i] + k * dx - u, r[i + 1] + k * dy - v)); } return b; }
/** The street under a point: of the road rows [class, x0, y0, …] the one nearest (x, y) and what goes straight on from it (the
 *  rows are cut at every crossing) → (u, v) → is that the street nearest (u, v)? Null without a road. */
export function streetOf(rows, x, y) {
  const near = (u, v) => rows.reduce((b, r) => { const d = off(r, u, v); return d < b[0] ? [d, r] : b; }, [Infinity, null])[1];
  const first = near(x, y); if (!first) return null;
  const ends = (r) => { const n = r.length; return [[r[1], r[2], Math.atan2(r[1] - r[3], r[2] - r[4])], [r[n - 2], r[n - 1], Math.atan2(r[n - 2] - r[n - 4], r[n - 1] - r[n - 3])]]; }; // (each end and the heading out of the row there)
  const own = new Set([first]);
  for (const r of own) for (const [ex, ey, out] of ends(r)) {
    let best = null, turn = 0.6;
    for (const q of rows) if (!own.has(q)) for (const [qx, qy, o] of ends(q)) { const k = Math.abs(wrap(o + Math.PI - out)); if (k < turn && Math.hypot(qx - ex, qy - ey) < 1) { best = q; turn = k; } }
    if (best) own.add(best);
  }
  return (u, v) => own.has(near(u, v));
}
const AHEAD = 12; // m he should see free before him: no trunk, wall or parked car in the middle of the first picture
function clearAhead(x, y, yaw, w) {
  for (let s = 1; s <= AHEAD; s++) if (w.hit(x + Math.sin(yaw) * s, y + Math.cos(yaw) * s, s > 1 && s < 7 ? 1 : 0.5)) return s - 1;
  return AHEAD;
}
/** The heading that stays beside the carriageway with the longest free way ahead (ties: the first). */
function along(x, y, w) {
  let best = -1, yaw = 0;
  for (let k = 0; k < 32; k++) {
    const a = (k / 32) * 2 * Math.PI;
    let n = 0;
    for (let s = 3; s <= 60; s += 3) { const u = x + Math.sin(a) * s, v = y + Math.cos(a) * s, e = w.edge(u, v); if (!(Math.abs(e) < 5) || w.hit(u, v, 0.3)) break; n += 1 - Math.abs(e - 1) / 10; }
    if (n > best) { best = n; yaw = a; }
  }
  return yaw;
}
