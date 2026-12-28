// node web/js/ext/game/measured/veil.test.mjs: the sky a place sees, and the light of a lamp.
import assert from "node:assert/strict";
import { Vector3 } from "../../../vendor/three/three.module.js";
import { Veil } from "./veil.js";
const v = new Veil([10, 20], [10, 80], 5); // (a street to the north; its left is west)
for (let y = 30; y < 50; y += 0.3) for (let x = 4; x < 8; x += 0.3) v.put(x, y, 8.2); // a canopy on its left side, 3.2 m up
for (let y = 15; y < 90; y += 0.3) for (let h = 5; h < 22; h += 0.3) for (const x of [4, 3.5, 3]) v.put(x, y, h); // the wall behind it
for (const _ of v.sky()); for (const _ of v.glow([[10, 40, 3, 2, [1, 0.5, 0]]]));
const at = (x, y, h, up = 0) => { const p = new Vector3(x, h, -y).applyMatrix4(v.matrix()), n = [p.x * v.nx, p.y * v.ny, p.z * 2 * v.nz].map(Math.floor); return [...v.data.slice(((n[2] + up * v.nz) * v.ny + n[1]) * v.nx * 4 + n[0] * 4, ((n[2] + up * v.nz) * v.ny + n[1]) * v.nx * 4 + n[0] * 4 + 4)]; };
const open = at(20, 70, 5.3), under = at(5, 40, 5.3), wall = at(4.8, 70, 7);
assert(open[0] > 200, `open ground sees the sky ${open}`); assert(under[0] < 0.4 * open[0], `under the canopy ${under}`);
assert(wall[2] > 200 && wall[1] < 40, `the wall sees it on the street's side (its right) only ${wall}`);
const near = at(10, 41, 7.5, 1), far = at(10, 60, 7.5, 1); assert(near[0] > 60 && near[0] > near[1] && far[0] === 0, `a lamp ${near} ${far}`);
console.log("ok veil", { open, under, wall, near });
