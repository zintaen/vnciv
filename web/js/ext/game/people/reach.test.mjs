// node reach.test.mjs: a hand behind the back: how high it gets by body (a slim, a middle, a stout one of the same height), within the limits, never in the body by more than flesh gives, no jump on the way; one to the mouth and one far off to the side.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Vector3 } from "../../../vendor/three/three.module.js";
import { BODY, loadBody, shape } from "./body.js";
import { loadMoves, Mover } from "./move.js";
import { behind, reach, trunk } from "./reach.js";
const at = (f) => new URL(`../../../../assets/game/people/${f}`, import.meta.url), R = (f) => new Response(readFileSync(at(f))); if (!existsSync(at("body.0.gz"))) { console.log("reach: no bodies here"); process.exit(0); }
const D = await loadBody(BODY.map(R)), M = await loadMoves(R("moves.bin.gz")), top = [];
for (const [sex, build, age] of [["m", -0.8, 40], ["m", 0.2, 40], ["m", 1.6, 40]]) {
  const B = shape(D, { sex, build, age, height: 168, wear: [] }), m = new Mover(D, M, B), g = trunk(m), hip = B.J.hips, N = B.J.neck.y - hip.y; const go = behind(m, "R", g); let was = null, best = -9, jump = 0, deep = 0, n = 0, ms = performance.now(), where = "";
  for (let i = 0; i <= 180; i++) { const u = i / 180, r = go(u); n++; if (was) { const j = was.distanceTo(r.at); if (j > jump) { jump = j; where = u.toFixed(2); } } was = r.at; deep = Math.max(deep, r.deep); if (u >= 0.5) best = Math.max(best, r.at.y); }
  ms = (performance.now() - ms) / n; console.log(sex, "build", build, `the palm gets ${(best * 100).toFixed(1)} cm over the hips' joint, ${((100 * best) / N).toFixed(0)} % of the way to the neck; pressed in ${(deep * 1000).toFixed(0)} mm; largest step ${(jump * 100).toFixed(1)} cm at ${where}; ${ms.toFixed(1)} ms`); top.push(best); assert(jump < 0.06 && deep < 0.03);
  const mouth = reach(m, "R", new Vector3(-0.03, B.J.head.y - hip.y, B.J.head.z - hip.z + 0.14), g); assert(mouth.miss < 0.02, `mouth ${mouth.miss}`); const far = reach(m, "R", new Vector3(-1.2, 0.5, 0), g); assert(far.miss > 0.2 && far.at.x < -0.6, "far off: the hand stays short, stretched towards it");
}
assert(top[0] > top[2] + 0.03, "a stout man's hand gets as high behind his back as a slim one's"); console.log("reach ok");
