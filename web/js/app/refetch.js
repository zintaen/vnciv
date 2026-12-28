// The one way of asking again. refetch: a fetch asked again when the network or the server had a hiccup: no answer, 408, 429, a 5xx, or the
// whole file for a range (the tile store answers 200 for a minute after an upload). One dropped request left a model pack, the kit or a
// square of streets out for the whole visit. A plain "no" (404 …) and an abort are answers; the last answer is handed on, for the caller to judge.
// Of the reads of one file (a tile archive: a view is a hundred of them) that fail together, one asks whether it is back and the others wait
// for its answer; if it is not, that file is not asked for 4, 8 … 64 s: a view that is missing costs three requests a round, not three hundred.
// askAgain: whatever then stays missing (tiles, streets, models, people) is asked for later, each time later, and not for ever.
const WAITS = [600, 2000]; // ms before the second and the third try
const ranged = (init) => new Headers(init?.headers).has("range");
const files = new Map(); // address → {asking, shut, bad, good}
globalThis.addEventListener?.("online", () => files.clear());
export async function refetch(input, init, waits = WAITS) {
  const key = String(input?.url ?? input); let F = files.get(key); if (!F) files.set(key, (F = { asking: null, shut: 0, bad: 0, good: 0 }));
  if (Date.now() < F.shut) throw new TypeError(`no answer a moment ago: ${key}`);
  const one = async () => {
    let r = null, err = null; try { r = await fetch(input, init); } catch (e) { err = e; }
    const passing = err ? !init?.signal?.aborted : r.status >= 500 || r.status === 408 || r.status === 429 || (r.status === 200 && ranged(init));
    if (!err && !passing) { F.good = Date.now(); F.bad = 0; }
    return { r, err, passing };
  }, out = ({ r, err }) => { if (err) throw err; return r; }, away = ({ r }) => { r?.body?.cancel?.().catch(() => {}); };
  const a = await one(); if (!a.passing || !waits.length) return out(a);
  const mine = !F.asking, t0 = Date.now();
  F.asking ??= (async () => {
    let b = a; for (const ms of waits) { away(b); await new Promise((ok) => setTimeout(ok, ms)); b = await one(); if (!b.passing) return b; }
    if (F.good < t0 && ranged(init)) F.shut = Date.now() + Math.min(64e3, 4000 * 2 ** F.bad++); // (others came through meanwhile: it is this one read. A file asked for whole has its own askAgain)
    return b;
  })().finally(() => { F.asking = null; });
  const b = await F.asking; if (mine) return out(b);
  if (init?.signal?.aborted || Date.now() < F.shut) return out(a);
  away(a); return out(await one());
}
/** Did the server say no (a 4xx but 408 and 429, in the words of the error: it may come from a worker)? Not asked again. */
export const refused = (e) => /HTTP 4(?!08|29)\d\d/.test(String(e?.message ?? e));
const TRIES = 5;
/** f() again after the n-th failure in a row (1, 2 …): 5, 10 … 80 s later, or as soon as the browser says the line is back. After the fifth no
 *  more: the page is told ("map-lost"; ext/game/mode.js says it in words). → stop(). */
export function askAgain(f, n) {
  if (n > TRIES) { globalThis.dispatchEvent?.(new Event("map-lost")); return () => {}; }
  const stop = () => { clearTimeout(t); globalThis.removeEventListener?.("online", go); }, go = () => { stop(); f(); }, t = setTimeout(go, 2500 * 2 ** n);
  globalThis.addEventListener?.("online", go); return stop;
}
