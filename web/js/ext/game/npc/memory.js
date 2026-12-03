// What each local remembers of the player (phase G5b): the GameState's npcs (core/gamestate.js: {persona id: {met,
// days, day, last, topics}}, the 300 most recent), kept in this browser and sealed in the cloud save; never sent in clear.
// Relationship = the number of different days you talked (0–5): it opens the "a place I like" tip and warmer greetings.
// `gs` is the GameState store (core/gamestate.js store(): the Session's s.gs).

export const REL_MAX = 5;
const fresh = () => ({ met: 0, days: 0, day: null, last: 0, topics: [] });

/** This persona's record (a fresh one if never met). */
export const recall = (gs, id) => gs?.get().npcs[id] || fresh();
export const relation = (rec) => Math.min(REL_MAX, rec.days | 0);
/** A conversation started (once per talk): counts the meeting and a new day. */
export function meet(gs, id, now) {
  gs?.dispatch({ t: "meet", id }, now);
  const r = recall(gs, id);
  return { ...r, topics: [...r.topics] }; // (a copy: the talk notes its own topics on it)
}
/** A topic was asked. */
export function heard(gs, id, topic, now) { gs?.dispatch({ t: "heard", id, topic }, now); }
