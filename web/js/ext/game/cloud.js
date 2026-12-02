// Cloud save, end to end encrypted (owner decision 2026-12-01; worker/save.js keeps only what this file sends).
// The GameState (core/gamestate.js) is sealed on the device (WebCrypto only): key = PBKDF2-SHA256("vnciv-save|" + PIN +
// the account's server share, the account's random 16-byte salt, ITER rounds) → AES-GCM-256 (authenticated), a fresh
// random 12-byte IV per write. A separate path from the sign-in's key (net.js pinKey: another salt and input), and the
// PIN never leaves the device for either. Known limit: 10^6 PINs, so whoever holds the database and the pepper (the
// share) can try them all. The derived key is kept on this device only (IndexedDB, non-extractable: scripts can use it, not read
// it), so the save keeps syncing until sign-out. Personal fields (generation, former home, NPC memories) are inside the
// ciphertext; the server sees its size and times only.
// Conflicts: the copy written last to the server wins. A write names the server revision it follows (worker/save.js);
// when another device wrote in between, this device takes the server copy and keeps its own as a local backup
// (localStorage BACKUP), which the Account dialog can put back.
// Forgetting the PIN loses the cloud copy (a PIN reset deletes it); the copy in this browser stays.
import * as GS from "../../core/gamestate.js";

export const ITER = 600000, BACKUP = "vnciv-save-backup";
const enc = new TextEncoder(), dec = new TextDecoder();
const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, "0")).join("");
const unhex = (s) => new Uint8Array(s.match(/../g).map((h) => parseInt(h, 16)));
function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const newSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)));
/** The save key (non-extractable AES-GCM) from the PIN, the account's server share and its salt (hex). */
export async function deriveKey(pin, share, salt, iter = ITER) {
  const base = await crypto.subtle.importKey("raw", enc.encode(`vnciv-save|${pin}|${share}`), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: unhex(salt), iterations: iter }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
/** state → base64(iv ‖ ciphertext ‖ tag). */
export async function seal(key, state) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(state))));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return b64(out);
}
/** The object sealed in `data`, or null (another key, a wrong PIN, or tampered). */
export async function unseal(key, data) {
  try { const u = unb64(data); return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.subarray(0, 12) }, key, u.subarray(12)))); } catch { return null; }
}

/** This device's {key, salt, rev, at} in IndexedDB (a CryptoKey is stored as it is, still non-extractable). */
function idb(mode, fn) {
  return new Promise((ok, no) => {
    const r = indexedDB.open("vnciv-save", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("k");
    r.onerror = () => no(r.error);
    r.onsuccess = () => { const db = r.result, tx = db.transaction("k", mode), q = fn(tx.objectStore("k")); tx.oncomplete = () => { db.close(); ok(q.result); }; tx.onerror = () => { db.close(); no(tx.error); }; };
  });
}
export const idbKeep = {
  get: () => (globalThis.indexedDB ? idb("readonly", (s) => s.get("cloud")).catch(() => null) : Promise.resolve(null)),
  put: (v) => (globalThis.indexedDB ? idb("readwrite", (s) => s.put(v, "cloud")).catch(() => {}) : Promise.resolve()),
  drop: () => (globalThis.indexedDB ? idb("readwrite", (s) => s.delete("cloud")).catch(() => {}) : Promise.resolve()),
};

/**
 * The sync engine (no DOM). gs: the GameState store; call(method, body) → {ok, status, body} on /api/save; keep: where
 * the key lives ({get, put, drop}); storage: localStorage (the backup). Every method resolves to a word:
 * "pulled" (the server copy replaced this one; the old one is the backup), "pushed", "same", "off" (no key here),
 * "locked" (the server copy needs the PIN again), "newer" (written by a newer page: left alone), "conflict", "error".
 */
export function createCloud({ gs, call, keep = idbKeep, storage = globalThis.localStorage }) {
  let k = null;
  const ready = keep.get().then((v) => { if (!k && v?.key) k = v; });
  const setK = async (v) => { k = v; await (v ? keep.put(v) : keep.drop()); };
  async function push(base) {
    const s = gs.get();
    await setK({ ...k, sent: s.at }); // (kept first: a reload can lose the answer, not this)
    const r = await call("PUT", { data: await seal(k.key, s), salt: k.salt, v: GS.V, base });
    if (r.ok) { await setK({ ...k, rev: r.body.rev, at: s.at }); return "pushed"; }
    return r.status === 409 ? "conflict" : "error";
  }
  /** r: a GET's answer; fresh: the key was just made from the PIN (an unreadable server copy is then overwritten). */
  async function sync(r, fresh = false) {
    await ready;
    if (!k) return "off";
    r ||= await call("GET");
    if (!r.ok) return "error";
    const row = r.body.save;
    if (row && row.v > GS.V) return "newer";
    if (row && (row.salt !== k.salt || row.rev !== k.rev)) { // another device wrote (or this one never synced)
      const s = row.salt === k.salt ? GS.migrate(await unseal(k.key, row.data)) : null;
      if (s && (s.at === gs.get().at || s.at === k.sent)) { // this device's own write, its answer lost to a reload
        await setK({ ...k, rev: row.rev, at: s.at });
        return s.at === gs.get().at ? "same" : push(row.rev);
      }
      if (s) {
        backup(gs.get());
        gs.replace(s);
        await setK({ ...k, rev: row.rev, at: gs.get().at });
        return "pulled";
      }
      if (!fresh) return "locked";
    }
    if (row && row.rev === k.rev && gs.get().at === k.at) return "same";
    return push(row?.rev ?? 0);
  }
  let q = Promise.resolve(); // one call at a time: two pushes over the same revision would conflict with each other
  const one = (fn) => (...a) => (q = q.then(() => fn(...a), () => fn(...a)));
  function backup(s) { if (s.at || s.char) try { storage?.setItem(BACKUP, JSON.stringify({ at: Date.now(), state: s })); } catch { /* full: no backup */ } }
  const readBackup = () => { try { const b = JSON.parse(storage?.getItem(BACKUP) || "null"); return b && GS.migrate(b.state) ? b : null; } catch { return null; } };
  return {
    ready,
    get on() { return !!k; },
    /** {at (ms of the last sync), rev} or null. */
    info: () => (k ? { at: k.at, rev: k.rev } : null),
    /** Make this device's key from the PIN (just checked by a sign-in) and sync. */
    unlock: one(async (pin) => {
      const r = await call("GET");
      if (!r.ok) return "error";
      const salt = r.body.save?.salt || newSalt();
      await setK({ key: await deriveKey(pin, r.body.share, salt), salt, rev: -1, at: -1 });
      return sync(r, true);
    }),
    sync: one(() => sync(null)),
    /** After a change: write when this copy moved since the last sync; a conflict takes the server copy. */
    push: one(async () => {
      await ready;
      if (!k || gs.get().at === k.at) return k ? "same" : "off";
      const r = await push(k.rev < 0 ? 0 : k.rev);
      return r === "conflict" ? sync(null) : r;
    }),
    /** Sign-out: the key leaves this device (the copies stay). */
    forget: () => setK(null),
    /** Delete the server copy; this device stops syncing until the next sign-in. */
    remove: one(async () => { const r = await call("DELETE"); if (r.ok) await setK(null); return r.ok ? "removed" : "error"; }),
    backup: () => readBackup(),
    /** Put the backup back (the current copy becomes the backup in its place). */
    restore() { const b = readBackup(); if (!b) return false; const cur = gs.get(); gs.replace(b.state); backup(cur); return true; },
  };
}

// --- the Session's side: features/cloud.js hooks, the 🔑 Account dialog's section (the feature's one opener) --------------
/** → {unlock(pin) (right after a sign-in), sync(), push(), forget(), html(), wire(dialog)} for Session S (mode.js). */
export async function attach(S) {
  const [{ t }, { esc }, net] = await Promise.all([import("../../i18n.js"), import("../../format.js"), import("./net.js")]);
  const c = createCloud({ gs: S.gs, call: (method, body) => net.api("save", { method, body }) });
  await c.ready;
  const fmt = (ms) => new Date(ms).toLocaleString(document.documentElement.lang || undefined, { dateStyle: "medium", timeStyle: "short" });
  /** After a sync: a pulled copy takes effect (the character's look; its scene, unless a trip is under way). */
  function after(r, loud) {
    if (r === "pulled") {
      if (S.save.char) S.setLook(S.save.char.look);
      if (S.world && !S.ride && !S.cruise && S.save.city && S.save.city !== S.cityId) S.enter(S.save.city);
      S.toast(`☁️ ${t("Loaded your cloud save.")}`);
    } else if (r === "locked") S.toast(t("Sign in again to sync your cloud save."));
    else if (r === "newer") S.toast(t("Your cloud save comes from a newer version of this page. Reload the page to use it."));
    else if (loud && r === "error") S.toast(t("The cloud save could not be reached. Try again later."));
    else if (loud && (r === "pushed" || r === "same")) S.toast(`☁️ ${t("Saved to the cloud.")}`);
    return r;
  }
  return {
    unlock: async (pin) => after(await c.unlock(pin)),
    sync: async () => (S.player ? after(await c.sync()) : "off"),
    push: async () => (S.player ? after(await c.push()) : "off"),
    forget: () => c.forget(),
    html() {
      const b = c.backup(), i = c.info();
      return `<div class="gm-form gm-danger gm-cloud"><h3>☁️ ${esc(t("Cloud save"))}</h3>
        <p class="gm-muted">${esc(i ? t("On: your game is kept encrypted on the server and only your PIN opens it. Last synced {time}.", { time: i.at > 0 ? fmt(i.at) : "—" })
          : t("Off on this device. To turn it on, sign out and sign in again with the cloud save box ticked. Your character, passport, quests and the locals you met are then kept encrypted on the server, so you can go on from another device. Only your PIN opens it: if you forget the PIN, the cloud copy is lost."))}</p>
        ${i ? `<div class="gm-row"><button type="button" class="gm-btn" data-cloud="push">${esc(t("Save to the cloud now"))}</button><button type="button" class="gm-btn gm-warn" data-cloud="remove">${esc(t("Delete the cloud copy"))}</button></div>` : ""}
        ${b ? `<div class="gm-row"><button type="button" class="gm-btn" data-cloud="restore">${esc(t("Put back the copy replaced on {time}", { time: fmt(b.at) }))}</button></div>` : ""}
      </div>`;
    },
    wire(d) {
      d.querySelector(".gm-cloud")?.addEventListener("click", async (e) => {
        const a = e.target.closest("[data-cloud]")?.dataset.cloud;
        if (a === "push") after(await c.push(), true);
        else if (a === "remove") { if ((await c.remove()) === "error") after("error", true); else S.toast(t("The cloud copy was deleted.")); }
        else if (a === "restore" && c.restore()) { if (S.save.char) S.setLook(S.save.char.look); S.toast(t("The earlier copy is back.")); c.push(); }
        if (a && S.player) S.accountDialog(); // (the section again, as it is now)
      });
    },
  };
}
