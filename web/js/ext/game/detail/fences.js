// Walls, fences and hedges of a street tile (OpenStreetMap barriers) as they stand: what is drawn, what stops a body and what the physics lays is this
// one list. OpenStreetMap maps the line and seldom its gate, so an opening is left where the map has a gate, where a street, path or track crosses, along a
// house's own front, and one for every yard that would have none: nobody is locked in. Pure (fences.test.mjs).
import { inRing, segGrid } from "../../../core/space.js";

export const HALF = 0.06, OPEN = 1.6; // m: half a fence's thickness; half an opening's width (between the posts of the drawn gate)
const STEP = 0.5, CELL = 1, MAX = 8, KERB = 0.4, WALK = 2.4; // m: samples along a line; of the search for closed yards; the longest straight piece (its foot follows the ground); off a carriageway; the footway kept free where a line crosses it

/** lines [[shape, h, [x, y, …]]] → the pieces that stand, the same form; .open: [[x, y]] the openings made for yards that had none.
 *  @param o.space the tile's (core/space.js); o.half its half side; o.rows the houses; o.paths [[w, x, y, …]]; o.gates [[x, y]]; o.keep(x, y): is this ground the tile's own */
export function fences(lines, { space, half: H, rows = [], paths = [], gates = [], keep = () => true }) {
  if (!lines.length) return Object.assign([], { open: [] });
  const path = segGrid(paths, (r) => Math.max(1.2, r[0]) / 2), holes = [], near = (x, y, L) => L.some((g) => Math.abs(g[0] - x) < OPEN && Math.abs(g[1] - y) < OPEN && Math.hypot(g[0] - x, g[1] - y) < OPEN);
  const stands = (x, y, u, v) => {
    if (!keep(x, y) || space.hit(x, y, 0) || path.clear(x, y, 2) < 0.3 || space.walkway.clear(x, y, 2) < 0.3 || space.rail(x, y) < 0 || near(x, y, gates)) return false;
    const c = space.clear(x, y); if (c < KERB) return false;
    if (c < WALK && Math.abs(space.clear(x + u, y + v) - space.clear(x - u, y - v)) > 1.2) return false; // (it runs into the street, not along it)
    return ![-1.5, 0, 1.5].every((d) => space.hit(x + u * d, y + v * d, 0.9)); // (along a house's front, over its door)
  };
  // every line as samples [x, y, stands]; its own corners among them
  const S = lines.map(([, , q]) => {
    const out = []; for (let i = 0; i + 3 < q.length; i += 2) {
      const dx = q[i + 2] - q[i], dy = q[i + 3] - q[i + 1], L = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(L / STEP)); if (!(L > 0.01)) continue;
      for (let k = i && out.length ? 1 : 0; k <= n; k++) { const x = q[i] + (dx * k) / n, y = q[i + 1] + (dy * k) / n; out.push([x, y, stands(x, y, dx / L, dy / L), k === 0 || k === n, dx / L, dy / L]); }
    } return out;
  });
  const alive = (p) => p[2] && !near(p[0], p[1], holes);
  const built = housed(space, rows, H);
  for (let round = 0; round < 3; round++) { const more = shutIn(S, alive, space, built, path, H); if (!more.length) break; holes.push(...more); }
  const out = []; S.forEach((P, i) => {
    let run = []; const end = () => { if (run.length > 2) { // (straight pieces: the line's corners, and a point every MAX m)
      const xy = []; let last = null; run.forEach((p, k) => { if (!k || k === run.length - 1 || p[3] || Math.hypot(p[0] - last[0], p[1] - last[1]) > MAX - STEP) { xy.push(p[0], p[1]); last = p; } }); out.push([lines[i][0], lines[i][1], xy]); } run = []; };
    for (const p of P) if (alive(p)) run.push(p); else end(); end();
  });
  return Object.assign(out, { open: holes });
}

/** The metres of the tile that houses fill (the same in every round of the search). */
function housed(space, rows, H) {
  const N = Math.ceil((2 * H) / CELL), at = (v) => Math.floor((v + H) / CELL), c = (i) => (i + 0.5) * CELL - H, shut = new Uint8Array(N * N);
  for (const r of rows) { let a = 1e9, b = 1e9, d = -1e9, e = -1e9; for (let i = 2; i + 1 < r.length; i += 2) { a = Math.min(a, r[i]); d = Math.max(d, r[i]); b = Math.min(b, r[i + 1]); e = Math.max(e, r[i + 1]); }
    for (let j = Math.max(0, at(b - 0.4)); j <= Math.min(N - 1, at(e + 0.4)); j++) for (let i = Math.max(0, at(a - 0.4)); i <= Math.min(N - 1, at(d + 0.4)); i++) if (!shut[j * N + i] && (inRing(r, c(i), c(j), 2) || space.hit(c(i), c(j), 0.4))) shut[j * N + i] = 1; }
  return shut;
}
/** An opening [x, y] for each yard that has none: ground from which no street and no path is reached. Where a line parts two yards the one nearest a street
 *  is opened, never at a house's wall if there is another place. */
function shutIn(S, alive, space, built, path, H) {
  const N = Math.ceil((2 * H) / CELL), at = (v) => Math.floor((v + H) / CELL), c = (i) => (i + 0.5) * CELL - H, shut = built.slice(), id = new Int32Array(N * N), inn = (i) => i >= 0 && i < N;
  for (const P of S) for (const p of P) if (alive(p)) { const I = at(p[0]), J = at(p[1]); for (let j = J - 1; j <= J + 1; j++) for (let i = I - 1; i <= I + 1; i++) if (inn(i) && inn(j) && (i === I && j === J || Math.hypot(c(i) - p[0], c(j) - p[1]) < 0.5)) shut[j * N + i] = 1; }
  // yards: 0 not seen, 1 … joined ground; out[k]: a street that leaves the tile is in it (one that lies wholly in a walled yard leads nobody out)
  const way = new Uint8Array(N * N); for (const g of [space.road, space.walkway, path]) for (const s of g.segs) { const L = Math.max(1, Math.ceil(Math.hypot(s[2] - s[0], s[3] - s[1]))); for (let k = 0; k <= L; k++) { const i = at(s[0] + ((s[2] - s[0]) * k) / L), j = at(s[1] + ((s[3] - s[1]) * k) / L); if (inn(i) && inn(j)) way[j * N + i] = 1; } }
  const out = [false], size = [0], stack = new Int32Array(N * N); let n = 0;
  for (let s = 0; s < N * N; s++) { if (shut[s] || id[s]) continue; id[s] = ++n; out.push(false); size.push(0); let top = 0, edge = false, road = false; stack[top++] = s;
    while (top) { const k = stack[--top], i = k % N, j = (k - i) / N; size[n]++; if (way[k]) road = true; if (!i || !j || i === N - 1 || j === N - 1) edge = true;
      if (i && !shut[k - 1] && !id[k - 1]) { id[k - 1] = n; stack[top++] = k - 1; } if (i < N - 1 && !shut[k + 1] && !id[k + 1]) { id[k + 1] = n; stack[top++] = k + 1; } if (j && !shut[k - N] && !id[k - N]) { id[k - N] = n; stack[top++] = k - N; } if (j < N - 1 && !shut[k + N] && !id[k + N]) { id[k + N] = n; stack[top++] = k + N; } } out[n] = road && edge; }
  if (!out.some(Boolean) && n) out[size.indexOf(Math.max(...size))] = true;
  const up = Array.from(out, (o, k) => (o ? 0 : k)), root = (k) => { while (up[k] !== k) k = up[k] = up[up[k]]; return k; }, C = [];
  const side = (x, y, u, v) => { for (let d = 1; d <= 3; d += 0.5) { const i = at(x + u * d), j = at(y + v * d); if (inn(i) && inn(j) && id[j * N + i]) return id[j * N + i]; } return 0; };
  for (const P of S) P.forEach((p, k) => { if (!alive(p)) return; const [x, y, , , u, v] = p, a = side(x, y, -v, u), b = side(x, y, v, -u); if (!a || !b || root(a) === root(b)) return;
    C.push([Math.min(60, Math.max(0, space.clear(x, y, 60))) + (space.hit(x, y, 1.2) ? 80 : 0) + (space.wet(x, y) ? 160 : 0) + (k < 4 || k > P.length - 5 ? 20 : 0), x, y, a, b]); });
  const more = []; for (const [, x, y, a, b] of C.sort((p, q) => p[0] - q[0])) { const A = root(a), B = root(b); if (A === B) continue; up[Math.max(A, B)] = Math.min(A, B); more.push([x, y]); }
  return more;
}

/** What the lines [[shape, h, xy]] stop: a body of radius r at (x, y) with its feet z m up; the pieces within R of a place; the nearest point of each. */
export function fenceGrid(lines) {
  const g = segGrid(lines.map((l) => [l[1], ...l[2]]), () => HALF), H = (s) => g.rows[s[5]][0];
  const d2 = (s, x, y) => { const dx = s[2] - s[0], dy = s[3] - s[1], t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / (dx * dx + dy * dy || 1))); return [s[0] + dx * t, s[1] + dy * t]; };
  return {
    hit(x, y, r, z = 0) { let on = false; g.visit(x, y, r + HALF, (s) => { if (on || z > H(s) - 0.25) return; const [a, b] = d2(s, x, y); on = Math.hypot(a - x, b - y) < r + HALF; }); return on; },
    near(x, y, R) { const out = []; g.visit(x, y, R, (s) => { const p = d2(s, x, y); if (Math.hypot(p[0] - x, p[1] - y) < R) out.push([...s.slice(0, 4), H(s), ...p]); }); return out; }, // [ax, ay, bx, by, height, the nearest point]
  };
}
