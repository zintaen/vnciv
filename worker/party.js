// Co-op parties of the role-play mode (phase G4b): up to PARTY_MAX players who share a 6-character code. One Durable
// Object per party (idFromName(code)), hibernatable WebSockets; a party exists only while someone is in it (nothing is
// stored: each member's {name, home, look, scene, shard} lives on its own socket). No free text: members see each
// other's scene (the mini map), preset emotes, and the leader's trip ("join the trip" prompt for the others).
//   GET /api/party?new=1          create (the Worker picks an unused code)       } WebSocket; Origin-checked and
//   GET /api/party?code=ABC234    join (404 when no such party, 503 when full)  } rate-limited in worker/index.js
// Client → party: {t: "hello", name, home, look} first, then {t: "where", scene, shard}, {t: "emote", e},
// {t: "trip", leg} (leader only; a travel.json leg from the scene the leader is in; at most one per TRIP_GAP_MS),
// {t: "stop", i} (C13 guide mode, leader only: the index of a landmark in the leader's scene file, -1 = none).
// Party → client: {t: "party", code, you, lead, members: [{id, name, home, look, scene, shard}]} on every change,
// {t: "trip", leg, from, to, by}, {t: "emote", id, e}, {t: "stop", i, scene, by}. The leader is the earliest member still in the party.
import Q from "../web/data/game/quests.json" with { type: "json" };
import { cleanName, cleanHome, cleanLook, allow, tooMuch, ROOMS, MAX_SHARDS, N_EMOTES, MAX_MSG } from "./presence.js";

export const PARTY_MAX = 4;
export const CODE_ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I: read out loud or typed from a phone
export const TRIP_GAP_MS = 5000;
export const MAX_STOP = 64; // a scene file lists at most 25 landmarks (game_city.py); room to spare
const LEGS = new Map(Q.legs.map(([id, mode, a, b]) => [id, { id, mode, a, b }]));

export const cleanCode = (s) => (typeof s === "string" && new RegExp(`^[${CODE_ABC}]{6}$`).test(s) ? s : null);
/** A random party code (32^6 ≈ 1.07e9; joins are rate-limited per IP). */
export function newCode() {
  const b = new Uint8Array(6);
  crypto.getRandomValues(b);
  return [...b].map((x) => CODE_ABC[x & 31]).join("");
}

/** Validate one party message (a string). Returns a normalised copy or null. */
export function parseParty(raw) {
  if (typeof raw !== "string" || raw.length > MAX_MSG) return null;
  let m;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  switch (m.t) {
    case "hello": {
      const name = cleanName(m.name), home = cleanHome(m.home), look = cleanLook(m.look);
      return name && home && look ? { t: "hello", name, home, look } : null;
    }
    case "where": {
      const ok = ROOMS.includes(m.scene) && Number.isInteger(m.shard) && m.shard >= 0 && m.shard < MAX_SHARDS;
      return ok ? { t: "where", scene: m.scene, shard: m.shard } : null;
    }
    case "emote": return Number.isInteger(m.e) && m.e >= 0 && m.e < N_EMOTES ? { t: "emote", e: m.e } : null;
    case "trip": return typeof m.leg === "string" && LEGS.has(m.leg) ? { t: "trip", leg: m.leg } : null;
    case "stop": return Number.isInteger(m.i) && m.i >= -1 && m.i < MAX_STOP ? { t: "stop", i: m.i } : null;
    default: return null;
  }
}

const send = (ws, obj) => { try { ws.send(JSON.stringify(obj)); } catch { /* closed */ } };
const pub = (a) => ({ id: a.id, name: a.name, home: a.home, look: a.look, scene: a.scene || null, shard: a.shard ?? 0 });

export class Party {
  constructor(state, env) { this.state = state; this.env = env; }

  async fetch(req) {
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    const u = new URL(req.url), code = cleanCode(u.searchParams.get("code")), op = u.searchParams.get("op");
    if (!code || !["create", "join"].includes(op)) return new Response("bad request", { status: 400 });
    const all = this.state.getWebSockets();
    if (op === "create" && all.length) return new Response("taken", { status: 409 });
    if (op === "join" && !all.length) return new Response("no such party", { status: 404 });
    // ponytail: a member socket that never says hello keeps its place until it closes; an alarm could drop it if needed
    if (all.length >= PARTY_MAX) return new Response("party full", { status: 503 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ id: crypto.randomUUID().slice(0, 8), code, j: Date.now() + all.length / 1000, tok: 16, rt: Date.now() });
    return new Response(null, { status: 101, webSocket: client });
  }

  members(gone) { return this.state.getWebSockets().filter((s) => s !== gone).map((s) => [s, s.deserializeAttachment()]).filter(([, a]) => a?.home); }
  lead(gone) { return this.members(gone).reduce((best, m) => (!best || m[1].j < best[1].j ? m : best), null)?.[1].id ?? null; }
  broadcast(gone) {
    const ms = this.members(gone), lead = this.lead(gone), list = ms.map(([, a]) => pub(a));
    for (const [s, a] of ms) send(s, { t: "party", code: a.code, you: a.id, lead, members: list });
  }

  async webSocketMessage(ws, raw) {
    const a = ws.deserializeAttachment() || {};
    const now = Date.now();
    if (!allow(a, now)) {
      ws.serializeAttachment(a);
      if (tooMuch(a)) ws.close(1008, "rate");
      return;
    }
    const m = parseParty(typeof raw === "string" ? raw : "");
    if (!m || (m.t !== "hello" && !a.home)) { ws.serializeAttachment(a); return; } // invalid, or nothing before hello
    if (m.t === "hello" || m.t === "where") {
      Object.assign(a, m.t === "hello" ? { name: m.name, home: m.home, look: m.look } : { scene: m.scene, shard: m.shard });
      ws.serializeAttachment(a);
      this.broadcast();
      return;
    }
    if (m.t === "emote") {
      ws.serializeAttachment(a);
      for (const [s] of this.members(ws)) send(s, { t: "emote", id: a.id, e: m.e });
      return;
    }
    if (m.t === "stop") { // guide mode: the leader's next stop, in the leader's scene, to the others (an index, no text)
      ws.serializeAttachment(a);
      if (this.lead() !== a.id || !a.scene) return;
      for (const [s] of this.members(ws)) send(s, { t: "stop", i: m.i, scene: a.scene, by: a.id });
      return;
    }
    // trip: the leader only, from the scene the leader is in, not more often than TRIP_GAP_MS
    const leg = LEGS.get(m.leg);
    const ok = this.lead() === a.id && a.scene && (leg.a === a.scene || leg.b === a.scene) && now - (a.trip || 0) >= TRIP_GAP_MS;
    if (ok) a.trip = now;
    ws.serializeAttachment(a);
    if (!ok) return;
    const out = { t: "trip", leg: leg.id, from: a.scene, to: leg.a === a.scene ? leg.b : leg.a, by: a.id };
    for (const [s] of this.members(ws)) send(s, out);
  }

  async webSocketClose(ws) { this.left(ws); }
  async webSocketError(ws) { this.left(ws); }
  left(ws) {
    try { ws.close(1000, "bye"); } catch { /* already closed */ }
    this.broadcast(ws);
  }
}
