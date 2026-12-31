import assert from "node:assert/strict";
import test from "node:test";
import { createSocialWorld, stepSocialWorld } from "./bubble.js";
import { createVitals } from "./combat.js";
import { footSearch, footWay, planner } from "./foot.js";

const ME = () => ({ id: "me", x: -14, y: -9, yaw: 0, speed: 0, vitals: createVitals() });
const lying = (x, y) => ({ id: "ko", seed: 1, x, y, yaw: 0.4, dynamic: true, profile: { traits: {} }, vitals: { ...createVitals(), hp: 0, state: "ko", hospitalMs: 1e9 }, lastAttackAt: -Infinity });
/** The traffic's side of a call, on a script: it stands at `at` after 5 s, or answers `never`. */
function script(at, never = null) {
  const S = { said: [], homes: [], t: 0, call: (c) => S.said.push(c), home: (id, to) => S.homes.push([id, to]), calls: () => S.said.filter((c) => !S.homes.some(([h]) => h === c.id)).map((c) => ({ id: c.id, ...(never ? { at: never } : { at: S.t > 5 ? "there" : "way", a: 7, x: at.x - Math.max(0, 5 - S.t) * 10, y: at.y, h: 0, v: S.t > 5 ? 0 : 10 }) })) };
  return S;
}
function run(service, env, npc, secs = 150) {
  const world = createSocialWorld({ hospitalPos: { x: 300, y: 0 } }), seen = [], me = ME(); let crew = 0, inside = 0, siren = 0; world.npcs.set(npc.id, npc);
  for (let t = 0; t < secs; t += 0.05) {
    if (service) service.t = t;
    for (const e of stepSocialWorld(world, me, 0.05, 1e6 + t * 1000, { hour: 10, service, ...env })) if (e.type.startsWith("ems_")) seen.push(e.type);
    if (world.ems.siren.active) siren++;
    const C = [...world.npcs.values()].filter((n) => n.crewOf); crew = Math.max(crew, C.length); for (const c of C) if (env.hit?.(c.x, c.y, 0.3)) inside++;
    if (seen.includes("ems_departed")) break;
  }
  return { world, seen, crew, inside, siren };
}

test("the ambulance is called, its crew of two walks round the house to the patient and back aboard, and it goes home", () => {
  const hit = (x, y, r) => x > -6 - r && x < 6 + r && y > 2 - r && y < 7 + r, S = script({ x: 0, y: -1 }), npc = lying(0, 9.5), R = run(S, { hit }, npc);
  assert.deepEqual(R.seen.filter((e, i) => R.seen.indexOf(e) === i), ["ems_dispatched", "ems_arrived", "ems_treating", "ems_revived", "ems_aboard", "ems_departed"]);
  assert.equal(R.crew, 2); assert.equal(R.inside, 0, "nobody in the house"); assert.equal(npc.vitals.state, "ok"); assert.ok(npc.vitals.hp >= 60); assert.ok(R.siren > 50 && !R.world.ems.siren.active);
  assert.ok(![...R.world.npcs.values()].some((n) => n.crewOf), "both are aboard"); assert.deepEqual(S.homes, [["ems_1", { x: 300, y: 0 }]]); assert.equal(R.world.ems.unit, null);
});
test("no street leads there, or no traffic at all: the patient comes round alone; one the player takes is called anew", () => {
  for (const s of [script({}, "none"), null]) { const npc = lying(0, 5), R = run(s, {}, npc, 40); assert.equal(npc.vitals.state, "ok"); assert.equal(R.crew, 0); assert.ok(R.seen.includes("ems_departed")); }
  const s = script({}, "lost"); run(s, {}, lying(0, 5), 20); assert.equal(s.homes.length, 1);
});
test("footWay goes round a wall, straight where nothing stands, and as near as it can to a place shut in", () => {
  const wall = (x, y) => Math.abs(x) < 8 && Math.abs(y - 3) < 0.5, L = footWay(0, 0, 0, 6, wall); assert.ok(L.length > 1 && !L.some((p) => wall(p.x, p.y))); assert.deepEqual(L.at(-1), { x: 0, y: 6 });
  assert.equal(footWay(0, 0, 4, 1, wall).length, 1);
  const box = (x, y) => { const d = Math.max(Math.abs(x), Math.abs(y - 10)); return d > 2 && d < 3; }, N = footWay(0, 0, 0, 10, box); assert.ok(N.length && Math.hypot(N.at(-1).x, N.at(-1).y - 10) < 5);
});
test("one whose goal changes all the time, so that he begins anew in every frame, does not keep the others from their way", () => {
  const P = planner(), box = (x, y) => Math.max(Math.abs(x), Math.abs(y)) > 5, one = { search: footSearch(0, 0, 9, 9, 900) }, who = {}, hog = {}; let got = 0;
  for (let f = 1; f < 400 && !got; f++) { P.begin(); P.ask(hog, { search: footSearch(0, 0, 9, f % 9, 900) }, box); if (P.ask(who, one, () => false)) got = f; } assert.ok(got && got < 60, `found after ${got} frames`);
});
test("round a motorbike to its other side, to a spot too close to it to stand on", () => {
  const bike = (x, y) => Math.abs(x) < 0.75 && Math.abs(y) < 1.3; for (const x0 of [0.8, 0.9, 1.05, 1.2]) for (const y0 of [-0.8, 0, 0.4]) { const W = footWay(x0, y0, -0.7, 0.1, bike, 900); assert.ok(W.length && Math.hypot(W.at(-1).x + 0.7, W.at(-1).y - 0.1) < 0.5, `from ${x0}, ${y0}: ${JSON.stringify(W.at(-1))}`); }
});
test("who looks for a way asks the world a bounded number of times a frame, all of them together, and finds the same way", () => {
  const wall = (x, y) => Math.abs(x) < 8 && Math.abs(y - 3) < 0.5, box = (x, y) => { const d = Math.max(Math.abs(x), Math.abs(y - 10)); return d > 2 && d < 3; }; let all = 0; footWay(0, 0, 0, 10, (x, y) => (all++, box(x, y)), 900); assert.ok(all < 9500, `${all} for a shut way`);
  const P = planner(), who = Array.from({ length: 12 }, (_, i) => ({ way: { search: footSearch(i * 0.1, 0, 0, i % 3 ? 6 : 10, 900) }, on: i % 3 ? wall : box, i })); let most = 0, k = 0;
  for (; who.some((w) => w.way.search) && k < 3000; k++) { let n = 0; P.begin(); for (const w of who) P.ask(w, w.way, (x, y) => (n++, w.on(x, y))); most = Math.max(most, n); } assert.ok(most <= 240 && k < 3000, `${most} a frame, ${k} frames`);
  for (const w of who) assert.deepEqual(w.way.list, footWay(w.i * 0.1, 0, 0, w.i % 3 ? 6 : 10, w.on, 900));
  const gone = { way: { search: footSearch(0, 0, 0, 10) } }, next = { way: { search: footSearch(0, 0, 0, 6) } }; P.begin(); P.ask(gone, gone.way, box); for (let i = 0; i < 40; i++) { P.begin(); P.ask(next, next.way, wall); } assert.ok(next.way.list, "who left while it was their turn holds nobody up");
});
test("in the street: ten who cannot get back to their way ask no more than that, those who can get there", async () => {
  const { createSocialWorld, stepSocialWorld, syncBubble } = await import("./bubble.js"), w = createSocialWorld(), me = { id: "me", x: 60, y: 0, yaw: 0, speed: 0, vitals: createVitals() }, rail = Array.from({ length: 10 }, (_, i) => ({ id: `n${i}`, x: 30 + i, y: 0, yaw: 0, char: "univ_student", seed: i })); let now = 1000, n = 0, most = 0;
  const shut = (x, y, r) => { const d = Math.max(Math.abs(x - 30), Math.abs(y - 12)); return d > 2 - r && d < 3 + r; }, env = { ground: () => 0, solid: (x, y, r) => (n++, shut(x, y, r)) }; syncBubble(w, me, rail, [], now, env); const N = rail.map((r) => w.npcs.get(r.id)).filter(Boolean); assert.ok(N.length > 5);
  for (let i = 0; i < 1500; i++) { now += 1000 / 60; for (const [k, q] of N.entries()) q.aside = q.homing = k % 2 ? { x: 30, y: 12 } : { x: 30 + k, y: 20 }; n = 0; stepSocialWorld(w, me, 1 / 60, now, env); most = Math.max(most, n); }
  assert.ok(most < 240 + 12 * N.length, `${most} questions in one frame`); for (const [k, q] of N.entries()) if (!(k % 2)) assert.ok(Math.hypot(q.x - 30 - k, q.y - 20) < 0.6, `${k}: ${q.x} ${q.y}`);
});
