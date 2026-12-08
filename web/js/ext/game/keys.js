// The role-play's key bindings (owner 2026-12-06: every key rebindable). A key is an entry of the "key" registry
// (registry.js): register("key", {action, default, label, group, order?, run?(S)}) from any module, mode.js and
// features/*.js alike. label / group: a function → text (t() at render time) or a string. run(S): a one-shot action
// (keydown), e.g. open a dialog; without it, mode.js reads the action as held (movement). The player's own choices are kept
// in this browser (localStorage "vnciv-game-keys": {action: key}); settings' Controls tab (mode/settings.js) rebinds them.
// Keys are KeyboardEvent.key lower-cased (" " for Space); the arrow keys always walk as well, whatever is bound.
import { register, registered } from "./registry.js";

const STORE = "vnciv-game-keys";
let mine = null; // {action: key}, read once
// (owner 2026-12-08: the fun toys took the reference's keys, the glider X and the charge jump C. Unbound actions take the
// new defaults; a key the player chose stays, and an action whose new default it holds keeps its old key: {action: [old,
// new]}. The actions cut with the extras (the view's turns, the photo, …: owner 2026-12-08) drop out, freeing their keys.)
export const MOVED = { glider: ["g", "x"], charge: ["k", "c"] };
const GONE = ["orbitL", "orbitR", "behind", "photo", "honk", "ff", "passport", "travel", "notebook", "quests", "party", "journal", "sound"];
const migrate = (m) => {
  for (const a of GONE) delete m[a];
  for (const [a, [old, now]] of Object.entries(MOVED)) if (!(a in m) && Object.values(m).includes(now)) m[a] = old;
  return m;
};
const load = () => { if (mine) return mine; try { mine = migrate(JSON.parse(localStorage.getItem(STORE) || "{}") || {}); } catch { mine = {}; } return mine; };
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(mine)); } catch { /* private mode: this session only */ } };

/** Add a key binding (a "key" registry entry). */
export const addKey = (e) => register("key", e);
/** The key bound to an action (the player's choice, else its default). */
export const keyOf = (action) => load()[action] ?? registered("key").find((e) => e.action === action)?.default ?? null;
/** The entry bound to key k (lower-cased KeyboardEvent.key), or undefined. */
export const entryOf = (k) => registered("key").find((e) => keyOf(e.action) === k);
/** Bind an action to key k; an action that held k takes this one's old key (a swap: no key is ever bound twice). */
export function rebind(action, k) {
  const was = keyOf(action), other = entryOf(k);
  load()[action] = k;
  if (other && other.action !== action) mine[other.action] = was;
  save();
}
/** Every key back to its default. */
export function resetKeys() { mine = {}; save(); }
/** A key's name on a key cap. */
export const keyName = (k) => k == null ? "—" : ({ " ": "Space", shift: "L Shift", control: "Ctrl", alt: "Alt", meta: "⌘", enter: "Enter", tab: "Tab", backspace: "⌫",
  arrowup: "↑", arrowdown: "↓", arrowleft: "←", arrowright: "→", escape: "Esc" })[k] ?? (k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1));
