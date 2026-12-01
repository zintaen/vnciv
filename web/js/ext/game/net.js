// Role-play mode: the Worker's API from the page (same origin; worker/index.js). On a host without it (GitHub Pages,
// `pipeline serve`) every call reports "offline" and the mode plays solo.

const BASE = "api/";
/** Hosts that run the Worker (atlasvn.online, workers.dev, `wrangler dev` on :8787, or ?api=1): elsewhere nothing is asked. */
export const apiHost = (loc = location) => /(^|\.)atlasvn\.online$|\.workers\.dev$/.test(loc.hostname) || loc.port === "8787" || /[?&]api=1/.test(loc.search);
/** G5d: the presence room of a map point: its 25.6 km region cell (worker/presence.js cellOf, the same rule). */
export const CELL = 128;
export const cellOf = (mx, my) => `c${Math.floor(mx / CELL)}-${Math.floor(my / CELL)}`;
/** The cell's centre (map units): positions in a cell room are metres east / north of it. */
export const cellCentre = (mx, my) => [(Math.floor(mx / CELL) + 0.5) * CELL, (Math.floor(my / CELL) + 0.5) * CELL];
export const apiUrl = (p) => new URL(BASE + p, document.baseURI).href;

/** JSON call to /api/<path> (a body is sent as JSON). → {ok, status, body} (body null on a non-JSON answer: no API on this host). */
export async function api(path, { method = "GET", body } = {}) {
  try {
    const res = await fetch(apiUrl(path), body === undefined
      ? { method, credentials: "same-origin" }
      : { method, credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const isJson = (res.headers.get("Content-Type") || "").includes("application/json");
    const data = isJson ? await res.json() : null;
    return { ok: res.ok && !!data?.ok, status: res.status, body: data };
  } catch { return { ok: false, status: 0, body: null }; }
}
/** /api/auth/<action>: GET without a body, else POST. */
export const auth = (action, body) => api(`auth/${action}`, body === undefined ? {} : { method: "POST", body });

/** Is the API on this host? (a JSON answer from /api/auth/me, even "accounts off") */
export async function available() {
  const r = await auth("me");
  return r.body ? r : null;
}

/**
 * Presence socket for one city room. handlers: {welcome, join, pos, leave, emote, greet, state(s: "on"|"off"|"full")}.
 * Reconnects with back-off while open. Returns {send(obj), close()}. query() (G4b): extra "&pref=<shard>" asked on
 * every (re)connect, so a party is kept together in a scene's shard.
 */
export function presence(room, hello, handlers, query = () => "") {
  let ws = null, closed = false, wait = 1000, timer = 0;
  function connect() {
    try { ws = new WebSocket(apiUrl(`presence?room=${room}${query() || ""}`).replace(/^http/, "ws")); } catch { handlers.state?.("off"); return; }
    ws.onopen = () => { wait = 1000; ws.send(JSON.stringify({ t: "hello", ...hello() })); handlers.state?.("on"); };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      handlers[m.t]?.(m);
    };
    ws.onclose = (e) => {
      handlers.state?.("off");
      if (!closed) { timer = setTimeout(connect, wait); wait = Math.min(30000, wait * 2); }
    };
  }
  connect();
  return {
    send(obj) { if (ws?.readyState === 1) ws.send(JSON.stringify(obj)); },
    rehello() { if (ws?.readyState === 1) ws.send(JSON.stringify({ t: "hello", ...hello() })); },
    close() { closed = true; clearTimeout(timer); try { ws?.close(1000); } catch { /* gone */ } },
  };
}
