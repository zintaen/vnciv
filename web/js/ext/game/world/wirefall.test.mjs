// node web/js/ext/game/world/wirefall.test.mjs: wires come loose from a fallen pole, hang on at the other end, never stretch, and are up again as they were
import assert from "node:assert/strict";
import { fallingWires } from "./wirefall.js";
const A = [0, 9, 0], B = [30, 9, 0], C = [60, 9, 0], wires = [], sag = (f) => 9 - 0.6 * 4 * f * (1 - f);
const span = (P, Q, a, b) => { const at = wires.length; for (let k = 0; k < 4; k++) for (const f of [k / 4, (k + 1) / 4]) wires.push(P[0] + (Q[0] - P[0]) * f, sag(f), 0); return { at, a, b, A: P, B: Q, ga: 0, gb: 0 }; };
const spans = [span(A, B, 0, 1), span(B, C, 1, 2)], pos = { array: Float32Array.from(wires) }, W = fallingWires(wires, spans, pos);
let t = 0; const run = () => { for (const e = t + 2000; t < e; t += 16) W.step(t); }, P = (i) => [...pos.array.slice(i * 3, i * 3 + 3)].map((v) => +v.toFixed(2));
const long = (s) => { let L = 0; for (let k = 0; k < 4; k++) { const i = s.at / 3 + k * 2, a = P(i), b = P(i + 1); L += Math.hypot(a[0] - b[0], a[1] - b[1]); } return L; };
W.set(1, true); run(); assert.deepEqual(P(0), [0, 9, 0], "it hangs on at the pole that stands"); assert(P(7)[1] < 0.1 && P(7)[0] < 25 && P(8)[1] < 0.1, `its loose end lies: ${P(7)}`); assert.deepEqual(P(15), [60, 9, 0]);
for (const s of spans) assert(long(s) <= s.long + 0.05, "no longer than it was"); for (let i = 0; i < 16; i++) assert(P(i)[1] > 0);
W.set(0, true); run(); assert(P(0)[1] < 0.1, "both down: all of it lies");
W.set(0, false); W.set(1, false); run(); assert(wires.every((v, i) => Math.abs(v - pos.array[i]) < 1e-5), "up again");
console.log("wirefall: ok");
