// node web/js/ext/game/people/calm.test.mjs — hands of those who walk go their way without shaking: what is quicker than 7 Hz in a hand's path from the shoulder is under a millimetre (tools/people/motion.py calm()).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { loadMoves } from "./move.js";

const M = await loadMoves(new Response(readFileSync(new URL("../../../../assets/game/people/moves.bin.gz", import.meta.url)))), nj = M.joints.length, out = [];
for (const c of Object.values(M.clips).filter((c) => /^walk/.test(c.name))) for (const s of ["L", "R"]) {
  const q = (n, b) => { const o = (n * nj + M.joints.indexOf(`${b}_${s}`)) * 4; return new Quaternion(...Array.from(c.q.subarray(o, o + 4), (v) => v / 32767)).normalize(); }, N = c.n, p = Array.from({ length: N }, (_, n) => { const w = q(n, "clavicle"), at = new Vector3(s === "L" ? 0.17 : -0.17, 0, 0).applyQuaternion(w); for (const [b, l] of [["upperarm", 0.29], ["forearm", 0.24], ["hand", 0.09]]) at.add(new Vector3(0, -l, 0).applyQuaternion(w.multiply(q(n, b)))); return at.toArray(); });
  const off = new Float64Array(N); for (let k = 0; k < 3; k++) { const low = new Float64Array(N); for (let h = 0; h <= Math.floor((7 * N) / c.fps); h++) { let a = 0, b = 0; for (let n = 0; n < N; n++) { const t = (2 * Math.PI * h * n) / N; a += p[n][k] * Math.cos(t); b += p[n][k] * Math.sin(t); } for (let n = 0; n < N; n++) { const t = (2 * Math.PI * h * n) / N; low[n] += ((h ? 2 : 1) / N) * (a * Math.cos(t) + b * Math.sin(t)); } } for (let n = 0; n < N; n++) off[n] += (p[n][k] - low[n]) ** 2; }
  const most = Math.sqrt(Math.max(...off)) * 1000; out.push(`${c.name} ${s} ${most.toFixed(2)}`); if (!process.argv.includes("-v")) assert.ok(most < 1, `${c.name} ${s}: ${most.toFixed(2)} mm`);
}
console.log("calm: ok; mm off the smooth path: " + out.join(", "));
