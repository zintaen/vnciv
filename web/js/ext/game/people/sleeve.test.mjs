// node sleeve.test.mjs: no arm shows through its sleeve, whatever the build and however the arm is held (hanging, bent, up, out, behind the back).
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { BODY, loadBody } from "./body.js";
import { make } from "./figure.js";
import { loadMoves } from "./move.js";
import { reach, trunk } from "./reach.js";
import { Vector3 } from "../../../vendor/three/three.module.js";
const A = new URL("../../../../assets/game/people/", import.meta.url), file = (n) => new Response(readFileSync(new URL(n, A)));
const D = await loadBody(BODY.map(file)), W = await loadMoves(file("moves.bin.gz")), S = [[0, 0, 0, 0, 0, 12, 0, 12, 0, 0, 0], [0, 0, 0, 0, 40, 0, -30, 80, 0, 0, 0], [0, 0, 8, 0, 70, 20, -20, 130, 0, 0, 0], [0, 0, 8, 0, 20, 90, 0, 10, 0, 0, 0], [0, 0, 0, 5, -38, -5, -65, 50, -40, 0, 0], [0, 0, 10, 5, -40, -12, -78, 100, -50, 0, 0]], AT = [[0.3, -0.15, 0], [0.1, 0.2, 0.3], [0.08, 0.6, 0.2], [0.7, 0.45, 0], [0.1, 0.05, -0.2], [0.02, 0.3, -0.18]];
let bad = 0, all = 0, worst = [0]; const say = process.env.SAY;
for (const [sex, wear] of [["m", "tee"], ["f", "tee"], ["m", "shirt"], ["f", "shirt"]]) for (const build of (process.env.B || "-0.8,0,0.8,1.6").split(",").map(Number)) { if (process.env.WEAR && process.env.WEAR !== sex + wear) continue;
  const o = make(D, W, { id: "a", age: 40, sex, height: 168, hair: "crop", wear: ["trousers", wear], build }, {}), m = o.mover, g = trunk(m), part = (k, n) => o.parts.find((p) => p[0] === k && (!n || p[1] === n))[2], skin = part("skin"), cloth = part("wear", wear), pose = (x) => { const a = x.attributes; return m.skin(a.position.array, a.skinIndex.array, a.skinWeight.array, null, undefined, x.userData.fix); }, J = o.body.J, up = (x) => Math.abs(x) > Math.abs(J.upperarm_L.x) + 0.03;
  const R = skin.attributes.position.array, seen = [...new Set(skin.index.array)].filter((i) => J.upperarm_L.y - R[i * 3 + 1] < 0.6 * (J.upperarm_L.y - J.forearm_L.y) /* (above a short sleeve's hem) */ && up(R[i * 3]) && R[i * 3 + 1] > J.forearm_L.y), C0 = cloth.attributes.position.array, T = []; { const I = cloth.index.array, end = cloth.userData.faces || I.length; for (let t = 0; t < end; t += 3) if ([0, 1, 2].every((k) => up(C0[I[t + k] * 3]))) T.push([I[t], I[t + 1], I[t + 2]]); }
  const through = (P, C, s, of) => { const near = new Map(), E = (i) => [C[i * 3], C[i * 3 + 1], C[i * 3 + 2]]; for (const i of of) if (R[i * 3] * s > 0) near.set(i, [0.03, 0]);
    for (const [a, b, c] of T) { if (C0[a * 3] * s < 0) continue; const p = E(a), e = E(b).map((x, j) => x - p[j]), f = E(c).map((x, j) => x - p[j]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n); if (l < 1e-9) continue; const ee = e[0] ** 2 + e[1] ** 2 + e[2] ** 2, ff = f[0] ** 2 + f[1] ** 2 + f[2] ** 2, ef = e[0] * f[0] + e[1] * f[1] + e[2] * f[2], q = ee * ff - ef * ef;
      for (const [i, w] of near) { const x = P[i * 3] - p[0], y = P[i * 3 + 1] - p[1], z = P[i * 3 + 2] - p[2], h = (x * n[0] + y * n[1] + z * n[2]) / l; if (Math.abs(h) >= w[0]) continue; const p1 = x * e[0] + y * e[1] + z * e[2], p2 = x * f[0] + y * f[1] + z * f[2], u = (ff * p1 - ef * p2) / q, v = (ee * p2 - ef * p1) / q; if (u < 0 || v < 0 || u + v > 1) continue; w[0] = Math.abs(h); w[1] = h; } } return near; };
  const under = Object.fromEntries([["L", 1], ["R", -1]].map(([k, s]) => [k, [...through(R, C0, s, seen)].filter(([, w]) => w[1]).map(([i]) => i)])); // (what lies under the sleeve as it is cut; the bare arm below may well touch it from outside)
  for (let k = 0; k < S.length; k++) for (const side of ["R", "L"]) {
    const s = side === "L" ? 1 : -1; m.update(1 / 60, 0); reach(m, side, new Vector3(AT[k][0] * s, AT[k][1], AT[k][2]), g, S[k]); { const i = D.bone.spine; m.W[i].copy(m.W[D.parent[i]]).multiply(m.L[i]); m.chain(i); m.helpers(); }
    let out = 0; const near = through(pose(skin), pose(cloth), s, under[side]);
    for (const [i, w] of near) if (w[1] > 0.0005) { out = Math.max(out, w[1]); } all++; if (out > 0.0005) { bad++; if (say) console.log(sex, wear, build, "pose", k, side, (out * 1000).toFixed(1), "mm"); } if (out > worst[0]) worst = [out, sex, wear, build, k, side]; } }
console.log("arms through their sleeves in", bad, "of", all, "worst mm", (worst[0] * 1000).toFixed(1), worst.slice(1).join(" ")); assert(process.env.COUNT || bad === 0, "an arm shows through its sleeve");
