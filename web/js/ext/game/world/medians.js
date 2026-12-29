// The raised strip between a street's two carriageways: a kerb of its own 30 cm over the carriageways' edges (TCXDVN 104:2007, 8.8.3; a pavement's is 12.5 cm and more),
// paved on top. It stands where the map has two one-way carriageways side by side and nothing else between them: no walkers' street, house, track or mapped green.
// It ends before a crossing and where another road goes through. Drawn and stood on from the one buffer. Node-tested: medians.test.mjs.
import { crossHalf, PAVE, polyGrid, segGrid, sideOf, widthOf } from "../../../core/space.js";

export const MEDIAN_M = 0.3, LEAST = 0.6, MOST = 12; const STEP = 2, FACE = 0.06; // m (LEAST, MOST: between the two carriageways; FACE: how far its side leans in)

/** What ends or forbids a median at (x, y), r m of it to each side: lanes for walkers and tracks among `rows`, houses (touch(x, y, r)), mapped green (rings), water (wet(x, y)), a railway
 *  (m to its bed), a crossing (3 m along the street on either side of it), and skip(x, y) (a bridge, a measured street). */
export function bars(rows, { touch, green = [], wet, rail = null, zebras = [], skip = () => false }) {
  const paths = segGrid(rows, (r) => (r[0] === 5 || r[0] > 6 ? widthOf(r) / 2 : 0)), lawns = polyGrid(green), Z = segGrid(zebras.map((z) => [0, z.x, z.y, z.x + 0.01, z.y]), () => 0.1);
  return (x, y, r) => { if (paths.clear(x, y, r + 1) < r || touch(x, y, r) || lawns.inside(x, y) >= 0 || wet(x, y) || rail?.(x, y) < r || skip(x, y)) return true;
    let on = false; Z.visit(x, y, 22, (s) => { const z = zebras[s[5]], a = Math.abs((x - z.x) * z.ux + (y - z.y) * z.uy), b = Math.abs((y - z.y) * z.ux - (x - z.x) * z.uy); if (a < crossHalf(z) + 1.4 && b < z.w / 2 + MOST) on = true; }); return on; };
}

/** rows; one(row) → 1 (goes along the row), -1 (against it), 0 (both ways); road: core/space.js segGrid of every carriageway; ground(row) → (x, y) → m; bar(x, y, r): something else
 *  within r m; kerb, top: [r, g, b]. → {position, color, uv, index, runs, metres}. A generator. */
export function* medians(rows, { one, road, ground, bar = () => false, kerb = [0.5, 0.5, 0.5], top = kerb }) {
  const ways = rows.filter((r) => r[0] < 5 && one(r)), grid = segGrid(ways, () => 0.1), P = [], N = [], U = [], I = []; let runs = 0, metres = 0, did = 0;
  const even = (run) => { // (what lies on the straight line between its neighbours, to 2 cm, is left out)
    const out = [run[0]]; let a = 0; for (let i = 2; i < run.length; i++) { const A = run[a], B = run[i], ok = i - a < 40 && run.slice(a + 1, i).every((p, k) => { const t = (k + 1) / (i - a); return p.every((v, j) => Math.abs(A[j] + (B[j] - A[j]) * t - v) < 0.02); }); if (!ok) { a = i - 1; out.push(run[a]); } } out.push(run.at(-1)); return out;
  };
  // where its top bends: level with the higher carriageway's side as far as that one's pavement goes (it lay over the strip, 0.7 m up in the hills), and from there down to the other; [x, y, m]
  const bend = (a, b, za, zb, ra, rb) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), up = zb > za, d = Math.abs(zb - za) < 0.04 ? L / 2 : Math.min(sideOf(up ? rb : ra) / 2 + 0.05, L - 2 * FACE), t = (up ? L - d : d) / L; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (Math.abs(zb - za) < 0.04 ? (za + zb) / 2 : Math.max(za, zb)) + MEDIAN_M]; };
  const lay = (run, dir) => { // run: [[ax, ay, bx, by, za, zb, ...bend]]: its two edges and the carriageways' heights there
    if (run.length < 3) return; runs++; run = even(run); const v = (x, y, z, c) => { P.push(x, z, -y); N.push(...c); U.push(x, y); return P.length / 3 - 1; }, tri = (a, b, c) => (dir > 0 ? I.push(a, b, c) : I.push(a, c, b)), quad = (a, b, c, d) => (dir > 0 ? I.push(a, b, c, a, c, d) : I.push(a, c, b, a, d, c)); let was = null, flat = true;
    run.forEach(([ax, ay, bx, by, za, zb, mx, my, mz], i) => {
      const L = Math.hypot(bx - ax, by - ay), u = ((bx - ax) / L) * FACE, w = ((by - ay) / L) * FACE, za1 = za + MEDIAN_M, zb1 = zb + MEDIAN_M;
      const q = [v(ax, ay, za - 0.03, kerb), v(ax + u, ay + w, za1, kerb), v(ax + u, ay + w, za1, top), v(mx, my, mz, top), v(bx - u, by - w, zb1, top), v(bx - u, by - w, zb1, kerb), v(bx, by, zb - 0.03, kerb)];
      const f0 = flat; flat = Math.abs(zb - za) < 0.04; const cap = (...c) => { if (!flat) tri(...c); }; // (flat: no bend needed)
      if (was) { for (const [k, l] of f0 && flat ? [[0, 1], [2, 4], [5, 6]] : [[0, 1], [2, 3], [3, 4], [5, 6]]) quad(was[k], q[k], q[l], was[l]); metres += Math.hypot(ax - run[i - 1][0], ay - run[i - 1][1]); }
      if (!i) { quad(q[0], q[1], q[5], q[6]); cap(q[1], q[3], q[5]); } else if (i === run.length - 1) { quad(q[0], q[6], q[5], q[1]); cap(q[1], q[5], q[3]); } was = q; // (its two ends)
    });
  };
  for (const r of ways) {
    const hw = widthOf(r) / 2, dir = one(r), G = ground(r); let run = [], left = 0;
    for (let i = 1; i + 3 < r.length; i += 2) {
      const L = Math.hypot(r[i + 2] - r[i], r[i + 3] - r[i + 1]); if (L < 0.01) continue; const tx = ((r[i + 2] - r[i]) / L) * dir, ty = ((r[i + 3] - r[i + 1]) / L) * dir; if (ty < 0 || (ty === 0 && tx < 0)) { lay(run, dir); run = []; continue; } // (each pair once: from the one that goes north)
      const nx = -ty, ny = tx; // (traffic keeps right: the other carriageway lies on the left)
      for (let s = left; ; s += STEP) {
        if (s > L) { left = s - L; break; } const x = r[i] + (tx * dir) * s, y = r[i + 1] + (ty * dir) * s; let d = Infinity, o = null; if (++did % 400 === 0) yield;
        grid.visit(x + (nx * MOST) / 2, y + (ny * MOST) / 2, MOST / 2 + 8, (q) => { const f = ways[q[5]]; if (f === r) return; const ex = q[2] - q[0], ey = q[3] - q[1], l = Math.hypot(ex, ey), k = one(f) / l; if ((ex * tx + ey * ty) * k > -0.96) return; const D = ex * ny - ey * nx, a = (ex * (q[1] - y) - ey * (q[0] - x)) / D, b = (nx * (q[1] - y) - ny * (q[0] - x)) / D; if (b > -0.01 && b < 1.01 && a > 0 && a < d) { d = a; o = f; } });
        const h2 = o && widthOf(o) / 2, gap = o ? d - hw - h2 : 0, X = x + nx * (hw + gap / 2), Y = y + ny * (hw + gap / 2);
        if (gap < LEAST || gap > MOST || road.clear(X, Y, 1) < gap / 2 - 0.12 || bar(X, Y, gap / 2)) { lay(run, dir); run = []; continue; }
        const a = [x + nx * hw, y + ny * hw], b = [x + nx * (hw + gap), y + ny * (hw + gap)], p = run.at(-1); if (p && Math.hypot(p[2] - b[0], p[3] - b[1]) > STEP * 1.6) { lay(run, dir); run = []; }
        const za = G(...a) + PAVE.road(r[0]), zb = ground(o)(...b) + PAVE.road(o[0]); run.push([...a, ...b, za, zb, ...bend(a, b, za, zb, r, o)]);
      }
    }
    lay(run, dir);
  }
  return { position: new Float32Array(P), color: new Float32Array(N), uv: new Float32Array(U), index: new Uint32Array(I), runs, metres };
}
