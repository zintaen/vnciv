// node tools/people/girth.mjs — an arm raised to the side, forwards and straight up, a hip and a knee bent: volume of the whole skin and girths beside
// those of the same body with its arms hanging, plain skinning → with the corrective shapes. Fails if one leaves the limits.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { Vector3 } from "../../web/js/vendor/three/three.module.js";
import { BODY, loadBody, shape } from "../../web/js/ext/game/people/body.js";
import { loadMoves, Mover } from "../../web/js/ext/game/people/move.js";
import { pose } from "./poses.mjs";

const file = (n) => new Response(readFileSync(new URL(`../../web/assets/game/people/${n}`, import.meta.url))), D = await loadBody(BODY.map(file)), M = await loadMoves(file("moves.bin.gz")), I = D.bone, bad = [];
const T = Uint32Array.from(D.index, (i) => D.src[i] * 3), volume = (X) => { let v = 0; for (let t = 0; t < T.length; t += 3) { const [a, b, c] = [T[t], T[t + 1], T[t + 2]]; v += X[a] * (X[b + 1] * X[c + 2] - X[b + 2] * X[c + 1]) + X[a + 1] * (X[b + 2] * X[c] - X[b] * X[c + 2]) + X[a + 2] * (X[b] * X[c + 1] - X[b + 1] * X[c]); } return v / 6; };
/** Tape (m) round the skin where it crosses the plane through p across n, among the triangles all of whose points `on` takes. */
function tape(X, p, n, on) {
  const u = (Math.abs(n.x) < 0.7 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)).cross(n).normalize(), w = new Vector3().crossVectors(n, u), P = [], d = (i) => (X[i] - p.x) * n.x + (X[i + 1] - p.y) * n.y + (X[i + 2] - p.z) * n.z;
  for (let t = 0; t < T.length; t += 3) { const v = [T[t], T[t + 1], T[t + 2]]; if (!v.every((i) => on(i / 3))) continue; for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3], x = d(a), y = d(b); if (x * y < 0) { const f = x / (x - y), q = [0, 1, 2].map((c) => X[a + c] + (X[b + c] - X[a + c]) * f); P.push([q[0] * u.x + q[1] * u.y + q[2] * u.z, q[0] * w.x + q[1] * w.y + q[2] * w.z]); } } }
  let s = 0; for (let k = 0; k < 180; k++) { const c = Math.cos(k * Math.PI / 90), z = Math.sin(k * Math.PI / 90); s += Math.max(...P.map((q) => q[0] * c + q[1] * z)); } return (s * Math.PI) / 90;
}
for (const [who, spec] of [["nam trung bình", { sex: "m", height: 169 }], ["nữ trung bình", { sex: "f", height: 156 }], ["nam mập", { sex: "m", height: 169, build: 0.8 }]]) {
  const B = shape(D, spec), m = new Mover(D, M, B), top = (i) => D.bones[D.ji[i * 4]][0], arm = (i) => /_L$/.test(top(i)) && /upperarm|elbow|shoulder/.test(top(i)), leg = (i) => /_L$/.test(top(i)) && /thigh|knee|hip/.test(top(i));
  const look = (p, on) => { pose(m, p); const X = m.skin(B.V, D.ji, D.jw, null, undefined, on ? [D.fix, D.fixj, D.fixb] : null), along = (a, b, t, sel) => { const o = m.P[I[a]], e = m.P[I[b]].clone().sub(o); return tape(X, o.clone().addScaledVector(e, t), e.normalize(), sel); }; return { "cả người": volume(X), "gốc tay": along("upperarm_L", "forearm_L", 0.3, arm), "bắp tay": along("upperarm_L", "forearm_L", 0.6, arm), đùi: along("thigh_L", "shin_L", 0.45, leg) }; };
  const rest = look({}, true); for (const [n, p] of [["tay ngang", { arm: [1, 0, 0] }], ["tay trước", { arm: [0.1, 0, 1] }], ["tay thẳng lên", { arm: [0.12, 1, 0] }], ["gập khuỷu", { forearm: [-125, 0, 0] }], ["gập háng, gối", { thigh: [-95, 0, 0], shin: [110, 0, 0] }]]) {
    const a = look(p, false), b = look(p, true); console.log(who.padEnd(15), n.padEnd(14), Object.keys(rest).map((k) => `${k} ${(100 * a[k] / rest[k]).toFixed(0)} → ${(100 * b[k] / rest[k]).toFixed(0)} %`).join("  ")); if (Math.abs(b["cả người"] / rest["cả người"] - 1) > 0.04) bad.push(`${who} ${n}`);
  }
}
assert.equal(bad.length, 0, bad.join(", "));
