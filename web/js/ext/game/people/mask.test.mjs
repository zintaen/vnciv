// node mask.test.mjs — every person of the street has a mask's place, and one draw holds them all. (That it clears each skin is measured where it is made, tools/people/mask.mjs.)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Matrix4, Object3D } from "../../../vendor/three/three.module.js";
import { maskFor, RIDERS } from "../drive/riders.js";
import { STREET } from "./faces.js";
import { unbox } from "./keep.js";
import { Masks } from "./mask.js";

const A = new URL("../../../../assets/game/people/", import.meta.url), read = (n) => readFileSync(new URL(n, A)), data = JSON.parse(read("mask.json"));
const fits = new Map(Object.entries((await unbox(new Response(read("street-far0.gz"))))[0].fits)), all = new Object3D(), M = new Masks(data, fits, all), I = new Matrix4();
for (const s of STREET) { const d = data.who[s.id]; assert(d, s.id); assert(d.slice(0, 3).every((x) => x > 0.75 && x < 1.25), `${s.id}: ${d}`); }
M.begin(); for (const [c] of RIDERS) M.far(I, I, c, ["#ffffff", 1], 1); M.end(); assert.equal(M.mesh.count, RIDERS.length); assert.equal(all.children.length, 1); assert(M.mesh.instanceMatrix.array.every(Number.isFinite));
M.begin(); for (let i = 0; i < 200; i++) M.far(I, I, "woman", ["#ffffff", 0], 1); M.end(); assert.equal(M.mesh.count, 48); M.begin(); M.end(); assert(!M.mesh.visible);
let n = 0; for (let i = 0; i < 2000; i++) n += !!maskFor(i); assert(Math.abs(n / 2000 - 0.45) < 0.04); console.log(`mask ok: ${n / 20} % of riders`);
