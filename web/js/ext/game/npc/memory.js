// What each local remembers of the player (phase G5b), kept only in this browser: localStorage["vnciv-game-npc"] =
// {v: 1, npcs: {persona id: {met, days, day, last, topics: [topic ids]}}}, the 300 most recent. Nothing is sent anywhere.
// Relationship = the number of different days you talked (0–5): it opens the "a place I like" tip and warmer greetings.

export const NPC_STORE = "vnciv-game-npc", CAP = 300, REL_MAX = 5;
const vnDay = (ms) => new Date(ms + 7 * 36e5).toISOString().slice(0, 10);

export function loadMem(storage) {
  try {
    const m = JSON.parse(storage?.getItem(NPC_STORE) || "null");
    if (m && m.v === 1 && m.npcs && typeof m.npcs === "object") return m;
  } catch { /* blocked or broken */ }
  return { v: 1, npcs: {} };
}
function save(storage, m) {
  const ids = Object.keys(m.npcs);
  if (ids.length > CAP) for (const id of ids.sort((a, b) => m.npcs[a].last - m.npcs[b].last).slice(0, ids.length - CAP)) delete m.npcs[id];
  try { storage?.setItem(NPC_STORE, JSON.stringify(m)); } catch { /* private mode: this session only */ }
}
/** This persona's record (a fresh one if never met). */
export const recall = (storage, id) => loadMem(storage).npcs[id] || { met: 0, days: 0, day: null, last: 0, topics: [] };
export const relation = (rec) => Math.min(REL_MAX, rec.days | 0);

/** A conversation started (once per talk): counts the meeting and a new day. */
export function meet(storage, id, now) {
  const m = loadMem(storage), r = m.npcs[id] || { met: 0, days: 0, day: null, last: 0, topics: [] };
  r.met++; if (r.day !== vnDay(now)) { r.days++; r.day = vnDay(now); }
  r.last = now; m.npcs[id] = r; save(storage, m);
  return r;
}
/** A topic was asked. */
export function heard(storage, id, topic, now) {
  const m = loadMem(storage), r = m.npcs[id];
  if (!r) return;
  if (!r.topics.includes(topic)) r.topics = [...r.topics, topic].slice(-40);
  r.last = now; save(storage, m);
}
/** Forget everyone (the settings' "clear" action). */
export function forgetAll(storage) { try { storage?.removeItem(NPC_STORE); } catch { /* blocked */ } }
