// Vehicles that are struck into one another, measured on what is drawn (meshcross.js) from the blow until they lie, are lifted
// or go back: does anything of one go through the other? import("./dev/stack3d.js").then((m) => m.stack())
import { cross, depthOf, trianglesOf } from "./meshcross.js";
const G = () => window.__game, wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** What is done: [name, kinds, the second's place beside the first [forward, left, turn], the blow on each [toward: rad from its heading, m/s]]. */
export const CASES = [
  ["side by side, one pushed onto the other", ["scooter", "scooter"], [0, 0.95, 0], [[1.57, 2.6], null]],
  ["both the same way", ["scooter", "underbone"], [0.3, 0.95, 0.15], [[1.57, 3], [1.57, 1.2]]],
  ["across", ["underbone", "scooter"], [0.2, 1.7, 1.57], [[1.57, 3.5], null]],
  ["into one another's side", ["scooter", "scooter"], [0.1, 1.2, 3.14], [[1.57, 3], [1.57, 3]]],
  ["one that lies is met by another", ["scooter", "scooter"], [0, 2.4, 0.4], [[1.57, 5.5], [1.57, 2.2]]],
  ["a bicycle and a scooter", ["bicycle", "scooter"], [0.2, 0.9, 0.1], [[1.57, 2.6], [-1.57, 2]]],
];
/** → [{name, worst: {span, depth, t, at}, frames: with a crossing over `tol` m, end: [x, y, z, how upright] of each}]. shot(i, name, t): to take a picture. */
export async function stack({ secs = 6, every = 3, tol = 0.03, only = null, shot = null } = {}) {
  const g = G(), L = g.live, W = g.world, V = W.camera.position.constructor, out = []; let ts = performance.now() / 1000, wall = Date.now(); const now = Date.now; Date.now = () => wall; g.r?.setAnimationLoop?.(null);
  const run = async (n, each) => { for (let i = 0; i < n; i++) { wall += 1000 / 30; g.update(1 / 30, (ts += 1 / 30)); await each?.(i); if (i % 5 === 0) await wait(5); } };
  try {
    let at = null; for (let r = 0; r < 40 && !at; r += 2) for (let k = 0; k < 16 && !at; k++) { const x = g.px + Math.cos(k * 0.393) * r, y = g.py + Math.sin(k * 0.393) * r; if (!W.solidStill(x, y, 5) && !L.parked.some((p) => Math.hypot(p.x - x, p.y - y) < 7) && W.water(x, y) == null) at = [x, y]; } if (!at) return "no free ground";
    g.px = at[0] - 5; g.py = at[1]; await run(60);
    for (const [k, [name, kinds, [f, l, t], blows]] of CASES.entries()) { if (only && !only.includes(k)) continue;
      const h = 0.4, P = kinds.map((kind, i) => ({ id: `stack-${k}-${i}`, kind, x: at[0] + (i ? Math.cos(h) * f - Math.sin(h) * l : 0), y: at[1] + (i ? Math.sin(h) * f + Math.cos(h) * l : 0), h: h + (i ? t : 0), rideable: true })); L.parked.push(...P); await run(45);
      for (let i = 0; i < 60 && P.some((p) => !L.drawn(p)); i++) { await run(2); await wait(50); } if (P.some((p) => !L.drawn(p))) { out.push({ name, none: "not drawn" }); continue; }
      const T0 = P.map((p) => trianglesOf(L.drawn(p), V)), before = cross(...T0).n, ev = [];
      P.forEach((p, i) => { const b = blows[i]; if (!b) return; const q = L.struckBy(p.x, p.y, 1).find((e) => e.id === p.id), a = p.h + b[0], n = [Math.cos(a), Math.sin(a)]; q?.hit(150 * b[1] ** 2, n, [p.x - n[0] * 0.3, p.y - n[1] * 0.3], ev); }); g.hooks?.("blown", ev);
      const R = { name, before, worst: { span: 0, depth: 0 }, frames: 0, seen: 0, way: [] };
      await run(secs * 30, async (i) => { if (i % every) return; const D = P.map((p) => L.drawn(p)); if (D.some((d) => !d)) return; R.seen++; const T = D.map((d) => trianglesOf(d, V)), c = cross(...T), d = c.span > tol ? depthOf(...T) : 0; if (d > tol) R.frames++; if (d > R.worst.depth) R.worst = { span: +c.span.toFixed(2), depth: +d.toFixed(3), t: +(i / 30).toFixed(2), at: c.at.map((v) => +v.toFixed(2)) }; R.way.push(+d.toFixed(2)); if (shot && i % 15 === 0) await shot(k, name, i, at); });
      R.end = P.map((p) => { const o = L.drawn(p); if (!o) return null; const u = new V(0, 1, 0).applyQuaternion(o.quaternion); return [o.position.x - at[0], o.position.y - W.surface(o.position.x, -o.position.z), -o.position.z - at[1], u.y].map((v) => +v.toFixed(2)); }); R.phys = P.map((p) => [!!p.pose, !!p.loose, +(p.fall || 0).toFixed(2)]);
      out.push(R); for (const p of P) { const i = L.parked.indexOf(p); if (i >= 0) L.parked.splice(i, 1); } await run(30);
    }
  } finally { Date.now = now; }
  return out;
}
