// G3 competition rules (worker/progress.js) and shared events (presence rooms), against a real SQLite with every
// migration, as worker.test.mjs. Run: node worker/progress.test.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import * as A from "./auth.js";
import * as G from "./progress.js";
import * as P from "./presence.js";
import * as QS from "../web/js/ext/game/quests.js";
import * as EV from "../web/js/ext/game/events.js";

const Q = JSON.parse(readFileSync(new URL("../web/data/game/quests.json", import.meta.url), "utf8"));
function d1() {
  const db = new DatabaseSync(":memory:");
  for (const f of readdirSync(new URL("./migrations/", import.meta.url)).filter((f) => f.endsWith(".sql")).sort()) db.exec(readFileSync(new URL(`./migrations/${f}`, import.meta.url), "utf8"));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => db.prepare(sql).run(...args),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  return { db, prepare: (sql) => stmt(sql), batch: async (list) => { for (const s of list) await s.run(); } };
}
const ORIGIN = "https://atlasvn.online";
let clock = Date.parse("2026-11-29T03:00:00Z"); // 10:00 in Vietnam
const env = { ONLINE: "1", DB: d1(), PIN_PEPPER: "pepper-for-tests-0123456789abcdef" };
globalThis.fetch = async () => { throw new Error("no network in tests"); };

async function auth(action, body, cookie = "", ip = "1.1.1.1") {
  const req = new Request(`${ORIGIN}/api/auth/${action}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cookie, "CF-Connecting-IP": ip }, body: JSON.stringify(body) });
  const res = await A.handleAuth(req, env, {}, action, clock);
  return { status: res.status, body: await res.json(), cookie: (res.headers.get("Set-Cookie") || "").split(";")[0] };
}
async function game(action, body, cookie, { ip = "2.2.2.2", method = "POST" } = {}) {
  const req = new Request(`${ORIGIN}/api/game/${action}${method === "GET" && body ? `?${body}` : ""}`, {
    method, headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cookie || "", "CF-Connecting-IP": ip },
    body: method === "POST" ? JSON.stringify(body) : undefined });
  const res = await G.handleGame(req, env, { waitUntil: () => {} }, action, clock);
  return { status: res.status, body: await res.json() };
}
/** A signed-in player with a signer for its events. */
async function player(email, name, home, ip) {
  const r = await auth("signup", { email, key: "ab".repeat(32), consent: true, name, home, look: "1a2b3" }, "", ip);
  assert.equal(r.status, 200);
  const s = await game("start", {}, r.cookie);
  assert.equal(s.status, 200); assert.match(s.body.key, /^[0-9a-f]{64}$/);
  let seq = s.body.seq;
  const pl = { cookie: r.cookie, key: s.body.key,
    async ev(kind, arg, via = "", over = {}) {
      const e = { seq: ++seq, at: Math.round(clock), kind, arg, via, ...over };
      e.sig = over.sig || await A.hmac(pl.key, G.canon(e));
      return game("event", e, pl.cookie);
    } };
  return pl;
}

// --- quests and events are pure and the same everywhere ---------------------------------------------------------------
assert.equal(QS.weekKey(Date.parse("2026-11-29T03:00:00Z")), "2026-W48"); // Sunday
assert.equal(QS.weekKey(Date.parse("2026-11-29T17:30:00Z")), "2026-W49"); // Monday 00:30 in Vietnam
assert.equal(QS.weekKey(Date.parse("2027-01-01T05:00:00Z")), "2026-W53");
assert.equal(QS.vnDay(Date.parse("2026-11-29T17:30:00Z")), "2026-11-30");
const ds = QS.daily(Q, clock);
assert.equal(ds.length, 3); assert.deepEqual(ds, QS.daily(Q, clock + 3600e3), "the same set all day");
assert.notDeepEqual(ds.map((q) => q.id), QS.daily(Q, clock + 864e5).map((q) => q.id), "a new set the next day");
for (const q of [...ds, ...QS.weekly(Q, clock)]) {
  assert.ok(q.src?.length, `${q.id} names its source`);
  for (const s of q.src || []) assert.ok(Q.source_info[s], `${q.id}: source ${s} registered`);
  assert.ok(q.from < q.to && q.pts > 0);
}
// a fish quest's window is around sunset at that scene (Vietnam: 17:00–18:30 local all year)
for (let d = 0; d < 30; d++) {
  const f = QS.daily(Q, clock + d * 864e5).find((q) => q.kind === "fish");
  if (!f) continue;
  const h = ((f.sunset + QS.VN) % 864e5) / 36e5;
  assert.ok(h > 17 && h < 18.8, `sunset ${h}`);
}
// November: the North's main season and the South's late season are harvested (USDA calendar)
assert.deepEqual(QS.harvests(Q, 11).map((h) => h.region).sort(), ["north", "south"]);
// the Tết quest appears in the 100 days before Tết 2027 (6 Feb) and not in summer
assert.ok(QS.weekly(Q, clock).some((q) => q.kind === "home"));
assert.ok(!QS.weekly(Q, Date.parse("2026-07-01T03:00:00Z")).some((q) => q.kind === "home"));
// events: Tết countdown now; Trung thu 2026 (25 Sep) in its window; storms only inside the box
let ev = EV.activeEvents(Q, clock, null);
assert.deepEqual(ev.map((e) => e.kind), ["tet"]); assert.equal(ev[0].at, Date.parse("2027-02-06T00:00:00+07:00"));
assert.ok(EV.activeEvents(Q, Date.parse("2026-09-24T03:00:00Z"), null).some((e) => e.kind === "trungthu"));
const feed = { schema: 1, storms: [{ id: "TC2630", name: "KALMAEGI<script>", number: "2630", lat: 14.2, lon: 113.5, time: "2026-11-29T00:00:00Z", forecast: [] },
  { id: "TC2631", name: "FAR", lat: 30, lon: 140, forecast: [{ lat: 31, lon: 141 }] }, { id: "TC2632", name: "COMING", lat: 12, lon: 125, forecast: [{ lat: 13, lon: 117 }] }] };
ev = EV.activeEvents(Q, clock, feed).filter((e) => e.kind === "storm");
assert.deepEqual(ev.map((e) => [e.id, e.name, e.inside]), [["storm-TC2630", "KALMAEGIscript", true], ["storm-TC2632", "COMING", false]]);
assert.equal(EV.nextChange(Q, clock), Date.parse("2027-02-06T00:00:00+07:00"), "next: Tết itself");

// --- start: an account is needed --------------------------------------------------------------------------------------
assert.equal((await game("start", {}, "")).status, 401);
assert.equal((await game("event", { seq: 1 }, "")).status, 401);
const an = await player("an@example.com", "An", "HN", "3.0.0.1");
const binh = await player("binh@example.com", "Bình", "HCM", "3.0.0.2");
assert.notEqual(an.key, binh.key, "a key per session");

// --- signatures, clock, replays ---------------------------------------------------------------------------------------
let r = await an.ev("arrive", "hn", "", { sig: "0".repeat(64) });
assert.deepEqual([r.status, r.body.reason], [401, "sig"]);
r = await an.ev("arrive", "hn", "", { at: clock - G.SKEW_MS - 1 });
assert.deepEqual([r.status, r.body.reason], [400, "clock"]);
assert.equal((await game("event", { seq: 99, at: clock, kind: "chat", arg: "hi", sig: "0".repeat(64) }, an.cookie)).body.reason, "shape");
r = await an.ev("arrive", "hn"); // first arrival: a switch, no leg
assert.deepEqual([r.status, r.body.pts, r.body.reason], [200, 0, "teleport"]);
{ // G1.6: a session start (play.js sends arrive with an empty leg in the scene the server has) is a resume: no points,
  // the arrival time kept
  const pid = env.DB.db.prepare("SELECT id FROM vnciv_players WHERE email_lc = 'an@example.com'").get().id, at0 = () => env.DB.db.prepare("SELECT at FROM vnciv_where WHERE player_id = ?").get(pid).at;
  const before = at0();
  clock += 5000;
  r = await an.ev("arrive", "hn", "");
  assert.deepEqual([r.status, r.body.pts, r.body.reason], [200, 0, "resume"]);
  assert.equal(at0(), before, "the arrival time is kept");
  clock -= 5000;
}
{ // the same signed event twice, and two in parallel: one passes
  const e = { seq: 1000, at: clock, kind: "arrive", arg: "hn", via: "" };
  e.sig = await A.hmac(an.key, G.canon(e));
  const rs = await Promise.all([game("event", e, an.cookie), game("event", e, an.cookie)]);
  assert.deepEqual(rs.map((x) => x.status).sort(), [200, 409]);
  assert.equal((await game("event", { ...e }, an.cookie)).body.reason, "replay");
  const e2 = { ...e, seq: 999 }; e2.sig = await A.hmac(an.key, G.canon(e2));
  assert.equal((await game("event", e2, an.cookie)).body.reason, "replay", "an older number");
  // the other player's key does not sign for this one
  const e3 = { ...e, seq: 1001 }; e3.sig = await A.hmac(binh.key, G.canon(e3));
  assert.equal((await game("event", e3, an.cookie)).body.reason, "sig");
}
// keep the helper's counter past 1000
an.ev = (() => { let s = 2000; return async (kind, arg, via = "", over = {}) => { const e = { seq: ++s, at: Math.round(clock), kind, arg, via, ...over }; e.sig = await A.hmac(an.key, G.canon(e)); return game("event", e, an.cookie); }; })();

// --- trips: along a leg, at the speed cap, once per direction per day -------------------------------------------------
const legsFrom = (id) => [...G.LEGS.values()].filter((l) => l.a === id || l.b === id);
const other = (l, id) => (l.a === id ? l.b : l.a);
const hnLegs = legsFrom("hn").filter((l) => l.mode === "rail" || l.mode === "road");
const L1 = hnLegs[0], c1 = other(L1, "hn");
clock += 1000;
r = await an.ev("arrive", c1, L1.id);
assert.equal(r.body.reason, "too_fast", "1 s after arriving");
assert.ok(G.minTripMs(L1) >= G.TRIP_MIN_MS);
clock += G.minTripMs(L1) + 1;
r = await an.ev("arrive", "hn", L1.id);
assert.deepEqual([r.body.pts, r.body.reason], [QS.PTS.trip, null], "back along the leg, slow enough");
clock += G.minTripMs(L1) + 1;
r = await an.ev("arrive", c1, L1.id);
assert.equal(r.body.pts, QS.PTS.trip, "the other direction scores too");
clock += G.minTripMs(L1) + 1;
r = await an.ev("arrive", "hn", L1.id);
assert.equal(r.body.reason, "repeat", "the same direction again today");
const far = [...G.LEGS.values()].find((l) => l.a !== "hn" && l.b !== "hn" && l.a !== c1 && l.b !== c1);
clock += 600e3;
r = await an.ev("arrive", far.b, far.id);
assert.equal(r.body.reason, "teleport", "a leg that does not start where the player is");
// parallel arrivals (consecutive numbers) must not all start from the same scene: one wait, one trip (round 23)
{
  const w = far.b, ls = legsFrom(w).filter((l) => l.mode !== "air").slice(0, 4);
  assert.ok(ls.length >= 2, `legs from ${w}`);
  clock += 600e3;
  const prep = env.DB.prepare, tick = () => new Promise((ok) => setTimeout(ok, 0)); // a real D1 call yields: interleave
  const slow = (st) => ({ bind: (...a) => slow(st.bind(...a)), first: async () => (await tick(), st.first()), run: async () => (await tick(), st.run()), all: async () => (await tick(), st.all()) });
  env.DB.prepare = (sql) => slow(prep(sql));
  const rs = await Promise.all(ls.map((l) => an.ev("arrive", other(l, w), l.id)));
  env.DB.prepare = prep;
  assert.ok(rs.filter((x) => x.body.pts > 0).length <= 1, `parallel trips scored: ${rs.map((x) => x.body.reason ?? x.body.pts)}`);
  const back = rs.find((x) => x.body.pts > 0) ? null : ls[0]; // leave the player somewhere known for the tests below
  if (back) { clock += 600e3; await an.ev("arrive", w, ""); }
}
assert.equal(G.minTripMs({ km: 1140, mode: "air" }), (1140 / 950) * 3600e3 / G.TIME_SCALE);
assert.equal(G.minTripMs({ km: 5, mode: "road" }), G.TRIP_MIN_MS);

// --- the weekly trips/provinces quest counts only scored trips ----------------------------------------------------------
{
  let at = far.b, n = 0;
  const used = new Set();
  for (let i = 0; n < 6 && i < 60; i++) {
    const ls = legsFrom(at), l = ls.find((x) => !used.has(`${at}>${other(x, at)}`)) || ls[0], to = other(l, at);
    used.add(`${at}>${to}`);
    clock += G.minTripMs(l) + 1000;
    const x = await an.ev("arrive", to, l.id);
    if (x.body.pts) n++;
    at = to;
  }
  assert.ok(n >= 5);
  const trips = QS.weekly(Q, clock).find((q) => q.kind === "trips");
  r = await an.ev("quest", trips.id);
  assert.equal(r.body.pts, QS.PTS.weekly);
  assert.equal((await an.ev("quest", trips.id)).body.reason, "repeat");
}
// day cap
{
  const pid = env.DB.db.prepare("SELECT id FROM vnciv_players WHERE email_lc = 'an@example.com'").get().id;
  const ins = env.DB.db.prepare("INSERT INTO vnciv_score VALUES (?, ?, ?, 'trip-road', 10, 'HN', ?)");
  for (let i = 0; i < G.TRIPS_DAY; i++) ins.run(pid, QS.weekKey(clock), `fake:${i}`, clock);
  const w = env.DB.db.prepare("SELECT city FROM vnciv_where WHERE player_id = ?").get(pid).city, l = legsFrom(w)[0];
  clock += G.minTripMs(l) + 1000;
  assert.equal((await an.ev("arrive", other(l, w), l.id)).body.reason, "day_cap");
  env.DB.db.prepare("DELETE FROM vnciv_score WHERE key LIKE 'fake:%'").run();
}

// --- stamps: in the stamp's scene, after the walk ------------------------------------------------------------------------
{
  const [stamp, scene] = Q.stamps.reduce((a, s) => (QS.stampDist(Q, s[0]) > QS.stampDist(Q, a[0]) ? s : a));
  assert.ok(QS.walkMs(Q, stamp) > 0, "a stamp away from the start");
  assert.equal((await binh.ev("stamp", stamp)).body.reason, "elsewhere");
  await binh.ev("arrive", scene);
  assert.equal((await binh.ev("stamp", stamp)).body.reason, "too_fast");
  clock += QS.walkMs(Q, stamp) + 1;
  r = await binh.ev("stamp", stamp); assert.equal(r.body.pts, QS.PTS.stamp, JSON.stringify(r));
  assert.equal((await binh.ev("stamp", stamp)).body.reason, "repeat");
  assert.equal((await binh.ev("stamp", "wonder:nope")).body.reason, "elsewhere");
}

// --- daily quests: the server's own set, window, scene and time there ---------------------------------------------------
{
  const day0 = QS.dayStart(clock) + 864e5; // tomorrow: a fresh set
  const set = QS.daily(Q, day0);
  let scored = 0;
  for (const q of set) {
    clock = q.from + 1000;
    if (q.kind === "landmark") clock = q.from + 3600e3;
    assert.equal((await binh.ev("quest", `${q.id}x`)).body.reason, "unknown");
    await binh.ev("arrive", q.scene === "hn" ? "hcm" : "hn");
    clock += 120e3;
    assert.equal((await binh.ev("quest", q.id)).body.reason, "not_met", `${q.kind}: in another scene`);
    await binh.ev("arrive", q.scene);
    clock += 10e3;
    if (q.kind !== "landmark") assert.equal((await binh.ev("quest", q.id)).body.reason, "not_met", `${q.kind}: just arrived`);
    clock += Math.max(QS.DWELL_S * 1000, q.kind === "landmark" ? QS.walkMs(Q, q.stamp) : 0);
    if (clock >= q.to) continue;
    r = await binh.ev("quest", q.id);
    assert.equal(r.body.pts, QS.PTS.daily, `${q.kind} done`);
    scored++;
  }
  assert.equal(scored, set.length, set.map((q) => q.kind).join());
  // outside the window: a market quest at night
  const mq = [...Array(14)].map((_, i) => QS.daily(Q, day0 + i * 864e5).find((q) => q.kind === "market")).find(Boolean);
  clock = mq.from - 3600e3; await binh.ev("arrive", mq.scene); clock = mq.to + 60e3;
  assert.notEqual((await binh.ev("quest", mq.id)).body.pts, QS.PTS.daily);
}

// --- leaderboard: teams by home province, display names only; delete removes the rows --------------------------------------
{
  r = await game("board", "", "", { method: "GET" });
  assert.equal(r.status, 200);
  const wk = r.body.week;
  assert.match(wk, /^\d{4}-W\d{2}$/);
  r = await game("board", `week=${QS.weekKey(Date.parse("2026-11-29T03:00:00Z"))}`, "", { method: "GET" });
  const teams = Object.fromEntries(r.body.teams.map((t) => [t.home, t]));
  assert.ok(teams.HN.pts > 0 && teams.HN.players === 1);
  assert.deepEqual(Object.keys(r.body.top[0]).sort(), ["home", "name", "pts"]);
  assert.ok(!JSON.stringify(r.body).includes("@"), "no email");
  assert.equal((await game("board", "", "", { method: "POST" })).status, 405);
  const del = await auth("delete", { key: "ab".repeat(32) }, an.cookie, "3.0.0.9");
  assert.equal(del.status, 200);
  assert.equal(env.DB.db.prepare("SELECT COUNT(*) AS n FROM vnciv_score s WHERE NOT EXISTS (SELECT 1 FROM vnciv_players p WHERE p.id = s.player_id)").get().n, 0);
  assert.equal(env.DB.db.prepare("SELECT COUNT(*) AS n FROM vnciv_where w WHERE NOT EXISTS (SELECT 1 FROM vnciv_players p WHERE p.id = w.player_id)").get().n, 0);
}
// --- rate limit per player -------------------------------------------------------------------------------------------------
{
  const c = await player("cuong@example.com", "Cường", "DNA", "3.0.0.3");
  clock += 3600e3;
  let last;
  for (let i = 0; i <= A.LIMITS.prog[0]; i++) last = await game("start", {}, c.cookie, { ip: `4.4.${i >> 8}.${i & 255}` });
  assert.equal(last.status, 429);
}
// --- purge drops weeks older than 12 weeks -----------------------------------------------------------------------------------
{
  env.DB.db.prepare("INSERT INTO vnciv_score VALUES ('x', '2026-W01', 'k', 'stamp', 5, 'HN', ?)").run(clock - A.SCORE_KEEP_MS - 1);
  assert.equal((await A.purge(env, clock)).scores, 1);
}

// --- rooms push the shared events on hello and on their alarm ------------------------------------------------------------
{
  function fakeState() {
    const socks = []; let alarm = null;
    return { socks, acceptWebSocket: (s) => socks.push(s), getWebSockets: () => socks.filter((s) => s.readyState !== 3),
      storage: { get: async () => undefined, put: async () => {}, setAlarm: async (t) => { alarm = t; }, getAlarm: async () => alarm }, get alarm() { return alarm; } };
  }
  function sock(state) {
    const s = { readyState: 1, sent: [], att: null, send(m) { this.sent.push(JSON.parse(m)); }, close() { this.readyState = 3; },
      serializeAttachment(a) { this.att = structuredClone(a); }, deserializeAttachment() { return structuredClone(this.att); } };
    state.acceptWebSocket(s); s.serializeAttachment({ id: Math.random().toString(36).slice(2, 10), room: "dn" });
    return s;
  }
  let fetched = 0;
  globalThis.fetch = async (u) => { fetched++; assert.equal(String(u), "https://dev.example/storms.json"); return new Response(JSON.stringify(feed), { headers: { "Content-Type": "application/json" } }); };
  P.resetStormCache();
  const st = fakeState(), room = new P.Room(st, { STORMS_URL: "https://dev.example/storms.json" });
  const a = sock(st), b = sock(st);
  await room.webSocketMessage(a, JSON.stringify({ t: "hello", name: "An", home: "HN", look: "1" }));
  await room.webSocketMessage(b, JSON.stringify({ t: "hello", name: "Bình", home: "HCM", look: "2" }));
  const evA = a.sent.find((m) => m.t === "events");
  assert.ok(evA.list.some((e) => e.kind === "tet") && evA.list.some((e) => e.id === "storm-TC2630"));
  assert.equal(fetched, 1, "the storms file is read once per STORM_MS");
  assert.ok(st.alarm > Date.now() && st.alarm <= Date.now() + P.STORM_MS + 1000, "armed");
  const n0 = a.sent.length, m0 = b.sent.length;
  await room.alarm();
  assert.equal(a.sent.at(-1).t, "events"); assert.equal(a.sent.length, n0 + 1); assert.equal(b.sent.length, m0 + 1, "everyone in the room at once");
  // an empty room does not re-arm
  a.close(); b.close();
  const before = st.alarm; await room.alarm(); assert.equal(st.alarm, before);
}
console.log("progress tests ok");
