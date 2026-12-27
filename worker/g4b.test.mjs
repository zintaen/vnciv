// G4b server rules: room sharding (Counter.pick, caps, the global count summing shards, the Worker's spill), co-op
// parties (worker/party.js: codes, create/join, members, leader-only trips, emotes, flooding, rate limits, origin) and
// the "Hỏi thêm" NPC behind its flag (worker/ask.js: 503 while off, validation, limits, citations, grounding).
// Run: node worker/g4b.test.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import * as P from "./presence.js";
import * as PT from "./party.js";
import * as ASK from "./ask.js";
import { LIMITS } from "./auth.js";
import W from "./index.js";
const worker = { fetch: (req, env, ctx) => W.fetch(req, { ONLINE: "1", ...env }, ctx) }; // (with playing together on: web/js/ext/game/online.js)

function d1() {
  const db = new DatabaseSync(":memory:");
  for (const f of readdirSync(new URL("./migrations/", import.meta.url)).filter((f) => f.endsWith(".sql")).sort()) db.exec(readFileSync(new URL(`./migrations/${f}`, import.meta.url), "utf8"));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => db.prepare(sql).run(...args),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  return { db, prepare: (sql) => stmt(sql) };
}
const ORIGIN = "https://atlasvn.online", PEPPER = "pepper-for-tests-0123456789abcdef";
const Q = JSON.parse(readFileSync(new URL("../web/data/game/quests.json", import.meta.url), "utf8"));
const I = JSON.parse(readFileSync(new URL("../web/data/indicators.json", import.meta.url), "utf8"));
const logged = [];
for (const k of ["log", "info", "warn", "error"]) { const o = console[k]; console[k] = (...a) => { logged.push(a.join(" ")); if (k === "error") o(...a); }; }
globalThis.WebSocketPair = function () { this.a = {}; this.b = { readyState: 1, serializeAttachment(a) { this.att = structuredClone(a); }, deserializeAttachment() { return structuredClone(this.att); } }; };

function fakeState() {
  const socks = [], store = new Map();
  return { socks, acceptWebSocket: (s) => socks.push(s), getWebSockets: () => socks.filter((s) => s.readyState !== 3),
    storage: { get: async (k) => store.get(k), put: async (k, v) => store.set(k, v) } };
}
function sock(state, att) {
  const s = { readyState: 1, sent: [], att: null, send(m) { this.sent.push(JSON.parse(m)); }, close() { this.readyState = 3; },
    serializeAttachment(a) { this.att = structuredClone(a); }, deserializeAttachment() { return structuredClone(this.att); } };
  state.acceptWebSocket(s);
  s.serializeAttachment(att);
  return s;
}
const msg = (o) => JSON.stringify(o);

// --- sharding: names, caps ----------------------------------------------------------------------------------------------
assert.equal(P.roomKey("hcm", 0), "hcm");
assert.equal(P.roomKey("hcm", 3), "hcm~3");
assert.deepEqual(P.parseRoom("hcm~3"), { scene: "hcm", shard: 3 });
assert.deepEqual(P.parseRoom("hn"), { scene: "hn", shard: 0 });
for (const bad of ["hcm~0", "hcm~8", "hcm~99", "nowhere", "hcm~1~2", "HCM", "", null, 5]) assert.equal(P.parseRoom(bad), null, String(bad));
assert.equal(P.capOf({}), 120);
assert.equal(P.capOf({ ROOM_CAP: "2" }), 2);
for (const v of ["0", "500", "x", "-3"]) assert.equal(P.capOf({ ROOM_CAP: v }), 120, `cap ${v} ignored`);

// --- sharding: the Counter picks ---------------------------------------------------------------------------------------
{
  const st = fakeState(), c = new P.Counter(st);
  const pick = async (b) => (await (await c.fetch(new Request("https://counter/pick", { method: "POST", body: msg({ scene: "hcm", cap: 2, ...b }) }))).json()).shard;
  assert.equal(await pick({}), 0);
  assert.equal(await pick({}), 0, "the first shard fills first");
  assert.equal(await pick({}), 1, "cap 2: the third player spills into shard 1");
  assert.equal(await pick({}), 1);
  assert.equal(await pick({}), 2);
  // a room reports its real number: shard 0 has one place again → least full open shard
  await c.fetch(new Request("https://counter/r", { method: "POST", body: msg({ room: "hcm", n: 0, homes: {} }) }));
  assert.equal(await pick({}), 0, "least full open shard");
  assert.equal(await pick({ pref: 2 }), 2, "a party member's shard with room");
  assert.equal(await pick({ pref: 7 }), 0, "a preferred shard nobody is in opens nothing (only a hint)");
}
{
  // pref: a party member's shard wins while it has room
  const c = new P.Counter(fakeState()), pick = async (b) => (await (await c.fetch(new Request("https://counter/pick", { method: "POST", body: msg({ scene: "hn", cap: 3, ...b }) }))).json()).shard;
  for (let i = 0; i < 3; i++) await pick({});
  assert.equal(await pick({}), 1);
  assert.equal(await pick({ pref: 1 }), 1, "kept with the party");
  assert.equal(await pick({ pref: 0 }), 1, "shard 0 is full: not forced");
  // every shard full → null
  const full = new P.Counter(fakeState()), pf = async () => (await (await full.fetch(new Request("https://counter/pick", { method: "POST", body: msg({ scene: "dn", cap: 1 }) }))).json()).shard;
  for (let i = 0; i < P.MAX_SHARDS; i++) assert.equal(await pf(), i);
  assert.equal(await pf(), null, "all shards full");
  // junk
  assert.equal(await (await full.fetch(new Request("https://counter/pick", { method: "POST", body: msg({ scene: "evil" }) }))).json().then((x) => x.shard), null);
  // a shard that said "full" is skipped
  const f2 = new P.Counter(fakeState());
  assert.equal((await (await f2.fetch(new Request("https://counter/pick", { method: "POST", body: msg({ scene: "hcm", cap: 120, full: 0 }) }))).json()).shard, 1);
}
{
  // the global counter sums shards into their scene; reports from shards are accepted, junk refused
  const c = new P.Counter(fakeState());
  const rep = (room, n, homes = {}) => c.fetch(new Request("https://counter/r", { method: "POST", body: msg({ room, n, homes }) }));
  assert.equal((await rep("hcm", 2, { HCM: 2 })).status, 200);
  assert.equal((await rep("hcm~1", 3, { HN: 3 })).status, 200);
  assert.equal((await rep("hn~2", 1, { HN: 1 })).status, 200);
  for (const bad of ["hcm~9", "evil~1", "hcm~0"]) assert.equal((await rep(bad, 1)).status, 400, bad);
  assert.deepEqual(await (await c.fetch(new Request("https://counter/"))).json(), { total: 6, rooms: { hcm: 5, hn: 1 }, provinces: { HCM: 2, HN: 4 } });
}
// --- sharding: the room keeps its cap and says its shard --------------------------------------------------------------------
{
  const st = fakeState(), room = new P.Room(st, { ROOM_CAP: "2" });
  const ws = (r = "hcm~1", ip = "9.9.9.9") => new Request(`https://x/api/presence?room=${r}`, { headers: { Upgrade: "websocket", "CF-Connecting-IP": ip } });
  await room.fetch(ws()).catch(() => {}); // node's Response refuses 101; the socket is accepted before that
  await room.fetch(ws("hcm~1", "9.9.9.8")).catch(() => {});
  assert.equal(st.socks.length, 2);
  assert.equal((await room.fetch(ws("hcm~1", "9.9.9.7"))).status, 503, "ROOM_CAP=2: the third is refused");
  assert.equal((await new P.Room(fakeState(), {}).fetch(ws("hcm~42"))).status, 400, "a bad room key");
  const a = sock(st, { id: "aa", room: "hcm~1" });
  await room.webSocketMessage(a, msg({ t: "hello", name: "An", home: "HN", look: "1" }));
  assert.equal(a.sent[0].t, "welcome"); assert.equal(a.sent[0].shard, 1);
}
// --- sharding: the Worker spills to the next shard when a room is full -------------------------------------------------------
{
  const counter = new P.Counter(fakeState()), seen = [];
  const env = {
    COUNTER: { idFromName: () => "g", get: () => ({ fetch: (u, i) => counter.fetch(new Request(u, i)) }) },
    ROOM: { idFromName: (k) => k, get: (k) => ({ fetch: async (r) => { seen.push([k, new URL(r.url).searchParams.get("room")]); return new Response(k === "hcm" ? "room full" : "ok", { status: k === "hcm" ? 503 : 200 }); } }) },
  };
  const req = (q) => new Request(`${ORIGIN}/api/presence?room=hcm${q}`, { headers: { Upgrade: "websocket", Origin: ORIGIN } });
  const res = await worker.fetch(req(""), env, {});
  assert.equal(res.status, 200);
  assert.deepEqual(seen, [["hcm", "hcm"], ["hcm~1", "hcm~1"]], "full shard 0 → shard 1, the room told its own key");
  seen.length = 0;
  await worker.fetch(req("&pref=1"), env, {});
  assert.deepEqual(seen[0], ["hcm~1", "hcm~1"], "pref keeps a party together");
  seen.length = 0;
  await worker.fetch(req("&pref=99"), env, {});
  assert.ok(seen.length >= 1 && seen.every(([k]) => P.parseRoom(k)), "a bad pref is ignored");
  assert.equal((await worker.fetch(new Request(`${ORIGIN}/api/presence?room=hcm`, { headers: { Upgrade: "websocket", Origin: "https://evil.example" } }), env, {})).status, 403);
}
{
  // review fix: refused handshakes never fill a scene. Picks are pending (30 s), a report replaces them, and the Worker
  // limits sockets per IP before it asks the Counter.
  const counter = new P.Counter(fakeState()), db = d1();
  await counter.load();
  const pick = async (b = {}, now) => counter.pick({ scene: "c50-50", cap: 120, ...b }, now ?? Date.now());
  for (let i = 0; i < 8 * 120; i++) await pick({}, 1000);
  assert.equal(await pick({}, 1000), null, "a burst of picks still fills the shards for a moment");
  assert.equal(await pick({}, 1000 + P.PICK_MS), 0, "abandoned picks expire");
  await counter.fetch(new Request("https://counter/r", { method: "POST", body: msg({ room: "c50-50", n: 3, homes: { HN: 3 } }) }));
  assert.equal(counter.pending["c50-50"], undefined, "a report replaces the room's pending picks");
  const env = {
    DB: db, PIN_PEPPER: PEPPER,
    COUNTER: { idFromName: () => "g", get: () => ({ fetch: (u, i) => counter.fetch(new Request(u, i)) }) },
    ROOM: { idFromName: (k) => k, get: () => ({ fetch: async () => new Response("too many connections", { status: 429 }) }) },
  };
  const req = (ip) => new Request(`${ORIGIN}/api/presence?room=c50-50`, { headers: { Upgrade: "websocket", Origin: ORIGIN, "CF-Connecting-IP": ip } });
  let last;
  // the IP limit counts in fixed windows of the wall clock: pin it, or a slow run that crosses a window edge resets the count
  const realNow = Date.now, t0 = realNow();
  Date.now = () => t0;
  try {
    for (let i = 0; i < 8 * 120; i++) last = await worker.fetch(req("6.6.6.1"), env, {});
  } finally {
    Date.now = realNow;
  }
  assert.equal(last.status, 429, "one IP is limited before the Counter");
  assert.equal(Object.values(counter.pending).flat().length, LIMITS.room_ip[0], "only the allowed sockets were picked");
  env.ROOM.get = () => ({ fetch: async () => new Response("ok") });
  assert.equal((await worker.fetch(req("7.7.7.7"), env, {})).status, 200, "a real player still gets in");
  // stale rooms are pruned when any room reports
  counter.rooms["hn~3"] = { n: 5, homes: {}, at: Date.now() - 6 * 60e3 };
  await counter.fetch(new Request("https://counter/r", { method: "POST", body: msg({ room: "hn", n: 1, homes: { HN: 1 } }) }));
  assert.equal(counter.rooms["hn~3"], undefined, "a room silent for over 5 min is dropped");
}

// --- parties: messages ------------------------------------------------------------------------------------------------------
const leg = Q.legs.find((l) => l[2] === "hn" || l[3] === "hn"), legTo = leg[2] === "hn" ? leg[3] : leg[2];
assert.deepEqual(PT.parseParty(msg({ t: "where", scene: "hn", shard: 2 })), { t: "where", scene: "hn", shard: 2 });
assert.deepEqual(PT.parseParty(msg({ t: "trip", leg: leg[0] })), { t: "trip", leg: leg[0] });
assert.deepEqual(PT.parseParty(msg({ t: "stop", i: 3 })), { t: "stop", i: 3 }); // C13 guide mode: an index only
assert.deepEqual(PT.parseParty(msg({ t: "stop", i: -1 })), { t: "stop", i: -1 });
for (const bad of [{ t: "stop", i: 64 }, { t: "stop", i: -2 }, { t: "stop", i: 1.5 }, { t: "stop", i: "3" }, { t: "stop", name: "x" }]) assert.equal(PT.parseParty(msg(bad)), null, msg(bad));
for (const bad of [{ t: "where", scene: "evil", shard: 0 }, { t: "where", scene: "hn", shard: 8 }, { t: "where", scene: "hn", shard: "1" },
  { t: "trip", leg: "teleport-anywhere" }, { t: "emote", e: 8 }, { t: "chat", text: "hi" }, { t: "hello", name: "<script>", home: "HN", look: "1" },
  { t: "hello", name: "An", home: "XX", look: "1" }, [1]]) assert.equal(PT.parseParty(msg(bad)), null, msg(bad));
assert.equal(PT.parseParty("{".repeat(400)), null);
assert.equal(PT.cleanCode("ABC234"), "ABC234");
for (const bad of ["abc234", "ABC23", "ABC2345", "ABC10O", "ABCD I", 7]) assert.equal(PT.cleanCode(bad), null, String(bad));
for (let i = 0; i < 200; i++) assert.ok(PT.cleanCode(PT.newCode()));

// --- parties: create / join / full ------------------------------------------------------------------------------------------
{
  const st = fakeState(), party = new PT.Party(st, {});
  const ws = (op, code = "ABC234") => new Request(`https://party/?op=${op}&code=${code}`, { headers: { Upgrade: "websocket" } });
  assert.equal((await party.fetch(ws("join"))).status, 404, "no such party (nobody in it)");
  await party.fetch(ws("create")).catch(() => {});
  assert.equal(st.socks.length, 1);
  assert.equal((await party.fetch(ws("create"))).status, 409, "a code in use cannot be created again");
  for (let i = 0; i < 3; i++) await party.fetch(ws("join")).catch(() => {});
  assert.equal(st.socks.length, PT.PARTY_MAX);
  assert.equal((await party.fetch(ws("join"))).status, 503, "full at 4");
  assert.equal((await party.fetch(ws("delete"))).status, 400);
  assert.equal((await party.fetch(ws("join", "bad"))).status, 400);
}
// --- parties: members, where, emotes, trips, leader, flooding -----------------------------------------------------------------
{
  const st = fakeState(), party = new PT.Party(st, {});
  const a = sock(st, { id: "a1", code: "ABC234", j: 1 }), b = sock(st, { id: "b2", code: "ABC234", j: 2 }), c = sock(st, { id: "c3", code: "ABC234", j: 3 });
  await party.webSocketMessage(a, msg({ t: "hello", name: "An", home: "HN", look: "1" }));
  await party.webSocketMessage(b, msg({ t: "hello", name: "Bình", home: "HCM", look: "2" }));
  let s = b.sent.at(-1);
  assert.equal(s.t, "party"); assert.equal(s.code, "ABC234"); assert.equal(s.you, "b2"); assert.equal(s.lead, "a1");
  assert.deepEqual(s.members.map((m) => m.name), ["An", "Bình"]);
  // c never said hello: not listed, gets nothing, can do nothing
  assert.equal(c.sent.length, 0);
  await party.webSocketMessage(c, msg({ t: "emote", e: 1 }));
  assert.ok(!a.sent.some((m) => m.t === "emote"));
  // where: everyone sees everyone's scene (the mini map), across scenes
  await party.webSocketMessage(a, msg({ t: "where", scene: "hn", shard: 0 }));
  await party.webSocketMessage(b, msg({ t: "where", scene: "hcm", shard: 1 }));
  s = a.sent.at(-1);
  assert.deepEqual(s.members.map((m) => [m.id, m.scene, m.shard]), [["a1", "hn", 0], ["b2", "hcm", 1]]);
  // emotes go to the others
  await party.webSocketMessage(b, msg({ t: "emote", e: 3 }));
  assert.deepEqual(a.sent.at(-1), { t: "emote", id: "b2", e: 3 });
  // free text is dropped
  await party.webSocketMessage(b, msg({ t: "chat", text: "my phone is 0900" }));
  assert.ok(!JSON.stringify(a.sent).includes("0900"));
  // trips: only the leader, only from the leader's scene, at most one per TRIP_GAP_MS
  const legB = Q.legs.find((l) => l[2] === "hcm" || l[3] === "hcm");
  await party.webSocketMessage(b, msg({ t: "trip", leg: legB[0] }));
  assert.ok(!a.sent.some((m) => m.t === "trip"), "not the leader (a leg from the member's own scene)");
  const away = Q.legs.find((l) => l[2] !== "hn" && l[3] !== "hn");
  await party.webSocketMessage(a, msg({ t: "trip", leg: away[0] }));
  assert.ok(!b.sent.some((m) => m.t === "trip"), "a leg that does not leave the leader's scene");
  await party.webSocketMessage(a, msg({ t: "trip", leg: leg[0] }));
  assert.deepEqual(b.sent.at(-1), { t: "trip", leg: leg[0], from: "hn", to: legTo, by: "a1" });
  assert.ok(!a.sent.some((m) => m.t === "trip"), "not echoed to the leader");
  const nTrips = b.sent.filter((m) => m.t === "trip").length;
  await party.webSocketMessage(a, msg({ t: "trip", leg: leg[0] }));
  assert.equal(b.sent.filter((m) => m.t === "trip").length, nTrips, "too soon after the last trip");
  // C13 guide mode: the leader's stop reaches the others with the leader's scene; a member's is dropped
  await party.webSocketMessage(b, msg({ t: "stop", i: 2 }));
  assert.ok(!a.sent.some((m) => m.t === "stop"), "not the leader");
  await party.webSocketMessage(a, msg({ t: "stop", i: 2 }));
  assert.deepEqual(b.sent.at(-1), { t: "stop", i: 2, scene: "hn", by: "a1" });
  assert.ok(!a.sent.some((m) => m.t === "stop"), "not echoed to the leader");
  // the leader leaves: the next earliest leads
  await party.webSocketClose(a);
  assert.equal(b.sent.at(-1).lead, "b2");
  assert.deepEqual(b.sent.at(-1).members.map((m) => m.id), ["b2"]);
  // flooding closes the socket
  for (let k = 0; k < 100; k++) await party.webSocketMessage(b, msg({ t: "where", scene: "hn", shard: 0 }));
  assert.equal(b.readyState, 3, "closed for flooding");
}
// --- parties: the Worker route (origin, rate limit, op built server-side, create retries a taken code) -------------------------
{
  const calls = [];
  const env = { DB: d1(), PIN_PEPPER: PEPPER,
    PARTY: { idFromName: (c) => c, get: (c) => ({ fetch: async (r) => { calls.push(new URL(r.url).search); return new Response(calls.length === 1 ? "taken" : "ok", { status: calls.length === 1 ? 409 : 200 }); } }) } };
  const req = (q, h = {}) => new Request(`${ORIGIN}/api/party${q}`, { headers: { Upgrade: "websocket", Origin: ORIGIN, "CF-Connecting-IP": "5.5.5.5", ...h } });
  assert.equal((await worker.fetch(req("?new=1"), env, {})).status, 200);
  assert.equal(calls.length, 2, "a taken code: a new one is drawn");
  assert.match(calls[1], /^\?op=create&code=[A-Z2-9]{6}$/);
  assert.notEqual(calls[0], calls[1]);
  calls.length = 1; // (the stub answers 200 from now on)
  const r2 = await worker.fetch(req("?code=ABC234&op=create"), env, {});
  assert.equal(r2.status, 200); assert.equal(calls.at(-1), "?op=join&code=ABC234", "the client cannot choose the op");
  assert.equal((await worker.fetch(req("?code=abc"), env, {})).status, 400);
  assert.equal((await worker.fetch(req("?code=ABC234", { Origin: "https://evil.example" }), env, {})).status, 403);
  assert.equal((await worker.fetch(new Request(`${ORIGIN}/api/party?code=ABC234`, { headers: { Origin: ORIGIN } }), env, {})).status, 400, "not a WebSocket");
  assert.equal((await worker.fetch(req("?code=ABC234"), { PARTY: env.PARTY }, {})).status, 503, "no D1: no rate limits, no parties");
  let last = 0;
  for (let i = 0; i < LIMITS.party_ip[0] + 2; i++) last = (await worker.fetch(req("?code=ABC234", { "CF-Connecting-IP": "6.6.6.6" }), env, {})).status;
  assert.equal(last, 429, "rate-limited per IP");
  assert.equal((await worker.fetch(req("?code=ABC234", { "CF-Connecting-IP": "6.6.6.7" }), env, {})).status, 200, "another address is not");
}

// --- "Hỏi thêm": off by default -----------------------------------------------------------------------------------------------
{
  const post = (body, h = {}) => new Request(`${ORIGIN}/api/ask`, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, ...h }, body: msg(body) });
  for (const env of [{}, { ASK_ENABLED: "" }, { ASK_ENABLED: "1" }, { ASK_ENABLED: "1", ASK_PROVIDER: "anthropic" }]) {
    const r = await worker.fetch(post({ scene: "hn", topic: "population" }), { DB: d1(), PIN_PEPPER: PEPPER, ...env }, {});
    assert.equal(r.status, 503, msg(env));
    assert.deepEqual(await r.json(), { ok: false, error: "chưa bật", enabled: false });
  }
  assert.equal((await worker.fetch(new Request(`${ORIGIN}/api/ask`), {}, {})).status, 503, "GET: off too");
  assert.equal((await worker.fetch(post({}, { Origin: "https://evil.example" }), {}, {})).status, 403, "origin first");
  assert.deepEqual(Object.keys(ASK.PROVIDERS), [], "no provider is wired");
  const cfg = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  assert.match(cfg, /"ASK_ENABLED": ""/, "the flag ships off");
}
// --- "Hỏi thêm": the rules once a provider exists (a fake one here) ---------------------------------------------------------------
{
  let asked = null, reply = "";
  const fake = { test: async (p) => { asked = p; return reply; } };
  const env = { DB: d1(), PIN_PEPPER: PEPPER, ASK_ENABLED: "1", ASK_PROVIDER: "test" };
  const ask = async (body, { ip = "3.3.3.3", type = "application/json", method = "POST", raw } = {}) => {
    const r = await ASK.handleAsk(new Request(`${ORIGIN}/api/ask`, { method, headers: { "Content-Type": type, "CF-Connecting-IP": ip }, body: method === "POST" ? raw ?? msg(body) : undefined }), env, {}, Date.now(), fake);
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const hn = { population: { value: Math.round(I.indicators.population.values.HN * 1000), year: I.indicators.population.year } };
  reply = `Hà Nội có ${hn.population.value.toLocaleString("vi-VN")} người năm ${hn.population.year}.`;
  let r = await ask({ scene: "hn", topic: "population" });
  assert.equal(r.status, 200); assert.equal(r.body.answer, reply);
  assert.ok(r.body.facts.length && r.body.facts.every((f) => /^https:\/\//.test(f.url) && f.label), "every fact cites its source");
  assert.ok(asked.includes(String(hn.population.year)) && asked.includes("CHỈ dùng"), "the prompt holds the facts and the rule");
  reply = "Hà Nội có 99 triệu người.";
  r = await ask({ scene: "hn", topic: "population" }, { ip: "3.3.3.4" });
  assert.equal(r.body.answer, null, "a number the facts do not hold: the answer is dropped, the facts stay");
  assert.ok(r.body.facts.length);
  for (const bad of [{ scene: "evil", topic: "population" }, { scene: "hn", topic: "anything you like" }, { scene: "hn" }, {}, []]) assert.equal((await ask(bad, { ip: "3.3.3.5" })).status, 400, msg(bad));
  assert.equal((await ask({}, { type: "text/plain", ip: "3.3.3.6" })).status, 415);
  assert.deepEqual((await ask(null, { method: "GET", ip: "3.3.3.6" })).body, { ok: true, enabled: true, topics: ASK.TOPICS }, "on: the page may show the NPC");
  assert.equal((await ask(null, { method: "PUT", raw: "{}", ip: "3.3.3.6" })).status, 405);
  assert.equal((await ask(null, { raw: "x".repeat(400), ip: "3.3.3.6" })).status, 413);
  let last = 0;
  for (let i = 0; i < LIMITS.ask_ip[0] + 2; i++) last = (await ask({ scene: "dn", topic: "history" }, { ip: "3.3.3.9" })).status;
  assert.equal(last, 429, "per-IP limit");
  // a cached answer does not spend the daily budget (ask_all counts provider calls only)
  const spent = async () => (await env.DB.prepare("SELECT n FROM vnciv_rate WHERE key LIKE 'ask_all:%'").first()).n, before = await spent();
  globalThis.caches = { default: { match: async () => Response.json({ ok: true, answer: "cached" }), put: async () => {} } };
  try {
    asked = null;
    assert.equal((await ask({ scene: "hue", topic: "population" }, { ip: "3.3.4.1" })).body.answer, "cached");
    assert.equal(asked, null, "no provider call");
    assert.equal(await spent(), before, "the budget is unchanged");
  } finally { delete globalThis.caches; }
  // the topics are present-day facts (indicators.json, relics.json) for every scene's province, each cited
  for (const c of JSON.parse(readFileSync(new URL("../web/data/game/manifest.json", import.meta.url), "utf8")).cities) {
    const q = ASK.askFacts(c.id, "population", "en");
    assert.ok(q && q.facts.length === 1 && q.facts[0].url, c.id);
  }
  assert.equal(ASK.askFacts("hn", "weather"), null);
  const h = ASK.askFacts("hn", "history", "en");
  assert.ok(h.facts.length && h.facts.every((f) => /special national relic/.test(f.text) && f.url), "history: what the relics are");
  assert.ok(ASK.grounded("Năm 2025 có 8.857.500 người.", [{ text: "Dân số năm 2025: 8.857.500 người." }]));
  assert.ok(!ASK.grounded("Năm 2024 có 8.857.500 người.", [{ text: "Dân số năm 2025: 8.857.500 người." }]));
  assert.ok(!ASK.grounded("", []) && !ASK.grounded(null, []));
}
assert.ok(!logged.some((l) => /population|Hà Nội|0900|ABC234/.test(l)), `nothing about a question or a party is logged: ${logged.join(" | ")}`);
process.stdout.write("g4b worker tests ok\n");
