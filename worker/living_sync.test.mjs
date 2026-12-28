// Tests for living-world Multiplayer sync in worker/presence.js & web/js/ext/game/net.js
// Run: node worker/living_sync.test.mjs
import assert from "node:assert/strict";
import * as P from "./presence.js";
import * as N from "../web/js/ext/game/net.js";

function fakeState() {
  const socks = [], store = new Map();
  return {
    socks,
    acceptWebSocket: (s) => socks.push(s),
    getWebSockets: () => socks.filter((s) => s.readyState !== 3),
    storage: { get: async (k) => store.get(k), put: async (k, v) => store.set(k, v) },
  };
}

function sock(state, id) {
  const s = {
    readyState: 1,
    sent: [],
    att: null,
    send(m) { this.sent.push(JSON.parse(m)); },
    close() { this.readyState = 3; },
    serializeAttachment(a) { this.att = structuredClone(a); },
    deserializeAttachment() { return structuredClone(this.att); },
  };
  state.acceptWebSocket(s);
  s.serializeAttachment({ id, room: "hcm" });
  return s;
}

// 1. net.js builders + parseClient backwards compatibility and new packet validation
assert.deepEqual(P.parseClient(JSON.stringify({ t: "pos", x: 12.345, y: -3, r: 1.5 })), { t: "pos", x: 12.3, y: -3, r: 1.5 });
const packed = N.packPos(10.26, -4.12, 1.54, { hp: 82, act: 3, veh: "xichlo", vd: 1, w: 2 });
assert.deepEqual(P.parseClient(JSON.stringify(packed)), packed);
assert.equal(P.parseClient(JSON.stringify({ t: "pos", x: 0, y: 0, r: 0, veh: "ufo" })), null);
assert.equal(P.parseClient(JSON.stringify({ t: "pos", x: 0, y: 0, r: 0, hp: 150 })), null);

assert.deepEqual(P.parseClient(JSON.stringify(N.netHit("bbbb0002", 2, 1, 0))), { t: "hit", to: "bbbb0002", move: 2, dx: 1, dy: 0 });
assert.equal(P.parseClient(JSON.stringify({ t: "hit", to: "bad", move: 0 })), null);
assert.deepEqual(P.parseClient(JSON.stringify(N.netRam("bbbb0002", "bus", 14.2, 0.8, 0.6))), { t: "ram", to: "bbbb0002", veh: "bus", speed: 14.2, dx: 0.8, dy: 0.6 });
assert.deepEqual(P.parseClient(JSON.stringify(N.netVehBurn("v_01", 25, 30, "scooter"))), { t: "veh", a: "burn", vid: "v_01", x: 25, y: 30, kind: "scooter" });
assert.deepEqual(P.parseClient(JSON.stringify(N.netVehExplode("v_01"))), { t: "veh", a: "explode", vid: "v_01" });
assert.deepEqual(P.parseClient(JSON.stringify(N.netRideJoin("aaaa0001", 1))), { t: "ride", a: "join", to: "aaaa0001", seat: 1 });
assert.deepEqual(P.parseClient(JSON.stringify(N.netRideLeave())), { t: "ride", a: "leave" });
assert.deepEqual(P.parseClient(JSON.stringify(N.netRevive(100, 200))), { t: "revive", x: 100, y: 200 });

// 2. Full Room integration: PvP melee, ramming, vehicle burn -> single explosion blast wave + soot, co-riding & revive shield
{
  const st = fakeState(), room = new P.Room(st, {});
  const a = sock(st, "aaaa0001"), b = sock(st, "bbbb0002"), c = sock(st, "cccc0003");

  let t = 1_000_000;
  await room.webSocketMessage(a, JSON.stringify({ t: "hello", name: "An", home: "HN", look: "1" }), t);
  await room.webSocketMessage(b, JSON.stringify({ t: "hello", name: "Bình", home: "HCM", look: "2" }), t);
  await room.webSocketMessage(c, JSON.stringify({ t: "hello", name: "Chi", home: "DNA", look: "3" }), t);

  await room.webSocketMessage(a, JSON.stringify(N.packPos(10, 10, 0, { hp: 100 })), t);
  await room.webSocketMessage(b, JSON.stringify(N.packPos(11.5, 10, 0, { hp: 100 })), t);
  await room.webSocketMessage(c, JSON.stringify(N.packPos(15, 10, 0, { hp: 100 })), t);

  // PvP hit within PVP_HIT_M (1.5m <= 3m) -> hurts B and notifies nearby A, B, C
  t += 400;
  await room.webSocketMessage(a, JSON.stringify(N.netHit("bbbb0002", 2, 1, 0)), t);
  const hurt1 = b.sent.at(-1);
  assert.equal(hurt1.t, "hurt");
  assert.equal(hurt1.to, "bbbb0002");
  assert.equal(hurt1.dmg, 22);
  assert.equal(hurt1.hp, 78);
  assert.equal(hurt1.state, "knockdown");
  assert.equal(hurt1.hatOff, true);
  assert.equal(c.sent.at(-1).t, "hurt");

  // Cooldown spam guard: immediate hit within 350ms is dropped
  await room.webSocketMessage(a, JSON.stringify(N.netHit("bbbb0002", 0, 1, 0)), t + 100);
  assert.equal(b.sent.at(-1), hurt1);

  // Block privacy: if A blocks C, A cannot hit or ride C even within 1m
  a.serializeAttachment({ ...a.att, x: 14.5, y: 10, blocks: ["c3"] });
  c.serializeAttachment({ ...c.att, ck: "c3" });
  const cLenBeforeBlock = c.sent.length;
  t += 500;
  await room.webSocketMessage(a, JSON.stringify(N.netHit("cccc0003", 0, 1, 0)), t);
  assert.equal(c.sent.length, cLenBeforeBlock, "blocked target is ignored even within melee range");
  c.serializeAttachment({ ...c.att, ck: undefined });
  a.serializeAttachment({ ...a.att, x: 10, y: 10, blocks: undefined });

  // Co-riding join & auto-leave on driver disconnect or revive
  await room.webSocketMessage(c, JSON.stringify({ t: "pos", x: 10.5, y: 10, r: 0 }), t);
  await room.webSocketMessage(c, JSON.stringify(N.netRideJoin("aaaa0001", 1)), t);
  assert.deepEqual(a.sent.at(-1), { t: "ride", a: "join", id: "cccc0003", to: "aaaa0001", seat: 1 });

  // Vehicle burn -> explode timing: premature explode rejected; post-4s explode fires ONCE & blasts nearby players
  t += 1000;
  await room.webSocketMessage(a, JSON.stringify(N.netVehBurn("veh_99", 12, 10, "bus")), t);
  const burnMsg = b.sent.at(-1);
  assert.equal(burnMsg.t, "veh");
  assert.equal(burnMsg.a, "burn");
  assert.equal(burnMsg.explodeAt, t + P.BURN_MS);

  // Premature explode attempt (only 1s elapsed) is ignored
  await room.webSocketMessage(a, JSON.stringify(N.netVehExplode("veh_99")), t + 1000);
  assert.notEqual(b.sent.at(-1).a, "explode");

  // Advance past 4s burn timer -> single explosion blast hurts nearby B & C with soot=1
  const hpBeforeBlastB = b.deserializeAttachment().hp;
  const expT = t + P.BURN_MS;
  await room.webSocketMessage(a, JSON.stringify(N.netVehExplode("veh_99")), expT);
  assert.ok(b.sent.some((m) => m.t === "veh" && m.a === "explode" && m.vid === "veh_99"));
  const blastHurtB = b.sent.filter((m) => m.t === "hurt" && m.blast === 1 && m.to === "bbbb0002");
  assert.equal(blastHurtB.length, 1);
  assert.equal(blastHurtB[0].soot, 1);
  assert.ok(blastHurtB[0].hp < hpBeforeBlastB);

  // A pushed street thing: those near hear of it, the sender does not, nonsense does not pass
  const push = { kind: "motorbike", id: "120,45", p: [12, 10, 0.9], j: [0, 210.04, 0] }, aN = a.sent.length;
  await room.webSocketMessage(a, JSON.stringify(N.netPush(push)), expT + 50);
  assert.deepEqual(b.sent.at(-1), { t: "push", id: "aaaa0001", kind: "motorbike", thing: "120,45", p: [12, 10, 0.9], j: [0, 210, 0] });
  assert.equal(a.sent.length, aN);
  for (const bad of [{ ...push, j: [0, 1e5, 0] }, { ...push, kind: "<b>" }, { ...push, p: [1, 2] }]) assert.equal(P.parseClient(JSON.stringify({ t: "push", ...bad })), null);
  b.sent.push({ t: "end" }); await room.webSocketMessage(a, JSON.stringify(N.netPush({ ...push, p: [500, 10, 0.9] })), expT + 5000); assert.equal(b.sent.at(-1).t, "end");

  // Duplicate explode packet is strictly idempotent (ignored)
  const bLen = b.sent.length;
  await room.webSocketMessage(c, JSON.stringify(N.netVehExplode("veh_99")), expT + 100);
  assert.equal(b.sent.length, bLen);

  // Ram C at 15 m/s until KO, then C revives at hospital with 5s protection shield
  t = expT + 600;
  await room.webSocketMessage(a, JSON.stringify({ t: "pos", x: 14.5, y: 10, r: 0 }), t);
  await room.webSocketMessage(a, JSON.stringify(N.netRam("cccc0003", "bus", 20, 1, 0)), t);
  await room.webSocketMessage(a, JSON.stringify(N.netRam("cccc0003", "bus", 20, 1, 0)), t + 600);
  assert.equal(c.deserializeAttachment().hp, 0);

  await room.webSocketMessage(c, JSON.stringify(N.netRevive(14.5, 10)), t + 1000);
  assert.equal(c.deserializeAttachment().hp, 100);
  assert.equal(a.sent.at(-1).t, "revive");

  // Attacking C inside 5s revival shield fails silently
  const cCount = c.sent.length;
  await room.webSocketMessage(a, JSON.stringify(N.netHit("cccc0003", 0, 1, 0)), t + 2000);
  assert.equal(c.sent.length, cCount);

  // 3. Hardening invariants:
  // (a) burn beyond BURN_DIST_M (25m) is rejected
  t += 10_000;
  await room.webSocketMessage(a, JSON.stringify({ t: "pos", x: 10, y: 10, r: 0 }), t);
  const bLenFarBurn = b.sent.length;
  await room.webSocketMessage(a, JSON.stringify(N.netVehBurn("veh_far", 10 + P.BURN_DIST_M + 5, 10, "sedan")), t);
  assert.equal(b.sent.length, bLenFarBurn, "remote burn past 25m must be ignored");

  // (b) revive while alive (hp > 0) is rejected
  const aLenRev = a.sent.length;
  await room.webSocketMessage(c, JSON.stringify(N.netRevive(0, 0)), t);
  assert.equal(a.sent.length, aLenRev, "revive while alive must be ignored");

  // (c) KO detaches riding passenger (emits ride:leave), and stale pos cannot revive KO'd hp
  await room.webSocketMessage(b, JSON.stringify({ t: "pos", x: 10.5, y: 10, r: 0 }), t);
  await room.webSocketMessage(b, JSON.stringify(N.netRideJoin("aaaa0001", 1)), t);
  assert.ok(b.deserializeAttachment().ride, "B joined ride");
  // Move B to 11.5, KO B via hits while riding
  await room.webSocketMessage(b, JSON.stringify({ t: "pos", x: 11.5, y: 10, r: 0 }), t);
  for (let k = 0; k < 5 && (b.deserializeAttachment().hp ?? 100) > 0; k++) {
    t += 500;
    await room.webSocketMessage(a, JSON.stringify(N.netHit("bbbb0002", 2, 1, 0)), t);
  }
  assert.equal(b.deserializeAttachment().hp, 0, "B is KO");
  assert.equal(b.deserializeAttachment().ride, undefined, "KO clears passenger ride state");
  assert.ok(a.sent.some((m) => m.t === "ride" && m.a === "leave" && m.id === "bbbb0002"), "KO emits ride:leave");

  // Stale pos packet carrying hp:100 while KO'd does not revive B
  t += 400;
  await room.webSocketMessage(b, JSON.stringify(N.packPos(11.5, 10, 0, { hp: 100 })), t);
  assert.equal(b.deserializeAttachment().hp, 0, "stale pos cannot undo server KO hp");
  assert.equal(a.sent.at(-1).hp, 0, "relayed pos keeps hp=0 while KO");
}

console.log("living sync tests ok");
