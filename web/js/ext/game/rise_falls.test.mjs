// node rise_falls.test.mjs: 330 real falls (physics/doll.js in the engine), each left lying as it comes to rest, then the first 1.4 s of getting up: nobody goes a whole turn round
// (one went head first through the ground, 1 in 900) and no limb springs to its other side (a hand 50 cm in a picture, 1 in 100).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Jolt from "../../vendor/jolt/jolt-physics.js";
import { Quaternion, Vector3 } from "../../vendor/three/three.module.js";
import { charScale, character, configure, loadChar, loadChars, rig } from "./chars.js";
import { npcLayer } from "./pose.js";
import { createDoll } from "./physics/doll.js";
import { createEngine } from "./physics/engine.js";
import { loadRise, planRise, riseAt } from "./rise.js";
import { getupOf } from "./social/combat.js";

const at = (p) => new URL(`../../../assets/game/${p}`, import.meta.url), WHO = "univ_student", DT = 1 / 30, N = +(process.env.N || 330);
configure({ base: new URL("../../../", import.meta.url).href, fetch: async (u) => new Response(readFileSync(new URL(u))) }); await loadChars(); await loadRise(new Response(readFileSync(at("people/rise.bin.gz")))); await loadChar(WHO);
const wasm = at("jolt/jolt-physics.wasm"), E = createEngine(await Jolt({ locateFile: () => wasm.pathname, wasmBinary: readFileSync(wasm) })); E.fix(E.shape("floor", [{ box: [60, 0.5, 60] }]), [0, -0.5, 0]);
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1, c = character(WHO, { lod: 1 }), o = c.object, B = (n) => o.getObjectByName(n), ENDS = ["head", "hand_L", "hand_R", "foot_L", "foot_R", "shin_L", "shin_R"].map(B), worst = { cm: [0], turn: [0] };
c.layer = npcLayer(c, rig()); c.play("idle", 0); const s = c.layer.s, step = (living) => { Object.assign(c.layer.st, { living, dt: DT }); c.update(DT); o.updateMatrixWorld(true); };
for (let k = 0; k < N; k++) {
  o.position.set(0, 0, 0); o.rotation.y = rnd() * 3; c.doll = s.doll = null; s.getupW = 0; for (let i = 0; i < 60; i++) step(null);
  const doll = createDoll(E, o, [rnd() * 5, 1 + rnd(), rnd() * 5], [rnd() * 6, rnd() * 6, rnd() * 6], 0, k % 2 ? 0.9 : null); c.doll = (keep) => doll.apply(1, keep);
  while (!doll.still) { E.step(DT / 2); E.step(DT / 2); doll.step(DT); step({ knockdown: true, ragdollRoll: 0 }); }
  const { yaw, roll } = doll.lie(), [x, , z] = doll.hips; Object.assign(s, { fallW: 1, fallPitchDir: -1, fallRoll: roll, doll: () => doll.apply(1, () => {}) }); doll.drop(); o.position.set(x, 0, z); o.rotation.y = yaw; for (let i = 0; i < 5; i++) step({ knockdown: true, ragdollRoll: roll }); // (as physics/street.js fallen)
  const p = planRise({ x, y: -z, yaw, roll, id: k, hard: 0.5 + rnd() / 2, scale: charScale(WHO), ms: 2300 + 450 * (k % 5), ground: () => 0 }), hips = B("hips"); let q = hips.getWorldQuaternion(new Quaternion()), was = null, turned = 0; c.doll = null;
  for (let ms = p.ms; ms > p.ms * 0.62; ms -= DT * 1000) {
    const u = getupOf({ state: "getup", getupMs: p.ms, stateMs: ms }), to = riseAt(p, u), n = `fall ${k} ${p.name} roll ${roll.toFixed(2)} at ${Math.round(p.ms - ms)} ms`; o.position.set(to.x, 0, -to.y); o.rotation.y = p.yaw; step({ getupT: u, rise: p });
    const h = hips.getWorldQuaternion(new Quaternion()), now = ENDS.map((b) => b.getWorldPosition(new Vector3())); turned += q.angleTo(h); q = h; if (was) now.forEach((v, i) => { const cm = v.distanceTo(was[i]) * 100; if (cm > worst.cm[0]) worst.cm = [cm, `${ENDS[i].name} ${n}`]; }); was = now; if (turned > worst.turn[0]) worst.turn = [turned, n];
  }
}
// across a bike that lies at a kerb: (before: 12.8 cm in the ground and 35 in the air; what is left is a foot over the kerb edge for two pictures, and a step on to it) they push themselves clear of it and lie down flat there, not in the paving and not at the height the bike held them
const M = +(process.env.M || 150), kerb = (x) => (x > 0.35 ? 0.15 : 0), bad = { in: [0], air: [0], cm: [0] }, R = { hips: 0.09, head: 0.1, shin_L: 0.045, shin_R: 0.045, foot_L: 0.05, foot_R: 0.05, hand_L: 0.03, hand_R: 0.03 }, spot = Object.keys(R).map((n) => [n, B(n)]); let slid = 0, off = 0; bad.thing = [0]; bad.limb = [0]; const sunk = new Set(); const inBox = (v, r) => Math.min(0.45 + r - Math.abs(v.x), 0.85 + r - Math.abs(v.z), 0.32 + r - v.y);
E.fix(E.shape("kerb", [{ box: [3, 0.075, 6] }]), [3.35, 0.075, 0]); E.fix(E.shape("lying bike", [{ box: [0.45, 0.16, 0.85] }]), [0, 0.16, 0]); const lies = [-0.6, -0.2, 0.2, 0.6].map((y) => [0, y, 0.45]);
for (let k = 0; k < M; k++) {
  o.position.set(rnd() * 0.5, 0.3, rnd() * 0.5); o.rotation.y = rnd() * 3; c.doll = s.doll = null; s.getupW = 0; for (let i = 0; i < 60; i++) step(null);
  const doll = createDoll(E, o, [rnd() * 1.5, 0.5, rnd() * 1.5], [rnd() * 3, 0, rnd() * 3], 0.15, 0.9); c.doll = (keep) => doll.apply(1, keep); while (!doll.still) { E.step(DT / 2); E.step(DT / 2); doll.step(DT); step({ knockdown: true, ragdollRoll: 0 }); }
  const { yaw, roll } = doll.lie(), [x, , z] = doll.hips; Object.assign(s, { fallW: 1, fallPitchDir: -1, fallRoll: roll, doll: () => doll.apply(1, () => {}) }); let across = doll.over(kerb); doll.drop(); o.position.set(x, kerb(x), z); o.rotation.y = yaw; for (let i = 0; i < 5; i++) step({ knockdown: true, ragdollRoll: roll });
  const p = planRise({ x, y: -z, yaw, roll, id: k, hard: 0.6, scale: charScale(WHO), ms: 2300 + 450 * (k % 5), ground: (X) => kerb(X), lies, across }); c.doll = null; if (!p.across) across = null; if (!p.out && !across) continue; if (across) off++; else slid++; let was = null, in0 = null;
  for (let ms = p.ms; ms > 0; ms -= DT * 1000) {
    const u = getupOf({ state: "getup", getupMs: p.ms, stateMs: ms }), to = riseAt(p, u), n = `across ${k} ${p.name} roll ${roll.toFixed(2)} ${across ? `off it, ${across.length} feet down` : `out ${p.out[2].toFixed(2)}`} at ${Math.round(p.ms - ms)} of ${p.ms} ms`; o.position.set(to.x, kerb(to.x), -to.y); o.rotation.y = p.yaw; step({ getupT: u, rise: p });
    const P = spot.map(([, b]) => b.getWorldPosition(new Vector3())), H = P.map((v, i) => v.y - R[spot[i][0]] - Math.min(...[-0.06, 0, 0.06].map((d) => kerb(v.x + d)))), low = Math.min(...H), i = H.indexOf(low), air = Math.min(...P.map((v, j) => v.y - R[spot[j][0]] - Math.max(...(spot[j][0][0] === "f" ? [-0.12, 0, 0.12] /* (an ankle just short of the edge: the ball of that foot is on the kerb) */ : [-0.06, 0, 0.06]).map((d) => kerb(v.x + d)), across && Math.abs(v.x) < 0.5 && Math.abs(v.z) < 0.9 ? 0.32 : 0))); if (process.env.K === String(k)) console.log(n, "low", (low * 100).toFixed(0), spot[i][0], "air", (air * 100).toFixed(0), "x", P[i].x.toFixed(2), "hips", P[0].toArray().map((v) => v.toFixed(2)).join(" "));
    { const I = P.map((v, j) => inBox(v, R[spot[j][0]])); in0 ||= I; I.forEach((d, j) => { const cm = (d - Math.max(0, in0[j])) * 100; if (!across && !spot[j][0].startsWith("shin") && cm > 3) sunk.add(k); if (!across && !spot[j][0].startsWith("shin") && cm > bad.limb[0]) bad.limb = [cm, `${spot[j][0]} ${n}`]; if (across && cm > bad.thing[0]) bad.thing = [cm, `${spot[j][0]} ${n}`]; }); if (process.env.K === String(k)) console.log(I.map((d, j) => `${spot[j][0]} ${(d * 100).toFixed(0)}`).join(" ")); }
    if (u > (p.out ? p.out[2] * 0.7 : 0.45)) { /* (until then they are still coming down off it) */ if (-low * 100 > bad.in[0]) bad.in = [-low * 100, `${spot[i][0]} ${n}`]; if (air * 100 > bad.air[0]) bad.air = [air * 100, n]; } if (was) P.forEach((v, j) => { const cm = v.distanceTo(was[j]) * 100; if (cm > bad.cm[0]) bad.cm = [cm, `${spot[j][0]} ${n}`]; }); was = P;
  }
}
for (const [k, v] of Object.entries(bad)) console.log(`across a bike (${slid} of ${M} push themselves clear):`, { in: "cm in the ground", air: "cm above it, all of them", cm: "farthest cm in 1/30 s", thing: `cm deeper into it, of ${off} who lay over it`, limb: "cm a hand, a foot, the hips or the head deeper into it, of those who push themselves clear" }[k], v[0].toFixed(1), v[1]);
E.dispose(); console.log("farthest cm in 1/30 s", worst.cm[0].toFixed(1), worst.cm[1]); console.log("the hips turn, rad", worst.turn[0].toFixed(1), worst.turn[1]);
assert.ok(worst.cm[0] < 18, `a limb springs: ${worst.cm}`); assert.ok(worst.turn[0] < 4.5, `once round: ${worst.turn}`);

console.log(`through the bike, more than 3 cm: ${sunk.size} of ${slid}`); assert.ok(sunk.size < slid * 0.15 && bad.limb[0] < 16 /* (legs that lay on the bike sank through it: every second one; then, until a hand and a foot took the free side, 14 of 72, 20 cm deep) */, `through the bike: ${sunk.size} of ${slid}, worst ${bad.limb}`); assert.ok(slid > M / 3 && off > M / 4 && bad.thing[0] < 18 /* (who lay on it with no foot down draws a shin over its edge; drawn down through it they were 32 deep, all of them) */ && bad.in[0] < 14 /* (a kerb is 15 high: a foot led over its edge, three pictures) */ && bad.air[0] < 30 /* (the step on to that kerb, or down off the bike: a sixth of a second) */ && bad.cm[0] < 23 /* (a hand led to its first hold; which falls are in the sample decides: the clips' own pace came to 22 on these) */, `across a bike: ${JSON.stringify(bad)}`);
