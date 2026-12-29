// Where a road with two carriageways meets another road, the strip between the two is asphalt as far as the crossing goes: the raised strip (world/medians.js) ends before it, and what was
// left lay as patches of earth in the middle of the junction. Node-tested: middles.test.mjs.
import { PAVE, widthOf } from "../../../core/space.js";

const MOST = 12, NEAR = 6, REACH = 16, UNDER = 0.08; // m (UNDER: asphalt under asphalt; MOST: between the two carriageways, as medians.js; NEAR: so far from the other road's edge at least; REACH: about a meeting)

/** A verge's edge that stands well inside another road's carriageway goes half a metre down there: roads of unlike height meet, and its corners stood out of the asphalt as brown triangles. So does one in the square between them (middles' filled). g: {position}, changed. */
export function duck(g, road, filled) { const p = g.position; for (let i = 0; i < p.length; i += 3) if (road.clear(p[i], -p[i + 2], 1) < -0.3 || filled?.(p[i], -p[i + 2])) p[i + 1] -= 0.5; return g; }

/** rows; one(row) → 1, -1 (goes along, against the row), 0 (both ways); road: core/space.js segGrid of every carriageway; ground(x, y): the streets' height; c: [r, g, b].
 *  → {position, color, uv, index, filled(x, y): is that square one of them}, squares of a metre that go in over the carriageways' edges round them, a hair higher than those and under the paint (one road's verge lies on the other's edge there: triangles of earth). A generator. */
export function* middles(rows, { one, road, ground, c }) {
  const P = [], N = [], U = [], I = [], F = new Set(), out = () => ({ filled: (x, y) => F.has(Math.floor(x) * 100003 + Math.floor(y)),  position: new Float32Array(P), color: new Float32Array(N), uv: new Float32Array(U), index: new Uint32Array(I) });
  const at = new Map(), key = (x, y) => `${Math.round(x * 10)},${Math.round(y * 10)}`;
  for (const r of rows) if (r[0] <= 4) for (let i = 1; i + 1 < r.length; i += 2) { const k = key(r[i], r[i + 1]), m = at.get(k), t = i + 3 < r.length ? [r[i + 2] - r[i], r[i + 3] - r[i + 1]] : [r[i] - r[i - 2], r[i + 1] - r[i - 1]], L = Math.hypot(...t) || 1, u = [t[0] / L, t[1] / L]; if (!m) at.set(k, { x: r[i], y: r[i + 1], u, one: !!one(r), n: 0 }); else { m.one ||= !!one(r); if (Math.abs(m.u[0] * u[0] + m.u[1] * u[1]) < 0.8) m.n++; } }
  const meets = [...at.values()].filter((m) => m.n && m.one); if (!meets.length) return out();
  /** A place in the strip between two carriageways, by the edge of another road: its height; else null. */
  const height = (x, y) => {
    const L = []; road.visit(x, y, MOST, (q) => { const r = rows[q[5]]; if (r[0] > 4) return; const dx = q[2] - q[0], dy = q[3] - q[1], l = Math.hypot(dx, dy); if (l < 0.05) return; const t = Math.max(0, Math.min(1, ((x - q[0]) * dx + (y - q[1]) * dy) / (l * l))), ex = q[0] + dx * t - x, ey = q[1] + dy * t - y, d = Math.hypot(ex, ey), hw = widthOf(r) / 2; if (d - hw > MOST || d < 0.01) return; const w = one(r) || 1; L.push({ d: d - hw, ex: ex / d, ey: ey / d, tx: (dx / l) * w, ty: (dy / l) * w, one: !!one(r), side: Math.abs(ex * dx + ey * dy) < 0.3 * d * l }); });
    L.sort((a, b) => a.d - b.d); let best = null;
    for (const a of L) if (a.one && a.side && !best) for (const b of L) if (b.one && b.side && b !== a && a.d + b.d <= MOST && a.tx * b.tx + a.ty * b.ty < -0.9 && a.ex * b.ex + a.ey * b.ey < -0.9) { best = [a, b]; break; }
    if (!best) return null; const [a, b] = best, o = L.find((q) => Math.abs(q.tx * a.tx + q.ty * a.ty) < 0.8); if (!o || o.d > Math.max(NEAR, (a.d + b.d) / 2 + 2.5)) return null;
    const o2 = L.find((q) => Math.abs(q.tx * a.tx + q.ty * a.ty) < 0.8 && q.ex * o.ex + q.ey * o.ey < -0.8); const z = (q) => ground(x + q.ex * (q.d + 0.1), y + q.ey * (q.d + 0.1)), line = (p, q) => { const u = Math.max(0, p.d), v = Math.max(0, q.d); return (z(p) * v + z(q) * u) / (u + v || 1); }, w = (q) => 1 / (Math.max(0, q.d) + 0.05) ** 4, u = w(a), v = w(o); return (line(a, b) * u + (o2 && o2.d < MOST ? line(o, o2) : z(o)) * v) / (u + v); // (straight from the one's edge to the other's, by how near the two roads lie)
  };
  const known = new Map(), node = (i, j) => { const k = i * 100003 + j; let v = known.get(k); if (v === undefined) { const e = road.clear(i, j, 1), inside = e <= 0; v = { in: inside, deep: e < -1.2, z: inside ? ground(i, j) : height(i, j), n: -1 }; if (!inside && v.z != null && road.clear(i, j, 2) < 1.5) v.z += Math.min(0.3, Math.max(0, ground(i, j) - v.z)); /* (the verge at the edge lies at the street's own height there: slivers of it stood out of the asphalt) */ known.set(k, v); } return v; };
  const v = (i, j, q) => { if (q.n < 0) { q.n = P.length / 3; P.push(i, q.z + PAVE.road(0) + 0.003, -j); N.push(...c); U.push(i, j); } return q.n; }, done = new Set(); let did = 0;
  for (const m of meets) for (let j = Math.floor(m.y - REACH); j < m.y + REACH; j++) { for (let i = Math.floor(m.x - REACH); i < m.x + REACH; i++) {
    const k = i * 100003 + j; if (done.has(k)) continue; done.add(k); const q = [node(i, j), node(i + 1, j), node(i + 1, j + 1), node(i, j + 1)]; if (q.some((p) => p.z == null)) continue;
    const o = P.length / 3; q.forEach((p, s) => { const x = i + (s === 1 || s === 2), y = j + (s > 1); P.push(x, p.z + PAVE.road(0) - UNDER, -y); N.push(...c); U.push(x, y); }); I.push(o, o + 1, o + 2, o, o + 2, o + 3); // (under all of it, the carriageways too: the ribbons of two roads on a slope leave hairlines between them, and one looks in under the edge of the squares below: the earth shone through)
    if (q.every((p) => p.deep)) continue; F.add(k);
    const n = [v(i, j, q[0]), v(i + 1, j, q[1]), v(i + 1, j + 1, q[2]), v(i, j + 1, q[3])]; I.push(n[0], n[1], n[2], n[0], n[2], n[3]); }
    if ((did += 32) > 200) { did = 0; yield; } }
  return out();
}
