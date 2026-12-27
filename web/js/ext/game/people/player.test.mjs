// Every choice of the character dialog has its piece of the new body: node web/js/ext/game/people/player.test.mjs
import assert from "node:assert";
import { existsSync, readdirSync } from "node:fs";
import { CUTS } from "./cloth.js";
import { BUILDS, HAIR, TOPS } from "./faces.js";
import { STYLES } from "./hair.js";
import { files3 } from "./player.js";

const dir = new URL("../../../../assets/game/people/", import.meta.url), here = readdirSync(dir).some((f) => f.startsWith("pl-")), seen = new Set();
assert.equal(HAIR.length, 16); assert.equal(BUILDS.length, 3); for (const s of HAIR) assert(STYLES[s], s);
for (const s in TOPS) { assert.equal(TOPS[s].length, 7); for (const t of TOPS[s]) assert(CUTS[t] || t === "tee" || t === "aodai", t); }
for (let h = 0; h < 16; h++) for (let o = 0; o < 7; o++) for (let b = 0; b < 3; b++) for (const f of [...files3(h.toString(16) + o + "000" + b), ...files3(h.toString(16) + o + "000" + b, true)]) { assert(!/undefined/.test(f), f); seen.add(f); }
if (here) for (const f of seen) assert(existsSync(new URL(`${f}.gz`, dir)), `${f}.gz is missing: tools/people/street.py PORT player`);
console.log("player: ok,", seen.size, "pieces", here ? "all there" : "(files not on this machine)");
