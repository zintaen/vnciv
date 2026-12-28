// node tools/people/poses.mjs OUT — for skinfit.py: bodies in poses that bend shoulder, elbow, hip and knee far, as skin matrices of every bone.
import { readFileSync, writeFileSync } from "node:fs";
import { Euler, Matrix4, Quaternion, Vector3 } from "../../web/js/vendor/three/three.module.js";
import { BODY, loadBody, shape } from "../../web/js/ext/game/people/body.js";
import { armTurn, loadMoves, Mover } from "../../web/js/ext/game/people/move.js";

const file = (n) => new Response(readFileSync(new URL(`../../web/assets/game/people/${n}`, import.meta.url))), D = await loadBody(BODY.map(file)), M = await loadMoves(file("moves.bin.gz")), I = D.bone, G = Math.PI / 180;
/** Degrees about x, y, z of the left side's bones (mirrored on the right); arm: where it points (chest frame, outwards +x) and its roll beyond the natural one. */
export const POSES = [
  { arm: [0.7, -0.7, 0], forearm: [-45, 0, 0], thigh: [-40, 0, 0], shin: [45, 0, 0] }, { arm: [1, 0, 0], forearm: [-90, 0, 0], thigh: [-70, 0, 0], shin: [90, 0, 0] }, { arm: [0.77, 0.64, 0], forearm: [-125, 0, 0], thigh: [-100, 0, 0], shin: [130, 0, 0] },
  { arm: [0.12, 1, 0], thigh: [25, 0, 0], shin: [20, 0, 0] }, { arm: [0.1, -0.7, 0.7], thigh: [0, 0, 40] }, { arm: [0.1, 0, 1], forearm: [-60, 0, 0], thigh: [-90, 0, 40], shin: [110, 0, 0] }, { arm: [0.1, 0.7, 0.7], thigh: [-120, 0, 15], shin: [140, 0, 0] }, { arm: [0.3, 0.95, 0.05] },
  { arm: [0.15, -0.77, -0.64], forearm: [-20, 0, 0], thigh: [-20, 0, 70] }, { arm: [-0.55, -0.15, 0.82], forearm: [-100, 0, 0], thigh: [-30, 30, 0] }, { arm: [0.35, -0.87, 0.34, 50], forearm: [-90, 0, 0], thigh: [0, -30, 10] }, { arm: [0.6, 0.3, 0.73, -40], forearm: [-135, 0, 0], thigh: [-60, 0, 20], shin: [60, 0, 0] },
  { spine: [18, 0, 0], spine1: [14, 0, 0], spine2: [12, 0, 0], neck: [15, 0, 0], thigh: [-50, 0, 0], foot: [25, 0, 0] }, { spine: [-10, 0, 0], spine1: [-9, 0, 0], neck: [-25, 0, 0], foot: [-25, 0, 0] }, { spine: [0, 15, 10], spine1: [0, 12, 8], spine2: [0, 10, 0], hand: [0, 0, 40] }, {},
];
export function pose(m, p) {
  const L = m.L; for (const l of L) l.identity(); for (const [k, v] of Object.entries(p)) { if (k === "arm") for (const [s, x] of [["L", 1], ["R", -1]]) armTurn(new Vector3(v[0] * x, v[1], v[2]).normalize(), x, L[I[`upperarm_${s}`]]).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (v[3] || 0) * G * x)); else if (k in I) L[I[k]].setFromEuler(new Euler(v[0] * G, v[1] * G, v[2] * G, "ZXY")); else for (const [s, x] of [["L", 1], ["R", -1]]) L[I[`${k}_${s}`]].setFromEuler(new Euler(v[0] * G, v[1] * G * x, v[2] * G * x, "ZXY")); }
  m.W[0].identity(); m.P[0].set(0, 0, 0); m.P[I.hips].copy(m.B.J.hips); m.W[I.hips].copy(L[I.hips]); m.chain(I.hips); m.rhythm(); m.helpers();
}
if (process.argv[1]?.endsWith("poses.mjs") && process.argv[2]) {
  const one = new Vector3(1, 1, 1), out = [], specs = [{ sex: "m", height: 169 }, { sex: "f", height: 156 }, { sex: "m", height: 169, build: 0.8 }];
  for (const s of specs) { const B = shape(D, s), m = new Mover(D, M, B); out.push(new Float32Array(B.V)); for (const p of POSES) { pose(m, p); out.push(new Float32Array(D.bones.flatMap((_, i) => new Matrix4().compose(m.P[i], m.W[i], one).multiply(new Matrix4().compose(B.rig.pos[i], B.rig.rot[i], one).invert()).transpose().elements.slice(0, 12)))); out.push(new Float32Array(m.bends())); } }
  const J = shape(D, specs[0]).J; out.push(new Float32Array(["L", "R"].flatMap((q) => [...J[`upperarm_${q}`].toArray(), ...J[`forearm_${q}`].toArray()]))); // (where the arms of the first lie: the round of the shoulder)
  writeFileSync(process.argv[2], Buffer.concat(out.map((a) => Buffer.from(a.buffer)))); console.log(JSON.stringify({ bodies: specs.length, poses: POSES.length, bones: D.bones.map(([b]) => b), nb: D.nb }));
}
