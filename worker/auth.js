// Optional player accounts for the role-play mode (phase G0). Guests can play without one.
// Login = email + a 6-digit PIN. The raw PIN never leaves the device (owner, 2026-12-01): the page sends `key`, a slow
// KDF of it (web/js/ext/game/net.js pinKey: PBKDF2-SHA256, 600,000 rounds, salt = SHA-256 of the account's email),
// and the PIN rules (6 digits, not a run or a repeat) are checked there. Here the key is hashed again as PBKDF2-SHA256
// (WebCrypto, 100,000 iterations: the Workers maximum) over pepper + key with a random 16-byte salt per player; the
// pepper is a Worker secret (PIN_PEPPER), so a copy of the database alone is not enough to test PINs. Known limit: a
// 6-digit PIN has 10^6 values, so whoever holds both the database and the pepper can try them all offline. 5 wrong
// PINs lock the account for 15 minutes; requests are
// rate-limited per IP and per email (keys are HMACs, never the raw address); every failure answers with one generic
// message, and an unknown email costs the same PBKDF2 work as a known one. Sessions: a random 256-bit token in an
// HttpOnly Secure SameSite=Lax cookie (90 days); the database keeps only its SHA-256. Reset: a 6-digit code by email
// (Resend), valid 10 minutes, 5 tries. Nothing here logs an email, a PIN, a code or a token.
import { cleanName, cleanHome, cleanLook } from "./presence.js";
import { REPORT_KEEP_MS } from "./chat.js";

export const ITER = 100000;
export const LOCK_AFTER = 5, LOCK_MS = 15 * 60e3;
export const SESSION_S = 90 * 24 * 3600;
export const CODE_MS = 10 * 60e3, CODE_TRIES = 5;
// [limit, window ms] per bucket
export const LIMITS = {
  ip: [30, 10 * 60e3], // any auth POST from one IP
  email: [10, 10 * 60e3], // sign-in / sign-up / delete attempts on one email
  signup: [5, 60 * 60e3], // new accounts from one IP
  reset_ip: [10, 60 * 60e3],
  reset_email: [3, 60 * 60e3], // codes mailed to one address
  prog: [300, 60 * 60e3], // G3 progress calls from one player (worker/progress.js)
  prog_ip: [900, 60 * 60e3], // G3 progress calls from one IP (CGNAT: many phones share one)
  room_ip: [120, 10 * 60e3], // presence sockets opened from one IP (scene/cell changes reconnect; CGNAT shares an address)
  party_ip: [30, 10 * 60e3], // G4b: party creates/joins from one IP (a 6-character code cannot be guessed at this rate)
  ask_ip: [10, 10 * 60e3], // G4b "Hỏi thêm" (off until a provider is chosen): questions from one IP
  ask_all: [500, 24 * 3600e3], // G4b "Hỏi thêm": questions a day for everyone together (the provider budget)
  perf_ip: [20, 60 * 60e3], // performance beacons from one IP (worker/perf.js; one per browser session)
  perf_read: [20, 10 * 60e3], // the owner's reads of /api/perf (a wrong key costs a try)
  save: [60, 60 * 60e3], // cloud save reads and writes from one player (worker/save.js; a sync is 1–3 calls)
  save_ip: [300, 60 * 60e3], // cloud save calls from one IP
  chat_s: [1, 1500], // chat lines from one account (worker/chat.js): one per 1.5 s window,
  chat_m: [20, 60e3], // and 20 a minute, over all its sockets and rooms
  chat_report: [10, 10 * 60e3], // chat reports from one account
  report_ip: [5, 60 * 60e3], // fault reports from one IP (worker/report.js)
  report_all: [60, 24 * 3600e3], // fault reports a day for everyone together (a month's pictures are one release: 1,000 at most)
  report_same: [1, 7 * 24 * 3600e3], // the issue a fault already has (its number, not a count)
};
export const PERF_KEEP_DAYS = 180; // worker/perf.js rows (its KEEP_DAYS)
export const SCORE_KEEP_MS = 84 * 864e5; // G3: scored rows are kept 12 weeks
export const COOKIE = "vnciv_s";
const enc = new TextEncoder();
const MSG = {
  login: "Sign-in failed. Check the email and PIN, try again in 15 minutes, or use Forgot PIN.",
  code: "The code is wrong or has expired. Ask for a new one.",
  input: "Check the email (name@example.com) and the PIN (6 digits).",
  consent: "Tick the box to agree to how your details are kept.",
  profile: "Check the display name (2–20 letters or digits) and home province.",
  slow: "Too many tries. Wait a few minutes and try again.",
  off: "Accounts are not available right now.",
  mailoff: "PIN reset by email is not available yet. Try again later.",
  auth: "Sign in first.",
};

// --- helpers ------------------------------------------------------------------------------------------------------
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const unhex = (s) => new Uint8Array(s.match(/../g).map((h) => parseInt(h, 16)));
export function randHex(n) { const b = new Uint8Array(n); crypto.getRandomValues(b); return hex(b); }
export function randCode() { const b = new Uint32Array(1); crypto.getRandomValues(b); return String(b[0] % 1e6).padStart(6, "0"); } // ponytail: modulo bias 1e6/2^32 ≈ 0.02 %, negligible
/** Constant-time comparison of two equal-format hex strings. */
export function sameHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export async function hashPin(pin, saltHex, pepper) {
  const key = await crypto.subtle.importKey("raw", enc.encode(`${pepper}:${pin}`), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unhex(saltHex), iterations: ITER }, key, 256);
  return hex(bits);
}
export async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}
export const sha256 = async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));

export function cleanEmail(s) {
  if (typeof s !== "string") return null;
  const e = s.trim().toLowerCase();
  return e.length <= 254 && /^[^\s@]{1,64}@[^\s@]+\.[a-z0-9-]{2,}$/.test(e) ? e : null;
}
/** The PIN's derived key from the page (net.js pinKey: 64 hex digits); a raw PIN is refused. */
export const cleanKey = (s) => (typeof s === "string" && /^[0-9a-f]{64}$/.test(s) ? s : null);
/** "a•••@gmail.com": the account panel shows this, never the whole address. */
export const maskEmail = (e) => e.replace(/^(.)[^@]*/, "$1•••");

/** The body as text, or null past `max` bytes. */
export async function readCapped(req, max) { const b = await readBytes(req, max); return b && new TextDecoder().decode(b); }
/** The body's bytes, or null past `max`: stops reading there (req.text() would buffer a 100 MB chunked body). */
export async function readBytes(req, max) {
  if (+(req.headers.get("Content-Length") || 0) > max) return null;
  if (!req.body) return new ArrayBuffer(0);
  const reader = req.body.getReader(), parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  return new Blob(parts).arrayBuffer();
}
const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
});
const fail = (key, status = 400) => json({ ok: false, error: MSG[key] }, status);

export function readCookie(req, name = COOKIE) {
  const m = (req.headers.get("Cookie") || "").match(new RegExp(`(?:^|;\\s*)${name}=([0-9a-f]{64})`));
  return m ? m[1] : null;
}
function cookie(req, token, maxAge) {
  // Secure everywhere but plain-http local development (wrangler dev on localhost), where browsers would drop it
  const u = new URL(req.url), secure = u.protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${token}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

// --- rate limits (fixed windows in D1; keys are HMACs) --------------------------------------------------------------
export async function hit(env, bucket, raw, now) {
  const [limit, win] = LIMITS[bucket];
  const key = `${bucket}:${await hmac(env.PIN_PEPPER, `${bucket}|${raw}`)}`;
  const w = Math.floor(now / win);
  const row = await env.DB.prepare(
    "INSERT INTO vnciv_rate (key, win, n) VALUES (?1, ?2, 1) ON CONFLICT(key) DO UPDATE SET n = CASE WHEN win = ?2 THEN n + 1 ELSE 1 END, win = ?2 RETURNING n",
  ).bind(key, w).first();
  return (row?.n ?? 1) <= limit;
}

/**
 * The daily clean-up (worker/index.js scheduled, cron in wrangler.jsonc): expired sessions and reset codes, and rate
 * rows whose window has passed (a row only counts within its own window, so an old one is dead weight). Returns the
 * rows removed per table.
 */
export async function purge(env, now = Date.now()) {
  if (!env.DB) return null;
  const n = (r) => r?.meta?.changes ?? r?.changes ?? 0;
  const out = {
    sessions: n(await env.DB.prepare("DELETE FROM vnciv_sessions WHERE expires <= ?1").bind(now).run()),
    resets: n(await env.DB.prepare("DELETE FROM vnciv_resets WHERE expires <= ?1").bind(now).run()),
    rate: 0,
    scores: n(await env.DB.prepare("DELETE FROM vnciv_score WHERE at < ?1").bind(now - SCORE_KEEP_MS).run()),
    // (vnciv_perf comes with migration 0003: until it is applied the rest of the purge still runs)
    perf: n(await env.DB.prepare("DELETE FROM vnciv_perf WHERE day < ?1").bind(new Date(now - PERF_KEEP_DAYS * 864e5).toISOString().slice(0, 10)).run().catch(() => null)),
  };
  await env.DB.prepare("DELETE FROM vnciv_where WHERE at < ?1 AND at > 0").bind(now - SCORE_KEEP_MS).run();
  // a cloud save whose account is gone (its delete above failed): never kept past the next purge (migration 0004)
  await env.DB.prepare("DELETE FROM vnciv_save WHERE player_id NOT IN (SELECT id FROM vnciv_players)").run().catch(() => null);
  // chat (migration 0005): reported lines past 72 hours, bans that have run out
  out.reports = n(await env.DB.prepare("DELETE FROM vnciv_chat_reports WHERE at < ?1").bind(now - REPORT_KEEP_MS).run().catch(() => null));
  await env.DB.prepare("DELETE FROM vnciv_chat_bans WHERE until <= ?1").bind(now).run().catch(() => null);
  for (const [bucket, [, win]] of Object.entries(LIMITS)) {
    out.rate += n(await env.DB.prepare("DELETE FROM vnciv_rate WHERE key LIKE ?1 AND win < ?2").bind(`${bucket}:%`, Math.floor(now / win)).run());
  }
  return out;
}

/** The player's sealed cloud save goes (worker/save.js). Its own statement: before migration 0004 is applied the table
 *  is missing, and a failure here must not undo an account deletion or a PIN reset. */
const dropSave = (env, pid) => env.DB.prepare("DELETE FROM vnciv_save WHERE player_id = ?1").bind(pid).run().catch(() => null);
/** Account deletion: the reported chat lines it sent or reported go too (migration 0005; its own statement, as dropSave).
 *  A chat ban row stays (owner decision pending). */
const dropReports = (env, pid) => env.DB.prepare("DELETE FROM vnciv_chat_reports WHERE sender_id = ?1 OR reporter_id = ?1").bind(pid).run().catch(() => null);

// --- sessions -------------------------------------------------------------------------------------------------------
async function startSession(env, req, playerId, now) {
  const token = randHex(32);
  await env.DB.prepare("INSERT INTO vnciv_sessions (id_hash, player_id, expires) VALUES (?1, ?2, ?3)")
    .bind(await sha256(token), playerId, now + SESSION_S * 1000).run();
  return cookie(req, token, SESSION_S);
}
export async function currentPlayer(env, req, now = Date.now()) {
  const token = readCookie(req);
  if (!token || !env.DB) return null;
  return env.DB.prepare(
    "SELECT p.id, p.email_lc, p.display_name, p.home, p.look, s.id_hash FROM vnciv_sessions s JOIN vnciv_players p ON p.id = s.player_id WHERE s.id_hash = ?1 AND s.expires > ?2",
  ).bind(await sha256(token), now).first();
}
const pub = (p) => ({ name: p.display_name, home: p.home, look: p.look, email: maskEmail(p.email_lc) });

// Check email + PIN; the same work and the same answer whether the email exists, the PIN is wrong or it is locked.
// The attempt is counted BEFORE the PIN is checked, in one atomic UPDATE that also refuses a locked account: parallel
// requests cannot all read "0 failures" and each get a guess (a read-then-write let 8+ guesses through at once).
// The 5th attempt sets the lock; a right PIN clears the count and the lock.
async function verify(env, email, key, now) {
  const p = await env.DB.prepare(
    "UPDATE vnciv_players SET failed_count = CASE WHEN failed_count + 1 >= ?3 THEN 0 ELSE failed_count + 1 END, locked_until = CASE WHEN failed_count + 1 >= ?3 THEN ?2 ELSE locked_until END WHERE email_lc = ?1 AND locked_until <= ?4 RETURNING *",
  ).bind(email, now + LOCK_MS, LOCK_AFTER, now).first();
  const h = await hashPin(key, p?.pin_salt || "00".repeat(16), env.PIN_PEPPER);
  if (!p) { // unknown or locked: callers only need to know whether the address has an account
    const known = await env.DB.prepare("SELECT 1 AS k FROM vnciv_players WHERE email_lc = ?1").bind(email).first();
    return { p: known, ok: false };
  }
  const ok = sameHex(h, p.pin_hash);
  if (ok) await env.DB.prepare("UPDATE vnciv_players SET failed_count = 0, locked_until = 0 WHERE id = ?1").bind(p.id).run();
  return { p, ok };
}

// --- mail -----------------------------------------------------------------------------------------------------------
export function resetMail(code, lang) {
  const vi = lang === "vi";
  return {
    subject: vi ? `Mã đặt lại PIN atlasvn: ${code}` : `atlasvn PIN reset code: ${code}`,
    text: vi
      ? `Mã của bạn là ${code}. Mã dùng được trong 10 phút. Nếu bạn không yêu cầu, hãy bỏ qua thư này.\n\natlasvn.online · Nhập vai`
      : `Your code is ${code}. It works for 10 minutes. If you did not ask for it, ignore this email.\n\natlasvn.online · Role-play`,
  };
}
async function sendMail(env, to, code, lang) {
  if (!env.RESEND_API_KEY || !env.GAME_MAIL_FROM) { console.error("auth: mail not configured"); return; }
  const { subject, text } = resetMail(code, lang);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "User-Agent": "atlasvn-worker/1" },
    body: JSON.stringify({ from: env.GAME_MAIL_FROM, to: [to], subject, text }),
  });
  // status plus Resend's error name/message (e.g. an unverified sender domain); never the address or the code
  if (!res.ok) { let e = {}; try { e = await res.json(); } catch { /* not JSON */ } console.error("auth: mail send failed", res.status, String(e.name || ""), String(e.message || "").replace(/[^\s@]+@[^\s@]+/g, "<addr>").slice(0, 200)); }
}

// --- handlers -------------------------------------------------------------------------------------------------------
/**
 * Route /api/auth/<action>. `ctx.waitUntil` sends mail after the answer, so a known and an unknown address take the
 * same time. Returns a Response.
 */
export async function handleAuth(req, env, ctx, action, now = Date.now()) {
  if (!env.DB || !env.PIN_PEPPER) return fail("off", 503);
  if (action === "me" && req.method === "GET") {
    const p = await currentPlayer(env, req, now);
    return json({ ok: true, player: p ? pub(p) : null });
  }
  if (req.method !== "POST") return json({ ok: false }, 405);
  if (!(req.headers.get("Content-Type") || "").startsWith("application/json")) return json({ ok: false }, 415);
  const text = await readCapped(req, 2048);
  if (text == null) return json({ ok: false }, 413);
  let b;
  try { b = JSON.parse(text); } catch { return fail("input"); }
  if (!b || typeof b !== "object") return fail("input");
  const ip = req.headers.get("CF-Connecting-IP") || "local";
  if (!(await hit(env, "ip", ip, now))) return fail("slow", 429);

  if (action === "logout") {
    const token = readCookie(req);
    if (token) await env.DB.prepare("DELETE FROM vnciv_sessions WHERE id_hash = ?1").bind(await sha256(token)).run();
    return json({ ok: true }, 200, { "Set-Cookie": cookie(req, "", 0) });
  }
  if (action === "profile") {
    const p = await currentPlayer(env, req, now);
    if (!p) return fail("auth", 401);
    const name = cleanName(b.name), home = cleanHome(b.home), look = cleanLook(b.look);
    if (!name || !home || !look) return fail("profile");
    await env.DB.prepare("UPDATE vnciv_players SET display_name = ?1, home = ?2, look = ?3 WHERE id = ?4").bind(name, home, look, p.id).run();
    return json({ ok: true, player: pub({ ...p, display_name: name, home, look }) });
  }

  if (action === "delete") { // "delete my account": the signed-in player re-enters email + PIN (the key); the row goes, nothing is kept
    const cur = await currentPlayer(env, req, now), key = cleanKey(b.key);
    if (!cur) return fail("auth", 401);
    if (!key) return fail("input");
    if (!(await hit(env, "email", cur.email_lc, now))) return fail("slow", 429);
    const { ok } = await verify(env, cur.email_lc, key, now);
    if (!ok) return fail("login", 401);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM vnciv_sessions WHERE player_id = ?1").bind(cur.id),
      env.DB.prepare("DELETE FROM vnciv_resets WHERE player_id = ?1").bind(cur.id),
      env.DB.prepare("DELETE FROM vnciv_where WHERE player_id = ?1").bind(cur.id), // G3 progress (0002 migration)
      env.DB.prepare("DELETE FROM vnciv_score WHERE player_id = ?1").bind(cur.id),
      env.DB.prepare("DELETE FROM vnciv_players WHERE id = ?1").bind(cur.id),
    ]);
    await dropSave(env, cur.id);
    await dropReports(env, cur.id);
    return json({ ok: true }, 200, { "Set-Cookie": cookie(req, "", 0) });
  }

  const email = cleanEmail(b.email);
  if (action === "reset-request") {
    if (!env.RESEND_API_KEY || !env.GAME_MAIL_FROM) return fail("mailoff", 503); // a site-wide state: says nothing about the address
    if (!email) return fail("input");
    const okIp = await hit(env, "reset_ip", ip, now), okEm = await hit(env, "reset_email", email, now);
    // same answer in every case (known or unknown address, limited or not)
    if (okIp && okEm) {
      const p = await env.DB.prepare("SELECT id FROM vnciv_players WHERE email_lc = ?1").bind(email).first();
      if (p) {
        const code = randCode();
        await env.DB.prepare("INSERT INTO vnciv_resets (player_id, code_hash, expires, tries) VALUES (?1, ?2, ?3, 0) ON CONFLICT(player_id) DO UPDATE SET code_hash = ?2, expires = ?3, tries = 0")
          .bind(p.id, await hmac(env.PIN_PEPPER, `${p.id}|${code}`), now + CODE_MS).run();
        const job = sendMail(env, email, code, b.lang === "en" ? "en" : "vi");
        if (ctx?.waitUntil) ctx.waitUntil(job); else await job;
      }
    }
    return json({ ok: true });
  }

  const key = cleanKey(b.key);
  if (!email || !key) return fail("input");
  if (!(await hit(env, "email", email, now))) return fail("slow", 429);

  if (action === "reset-confirm") {
    const code = typeof b.code === "string" && /^\d{6}$/.test(b.code) ? b.code : "";
    if (!code) return fail("code");
    // take one try atomically before comparing (as verify): parallel guesses cannot all see "0 tries used"
    const r = await env.DB.prepare("UPDATE vnciv_resets SET tries = tries + 1 WHERE player_id = (SELECT id FROM vnciv_players WHERE email_lc = ?1) AND tries < ?2 AND expires > ?3 RETURNING player_id, code_hash")
      .bind(email, CODE_TRIES, now).first();
    const want = await hmac(env.PIN_PEPPER, `${r?.player_id || "none"}|${code}`);
    if (!r || !sameHex(want, r.code_hash)) return fail("code");
    const p = await env.DB.prepare("SELECT id, email_lc, display_name, home, look FROM vnciv_players WHERE id = ?1").bind(r.player_id).first();
    const salt = randHex(16);
    await env.DB.batch([
      env.DB.prepare("UPDATE vnciv_players SET pin_hash = ?1, pin_salt = ?2, failed_count = 0, locked_until = 0 WHERE id = ?3").bind(await hashPin(key, salt, env.PIN_PEPPER), salt, p.id),
      env.DB.prepare("DELETE FROM vnciv_resets WHERE player_id = ?1").bind(p.id),
      env.DB.prepare("DELETE FROM vnciv_sessions WHERE player_id = ?1").bind(p.id), // sign out every other device
    ]);
    await dropSave(env, p.id); // sealed with the old PIN: no one can open it now
    return json({ ok: true, player: pub(p) }, 200, { "Set-Cookie": await startSession(env, req, p.id, now) });
  }

  if (action === "login" || action === "signup") {
    // sign-up form checks come first, before the address is looked up: answering "consent" / "profile" only
    // for a free address would tell which addresses are registered without creating anything
    const name = cleanName(b.name), home = cleanHome(b.home), look = cleanLook(b.look);
    if (action === "signup") {
      if (b.consent !== true) return fail("consent");
      if (!name || !home || !look) return fail("profile");
    }
    const { p, ok } = await verify(env, email, key, now);
    if (ok) return json({ ok: true, player: pub(p) }, 200, { "Set-Cookie": await startSession(env, req, p.id, now) });
    // sign-up on an address that has an account behaves exactly like a failed sign-in (no "already registered")
    if (p || action === "login") return fail("login", 401);
    if (!(await hit(env, "signup", ip, now))) return fail("slow", 429);
    const id = crypto.randomUUID(), salt = randHex(16);
    try {
      await env.DB.prepare("INSERT INTO vnciv_players (id, email_lc, pin_hash, pin_salt, created, failed_count, locked_until, display_name, home, look) VALUES (?1, ?2, ?3, ?4, ?5, 0, 0, ?6, ?7, ?8)")
        .bind(id, email, await hashPin(key, salt, env.PIN_PEPPER), salt, now, name, home, look).run();
    } catch { return fail("login", 401); } // a race on the same address
    return json({ ok: true, created: true, player: { name, home, look, email: maskEmail(email) } }, 200, { "Set-Cookie": await startSession(env, req, id, now) });
  }

  return json({ ok: false }, 404);
}
