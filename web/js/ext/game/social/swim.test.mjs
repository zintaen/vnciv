import assert from "node:assert/strict"; import { test } from "node:test";
import { SWIM_D } from "../logic.js"; import { bankFrom, climbAhead, meetsWater, stepSwim, quayAhead, wade } from "./swim.js"; import { readFileSync } from "node:fs"; import { loadRise } from "../rise.js";
await loadRise(new Response(readFileSync(new URL("../../../../assets/game/people/rise.bin.gz", import.meta.url))));
// a river 0 < x < 30 at height 0, its bed at -3: a quay 0.4 m high on the left, a flat bank at 0.3 on the right
const wet = (x) => x > 0 && x < 30, env = (post) => ({ ground: (x) => (wet(x) ? -3 : x <= 0 ? 0.4 : 0.3), swim: { water: (x) => (wet(x) ? 0 : null), solid: (x, y, r) => !!post && Math.hypot(x - post[0], y - post[1]) < post[2] + r } });
const man = (x) => ({ x, y: 0, yaw: 0, vitals: { state: "knockdown" } });
const go = (n, e) => { let t = 0, most = 0, inWall = 0, climbs = 0; for (; n.swims && t < 200; t += 1 / 30) { const { x, y } = n, f = n.swims.f; stepSwim(n, 1 / 30, e); climbs += !!n.swims?.climb; most = Math.max(most, Math.hypot(n.x - x, n.y - y), Math.abs((n.swims?.f ?? e.ground(n.x)) - f)); if (n.swims && !wet(n.x) && n.swims.f < e.ground(n.x) - 0.35) inWall++; } return { t, most, inWall, climbs: climbs / 30 }; };
test("in the air over the river he still falls; under its surface he swims, unhurt; in a puddle he lies", () => {
  const e = env(), n = man(5); assert.equal(meetsWater(n, { z: 4 }, e), false); assert.equal(meetsWater(man(5), { z: 4 }, e, true), true); /* (at rest over the edge) */ assert.equal(meetsWater(n, { z: 2.9 }, e), true); assert.equal(n.vitals.state, "ok"); assert.ok(n.swims);
  assert.equal(meetsWater(man(5), { z: 0 }, { ...e, ground: () => -0.2 }), false);
});
test("a low quay: he climbs over its edge and gets up on it, without a jump or going through the wall", () => {
  assert.ok(bankFrom(2, 0, env()).x < 0);
  for (const x of [2, 12]) { const e = { ...env(), ground: (x) => (wet(x) ? -3 : 0.4) }, n = man(x); meetsWater(n, { z: 2.5 }, e); const r = go(n, e); assert.equal(n.swims, null); assert.ok(!wet(n.x)); assert.ok(r.t < 60 && r.most < 0.35 && r.climbs > 2.5, JSON.stringify(r)); assert.equal(r.inWall, 0); assert.equal(n.vitals.state, "getup"); assert.ok(n.vitals.rise?.climb); }
});
test("askew to the edge he turns square to it before he takes hold", () => { const e = { ...env(), ground: (x) => (wet(x) ? -3 : x <= 0 ? 0.4 : 5) }, n = man(3); e.swim.solid = (x, y) => x < 0.5 && y < 3; meetsWater(n, { z: 2.5 }, e); const b = bankFrom(3, 0, e); assert.ok(b.edge && Math.sin(b.edge.yaw) < -0.999, JSON.stringify(b)); go(n, e); assert.ok(n.x < 0 && !n.swims); });
test("steps or a slope within reach: he walks out on foot rather than climb the quay next to him", () => {
  const ramp = { ...env(), ground: (x) => (x <= 0 ? 0.4 : x < 20 ? -3 : Math.min(1, -3 + (x - 20) * 0.3)) }, n = man(6); meetsWater(n, { z: 2.5 }, ramp); const r = go(n, ramp); assert.ok(!n.swims && n.x > 30 && !r.climbs && n.vitals.state === "ok" && r.most < 0.2, JSON.stringify([n.x, r]));
});
test("a corner where the ground beside him is a metre higher: he goes out farther along, no hand in it", () => { const e = env(), g = e.ground; e.ground = (x, y) => g(x, y) + (x <= 0 && y > 0.25 && y < 3 ? 1 : 0); const b = bankFrom(2, 0, e), a = b.edge; assert.ok(a); for (const o of [-0.3, 0, 0.3]) assert.ok(Math.abs(e.ground(a.x + Math.sin(a.yaw) * 0.5 + Math.cos(a.yaw) * o, a.y - Math.cos(a.yaw) * 0.5 + Math.sin(a.yaw) * o) - a.z) < 0.35, JSON.stringify(b)); });
test("the ground is drawn finer while he climbs and lies 26 cm higher: he goes on over the edge as it is now", () => { const e = env(), n = man(5), g = e.ground; meetsWater(n, { z: 2.9 }, e); for (let i = 0; i < 3000 && !(n.swims?.climb?.t > 2); i++) stepSwim(n, 1 / 30, e); assert.ok(n.swims?.climb); const { z, low, T } = n.swims.climb.plan; e.ground = (x, y) => g(x, y) + (wet(x) ? 0 : 0.26); stepSwim(n, 1 / 30, e); const p = n.swims.climb.plan; assert.ok(Math.abs(p.z - z - 0.26) < 1e-9 && Math.abs(p.low - low + 0.26 / p.scale) < 1e-9 && p.T === T, JSON.stringify([p.z, z, p.low, low])); });
test("a railing along the edge: no way out there", () => { const e = env(), s = e.swim.solid; e.swim.solid = (x, y, r) => s(x, y, r) || Math.abs(x + 0.3) < r; assert.ok(bankFrom(2, 0, e).x > 29); });
test("a pile on the way: another way to the bank", () => { const b = bankFrom(20, 0, env([25, 0, 0.5])); assert.ok(b && Math.abs(b.y) > 0.5 && b.x > 29); });
test("his head stays above the water", () => { const e = env(), n = man(15); meetsWater(n, { z: 2.5 }, e); let low = 9; for (let i = 0; i < 90; i++) { stepSwim(n, 1 / 30, e); low = Math.min(low, n.swims.f); } assert.ok(Math.abs(low + SWIM_D) < 0.05, low); const c = { ...man(15), scale: 0.7 }; meetsWater(c, { z: 2.5 }, e); for (let i = 0; i < 90; i++) stepSwim(c, 1 / 30, e); assert.ok(Math.abs(c.swims.f + 0.7 * SWIM_D) < 0.05, `a child's head too: ${c.swims.f}`); });
test("dragged off the edge while he climbs he swims again, he does not climb in the open water", () => {
  const e = env(), n = man(2); meetsWater(n, { z: 2.5 }, e); for (let i = 0; i < 400 && !(n.swims.climb && n.swims.f > 0); i++) stepSwim(n, 1 / 30, e); assert.ok(n.swims.climb); n.x = 15; for (let i = 0; i < 60; i++) stepSwim(n, 1 / 30, e); assert.ok(!n.swims.climb && n.swims.f < -1, n.swims.f);
});
test("the player's own way out: only at the edge, only out of deep water, never on to a railing", () => {
  const e = env(), at = (x, vx, env_ = e) => climbAhead(x, 0, vx, 0.2, -1.25, env_); assert.equal(at(3, -1), null); assert.equal(at(0.3, 1), null); const p = at(0.3, -1); assert.ok(p && p.z === 0.4 && Math.abs(p.x) < 0.1);
  assert.equal(at(0.3, -1, { ...e, ground: (x) => (wet(x) ? -0.5 : 0.3) }), null); assert.equal(at(0.3, -1, { ...e, swim: { ...e.swim, solid: (x, y, r) => Math.abs(x + 0.3) < r } }), null);
});
test("a wall higher than the hands reach from the water: nobody climbs it, he swims to the low bank; where every bank is that high he treads water", () => {
  const high = { ...env(), ground: (x) => (wet(x) ? -3 : x <= 0 ? 1 : 0.3) }, all = { ...env(), ground: (x) => (wet(x) ? -3 : 1) }, n = man(2); assert.ok(bankFrom(2, 0, high).x > 29); assert.equal(bankFrom(2, 0, all), null); assert.equal(climbAhead(0.3, 0, -1, 0, -1.25, high), null);
  meetsWater(n, { z: 2.5 }, high); go(n, high); assert.ok(n.x > 29 && !n.swims); assert.equal(bankFrom(2, 0, { ...env(), ground: (x) => (wet(x) ? -3 : x <= 0 ? 0.55 : 5) }, 0.7), null); // (a child reaches less far)
});
test("a coping over the walk behind (Ninh Kiều): over it; a steep bank behind is no place to get up", () => {
  const e = env(), g = (f) => ({ ...e, ground: (x) => (wet(x) ? -3 : f(-x)) }), p = climbAhead(0.3, 0, -1, 0, -1.25, g((m) => (m < 0.55 ? 0.4 : 0.2))); assert.ok(p && p.z === 0.4 && Math.abs(p.G(0.9) + 0.2) < 0.01, JSON.stringify(p));
  assert.equal(climbAhead(0.3, 0, -1, 0, -1.25, g((m) => 0.4 + m)), null);
});
test("a quay higher than he reaches stops the swimming player, and lets him go along it and away; a low one and a slope do not", () => {
  const w = env().swim.water, q = (x0, x1, h) => quayAhead(x0, 0, x1, 0.02, w, (x) => (wet(x) ? -3 : h));
  assert.ok(q(0.35, 0.25, 2)); assert.ok(!q(0.25, 0.35, 2)); assert.ok(!q(3, 2.9, 2)); assert.ok(!q(0.35, 0.25, 0.4)); assert.ok(!quayAhead(0.32, 0, 0.32, 0.1, w, () => 2));
});
test("dry on the bank's foot, where the map still has water: he walks up it, not in one frame; in a wall there he is set free at once", async () => {
  const { createSocialWorld, registerEjectedDriver, stepSocialWorld } = await import("./bubble.js");
  for (const wall of [false, true]) {
    const world = createSocialWorld(), n = registerEjectedDriver(world, { id: "w", x: 3, y: 0, yaw: 0, char: "man", now: 0, reaction: "routine", thrown: {} }), W = (x, y, r) => wall && Math.hypot(x - 3, y) < r + 0.2;
    const e = { ground: () => 0, hit: (x, y, r) => W(x, y, r) || x - r < 4, solid: W, swim: { water: (x) => (x < 1 ? 0 : null), solid: W } }; let most = 0;
    for (let i = 1; i < 150; i++) { const x = n.x, y = n.y; stepSocialWorld(world, { id: "me", x: 30, y: 30, yaw: 0, speed: 0, vitals: { hp: 100, state: "ok" } }, 1 / 30, i * 33, e); most = Math.max(most, Math.hypot(n.x - x, n.y - y)); }
    assert.ok(n.x > 4.3, `he is up: ${n.x}`); assert.ok(wall ? most > 0.5 : most < 0.15, `${wall ? "wall" : "bank"}: ${most} m in one frame`);
  }
});
test("the player's feet: out over a steep bank never deep in it, off a quay down to where he swims, under way never a jump", () => {
  const dt = 1 / 30, wl = 2.6, ground = (x) => Math.min(4.7, 0.4 + Math.max(0, x) * 1.45); let y = wl - SWIM_D, deep = 0, most = 0;
  for (let x = -1; x < 4; x += dt) { const g = ground(x), was = y; y = wade(y, g, wl, SWIM_D, g < wl, false, dt); deep = Math.max(deep, g - y); most = Math.max(most, y - was); } assert.ok(deep < 0.33 && most < 0.1, `${deep} ${most}`);
  assert.equal(wade(4.7, 0.4, wl, SWIM_D, true, false, dt), wl - SWIM_D); assert.equal(wade(2.5, 0.4, wl, SWIM_D, true, true, dt), wl - SWIM_D);
});
test("a quay whose foot stands a hand's breadth under water: he climbs it", () => {
  const e = env(), p = climbAhead(0.3, 0, -1, 0, -1.25, { ...e, ground: (x) => (x > 0.25 ? -3 : wet(x) ? -0.1 : 0.4) }); assert.ok(p && p.z === 0.4);
});
test("whoever is thrown off a vehicle flies on although it goes before them, and is stopped by any other", async () => {
  const { createSocialWorld, registerEjectedDriver, stepThrown } = await import("./bubble.js"), far = (off) => {
    const w = createSocialWorld(); registerEjectedDriver(w, { id: "w", x: 0, y: 0, yaw: 0, char: "man", now: 0, thrown: { vx: 5, vy: 0, vz: 3, z: 0.8, off } });
    const b = w.ragdolls.get("w"); let bike = 1; for (let i = 0; i < 15; i++) { bike += 8 / 30; stepThrown(w, b, "w", 1 / 30, (x, y, r, z, fx, fy, but) => but !== "bike" && Math.abs(x - bike) < 1.4 && Math.abs(x - bike) < Math.abs(fx - bike), 0); } return b.x; };
  assert.ok(far("bike") > 2, "he stops at his own bike"); assert.ok(far("other") < 1, "he flies through another");
});
