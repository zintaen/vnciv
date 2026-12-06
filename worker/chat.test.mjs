// Free-text chat (worker/chat.js, wordfilter.js, the Room in presence.js): fake sockets, node:sqlite as D1 with every
// migration applied. Run: node worker/chat.test.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as A from "./auth.js";
import * as P from "./presence.js";
import * as C from "./chat.js";
import { mask } from "./wordfilter.js";
import worker from "./index.js";
import { d1 } from "./local.mjs";

const ORIGIN = "https://atlasvn.online";
let clock = Date.UTC(2026, 11, 6, 9);
Date.now = () => clock;
const env = { DB: d1(), PIN_PEPPER: "pepper-for-tests-0123456789abcdef" };
const db = env.DB.db;

// --- the text checks ---------------------------------------------------------------------------------------------------
assert.deepEqual(C.cleanChat("  Xin chào   mọi người! "), { text: "Xin chào mọi người!" });
assert.deepEqual(C.cleanChat(" ​ "), { e: "empty" });
assert.deepEqual(C.cleanChat("a".repeat(C.CHAT_MAX)), { text: "a".repeat(C.CHAT_MAX) });
assert.deepEqual(C.cleanChat("a".repeat(C.CHAT_MAX + 1)), { e: "long" }, "max length");
assert.deepEqual(C.cleanChat("🙂".repeat(C.CHAT_MAX)).text?.length, C.CHAT_MAX * 2, "counted in characters, not UTF-16 units");
for (const s of ["xem https://x.y", "vào www.abc", "abc.com", "Zalo: t.me/abc", "ghé shop.vn nhé", "abc dot com", "abc chấm com", "abc cham vn",
  "abc (.) net", "abc [dot] org", "abc . com", "ABC.COM.VN", "http//x", "ftp://a", "1.2.3.4", "a​.com"]) assert.deepEqual(C.cleanChat(s), { e: "link" }, s);
// contact details: phone numbers (VN mobile and landline, spaced / dotted, +84), messenger names next to digits or handles, @handles
for (const s of ["gọi 0912345678", "0912 345 678 nhé", "091.234.5678", "+84 912 345 678", "84912345678", "(024) 3825 1234", "028-3829-1234",
  "zalo 0912", "zl: @lan99", "tele @abcd", "fb.12345", "add mình @lan.nguyen", "sđt 098 nha", "ib Zalo: 0987"]) assert.deepEqual(C.cleanChat(s), { e: "contact" }, s);
for (const s of ["năm 2026", "lúc 10:30", "phòng 101", "cơm 35k", "có 12 người", "line dài quá", "số 5 nhé", "face đẹp ghê", "mã 06 nhé", "0 điểm"]) assert.ok(C.cleanChat(s).text, s);
for (const s of ["Đẹp quá. Mọi người ơi", "TP.HCM đông vui", "v.v. và còn nữa", "giá 1.500.000 đồng", "3.5 km nữa", "cơm tấm"]) assert.ok(C.cleanChat(s).text, s);
// the word filter: Vietnamese with and without marks, leetspeak, spaced letters, English; masked, not dropped
const M = (s) => mask(s).text;
assert.equal(M("đồ lồn"), "đồ •••");
assert.equal(M("địt mẹ mày"), "••• mày");
assert.equal(M("dit me may"), "••• may", "no marks");
assert.equal(M("Đ.M thằng này"), "••• thằng này", "spaced / dotted letters");
assert.equal(M("vcl luôn"), "••• luôn");
assert.equal(M("con c4c"), "•••", "leetspeak");
assert.equal(M("what the FUCK!"), "what the •••!");
assert.equal(M("f u c k you"), "••• you");
assert.equal(M("sh1tty day"), "••• day");
// everyday words that are rude words only with their marks stay
for (const s of ["các bạn ơi", "đi đâu đó", "lon bia", "buổi sáng", "đeo kính", "du lịch", "lớn lên", "class dismissed", "cocktail", "Scunthorpe"]) assert.equal(M(s), s, s);
assert.deepEqual(C.cleanChat("ĐỊT MẸ"), { text: "•••" });

// --- accounts ----------------------------------------------------------------------------------------------------------
const keyOf = (pin) => createHash("sha256").update(`test|${pin}`).digest("hex");
async function signup(email, name) {
  const req = new Request(`${ORIGIN}/api/auth/signup`, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, "CF-Connecting-IP": email },
    body: JSON.stringify({ email, key: keyOf("135790"), name, home: "HN", look: "12", consent: true }) });
  const res = await A.handleAuth(req, env, {}, "signup", clock);
  assert.equal(res.status, 200);
  const cookie = res.headers.get("Set-Cookie").split(";")[0];
  const id = db.prepare("SELECT id FROM vnciv_players WHERE email_lc = ?").get(email).id;
  if (email !== "dung@example.com") db.prepare("UPDATE vnciv_players SET chat_age_at = 1 WHERE id = ?").run(id); // (13+ confirmed; Dũng is asked: below)
  return { cookie, id };
}
const an = await signup("an@example.com", "An"), binh = await signup("binh@example.com", "Bình"), chi = await signup("chi@example.com", "Chi");

// --- the upgrade: the account comes from the cookie, never from the client ------------------------------------------------
{
  let seen = null;
  const e = { ...env, ROOM: { idFromName: (n) => n, get: () => ({ fetch: async (r) => { seen = r.headers.get(P.PID_HEADER); return new Response("x", { status: 400 }); } }) } };
  const up = (cookie, extra = {}) => worker.fetch(new Request(`${ORIGIN}/api/presence?room=hcm`, { headers: { Upgrade: "websocket", Origin: ORIGIN, Cookie: cookie, ...extra } }), e, {});
  await up(an.cookie);
  assert.equal(seen, an.id, "signed in: the account id");
  await up("", { [P.PID_HEADER]: binh.id });
  assert.equal(seen, null, "a guest's own header is dropped");
  await up(an.cookie, { [P.PID_HEADER]: binh.id });
  assert.equal(seen, an.id, "and never wins over the cookie");
  // the Room keeps it on the socket (with the chat key, not shown as the id)
  const st = fakeState(), room = new P.Room(st, env);
  globalThis.WebSocketPair = function () { this.a = {}; this.b = { readyState: 1, serializeAttachment(a) { this.att = a; }, deserializeAttachment() { return this.att; } }; };
  await room.fetch(new Request("https://x/api/presence?room=hcm", { headers: { Upgrade: "websocket", [P.PID_HEADER]: an.id } })).catch(() => {}); // (node refuses a 101 Response; accepted before that)
  assert.equal(st.socks.at(-1).att.pid, an.id);
  assert.equal(st.socks.at(-1).att.ck, await C.chatKey(env, an.id));
  assert.match(st.socks.at(-1).att.ck, /^[0-9a-f]{12}$/);
}

// --- the room -------------------------------------------------------------------------------------------------------------
function fakeState() {
  const socks = [];
  return { socks, acceptWebSocket: (s) => socks.push(s), getWebSockets: () => socks.filter((s) => s.readyState !== 3), storage: {} };
}
async function sock(st, room, who, name, x = 0) {
  const s = { readyState: 1, sent: [], att: null, send(m) { this.sent.push(JSON.parse(m)); }, close() { this.readyState = 3; },
    serializeAttachment(a) { this.att = structuredClone(a); }, deserializeAttachment() { return structuredClone(this.att); } };
  st.acceptWebSocket(s);
  s.serializeAttachment({ id: Math.random().toString(36).slice(2, 10), room: "hcm", ...(who ? { pid: who.id, ck: await C.chatKey(env, who.id) } : {}) });
  await room.webSocketMessage(s, JSON.stringify({ t: "hello", name, home: "HN", look: "1" }));
  await room.webSocketMessage(s, JSON.stringify({ t: "pos", x, y: 0, r: 0 }));
  return s;
}
const say = async (room, s, text, near) => { clock += 2000; await room.webSocketMessage(s, JSON.stringify({ t: "chat", text, ...(near ? { near: true } : {}) })); };
const lines = (s) => s.sent.filter((m) => m.t === "chat");
const last = (s) => s.sent.at(-1);
{
  const st = fakeState(), room = new P.Room(st, env);
  const a = await sock(st, room, an, "fake name"), b = await sock(st, room, binh, "Bình", 10), g = await sock(st, room, null, "Khách", 5);
  assert.equal(a.sent[0].chat, "on"); assert.equal(g.sent[0].chat, "guest");
  assert.equal(a.att.name, "An", "a signed-in player shows under the account's name");
  assert.ok(b.sent[0].peers.some((p) => p.name === "An" && p.k === a.att.ck), "peers carry the chat key");
  assert.ok(!JSON.stringify(b.sent).includes(an.id), "the account id never reaches another player");
  // a guest cannot chat, and gets no lines
  await say(room, g, "chào");
  assert.equal(last(g).t, "chatx"); assert.equal(last(g).s, "guest");
  assert.equal(lines(a).length + lines(b).length, 0);
  // signed in: the line reaches the room and comes back to the sender; guests see none
  await say(room, a, "Xin chào cả nhà");
  assert.equal(lines(b).at(-1).text, "Xin chào cả nhà"); assert.equal(lines(b).at(-1).name, "An"); assert.equal(lines(b).at(-1).from, a.att.id);
  assert.equal(lines(a).at(-1).id, lines(b).at(-1).id, "echoed to the sender with its id");
  assert.equal(lines(g).length, 0, "guests do not receive lines");
  // filtered: masked, still delivered
  await say(room, a, "đ m thằng này");
  assert.equal(lines(b).at(-1).text, "••• thằng này");
  // refused: link, length (with an answer to the sender, nothing relayed)
  const nb = lines(b).length;
  await say(room, a, "vào abc.com nhé"); assert.equal(last(a).s, "link");
  await say(room, a, "x".repeat(161)); assert.equal(last(a).s, "long");
  assert.equal(lines(b).length, nb);
  // nearby: within NEAR_CHAT_M only
  const far = await sock(st, room, chi, "Chi", 200);
  await say(room, a, "ai gần đây không?", true);
  assert.equal(lines(b).at(-1).text, "ai gần đây không?"); assert.equal(lines(b).at(-1).near, 1);
  assert.ok(!lines(far).some((m) => m.near), "40+ m away: not delivered");
  await say(room, a, "cả phòng nhé");
  assert.equal(lines(far).at(-1).text, "cả phòng nhé", "a plain line reaches the whole room");
  // per-account rate limit, over two sockets of the same account
  const a2 = await sock(st, room, an, "An");
  clock += 2000;
  await room.webSocketMessage(a, JSON.stringify({ t: "chat", text: "một" }));
  await room.webSocketMessage(a2, JSON.stringify({ t: "chat", text: "hai" }));
  assert.equal(last(a2).s, "slow", "the second socket of the same account waits out the gap");
  assert.equal(lines(b).at(-1).text, "một");
  let sent = 0;
  for (let i = 0; i < 30; i++) { clock += 1600; await room.webSocketMessage(i % 2 ? a : a2, JSON.stringify({ t: "chat", text: `n${i}` })); if (lines(b).at(-1).text === `n${i}`) sent++; }
  assert.ok(sent <= A.LIMITS.chat_m[0], `at most ${A.LIMITS.chat_m[0]} a minute (${sent})`);
  clock += 61e3;
  // block: both ways, by chat key
  await room.webSocketMessage(b, JSON.stringify({ t: "block", k: [a.att.ck] }));
  const nA = lines(a).length, nB = lines(b).length;
  await say(room, a, "bạn có thấy không");
  assert.equal(lines(b).length, nB, "a blocked sender's lines stop");
  await say(room, b, "còn mình thì sao");
  assert.equal(lines(a).length, nA + 1, "the blocker's lines stop reaching the blocked (only a's own echo arrived)");
  assert.equal(lines(far).at(-1).text, "còn mình thì sao", "others still get them");
  await room.webSocketMessage(b, JSON.stringify({ t: "block", k: [] }));
  await say(room, a, "lại thấy nhau");
  assert.equal(lines(b).at(-1).text, "lại thấy nhau");
  // report: the line is copied into the abuse log with sender, reporter, room and times
  const bad = lines(b).at(-1);
  await room.webSocketMessage(b, JSON.stringify({ t: "report", m: bad.id }));
  assert.equal(last(b).s, "reported");
  const row = db.prepare("SELECT * FROM vnciv_chat_reports").get();
  assert.deepEqual([row.msg, row.sender_id, row.reporter_id, row.room, row.text], [bad.id, an.id, binh.id, "hcm", "lại thấy nhau"]);
  await room.webSocketMessage(b, JSON.stringify({ t: "report", m: bad.id }));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM vnciv_chat_reports").get().n, 1, "one row per line and reporter");
  await room.webSocketMessage(a, JSON.stringify({ t: "report", m: bad.id }));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM vnciv_chat_reports").get().n, 1, "not one's own line");
  await room.webSocketMessage(g, JSON.stringify({ t: "report", m: bad.id }));
  assert.equal(last(g).s, "guest");
  // the ring: memory only, capped
  for (let i = 0; i < C.RING + 5; i++) { clock += 61e3; await room.webSocketMessage(b, JSON.stringify({ t: "chat", text: `r${i}` })); }
  assert.ok(room.ring.size <= C.RING);
  // a ban refuses at send (and shows at hello)
  db.prepare("INSERT INTO vnciv_chat_bans (player_id, until, reason, at) VALUES (?, ?, 'abuse', ?)").run(an.id, clock + 3600e3, clock);
  const nb2 = lines(b).length;
  await say(room, a, "còn đó không");
  assert.equal(last(a).s, "ban"); assert.equal(lines(b).length, nb2);
  const a3 = await sock(st, room, an, "An");
  assert.equal(a3.sent[0].chat, "ban");
  assert.throws(() => db.prepare("INSERT INTO vnciv_chat_bans (player_id, until, reason, at) VALUES ('x', 1, 'because', 1)").run(), /CHECK/, "reason codes only");
  // the purge: reports past 72 h and bans that ran out go
  clock += 3600e3 + 1;
  assert.equal((await A.purge(env, clock)).reports, 0, "younger than 72 h: kept");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM vnciv_chat_bans").get().n, 0, "the ban ran out");
  clock += C.REPORT_KEEP_MS;
  assert.equal((await A.purge(env, clock)).reports, 1);
}
// --- account deletion: its reports as sender and as reporter go; a ban row stays (owner decision pending) -----------------
{
  const st = fakeState(), room = new P.Room(st, env);
  const b = await sock(st, room, binh, "Bình"), c = await sock(st, room, chi, "Chi");
  await say(room, b, "tin của Bình"); await room.webSocketMessage(c, JSON.stringify({ t: "report", m: lines(c).at(-1).id }));
  await say(room, c, "tin của Chi"); await room.webSocketMessage(b, JSON.stringify({ t: "report", m: lines(b).at(-1).id }));
  db.prepare("INSERT INTO vnciv_chat_bans (player_id, until, reason, at) VALUES (?, ?, 'spam', ?)").run(binh.id, clock + 864e5, clock);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM vnciv_chat_reports").get().n, 2);
  const req = new Request(`${ORIGIN}/api/auth/delete`, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: binh.cookie }, body: JSON.stringify({ key: keyOf("135790") }) });
  assert.equal((await A.handleAuth(req, env, {}, "delete", clock)).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM vnciv_chat_reports").get().n, 0, "sent and reported rows both go");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM vnciv_chat_bans").get().n, 1, "the ban stays");
}
// --- tag: a challenge within TAG_ASK_M, "yes" starts it (the challenger is "it"), a touch passes "it" on ---------------------
{
  const st = fakeState(), room = new P.Room(st, env);
  const an = await signup("an2@example.com", "An"), binh = await signup("binh2@example.com", "Bình"), chi = await signup("chi2@example.com", "Chi");
  const hex = (s, id) => { s.att.id = id; return s; };
  const a = hex(await sock(st, room, an, "An"), "aaaa0001"), b = hex(await sock(st, room, binh, "Bình", 20), "bbbb0002");
  const g = hex(await sock(st, room, null, "Khách", 5), "cccc0003"), c = hex(await sock(st, room, chi, "Chi", 200), "dddd0004");
  const tag = async (s, m) => { clock += 100; await room.webSocketMessage(s, JSON.stringify({ t: "tag", ...m })); };
  const tl = (s) => s.sent.filter((m) => m.t === "tag").at(-1);
  await tag(g, { a: "ask", to: "aaaa0001" }); assert.equal(tl(g).s, "guest", "guests can't play");
  await tag(a, { a: "ask", to: "dddd0004" }); assert.equal(tl(a).s, "far", "only within TAG_ASK_M");
  clock += P.TAG_GAP;
  await tag(a, { a: "ask", to: "bbbb0002" }); assert.deepEqual(tl(b), { t: "tag", a: "ask", from: "aaaa0001", name: "An" });
  await tag(a, { a: "ask", to: "bbbb0002" }); assert.equal(tl(a).s, "slow", "one challenge per TAG_GAP");
  await tag(c, { a: "yes", to: "aaaa0001" }); assert.equal(tl(c).s, "gone", "only the one asked can accept");
  await tag(b, { a: "yes", to: "aaaa0001" });
  assert.equal(tl(a).a, "go"); assert.equal(tl(a).it, true, "the challenger chases"); assert.equal(tl(b).it, false); assert.equal(tl(b).name, "An");
  // a touch: too early (TAG_SAFE), then too far, then close enough
  await room.webSocketMessage(a, JSON.stringify({ t: "pos", x: 18, y: 0, r: 0 }));
  await tag(a, { a: "hit" }); assert.equal(tl(a).a, "go", "no pass in the first TAG_SAFE");
  clock += P.TAG_SAFE;
  await room.webSocketMessage(a, JSON.stringify({ t: "pos", x: 10, y: 0, r: 0 }));
  await tag(a, { a: "hit" }); assert.equal(tl(a).a, "go", "too far");
  await tag(b, { a: "hit" }); assert.equal(tl(b).a, "go", "only \"it\" can tag");
  await room.webSocketMessage(a, JSON.stringify({ t: "pos", x: 18, y: 0, r: 0 }));
  await tag(a, { a: "hit" }); assert.equal(tl(a).it, false); assert.equal(tl(b).it, true, "tagged: \"it\" passes on");
  await tag(b, { a: "hit" }); assert.equal(tl(b).a, "it", "and can't pass straight back");
  // one leaves: the other's game ends
  a.readyState = 3; await room.webSocketClose(a);
  assert.deepEqual(tl(b), { t: "tag", a: "end", s: "left", name: "An" });
  assert.equal(b.att.tg, undefined);
  // a declined challenge, and a block hides the player ("gone")
  const d = hex(await sock(st, room, an, "An", 25), "eeee0005");
  clock += P.TAG_GAP; await tag(d, { a: "ask", to: "bbbb0002" }); await tag(b, { a: "no", to: "eeee0005" });
  assert.deepEqual(tl(d), { t: "tag", a: "no", name: "Bình" });
  await room.webSocketMessage(b, JSON.stringify({ t: "block", k: [d.att.ck] }));
  clock += P.TAG_GAP; await tag(d, { a: "ask", to: "bbbb0002" }); assert.equal(tl(d).s, "gone");
  // a game runs out by itself: TAG_MS later, both are free again
  const e = hex(await sock(st, room, chi, "Chi", 26), "ffff0006");
  clock += P.TAG_GAP; await tag(d, { a: "ask", to: "ffff0006" }); await tag(e, { a: "yes", to: "eeee0005" });
  assert.equal(tl(d).a, "go");
  clock += P.TAG_ASK_MS; await tag(d, { a: "ask", to: "ffff0006" }); assert.equal(tl(d).s, "busy");
  clock += P.TAG_MS; await tag(d, { a: "ask", to: "ffff0006" }); assert.equal(tl(e).a, "ask", "free after TAG_MS");
}
assert.deepEqual(P.parseClient(JSON.stringify({ t: "tag", a: "ask", to: "../x" })), null);
assert.deepEqual(P.parseClient(JSON.stringify({ t: "tag", a: "hit", to: 3 })), { t: "tag", a: "hit" });
assert.equal(P.parseClient(JSON.stringify({ t: "tag", a: "win" })), null);
// --- 13+: asked once per account; no line before it ------------------------------------------------------------------------
{
  const dung = await signup("dung@example.com", "Dũng");
  const st = fakeState(), room = new P.Room(st, env);
  const d = await sock(st, room, dung, "Dũng"), b = await sock(st, room, an, "An", 5);
  assert.equal(d.sent[0].chat, "age");
  await say(room, d, "chào");
  assert.equal(last(d).s, "age"); assert.equal(lines(b).length, 0, "no line before the 13+ box");
  assert.equal(P.parseClient(JSON.stringify({ t: "age" })), null, "only an explicit yes");
  await room.webSocketMessage(d, JSON.stringify({ t: "age", ok: true }));
  assert.equal(last(d).s, "on");
  await say(room, d, "chào");
  assert.equal(lines(b).at(-1).text, "chào");
  const at = db.prepare("SELECT chat_age_at AS a FROM vnciv_players WHERE id = ?").get(dung.id).a;
  await room.webSocketMessage(d, JSON.stringify({ t: "age", ok: true }));
  assert.equal(db.prepare("SELECT chat_age_at AS a FROM vnciv_players WHERE id = ?").get(dung.id).a, at, "set once");
  const d2 = await sock(fakeState(), new P.Room(fakeState(), env), dung, "Dũng");
  assert.equal(d2.sent[0].chat, "on", "another device: not asked again");
  assert.equal(C.chatState(null), "guest");
}

// --- the daily report count: counts only, to the address in env, never a line or an id --------------------------------------
{
  const sent = [], f0 = globalThis.fetch;
  globalThis.fetch = async (url, o) => { sent.push({ url, body: JSON.parse(o.body) }); return new Response("{}", { status: 200 }); };
  const e = { ...env, RESEND_API_KEY: "k", GAME_MAIL_FROM: "AtlasVN <a@example.com>", CHAT_REPORTS_TO: "owner@example.com" };
  db.prepare("DELETE FROM vnciv_chat_reports").run();
  assert.equal(await C.mailReportCount(e, clock), null, "no new report: no mail");
  const add = (msg, sender, at) => db.prepare("INSERT INTO vnciv_chat_reports (msg, sender_id, reporter_id, room, text, sent, at) VALUES (?, ?, 'r', 'hcm', 'secret words', 0, ?)").run(msg, sender, at);
  add("m1", "s1", clock - 3600e3); add("m2", "s1", clock - 7200e3); add("m3", "s2", clock - 2 * 864e5);
  await C.mailReportCount(e, clock);
  assert.equal(sent.length, 1); assert.deepEqual(sent[0].body.to, ["owner@example.com"]);
  assert.match(sent[0].body.text, /last 24 hours: 2 \(about 1 sender\)/); assert.match(sent[0].body.text, /Kept now \(72 h\): 3/);
  assert.ok(!/secret|s1|s2|m1/.test(JSON.stringify(sent[0].body)), "counts only");
  assert.equal(await C.mailReportCount({ ...e, CHAT_REPORTS_TO: "" }, clock), null, "no address: nothing sent");
  globalThis.fetch = f0;
}

// --- messages ----------------------------------------------------------------------------------------------------------------
assert.deepEqual(P.parseClient(JSON.stringify({ t: "chat", text: "hi", near: 1 })), { t: "chat", text: "hi", near: false }, "near is true or nothing");
assert.deepEqual(P.parseClient(JSON.stringify({ t: "block", k: ["0123456789ab", "0123456789ab"] })), { t: "block", k: ["0123456789ab"] });
assert.equal(P.parseClient(JSON.stringify({ t: "block", k: Array.from({ length: C.BLOCKS + 1 }, (_, i) => String(i).padStart(12, "0")) })), null, "at most BLOCKS");
assert.equal(P.parseClient(JSON.stringify({ t: "block", k: "0123456789ab" })), null, "a list");
assert.equal(P.parseClient(JSON.stringify({ t: "report", m: "../../x" })), null);
console.log("chat tests ok");
