// The guide posts of roads outside towns (QCVN 41:2024/BGTVT, articles 53 to 55; the post is the sign table's own CT: 12 × 12 cm, 70 cm high, a red head): along the outer side of
// bends, on banks of 2 m and more, along water. Never by a kerb (54.2), on a bridge (its rail stands there) or on an expressway (its fence). Pure: node-tested by guide_posts.test.mjs.
import { segGrid, widthOf } from "../../../core/space.js";

const STEP = 2, HALF = 10, OUT = 0.5, BEND = 250, FALL = 2, LEAST = 6; // m along the road; half the stretch a bend is measured over; the post from the asphalt's edge (55.1: 0.5 m at least); a bend's radius up to which it is one (the standard names no limit: ours); a bank's height; posts in a row (55.7.4)
const REACH = [2, 4, 6]; // m past the edge where the ground beside the road is looked at: down 2 m there is a bank no flatter than 1:3

/** Metres between two posts (55.7): by the bend's radius, else by the road's slope. */
export const spacing = (R, slope) => (R <= 30 ? 3 : R <= 100 ? 5 : R <= BEND ? 10 : slope >= 0.03 ? 5 : 10);

/** rows: the drawn streets, joined; only those with a soft shoulder (no kerb) of classes 0–3, but for the expressways among edges (core/roads.js, flag 512). top(x, y): the drawn surface's height; wet(x, y); bridge(x, y): m a deck lifts the road
 *  there; free(x, y): a post may stand there → [{x, y, yaw}], world/spots.js spots of code CT. */
export function guidePosts(rows, { top, wet, bridge = () => 0, free, edges = [] }) {
  const out = [], fast = segGrid(edges.filter((e) => e.flags & 512).map((e) => [0, ...e.pts]), () => 0.1);
  for (const r of rows) {
    if (!r.soft || r[0] > 3 || r.length < 5) continue; { const i = 1 + 2 * Math.floor((r.length - 3) / 4); if (fast.clear((r[i] + r[i + 2]) / 2, (r[i + 1] + r[i + 3]) / 2, 5) < 3) continue; }
    const cum = [0], hw = widthOf(r) / 2; for (let i = 1; i + 3 < r.length; i += 2) cum.push(cum.at(-1) + Math.hypot(r[i + 2] - r[i], r[i + 3] - r[i + 1])); const len = cum.at(-1); if (!(len > 20) || !(hw > 0)) continue;
    let k = 0; const at = (s) => { while (k + 2 < cum.length && cum[k + 1] < s) k++; while (k && cum[k] > s) k--; const i = 1 + 2 * k, L = cum[k + 1] - cum[k] || 1, dx = (r[i + 2] - r[i]) / L, dy = (r[i + 3] - r[i + 1]) / L, t = s - cum[k]; return [r[i] + dx * t, r[i + 1] + dy * t, dx, dy]; };
    const n = Math.floor(len / STEP), P = Array.from({ length: n + 1 }, (_, i) => at(i * STEP)), need = [new Float32Array(n + 1), new Float32Array(n + 1)], K = HALF / STEP; // (need: m to the next post on the left and on the right side, 0 none)
    for (let i = 0; i <= n; i++) {
      const a = P[Math.max(0, i - K)], b = P[Math.min(n, i + K)], [x, y, ux, uy] = P[i], c = a[3] * b[2] - a[2] * b[3], turn = Math.abs(Math.atan2(c, a[2] * b[2] + a[3] * b[3]));
      const R = i < K || i > n - K || turn < 1e-6 ? Infinity : (2 * HALF) / turn; // (c > 0: it turns right)
      if (R <= BEND) need[c > 0 ? 0 : 1][i] = spacing(R, 0);
      if (i % 5 || bridge(x, y) > 0.05) continue; const z = top(x, y), q = P[Math.min(n, i + 5)], slope = q === P[i] ? 0 : Math.abs(top(q[0], q[1]) - z) / Math.hypot(q[0] - x, q[1] - y);
      for (const s of [0, 1]) { const m = s ? -1 : 1, nx = -uy * m, ny = ux * m; if (REACH.some((o) => { const X = x + nx * (hw + o), Y = y + ny * (hw + o); return wet(X, Y) || z - top(X, Y) >= FALL; })) for (let j = Math.max(0, i - 2); j <= Math.min(n, i + 2); j++) need[s][j] ||= spacing(Infinity, slope); }
    }
    for (const s of [0, 1]) for (let i = 0; i <= n; i++) {
      if (!need[s][i]) continue; let e = i, gap = 0; for (let j = i; j <= n && gap <= 10 / STEP; j++) if (need[s][j]) { e = j; gap = 0; } else gap++;
      const wide = Math.max(...need[s].subarray(i, e + 1)), miss = ((LEAST - 1) * wide - (e - i) * STEP) / 2; let p = i * STEP - Math.max(0, miss), to = e * STEP + Math.max(0, miss); // (a short one goes on past its ends until it is six posts)
      if (p < 0) { to -= p; p = 0; } if (to > len) { p = Math.max(0, p - (to - len)); to = len; }
      const m = s ? -1 : 1, L = []; let last = wide; for (; p <= to + 0.01; p += last) { const [x, y, ux, uy] = at(Math.min(p, len)), X = x - uy * m * (hw + OUT), Y = y + ux * m * (hw + OUT); last = need[s][Math.min(n, Math.round(p / STEP))] || last; if (!(bridge(x, y) > 0.05) && free(X, Y)) L.push({ x: X, y: Y, yaw: Math.atan2(-ux, uy) }); }
      if (L.length >= LEAST) out.push(...L); i = Math.max(e, Math.ceil(to / STEP));
    }
  }
  return out.filter((q, i) => !out.slice(0, i).some((o) => Math.hypot(o.x - q.x, o.y - q.y) < 1)) /* (two streets that meet each had their own: one stays) */.map((q) => ({ kind: "sign", codes: [["CT", null]], code: "CT", road: 2, hasPost: true, bare: true, src: 0, ...q }));
}
