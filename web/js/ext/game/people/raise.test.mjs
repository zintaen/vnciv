// node web/js/ext/game/people/raise.test.mjs [-v] [part of a body's name] — the arms go up sideways, forwards and back in steps of 30 degrees, and
// (ordinarily one body; ALL=1 for all of them, or a part of a name) the skin itself is measured: how evenly its roll is spread along the arm, how thick the arm's root stays, how far the skin is sheared.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { Vector3 } from "../../../vendor/three/three.module.js";
import { geometries, BODY, loadBody, shape } from "./body.js";
import { settle } from "./cloth.js";
import * as MV from "./move.js";
import { ALL, BODIES } from "./people.test.mjs";

// roll: degrees per 5 cm of arm on a person of 1.65 m (a child's arm is measured by its own size); girth: per cent of the root's at rest;
// shear and root: degrees, 95 of 100 triangles, on the free part of the upper arm and on its first third, where the skin of the armpit is really pulled.
export const LIMIT = { roll: 25, girth: 90, shear: 25, root: 65, cloth: 40, step: 3 }; // step: degrees that any bone of the shoulder and upper arm may turn while the arm is raised by one: more is a jump; // cloth: mm that an edge between two points of a garment may lengthen
export const WAYS = { "sang bên": [0, 30, 60, 90, 120, 150, 172], "ra trước": [0, 30, 60, 90, 120, 150, 172], "ra sau": [0, 30, 55] };
/** The figure stands with its arms so (the forearms go on straight). */
export const raise = (m, n, deg) => m.raise({ "sang bên": "side", "ra trước": "fore", "ra sau": "back" }[n], deg);
const T0 = new Vector3(), U = new Vector3(), V_ = new Vector3();
export function arm(D, m, B, deform = true) {
  const X = m.skin(B.V, D.ji, D.jw, null, undefined, deform && D.fix ? [D.fix, D.fixj, D.fixb] : null), I = D.bone, R = B.rig, o = { at: [] }, A = B.J.upperarm_L, E = B.J.forearm_L, H = B.J.hand_L, W = m.W, P = m.P;
  const seg = (Z, a, b, i) => { const x = b.clone().sub(a), l = x.length(); x.divideScalar(l); T0.fromArray(Z, i * 3).sub(a); const t = T0.dot(x); return [t / l, T0.addScaledVector(x, -t).clone(), x]; };
  // the skin's roll at a station: against the bone it lies on, whose own roll is all of it at the far end
  const mine = (o.mine ||= Array.from({ length: D.nb }, (_, i) => i).filter((i) => D.part[i] === 1)), roll = (a, b, a1, b1, bone, t) => { const q = W[bone].clone().multiply(R.rot[bone].clone().invert()); let s = 0, c = 0; for (const i of mine) { const [u, r] = seg(B.V, a, b, i); if (Math.abs(u - t) > 0.05 || r.length() > 0.13 * B.H) continue; const [, p, x] = seg(X, a1, b1, i); r.applyQuaternion(q); c += r.dot(p); s += U.crossVectors(r, p).dot(x); } return Math.atan2(s, c) * 57.3; };
  const u = I.upperarm_L, f = I.forearm_L, h = I.hand_L, La = A.distanceTo(E) * 100, Lf = E.distanceTo(H) * 100; for (const t of [0.2, 0.35, 0.5, 0.65, 0.85]) o.at.push([t * La, roll(A, E, P[u], P[f], u, t)]); for (const t of [0.15, 0.5, 0.85]) o.at.push([La + t * Lf, roll(E, H, P[f], P[h], f, t)]);
  o.roll = 0; for (let i = 1; i < o.at.length; i++) { const dd = o.at[i][1] - o.at[i - 1][1]; o.roll = Math.max(o.roll, (Math.abs(((dd + 540) % 360) - 180) / (o.at[i][0] - o.at[i - 1][0])) * 5); }
  // girth of the root: a tape a quarter down the arm, square to it; shear: how far lines along and round the arm have left the right angle
  const ax = P[f].clone().sub(P[u]).normalize(), pl = P[u].clone().addScaledVector(P[f].clone().sub(P[u]), 0.25), on = new Uint8Array(D.nb); for (const i of mine) on[i] = 1; const pts = [], e1 = (Math.abs(ax.x) < 0.7 ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1)).cross(ax).normalize(), e2 = new Vector3().crossVectors(ax, e1), dist = (i) => V_.fromArray(X, i * 3).sub(pl).dot(ax), sh = [];
  for (let t = 0; t < D.index.length; t += 3) { const v = [0, 1, 2].map((k) => D.src[D.index[t + k]]); if (!(on[v[0]] && on[v[1]] && on[v[2]])) continue;
    for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3], x = dist(a), y = dist(b); if (x * y < 0) { const g = new Vector3().fromArray(X, a * 3).lerp(V_.fromArray(X, b * 3), x / (x - y)); pts.push([g.dot(e1), g.dot(e2)]); } }
    const [s, r0, x0] = seg(B.V, A, E, v[0]); if (s < 0.1 || s > 0.9) continue; const p = v.map((i) => new Vector3().fromArray(B.V, i * 3)), z = v.map((i) => new Vector3().fromArray(X, i * 3)), n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])).normalize(), along = x0.clone().addScaledVector(n, -x0.dot(n)); if (along.length() < 0.5) continue; along.normalize(); const round = new Vector3().crossVectors(n, along), q = (w, a) => w.dot(a), d1 = p[1].clone().sub(p[0]), d2 = p[2].clone().sub(p[0]), a = q(d1, along), b = q(d1, round), c = q(d2, along), d = q(d2, round), det = a * d - b * c, f1 = z[1].clone().sub(z[0]), f2 = z[2].clone().sub(z[0]), Fa = f1.clone().multiplyScalar(d / det).addScaledVector(f2, -b / det), Fr = f1.clone().multiplyScalar(-c / det).addScaledVector(f2, a / det); sh.push([s, Math.abs(Math.asin(Math.max(-1, Math.min(1, Fa.dot(Fr) / (Fa.length() * Fr.length())))) * 57.3)]); }
  let g = 0; for (let k = 0; k < 90; k++) { const c = Math.cos(k * Math.PI / 45), s = Math.sin(k * Math.PI / 45); let q = -9; for (const [x, y] of pts) q = Math.max(q, x * c + y * s); g += q; } o.girth = (g * Math.PI) / 45; const most = (f) => { const z = sh.filter((x) => f(x[0])).map((x) => x[1]).sort((a, b) => a - b); return z[Math.floor(z.length * 0.95)]; }; o.shear = most((t) => t > 0.4); o.root = most((t) => t <= 0.4); o.roll *= B.H / 1.65; return o;
}

if (process.argv[1]?.endsWith("raise.test.mjs")) {
  const file = (n) => new Response(readFileSync(new URL(`../../../../assets/game/people/${n}`, import.meta.url))), D = await loadBody(BODY.map(file)), M = await MV.loadMoves(file("moves.bin.gz")), bad = [], verbose = process.argv.includes("-v"), only = process.argv.slice(2).find((a) => a !== "-v");
  for (const [n, s] of Object.entries(BODIES).filter(([n]) => (only ? n.includes(only) : ALL || n === "áo thun nam"))) {
    const B = shape(D, s), m = new MV.Mover(D, M, B); raise(m, "sang bên", 0); m.L.forEach((l) => l.identity()); const rest = arm(D, m, B).girth, g = geometries(D, B), wear = g.wear; settle(D, B, m, g);
    for (const [w, steps] of Object.entries(WAYS)) { const I = ["clavicle_L", "shoulder_L", "upperarm_twist_L", "upperarm_mid_L", "upperarm_L"].map((b) => D.bone[b]).filter((b) => b !== undefined); let was = null, most = [0]; for (let d = 0; d <= steps.at(-1); d++) { raise(m, w, d); const q = I.map((b) => m.W[b].clone()); if (was) q.forEach((x, k) => { const a = x.angleTo(was[k]) * 57.3; if (a > most[0]) most = [a, d, D.bones[I[k]][0]]; }); was = q; } if (verbose) console.log(n.padEnd(15), w, `fastest turn ${most[0].toFixed(2)} a degree, ${most[2]} at ${most[1]}`); if (most[0] > LIMIT.step) bad.push(`${n} ${w}: ${most[2]} jumps ${most[0].toFixed(1)} at ${most[1]}`); }
    for (const [w, steps] of Object.entries(WAYS)) for (const deg of steps) { raise(m, w, deg); const o = arm(D, m, B); o.girth = (o.girth / rest) * 100; const t = `${n} ${w} ${deg}`; if (verbose) console.log(t.padEnd(28), `roll/5cm ${o.roll.toFixed(1)}  girth ${o.girth.toFixed(0)}  shear ${o.shear.toFixed(0)}  root ${o.root.toFixed(0)}  stations ${o.at.map((x) => x[1].toFixed(0)).join(" ")}`); if (o.roll > LIMIT.roll) bad.push(`${t}: roll ${o.roll.toFixed(0)}`); for (const [g, G] of wear) { const A = G.attributes, X0 = A.position.array, X = m.skin(X0, A.skinIndex.array, A.skinWeight.array, null, undefined, G.userData.fix), I = G.index.array, len = (Z, a, b) => Math.hypot(Z[a] - Z[b], Z[a + 1] - Z[b + 1], Z[a + 2] - Z[b + 2]); let c = 0; for (let t = 0; t < I.length; t++) { const a = I[t] * 3, b = I[t % 3 === 2 ? t - 2 : t + 1] * 3; c = Math.max(c, (len(X, a, b) - len(X0, a, b)) * 1000); } if (c > LIMIT.cloth) bad.push(`${t}: ${g} ${c.toFixed(0)} mm`); }
      if (o.girth < LIMIT.girth) bad.push(`${t}: girth ${o.girth.toFixed(0)} %`); if (o.shear > LIMIT.shear) bad.push(`${t}: shear ${o.shear.toFixed(0)}`); if (o.root > LIMIT.root) bad.push(`${t}: root ${o.root.toFixed(0)}`); }
  }
  assert.equal(bad.length, 0, "\n" + bad.join("\n")); console.log("raise ok:", ALL ? "all bodies" : only || "one body (ALL=1: all of them)");
}
