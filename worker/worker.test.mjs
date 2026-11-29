// Worker logic (phase G0): accounts against a real SQLite (node:sqlite behind a D1-shaped wrapper, the migration as
// written), the presence rooms with fake sockets, message validation, rate limits and origin checks.
// Run: node worker/worker.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import * as A from "./auth.js";
import * as P from "./presence.js";
import worker from "./index.js";

// --- a D1-shaped wrapper over node:sqlite ---------------------------------------------------------------------------
function d1() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("./migrations/0001_players.sql", import.meta.url), "utf8"));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => db.prepare(sql).run(...args),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  return { db, prepare: (sql) => stmt(sql), batch: async (list) => { for (const s of list) await s.run(); } };
}
const ORIGIN = "https://atlasvn.online";
let clock = Date.UTC(2026, 10, 29);
function env0() { return { DB: d1(), PIN_PEPPER: "pepper-for-tests-0123456789abcdef", RESEND_API_KEY: "k", GAME_MAIL_FROM: "a@b.c" }; }
const mails = [];
globalThis.fetch = async (url, init) => { mails.push({ url, body: JSON.parse(init.body) }); return new Response("{}"); };
async function call(env, action, body, { cookie = "", ip = "1.1.1.1", method = "POST" } = {}) {
  const req = new Request(`${ORIGIN}/api/auth/${action}`, {
    method, headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cookie, "CF-Connecting-IP": ip },
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });
  const res = await A.handleAuth(req, env, { waitUntil: (p) => p }, action, clock);
  const sc = res.headers.get("Set-Cookie") || "";
  return { status: res.status, body: await res.json(), cookie: sc.split(";")[0], setCookie: sc };
}
const look = "1a2b3", profile = { name: "Lan Anh", home: "DNA", look, consent: true };

// --- validation ---------------------------------------------------------------------------------------------------
assert.equal(A.cleanEmail("  Ab.C@Example.COM "), "ab.c@example.com");
for (const bad of ["", "a@b", "a b@c.de", "x".repeat(250) + "@a.com", 5, null]) assert.equal(A.cleanEmail(bad), null);
assert.equal(A.cleanPin("012345"), "012345");
for (const bad of ["12345", "1234567", "12a456", 123456]) assert.equal(A.cleanPin(bad), null);
for (const w of ["000000", "123456", "987654", "456789"]) assert.ok(A.weakPin(w), w);
for (const s of ["135790", "202611", "120934"]) assert.ok(!A.weakPin(s), s);
assert.equal(A.maskEmail("lan.anh@gmail.com"), "l•••@gmail.com");
assert.ok(A.sameHex("ab12", "ab12") && !A.sameHex("ab12", "ab13") && !A.sameHex("ab", "abcd"));
assert.equal(P.cleanName("  Lan   Anh "), "Lan Anh");
assert.equal(P.cleanName("Nguyễn Văn A"), "Nguyễn Văn A");
for (const bad of ["a", "x".repeat(21), "<b>hi</b>", "go to www.x", "http x", "a\u0000b", 7]) assert.equal(P.cleanName(bad), null, String(bad));
assert.equal(P.cleanLook("1a2b3"), "1a2b3");
assert.equal(P.cleanLook("1a2b3c4"), null);
assert.equal(P.cleanHome("HCM"), "HCM");
assert.equal(P.cleanHome("XX"), null);
// the 34 provinces match states.json
const states = JSON.parse(readFileSync(new URL("../web/data/states.json", import.meta.url), "utf8"));
assert.deepEqual([...P.PROVINCES].sort(), states.map((s) => s.abbr).sort());

// PBKDF2: deterministic per salt, different per salt and per pepper
const s1 = "11".repeat(16), s2 = "22".repeat(16);
const h1 = await A.hashPin("135790", s1, "p");
assert.equal(h1.length, 64);
assert.equal(h1, await A.hashPin("135790", s1, "p"));
assert.notEqual(h1, await A.hashPin("135790", s2, "p"));
assert.notEqual(h1, await A.hashPin("135790", s1, "q"));

// --- sign-up, sign-in, lockout, generic errors ----------------------------------------------------------------------
{
  const env = env0();
  let r = await call(env, "signup", { email: "Lan@Example.com", pin: "135790", ...profile });
  assert.equal(r.status, 200); assert.ok(r.body.created);
  assert.match(r.setCookie, /HttpOnly/); assert.match(r.setCookie, /Secure/); assert.match(r.setCookie, /SameSite=Lax/);
  assert.match(r.setCookie, /Max-Age=7776000/); assert.match(r.setCookie, /Path=\/api/);
  const row = env.DB.db.prepare("SELECT * FROM vnciv_players").get();
  assert.equal(row.email_lc, "lan@example.com");
  assert.notEqual(row.pin_hash, "135790"); assert.equal(row.pin_salt.length, 32);
  assert.equal(row.pin_hash, await A.hashPin("135790", row.pin_salt, env.PIN_PEPPER));
  // the session row holds only a hash of the token
  const tok = r.cookie.split("=")[1];
  const srow = env.DB.db.prepare("SELECT * FROM vnciv_sessions").get();
  assert.notEqual(srow.id_hash, tok); assert.equal(srow.id_hash, await A.sha256(tok));
  // me
  r = await call(env, "me", null, { cookie: `vnciv_s=${tok}`, method: "GET" });
  assert.equal(r.body.player.name, "Lan Anh"); assert.equal(r.body.player.email, "l•••@example.com");
  // the same generic message for: unknown email, wrong PIN, sign-up on an existing address
  const unknown = await call(env, "login", { email: "nobody@example.com", pin: "135790" });
  const wrong = await call(env, "login", { email: "lan@example.com", pin: "135791" });
  const again = await call(env, "signup", { email: "lan@example.com", pin: "246802", ...profile });
  assert.equal(unknown.status, 401); assert.equal(unknown.body.error, wrong.body.error); assert.equal(wrong.body.error, again.body.error);
  // 5 wrong PINs (2 so far) → locked: even the right PIN fails, with the same message
  for (let k = 0; k < 3; k++) await call(env, "login", { email: "lan@example.com", pin: "999990" }, { ip: `2.2.2.${k}` });
  r = await call(env, "login", { email: "lan@example.com", pin: "135790" }, { ip: "3.3.3.3" });
  assert.equal(r.status, 401); assert.equal(r.body.error, unknown.body.error);
  clock += A.LOCK_MS + 1000;
  r = await call(env, "login", { email: "lan@example.com", pin: "135790" }, { ip: "3.3.3.4" });
  assert.equal(r.status, 200, "unlocked after 15 minutes");
  // weak PIN and missing consent at sign-up
  assert.equal((await call(env, "signup", { email: "b@example.com", pin: "123456", ...profile })).status, 400);
  assert.equal((await call(env, "signup", { email: "b@example.com", pin: "135790", ...profile, consent: false })).body.error, (await call(env, "signup", { email: "c@example.com", pin: "135790", ...profile, consent: "yes" })).body.error);
  // bad profile
  assert.equal((await call(env, "signup", { email: "d@example.com", pin: "135790", ...profile, home: "ZZ" })).status, 400);
  // logout deletes the session
  const lo = await call(env, "logout", {}, { cookie: `vnciv_s=${tok}` });
  assert.match(lo.setCookie, /Max-Age=0/);
  r = await call(env, "me", null, { cookie: `vnciv_s=${tok}`, method: "GET" });
  assert.equal(r.body.player, null);
}

// --- rate limits ------------------------------------------------------------------------------------------------------
{
  const env = env0();
  let last;
  for (let k = 0; k < A.LIMITS.email[0] + 1; k++) last = await call(env, "login", { email: "x@example.com", pin: "135790" }, { ip: `9.9.${k}.1` });
  assert.equal(last.status, 429, "per-email limit");
  for (let k = 0; k < A.LIMITS.ip[0] + 1; k++) last = await call(env, "login", { email: `u${k}@example.com`, pin: "135790" }, { ip: "8.8.8.8" });
  assert.equal(last.status, 429, "per-IP limit");
  // keys are HMACs: no raw IP or email in the table
  const keys = env.DB.db.prepare("SELECT key FROM vnciv_rate").all().map((r) => r.key).join(" ");
  assert.ok(!keys.includes("8.8.8.8") && !keys.includes("example.com"));
  clock += 11 * 60e3;
  last = await call(env, "login", { email: "x@example.com", pin: "135790" }, { ip: "8.8.8.8" });
  assert.equal(last.status, 401, "windows reset");
}

// --- reset by code, delete account ----------------------------------------------------------------------------------
{
  const env = env0();
  await call(env, "signup", { email: "m@example.com", pin: "135790", ...profile });
  mails.length = 0;
  // unknown and known addresses get the same answer; only the known one gets mail
  const u = await call(env, "reset-request", { email: "zz@example.com" });
  const k = await call(env, "reset-request", { email: "m@example.com", lang: "vi" });
  assert.deepEqual(u.body, k.body); assert.equal(mails.length, 1);
  const code = mails[0].body.text.match(/\d{6}/)[0];
  assert.match(mails[0].body.subject, /Mã đặt lại PIN/);
  // the stored code is an HMAC, not the code
  assert.ok(!JSON.stringify(env.DB.db.prepare("SELECT * FROM vnciv_resets").all()).includes(code));
  const bad = code === "000000" ? "000001" : "000000";
  for (let i = 0; i < A.CODE_TRIES; i++) assert.equal((await call(env, "reset-confirm", { email: "m@example.com", code: bad, pin: "246813" }, { ip: `4.4.4.${i}` })).status, 400);
  assert.equal((await call(env, "reset-confirm", { email: "m@example.com", code, pin: "246813" }, { ip: "4.4.5.1" })).status, 400, "5 tries used up");
  clock += 61 * 60e3; mails.length = 0;
  await call(env, "reset-request", { email: "m@example.com" }, { ip: "5.5.5.5" });
  const code2 = mails[0].body.text.match(/\d{6}/)[0];
  clock += A.CODE_MS + 1;
  assert.equal((await call(env, "reset-confirm", { email: "m@example.com", code: code2, pin: "246813" }, { ip: "5.5.5.6" })).status, 400, "expired");
  mails.length = 0;
  await call(env, "reset-request", { email: "m@example.com" }, { ip: "5.5.5.7" });
  const code3 = mails[0].body.text.match(/\d{6}/)[0];
  const ok = await call(env, "reset-confirm", { email: "m@example.com", code: code3, pin: "246813" }, { ip: "5.5.5.8" });
  assert.equal(ok.status, 200);
  assert.equal((await call(env, "login", { email: "m@example.com", pin: "135790" }, { ip: "6.6.6.1" })).status, 401, "old PIN gone");
  const li = await call(env, "login", { email: "m@example.com", pin: "246813" }, { ip: "6.6.6.2" });
  assert.equal(li.status, 200);
  // delete needs the session and the PIN
  assert.equal((await call(env, "delete", { pin: "246813" })).status, 401);
  assert.equal((await call(env, "delete", { pin: "111119" }, { cookie: li.cookie, ip: "6.6.6.3" })).status, 401);
  const del = await call(env, "delete", { pin: "246813" }, { cookie: li.cookie, ip: "6.6.6.4" });
  assert.equal(del.status, 200);
  for (const t of ["vnciv_players", "vnciv_sessions", "vnciv_resets"]) assert.equal(env.DB.db.prepare(`SELECT count(*) n FROM ${t}`).get().n, 0, t);
  // missing secrets → accounts off, not a crash
  assert.equal((await call({ DB: env.DB }, "login", { email: "m@example.com", pin: "246813" })).status, 503);
}

// --- worker routing: origin check, assets pass-through ----------------------------------------------------------------
{
  const env = { ...env0(), ASSETS: { fetch: async () => new Response("asset") } };
  assert.equal(await (await worker.fetch(new Request(`${ORIGIN}/index.html`), env, {})).text(), "asset");
  const bad = await worker.fetch(new Request(`${ORIGIN}/api/auth/login`, { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" }), env, {});
  assert.equal(bad.status, 403);
  const none = await worker.fetch(new Request(`${ORIGIN}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }), env, {});
  assert.equal(none.status, 403, "no Origin header");
  const me = await worker.fetch(new Request(`${ORIGIN}/api/auth/me`), env, {});
  assert.equal(me.status, 200, "a same-origin GET without Origin");
  const wsNo = await worker.fetch(new Request(`${ORIGIN}/api/presence?room=hcm`, { headers: { Upgrade: "websocket" } }), env, {});
  assert.equal(wsNo.status, 403, "a WebSocket without Origin");
  const meEvil = await worker.fetch(new Request(`${ORIGIN}/api/auth/me`, { headers: { Origin: "https://evil.example" } }), env, {});
  assert.equal(meEvil.status, 403);
  assert.ok(P.originOk(new Request("http://localhost:8787/api/x", { headers: { Origin: "http://localhost:8787" } }), {}));
  assert.ok(P.originOk(new Request("https://vnciv.x.workers.dev/api/x", { headers: { Origin: "https://www.atlasvn.online" } }), {}));
  assert.ok(!P.originOk(new Request("https://atlasvn.online/api/x", { headers: { Origin: "http://localhost:8787" } }), {}));
  const text = await worker.fetch(new Request(`${ORIGIN}/api/auth/login`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "text/plain" }, body: "{}" }), env, {});
  assert.equal(text.status, 415, "JSON only (a cross-site form cannot post it)");
}

// --- presence: messages, rate limit, rooms ----------------------------------------------------------------------------
assert.deepEqual(P.parseClient(JSON.stringify({ t: "hello", name: "Lan", home: "HN", look: "12" })), { t: "hello", name: "Lan", home: "HN", look: "12" });
assert.deepEqual(P.parseClient(JSON.stringify({ t: "pos", x: 12.345, y: -3, r: 1.5 })), { t: "pos", x: 12.3, y: -3, r: 1.5 });
for (const bad of [{ t: "pos", x: 1e9, y: 0, r: 0 }, { t: "pos", x: "1", y: 0, r: 0 }, { t: "emote", e: 99 }, { t: "greet", g: -1 },
  { t: "chat", text: "hi" }, { t: "hello", name: "<x>", home: "HN", look: "1" }, [1], "x"]) assert.equal(P.parseClient(JSON.stringify(bad)), null);
assert.equal(P.parseClient("{".repeat(400)), null, "too long");
{
  const a = {};
  let n = 0;
  for (let k = 0; k < 40; k++) if (P.allow(a, 1000)) n++;
  assert.equal(n, 16, "burst");
  assert.ok(P.allow(a, 1200), "refills");
}
assert.deepEqual(P.totals({ hcm: { n: 2, homes: { HCM: 1, HN: 1 }, at: 0 }, hn: { n: 1, homes: { HN: 1 }, at: 0 }, dn: { n: 5, homes: {}, at: -1e9 } }, 1000),
  { total: 3, rooms: { hcm: 2, hn: 1 }, provinces: { HCM: 1, HN: 2 } });

// fake DO state + sockets
function fakeState() {
  const socks = [], store = new Map();
  return { socks, acceptWebSocket: (s) => socks.push(s), getWebSockets: () => socks.filter((s) => s.readyState !== 3),
    storage: { get: async (k) => store.get(k), put: async (k, v) => store.set(k, v) } };
}
function sock(state) {
  const s = { readyState: 1, sent: [], att: null, send(m) { this.sent.push(JSON.parse(m)); }, close() { this.readyState = 3; },
    serializeAttachment(a) { this.att = structuredClone(a); }, deserializeAttachment() { return structuredClone(this.att); } };
  state.acceptWebSocket(s);
  s.serializeAttachment({ id: Math.random().toString(36).slice(2, 10), room: "hcm" });
  return s;
}
{
  const cstate = fakeState(), counter = new P.Counter(cstate);
  const env = { COUNTER: { idFromName: () => "g", get: () => ({ fetch: (u, init) => counter.fetch(new Request(u, init)) }) } };
  const st = fakeState(), room = new P.Room(st, env);
  const a = sock(st), b = sock(st), c = sock(st);
  await room.webSocketMessage(a, JSON.stringify({ t: "hello", name: "An", home: "HN", look: "1" }));
  await room.webSocketMessage(b, JSON.stringify({ t: "hello", name: "Bình", home: "HCM", look: "2" }));
  assert.equal(a.sent.at(-1).t, "join"); assert.equal(a.sent.at(-1).p.name, "Bình");
  assert.equal(b.sent[0].t, "welcome"); assert.equal(b.sent[0].peers[0].name, "An");
  // c never said hello: nothing relayed from it, nothing sent to it
  await room.webSocketMessage(c, JSON.stringify({ t: "emote", e: 1 }));
  assert.ok(!a.sent.some((m) => m.t === "emote"));
  assert.equal(c.sent.length, 0);
  // near / far relay
  await room.webSocketMessage(b, JSON.stringify({ t: "pos", x: 100, y: 0, r: 0 }));
  assert.equal(a.sent.at(-1).t, "pos");
  const before = a.sent.length;
  await room.webSocketMessage(b, JSON.stringify({ t: "pos", x: 3000, y: 0, r: 0 }));
  await room.webSocketMessage(b, JSON.stringify({ t: "greet", g: 2 }));
  assert.equal(a.sent.length, before, "far away: not relayed");
  await room.webSocketMessage(b, JSON.stringify({ t: "pos", x: 50, y: 0, r: 0 }));
  await room.webSocketMessage(b, JSON.stringify({ t: "greet", g: 2 }));
  assert.deepEqual(a.sent.at(-1), { t: "greet", id: b.att.id, g: 2 });
  // free text is dropped
  await room.webSocketMessage(b, JSON.stringify({ t: "chat", text: "hello" }));
  assert.ok(!a.sent.some((m) => m.text));
  // counter: numbers only
  let cnt = await (await counter.fetch(new Request("https://counter/"))).json();
  assert.deepEqual(cnt, { total: 2, rooms: { hcm: 2 }, provinces: { HN: 1, HCM: 1 } });
  assert.ok(!JSON.stringify(cstate.storage).includes("Bình"));
  // leave
  await room.webSocketClose(b);
  assert.equal(a.sent.at(-1).t, "leave");
  cnt = await (await counter.fetch(new Request("https://counter/"))).json();
  assert.equal(cnt.total, 1);
  // flooding closes the socket
  for (let k = 0; k < 100; k++) await room.webSocketMessage(a, JSON.stringify({ t: "pos", x: 1, y: 1, r: 0 }));
  assert.equal(a.readyState, 3, "closed for flooding");
  // the counter refuses junk
  assert.equal((await counter.fetch(new Request("https://counter/r", { method: "POST", body: JSON.stringify({ room: "evil", n: 1 }) }))).status, 400);
}
console.log("worker tests ok");
