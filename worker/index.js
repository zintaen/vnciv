// The site's Worker (wrangler.jsonc main): the static site is served from the assets binding as before; only /api/*
// reaches this code (assets.run_worker_first). Routes:
//   GET  /api/presence?room=<cell|scene>[&pref=<shard>]   WebSocket into a shard of that region cell's Room (G5d: c<ix>-<iy>; Durable Objects;
//        G4b: the Counter picks the shard, a party member's `pref` first when it has room; worker/presence.js; a
//        signed-in player's account id goes along from the session cookie, for the chat: worker/chat.js)
//   GET  /api/party?new=1 | ?code=XXXXXX   WebSocket into a co-op party (G4b, worker/party.js; rate-limited per IP)
//   POST /api/ask                       "Hỏi thêm" NPC (G4b, worker/ask.js): 503 "chưa bật" until a provider is chosen
//   GET  /api/presence/count            {total, rooms, provinces}: aggregated numbers only (cached 20 s per colo)
//   /api/auth/{me,signup,login,logout,profile,delete,reset-request,reset-confirm}   worker/auth.js
//   /api/game/{start,event} (POST, signed in), /api/game/board (GET, public)   worker/progress.js (G3 competition)
//   GET|PUT|DELETE /api/save           the end-to-end encrypted cloud save (signed in): worker/save.js
//   POST /api/perf (one beacon of coarse performance buckets), GET /api/perf (owner, PERF_KEY)   worker/perf.js
//   POST /api/report                    a player's fault report → a public GitHub issue (worker/report.js); works while online play is off
//   scheduled (cron, wrangler.jsonc triggers)   report.js dropOldPictures; auth.js purge:expired sessions / reset codes, spent rate windows; chat.js mailReportCount: the day's chat report count to the owner
// Playing together is off until the legal side is clear (the one switch: web/js/ext/game/online.js): every route answers a
// plain 503 (the page then plays alone) but /api/perf, /api/report, /api/ask (its own switch) and what deleting an old account needs (sign in, sign out, delete); the purge goes on, the
// report mail does not.
// Every /api request needs an allowed Origin (the site itself, atlasvn.online, www) except the public count.
import { Room, Counter, isRoom, originOk, roomKey, capOf, MAX_SHARDS, PID_HEADER } from "./presence.js";
import { Party, cleanCode, newCode } from "./party.js";
import { handleAsk } from "./ask.js";
import { handleAuth, purge, hit, currentPlayer } from "./auth.js";
import { handleGame } from "./progress.js";
import { handlePerf } from "./perf.js";
import { handleReport, dropOldPictures } from "./report.js";
import { handleSave } from "./save.js";
import { mailReportCount } from "./chat.js";
import { onlineIn } from "../web/js/ext/game/online.js";

export { Room, Counter, Party };

const SEC = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin" };
const withSec = (res) => { const r = new Response(res.body, res); for (const [k, v] of Object.entries(SEC)) r.headers.set(k, v); return r; };

export default {
  async scheduled(_ev, env, ctx) {
    ctx.waitUntil(purge(env).catch((err) => console.error("purge failed", err?.name || "error")));
    ctx.waitUntil(dropOldPictures(env, Date.now()).catch((err) => console.error("old pictures", err?.message || "error")));
    if (onlineIn(env)) ctx.waitUntil(mailReportCount(env, Date.now()).catch((err) => console.error("report mail failed", err?.name || "error")));
  },
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    if (!onlineIn(env) && !/^\/api\/(perf|ask|report|auth\/(login|logout|delete))$/.test(url.pathname)) return new Response("off", { status: 503, headers: SEC });
    try {
      if (url.pathname === "/api/presence/count") {
        if (req.method !== "GET" || !env.COUNTER) return new Response(null, { status: env.COUNTER ? 405 : 404 });
        const cache = typeof caches !== "undefined" ? caches.default : null, key = new Request(url.origin + url.pathname);
        const hitRes = await cache?.match(key);
        if (hitRes) return hitRes;
        const body = await (await env.COUNTER.get(env.COUNTER.idFromName("global")).fetch("https://counter/")).text();
        const res = new Response(body, { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=20", ...SEC } });
        if (cache) ctx.waitUntil(cache.put(key, res.clone()));
        return res;
      }
      // a browser sends Origin on every POST and WebSocket; a same-origin GET (/api/auth/me) may come without one
      const plainGet = req.method === "GET" && !req.headers.get("Origin") && req.headers.get("Upgrade") !== "websocket";
      if (!plainGet && !originOk(req, env)) return new Response("forbidden", { status: 403, headers: SEC });
      if (url.pathname === "/api/presence") {
        const room = url.searchParams.get("room");
        if (!isRoom(room) || req.headers.get("Upgrade") !== "websocket" || !env.ROOM) return new Response("bad request", { status: 400, headers: SEC });
        return joinRoom(req, env, room, url.searchParams.get("pref"));
      }
      if (url.pathname === "/api/party") return joinParty(req, env, url); // (a 101 answer is passed on as it is)
      if (url.pathname === "/api/perf") return withSec(await handlePerf(req, env));
      if (url.pathname === "/api/report") return withSec(await handleReport(req, env, ctx));
      if (url.pathname === "/api/save") return withSec(await handleSave(req, env));
      if (url.pathname === "/api/ask") return withSec(await handleAsk(req, env, ctx));
      const m = url.pathname.match(/^\/api\/auth\/([a-z-]{2,16})$/);
      if (m) return withSec(await handleAuth(req, env, ctx, m[1]));
      const g = url.pathname.match(/^\/api\/game\/(start|event|board)$/);
      if (g) return withSec(await handleGame(req, env, ctx, g[1]));
      return new Response("not found", { status: 404, headers: SEC });
    } catch (err) {
      console.error("api error", url.pathname, err?.name || "error"); // no request data in logs
      return new Response(JSON.stringify({ ok: false, error: "Something went wrong. Try again later." }), { status: 500, headers: { "Content-Type": "application/json", ...SEC } });
    }
  },
};

// G4b: a scene's shard from the Counter (a party member's shard first), then the socket; a shard that answers "full"
// (the Counter's numbers lag the rooms by a moment) is marked full and the next pick is tried.
async function joinRoom(req, env, scene, prefRaw) {
  const pref = /^\d$/.test(prefRaw || "") && +prefRaw < MAX_SHARDS ? +prefRaw : null, cap = capOf(env);
  // per IP before the Counter is asked: a script opening sockets cannot fill a scene's picks (none when D1 is not bound)
  if (env.DB && env.PIN_PEPPER && !(await hit(env, "room_ip", req.headers.get("CF-Connecting-IP") || "local", Date.now()))) return new Response("slow down", { status: 429, headers: SEC });
  const counter = env.COUNTER?.get(env.COUNTER.idFromName("global"));
  // the Room learns the signed-in account here, from the session cookie (the chat: worker/chat.js); a client's own header goes
  const headers = new Headers(req.headers), who = env.DB ? await currentPlayer(env, req).catch(() => null) : null;
  headers.delete(PID_HEADER);
  if (who) headers.set(PID_HEADER, who.id);
  let full = null;
  for (let i = 0; i < 3; i++) {
    let shard = 0;
    if (counter) {
      try { shard = (await (await counter.fetch("https://counter/pick", { method: "POST", body: JSON.stringify({ scene, pref, cap, full }) })).json()).shard; } catch { shard = 0; }
      if (shard == null) return new Response("scene full", { status: 503, headers: SEC });
    }
    const u = new URL(req.url);
    u.search = `?room=${encodeURIComponent(roomKey(scene, shard))}`;
    const res = await env.ROOM.get(env.ROOM.idFromName(roomKey(scene, shard))).fetch(new Request(u, { headers }));
    if (res.status !== 503 || !counter) return res;
    full = shard;
  }
  return new Response("scene full", { status: 503, headers: SEC });
}

// G4b: create (?new=1: an unused random code) or join (?code=) a party. Rate-limited per IP before any Durable Object
// is touched; needs D1 for the limits (no limits, no parties).
async function joinParty(req, env, url) {
  if (req.headers.get("Upgrade") !== "websocket" || req.method !== "GET") return new Response("bad request", { status: 400, headers: SEC });
  if (!env.PARTY || !env.DB || !env.PIN_PEPPER) return new Response("parties are off", { status: 503, headers: SEC });
  const create = url.searchParams.get("new") === "1", code = cleanCode(url.searchParams.get("code"));
  if (!create && !code) return new Response("bad request", { status: 400, headers: SEC });
  if (!(await hit(env, "party_ip", req.headers.get("CF-Connecting-IP") || "local", Date.now()))) return new Response("slow down", { status: 429, headers: SEC });
  for (let i = 0; i < (create ? 4 : 1); i++) {
    const c = create ? newCode() : code, u = new URL("https://party/");
    u.search = `?op=${create ? "create" : "join"}&code=${c}`; // built here: nothing the client sent reaches the op
    const res = await env.PARTY.get(env.PARTY.idFromName(c)).fetch(new Request(u, { headers: req.headers }));
    if (!(create && res.status === 409)) return res;
  }
  return new Response("try again", { status: 503, headers: SEC });
}
