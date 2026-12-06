// Online presence for the role-play mode (phase G0): one Durable Object per city room (Room) and one global counter
// (Counter). A player is {display name, home province, avatar look code}; moves, emotes and preset greetings (old
// clients) are small integers; signed-in players' free-text chat follows worker/chat.js's rules (owner 2026-12-06). Rooms use the hibernatable WebSocket API (a sleeping room costs nothing).
// Nothing here stores or logs an identity: the counter only keeps numbers per room and per home province.

import manifest from "../web/data/game/manifest.json" with { type: "json" };
import questData from "../web/data/game/quests.json" with { type: "json" };
import { activeEvents, nextChange, STORMS_URL } from "../web/js/ext/game/events.js";
import { cleanChat, chatKey, account, chatRate, keepReport, confirmAge, chatState, NEAR_CHAT_M, RING, BLOCKS } from "./chat.js";
// one room per role-play scene (G2: the 65 scenes of web/data/game/manifest.json, bundled in at deploy)
export const ROOMS = manifest.cities.map((c) => c.id);
// G5d: rooms keyed by region cells: "c<ix>-<iy>", the 25.6 km cell (128 atlas map units, one z7 country tile) that holds
// the scene's centre (web/js/ext/game/net.js cellOf), so nearby scenes share a room; positions are metres east / north of
// the cell's centre. Scene ids stay valid (an older client's rooms).
export const CELL = 128;
export const cellOf = (mx, my) => `c${Math.floor(mx / CELL)}-${Math.floor(my / CELL)}`;
/** A scene id or a region cell (0..99 each way: the atlas map is under 12,800 units). */
export const isRoom = (id) => ROOMS.includes(id) || (typeof id === "string" && /^c\d{1,2}-\d{1,2}$/.test(id));
// the 34 provinces of 2025 (web/data/states.json abbr; tests/test check it)
export const PROVINCES = ["AGI", "BNI", "CMA", "CTH", "CBA", "DNA", "DLA", "DBI", "DNI", "DTH", "GLA", "HN", "HTI", "HPH", "HUE",
  "HYE", "KHO", "LCH", "LDO", "LSO", "LCA", "NAN", "NBI", "PTH", "QNG", "QNI", "QTR", "SLA", "TNI", "TNG", "THO", "HCM", "TQU", "VLO"];
export const N_EMOTES = 8, N_GREETS = 8; // indexes into the client's lists (ext/game/data.js EMOTES, GREETS)
export const ROOM_CAP = 120;
// G4b sharding: a scene past ROOM_CAP spills into more Durable Objects, "hcm" (shard 0, the G0 name), "hcm~1", …
// The Counter picks the shard (worker/index.js asks it before connecting): a party member's shard when the client names
// one that has room, else the least full open shard, else the next new one. env.ROOM_CAP (dev only: a low test cap)
// lowers the cap, never raises it.
export const MAX_SHARDS = 8;
export const PICK_MS = 30e3; // a pick not yet seen in its room's report counts this long
export const capOf = (env) => { const n = parseInt(env?.ROOM_CAP, 10); return n >= 1 && n <= ROOM_CAP ? n : ROOM_CAP; };
export const roomKey = (scene, shard) => (shard ? `${scene}~${shard}` : scene);
/** "hcm~2" → {scene: "hcm", shard: 2}; null for anything that is not a scene id (with a shard 1..MAX_SHARDS-1). */
export function parseRoom(key) {
  const m = typeof key === "string" && key.match(/^([a-z0-9-]{2,40})(?:~([1-9]\d?))?$/);
  if (!m || !isRoom(m[1])) return null;
  const shard = m[2] ? +m[2] : 0;
  return shard < MAX_SHARDS ? { scene: m[1], shard } : null;
}
// sockets per client IP in one room: one script could otherwise take all ROOM_CAP places (idle sockets never expire).
// Not 1-2: mobile carriers put many phones behind one CGNAT address.
export const PER_IP = 8;
export const NEAR_M = 400; // positions are relayed only to players within this distance (interest radius)
export const MAX_MSG = 600; // UTF-16 units (a 160-character chat line of emoji is 320)
export const PID_HEADER = "X-Vnciv-Player"; // worker/index.js → Room: the signed-in account (set there from the cookie, never by a client)
const RATE = 8, BURST = 16; // messages per second per socket (token bucket); 3 overflows in a row close the socket
// Tag (owner 2026-12-06): a signed-in player challenges another within TAG_ASK_M; on "yes" the challenger is "it" and
// chases for TAG_MS; a touch (the two last positions within TAG_HIT_M) passes "it" on, with TAG_SAFE before it can pass back.
// Whoever is not "it" when the time runs out wins. The game lives on the two sockets' attachments only (nothing stored).
export const TAG_ACTS = ["ask", "yes", "no", "hit", "quit"];
export const TAG_ASK_M = 30, TAG_HIT_M = 3, TAG_MS = 90e3, TAG_SAFE = 3e3, TAG_ASK_MS = 20e3, TAG_GAP = 5e3;
const WORLD_M = 16000; // |x|, |y| bound (metres from a scene's centre, or G5d a region cell's: 12.8 km + a scene's half)

// A display name: 2–20 letters, digits, spaces and . - _ ' (any script); no links, no control characters.
export function cleanName(s) {
  if (typeof s !== "string") return null;
  const n = s.normalize("NFC").replace(/\s+/g, " ").trim();
  if ([...n].length < 2 || [...n].length > 20) return null;
  if (!/^[\p{L}\p{M}\p{N} .'_-]+$/u.test(n)) return null;
  if (/https?|www\.|\.(com|net|vn|org)\b/i.test(n)) return null;
  return n;
}
// The avatar look: up to 6 small integers (hair, outfit, hat, skin, colour, body), each 0..15, as a short string.
export function cleanLook(s) {
  return typeof s === "string" && /^[0-9a-f]{1,6}$/.test(s) ? s : null;
}
export const cleanHome = (s) => (PROVINCES.includes(s) ? s : null);

/** Validate one client message (already JSON-parsed). Returns a normalised copy or null. */
export function parseClient(raw) {
  if (typeof raw !== "string" || raw.length > MAX_MSG) return null;
  let m;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  const num = (v, lim) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= lim ? Math.round(v * 10) / 10 : null);
  const idx = (v, n) => (Number.isInteger(v) && v >= 0 && v < n ? v : null);
  switch (m.t) {
    case "hello": {
      const name = cleanName(m.name), home = cleanHome(m.home), look = cleanLook(m.look);
      return name && home && look ? { t: "hello", name, home, look } : null;
    }
    case "pos": {
      const x = num(m.x, WORLD_M), y = num(m.y, WORLD_M), r = num(m.r, 7);
      return x == null || y == null || r == null ? null : { t: "pos", x, y, r };
    }
    case "emote": { const e = idx(m.e, N_EMOTES); return e == null ? null : { t: "emote", e }; } // (emotes and greetings: old clients; the page has chat since 2026-12-06)
    case "chat": return typeof m.text === "string" ? { t: "chat", text: m.text, near: m.near === true } : null; // (its text: chat.js cleanChat, with an answer)
    case "age": return m.ok === true ? { t: "age" } : null; // ("I am 13 or older", once per account: chat.js confirmAge)
    case "report": return typeof m.m === "string" && /^[0-9a-f]{8}$/.test(m.m) ? { t: "report", m: m.m } : null;
    case "block": return Array.isArray(m.k) && m.k.length <= BLOCKS && m.k.every((k) => typeof k === "string" && /^[0-9a-f]{12}$/.test(k)) ? { t: "block", k: [...new Set(m.k)] } : null; // (the whole list: it replaces the last)
    case "tag": { // (a challenge to tag and its game: Room.tag)
      const to = typeof m.to === "string" && /^[0-9a-f]{8}$/.test(m.to) ? m.to : null;
      return TAG_ACTS.includes(m.a) && (to || m.a === "hit" || m.a === "quit") ? { t: "tag", a: m.a, ...(to ? { to } : {}) } : null;
    }
    case "greet": { const g = idx(m.g, N_GREETS); return g == null ? null : { t: "greet", g }; }
    default: return null;
  }
}

/** Token bucket per socket; returns false when the message must be dropped. Mutates `a` (the socket's attachment). */
export function allow(a, now) {
  const dt = Math.max(0, (now - (a.rt || now)) / 1000);
  a.tok = Math.min(BURST, (a.tok ?? BURST) + dt * RATE);
  a.rt = now;
  if (a.tok < 1) { a.over = (a.over || 0) + 1; return false; }
  a.tok -= 1; a.over = 0;
  return true;
}
export const tooMuch = (a) => (a.over || 0) >= 3 * BURST;

const ALLOWED = ["https://atlasvn.online", "https://www.atlasvn.online"];
/** Origin check: the site itself (same origin: workers.dev, local wrangler dev) or the listed hosts. */
export function originOk(req, env) {
  const o = req.headers.get("Origin");
  if (!o) return false;
  if (o === new URL(req.url).origin) return true;
  const extra = String(env?.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return ALLOWED.includes(o) || extra.includes(o);
}

/** Per-room snapshot the counter keeps: {n, homes: {abbr: count}}. */
export function snapshot(attachments) {
  const homes = {};
  let n = 0;
  for (const a of attachments) if (a?.home) { n++; homes[a.home] = (homes[a.home] || 0) + 1; }
  return { n, homes };
}
/** Sum fresh room snapshots: {total, rooms: {room: n}, provinces: {abbr: n}}. Stale = older than maxAge ms. */
export function totals(rooms, now, maxAge = 5 * 60e3) {
  const out = { total: 0, rooms: {}, provinces: {} };
  for (const [room, s] of Object.entries(rooms)) {
    if (!s || now - s.at > maxAge) continue;
    out.total += s.n;
    const scene = parseRoom(room)?.scene || room; // G4b: shards add up into their scene
    out.rooms[scene] = (out.rooms[scene] || 0) + s.n;
    for (const [h, c] of Object.entries(s.homes)) out.provinces[h] = (out.provinces[h] || 0) + c;
  }
  return out;
}

// a short hash of the client IP, kept only on its socket while it is open (never sent, stored or logged)
export async function ipTag(ip) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`vnciv-room|${ip}`));
  return [...new Uint8Array(d, 0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// G3 shared events (web/js/ext/game/events.js): Tết countdown, Trung thu, a storm in the East Sea box. The storms
// file (the atlas's live storms.json, JMA) is read at most every STORM_MS per room; env.STORMS_URL overrides it (dev).
export const STORM_MS = 15 * 60e3;
let stormCache = { at: -Infinity, feed: null };
export async function stormFeed(env, now = Date.now()) {
  if (now - stormCache.at < STORM_MS) return stormCache.feed;
  let feed = null;
  try {
    const r = await fetch(env?.STORMS_URL || STORMS_URL, { headers: { Accept: "application/json" } });
    const d = r.ok ? await r.json() : null;
    feed = d?.schema === 1 && Array.isArray(d.storms) ? d : null;
  } catch { /* offline: dates only */ }
  stormCache = { at: now, feed };
  return feed;
}
export const resetStormCache = () => { stormCache = { at: -Infinity, feed: null }; };
export async function eventsNow(env, now = Date.now()) { return activeEvents(questData, now, await stormFeed(env, now)); }

const send = (ws, obj) => { try { ws.send(typeof obj === "string" ? obj : JSON.stringify(obj)); } catch { /* closed */ } };
const peer = (a) => ({ id: a.id, name: a.name, home: a.home, look: a.look, x: a.x, y: a.y, r: a.r, k: a.ck }); // (k: a signed-in player's chat key)

export class Room {
  // ring: the last RING chat lines (id → {id, pid, room, text, at}), in memory only, for reports to name (lost when the room sleeps)
  constructor(state, env) { this.state = state; this.env = env; this.lastReport = 0; this.ring = new Map(); }

  async fetch(req) {
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    const room = new URL(req.url).searchParams.get("room");
    const ip = await ipTag(req.headers.get("CF-Connecting-IP") || ""); // first: no await between the checks and accept
    const pid = req.headers.get(PID_HEADER) || null, ck = pid ? await chatKey(this.env, pid) : undefined;
    const all = this.state.getWebSockets();
    if (!parseRoom(room)) return new Response("bad room", { status: 400 });
    if (all.length >= capOf(this.env)) return new Response("room full", { status: 503 });
    if (all.filter((s) => s.deserializeAttachment()?.ip === ip).length >= PER_IP) return new Response("too many connections", { status: 429 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ id: crypto.randomUUID().slice(0, 8), room, ip, tok: BURST, rt: Date.now(), pid, ck });
    return new Response(null, { status: 101, webSocket: client });
  }

  others(ws) { return this.state.getWebSockets().filter((s) => s !== ws); }

  async webSocketMessage(ws, raw) {
    const a = ws.deserializeAttachment() || {};
    const now = Date.now();
    if (!allow(a, now)) {
      ws.serializeAttachment(a);
      if (tooMuch(a)) ws.close(1008, "rate");
      return;
    }
    const m = parseClient(typeof raw === "string" ? raw : "");
    if (!m) { ws.serializeAttachment(a); return; } // invalid: dropped silently
    if (m.t === "hello") {
      const first = !a.home;
      // a signed-in player shows under the account's name (what the chat's reports and bans refer to)
      const acc = a.pid ? await account(this.env, a.pid, now) : null;
      if (!acc) { delete a.pid; delete a.ck; }
      Object.assign(a, { name: acc?.name || m.name, home: m.home, look: m.look, x: a.x ?? 0, y: a.y ?? 0, r: a.r ?? 0 });
      ws.serializeAttachment(a);
      const peers = this.others(ws).map((s) => s.deserializeAttachment()).filter((p) => p?.home).map(peer); // everyone's name and look; positions follow from nearby players
      send(ws, { t: "welcome", id: a.id, peers, n: this.count(), shard: parseRoom(a.room)?.shard ?? 0, chat: chatState(acc), ...(acc?.until ? { until: acc.until } : {}) });
      send(ws, { t: "events", list: await eventsNow(this.env, now) });
      await this.arm(now);
      const msg = JSON.stringify({ t: "join", p: peer(a), n: this.count() });
      for (const s of this.others(ws)) if (s.deserializeAttachment()?.home) send(s, msg); // a socket gets the list in its welcome
      if (first) await this.report();
      return;
    }
    if (!a.home) { ws.serializeAttachment(a); return; } // nothing before hello
    if (m.t === "chat" || m.t === "report" || m.t === "block" || m.t === "age") { ws.serializeAttachment(a); return this.chat(ws, a, m, now); }
    if (m.t === "tag") return this.tag(ws, a, m, now);
    let out;
    if (m.t === "pos") { a.x = m.x; a.y = m.y; a.r = m.r; out = { t: "pos", id: a.id, x: m.x, y: m.y, r: m.r }; }
    else if (m.t === "emote") out = { t: "emote", id: a.id, e: m.e };
    else out = { t: "greet", id: a.id, g: m.g };
    ws.serializeAttachment(a);
    const msg = JSON.stringify(out);
    for (const s of this.others(ws)) {
      const b = s.deserializeAttachment();
      if (b?.home && near(a, b)) send(s, msg);
    }
    if (now - this.lastReport > 60e3) await this.report();
  }

  // --- chat (worker/chat.js) ---------------------------------------------------------------------------------------
  async chat(ws, a, m, now) {
    if (m.t === "block") { a.blocks = m.k; return ws.serializeAttachment(a); }
    if (!a.pid) return send(ws, { t: "chatx", s: "guest" });
    if (m.t === "age") { await confirmAge(this.env, a.pid, now); return send(ws, { t: "chatx", s: chatState(await account(this.env, a.pid, now)) }); }
    if (m.t === "report") {
      const line = this.ring.get(m.m);
      if (!line || line.pid === a.pid) return;
      return send(ws, { t: "chatx", s: (await keepReport(this.env, line, a.pid, now)) ? "reported" : "slow" });
    }
    const c = cleanChat(m.text);
    if (c.e) return send(ws, { t: "chatx", s: c.e });
    const acc = await account(this.env, a.pid, now);
    if (chatState(acc) !== "on") return send(ws, { t: "chatx", s: chatState(acc), ...(acc?.until ? { until: acc.until } : {}) });
    if (!(await chatRate(this.env, a.pid, now))) return send(ws, { t: "chatx", s: "slow" });
    const id = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
    this.ring.set(id, { id, pid: a.pid, room: a.room, text: c.text, at: now });
    if (this.ring.size > RING) this.ring.delete(this.ring.keys().next().value);
    const msg = JSON.stringify({ t: "chat", id, from: a.id, k: a.ck, name: a.name, text: c.text, ...(m.near ? { near: 1 } : {}) });
    send(ws, msg); // (the sender sees the line as delivered: masked, with its id)
    for (const s of this.others(ws)) {
      const b = s.deserializeAttachment();
      if (!b?.pid || !b.home || b.blocks?.includes(a.ck) || a.blocks?.includes(b.ck)) continue;
      if (m.near && Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0)) > NEAR_CHAT_M) continue;
      send(s, msg);
    }
  }

  // --- tag (TAG_* above) --------------------------------------------------------------------------------------------
  tag(ws, a, m, now) {
    const x = (s) => { ws.serializeAttachment(a); return send(ws, { t: "tag", a: "x", s }); };
    if (!a.pid) return x("guest");
    const live = (p) => p.tg && p.tg.end > now;
    const find = (id) => this.others(ws).find((s) => s.deserializeAttachment()?.id === id);
    const id = m.to ?? a.tg?.w, s = id && find(id), b = s?.deserializeAttachment();
    const both = (mine, theirs) => { ws.serializeAttachment(a); s.serializeAttachment(b); send(ws, { t: "tag", ...mine }); send(s, { t: "tag", ...theirs }); };
    if (m.a === "hit" || m.a === "quit") {
      if (!live(a)) { delete a.tg; return ws.serializeAttachment(a); }
      if (!b || b.tg?.w !== a.id) { delete a.tg; return x("left"); }
      if (m.a === "quit") { delete a.tg; delete b.tg; return both({ a: "end", s: "quit" }, { a: "end", s: "quit", name: a.name }); }
      if (!a.tg.it || now < a.tg.safe || Math.hypot(a.x - b.x, a.y - b.y) > TAG_HIT_M) return ws.serializeAttachment(a);
      const left = a.tg.end - now, safe = now + TAG_SAFE;
      a.tg = { ...a.tg, it: false, safe }; b.tg = { ...b.tg, it: true, safe };
      return both({ a: "it", it: false, left }, { a: "it", it: true, left });
    }
    // (a blocked player is "gone": a block is never revealed)
    if (!b?.pid || !b.home || a.blocks?.includes(b.ck) || b.blocks?.includes(a.ck)) return x("gone");
    if (m.a === "ask") {
      if (now - (a.askAt || 0) < TAG_GAP) return x("slow");
      if (Math.hypot(a.x - b.x, a.y - b.y) > TAG_ASK_M) return x("far");
      if (live(a) || live(b)) return x("busy");
      a.ask = { to: b.id, at: now }; a.askAt = now;
      ws.serializeAttachment(a);
      return send(s, { t: "tag", a: "ask", from: a.id, name: a.name });
    }
    if (b.ask?.to !== a.id) return x("gone");
    const fresh = now - b.ask.at <= TAG_ASK_MS;
    delete b.ask;
    if (m.a === "no") { s.serializeAttachment(b); return send(s, { t: "tag", a: "no", name: a.name }); }
    if (!fresh || live(a) || live(b)) { s.serializeAttachment(b); return x(fresh ? "busy" : "gone"); }
    const end = now + TAG_MS, safe = now + TAG_SAFE;
    b.tg = { w: a.id, it: true, end, safe }; a.tg = { w: b.id, it: false, end, safe };
    return both({ a: "go", w: b.id, name: b.name, it: false, left: TAG_MS }, { a: "go", w: a.id, name: a.name, it: true, left: TAG_MS });
  }

  // Wake when a date-based event starts or ends (and every STORM_MS for storms) while anyone is here; push the list.
  async arm(now) {
    if (!this.state.storage?.setAlarm) return;
    const next = Math.min(nextChange(questData, now) ?? Infinity, now + STORM_MS);
    const cur = await this.state.storage.getAlarm?.();
    if (!cur || cur > next || cur <= now) await this.state.storage.setAlarm(next);
  }
  async alarm() {
    const now = Date.now(), socks = this.state.getWebSockets().filter((s) => s.deserializeAttachment()?.home);
    if (!socks.length) return; // an empty room sleeps; the next hello arms it again
    const msg = JSON.stringify({ t: "events", list: await eventsNow(this.env, now) });
    for (const s of socks) send(s, msg);
    await this.state.storage.setAlarm(Math.min(nextChange(questData, now) ?? Infinity, now + STORM_MS));
  }

  count(gone) { return this.state.getWebSockets().filter((s) => s !== gone && s.deserializeAttachment()?.home).length; }

  async webSocketClose(ws) { await this.left(ws); }
  async webSocketError(ws) { await this.left(ws); }
  async left(ws) {
    const a = ws.deserializeAttachment();
    try { ws.close(1000, "bye"); } catch { /* already closed */ }
    if (!a?.home) return;
    if (a.tg?.end > Date.now()) { // (a tag game ends when one of the two leaves)
      const s = this.others(ws).find((o) => o.deserializeAttachment()?.id === a.tg.w), b = s?.deserializeAttachment();
      if (b?.tg?.w === a.id) { delete b.tg; s.serializeAttachment(b); send(s, { t: "tag", a: "end", s: "left", name: a.name }); }
    }
    const msg = JSON.stringify({ t: "leave", id: a.id, n: this.count(ws) });
    for (const s of this.others(ws)) send(s, msg);
    await this.report(ws);
  }

  // Tell the counter this room's numbers (names never leave the room).
  async report(gone) {
    this.lastReport = Date.now();
    const all = this.state.getWebSockets();
    const room = all.map((s) => s.deserializeAttachment()?.room).find(Boolean);
    const atts = all.filter((s) => s !== gone).map((s) => s.deserializeAttachment());
    if (!room || !this.env.COUNTER) return;
    const stub = this.env.COUNTER.get(this.env.COUNTER.idFromName("global"));
    try {
      await stub.fetch("https://counter/report", { method: "POST", body: JSON.stringify({ room, ...snapshot(atts) }) });
    } catch { /* the counter is best effort */ }
  }
}
const near = (a, b) => Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0)) <= NEAR_M;

export class Counter {
  constructor(state) { this.state = state; this.rooms = null; this.pending = {}; }
  async load() { this.rooms ??= (await this.state.storage.get("rooms")) || {}; }
  async fetch(req) {
    await this.load();
    const now = Date.now();
    if (req.method === "POST") {
      let b;
      try { b = await req.json(); } catch { return new Response("bad", { status: 400 }); }
      if (new URL(req.url).pathname === "/pick") return Response.json({ shard: this.pick(b, now) });
      if (!parseRoom(b?.room) || !Number.isInteger(b.n) || b.n < 0 || b.n > ROOM_CAP) return new Response("bad", { status: 400 });
      const homes = {};
      for (const [h, c] of Object.entries(b.homes || {})) if (cleanHome(h) && Number.isInteger(c) && c > 0) homes[h] = c;
      this.rooms[b.room] = { n: b.n, homes, at: now };
      delete this.pending[b.room]; // the room's own number now holds the sockets it accepted
      for (const [k, s] of Object.entries(this.rooms)) if (!s || now - s.at > 5 * 60e3) delete this.rooms[k]; // stale rooms are not kept forever
      await this.state.storage.put("rooms", this.rooms);
      return new Response("ok");
    }
    return Response.json(totals(this.rooms, now));
  }
  /**
   * The shard for a new socket in scene b.scene: b.pref (a party member's shard, from the client: only a placement hint,
   * the room still enforces its cap) when it is open and has room, else the least full open shard, else the lowest unused one; null
   * when all MAX_SHARDS are full. b.full = a shard that just answered "room full" (counted as full until it reports).
   * The pick is held as pending for PICK_MS (in memory, never in the room's reported number) so a burst of joins spreads
   * before the rooms report; a refused or abandoned handshake simply expires, and the room's next report replaces them.
   */
  pick(b, now) {
    const scene = b?.scene, cap = Math.min(ROOM_CAP, Math.max(1, b?.cap | 0 || ROOM_CAP));
    if (!isRoom(scene)) return null;
    const live = (k) => { const s = this.rooms[roomKey(scene, k)]; return s && now - s.at <= 5 * 60e3 ? s : null; };
    if (Number.isInteger(b.full) && b.full >= 0 && b.full < MAX_SHARDS) this.rooms[roomKey(scene, b.full)] = { n: cap, homes: {}, at: now };
    const held = (k) => {
      const key = roomKey(scene, k), a = (this.pending[key] || []).filter((t) => now - t < PICK_MS);
      if (a.length) this.pending[key] = a; else delete this.pending[key];
      return a.length;
    };
    const n = (k) => (live(k)?.n ?? 0) + held(k);
    let k = Number.isInteger(b.pref) && b.pref >= 0 && b.pref < MAX_SHARDS && (b.pref === 0 || live(b.pref) || held(b.pref)) && n(b.pref) < cap ? b.pref : null;
    if (k == null) {
      const open = [...Array(MAX_SHARDS).keys()].filter((i) => (i === 0 || live(i) || held(i)) && n(i) < cap);
      k = open.length ? open.reduce((a, i) => (n(i) < n(a) ? i : a)) : [...Array(MAX_SHARDS).keys()].find((i) => n(i) < cap) ?? null;
    }
    if (k != null) (this.pending[roomKey(scene, k)] ||= []).push(now);
    return k;
  }
}
