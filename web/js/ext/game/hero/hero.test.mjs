// node web/js/ext/game/hero/hero.test.mjs: a blow's measure, the landing pose's hips, the cape's star, width and distance from the body.
import assert from "node:assert/strict";
import { power } from "./blow.js";
import { POSES, drop, inAir, createPose } from "./pose.js";
import { Object3D } from "../../../vendor/three/three.module.js";
import * as F from "./fly.js";
import { star } from "../../../core/flag.js";
import { passing, createCloth, WIDE, LONG } from "./cape.js";
import { raised } from "./fx.js";

{ const a = power("punch", 0), b = power("punch", 1), k = power("kick", 1); assert.ok(a.J < b.J && b.J < k.J && a.r < b.r); assert.ok(power("stamp", 0, 60).J > power("stamp", 0, 10).J); }
assert.ok(drop(POSES.land) > 0.25 && drop(POSES.land) < 0.5 && drop(POSES.hover) < 0.05);
{ // in the air, through every state and the changes between them: the ankles softly pointed (8 to 50 degrees), no joint of the figure turning more than 9 degrees from a picture to the next
  const env = { surface: () => 0, top: () => 0, solidAt: () => false }, b = F.flyer(0, 0, 60), o = new Object3D(), B = {}; for (const n of ["spine", "head", ...["upperarm", "forearm", "thigh", "shin", "foot"].flatMap((k) => [`${k}_L`, `${k}_R`])]) { B[n] = new Object3D(); B[n].name = n; o.add(B[n]); } const pose = createPose(o); let most = 0; const D = 180 / Math.PI;
  for (const inp of [{}, { f: 1 }, { f: 1, yaw: 1.5 }, { f: 1, boost: true }, { f: 1, boost: true, look: 1 }, { f: 1, boost: true, look: -1 }, {}, { up: 1 }, { up: -1 }, { up: 1, f: 1 }, { f: -1 }, { r: 1 }, { boost: true }, { boost: true, yaw: -2 }, {}]) for (let i = 0; i < 90; i++) {
    F.step(b, env, inp, 1 / 60); const P = inAir(b); for (const s of ["L", "R"]) { const a = P[`foot_${s}`][0] * D; assert.ok(a > 8 && a < 50, `the ankle ${a.toFixed(0)} degrees at ${JSON.stringify(inp)}`); }
    const was = Object.values(B).map((x) => x.quaternion.clone()), first = !pose.shown; for (const x of Object.values(B)) x.quaternion.identity(); pose.to(P, 0.14); pose.step(first ? 9 : 1 / 60); pose.apply(() => {}); if (!first) Object.values(B).forEach((x, k) => { most = Math.max(most, x.quaternion.angleTo(was[k]) * D); }); }
  assert.ok(most < 9, `a joint goes ${most.toFixed(1)} degrees in one picture`); }
{ const s = star(3); assert.ok(Math.abs(s[0][0]) < 1e-9 && Math.abs(s[0][1] + 0.6) < 1e-9, "one point straight up, a fifth of the width from the middle"); assert.ok(Math.abs(WIDE / LONG - 1.5) < 1e-9); }
{ // a bus passing east at 12 m/s takes the air along beside it, nothing before it, ten metres off or for one that stands; wet cloth streams less than dry
  const bus = (x, y, v = 12) => passing({ carBodies: (put) => put({ x, y, h: 0, v, L: 11, W: 2.5, z1: 3 }) }, 0, 0, 0), g = bus(0, 2.2); assert.ok(g[0] > 3 && g[0] < 12 && Math.abs(g[2]) < 1e-9, `beside it ${g[0].toFixed(1)} m/s`);
  for (const q of [bus(-12, 2.2), bus(0, 11), bus(0, 2.2, 0)]) assert.ok(Math.hypot(...q) < 0.1);
  const hang = (wet) => { const c = createCloth(), pins = Array.from({ length: c.C }, (_, i) => [(i / (c.C - 1) - 0.5) * 0.46, 1.45, -0.16]).flat(); c.hold(Array.from({ length: c.C }, (_, i) => i), pins); let y = 0; for (let i = 0; i < 180; i++) { c.step(1 / 60, { pins, air: [0, 0, -6], wet }); if (i >= 90) y += c.p[((c.R - 1) * c.C + 13) * 3 + 1] / 90; } return y; }, dry = hang(0), wet = hang(1); assert.ok(wet < dry - 0.05, `wet it hangs lower: ${wet.toFixed(2)} against ${dry.toFixed(2)}`);
}
{ // hanging, then 25 m/s from ahead: whole, wide, and clear of the body (a post of 0.13 m)
  const c = createCloth(), pins = Array.from({ length: c.C }, (_, i) => [(i / (c.C - 1) - 0.5) * 0.46, 1.45, -0.16]).flat(), out = (p) => { for (let i = c.C * 3; i < p.length; i += 3) { const d = Math.hypot(p[i], p[i + 2]); if (d < 0.13 && d > 1e-6) { p[i] *= 0.13 / d; p[i + 2] *= 0.13 / d; } } }; c.hold(Array.from({ length: c.C }, (_, i) => i), pins);
  for (const v of [0, 25, 5]) {
    const end = (c.R - 1) * c.C * 3, wide = () => Math.hypot(...[0, 1, 2].map((q) => c.p[end + q] - c.p[end + (c.C - 1) * 3 + q])); let w = 0; for (let i = 0; i < 240; i++) { c.step(1 / 60, { pins, air: [0, 0, -v], out }); if (i >= 180) w += wide() / 60; } /* (it flutters: the last second's mean) */ let worst = 0; for (const [a, b, L, k] of c.links) if (k === 1) worst = Math.max(worst, Math.hypot(...[0, 1, 2].map((q) => c.p[a * 3 + q] - c.p[b * 3 + q])) / L - 1);
    assert.ok(worst < 0.3, `at ${v} m/s no thread stretches (${worst.toFixed(2)})`); assert.ok(w > 0.4 && (v || w < 0.8), /* (0.4: the cape of 24 December flew 0.3 to 0.76 m wide on the real bodies; in still air it falls from its 0.46 m of shoulders and does not flare like a bell; its sides hang in folds; that the star is wide: cape.test.mjs) */ `at ${v} m/s the hem is ${w.toFixed(2)} m wide`);
    for (let i = c.C * 3; i < c.p.length; i += 3) assert.ok(Math.hypot(c.p[i], c.p[i + 2]) > 0.125 && Number.isFinite(c.p[i + 1]));
    const drop = 1.45 - c.p[end + 21 + 1]; if (v === 25) assert.ok(drop < 0.4, `it streams behind (${drop.toFixed(2)})`); if (!v) assert.ok(drop > 0.75, `it hangs (${drop.toFixed(2)})`);
  }
}
{ const c = createCloth(), pins = Array.from({ length: c.C }, (_, i) => [(i / (c.C - 1) - 0.5) * 0.4, 1.35, -0.16]).flat(); const cut = (size) => { c.hold(Array.from({ length: c.C }, (_, i) => i), pins, size); const L = (a, b) => c.links.find((l) => l[0] === a && l[1] === b)[2], j = 15 * c.C; return [L(j + 10, j + 11), L(j, j + c.C) * (c.R - 1)]; }, [w1, h1] = cut(1), [w, h] = cut(0.875); assert.ok(Math.abs(h - LONG * 0.875) < 0.01 && Math.abs(w / w1 - h / h1) < 1e-6, `a smaller wearer's flag is 3:2 too: ${(w / w1).toFixed(3)} of the width, ${(h / h1).toFixed(3)} of the height`); }
assert.ok(raised("pave", 1).much < raised("pave").much && raised("pave", 1).drops && !raised("park").drops);
console.log("ok hero");
{ // what is kept: the Independence Palace and a temple are, the street beside and a market are not
  const { readFileSync } = await import("node:fs"), { keeper, setKept } = await import("../landmarks.js"), read = (f) => JSON.parse(readFileSync(new URL(`../../../../data/game/${f}.json`, import.meta.url))), reg = (setKept(read("physics")), read("landmarks")), k = keeper(reg, "hcm", null), at = (n) => reg.landmarks.find((r) => r.scene === "hcm" && r.name.startsWith(n));
  for (const n of ["Dinh Độc Lập", "Đền Sri Mariamman", "Trụ sở Ủy ban"]) assert.ok(k(at(n).x, at(n).y), n); assert.ok(!k(446.4, 90.9)); assert.ok(!k(at("Chợ Bến Thành").x, at("Chợ Bến Thành").y));
  // the scene's own list: rows as the archive numbers them (delta lists) and grounds; the neighbour's front half a metre on is not theirs, and past the square nothing is known
  const { keptRings } = await import("../cities.js"), sq = (x) => [9, 0, x, 0, x + 8, 0, x + 8, 8, x, 8], C = { half_m: 100, buildings: [sq(0), sq(9), sq(20), sq(40)], buildings_ms: [sq(60)], kept: { b: [1, 2], ms: [0], ground: [[-50, -50, -30, -50, -30, -30, -50, -30]] } }; C.kept.rings = keptRings(C); const q = keeper(null, "x", null, C);
  assert.deepEqual([[4, 4], [13, 4], [24, 4], [44, 4], [64, 4], [-40, -40], [8.2, 4]].map((p) => q(...p)), [false, true, false, true, true, true, false]); assert.ok(q.knows(99, 0) && !q.knows(101, 0)); console.log("ok kept");
}
{ // left before he was ever drawn: nothing thrown, his cape let go
  const { registered } = await import("../registry.js"); await import("../features/superhero.js"); const f = registered("feature").find((x) => x.exited); let gone = 0; globalThis.document ??= { pointerLockElement: null };
  const S = { hero: { char: null, cape: { dispose: () => gone++ } } }; f.exited(S); assert.equal(gone, 1); console.log("ok left early");
}
