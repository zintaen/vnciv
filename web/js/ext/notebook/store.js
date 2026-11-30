// "📔 Sổ tay của tôi": everything personal, on this device only. localStorage "vnciv-notebook" holds the places,
// the food passport's own ticks, the postcards' notes, the planner's last choice and the "show my places" switch;
// IndexedDB "vnciv-notebook" (store "photos") holds the reader's own photos (a re-encoded copy, EXIF dropped; position
// and time kept as fields). The game's journal (game/journal.js, "vnciv-game-journal") is the journey trail's source.
// Export = one JSON file of all three; import checks every field (the file is untrusted); delete all clears all three
// (the character and passport stamps stay: they are the game save, 🎮 › Account deletes them).
import { STORE as JOURNAL, loadJ, saveJ, photoOk, MAX_PHOTOS as J_PHOTOS, KINDS as JKINDS } from "../game/journal.js";

export const KEY = "vnciv-notebook", DB = "vnciv-notebook", MAX_PLACES = 200, MAX_PHOTOS = 100, NOTE_MAX = 140;
const KINDS = ["born", "lived", "visited"];
const str = (s, n = 120) => (typeof s === "string" ? s.slice(0, n) : "");
const year = (y) => (Number.isInteger(y) && y >= 1900 && y <= 2100 ? y : null);
const num = (v) => (Number.isFinite(v) ? v : null);
const code = (c) => (typeof c === "string" && /^\d{5}$/.test(c) ? c : null);

export const empty = () => ({ v: 1, places: [], food: {}, cards: {}, plan: null, show: false });
/** A place as kept, or null when it is not one (an import's row, a form's input). */
export function cleanPlace(p) {
  if (!p || !KINDS.includes(p.kind)) return null;
  const x = num(p.x), y = num(p.y);
  return { id: str(p.id, 40) || `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, kind: p.kind, from: year(p.from), to: year(p.to),
    label: str(p.label), sub: str(p.sub), old: code(p.old), unit: code(p.unit), parts: Array.isArray(p.parts) ? p.parts.map(code).filter(Boolean).slice(0, 12) : [],
    addr: str(p.addr), x, y, at: num(p.at) ?? Date.now() };
}
function clean(o) {
  const nb = empty();
  if (!o || o.v !== 1) return nb;
  nb.places = (Array.isArray(o.places) ? o.places : []).map(cleanPlace).filter(Boolean).slice(0, MAX_PLACES);
  for (const [k, v] of Object.entries(o.food || {})) if (/^dish-[\w-]{1,80}$/.test(k) && Number.isFinite(v)) nb.food[k] = v;
  for (const [k, v] of Object.entries(o.cards || {})) if (/^\d{1,15}$/.test(k) && typeof v === "string") nb.cards[k] = v.slice(0, NOTE_MAX);
  const p = o.plan;
  if (p && typeof p === "object") nb.plan = { start: str(p.start, 40), days: Math.max(1, Math.min(14, p.days | 0 || 3)), month: Math.max(1, Math.min(12, p.month | 0 || 1)), interests: (Array.isArray(p.interests) ? p.interests : []).filter((i) => /^[a-z]{2,12}$/.test(i)).slice(0, 8) };
  nb.show = o.show === true;
  return nb;
}
export function load(st = globalThis.localStorage) {
  try { return clean(JSON.parse(st?.getItem(KEY) || "null")); } catch { return empty(); }
}
export function save(nb, st = globalThis.localStorage) {
  try { st?.setItem(KEY, JSON.stringify(nb)); return true; } catch { return false; }
}

// --- own photos (IndexedDB) -----------------------------------------------------------------------------------------
let dbP = null;
function db() {
  return (dbP ||= new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("photos", { keyPath: "id" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { dbP = null; no(r.error); };
  }));
}
const tx = async (mode, fn) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction("photos", mode), s = t.objectStore("photos"); const r = fn(s); t.oncomplete = () => ok(r?.result); t.onerror = () => no(t.error); }); };
/** → [{id, name, taken, lat, lon, x, y, w, h, added, blob}], oldest first; [] where IndexedDB is unavailable. */
export const photos = () => (globalThis.indexedDB ? tx("readonly", (s) => s.getAll()).then((a) => (a || []).sort((p, q) => p.added - q.added)).catch(() => []) : Promise.resolve([]));
export const putPhoto = (p) => tx("readwrite", (s) => s.put(p));
export const delPhoto = (id) => tx("readwrite", (s) => s.delete(id));
const clearPhotos = () => (globalThis.indexedDB ? tx("readwrite", (s) => s.clear()).catch(() => {}) : Promise.resolve());

// --- export / import / delete all ---------------------------------------------------------------------------------
const toData = (blob) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ok(null); r.readAsDataURL(blob); });
export async function exportAll(st = globalThis.localStorage) {
  const ph = await photos();
  return { app: "atlasvn.online notebook", v: 1, exported: new Date().toISOString(), notebook: load(st), journal: loadJ(st),
    photos: await Promise.all(ph.map(async ({ blob, ...p }) => ({ ...p, src: await toData(blob) }))) };
}
const JPEG = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
export const cleanPhoto = (p) => {
  if (!p || typeof p.src !== "string" || !JPEG.test(p.src) || p.src.length > 3e6) return null;
  const lat = num(p.lat), lon = num(p.lon), ok = lat != null && lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  return { id: str(p.id, 40) || `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: str(p.name, 80), taken: num(p.taken), lat: ok ? lat : null, lon: ok ? lon : null,
    x: ok ? num(p.x) : null, y: ok ? num(p.y) : null, w: num(p.w), h: num(p.h), added: num(p.added) ?? Date.now(), src: p.src };
};
/** Merge a parsed export file in (what is already here stays; same ids are replaced) → {places, photos, items}. */
export async function importAll(o, st = globalThis.localStorage) {
  if (!o || o.v !== 1 || typeof o.notebook !== "object") throw new Error("not a notebook file");
  const nb = load(st), inc = clean(o.notebook);
  const ids = new Set(inc.places.map((p) => p.id));
  nb.places = [...nb.places.filter((p) => !ids.has(p.id)), ...inc.places].slice(-MAX_PLACES);
  Object.assign(nb.food, inc.food); Object.assign(nb.cards, inc.cards);
  if (inc.plan) nb.plan = inc.plan;
  save(nb, st);
  let items = 0;
  if (o.journal && typeof o.journal === "object") {
    const j = loadJ(st), src = { getItem: () => JSON.stringify(o.journal) }, inj = loadJ(src); // (loadJ shapes it)
    for (const [k, v] of Object.entries(inj.items)) if (!Object.hasOwn(j.items, k) && /^(?!__proto__$)[\w:.-]{1,120}$/.test(k) && v && typeof v.name === "string" && JKINDS[v.kind]) { j.items[k] = { kind: v.kind, name: v.name.slice(0, 80), url: /^https:\/\//.test(v.url || "") ? v.url : null, city: str(v.city, 40), at: num(v.at) ?? Date.now(), place: /^[a-z]+:[\w:.,-]{1,120}$/.test(v.place || "") ? v.place : null }; items++; }
    for (const [k, v] of Object.entries(inj.people)) if (!Object.hasOwn(j.people, k) && /^(?!__proto__$)[\w:.-]{1,80}$/.test(k) && v && typeof v.name === "string") j.people[k] = { name: v.name.slice(0, 40), province: str(v.province, 8), city: str(v.city, 40), at: num(v.at) };
    for (const p of inj.photos.map(photoOk).filter(Boolean)) if (!j.photos.some((q) => q.at === p.at)) j.photos.push(p);
    j.photos = j.photos.sort((a, b) => a.at - b.at).slice(-J_PHOTOS);
    saveJ(st, j);
  }
  let n = 0;
  for (const p of (Array.isArray(o.photos) ? o.photos : []).slice(0, MAX_PHOTOS)) {
    const c = cleanPhoto(p);
    if (!c) continue;
    const { src, ...rest } = c, blob = new Blob([Uint8Array.from(atob(src.slice(src.indexOf(",") + 1)), (ch) => ch.charCodeAt(0))], { type: "image/jpeg" }); // (no fetch: the CSP refuses data: URLs)
    await putPhoto({ ...rest, blob }); n++;
  }
  return { places: inc.places.length, photos: n, items };
}
export async function deleteAll(st = globalThis.localStorage) {
  try { st?.removeItem(KEY); st?.removeItem(JOURNAL); } catch { /* blocked storage: nothing was kept */ }
  await clearPhotos();
}
