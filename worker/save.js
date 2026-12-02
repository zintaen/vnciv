// Cloud save, end to end encrypted (owner decision 2026-12-01). The device seals its GameState with a key derived from
// the player's PIN (ext/game/cloud.js: PBKDF2-SHA256 + AES-GCM); this Worker keeps only the ciphertext, the salt, the
// format version, a revision and the time. It never sees the state, the PIN-derived key or anything personal in clear.
// GET /api/save → {ok, save: {data, salt, v, rev, at} | null, share}. `share` (HMAC of the player id with the server
//   pepper) goes into the key derivation too, so a copy of the database alone cannot be brute-forced over the 10^6 PINs.
// PUT /api/save {data, salt, v, base} → {ok, rev, at}: written only when `base` is the revision stored now (0: none
//   yet); otherwise 409 {rev}: the device fetches the newer copy and keeps its own as a local backup (last writer wins).
// DELETE /api/save → {ok}. Signed-in only; rate-limited per player and per IP; the body is capped at MAX bytes.
import { currentPlayer, hit, hmac, readCapped } from "./auth.js";

export const MAX = 512 * 1024; // sealed data (base64) per player
const MSG = { off: "Accounts are not available right now.", auth: "Sign in first.", slow: "Too many tries. Wait a few minutes and try again.", bad: "That save could not be stored.", big: "The save is too large to store." };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const fail = (k, status) => json({ ok: false, error: MSG[k] }, status);
const changed = (r) => (r?.meta?.changes ?? r?.changes ?? 0) > 0;
/** The pepper-derived share of the save key (hex). */
export const shareOf = (env, pid) => hmac(env.PIN_PEPPER, `save|${pid}`);

/** A well-formed PUT body or null. */
export function cleanPut(b) {
  if (!b || typeof b !== "object") return null;
  const { data, salt, v, base } = b;
  if (typeof data !== "string" || !data.length || data.length > MAX || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
  if (typeof salt !== "string" || !/^[0-9a-f]{32}$/.test(salt)) return null;
  if (!Number.isSafeInteger(v) || v < 1 || v > 999 || !Number.isSafeInteger(base) || base < 0) return null;
  return { data, salt, v, base };
}

/** Route /api/save (GET, PUT, DELETE). */
export async function handleSave(req, env, now = Date.now()) {
  if (!env.DB || !env.PIN_PEPPER) return fail("off", 503);
  if (!["GET", "PUT", "DELETE"].includes(req.method)) return json({ ok: false }, 405);
  const p = await currentPlayer(env, req, now);
  if (!p) return fail("auth", 401);
  const ip = req.headers.get("CF-Connecting-IP") || "local";
  if (!(await hit(env, "save_ip", ip, now)) || !(await hit(env, "save", p.id, now))) return fail("slow", 429);
  if (req.method === "GET") {
    const row = await env.DB.prepare("SELECT data, salt, v, rev, at FROM vnciv_save WHERE player_id = ?1").bind(p.id).first();
    return json({ ok: true, save: row || null, share: await shareOf(env, p.id) });
  }
  if (req.method === "DELETE") {
    await env.DB.prepare("DELETE FROM vnciv_save WHERE player_id = ?1").bind(p.id).run();
    return json({ ok: true });
  }
  if (!(req.headers.get("Content-Type") || "").startsWith("application/json")) return json({ ok: false }, 415);
  const text = await readCapped(req, MAX + 1024);
  if (text == null) return fail("big", 413);
  let b;
  try { b = cleanPut(JSON.parse(text)); } catch { b = null; }
  if (!b) return fail("bad", 400);
  // the version check in the write itself: two devices writing over the same revision cannot both win
  const r = b.base === 0
    ? await env.DB.prepare("INSERT INTO vnciv_save (player_id, data, salt, v, rev, at) VALUES (?1, ?2, ?3, ?4, 1, ?5) ON CONFLICT(player_id) DO NOTHING").bind(p.id, b.data, b.salt, b.v, now).run()
    : await env.DB.prepare("UPDATE vnciv_save SET data = ?2, salt = ?3, v = ?4, rev = rev + 1, at = ?5 WHERE player_id = ?1 AND rev = ?6").bind(p.id, b.data, b.salt, b.v, now, b.base).run();
  if (!changed(r)) {
    const cur = await env.DB.prepare("SELECT rev FROM vnciv_save WHERE player_id = ?1").bind(p.id).first();
    return json({ ok: false, conflict: true, rev: cur?.rev ?? 0 }, 409);
  }
  return json({ ok: true, rev: b.base + 1, at: now });
}
