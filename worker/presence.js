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
export const N_EMOTES = 8, N_GREETS = 8; // 0=wave, 1=clink, 2=thumbs_up, 3=laugh, 4=bow, 5=sit_sip, 6=photo_pose, 7=celebrate (M4-Net co-op)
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
// Living-world PvP, vehicle fire/explosion sync, passenger pillion/co-riding, and hospital 115 revival:
export const VEH_KINDS = ["bicycle", "xichlo", "underbone", "scooter", "bagac", "sedan", "suv", "bus", "xuong", "boat_motor"];
export const PVP_HIT_M = 3.0, PVP_HIT_MS = 350, PVP_RAM_M = 5.5, PVP_RAM_MS = 500, REVIVE_SAFE_MS = 5000;
export const BURN_MS = 4000, BURN_GAP_MS = 3000, MAX_BURNS = 16, BLAST_R = 11, BURN_DIST_M = 25, RIDE_JOIN_M = 4.0, SOOT_MS = 10000;
export const ACT_MAX = 16, VEH_DMG_MAX = 3, WANTED_MAX = 4;
export const RACE_ACTS = ["ask", "yes", "no", "cp", "quit"];
export const RACE_CP_MAX = 64, RACE_MS_MAX = 3600e3;
export const SNAP_M = 30, SNAP_GAP_MS = 1500;
const PVP_MOVE_DMG = [12, 16, 22];
const VEH_MASS = { bicycle: 85, xichlo: 180, underbone: 170, scooter: 190, bagac: 550, sedan: 1450, suv: 2200, bus: 12000, xuong: 140, boat_motor: 420 };
const PUSH_MAX = 4000, PUSH_GAP_MS = 40; // a push on a street thing: N·s at most per axis (a car at town speed on a scooter), and how often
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
      if (x == null || y == null || r == null) return null;
      const out = { t: "pos", x, y, r };
      if (m.hp !== undefined) { const hp = idx(m.hp, 101); if (hp == null) return null; out.hp = hp; }
      if (m.act !== undefined) { const act = idx(m.act, ACT_MAX); if (act == null) return null; out.act = act; }
      if (m.veh !== undefined && m.veh !== null) { if (!VEH_KINDS.includes(m.veh)) return null; out.veh = m.veh; }
      else if (m.veh === null) out.veh = null;
      if (m.vd !== undefined) { const vd = idx(m.vd, VEH_DMG_MAX + 1); if (vd == null) return null; out.vd = vd; }
      if (m.w !== undefined) { const w = idx(m.w, WANTED_MAX + 1); if (w == null) return null; out.w = w; }
      return out;
    }
    case "hit": {
      const to = typeof m.to === "string" && /^[0-9a-f]{8}$/.test(m.to) ? m.to : null;
      const move = idx(m.move ?? 0, PVP_MOVE_DMG.length);
      const dx = num(m.dx ?? 1, 1), dy = num(m.dy ?? 0, 1);
      return to && move != null && dx != null && dy != null ? { t: "hit", to, move, dx, dy } : null;
    }
    case "ram": {
      const to = typeof m.to === "string" && /^[0-9a-f]{8}$/.test(m.to) ? m.to : null;
      const veh = VEH_KINDS.includes(m.veh) ? m.veh : null;
      const speed = typeof m.speed === "number" && Number.isFinite(m.speed) && m.speed >= 0 && m.speed <= 60 ? Math.round(m.speed * 10) / 10 : null;
      const dx = num(m.dx ?? 1, 1), dy = num(m.dy ?? 0, 1);
      return to && veh && speed != null && dx != null && dy != null ? { t: "ram", to, veh, speed, dx, dy } : null;
    }
    case "veh": {
      const vid = typeof m.vid === "string" && /^[a-zA-Z0-9_-]{1,16}$/.test(m.vid) ? m.vid : null;
      if (!vid) return null;
      if (m.a === "explode") return { t: "veh", a: "explode", vid };
      if (m.a === "burn") {
        const x = num(m.x, WORLD_M), y = num(m.y, WORLD_M), kind = VEH_KINDS.includes(m.kind) ? m.kind : null;
        return x != null && y != null && kind ? { t: "veh", a: "burn", vid, x, y, kind } : null;
      }
      return null;
    }
    case "ride": {
      if (m.a === "leave") return { t: "ride", a: "leave" };
      if (m.a === "join") {
        const to = typeof m.to === "string" && /^[0-9a-f]{8}$/.test(m.to) ? m.to : null;
        const seat = Number.isInteger(m.seat ?? 1) && (m.seat ?? 1) >= 1 && (m.seat ?? 1) <= 4 ? (m.seat ?? 1) : null;
        return to && seat ? { t: "ride", a: "join", to, seat } : null;
      }
      return null;
    }
    case "revive": {
      const x = num(m.x, WORLD_M), y = num(m.y, WORLD_M);
      return x != null && y != null ? { t: "revive", x, y } : null;
    }
    case "emote": { const e = idx(m.e, N_EMOTES); return e == null ? null : { t: "emote", e }; }
    case "race": {
      if (!RACE_ACTS.includes(m.a)) return null;
      const out = { t: "race", a: m.a };
      if (m.to !== undefined) {
        if (typeof m.to !== "string" || !/^[0-9a-f]{8}$/.test(m.to)) return null;
        out.to = m.to;
      }
      if (m.id !== undefined) {
        if (typeof m.id !== "string" || !/^[a-zA-Z0-9_-]{1,32}$/.test(m.id)) return null;
        out.id = m.id;
      }
      if (m.n !== undefined) {
        if (!Number.isInteger(m.n) || m.n < 0 || m.n > RACE_CP_MAX) return null;
        out.n = m.n;
      }
      if (m.ms !== undefined) {
        if (typeof m.ms !== "number" || !Number.isFinite(m.ms) || m.ms < 0 || m.ms > RACE_MS_MAX) return null;
        out.ms = Math.round(m.ms);
      }
      return out;
    }
    case "snap": {
      const x = num(m.x, WORLD_M), y = num(m.y, WORLD_M);
      return x != null && y != null ? { t: "snap", x, y } : null;
    }
    case "push": { // a blow that set a thing of the street moving (web/js/ext/game/physics/street.js): where it was hit and how hard
      const v3 = (a, l) => (Array.isArray(a) && a.length === 3 && (a = a.map((v) => num(v, l))).every((v) => v != null) ? a : null);
      const kind = typeof m.kind === "string" && /^[a-z_]{1,16}$/.test(m.kind) ? m.kind : null, id = typeof m.id === "string" && /^[\w|@,:.-]{1,40}$/.test(m.id) ? m.id : null, p = v3(m.p, WORLD_M), j = v3(m.j, PUSH_MAX);
      return kind && id && p && j ? { t: "push", kind, id, p, j } : null;
    }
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
const peer = (a) => ({
  id: a.id, name: a.name, home: a.home, look: a.look, x: a.x, y: a.y, r: a.r, k: a.ck,
  ...(a.hp != null && a.hp !== 100 ? { hp: a.hp } : {}),
}); // (k: a signed-in player's chat key)

export class Room {
  // ring: the last RING chat lines (id → {id, pid, room, text, at}), in memory only, for reports to name (lost when the room sleeps)
  constructor(state, env) { this.state = state; this.env = env; this.lastReport = 0; this.ring = new Map(); this.burns = new Map(); }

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

  async webSocketMessage(ws, raw, now = Date.now()) {
    const a = ws.deserializeAttachment() || {};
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
      Object.assign(a, { name: acc?.name || m.name, home: m.home, look: m.look, x: a.x ?? 0, y: a.y ?? 0, r: a.r ?? 0, hp: a.hp ?? 100 });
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
    if (m.t === "hit" || m.t === "ram") return this.combat(ws, a, m, now);
    if (m.t === "veh") return this.vehicleSync(ws, a, m, now);
    if (m.t === "ride") return this.rideSync(ws, a, m);
    if (m.t === "revive") return this.reviveSync(ws, a, m, now);
    if (m.t === "race") return this.raceSync(ws, a, m, now);
    if (m.t === "snap") return this.snapSync(ws, a, m, now);
    if (m.t === "push") return this.pushSync(ws, a, m, now);
    let out;
    if (m.t === "pos") {
      const alive = (a.hp ?? 100) > 0;
      a.x = m.x; a.y = m.y; a.r = m.r;
      if (m.hp !== undefined && alive) a.hp = m.hp;
      if (m.act !== undefined) a.act = m.act;
      if ("veh" in m) a.veh = m.veh;
      if (m.vd !== undefined) a.vd = m.vd;
      if (m.w !== undefined) a.w = m.w;
      const hpOut = m.hp !== undefined ? (alive ? m.hp : a.hp) : undefined;
      out = {
        t: "pos", id: a.id, x: m.x, y: m.y, r: m.r,
        ...(hpOut !== undefined ? { hp: hpOut } : {}),
        ...(m.act !== undefined ? { act: m.act } : {}),
        ...("veh" in m ? { veh: m.veh } : {}),
        ...(m.vd !== undefined ? { vd: m.vd } : {}),
        ...(m.w !== undefined ? { w: m.w } : {}),
      };
    }
    else if (m.t === "emote") out = { t: "emote", id: a.id, e: m.e };
    else out = { t: "greet", id: a.id, g: m.g };
    ws.serializeAttachment(a);
    const msg = JSON.stringify(out);
    for (const s of this.others(ws)) {
      const b = s.deserializeAttachment();
      if (b?.home && near(a, b) && !a.blocks?.includes(b.ck) && !b.blocks?.includes(a.ck)) send(s, msg);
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

  // --- living-world multiplayer sync (PvP hit/ram, vehicle burn/explode, co-riding, 115 revival) ----------------
  broadcastNear(origin, obj, include = null) {
    const msg = JSON.stringify(obj);
    if (include) send(include, msg);
    for (const s of this.state.getWebSockets()) {
      if (s === include) continue;
      const b = s.deserializeAttachment();
      if (b?.home && near(origin, b)) send(s, msg);
    }
  }

  detachIfRiding(sock, att) {
    if (!att.ride) return false;
    delete att.ride;
    sock.serializeAttachment(att);
    this.broadcastNear(att, { t: "ride", a: "leave", id: att.id }, sock);
    return true;
  }

  combat(ws, a, m, now) {
    const s = this.others(ws).find((o) => o.deserializeAttachment()?.id === m.to);
    const b = s?.deserializeAttachment();
    if (!b?.home || a.blocks?.includes(b.ck) || b.blocks?.includes(a.ck)) return ws.serializeAttachment(a);
    if ((b.safeUntil || 0) > now || (b.hp ?? 100) <= 0) return ws.serializeAttachment(a);

    const dist = Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0));
    let dmg = 0, kb = 0, knockdown = false;
    if (m.t === "hit") {
      if (now - (a.lastHitAt || 0) < PVP_HIT_MS || dist > PVP_HIT_M) return ws.serializeAttachment(a);
      a.lastHitAt = now;
      dmg = PVP_MOVE_DMG[m.move] ?? 12;
      kb = m.move === 2 ? 6.8 : 2.6;
      knockdown = m.move === 2;
    } else {
      if (now - (a.lastRamAt || 0) < PVP_RAM_MS || dist > PVP_RAM_M || m.speed < 2.2) return ws.serializeAttachment(a);
      a.lastRamAt = now;
      const mass = VEH_MASS[m.veh] || 200;
      const massFactor = mass / (mass + 120);
      dmg = Math.min(75, Math.max(4, Math.round(m.speed * 3.2 * massFactor)));
      kb = Math.min(14, Math.max(2.0, m.speed * 0.7 * massFactor));
      knockdown = m.speed >= 4.5;
    }

    const dl = Math.hypot(m.dx, m.dy) || Math.hypot((b.x || 0) - (a.x || 0), (b.y || 0) - (a.y || 0)) || 1;
    const ux = Math.hypot(m.dx, m.dy) > 0.05 ? m.dx / Math.hypot(m.dx, m.dy) : ((b.x || 0) - (a.x || 0)) / dl;
    const uy = Math.hypot(m.dx, m.dy) > 0.05 ? m.dy / Math.hypot(m.dx, m.dy) : ((b.y || 0) - (a.y || 0)) / dl;
    const kx = Math.round(ux * kb * 10) / 10, ky = Math.round(uy * kb * 10) / 10;

    b.hp = Math.max(0, (b.hp ?? 100) - dmg);
    const state = b.hp <= 0 ? "ko" : knockdown ? "knockdown" : "stagger";
    const hatOff = state !== "stagger";
    ws.serializeAttachment(a);
    s.serializeAttachment(b);
    this.broadcastNear(b, {
      t: "hurt", from: a.id, to: b.id, hp: b.hp, dmg, state, kx, ky, hatOff,
      ...(m.t === "ram" ? { ram: 1, veh: m.veh } : { move: m.move }),
    }, ws);
    if (state === "ko") this.detachIfRiding(s, b);
  }

  vehicleSync(ws, a, m, now) {
    for (const [k, rec] of this.burns) if (now - rec.explodeAt > 60e3) this.burns.delete(k);
    if (m.a === "burn") {
      if (now - (a.lastBurnAt || 0) < BURN_GAP_MS || this.burns.size >= MAX_BURNS || this.burns.has(m.vid)
          || Math.hypot(m.x - (a.x || 0), m.y - (a.y || 0)) > BURN_DIST_M) {
        return ws.serializeAttachment(a);
      }
      a.lastBurnAt = now;
      const explodeAt = now + BURN_MS;
      this.burns.set(m.vid, { vid: m.vid, by: a.id, x: m.x, y: m.y, kind: m.kind, explodeAt, exploded: false });
      ws.serializeAttachment(a);
      this.broadcastNear(m, { t: "veh", a: "burn", id: a.id, vid: m.vid, x: m.x, y: m.y, kind: m.kind, explodeAt }, ws);
      return;
    }
    const rec = this.burns.get(m.vid);
    if (!rec || rec.exploded || now < rec.explodeAt - 250) return ws.serializeAttachment(a);
    rec.exploded = true;
    this.burns.delete(m.vid);
    ws.serializeAttachment(a);
    this.broadcastNear(rec, { t: "veh", a: "explode", id: a.id, vid: m.vid, x: rec.x, y: rec.y, radius: BLAST_R }, ws);

    for (const s of this.state.getWebSockets()) {
      const p = s.deserializeAttachment();
      if (!p?.home || (p.hp ?? 100) <= 0 || (p.safeUntil || 0) > now) continue;
      const dx = (p.x || 0) - rec.x, dy = (p.y || 0) - rec.y, d = Math.hypot(dx, dy);
      if (d > BLAST_R) continue;
      const falloff = Math.max(0.15, 1 - d / BLAST_R);
      const dmg = Math.round(58 * falloff);
      const kb = Math.round(Math.min(14, 12.5 * falloff) * 10) / 10;
      const nx = d > 0.05 ? dx / d : 1, ny = d > 0.05 ? dy / d : 0;
      p.hp = Math.max(0, (p.hp ?? 100) - dmg);
      const state = p.hp <= 0 ? "ko" : "knockdown";
      s.serializeAttachment(p);
      this.broadcastNear(rec, {
        t: "hurt", from: rec.by, to: p.id, hp: p.hp, dmg, state,
        kx: Math.round(nx * kb * 10) / 10, ky: Math.round(ny * kb * 10) / 10,
        blast: 1, soot: 1, hatOff: true,
      });
      if (state === "ko") this.detachIfRiding(s, p);
    }
  }

  rideSync(ws, a, m) {
    if (m.a === "leave") {
      delete a.ride;
      ws.serializeAttachment(a);
      this.broadcastNear(a, { t: "ride", a: "leave", id: a.id }, ws);
      return;
    }
    const s = this.others(ws).find((o) => o.deserializeAttachment()?.id === m.to);
    const b = s?.deserializeAttachment();
    if (!b?.home || a.blocks?.includes(b.ck) || b.blocks?.includes(a.ck)) return ws.serializeAttachment(a);
    if (Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0)) > RIDE_JOIN_M) return ws.serializeAttachment(a);
    a.ride = { to: b.id, seat: m.seat };
    ws.serializeAttachment(a);
    this.broadcastNear(a, { t: "ride", a: "join", id: a.id, to: b.id, seat: m.seat }, ws);
  }

  reviveSync(ws, a, m, now) {
    if ((a.hp ?? 100) > 0 || now - (a.lastReviveAt || 0) < REVIVE_SAFE_MS) {
      return ws.serializeAttachment(a);
    }
    a.hp = 100;
    a.x = m.x;
    a.y = m.y;
    a.lastReviveAt = now;
    a.safeUntil = now + REVIVE_SAFE_MS;
    delete a.ride;
    ws.serializeAttachment(a);
    this.broadcastNear(a, { t: "revive", id: a.id, x: m.x, y: m.y, hp: 100 }, ws);
  }

  raceSync(ws, a, m) {
    const out = {
      t: "race",
      a: m.a,
      from: a.id,
      name: a.name,
      ...(m.to !== undefined ? { to: m.to } : {}),
      ...(m.id !== undefined ? { id: m.id } : {}),
      ...(m.n !== undefined ? { n: m.n } : {}),
      ...(m.ms !== undefined ? { ms: m.ms } : {}),
    };
    if (m.to) {
      const s = this.others(ws).find((o) => o.deserializeAttachment()?.id === m.to);
      const b = s?.deserializeAttachment();
      if (!b?.home || a.blocks?.includes(b.ck) || b.blocks?.includes(a.ck) || !near(a, b)) return ws.serializeAttachment(a);
      ws.serializeAttachment(a);
      send(s, out);
      return;
    }
    ws.serializeAttachment(a);
    const msg = JSON.stringify(out);
    for (const s of this.others(ws)) {
      const b = s.deserializeAttachment();
      if (!b?.home || a.blocks?.includes(b.ck) || b.blocks?.includes(a.ck)) continue;
      if (near(a, b)) send(s, msg);
    }
  }

  /** Whoever pushed decides: those near hear of it and do the same to theirs. A few a second, only near the sender. */
  pushSync(ws, a, m, now) {
    const far = Math.hypot(m.p[0] - (a.x || 0), m.p[1] - (a.y || 0)) > SNAP_M, soon = now - (a.lastPushAt || 0) < PUSH_GAP_MS;
    if (!far && !soon) a.lastPushAt = now;
    ws.serializeAttachment(a); if (far || soon) return;
    const msg = JSON.stringify({ t: "push", id: a.id, kind: m.kind, thing: m.id, p: m.p, j: m.j });
    for (const s of this.others(ws)) { const b = s.deserializeAttachment(); if (b?.home && !a.blocks?.includes(b.ck) && !b.blocks?.includes(a.ck) && near(a, b)) send(s, msg); }
  }

  snapSync(ws, a, m, now) {
    if (now - (a.lastSnapAt || 0) < SNAP_GAP_MS) return ws.serializeAttachment(a);
    if (Math.hypot(m.x - (a.x || 0), m.y - (a.y || 0)) > SNAP_M) return ws.serializeAttachment(a);
    a.lastSnapAt = now;
    ws.serializeAttachment(a);
    const msg = JSON.stringify({ t: "snap", id: a.id, name: a.name, x: m.x, y: m.y });
    for (const s of this.others(ws)) {
      const b = s.deserializeAttachment();
      if (!b?.home || a.blocks?.includes(b.ck) || b.blocks?.includes(a.ck)) continue;
      if (Math.hypot((b.x || 0) - m.x, (b.y || 0) - m.y) <= SNAP_M) send(s, msg);
    }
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
    for (const o of this.others(ws)) { // clear any passenger riding in the departed player's vehicle
      const ob = o.deserializeAttachment();
      if (ob?.ride?.to === a.id) {
        delete ob.ride;
        o.serializeAttachment(ob);
        this.broadcastNear(ob, { t: "ride", a: "leave", id: ob.id });
      }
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
