// Dropped kerbs: at both ends of a crossing the kerb and the pavement come down to the carriageway, over the crossing's length and a flare each side, and rise again
// away from it over 1.5 m (QCVN 10:2024/BXD asks for a way down there, no steeper than 1:12 where there is room; TCXDVN 104:2007 gives no size). One height for what is drawn
// (ext/game/geom.js planMesh) and what stands on it (streetplan.js planLift). Pure: node-tested by kerbs.test.mjs.
import { crossHalf, KERB_M, PAVE } from "./space.js";
import { readPlan, T } from "./streetplan.js";

const FLARE = 0.9, DEEP = 1.5, LIP = 0.015; // m: the slope at each side of the level part; out from the kerb; what stays of the kerb
const TOP = 1 - LIP / 0.13; // (where the slope reaches the pavement)
const O = [0, 0, 0, 0, 0, 0];
/** Marks a dropped kerb at each end of each crossing {x, y, ux, uy (along the street), w} where a straight kerb and a pavement are; its squares are then drawn by the plan. → how many. */
export function addRamps(plan, zebras) {
  let n = 0; const at = (x, y) => { const t = plan.tiles.get(Math.floor(x / T) * 100003 + Math.floor(y / T)); if (!t || !t.segs.length) return null; readPlan(t, x, y, O); return O; };
  for (const z of zebras || []) for (const s of [1, -1]) {
    const flat = crossHalf(z) - 0.4, nx = -z.uy * s, ny = z.ux * s, edge = (a) => { // (m out from the crossing's middle to the kerb, a m along the street)
      const c = (o) => at(z.x + z.ux * a + nx * o, z.y + z.uy * a + ny * o)?.[0] ?? 99; let p = Math.max(0, z.w / 2 - 1.5); if (c(p) > 0) return NaN;
      for (let o = p + 0.25; o < z.w / 2 + 2; o += 0.25) if (c(o) > 0) { let q = o; for (let k = 0; k < 7; k++) { const m = (p + q) / 2; if (c(m) > 0) q = m; else p = m; } return (p + q) / 2; } else p = o; return NaN; };
    const e = edge(0), R = flat + FLARE; if (!(Math.abs(edge(R) - e) < 0.12 && Math.abs(edge(-R) - e) < 0.12)) continue;
    const x = z.x + nx * e, y = z.y + ny * e; let deep = 0; for (; deep < DEEP; deep += 0.25) { const q = at(x + nx * (deep + 0.25), y + ny * (deep + 0.25)); if (!q || q[1] > 0 || q[0] < deep) break; }
    if (deep < 0.75) continue; const r = { x, y, ux: z.ux, uy: z.uy, nx, ny, deep, flat }, B = R + 0.7; n++;
    for (let i = Math.floor((x - B) / T); i <= Math.floor((x + B) / T); i++) for (let j = Math.floor((y - B) / T); j <= Math.floor((y + B) / T); j++) { const t = plan.tiles.get(i * 100003 + j); if (t?.segs.length) { (t.ramps ||= []).push(r); t.shared = true; } }
  }
  return n;
}
/** The lift h of kerb or pavement at (x, y) where dropped kerbs are; road: the carriageway's there. */
export function dropped(ramps, x, y, h, road) {
  for (const r of ramps) { const px = x - r.x, py = y - r.y, a = Math.abs(px * r.ux + py * r.uy), d = px * r.nx + py * r.ny; if (a < r.flat + FLARE && d < r.deep && d > -0.4) h = Math.min(h, road + LIP + (PAVE.walk - road) * (Math.max(0, a - r.flat) / FLARE + Math.max(0, d) / r.deep)); }
  return h;
}
/** A triangle [[x, y, …more numbers] × 3] cut so that its corners' heights by dropped() make its whole surface: → convex pieces. */
export function cutAtRamps(ramps, tri) {
  let out = [tri];
  for (const r of ramps) {
    const F = r.flat, R = F + FLARE;
    const A = (p) => (p[0] - r.x) * r.ux + (p[1] - r.y) * r.uy, D = (p) => (p[0] - r.x) * r.nx + (p[1] - r.y) * r.ny, next = [];
    for (const P of out) {
      let In = P; for (const f of [(p) => R - A(p), (p) => R + A(p), (p) => r.deep - D(p), (p) => D(p) + 0.02]) { const [a, b] = split(In, f); if (b.length > 2) next.push(b); In = a; if (In.length < 3) break; } // (what lies beyond stays whole)
      if (In.length < 3) continue; let L = [In];
      for (const f of [(p) => A(p) - F, (p) => A(p) + F, (p) => TOP - (A(p) - F) / FLARE - D(p) / r.deep, (p) => TOP - (-A(p) - F) / FLARE - D(p) / r.deep, (p) => TOP - D(p) / r.deep, (p) => D(p) - KERB_M]) L = L.flatMap((q) => split(q, f).filter((s) => s.length > 2));
      next.push(...L);
    }
    out = next;
  }
  return out;
}
/** A convex polygon on both sides of f = 0: [where f > 0, where f < 0]. */
function split(P, f) {
  const a = [], b = []; for (let n = 0; n < P.length; n++) { const p = P[n], q = P[(n + 1) % P.length], d = f(p), e = f(q); if (d >= -1e-9) a.push(p); if (d <= 1e-9) b.push(p); if ((d > 1e-9 && e < -1e-9) || (d < -1e-9 && e > 1e-9)) { const t = d / (d - e), m = p.map((v, k) => v + (q[k] - v) * t); a.push(m); b.push(m); } }
  return [a.length > 2 ? a : [], b.length > 2 ? b : []];
}
