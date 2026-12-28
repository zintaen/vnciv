// Role-play mode: the Worker's API from the page (same origin; worker/index.js). On a host without it (GitHub Pages,
// `pipeline serve`) every call reports "offline" and the mode plays solo.

import { t } from "../../i18n.js";

const BASE = "api/";
export { apiHost } from "./online.js";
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

/** A failed answer in the player's words. */
export function errText(r) {
  if (r.status === 0 || !r.body) return t("No connection to the server. Try again.");
  return t(r.body.error || "Something went wrong. Try again later.");
}

/** A run (123456, 987654) or one repeated digit (000000): refused at sign-up and reset. Checked here only: the Worker
 *  never sees the PIN. */
export function weakPin(p) {
  if (/^(\d)\1{5}$/.test(p)) return true;
  const d = [...p].map(Number), step = d[1] - d[0];
  return Math.abs(step) === 1 && d.every((v, i) => i === 0 || v - d[i - 1] === step);
}
export const PIN_ITER = 600000;
/** What a sign-in sends in place of the PIN (the raw PIN never leaves the device): hex PBKDF2-SHA256(PIN, salt =
 *  SHA-256("vnciv-pin|" + the lower-case email), PIN_ITER rounds). The Worker hashes it again with its pepper and a
 *  random per-account salt (worker/auth.js). The cloud save's key is a separate derivation (cloud.js deriveKey). */
export async function pinKey(email, pin, iter = PIN_ITER) {
  const enc = new TextEncoder();
  const salt = await crypto.subtle.digest("SHA-256", enc.encode(`vnciv-pin|${String(email).trim().toLowerCase()}`));
  const base = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, base, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Is the API on this host? (a JSON answer from /api/auth/me, even "accounts off") */
export async function available() {
  const r = await auth("me");
  return r.body ? r : null;
}

/**
 * Presence socket for one city room. handlers: {welcome, join, pos, leave, emote, greet, ride, race, snap, hurt, veh, revive, tag, chat, chatx, onMsg, state(s: "on"|"off"|"full")}.
 * Reconnects with back-off while open. Returns {send(obj), rehello(), close()}. query() (G4b): extra "&pref=<shard>" asked on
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
      if (!m || typeof m !== "object") return;
      handlers[m.t]?.(m);
      handlers.onMsg?.(m);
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

// --- living-world protocol packet builders (consumed in Phase 2 wiring) -----------------------------------------
const r1 = (n) => Math.round(n * 10) / 10;

/** Compact position packet carrying optional HP, action, vehicle, and damage stage. */
export function packPos(x, y, r, extra = null) {
  const out = { t: "pos", x: r1(x), y: r1(y), r: r1(r) };
  if (!extra) return out;
  if (extra.hp != null) out.hp = Math.max(0, Math.min(100, Math.round(extra.hp)));
  if (extra.act != null) out.act = Math.max(0, Math.min(15, extra.act | 0));
  if (extra.veh !== undefined) out.veh = extra.veh;
  if (extra.vd != null) out.vd = Math.max(0, Math.min(3, extra.vd | 0));
  return out;
}

export const netHit = (to, move = 0, dx = 1, dy = 0) => ({ t: "hit", to, move: move | 0, dx: r1(dx), dy: r1(dy) });
export const netRam = (to, veh, speed, dx = 1, dy = 0) => ({ t: "ram", to, veh, speed: r1(speed), dx: r1(dx), dy: r1(dy) });
export const netVehBurn = (vid, x, y, kind) => ({ t: "veh", a: "burn", vid, x: r1(x), y: r1(y), kind });
export const netVehExplode = (vid) => ({ t: "veh", a: "explode", vid });
export const netRideJoin = (to, seat = 1) => ({ t: "ride", a: "join", to, seat });
export const netRideLeave = () => ({ t: "ride", a: "leave" });
export const netRevive = (x, y) => ({ t: "revive", x: r1(x), y: r1(y) });

/** Build a co-op checkpoint race packet: a = "ask"|"yes"|"no"|"cp"|"quit". */
export function sendRace(a, opts = null) {
  const out = { t: "race", a: String(a || "") };
  if (opts && typeof opts === "object") {
    if (opts.to != null) out.to = String(opts.to);
    if (opts.id != null) out.id = String(opts.id).slice(0, 32);
    if (opts.n != null && Number.isFinite(opts.n)) out.n = Math.max(0, Math.min(64, Math.round(opts.n)));
    if (opts.ms != null && Number.isFinite(opts.ms)) out.ms = Math.max(0, Math.round(opts.ms));
  }
  return out;
}

/** Build a group-photo shutter signal packet at world/cell metres (x, y). */
export const netPush = (e, ox = 0, oy = 0) => ({ t: "push", kind: e.kind, id: e.id, p: [r1(e.p[0] + ox), r1(e.p[1] + oy), r1(e.p[2])], j: e.j.map(r1) });
export const sendSnap = (x, y) => ({ t: "snap", x: r1(x), y: r1(y) });
/** Build a quick-emote packet (index 0..7). */
export const sendEmote = (e) => ({ t: "emote", e: Math.max(0, Math.min(7, e | 0)) });
export { sendRace as netRace, sendSnap as netSnap, sendEmote as netEmote };
