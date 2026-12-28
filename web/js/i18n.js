// Language: Vietnamese (default) or English. Every user-visible English string goes through t(); the Vietnamese
// dictionaries (i18n/*.js) are keyed by the English text, so a missing entry simply shows the English.
//   t("Population")                         → "Dân số"
//   t("{n} lenses", { n: 19 })              → "19 lớp bản đồ"   (placeholders {name} are filled after lookup)
// The choice is kept in localStorage ("vnciv-lang"); ?lang=en|vi in the URL overrides it. Switching reloads the page
// (the hash keeps the view), so nothing has to re-render live.
// The dictionary comes in two parts: i18n/vi-core.js (what the first screen needs) with the page, and i18n/vi-more.js
// (the extensions' dictionaries, the rarer data strings) from loadMore(), which main.js calls after the first frame and
// ext/index.js waits for before any extension module runs. A key looked up before then shows the English;
// onMore(fn) runs fn once the rest is in, so whatever was drawn early can redraw.
import { FILES, merge } from "./i18n/vi-core.js";

export const LANGS = ["vi", "en"];
const STORE = "vnciv-lang";

function detect() {
  try {
    const q = new URLSearchParams(location.search).get("lang");
    if (LANGS.includes(q)) return q;
  } catch { /* no location (worker, tests) */ }
  try {
    const s = localStorage.getItem(STORE);
    if (LANGS.includes(s)) return s;
  } catch { /* storage blocked */ }
  return "vi";
}

export const lang = detect();
if (typeof document !== "undefined") document.documentElement.lang = lang;

const VI = Object.create(null), from = Object.create(null);
// Keys translated differently in several vi-*.js files (i18n/vi.js; tools/i18n/check_dups.mjs fails on them).
const CONFLICTS = [];
if (lang === "vi") merge(FILES, VI, from, CONFLICTS);
// English keys looked up but not found while in Vietnamese (QA reads window.__i18nMissing); one found in the second
// part when it lands is taken off again.
const missing = new Set();
if (typeof window !== "undefined") Object.assign(window, { __i18nMissing: missing, __i18nConflicts: CONFLICTS });

let more = null, moreIn = false;
const moreFns = [];
/** Load the second part of the dictionary (once); resolves when it is merged (at once in English, or on failure). */
export function loadMore() {
  return (more ??= lang !== "vi" ? Promise.resolve() : import("./i18n/vi-more.js").then((m) => {
    merge(m.FILES, VI, from, CONFLICTS);
    moreIn = true;
    for (const k of missing) if (VI[k] != null) missing.delete(k);
    for (const fn of moreFns.splice(0)) try { fn(); } catch (err) { console.error(err); }
  }, (err) => console.warn("i18n: the rest of the dictionary did not load; those strings stay in English", err)));
}
// Outside a page (Node tests, workers) nothing waits for a first frame: the whole dictionary is there from the start.
if (typeof document === "undefined") await loadMore();

/** A dictionary that loads with its feature (a lazy chunk imports it first, e.g. i18n/vi-n14-layers.js), merged the
 *  same way; i18n/vi.js lists it too, so the checks see every key. */
export function addDict(name, d) {
  if (lang !== "vi") return;
  merge({ [name]: d }, VI, from, CONFLICTS);
  for (const k of Object.keys(d)) missing.delete(k);
}

/** Run fn once the second part is merged (Vietnamese only; never in English, where nothing changes; never twice). */
export const onMore = (fn) => { if (lang === "vi" && !moreIn) moreFns.push(fn); };

export function t(s, vars) {
  if (s == null) return s;
  let out = s;
  if (lang === "vi") {
    const v = VI[s];
    if (v != null) out = v;
    else if (/[A-Za-z]{2}/.test(s) && !/[\u00C0-\u1EF9]/.test(s)) missing.add(s); // already Vietnamese: not missing
  }
  if (vars) out = String(out).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return out;
}

/** Switch language: remember it and reload (keeping the hash, dropping a ?lang= override). */
export function setLang(l) {
  if (!LANGS.includes(l)) return;
  try { localStorage.setItem(STORE, l); } catch { /* storage blocked: the ?lang= parameter still works */ }
  const u = new URL(location.href);
  u.searchParams.set("lang", l);
  location.replace(u.toString());
}
