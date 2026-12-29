// Province team competition of the role-play mode (phase G3): signed progress events from signed-in players, checked
// for plausibility here, scored into a weekly table; a public weekly leaderboard by home province. The client's own
// numbers are never taken: the Worker keeps where each player is (server time of the last arrival), rebuilds the
// quests from the same data and clock (web/js/ext/game/quests.js) and re-checks every claim. Stored per player: the
// last scene and its server time, the last event number, and one row per scored thing {week, key, kind, pts, home, at}.
// The leaderboard shows display names and home provinces only. Guests play locally and do not rank.
//
// Rules (also in docs/DATA_CONTRACTS.md):
// - Every event carries seq (strictly increasing per player), at (the client's clock, within SKEW_MS of the server's)
//   and sig = HMAC-SHA256 over "seq|at|kind|arg|via" with the key /api/game/start hands out for this session
//   (HMAC of the session's hash with the server pepper). Replays, stale and tampered events are refused.
// - arrive {arg: scene, via: travel.json leg id}: scores TRIP pts only along a leg from the scene the server last saw
//   the player in, and only when the time since that arrival is at least the leg at the mode's speed cap in game time
//   (SPEED_KMH, TIME_SCALE game seconds per real second; never under TRIP_MIN_MS). A switch without a leg ("Đổi thành
//   phố") moves the player but scores nothing. One score per direction per day; at most TRIPS_DAY a day.
//   Only the event holding the latest number moves the player (parallel arrivals cannot share one starting scene).
// - stamp {arg: passport stamp}: only in the stamp's scene, and only after the walk from the scene's start at run
//   speed (quests.js walkMs); once a week per stamp.
// - quest {arg: quest id}: only a quest of the current daily or weekly set, re-checked with quests.js questMet against
//   the server's state (scene, time there, hour window, trips and provinces counted from the scored rows); once.
// - Rate limits: PROG events per hour per player and PROG_IP per address (auth.js LIMITS prog / prog_ip).
import Q from "../web/data/game/quests.json" with { type: "json" };
import { questsAt, questMet, walkMs, weekKey, dayStart, vnDay, PTS } from "../web/js/ext/game/quests.js";
import { currentPlayer, hit, hmac, sameHex, readCapped } from "./auth.js";
import { ROOMS } from "./presence.js";

export const SKEW_MS = 120e3;
export const TIME_SCALE = 600; // game seconds per real second while travelling (1 real second = 10 game minutes)
export const SPEED_KMH = { rail: 160, road: 120, ferry: 60, air: 950 };
export const TRIP_MIN_MS = 3000; // the shortest trip the page shows (the still cut-scene, 1.5 s + 0.7 s, plus the load)
export const TRIPS_DAY = 40;
export const LEGS = new Map(Q.legs.map(([id, mode, a, b, km]) => [id, { id, mode, a, b, km }]));
const MSG = {
  off: "Accounts are not available right now.",
  auth: "Sign in first.",
  slow: "Too many tries. Wait a few minutes and try again.",
  bad: "That progress could not be saved.",
};
const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
});
const fail = (k, status = 400, reason) => json({ ok: false, error: MSG[k], ...(reason ? { reason } : {}) }, status);

/** The least real time a leg takes (ms). */
export const minTripMs = (leg) => Math.max(TRIP_MIN_MS, (leg.km / (SPEED_KMH[leg.mode] || 120)) * 3600e3 / TIME_SCALE);
/** The string an event's signature covers. */
export const canon = (e) => `${e.seq}|${e.at}|${e.kind}|${e.arg}|${e.via || ""}`;
/** The per-session signing key (hex): HMAC of the session's hash with the pepper. */
export const sessionKey = (env, idHash) => hmac(env.PIN_PEPPER, `prog|${idHash}`);

/** A well-formed event or null. */
export function cleanEvent(b) {
  if (!b || typeof b !== "object") return null;
  const { seq, at, kind, arg, via = "", sig } = b;
  if (!Number.isSafeInteger(seq) || seq < 1 || !Number.isSafeInteger(at)) return null;
  if (!["arrive", "stamp", "quest"].includes(kind)) return null;
  if (typeof arg !== "string" || !/^[a-z0-9:_.-]{1,80}$/i.test(arg)) return null;
  if (typeof via !== "string" || !/^[A-Za-z0-9-]{0,80}$/.test(via)) return null;
  if (typeof sig !== "string" || !/^[0-9a-f]{64}$/.test(sig)) return null;
  return { seq, at, kind, arg, via, sig };
}

async function weekTotal(env, pid, week) {
  return (await env.DB.prepare("SELECT COALESCE(SUM(pts), 0) AS n FROM vnciv_score WHERE player_id = ?1 AND week = ?2").bind(pid, week).first())?.n ?? 0;
}
async function counts(env, pid, week, home) {
  const r = await env.DB.prepare("SELECT SUM(kind LIKE 'trip-%') AS trips, SUM(kind = 'visit') AS provinces, SUM(key = ?3) AS home FROM vnciv_score WHERE player_id = ?1 AND week = ?2").bind(pid, week, `visit:${home}`).first();
  return { trips: r?.trips | 0, provinces: r?.provinces | 0, cameHome: (r?.home | 0) > 0 };
}
async function score(env, p, week, key, kind, pts, now) {
  const r = await env.DB.prepare("INSERT INTO vnciv_score (player_id, week, key, kind, pts, home, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT DO NOTHING")
    .bind(p.id, week, key, kind, pts, p.home, now).run();
  return (r?.meta?.changes ?? r?.changes ?? 0) > 0;
}

/** Route /api/game/<action> (start, event: POST, signed in; board: GET, public). */
export async function handleGame(req, env, ctx, action, now = Date.now()) {
  if (!env.DB || !env.PIN_PEPPER) return fail("off", 503);
  const week = weekKey(now);
  if (action === "board") {
    if (req.method !== "GET") return json({ ok: false }, 405);
    const wq = new URL(req.url).searchParams.get("week");
    return board(env, /^\d{4}-W\d{2}$/.test(wq || "") ? wq : week, ctx);
  }
  if (req.method !== "POST") return json({ ok: false }, 405);
  if (!(req.headers.get("Content-Type") || "").startsWith("application/json")) return json({ ok: false }, 415);
  const text = await readCapped(req, 1024);
  if (text == null) return json({ ok: false }, 413);
  let b;
  try { b = JSON.parse(text); } catch { return fail("bad"); }
  const p = await currentPlayer(env, req, now);
  if (!p) return fail("auth", 401);
  const ip = req.headers.get("CF-Connecting-IP") || "local";
  if (!(await hit(env, "prog_ip", ip, now)) || !(await hit(env, "prog", p.id, now))) return fail("slow", 429);
  const key = await sessionKey(env, p.id_hash);
  if (action === "start") {
    const w = await env.DB.prepare("SELECT seq FROM vnciv_where WHERE player_id = ?1").bind(p.id).first();
    return json({ ok: true, key, seq: w?.seq ?? 0, week, pts: await weekTotal(env, p.id, week), now }); // now: the client signs events with the server's clock
  }
  if (action !== "event") return json({ ok: false }, 404);
  const e = cleanEvent(b);
  if (!e) return fail("bad", 400, "shape");
  if (Math.abs(e.at - now) > SKEW_MS) return fail("bad", 400, "clock");
  if (!sameHex(await hmac(key, canon(e)), e.sig)) return fail("bad", 401, "sig");
  // take the event number atomically: two copies of one event cannot both pass
  const where = await env.DB.prepare(
    "INSERT INTO vnciv_where (player_id, city, at, seq) VALUES (?1, '', 0, ?2) ON CONFLICT(player_id) DO UPDATE SET seq = excluded.seq WHERE vnciv_where.seq < excluded.seq RETURNING city, at, seq",
  ).bind(p.id, e.seq).first();
  if (!where) return fail("bad", 409, "replay");
  let pts = 0, reason = null;
  if (e.kind === "arrive") {
    if (!ROOMS.includes(e.arg)) return fail("bad", 400, "scene");
    const leg = LEGS.get(e.via), from = where.city, to = e.arg;
    // move only while this event still holds the latest number: a parallel event that took the next one read the old
    // scene too, so at most one of them moves (and scores) from it
    // a session start (play.js: no leg, the scene the server already has) is a resume: no points, no move, so the time
    // there keeps counting from the arrival the server saw
    const resume = !e.via && from === to;
    const mv = resume ? null : await env.DB.prepare("UPDATE vnciv_where SET city = ?1, at = ?2 WHERE player_id = ?3 AND seq = ?4").bind(to, now, p.id, e.seq).run();
    if (resume) reason = "resume";
    else if (!((mv?.meta?.changes ?? mv?.changes ?? 0) > 0)) reason = "race";
    else if (!leg || !((leg.a === from && leg.b === to) || (leg.b === from && leg.a === to))) reason = "teleport";
    else if (now - where.at < minTripMs(leg)) reason = "too_fast";
    else {
      const today = await env.DB.prepare("SELECT COUNT(*) AS n FROM vnciv_score WHERE player_id = ?1 AND kind LIKE 'trip-%' AND at >= ?2").bind(p.id, dayStart(now)).first();
      if ((today?.n | 0) >= TRIPS_DAY) reason = "day_cap";
      else if (await score(env, p, week, `trip:${vnDay(now)}:${from}>${to}`, `trip-${leg.mode}`, PTS.trip, now)) {
        pts = PTS.trip;
        await score(env, p, week, `visit:${Q.scenes[to]?.state}`, "visit", 0, now);
      } else reason = "repeat";
    }
  } else if (e.kind === "stamp") {
    const s = Q.stamps.find((x) => x[0] === e.arg);
    if (!s || s[1] !== where.city) reason = "elsewhere";
    else if (now - where.at < walkMs(Q, e.arg)) reason = "too_fast";
    else if (await score(env, p, week, `stamp:${e.arg}`, "stamp", PTS.stamp, now)) pts = PTS.stamp;
    else reason = "repeat";
  } else {
    const q = questsAt(Q, now).find((x) => x.id === e.arg);
    const c = q && (await counts(env, p.id, week, p.home));
    if (!q) reason = "unknown";
    else if (!questMet(Q, q, { now, city: where.city, arrived: where.at || null, home: p.home, ...c })) reason = "not_met";
    else if (await score(env, p, week, `quest:${q.id}`, "quest", q.pts, now)) pts = q.pts;
    else reason = "repeat";
  }
  return json({ ok: true, pts, reason, total: await weekTotal(env, p.id, week), seq: e.seq, week });
}

/** The weekly leaderboard: teams by home province (points, players) and the top 20 players (display name, home). */
export async function board(env, week, ctx) {
  const cache = typeof caches !== "undefined" ? caches.default : null, ck = new Request(`https://board.vnciv/${week}`);
  const hitRes = await cache?.match(ck);
  if (hitRes) return hitRes;
  const teams = (await env.DB.prepare("SELECT home, SUM(pts) AS pts, COUNT(DISTINCT player_id) AS players FROM vnciv_score WHERE week = ?1 GROUP BY home ORDER BY pts DESC, players DESC").bind(week).all()).results || [];
  const top = (await env.DB.prepare("SELECT p.display_name AS name, p.home AS home, SUM(s.pts) AS pts FROM vnciv_score s JOIN vnciv_players p ON p.id = s.player_id WHERE s.week = ?1 GROUP BY s.player_id HAVING SUM(s.pts) > 0 ORDER BY pts DESC LIMIT 20").bind(week).all()).results || [];
  const res = json({ ok: true, week, teams, top }, 200, { "Cache-Control": "public, max-age=60" });
  if (cache) ctx?.waitUntil?.(cache.put(ck, res.clone()));
  return res;
}
