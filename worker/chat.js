// Free-text chat in the presence rooms (owner decision 2026-12-06; the Room in worker/presence.js relays it). Rules:
// - Signed-in players only (the account comes from the session cookie at the WebSocket upgrade, worker/index.js, never
//   from the client); guests still see presence but neither send nor receive lines.
// - A line goes to the room (the region cell's shard), or with `near` only to players within NEAR_CHAT_M.
// - Per account (not per socket): CHAT_GAP between lines and CHAT_MIN a minute (auth.js LIMITS chat_s, chat_m).
// - At most CHAT_MAX characters; anything URL-like is refused; the word list (wordfilter.js) is masked with •••.
// - Relayed, never stored. The Room keeps the last RING lines in memory only (id → text, sender) so a report can name
//   one; a report copies that line into vnciv_chat_reports (migration 0005), kept REPORT_KEEP_MS, then purged.
// - Bans: vnciv_chat_bans (the owner adds a row by SQL: docs/ARCHITECTURE.md "Privacy"), checked at hello and at each send.
import { hit, hmac } from "./auth.js";
import { mask } from "./wordfilter.js";

export const CHAT_MAX = 160; // characters
export const NEAR_CHAT_M = 30; // metres: a "/" line reaches only players this close
export const RING = 200; // recent lines a Room remembers (memory only) for reports
export const REPORT_KEEP_MS = 72 * 3600e3;
export const BLOCKS = 30; // blocked accounts per socket: the client sends its whole list after each welcome and on a change

// URL-like: a scheme or www, a bare domain ("abc.com", "t.me/x"), a spelled-out dot ("abc dot com", "abc chấm vn",
// "abc (.) com", "abc . com"), an IP address
const TLD = "com|net|org|vn|io|co|me|ly|gg|xyz|info|biz|app|dev|tk|ru|cn|top|site|online|link|shop|club|tv|to|cc|us|uk|edu|gov|ai|sh";
const LINK = [
  /[a-z][a-z0-9+.-]*:\/\/|\bwww\b|https?\b/i,
  new RegExp(`[\\p{L}\\p{N}_-]\\.(?:${TLD})(?![\\p{L}\\p{N}])`, "iu"),
  new RegExp(`[\\p{L}\\p{N}_-]\\s*(?:\\s\\.\\s|[([{<]\\s*(?:\\.|dot|cham|chấm)\\s*[)\\]}>]|\\s(?:dot|cham|chấm)\\s)\\s*(?:${TLD})(?![\\p{L}\\p{N}])`, "iu"),
  /\b\d{1,3}(?:\.\d{1,3}){3}\b/,
];
export const hasLink = (s) => LINK.some((re) => re.test(s));
// Contact details (owner default 2026-12-06, before the first deploy): a Vietnamese phone number (0 or +84 / 84 and 8–10
// more digits, spaced, dotted or dashed), a messenger name next to digits or a handle ("zalo 09…", "tele: @abc",
// "fb.12345"), or any @handle. Refused like a link: strangers' first move off the site is a phone number or a Zalo.
const SEP = "[\\s.\\-()]*";
const APPS = "zalo|zl|tele|telegram|tg|fb|facebook|face|messenger|mess|insta|instagram|ig|tiktok|tt|viber|whatsapp|wa|line|kakao|sdt|sđt|đt|dt|phone|tel|số";
const CONTACT = [
  new RegExp(`(?<![\\p{N}])(?:\\+${SEP}84|84|0)(?:${SEP}\\d){8,10}(?![\\p{N}])`, "u"),
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${APPS})(?![\\p{L}])[\\s:.\\-=/]*(?:@|\\d{3})`, "iu"),
  /(?:^|[\s(:,])@[\p{L}\p{N}_.]{3,}/u,
];
export const hasContact = (s) => CONTACT.some((re) => re.test(s));

/** A line from a client → {text} (masked) or {e: "empty" | "long" | "link" | "contact"}. */
export function cleanChat(s) {
  if (typeof s !== "string") return { e: "empty" };
  // zero-width and other format characters would hide a word or a link from the checks
  const t = s.normalize("NFC").replace(/\p{Cf}/gu, "").replace(/[\p{Cc}\p{Z}]+/gu, " ").trim();
  if (!t) return { e: "empty" };
  if ([...t].length > CHAT_MAX) return { e: "long" };
  if (hasLink(t)) return { e: "link" };
  if (hasContact(t)) return { e: "contact" };
  return { text: mask(t).text };
}

/** The account's chat key: a stable tag other players may mute or block by, never the account id itself. */
export const chatKey = async (env, pid) => (await hmac(env.PIN_PEPPER || "", `chat|${pid}`)).slice(0, 12);

export const CHAT_AGE = 13; // (owner 2026-12-06: 13, not 16) // the age a player confirms once per account before chatting (migration 0006)
/** The account's display name, a running ban if any, and when it confirmed CHAT_AGE → {name, until, reason, age} (null: no such account). */
export async function account(env, pid, now) {
  if (!env.DB || !pid) return null;
  return env.DB.prepare(
    "SELECT p.display_name AS name, p.chat_age_at AS age, b.until, b.reason FROM vnciv_players p LEFT JOIN vnciv_chat_bans b ON b.player_id = p.id AND b.until > ?2 WHERE p.id = ?1",
  ).bind(pid, now).first().catch(() => null); // (before migrations 0005 and 0006: no account, no chat)
}
/** The account confirms it is CHAT_AGE or older (once; a later device reads it from here). */
export async function confirmAge(env, pid, now) {
  await env.DB.prepare("UPDATE vnciv_players SET chat_age_at = ?2 WHERE id = ?1 AND chat_age_at IS NULL").bind(pid, now).run();
}
/**
 * The daily report count (owner 2026-12-06; worker/index.js scheduled): one email to env.CHAT_REPORTS_TO (a secret, never
 * in code) with counts only, never a line's text or an account id, on a day with at least one new report. Resend as auth.js.
 */
export async function mailReportCount(env, now) {
  if (!env.DB || !env.RESEND_API_KEY || !env.GAME_MAIL_FROM || !env.CHAT_REPORTS_TO) return null;
  const c = await env.DB.prepare("SELECT COUNT(*) AS kept, SUM(at > ?1) AS day, COUNT(DISTINCT CASE WHEN at > ?1 THEN sender_id END) AS senders FROM vnciv_chat_reports")
    .bind(now - 864e5).first();
  if (!c?.day) return null;
  const text = `New chat reports in the last 24 hours: ${c.day} (about ${c.senders} sender${c.senders === 1 ? "" : "s"}).
Kept now (72 h): ${c.kept}.

Review them with the SQL in docs/ARCHITECTURE.md › Privacy.`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "User-Agent": "atlasvn-worker/1" },
    body: JSON.stringify({ from: env.GAME_MAIL_FROM, to: [env.CHAT_REPORTS_TO], subject: `atlasvn chat: ${c.day} new report${c.day === 1 ? "" : "s"}`, text }),
  });
  if (!res.ok) console.error("chat: report mail failed", res.status);
  return text;
}

/** The chat state for a welcome or a refusal: "guest" | "ban" | "on". (No age step since 2026-12-08: the page no longer
 *  asks, as the reference's chat; an old page's "age" message still records chat_age_at, harmless.) */
export const chatState = (acc) => (!acc ? "guest" : acc.until ? "ban" : "on");

/** One line's rate check for this account (every socket and room together): true when it may go. */
export async function chatRate(env, pid, now) {
  return (await hit(env, "chat_s", pid, now)) && hit(env, "chat_m", pid, now);
}

/** Keep a reported line (from a Room's ring) for REPORT_KEEP_MS. → true when kept (or kept already). */
export async function keepReport(env, line, reporter, now) {
  if (!(await hit(env, "chat_report", reporter, now))) return false;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM vnciv_chat_reports WHERE at < ?1").bind(now - REPORT_KEEP_MS),
    env.DB.prepare("INSERT INTO vnciv_chat_reports (msg, sender_id, reporter_id, room, text, sent, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(msg, reporter_id) DO NOTHING")
      .bind(line.id, line.pid, reporter, line.room, line.text, line.at, now),
  ]);
  return true;
}
