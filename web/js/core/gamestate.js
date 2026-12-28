// The player's GameState (game-readiness G1): one plain, serialisable, versioned object, separate from rendering; pure
// (callers pass `now`). Changed only by reduce(); kept in localStorage KEY; v1 (three keys) migrates in on load; sealed
// as it is by the cloud save. Format, events and migration: docs/DATA_CONTRACTS.md "GameState and the cloud save".
// Not in it yet: the journal (device-only photos) and device settings (graphics, sound).

export const V = 2, KEY = "vnciv-save";
export const V1 = { game: "vnciv-game", play: "vnciv-game-play", npc: "vnciv-game-npc" };
const GONE = ["vnciv-game-journey"]; // removed features' keys (the generation journey, 2026-11-30)
export const TRIPS = 300, NPCS = 300, TOPICS = 40;
export const DEFAULT_VND = 50000, MAX_VND = 999999999, WARDROBE_MAX = 64, QUEST_PROG_MAX = 200;

/** @typedef {{name: string, home: string, former: string, look: string}} Char  look: 6 hex digits (logic.js LOOK) */
/** @typedef {{city: string, x: number, y: number, yaw: number}} Pos  local metres of the scene `city` */
/** @typedef {{at: number, mode: string, to: string, state: string|null}} Trip  a travel leg taken (quests.js) */
/** @typedef {{met: number, days: number, day: string|null, last: number, topics: string[]}} NpcRec  npc/memory.js */
/**
 * @typedef {object} GameState
 * @property {2} v
 * @property {number} at  last change (ms)
 * @property {Char|null} char  the character (never sent in clear: generation, former home stay sealed)
 * @property {string|null} city  the scene the player is in
 * @property {Pos|null} pos  where they stood in it
 * @property {Object<string, number>} stamps  passport: "city:<id>" | "ps:<stamp>" | "lm:<city>:<name>" → ms
 * @property {Object<string, number>} done  quests done: id → ms
 * @property {Trip[]} trips  the last TRIPS travel legs
 * @property {Object<string, NpcRec>} npcs  what the NPCS most recent locals remember
 * @property {number} vnd  player wallet in VNĐ [0, 999999999]
 * @property {string[]} wardrobe  unlocked outfit / accessory ids
 * @property {Object<string, number>} questProgress  per-quest or per-job progress counters
 */

/** A scene id as the manifest writes them (a slug); checked against the manifest before use. */
export const cityId = (v) => (typeof v === "string" && /^[a-z0-9][a-z0-9-]{1,39}$/.test(v) ? v : null);
const str = (s, n) => (typeof s === "string" ? s.slice(0, n) : "");
const obj = (o) => (o && typeof o === "object" && !Array.isArray(o) ? o : {});
const times = (o) => Object.fromEntries(Object.entries(obj(o)).filter(([k, v]) => k.length <= 200 && Number.isFinite(v)));
const vndOk = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(MAX_VND, Math.trunc(v))) : DEFAULT_VND);
const wardrobeOk = (w) => {
  if (!Array.isArray(w)) return [];
  const seen = new Set();
  for (const x of w) {
    if (typeof x !== "string") continue;
    const id = x.trim().slice(0, 40);
    if (id) seen.add(id);
    if (seen.size >= WARDROBE_MAX) break;
  }
  return [...seen];
};
const questProgressOk = (p) => Object.fromEntries(
  Object.entries(obj(p))
    .filter(([k, v]) => k.length > 0 && k.length <= 80 && Number.isFinite(v))
    .slice(0, QUEST_PROG_MAX)
    .map(([k, v]) => [k, Math.max(0, Math.trunc(v))]),
);
const FAR = 3e6; // m from the scene's middle: all of Vietnam from any of its scenes (the country is one world: a hero flies 100 km in 20 minutes)
/** The position, kept only when it belongs to `city`. */
export const posOk = (p, city) => (p && city && p.city === city && [p.x, p.y, p.yaw].every(Number.isFinite) && Math.abs(p.x) < FAR && Math.abs(p.y) < FAR ? { city, x: p.x, y: p.y, yaw: p.yaw, ...(p.m ? { m: 1 } : null) } : null); // (m: in true metres, ext/game/logic/frame.js savedSpot)
const charOk = (c) => (c && typeof c === "object" ? { name: str(c.name, 40), home: str(c.home, 8), former: str(c.former, 80), look: str(c.look, 6) } : null);
const tripOk = (x) => (x && Number.isFinite(x.at) ? { at: x.at, mode: str(x.mode, 12), to: str(x.to, 40), state: typeof x.state === "string" ? x.state.slice(0, 8) : null } : null);
const recOk = (r) => ({ met: r?.met | 0, days: r?.days | 0, day: typeof r?.day === "string" ? r.day.slice(0, 10) : null, last: Number.isFinite(r?.last) ? r.last : 0, topics: (Array.isArray(r?.topics) ? r.topics : []).filter((x) => typeof x === "string").slice(-TOPICS) });
/** The NPCS most recently met. */
function capNpcs(npcs) {
  const ids = Object.keys(npcs);
  if (ids.length <= NPCS) return npcs;
  const keep = new Set(ids.sort((a, b) => npcs[b].last - npcs[a].last).slice(0, NPCS));
  return Object.fromEntries(Object.entries(npcs).filter(([id]) => keep.has(id)));
}

/** @returns {GameState} */
export const empty = () => ({
  v: V, at: 0, char: null, city: null, pos: null, stamps: {}, done: {}, trips: [], npcs: {},
  vnd: DEFAULT_VND, wardrobe: [], questProgress: {},
});

/** A v2 object (from storage or a decrypted cloud copy) shaped field by field; null when it is not one. */
export function clean(o) {
  if (!o || o.v !== V) return null;
  const city = cityId(o.city);
  return {
    v: V, at: Number.isFinite(o.at) ? o.at : 0, char: charOk(o.char), city, pos: posOk(o.pos, city), stamps: times(o.stamps), done: times(o.done),
    trips: (Array.isArray(o.trips) ? o.trips : []).map(tripOk).filter(Boolean).slice(-TRIPS),
    npcs: capNpcs(Object.fromEntries(Object.entries(obj(o.npcs)).filter(([id]) => id.length <= 80).map(([id, r]) => [id, recOk(r)]))),
    vnd: vndOk(o.vnd),
    wardrobe: wardrobeOk(o.wardrobe),
    questProgress: questProgressOk(o.questProgress),
  };
}

/**
 * Migrate the v1 parts over `base` (a v2 state, or a fresh one). v1 = {game, play, npc}: the three keys' parsed
 * values; a part that is present but not v1 resets that part (as the v1 loaders started fresh). → GameState.
 */
export function fromV1(v1, base = empty()) {
  const s = { ...base };
  if ("game" in v1) {
    const g = v1.game?.v === 1 ? v1.game : {};
    s.char = charOk(g.char); s.stamps = times(g.stamps); s.city = cityId(g.city); s.pos = posOk(g.pos, s.city);
  }
  if ("play" in v1) {
    const p = v1.play?.v === 1 ? v1.play : {};
    s.done = times(p.done); s.trips = (Array.isArray(p.trips) ? p.trips : []).map(tripOk).filter(Boolean).slice(-TRIPS);
  }
  if ("npc" in v1) s.npcs = clean({ v: V, npcs: v1.npc?.v === 1 ? v1.npc.npcs : {} }).npcs;
  return s;
}
/** The other way: the three v1 keys' values (an export an older page can read). */
export const toV1 = (s) => ({
  [V1.game]: { v: 1, char: s.char, stamps: s.stamps, city: s.city, pos: s.pos },
  [V1.play]: { v: 1, done: s.done, trips: s.trips },
  [V1.npc]: { v: 1, npcs: s.npcs },
});
/** A saved state of any version this page knows → the current one; null for a newer version or not a save. (v1 had
 *  no single object: its three keys come in through fromV1. A v3 adds its step from v2 here.) */
export const migrate = (o) => (o?.v === V ? clean(o) : null);

const vnDay = (ms) => new Date(ms + 7 * 36e5).toISOString().slice(0, 10);
/**
 * → a new state, or `s` itself when the event changes nothing ("a new stamp" vs "had it"). Events: char {char}, city
 * {id} (drops the spot), pos {x, y, yaw, city?}, stamp {k}, quest {id}, trip {mode, to, state}, meet {id}, heard {id, topic},
 * vnd {delta, reason}, wardrobe {item}, questProgress {id, delta?, set?}.
 * @param {GameState} s
 * @returns {GameState}
 */
export function reduce(s, e, now) {
  const at = { at: now };
  switch (e.t) {
    case "char": return { ...s, ...at, char: charOk(e.char) };
    case "city": return cityId(e.id) ? { ...s, ...at, city: e.id, pos: null } : s;
    case "pos": { const pos = posOk({ ...e, city: e.city ?? s.city }, s.city); /* (e.city: the scene it is measured in; another tab may have moved on to another one) */ return pos ? { ...s, ...at, pos } : s; }
    case "stamp": return s.stamps[e.k] ? s : { ...s, ...at, stamps: { ...s.stamps, [e.k]: now } };
    case "quest": return s.done[e.id] ? s : { ...s, ...at, done: { ...s.done, [e.id]: now } };
    case "trip": return { ...s, ...at, trips: [...s.trips, tripOk({ ...e, at: now })].slice(-TRIPS) };
    case "meet": {
      const r = s.npcs[e.id] || recOk(null), day = vnDay(now);
      return { ...s, ...at, npcs: capNpcs({ ...s.npcs, [e.id]: { ...r, met: r.met + 1, days: r.days + +(r.day !== day), day, last: now } }) };
    }
    case "heard": {
      const r = s.npcs[e.id];
      if (!r) return s;
      const topics = r.topics.includes(e.topic) ? r.topics : [...r.topics, e.topic].slice(-TOPICS);
      return { ...s, ...at, npcs: { ...s.npcs, [e.id]: { ...r, topics, last: now } } };
    }
    case "vnd": {
      const cur = vndOk(s.vnd);
      const d = Number.isFinite(e.delta) ? Math.trunc(e.delta) : 0;
      if (!d || cur + d < 0) return s;
      const next = Math.max(0, Math.min(MAX_VND, cur + d));
      return next === cur ? s : { ...s, ...at, vnd: next };
    }
    case "wardrobe": {
      const item = typeof e.item === "string" ? e.item.trim().slice(0, 40) : "";
      const list = Array.isArray(s.wardrobe) ? s.wardrobe : [];
      if (!item || list.includes(item) || list.length >= WARDROBE_MAX) return s;
      return { ...s, ...at, wardrobe: [...list, item] };
    }
    case "questProgress": {
      const id = typeof e.id === "string" ? e.id.trim().slice(0, 80) : "";
      if (!id) return s;
      const prevMap = s.questProgress || {};
      const has = Object.prototype.hasOwnProperty.call(prevMap, id);
      const prev = has && Number.isFinite(prevMap[id]) ? Math.max(0, Math.trunc(prevMap[id])) : 0;
      const rawNext = Number.isFinite(e.set)
        ? Math.trunc(e.set)
        : Number.isFinite(e.delta)
          ? prev + Math.trunc(e.delta)
          : prev;
      const next = Math.max(0, rawNext);
      if (next === prev && (has || !Number.isFinite(e.set))) return s;
      const merged = { ...prevMap, [id]: next };
      const keys = Object.keys(merged);
      if (keys.length > QUEST_PROG_MAX) delete merged[keys[0]];
      return { ...s, ...at, questProgress: merged };
    }
    default: return s;
  }
}

// --- the local store ----------------------------------------------------------------------------------------------
/** The state in `storage`: the v2 key with any v1 keys migrated over it (then written as v2 and the v1 keys removed). */
export function load(storage) {
  let s = null;
  try { s = clean(JSON.parse(storage?.getItem(KEY) || "null")); } catch { /* blocked or broken: fresh */ }
  const v1 = {};
  for (const [part, key] of Object.entries(V1)) {
    let raw = null;
    try { raw = storage?.getItem(key); } catch { /* blocked */ }
    if (raw == null) continue;
    try { v1[part] = JSON.parse(raw); } catch { v1[part] = null; }
  }
  if (Object.keys(v1).length) {
    s = fromV1(v1, s || empty());
    if (write(storage, s)) for (const k of [...Object.values(V1), ...GONE]) try { storage.removeItem(k); } catch { /* blocked */ }
  }
  return s || empty();
}
/** Does the role-play open in scene `id` when a button asks for it? Only where the save keeps no place yet, or this very one:
 *  a link never moves a player. */
export function opensIn(id, storage) {
  try { const c = load(storage ?? globalThis.localStorage).city; return !c || c === id; } catch { return true; }
}
/** → true when written. */
export function write(storage, s) {
  try { storage?.setItem(KEY, JSON.stringify(s)); return !!storage; } catch { return false; }
}
/** {get, dispatch(event, now) → true when it changed something, replace(state)}: every change is written at once, onto what
 *  storage holds by then: a second tab, or this page come back from the browser's history, may have played on since this one
 *  read it. Of the page's own state what only grows is kept too (a tab still on an older release writes its whole old state). */
export function store(storage) {
  const read = () => { try { return storage?.getItem(KEY) ?? null; } catch { return null; } };
  let s = load(storage), seen = read(); // (seen: the text this page last read or wrote)
  const put = () => { if (write(storage, s)) seen = read(); };
  function fresh() {
    const raw = read(); if (raw == null || raw === seen) return; // (also after a refused write: this page's own state goes on)
    seen = raw; let o = null; try { o = clean(JSON.parse(raw)); } catch { /* broken: ours */ }
    if (o) s = { ...o, char: o.char || s.char, stamps: { ...s.stamps, ...o.stamps }, done: { ...s.done, ...o.done }, npcs: capNpcs({ ...s.npcs, ...o.npcs }), wardrobe: wardrobeOk([...o.wardrobe, ...s.wardrobe]) };
  }
  return {
    get: () => s,
    dispatch(e, now = Date.now()) { fresh(); const n = reduce(s, e, now); if (n === s) return false; s = n; put(); return true; },
    replace(next) { const n = clean(next); if (n) { s = n; put(); } return !!n; },
  };
}
