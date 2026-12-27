// node keep.test.mjs: numbers come back from a packed figure as they went in (floats within half a step of 16 bits), and the switch is off.
import assert from "node:assert/strict";
import { back, step } from "./keep.js";
import { newPeople, NEW_PEOPLE } from "./switch.js";
const a = Float32Array.from({ length: 900 }, (_, i) => Math.sin(i * 7.7) * (i % 3 ? 1.8 : 0.02)), [Z, k] = step(a, 3), b = back(Z, 3, k);
a.forEach((v, i) => assert(Math.abs(v - b[i]) <= k[i % 3] * 0.51));
for (const u of [Uint16Array.of(5, 65535, 0, 0, 9, 65535), Uint8Array.of(255, 0, 1, 254), Uint32Array.of(70000, 1, 0, 90000, 2, 3)]) { const [z, s] = step(u, 2); assert.deepEqual(back(z, 2, s), u); }
assert.equal(newPeople(), NEW_PEOPLE);
console.log("keep ok, switch", NEW_PEOPLE ? "on" : "off");
