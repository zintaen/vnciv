// THE ONE SWITCH of playing together: other players, chat, tag, co-op, the leaderboard and the accounts they need (owner
// 2026-12-26: off until the legal side is clear, Decree 147/2024). Off: the page asks no server of theirs and shows nothing
// of them (registry.js leaves out every entry marked `online: true`), and the Worker answers none of their routes
// (worker/index.js). The player's own game is saved in the browser (core/gamestate.js) and needs none of it.
// For tests, on this machine only: the page with ?online=1, the Worker with env ONLINE "1".
const OPEN = false;
const loc = globalThis.location;
export const ONLINE = OPEN || (/^(localhost|127\.0\.0\.1)$/.test(loc?.hostname) && /[?&]online=1\b/.test(loc.search));
/** Does the Worker answer them on this host? (atlasvn.online, workers.dev, `wrangler dev` on :8787, or ?api=1; elsewhere, or
 *  with the switch off, nothing is asked) */
export const apiHost = (l = loc) => ONLINE && !!l && (/(^|\.)atlasvn\.online$|\.workers\.dev$/.test(l.hostname) || l.port === "8787" || /[?&]api=1/.test(l.search));
/** The same switch in the Worker. */
export const onlineIn = (env) => OPEN || env.ONLINE === "1";
