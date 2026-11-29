// The site's Worker (wrangler.jsonc main): the static site is served from the assets binding as before; only /api/*
// reaches this code (assets.run_worker_first). Routes:
//   GET  /api/presence?room=hcm|hn|dn   WebSocket into that city's Room (Durable Object)
//   GET  /api/presence/count            {total, rooms, provinces}: aggregated numbers only (cached 20 s per colo)
//   /api/auth/{me,signup,login,logout,profile,delete,reset-request,reset-confirm}   worker/auth.js
//   /api/game/{start,event} (POST, signed in), /api/game/board (GET, public)   worker/progress.js (G3 competition)
//   scheduled (cron, wrangler.jsonc triggers)   auth.js purge: expired sessions / reset codes, spent rate windows
// Every /api request needs an allowed Origin (the site itself, atlasvn.online, www) except the public count.
import { Room, Counter, ROOMS, originOk } from "./presence.js";
import { handleAuth, purge } from "./auth.js";
import { handleGame } from "./progress.js";

export { Room, Counter };

const SEC = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin" };
const withSec = (res) => { const r = new Response(res.body, res); for (const [k, v] of Object.entries(SEC)) r.headers.set(k, v); return r; };

export default {
  async scheduled(_ev, env, ctx) {
    ctx.waitUntil(purge(env).catch((err) => console.error("purge failed", err?.name || "error")));
  },
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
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
        if (!ROOMS.includes(room) || req.headers.get("Upgrade") !== "websocket" || !env.ROOM) return new Response("bad request", { status: 400, headers: SEC });
        return env.ROOM.get(env.ROOM.idFromName(room)).fetch(req);
      }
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
