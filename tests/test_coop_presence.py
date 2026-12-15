"""Tests for Milestone M4-Net: worker/presence.js co-op relay, net.js builders/routing, and coop.js client manager."""
import json
import pathlib
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]


def run_node(script: str):
    return subprocess.run(
        ["node", "--input-type=module", "-e", script],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )


class CoopPresenceTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_syntax_checks(self):
        for rel in ("worker/presence.js", "web/js/ext/game/net.js", "web/js/ext/game/coop.js"):
            out = subprocess.run(["node", "--check", rel], cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(out.returncode, 0, f"{rel}: {out.stdout}{out.stderr}")

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_worker_presence_coop_validation_and_relay(self):
        script = r"""
import assert from "node:assert/strict";
import * as P from "./worker/presence.js";
import * as N from "./web/js/ext/game/net.js";

// 1. N_EMOTES = 8 (0..7)
assert.equal(P.N_EMOTES, 8);
for (let e = 0; e < 8; e++) {
  assert.deepEqual(P.parseClient(JSON.stringify({ t: "emote", e })), { t: "emote", e });
}
for (const bad of [-1, 8, 99, 1.5, "0", null, undefined]) {
  assert.equal(P.parseClient(JSON.stringify({ t: "emote", e: bad })), null, `bad emote: ${bad}`);
}

// 2. ride validation
assert.deepEqual(P.parseClient(JSON.stringify(N.netRideJoin("aaaa0001", 1))), { t: "ride", a: "join", to: "aaaa0001", seat: 1 });
assert.deepEqual(P.parseClient(JSON.stringify(N.netRideJoin("aaaa0001", 4))), { t: "ride", a: "join", to: "aaaa0001", seat: 4 });
assert.deepEqual(P.parseClient(JSON.stringify(N.netRideLeave())), { t: "ride", a: "leave" });
for (const bad of [
  { t: "ride", a: "join", to: "bad", seat: 1 },
  { t: "ride", a: "join", to: "aaaa0001", seat: 0 },
  { t: "ride", a: "join", to: "aaaa0001", seat: 5 },
  { t: "ride", a: "join", to: "aaaa0001", seat: 1.5 },
  { t: "ride", a: "kick", to: "aaaa0001" },
]) {
  assert.equal(P.parseClient(JSON.stringify(bad)), null, `bad ride: ${JSON.stringify(bad)}`);
}

// 3. race validation
for (const a of ["ask", "yes", "no", "cp", "quit"]) {
  const pkt = N.sendRace(a, { to: "bbbb0002", id: "r123_4_10_-20", n: 3, ms: 4520 });
  assert.deepEqual(P.parseClient(JSON.stringify(pkt)), pkt);
}
assert.deepEqual(P.parseClient(JSON.stringify({ t: "race", a: "cp", n: 0, ms: 0 })), { t: "race", a: "cp", n: 0, ms: 0 });
assert.deepEqual(P.parseClient(JSON.stringify({ t: "race", a: "cp", n: 64 })), { t: "race", a: "cp", n: 64 });
for (const bad of [
  { t: "race", a: "start" },
  { t: "race", a: "ask", to: "xyz" },
  { t: "race", a: "ask", to: "123456789" },
  { t: "race", a: "ask", id: "x".repeat(33) },
  { t: "race", a: "ask", id: "bad id!" },
  { t: "race", a: "ask", id: "" },
  { t: "race", a: "cp", n: -1 },
  { t: "race", a: "cp", n: 65 },
  { t: "race", a: "cp", n: 1.5 },
  { t: "race", a: "cp", ms: -5 },
  { t: "race", a: "cp", ms: 99999999 },
  { t: "race", a: "cp", ms: "100" },
]) {
  assert.equal(P.parseClient(JSON.stringify(bad)), null, `bad race: ${JSON.stringify(bad)}`);
}

// 4. snap validation
assert.deepEqual(P.parseClient(JSON.stringify(N.sendSnap(12.34, -45.67))), { t: "snap", x: 12.3, y: -45.7 });
for (const bad of [
  { t: "snap", x: "10", y: 0 },
  { t: "snap", x: null, y: 0 },
  { t: "snap", x: 1e6, y: 0 },
  { t: "snap", x: 0, y: -1e6 },
  { t: "snap" },
]) {
  assert.equal(P.parseClient(JSON.stringify(bad)), null, `bad snap: ${JSON.stringify(bad)}`);
}

// 5. Room integration: ride, race, snap (30m + rate limit + block privacy), emote (0..7)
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
    readyState: 1, sent: [], att: null,
    send(m) { this.sent.push(JSON.parse(m)); },
    close() { this.readyState = 3; },
    serializeAttachment(a) { this.att = structuredClone(a); },
    deserializeAttachment() { return structuredClone(this.att); },
  };
  state.acceptWebSocket(s);
  s.serializeAttachment({ id, room: "hcm" });
  return s;
}

const st = fakeState(), room = new P.Room(st, {});
const a = sock(st, "aaaa0001"), b = sock(st, "bbbb0002"), c = sock(st, "cccc0003"), d = sock(st, "dddd0004");
let now = 2_000_000;
for (const [s, name, home, look] of [[a, "An", "HN", "1"], [b, "Bình", "HCM", "2"], [c, "Chi", "DNA", "3"], [d, "Dũng", "HUE", "4"]]) {
  await room.webSocketMessage(s, JSON.stringify({ t: "hello", name, home, look }), now);
}
// Positions: A=(10,10), B=(12,10) [2m], C=(50,10) [40m: >30m snap, <400m race], D=(600,10) [590m: >400m NEAR_M]
await room.webSocketMessage(a, JSON.stringify(N.packPos(10, 10, 0)), now);
await room.webSocketMessage(b, JSON.stringify(N.packPos(12, 10, 0)), now);
await room.webSocketMessage(c, JSON.stringify(N.packPos(50, 10, 0)), now);
await room.webSocketMessage(d, JSON.stringify(N.packPos(600, 10, 0)), now);

// Emote 6 (photo_pose) & 7 (celebrate)
await room.webSocketMessage(a, JSON.stringify(N.sendEmote(7)), now);
assert.deepEqual(b.sent.at(-1), { t: "emote", id: "aaaa0001", e: 7 });
assert.deepEqual(c.sent.at(-1), { t: "emote", id: "aaaa0001", e: 7 });
assert.notEqual(d.sent.at(-1)?.t, "emote", "emote beyond NEAR_M must not relay");

// Ride join & leave
await room.webSocketMessage(b, JSON.stringify(N.netRideJoin("aaaa0001", 1)), now);
assert.deepEqual(a.sent.at(-1), { t: "ride", a: "join", id: "bbbb0002", to: "aaaa0001", seat: 1 });
await room.webSocketMessage(b, JSON.stringify(N.netRideLeave()), now);
assert.deepEqual(a.sent.at(-1), { t: "ride", a: "leave", id: "bbbb0002" });

// Race targeted ask -> yes -> cp -> quit
await room.webSocketMessage(a, JSON.stringify(N.sendRace("ask", { to: "bbbb0002", id: "r1_4_10_10", n: 4 })), now);
assert.deepEqual(b.sent.at(-1), { t: "race", a: "ask", from: "aaaa0001", name: "An", to: "bbbb0002", id: "r1_4_10_10", n: 4 });
assert.notEqual(c.sent.at(-1)?.t, "race", "targeted race ask goes only to target");

await room.webSocketMessage(b, JSON.stringify(N.sendRace("yes", { to: "aaaa0001", id: "r1_4_10_10", n: 4 })), now);
assert.deepEqual(a.sent.at(-1), { t: "race", a: "yes", from: "bbbb0002", name: "Bình", to: "aaaa0001", id: "r1_4_10_10", n: 4 });

// Broadcast cp without `to` relays to near peers (B, C) but not D
await room.webSocketMessage(a, JSON.stringify(N.sendRace("cp", { id: "r1_4_10_10", n: 2, ms: 3400 })), now);
assert.deepEqual(b.sent.at(-1), { t: "race", a: "cp", from: "aaaa0001", name: "An", id: "r1_4_10_10", n: 2, ms: 3400 });
assert.deepEqual(c.sent.at(-1), { t: "race", a: "cp", from: "aaaa0001", name: "An", id: "r1_4_10_10", n: 2, ms: 3400 });
assert.notEqual(d.sent.at(-1)?.t, "race", "race beyond NEAR_M must not relay");

// Target beyond NEAR_M is dropped
const dLenRace = d.sent.length;
await room.webSocketMessage(a, JSON.stringify(N.sendRace("ask", { to: "dddd0004", id: "r2_3_0_0", n: 3 })), now);
assert.equal(d.sent.length, dLenRace, "race ask beyond NEAR_M ignored");

// Snap: broadcast within 30m (B gets it, C at 40m does NOT, D does NOT)
const cLenSnap = c.sent.length;
await room.webSocketMessage(a, JSON.stringify(N.sendSnap(11, 10)), now);
assert.deepEqual(b.sent.at(-1), { t: "snap", id: "aaaa0001", name: "An", x: 11, y: 10 });
assert.equal(c.sent.length, cLenSnap, "snap beyond 30m must not relay to C");

// Snap rate limit (< 1500ms) drops second snap
const bLenSnap = b.sent.length;
await room.webSocketMessage(a, JSON.stringify(N.sendSnap(11, 10)), now + 400);
assert.equal(b.sent.length, bLenSnap, "snap rate limit drops rapid second shutter");

// Snap after cooldown succeeds, and spoofed coords >30m from sender are ignored
now += P.SNAP_GAP_MS + 100;
await room.webSocketMessage(a, JSON.stringify(N.sendSnap(50, 10)), now);
assert.equal(c.sent.length, cLenSnap, "spoofed snap far from sender is ignored");
await room.webSocketMessage(a, JSON.stringify(N.sendSnap(10, 10)), now);
assert.equal(b.sent.length, bLenSnap + 1, "snap succeeds after cooldown");

// Block privacy applies to race & snap
b.serializeAttachment({ ...b.att, ck: "b2" });
a.serializeAttachment({ ...a.att, blocks: ["b2"] });
now += P.SNAP_GAP_MS + 100;
const bLenBlocked = b.sent.length;
await room.webSocketMessage(a, JSON.stringify(N.sendRace("quit", { to: "bbbb0002", id: "r1_4_10_10" })), now);
await room.webSocketMessage(a, JSON.stringify(N.sendSnap(10, 10)), now);
assert.equal(b.sent.length, bLenBlocked, "blocked peer must not receive race or snap");
console.log("worker coop presence ok");
"""
        out = run_node(script)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_net_routing_and_coop_client_manager(self):
        script = r"""
import assert from "node:assert/strict";
import { Group, Bone } from "./web/js/vendor/three/three.module.js";
import * as N from "./web/js/ext/game/net.js";
import * as C from "./web/js/ext/game/coop.js";

// 1. net.js presence routing for race, snap, emote, ride + onMsg
{
  const listeners = [];
  globalThis.WebSocket = class FakeWS {
    constructor(url) { this.url = url; this.readyState = 1; listeners.push(this); }
    send() {}
    close() { this.readyState = 3; }
  };
  globalThis.document = { baseURI: "https://atlasvn.online/" };
  const got = [], all = [];
  const p = N.presence("hcm", () => ({ name: "An", home: "HN", look: "1" }), {
    race: (m) => got.push(["race", m]),
    snap: (m) => got.push(["snap", m]),
    emote: (m) => got.push(["emote", m]),
    ride: (m) => got.push(["ride", m]),
    onMsg: (m) => all.push(m.t),
  });
  const ws = listeners[0];
  ws.onmessage({ data: JSON.stringify({ t: "race", a: "ask", from: "bbbb0002" }) });
  ws.onmessage({ data: JSON.stringify({ t: "snap", id: "bbbb0002", x: 1, y: 2 }) });
  ws.onmessage({ data: JSON.stringify({ t: "emote", id: "bbbb0002", e: 6 }) });
  ws.onmessage({ data: JSON.stringify({ t: "ride", a: "join", id: "bbbb0002", to: "aaaa0001", seat: 1 }) });
  assert.deepEqual(got.map(([k]) => k), ["race", "snap", "emote", "ride"]);
  assert.deepEqual(all, ["race", "snap", "emote", "ride"]);
  p.close();
}

// 2. coop.js pure functions: EMOTES, computeSeat2World, makeRaceId/parseRaceId, buildRaceRoute, stepRaceProgress
assert.equal(C.EMOTES.length, 8);
const s2Scooter = C.computeSeat2World({ x: 10, y: 20, z: 0, r: 0 }, "scooter");
assert.ok(s2Scooter.y < 20 && Math.abs(s2Scooter.z - 0.779) < 1e-6);
assert.equal(s2Scooter.clip, "pillion");
const s2Xichlo = C.computeSeat2World({ x: 10, y: 20, z: 0, r: 0 }, "xichlo");
assert.ok(s2Xichlo.y > 20 && Math.abs(s2Xichlo.z - 0.64) < 1e-6);
assert.equal(s2Xichlo.clip, "passenger");

const rid = C.makeRaceId(42, 4, 15, -30);
assert.ok(/^[a-zA-Z0-9_-]{1,32}$/.test(rid), rid);
assert.deepEqual(C.parseRaceId(rid), { seed: 42, count: 4, ox: 15, oy: -30 });

const route = C.buildRaceRoute({
  origin: { x: 0, y: 0 },
  landmarks: [
    { x: 50, y: 10, name: "Chợ" },
    { x: 10, y: 65, name: "Hồ" },
    { x: -70, y: 15, name: "Cầu" },
    { x: -20, y: -80, name: "Bến" },
  ],
  halfM: 220,
  count: 4,
  seed: 42,
});
assert.equal(route.length, 4);
assert.equal(route[3].isFinish, true);

// 3. coop.js runtime: pillion attach/detach on seat2, checkpoint race, emotes & group photo snap
function makeRigged(name = "fig") {
  const obj = new Group();
  obj.name = name;
  for (const n of ["hips", "spine", "head", "upperarm_L", "forearm_L", "upperarm_R", "forearm_R", "thigh_L", "shin_L", "thigh_R", "shin_R"]) {
    const b = new Bone();
    b.name = n;
    obj.add(b);
  }
  const ch = {
    object: obj,
    undo: null,
    layer: null,
    name: "idle",
    play(clip) { this.name = clip; },
    update() {},
    mixer: { update() {} },
  };
  obj.userData.char = ch;
  return { obj, ch };
}

const scene = new Group();
const seat2 = new Group();
seat2.position.set(0, 0.779, -0.673);
const vehObj = new Group();
vehObj.add(seat2);
scene.add(vehObj);

const { obj: meObj } = makeRigged("me");
const { obj: peerObj, ch: peerCh } = makeRigged("peerB");
const peerLab = new Group();
scene.add(meObj, peerObj, peerLab);

const sent = [], toasts = [];
const S = {
  myId: "aaaa0001",
  px: 0,
  py: 0,
  cellOff: [0, 0],
  netState: "on",
  el: null,
  me: meObj,
  C: { half_m: 220, landmarks: route },
  world: { scene, surface: () => 0, items: [] },
  live: { car: { v: { object: vehObj, spec: { id: "scooter", seats: { seat: "ride", seat2: "pillion" } }, seats: { seat: new Group(), seat2 } } } },
  peers: new Map([["bbbb0002", { id: "bbbb0002", name: "Bình", x: 1, y: 0, cx: 1, cy: 0, r: 0, g: peerObj, lab: peerLab }]]),
  room: { send(m) { sent.push(m); } },
  toast(msg) { toasts.push(msg); },
  kick() {},
};

const coop = C.createCoopManager(S);

// Pillion attach -> parented to seat2, seated = true, detach -> back on scene
coop.onRide({ t: "ride", a: "join", id: "bbbb0002", to: "aaaa0001", seat: 1 });
assert.equal(peerObj.parent, seat2);
assert.equal(peerObj.userData.seated, true);
assert.equal(coop.getState().attachedPillions.length, 1);

coop.frame(0.016);
assert.ok(Math.abs(peerLab.position.y - (0.779 + 1.55 + 0.2)) < 1e-4);

coop.onRide({ t: "ride", a: "leave", id: "bbbb0002" });
assert.equal(peerObj.parent, scene);
assert.equal(peerObj.userData.seated, false);
assert.equal(coop.getState().attachedPillions.length, 0);

// Emote + Snap pose
S.live.car = null;
coop.playEmote(0, { broadcast: true });
assert.deepEqual(sent.at(-1), { t: "emote", e: 0 });
coop.frame(0.016);
assert.notEqual(meObj.getObjectByName("upperarm_R").quaternion.x, 0, "local wave emote moves upperarm_R");

coop.onSnap({ t: "snap", id: "bbbb0002", name: "Bình", x: 1, y: 0 });
coop.frame(0.016);
assert.equal(S.peers.get("bbbb0002").emote.idx, 6);
assert.ok(typeof peerCh.layer === "function", "remote peer sets char.layer for emote");
assert.ok(toasts.some((m) => m.includes("Bình")));

// Checkpoint race: ask -> accept -> step all checkpoints -> win
coop.onRace({ t: "race", a: "ask", from: "bbbb0002", name: "Bình", id: rid, n: 4 });
assert.ok(coop.getState().pendingInvite);
assert.equal(coop.onKey("y"), true);
assert.equal(sent.at(-1).a, "yes");
const race = coop.getState().activeRace;
assert.ok(race && race.checkpoints.length === 4);

for (const cp of race.checkpoints) {
  S.px = cp.x;
  S.py = cp.y;
  coop.frame(0.016);
}
assert.equal(sent.filter((m) => m.t === "race" && m.a === "cp").length, 4);
assert.equal(race.winner, "me");
assert.ok(toasts.some((m) => m.includes("won")));

coop.dispose();
console.log("net routing and coop manager ok");
"""
        out = run_node(script)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    def test_no_raw_key_checks_in_coop_and_net(self):
        for rel in ("web/js/ext/game/coop.js", "web/js/ext/game/net.js"):
            src = (ROOT / rel).read_text(encoding="utf-8")
            self.assertNotRegex(src, r'e\.key(?:\.toLowerCase\(\))? [!=]==? "[a-z]"', rel)


if __name__ == "__main__":
    unittest.main()
