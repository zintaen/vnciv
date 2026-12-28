// Worker logic (phase G0): accounts against a real SQLite (node:sqlite behind a D1-shaped wrapper, the migration as
// written), the presence rooms with fake sockets, message validation, rate limits and origin checks.
// Run: node worker/worker.test.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as A from "./auth.js";
import * as P from "./presence.js";
import worker from "./index.js";
import * as PF from "./perf.js";
import * as S from "./save.js";
import { d1 } from "./local.mjs";

const ORIGIN = "https://atlasvn.online";
let clock = Date.UTC(2026, 10, 29);
function env0() { return { ONLINE: "1", DB: d1(), PIN_PEPPER: "pepper-for-tests-0123456789abcdef", RESEND_API_KEY: "k", GAME_MAIL_FROM: "a@b.c" }; }
const mails = [];
globalThis.fetch = async (url, init) => { mails.push({ url, body: JSON.parse(init.body) }); return new Response("{}"); };
// the page sends a derived key, never the PIN (net.js pinKey, 600,000 rounds: too slow here; the Worker sees 64 hex only)
export const keyOf = (pin) => createHash("sha256").update(`test|${pin}`).digest("hex");
async function call(env, action, body, { cookie = "", ip = "1.1.1.1", method = "POST", raw = false } = {}) {
  if (body && "pin" in body && !raw) { const { pin, ...rest } = body; body = { ...rest, key: keyOf(pin) }; }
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
assert.equal(A.cleanKey("ab".repeat(32)), "ab".repeat(32));
for (const bad of ["012345", "AB".repeat(32), "ab".repeat(31), 123456, null]) assert.equal(A.cleanKey(bad), null);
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
  assert.equal(row.pin_hash, await A.hashPin(keyOf("135790"), row.pin_salt, env.PIN_PEPPER));
  // the raw PIN is refused (owner: it never leaves the device), at sign-in, sign-up, reset and delete alike
  for (const [a, b] of [["login", {}], ["signup", profile], ["reset-confirm", { code: "123456" }]]) assert.equal((await call(env, a, { email: "lan@example.com", pin: "135790", ...b }, { raw: true })).status, 400, a);
  assert.equal((await call(env, "delete", { pin: "135790" }, { raw: true, cookie: r.cookie })).status, 400, "delete");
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
  // missing consent at sign-up (a weak PIN is the page's check: net.js weakPin)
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
  { t: "chat", text: 5 }, { t: "report", m: "x" }, { t: "block", k: ["ABC"] }, { t: "hello", name: "<x>", home: "HN", look: "1" }, [1], "x"]) assert.equal(P.parseClient(JSON.stringify(bad)), null);
assert.equal(P.parseClient("{".repeat(P.MAX_MSG + 1)), null, "too long");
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
// --- round 22 security: parallel guesses cannot skip the lockout or the reset-code tries --------------------------------
{
  const env = env0();
  assert.equal((await call(env, "signup", { email: "race@example.com", pin: "135790", ...profile }, { ip: "8.8.0.1" })).status, 200);
  const wrong = await Promise.all(Array.from({ length: 8 }, (_, i) => call(env, "login", { email: "race@example.com", pin: String(200000 + i) }, { ip: `8.8.1.${i}` })));
  assert.ok(wrong.every((r) => r.status === 401));
  assert.equal((await call(env, "login", { email: "race@example.com", pin: "135790" }, { ip: "8.8.2.1" })).status, 401, "8 parallel wrong PINs lock the account");
  // the lock answers like a wrong PIN and still blocks sign-up on that address (next email window, still locked)
  clock += A.LIMITS.email[1];
  assert.equal((await call(env, "signup", { email: "race@example.com", pin: "246813", ...profile }, { ip: "8.8.2.2" })).status, 401);
  clock += A.LOCK_MS;
  assert.equal((await call(env, "login", { email: "race@example.com", pin: "135790" }, { ip: "8.8.2.3" })).status, 200, "unlocked after LOCK_MS");

  const env2 = env0();
  assert.equal((await call(env2, "signup", { email: "rc@example.com", pin: "135790", ...profile }, { ip: "8.9.0.1" })).status, 200);
  mails.length = 0;
  await call(env2, "reset-request", { email: "rc@example.com" }, { ip: "8.9.0.2" });
  const code = mails.at(-1).body.text.match(/\d{6}/)[0], bad = code === "000001" ? "000002" : "000001";
  await Promise.all(Array.from({ length: 8 }, (_, i) => call(env2, "reset-confirm", { email: "rc@example.com", code: bad, pin: "246813" }, { ip: `8.9.1.${i}` })));
  assert.equal((await call(env2, "reset-confirm", { email: "rc@example.com", code, pin: "246813" }, { ip: "8.9.2.1" })).status, 400, "parallel bad codes use up the tries");
  mails.length = 0;
  clock += 3600e3; // past the hourly reset limits
  await call(env2, "reset-request", { email: "rc@example.com" }, { ip: "8.9.3.1" });
  const code2 = mails.at(-1).body.text.match(/\d{6}/)[0];
  assert.equal((await call(env2, "reset-confirm", { email: "rc@example.com", code: code2, pin: "246813" }, { ip: "8.9.5.1" })).status, 200);
}

// --- round 22 security: one IP cannot fill a room with sockets ---------------------------------------------------------
{
  const st = fakeState(), room = new P.Room(st, {});
  const tag = await P.ipTag("7.7.7.7");
  for (let i = 0; i < P.PER_IP; i++) sock(st).att.ip = tag;
  const wsReq = (ip) => new Request("https://x/api/presence?room=hcm", { headers: { Upgrade: "websocket", "CF-Connecting-IP": ip } });
  assert.equal((await room.fetch(wsReq("7.7.7.7"))).status, 429, "PER_IP sockets from one address");
  globalThis.WebSocketPair = function () { this.a = {}; this.b = { readyState: 1, serializeAttachment(a) { this.att = a; }, deserializeAttachment() { return this.att; } }; };
  const n = st.socks.length;
  await room.fetch(wsReq("7.7.7.8")).catch(() => {}); // node's Response refuses status 101; the socket is accepted before that
  assert.equal(st.socks.length, n + 1, "another address still gets in");
  assert.ok(!JSON.stringify(st.socks.at(-1).att).includes("7.7.7.8"), "the raw IP is not kept");
}
// --- round 22 security: an oversized body is refused without reading it all ------------------------------------------
{
  let pulled = 0;
  const big = new ReadableStream({ pull(c) { if (pulled >= 64) return c.close(); pulled++; c.enqueue(new Uint8Array(1 << 16).fill(32)); } });
  const req = new Request(`${ORIGIN}/api/auth/login`, { method: "POST", duplex: "half", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: big });
  assert.equal((await A.handleAuth(req, env0(), {}, "login", clock)).status, 413);
  assert.ok(pulled < 8, `stopped early (read ${pulled} of 64 chunks)`);
  assert.equal(await A.readCapped(new Request("https://x/", { method: "POST", body: "{\"a\":\"é\"}" }), 2048), '{"a":"é"}');
}
// --- round 22 security: an incomplete sign-up answers the same for a registered and a free address --------------------
{
  const env = env0();
  await call(env, "signup", { email: "known@example.com", pin: "135790", ...profile }, { ip: "8.7.0.1" });
  for (const [body, err] of [[{ pin: "246813" }, "consent"], [{ pin: "246813", consent: true, name: "x" }, "profile"]]) {
    const a = await call(env, "signup", { email: "known@example.com", ...body }, { ip: "8.7.1.1" });
    const b = await call(env, "signup", { email: "free@example.com", ...body }, { ip: "8.7.1.2" });
    assert.deepEqual([a.status, a.body], [b.status, b.body], err);
  }
}
// mail not configured: reset-request says so (no "a code is on its way" that never comes), the same for every address
{
  const env = { ...env0(), RESEND_API_KEY: "" };
  await call(env, "signup", { email: "nomail@example.com", pin: "135790", ...profile }, { ip: "8.6.0.1" });
  const a = await call(env, "reset-request", { email: "nomail@example.com" }, { ip: "8.6.0.2" });
  const b = await call(env, "reset-request", { email: "other@example.com" }, { ip: "8.6.0.3" });
  assert.equal(a.status, 503); assert.deepEqual(a.body, b.body);
}
// --- field performance counts (worker/perf.js) ----------------------------------------------------------------------
{
  const env = { ...env0(), PERF_KEY: "owner-key-0123456789" }, db = env.DB.db;
  const ctx = { waitUntil: (p) => p };
  const beacon = { mem: "4", cpu: "le8", vp: "phone", page: "game", fps: "15-30", lt: "1-5", heap: "250-500", rp: "6-12" };
  const post = (body, ip = "9.9.9.9", origin = ORIGIN) => worker.fetch(new Request(`${ORIGIN}/api/perf`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "Content-Type": "text/plain", Origin: origin, "CF-Connecting-IP": ip } }), env, ctx);
  const read = (auth, q = "?days=30") => worker.fetch(new Request(`${ORIGIN}/api/perf${q}`, { headers: auth ? { Authorization: `Bearer ${auth}` } : {} }), env, ctx);
  assert.equal((await post(beacon)).status, 204);
  assert.equal((await post(beacon, "9.9.9.8")).status, 204);
  // one row per field and bucket, a count per day: nothing else
  assert.deepEqual(db.prepare("SELECT field, n FROM vnciv_perf ORDER BY field").all().map((r) => [r.field, r.n]), Object.keys(beacon).sort().map((k) => [k, 2]));
  assert.deepEqual(Object.keys(db.prepare("SELECT * FROM vnciv_perf").get()).sort(), ["day", "field", "n", "value"]);
  // off the list: refused, nothing counted
  for (const bad of [{ ...beacon, fps: "60" }, { ...beacon, extra: "1" }, { ...beacon, ua: undefined, mem: undefined }, [beacon], "x", "{}", JSON.stringify(beacon).padEnd(600)]) assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await post(beacon, "9.9.9.9", "https://evil.example")).status, 403);
  // rate limit per IP
  let last = 0;
  for (let i = 0; i < 25; i++) last = (await post(beacon, "7.7.7.7")).status;
  assert.equal(last, 429);
  // the owner's read: no key set → 404, wrong key → 401, right key → totals
  assert.equal((await read(null)).status, 401);
  assert.equal((await read("wrong")).status, 401);
  const r = await read("owner-key-0123456789");
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.counts.fps["15-30"], 22); assert.equal(j.counts.heap["250-500"], 22);
  const h = await read("owner-key-0123456789", "?days=7&html=1");
  assert.ok((await h.text()).includes("<b>22</b>"));
  assert.equal((await worker.fetch(new Request(`${ORIGIN}/api/perf`), { ...env, PERF_KEY: "" }, ctx)).status, 404);
  // purge: rows older than KEEP_DAYS go
  db.prepare("INSERT INTO vnciv_perf VALUES ('2025-01-01', 'fps', 'ge50', 3)").run();
  assert.equal((await A.purge(env, Date.now())).perf, 1);
  assert.equal(PF.KEEP_DAYS, 180);
  // before migration 0003 is applied: no vnciv_perf table, the rest of the purge still runs
  db.prepare("DROP TABLE vnciv_perf").run();
  assert.equal((await A.purge(env, Date.now())).perf, 0);
}
// --- playing together switched off (web/js/ext/game/online.js), as shipped: a plain 503 before anything is touched ------------
{
  const env = { ...env0(), ONLINE: undefined, CHAT_REPORTS_TO: "x@y.z", COUNTER: null, ROOM: null }, n0 = mails.length;
  const ask = (path, init = {}) => worker.fetch(new Request(`${ORIGIN}/api/${path}`, { ...init, headers: { Origin: ORIGIN, "Content-Type": "application/json", ...init.headers } }), env, {});
  for (const p of ["presence?room=hcm", "presence/count", "party?new=1", "auth/me", "auth/signup", "auth/reset-request", "game/board", "game/start", "save"]) {
    const r = await ask(p);
    assert.equal(r.status, 503, p); assert.doesNotMatch(r.headers.get("Content-Type") || "", /json/, `${p}: the page takes it as "no server here"`);
  }
  for (const p of ["auth/login", "auth/delete"]) assert.notEqual((await ask(p, { method: "POST", body: "{}" })).status, 503, `${p}: an old account can still be deleted`);
  assert.notEqual((await ask("perf", { method: "POST", body: "{}" })).status, 503);
  env.DB.db.prepare("INSERT INTO vnciv_chat_reports (msg, sender_id, reporter_id, room, text, sent, at) VALUES ('m', 'a', 'b', 'r', 't', ?1, ?1)").run(Date.now());
  const mail = async (e) => { const w = []; await worker.scheduled({}, e, { waitUntil: (p) => w.push(p) }); await Promise.all(w); return mails.length - n0; };
  assert.equal(await mail(env), 0, "no report mail");
  assert.equal(await mail({ ...env, ONLINE: "1" }), 1, "(on: the mail goes)");
}
// --- G1: the scheduled purge removes only what is spent ---------------------------------------------------------------
{
  const env = env0(), db = env.DB.db, now = clock;
  db.prepare("INSERT INTO vnciv_sessions VALUES ('old', 'p1', ?), ('live', 'p1', ?)").run(now - 1, now + 1e6);
  db.prepare("INSERT INTO vnciv_resets VALUES ('p1', 'h', ?, 0), ('p2', 'h', ?, 0)").run(now - 1, now + 1e5);
  const w10 = Math.floor(now / 600e3), w60 = Math.floor(now / 3600e3);
  db.prepare("INSERT INTO vnciv_rate VALUES ('ip:a', ?, 3), ('ip:b', ?, 3), ('signup:c', ?, 1), ('signup:d', ?, 1)").run(w10 - 1, w10, w60 - 1, w60);
  assert.deepEqual(await A.purge(env, now), { sessions: 1, resets: 1, rate: 2, scores: 0, perf: 0, reports: 0 });
  assert.deepEqual(db.prepare("SELECT id_hash FROM vnciv_sessions").all().map((r) => r.id_hash), ["live"]);
  assert.deepEqual(db.prepare("SELECT key FROM vnciv_rate ORDER BY key").all().map((r) => r.key), ["ip:b", "signup:d"]);
  const waits = [];
  await worker.scheduled({}, env, { waitUntil: (p) => waits.push(p) }); await Promise.all(waits);
  assert.equal(await A.purge({}, now), null, "no database: nothing to do");
}
// --- cloud save (worker/save.js): sign-in required, ciphertext only, version check, size cap, deleted with the account --
{
  const env = env0(), db = env.DB.db;
  const save = (method, body, { cookie = "", ip = "8.8.8.8", raw } = {}) => worker.fetch(new Request(`${ORIGIN}/api/save`, {
    method, headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cookie, "CF-Connecting-IP": ip },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  }), env, { waitUntil: () => {} });
  const put = (base, data = "c2VhbGVk", extra = {}) => ({ data, salt: "ab".repeat(16), v: 2, base, ...extra });
  // auth required for every method
  for (const m of ["GET", "PUT", "DELETE"]) assert.equal((await save(m, m === "PUT" ? put(0) : undefined)).status, 401, m);
  const su = await call(env, "signup", { email: "cloud@example.com", pin: "246813", ...profile }, { ip: "8.8.8.1" });
  const ck = su.cookie, j = async (r) => [r.status, await r.json()];
  let [st, b] = await j(await save("GET", undefined, { cookie: ck }));
  assert.equal(st, 200); assert.equal(b.save, null); assert.match(b.share, /^[0-9a-f]{64}$/);
  assert.equal(b.share, (await j(await save("GET", undefined, { cookie: ck })))[1].share, "the share is stable per account");
  // first write (base 0), then only over the revision stored
  [st, b] = await j(await save("PUT", put(0), { cookie: ck })); assert.equal(st, 200); assert.equal(b.rev, 1);
  [st, b] = await j(await save("PUT", put(0), { cookie: ck })); assert.equal(st, 409); assert.equal(b.rev, 1, "a second first write loses");
  [st, b] = await j(await save("PUT", put(1, "bmV3ZXI="), { cookie: ck })); assert.equal(b.rev, 2);
  [st, b] = await j(await save("PUT", put(1), { cookie: ck })); assert.equal(st, 409); assert.equal(b.rev, 2, "a stale base loses");
  [, b] = await j(await save("GET", undefined, { cookie: ck }));
  assert.deepEqual({ ...b.save, at: 0 }, { data: "bmV3ZXI=", salt: "ab".repeat(16), v: 2, rev: 2, at: 0 });
  // the row holds the ciphertext and its four fields only: no email, name, home or look
  assert.deepEqual(Object.keys(db.prepare("SELECT * FROM vnciv_save").get()).sort(), ["at", "data", "player_id", "rev", "salt", "v"]);
  // shapes and the size cap
  for (const bad of [put(2, "not base64!"), put(2, ""), { ...put(2), salt: "xyz" }, { ...put(2), v: 0 }, { ...put(2), base: -1 }, { ...put(2), data: 5 }]) assert.equal((await save("PUT", bad, { cookie: ck })).status, 400, JSON.stringify(bad));
  assert.equal((await save("PUT", undefined, { cookie: ck, raw: "{bad" })).status, 400);
  assert.equal((await save("PUT", put(2, "A".repeat(S.MAX + 4)), { cookie: ck })).status, 400, "data over the cap");
  assert.equal((await save("PUT", put(2, "A".repeat(S.MAX + 4096)), { cookie: ck })).status, 413, "a body over the cap is not read");
  assert.equal((await save("PUT", put(2, "A".repeat(S.MAX)), { cookie: ck })).status, 200, "at the cap");
  assert.equal((await save("POST", put(3), { cookie: ck })).status, 405);
  // DELETE removes it; the next first write starts again at 1
  assert.equal((await save("DELETE", undefined, { cookie: ck })).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM vnciv_save").get().n, 0);
  assert.equal((await save("PUT", put(3), { cookie: ck })).status, 409, "the row is gone: base 0 again");
  assert.equal((await j(await save("PUT", put(0), { cookie: ck })))[1].rev, 1);
  // rate limit per player
  const env2 = env0(), su2 = await call(env2, "signup", { email: "rl@example.com", pin: "246813", ...profile }, { ip: "8.8.8.2" });
  let last = 0;
  for (let i = 0; i <= A.LIMITS.save[0]; i++) last = (await worker.fetch(new Request(`${ORIGIN}/api/save`, { headers: { Origin: ORIGIN, Cookie: su2.cookie, "CF-Connecting-IP": `9.9.${i >> 8}.${i & 255}` } }), env2, {})).status;
  assert.equal(last, 429);
  // deleting the account deletes the save; a PIN reset too (the new PIN cannot open it)
  assert.equal((await call(env, "delete", { pin: "246813" }, { cookie: ck, ip: "8.8.8.3" })).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM vnciv_save").get().n, 0);
  const su3 = await call(env, "signup", { email: "reset@example.com", pin: "246813", ...profile }, { ip: "8.8.8.4" });
  assert.equal((await save("PUT", put(0), { cookie: su3.cookie })).status, 200);
  await call(env, "reset-request", { email: "reset@example.com" }, { ip: "8.8.8.5" });
  const code = mails.at(-1).body.text.match(/\d{6}/)[0];
  assert.equal((await call(env, "reset-confirm", { email: "reset@example.com", code, pin: "975312" }, { ip: "8.8.8.6" })).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM vnciv_save").get().n, 0);
  // an orphaned row (an account delete whose save delete failed) goes in the daily purge
  db.prepare("INSERT INTO vnciv_save VALUES ('ghost', 'AA==', ?, 2, 1, 0)").run("ab".repeat(16));
  await A.purge(env, clock); assert.equal(db.prepare("SELECT COUNT(*) AS n FROM vnciv_save").get().n, 0);
  // before migration 0004: deleting an account still works
  const su4 = await call(env, "signup", { email: "early@example.com", pin: "246813", ...profile }, { ip: "8.8.8.7" });
  db.prepare("DROP TABLE vnciv_save").run();
  assert.equal((await call(env, "delete", { pin: "246813" }, { cookie: su4.cookie, ip: "8.8.8.8" })).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM vnciv_players WHERE email_lc = 'early@example.com'").get().n, 0);
  // no Worker: off
  assert.equal((await S.handleSave(new Request(`${ORIGIN}/api/save`), {})).status, 503);
}
// G1: a room per scene of the manifest, nothing else
assert.equal(P.ROOMS.length, JSON.parse(readFileSync(new URL("../web/data/game/manifest.json", import.meta.url), "utf8")).cities.length);
assert.ok(P.ROOMS.includes("hcm") && P.ROOMS.includes("vinh") && !P.ROOMS.includes("evil"));
console.log("worker tests ok");
