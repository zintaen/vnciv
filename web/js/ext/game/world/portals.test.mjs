import assert from "node:assert/strict";
import { CLEAR, portals, postsOf } from "./portals.js";
const half = (x) => (x > 500 ? null : 3.5), { frame: F, holes: O } = portals([[10, 20, 90, 0], [600, 0, 0, 0]], half, () => 7), P = [...F.position, ...O.position], n0 = F.position.length / 3, I = [...F.index, ...Array.from(O.index, (i) => i + n0)];
assert.equal(portals([[600, 0, 0, 0]], half, () => 0), null);
// what is seen from the road, 15 m before it: the way is free up to the dark, and that fills it; the frame looks at us
const hit = (l, u) => { let best = null; const o = [10 - l, 7 + u, -5], d = [0, 0, -1]; for (let i = 0; i < I.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((m) => P[3 * I[i + k] + m])), e = b.map((v, k) => v - a[k]), f = c.map((v, k) => v - a[k]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], q = n[2] * d[2]; if (q > -1e-9) continue; const t = n.reduce((s, v, k) => s + v * (a[k] - o[k]), 0) / q, p = o.map((v, k) => v + d[k] * t), side = (r, s) => { const g = s.map((v, k) => v - r[k]), h = p.map((v, k) => v - r[k]); return n[0] * (g[1] * h[2] - g[2] * h[1]) + n[1] * (g[2] * h[0] - g[0] * h[2]) + n[2] * (g[0] * h[1] - g[1] * h[0]); }; if (t > 0 && side(a, b) >= -1e-6 && side(b, c) >= -1e-6 && side(c, a) >= -1e-6 && (!best || t < best.t)) best = { t, dark: I[i] >= n0 }; } return best; };
for (const l of [-3.9, -1, 0.1, 2, 3.9]) for (const u of [0.1, 2, CLEAR.road - 0.1]) { const h = hit(l, u); assert.ok(h?.dark && Math.abs(h.t - 14.5) < 1e-6, `${l} ${u} ${JSON.stringify(h)}`); }
for (const [l, u] of [[4.6, 1], [-4.6, 3], [0, 6], [7, 1], [-7, 1]]) { const h = hit(l, u); assert.ok(h && !h.dark && Math.abs(h.t - 11.5) < 1e-6, `${l} ${u} ${JSON.stringify(h)}`); }
assert.ok(postsOf([[10, 20, 90, 0]], half).every(([x, y, r]) => Math.abs(x - 10) - r > 3.5 && y < 20));
{ const R = portals([[0, 0, 0, 1]], half, () => 0); assert.equal(R.frame.index.length, 0); assert.equal(R.holes.index.length, 6); assert.ok(R.holes.color[0] === 1 && R.holes.position[0] === Math.fround(-0.28)); }
{ // two tunnels side by side: nothing of one stands in the other's way
  const pair = [[0, 0, 90, 0], [11, 0.5, 92, 0]], { frame: Q } = portals(pair, half, () => 0), inOther = (X, i) => Math.abs(X - pair[i][0]) < 3.9;
  for (let k = 0; k < Q.index.length; k += 3) { const m = [0, 1, 2].map((c) => (Q.position[3 * Q.index[k] + c] + Q.position[3 * Q.index[k + 1] + c] + Q.position[3 * Q.index[k + 2] + c]) / 3); if (m[1] < CLEAR.road - 0.3 && m[2] > 0.6) assert.ok(!inOther(m[0], 0) && !inOther(m[0], 1), `a wall in the way at ${m.map((v) => v.toFixed(1))}`); }
  assert.ok(postsOf(pair, half).every(([X, , r]) => pair.every(([x]) => Math.abs(X - x) - r > 3.4))); assert.equal(postsOf(pair, half).length, 10);
}
{ // four carriageways as they run into the tunnel at Thủ Thiêm: 5 m apart (one opening), 10.3 m (a post for each), 6.7 m; the last lies in the next tile. No wall stands on a lane, and no opening is left without its dark
  const at = [0, 5, 15.3, 22], rows = at.map((x) => [x, 0, 90, 0]), hw = (x, y, rail, any) => (x > 20 && !any ? null : 3), { frame: Q, holes: D } = portals(rows, hw, () => 0);
  for (let k = 0; k < Q.index.length; k += 3) { const v = [0, 1, 2].map((c) => [0, 1, 2].map((n) => Q.position[3 * Q.index[k + n] + c])); if (Math.min(...v[1]) > CLEAR.road - 0.3 || Math.max(...v[2]) < 0.4) continue; for (const x of at) assert.ok(Math.min(...v[0]) > x + 2.9 || Math.max(...v[0]) < x - 2.9, `a wall on the lane at ${x}: ${v[0].map((n) => n.toFixed(1))}`); }
  const X = [0, 1].map((i) => [0, 1, 2, 3].map((k) => D.position[3 * (4 * i + k)])); assert.equal(D.index.length, 12); assert.ok(Math.min(...X[0]) < -3.4 && Math.max(...X[0]) > 8.4, "one pane over both carriageways");
}
{ // a median of 1 m: a thin wall on it, and both carriageways free
  const { frame: Q, holes: D } = portals([[0, 0, 90, 0], [8, 0, 90, 0]], half, () => 0), X = Array.from({ length: 8 }, (_, k) => D.position[3 * k]); assert.equal(D.index.length, 12); assert.ok(X.every((x) => x < 3.6 || x > 4.4));
  assert.ok(Array.from({ length: Q.position.length / 3 }, (_, k) => Q.position.slice(3 * k, 3 * k + 3)).some(([x, y]) => x > 3.5 && x < 4.5 && y < 0)); assert.ok(postsOf([[0, 0, 90, 0], [8, 0, 90, 0]], half).length > 0); }
console.log("portals ok");
