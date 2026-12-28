// node web/js/ext/game/people/panels.test.mjs — the ao dai's panels while she stands, walks, runs and stops: threads hold, no point in a leg or under the ground, what a picture costs.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { Vector3 } from "../../../vendor/three/three.module.js";
import { geometries, BODY, loadBody, shape } from "./body.js";
import { settle } from "./cloth.js";
import { loadMoves, Mover } from "./move.js";
import { Panels } from "./panels.js";

const file = (n) => new Response(readFileSync(new URL(`../../../../assets/game/people/${n}`, import.meta.url))), D = await loadBody(BODY.map(file)), M = await loadMoves(file("moves.bin.gz"));
for (const spec of [{ sex: "f", height: 157 }, { sex: "f", age: 50, height: 154, build: 1 }]) {
  const B = shape(D, { ...spec, wear: ["trousers", "aodai"] }), m = new Mover(D, M, B), g = geometries(D, B); settle(D, B, m, g); m.update(0, 0); const H = new Panels(D, B, m, g.wear[1][1], g.wear[0][1]), o = { stretch: 0, leg: 0, low: 9 }; let ms = 0, n = 0;
  let now = 0; for (const [v, s] of [[0, 1], [1.2, 3], [3.4, 3], [0, 2]]) for (let i = 0; i < s * 60; i++) {
    now += Math.max(-0.1, Math.min(0.1, v - now)); m.update(1 / 60, now); const t = performance.now(); H.step(1 / 60); ms += performance.now() - t; n++;
    for (let e = 0; e < H.L.length; e += 4) if (H.L[e + 3] === 1) { const a = H.L[e] * 3, b = H.L[e + 1] * 3; o.stretch = Math.max(o.stretch, Math.hypot(H.X[a] - H.X[b], H.X[a + 1] - H.X[b + 1], H.X[a + 2] - H.X[b + 2]) / H.L[e + 2] - 1); }
    for (const { a, b, r } of H.R) { const p = m.P[a], d = m.P[b].clone().sub(p), l = d.length(); d.divideScalar(l); for (let i = 0; i < H.X.length; i += 3) { if (!H.inv[i / 3]) continue; const x = H.X[i] - p.x, y = H.X[i + 1] - p.y, z = H.X[i + 2] - p.z, t = x * d.x + y * d.y + z * d.z; if (t < 0.02 || t > l) continue; const a1 = x - d.x * t, b1 = y - d.y * t, e1 = z - d.z * t, rad = H.round(r, d.toArray(), new Vector3(1, 0, 0).applyQuaternion(H.pose().turn).toArray(), a1, b1, e1, (t / l) * 8); if ((rad - Math.hypot(a1, b1, e1)) * 1000 > o.leg) o.where = `at ${n}: row ${Math.floor(((i / 3) % 380) / 19)} col ${(i / 3) % 19} ${i / 3 < 380 ? "front" : "back"} ${D.bones[a][0]} ${(t / l).toFixed(2)}`; o.leg = Math.max(o.leg, (rad - Math.hypot(a1, b1, e1)) * 1000); } }
    for (let i = 1; i < H.X.length; i += 3) o.low = Math.min(o.low, H.X[i]);
  }
  // sprinting and flying (upright, carried along) the back panel streams out behind; stopped, it sinks back within two seconds
  const hem = () => { let z = 0; for (let k = 0; k < 19; k++) z += (H.X[(19 * 20 * 2 - 1 - k) * 3 + 2] - m.P[D.bone.hips].z) / 19; return -z; }, inLeg = () => { let w = 0; for (const { a, b, r } of H.R) { const p = m.P[a], d = m.P[b].clone().sub(p), l = d.length(); d.divideScalar(l); for (let i = 0; i < H.X.length; i += 3) { if (!H.inv[i / 3]) continue; const x = H.X[i] - p.x, y = H.X[i + 1] - p.y, z = H.X[i + 2] - p.z, t = x * d.x + y * d.y + z * d.z; if (t < 0.02 || t > l) continue; const a1 = x - d.x * t, b1 = y - d.y * t, e1 = z - d.z * t; w = Math.max(w, H.round(r, d.toArray(), new Vector3(1, 0, 0).applyQuaternion(H.pose().turn).toArray(), a1, b1, e1, (t / l) * 8) - Math.hypot(a1, b1, e1)); } } for (let e = 0; e < H.L.length; e += 4) if (H.L[e + 3] === 1) { const a = H.L[e] * 3, b = H.L[e + 1] * 3; long = Math.max(long, Math.hypot(H.X[a] - H.X[b], H.X[a + 1] - H.X[b + 1], H.X[a + 2] - H.X[b + 2]) / H.L[e + 2] - 1); } return w * 1000; }; let long = 0;
  const go = (run, fly, s) => { let far = 0, leg = 0, k = 0; for (let i = 0; i < s * 60; i++) { now += Math.max(-0.12, Math.min(0.12, run - now)); air += Math.max(-0.4, Math.min(0.4, fly - air)); m.pos.z += air / 60; m.update(1 / 60, now); H.step(1 / 60); leg = Math.max(leg, inLeg()); if (i >= (s - 0.5) * 60) { far += hem(); k++; } } return [far / k, leg]; }; let air = 0;
  const calm = go(0, 0, 2), sprint = go(7, 0, 4), rest1 = go(0, 0, 3), fast = go(0, 28, 3), rest2 = go(0, 0, 4); console.log(`hem behind the hips (cm) / in a leg (mm): ${[calm, sprint, rest1, fast, rest2].map(([a, b]) => `${(a * 100).toFixed(0)}/${b.toFixed(1)}`).join(" ")} (standing, sprint, stopped, flight, stopped), stretch ${(long * 100).toFixed(0)} %`);
  assert.ok(Math.max(...[sprint, rest1, fast, rest2].map((x) => x[1])) < 0.5 && long < 0.75 && sprint[0] > calm[0] + 0.2 && fast[0] > calm[0] + 0.3 && Math.abs(rest1[0] - calm[0]) < 0.06 && Math.abs(rest2[0] - calm[0]) < 0.06);
  // standing: how far (cm) the back stands off the skin down the middle: small of the back, seat, half-way down the thigh, knee, calf
  const S = B.H / 1.6, J = B.J, U = g.wear[1][1], A = U.attributes, Y = m.skin(B.V, D.ji, D.jw, null, undefined, [D.fix, D.fixj, D.fixb]), T = m.skin(A.position.array, A.skinIndex.array, A.skinWeight.array, null, undefined, U.userData.fix), I = H.geo.index.array, back = (Z, I, y) => { let z = 1e9; for (let t = 0; t < I.length; t++) { const a = I[t] * 3, b = I[t % 3 === 2 ? t - 2 : t + 1] * 3, c = Z[a + 1] - y, d = Z[b + 1] - y; if (c * d > 0 || c === d) continue; const f = c / (c - d), x = Z[a] + (Z[b] - Z[a]) * f - m.pos.x; if (Math.abs(x) < 0.07 * S) z = Math.min(z, Z[a + 2] + (Z[b + 2] - Z[a + 2]) * f); } return z; };
  const off = [J.spine.y, J.thigh_L.y - 0.02 * S, (J.thigh_L.y + J.shin_L.y) / 2, J.shin_L.y, J.shin_L.y - 0.12 * S].map((y) => 100 * (back(Y, D.index.map((v) => D.src[v]), y) - Math.min(back(H.X, I.subarray(I.length / 2), y), back(T, U.index.array, y))));
  console.log(`off the back ${off.map((x) => x.toFixed(1)).join(" ")} cm`); off.forEach((x, k) => assert.ok(x > 0 && x < [2.5, 4.5, 11, 14, 11][k], `height ${k}: ${x}`));
  console.log(`stretch ${(o.stretch * 100).toFixed(1)} %, ${o.leg.toFixed(1)} mm in a leg (${o.where}), lowest ${(o.low * 100).toFixed(1)} cm, ${(ms / n).toFixed(2)} ms a picture`); assert.ok(o.stretch < 0.29 && o.leg < 0.5 && o.low >= 0, JSON.stringify(o));
}
console.log("panels ok");
