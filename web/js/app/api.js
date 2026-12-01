// Building blocks of the extension API (the `app` object that main.js creates and hands to ext/*/install(app)).
//
//   createEmitter()            app.on / app.off / app.emit
//   createHashState(opts)      the shareable URL hash: core keys (lens, city, state, at; see app/urlstate.js) plus
//                              keys that extensions register with app.hash.register(key, {get, set})
//   createModes(app)           app.registerMode / app.setMode (one active mode; Esc leaves it)
//   createUi(app, opts)        app.ui.dock / undock / addTopButton / toast
//   createMapToggles(opts)     app.ui.addMapToggle / mapToggles: switches for map layers, kept in the hash (layers=)
//
// main.js assembles the full `app` (see its "extension API" section); the exact surface is documented there.
import { parseHash, formatHash } from "./urlstate.js";
import { icon } from "../ui/icon.js";
import { hasIcon } from "../icons.js";
import { esc } from "../format.js";
import { t as tr } from "../i18n.js";
import { ITEMS, TOPS as ITEM_TOPS, TIERS, KEEP, ANALYSIS } from "./mapitems.js";

// The phone layout (bottom sheets, the dock row, no minimap): narrow screens, and landscape phones (short and not
// wide). css/*.css and the extensions' styles use the same media query; desktop-only rules use its negation
// "(min-width: 701px) and (min-height: 501px), (min-width: 1001px)".
export const PHONE_QUERY = "(max-width: 700px), (max-height: 500px) and (max-width: 1000px)";

// --- events ------------------------------------------------------------------------------------------------------

/**
 * on(name, fn) → off function; off(name, fn); emit(name, payload) → true if a handler returned true.
 * Handlers run in registration order; the first one that returns true "consumes" the event and stops the rest
 * (used by "mapclick" and "escape"; other events ignore the return value but stop the same way).
 */
export function createEmitter() {
  const handlers = new Map();
  const on = (name, fn) => {
    if (!handlers.has(name)) handlers.set(name, []);
    handlers.get(name).push(fn);
    return () => off(name, fn);
  };
  const off = (name, fn) => {
    const list = handlers.get(name);
    if (!list) return;
    const k = list.indexOf(fn);
    if (k >= 0) list.splice(k, 1);
  };
  const emit = (name, payload) => {
    const list = handlers.get(name);
    if (!list || !list.length) return false;
    for (const fn of [...list]) {
      try {
        if (fn(payload) === true) return true;
      } catch (err) {
        console.error(`app "${name}" handler failed`, err);
      }
    }
    return false;
  };
  const has = (name) => !!handlers.get(name)?.length;
  return { on, off, emit, has };
}

// --- URL hash ----------------------------------------------------------------------------------------------------

const CORE_KEYS = new Set(["lens", "city", "state", "at"]);
const DEBOUNCE_MS = 350;

/**
 * Shareable URL state:  #lens=income&city=35620&at=x,y,zoom&<extension keys>
 * Lens, selection and extension-key changes push a history entry (so Back undoes them); camera moves replace it.
 *
 * opts: {read() → {lens, city, state, at}, apply(core, {initial}), busy() → true while the camera animates,
 *        replaceOnly (every write replaces the current entry: embed mode)}
 * Returns {schedule(), soon(), flush(), applyCurrent(initial), register(key, {get, set}) → unregister, value(key)}.
 *   value(key) → the key in the link the page was opened / navigated with (null if absent).
 *   get() → string | null   the key's current value (null = leave it out of the hash)
 *   set(value | null)       apply a value from the URL (on load, Back/Forward, a pasted link); null = absent.
 *   A key registered after the page loaded gets set(value) once, right away (in a microtask), if the current
 *   hash has it.
 */
export function createHashState(opts) {
  const extras = new Map(); // key -> {get, set}
  let timer = 0;
  let lastWritten = location.hash;
  let linkHash = location.hash; // the hash the page was opened or navigated with (not one write() made)
  let applying = false;

  const params = (hash) => new URLSearchParams(String(hash || "").replace(/^#/, ""));
  const readExtras = () => {
    const out = [];
    for (const [key, h] of extras) {
      let v = null;
      try {
        v = h.get();
      } catch (err) {
        console.error(`hash key "${key}" get() failed`, err);
      }
      if (v != null && v !== "") out.push([key, String(v)]);
    }
    return out;
  };
  const format = (core, ex) => {
    const base = formatHash(core);
    const tail = ex.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
    if (!tail) return base;
    return base ? `${base}&${tail}` : `#${tail}`;
  };
  const sig = (core, ex) => `${core.lens || ""}|${core.city || ""}|${core.state || ""}|${ex.map((e) => e.join("=")).join("&")}`;
  const hashSig = (hash) => {
    const p = params(hash);
    const ex = [...extras.keys()].filter((k) => p.get(k)).map((k) => [k, p.get(k)]);
    return sig(parseHash(hash), ex);
  };
  let entrySig = hashSig(location.hash);
  // The signature of what the app shows after applying a link: an invalid value it dropped or corrected
  // (#lens=bogus, #advisor=nope) then rewrites the same history entry instead of pushing a new one.
  const stateSig = () => sig(opts.read(), readExtras());

  function write(force = false) {
    timer = 0;
    if (applying) return;
    if (opts.paused?.()) return schedule(); // (a video render steps through states: none of them is a history entry)
    if (!force && opts.busy?.()) return schedule(); // wait for the camera to settle
    const core = opts.read();
    const ex = readExtras();
    // Keys no extension has registered yet (one still loading on a slow network) stay in the link as they are, so
    // a shared #…&year=2019&view=city is not stripped before the timeline / City view can apply it.
    const waiting = [...params(location.hash)].filter(([k, v]) => v && !CORE_KEYS.has(k) && !extras.has(k));
    const hash = format(core, [...ex, ...waiting]);
    if (hash === location.hash || (!hash && !location.hash)) {
      lastWritten = location.hash;
      replaceNext = false; // (nothing to replace: the next real change pushes its entry as usual)
      return;
    }
    const url = location.pathname + location.search + (hash || "");
    const s = sig(core, ex);
    try {
      if (replaceNext && s === undoSig) {
        // A replaced run (a timeline play from "now" back to "now") ended where it started: drop its entry, so one
        // Back is not a step that changes nothing.
        undoSig = null;
        lastWritten = hash; // the entry Back lands on (its popstate then applies nothing new)
        history.back();
        entrySig = s;
        replaceNext = false;
        return;
      } else if (s !== entrySig && !replaceNext && !opts.replaceOnly) { // replaceOnly: embed mode, the host page's Back stays its own
        undoSig = entrySig;
        history.pushState(null, "", url);
      } else history.replaceState(null, "", url);
    } catch {
      /* some sandboxes forbid history writes: the app still works, the link just doesn't update */
    }
    entrySig = s;
    replaceNext = false;
    lastWritten = location.hash;
  }

  // schedule(true): the next write replaces the current entry even if the state changed (a timeline play's
  // later years: Back undoes the whole play, not one year at a time).
  let replaceNext = false;
  let undoSig = null; // the state under the last pushed entry
  function schedule(replace = false) {
    if (replace === true) replaceNext = true;
    clearTimeout(timer);
    timer = setTimeout(() => write(), DEBOUNCE_MS);
  }

  function setExtra(key, h, value) {
    try {
      h.set(value);
    } catch (err) {
      console.error(`hash key "${key}" set() failed`, err);
    }
  }

  function applyCurrent(initial = false) {
    const p = params(location.hash);
    applying = true;
    try {
      opts.apply(parseHash(location.hash), { initial });
      for (const [key, h] of extras) setExtra(key, h, p.get(key));
    } finally {
      applying = false;
    }
    entrySig = stateSig();
    lastWritten = location.hash;
    undoSig = null;
  }

  const onNav = () => {
    if (location.hash === lastWritten) return;
    linkHash = location.hash;
    clearTimeout(timer);
    applyCurrent(false);
  };
  window.addEventListener("popstate", onNav);
  window.addEventListener("hashchange", onNav);

  function register(key, h) {
    if (CORE_KEYS.has(key)) throw new Error(`hash key "${key}" is reserved`);
    if (!h || typeof h.get !== "function" || typeof h.set !== "function") throw new Error("hash.register needs {get, set}");
    extras.set(key, h);
    const v = params(location.hash).get(key);
    if (v != null) {
      queueMicrotask(() => {
        if (extras.get(key) !== h) return;
        applying = true;
        try {
          setExtra(key, h, v);
        } finally {
          applying = false;
        }
        entrySig = stateSig();
      });
    }
    return () => {
      if (extras.get(key) === h) extras.delete(key);
    };
  }

  return {
    schedule,
    /** Write on the next task (coalesces several changes made in one go, e.g. setMode(null) then setMode(x)). */
    soon() {
      clearTimeout(timer);
      timer = setTimeout(() => write(), 0);
    },
    applyCurrent,
    register,
    /** True while a link (load, Back / Forward, a pasted hash) is being applied: its set()s are not the reader's. */
    get applying() { return applying; },
    flush() {
      clearTimeout(timer);
      write(true);
    },
    /** The key's value in the link the page was opened or navigated with (string or null): what a set() is applying.
     *  Not the current hash, which may already hold the app's own debounced write (e.g. at= of the selection's flight). */
    value: (key) => params(linkHash).get(key),
  };
}

// --- modes -------------------------------------------------------------------------------------------------------

/**
 * Modes: named, mutually exclusive app states owned by extensions (e.g. "city" for the City view).
 *   registerMode(name, {enter(params), exit(), onEscape?()}) → unregister
 *   setMode(name | null, params = {})   exits the active mode (exit()), enters the new one (enter(params)),
 *                                       emits "mode" {name, prev, params} and schedules a URL update.
 *   Esc: the active mode's onEscape() runs first; unless it returns true, the mode is left (setMode(null)).
 */
export function createModes(app) {
  const modes = new Map();
  let current = null, params = null;
  function registerMode(name, def) {
    if (!name || !def || typeof def.enter !== "function") throw new Error("registerMode(name, {enter, exit})");
    modes.set(name, def);
    return () => {
      if (current === name) setMode(null);
      modes.delete(name);
    };
  }
  function setMode(name, p = {}) {
    if (name != null && !modes.has(name)) {
      console.warn(`unknown mode "${name}"`);
      return false;
    }
    const prev = current;
    if (prev) {
      try {
        modes.get(prev)?.exit?.();
      } catch (err) {
        console.error(`mode "${prev}" exit() failed`, err);
      }
    }
    current = name ?? null;
    params = name ? p || {} : null;
    if (current) {
      try {
        modes.get(current).enter(params);
      } catch (err) {
        console.error(`mode "${current}" enter() failed`, err);
      }
    }
    app.emit("mode", { name: current, prev, params });
    // Write the link now rather than after the debounce, so a copied URL already names the new mode.
    (app.hash?.soon || app.hash?.update)?.();
    app.requestDraw?.();
    return true;
  }
  /** Esc handling for main.js: true if the active mode handled the key. */
  function escape() {
    if (!current) return false;
    const def = modes.get(current);
    let keep = false;
    try {
      keep = def?.onEscape?.() === true;
    } catch (err) {
      console.error(`mode "${current}" onEscape() failed`, err);
    }
    if (!keep) setMode(null);
    return true;
  }
  return {
    registerMode,
    setMode,
    escape,
    get mode() { return current; },
    get modeParams() { return params; },
    hasMode: (name) => modes.has(name),
  };
}

// --- Esc: one shared layer stack ---------------------------------------------------------------------------------

/**
 * app.ui.esc: Esc closes the topmost open layer only, one per press (round 16 coherence #9). Every panel, card,
 * dialog, sheet and tool registers once:
 *   register({id, isOpen() → bool, close(), el?}) → {opened(), remove()}
 * The top is the open layer that opened last. A layer's opening is noticed by itself (opened()), by its element
 * (`el`: its hidden / open attribute, watched), or by the scan that runs after every click, key and mode / selection
 * change (scan()), so most layers need nothing more than register(). Layers open at load count in registration order.
 *   top() → the topmost open layer ({id, close}) or null;  escape() → true if it closed one;  list() → open ids, top last.
 * Modal dialogs that trap focus (the welcome card, the author card, the video and embed dialogs) handle Esc themselves.
 */
export function createEscStack() {
  const layers = [];
  let seq = 0;
  const openOf = (L) => {
    try { return !!L.isOpen(); } catch (err) { console.error(`esc layer "${L.id}" isOpen() failed`, err); return false; }
  };
  // Focus history: Esc that closes the layer holding focus hands it back to what had it before the layer opened
  // (the search box, a menu item, a chip) instead of dropping it to <body>.
  const recent = []; // (WeakRefs: a removed view's element, its listeners and whatever they hold are not kept alive here)
  const shown = (el) => !!el && el !== document.body && el.isConnected && el.getClientRects().length > 0;
  function scan() {
    for (const L of layers) {
      const o = openOf(L);
      if (o && !L.was) { L.at = ++seq; L.from = recent.map((r) => r.deref()).findLast((el) => el?.isConnected && !L.el?.contains(el)) || null; }
      // closed some other way than Esc while focus was inside its element (its ✕ from the keyboard: the province panel's
      // left focus on <body>): the same hand-back
      const ae = typeof document !== "undefined" ? document.activeElement : null;
      if (!o && L.was && L.had && !shown(ae) && shown(L.from)) L.from.focus({ preventScroll: true });
      L.had = o && !!L.el?.contains(ae);
      L.was = o;
    }
  }
  function register({ id = "", isOpen, close, el = null } = {}) {
    if (typeof isOpen !== "function" || typeof close !== "function") throw new Error("esc.register({id, isOpen, close, el?})");
    const L = { id: String(id), isOpen, close, el, at: 0, was: false };
    layers.push(L); // (isOpen() is first asked at the next scan: the owner may still be setting up)
    if (el && typeof MutationObserver === "function") new MutationObserver(scan).observe(el, { attributes: true, attributeFilter: ["hidden", "open"] });
    return {
      opened() { L.at = ++seq; L.was = true; },
      remove() { const k = layers.indexOf(L); if (k >= 0) layers.splice(k, 1); },
    };
  }
  function top() {
    scan();
    let best = null;
    for (const L of layers) if (L.was && (!best || L.at > best.at)) best = L;
    return best;
  }
  function escape() {
    const L = top();
    if (!L) return false;
    try { L.close(); } catch (err) { console.error(`esc layer "${L.id}" close() failed`, err); }
    L.was = openOf(L);
    if (typeof document !== "undefined" && !shown(document.activeElement) && shown(L.from)) L.from.focus({ preventScroll: true });
    return true;
  }
  if (typeof document !== "undefined") {
    // after the handler that opened something has run (and once more for cards that flip in a moment later)
    const later = () => { setTimeout(scan, 0); setTimeout(scan, 450); };
    for (const ev of ["click", "keyup", "focusin"]) document.addEventListener(ev, later, true);
    document.addEventListener("focusin", (e) => { recent.push(new WeakRef(e.target)); if (recent.length > 8) recent.shift(); }, true);
  }
  return { register, top, escape, scan, list: () => (scan(), layers.filter((L) => L.was).sort((a, b) => a.at - b.at).map((L) => L.id)) };
}

// --- UI hosts ----------------------------------------------------------------------------------------------------

/**
 * app.ui:
 *   dock(side = "left" | "right", {width = 380, label}) → HTMLElement
 *     A docked dashboard container below the top bar (a bottom sheet on phones). One per side: calling it again
 *     returns the same element (re-shown, with the new width). While a dock is visible the map's usable area
 *     shrinks: app.visibleArea(), app.flyTo() and app.fitBounds() frame inside what is left, and the city panel,
 *     lens dock and minimap move aside. The element is empty; fill it yourself (it scrolls vertically).
 *     When a dock opens or closes and nothing is flying the camera, main.js re-frames: from the home view it fits
 *     the whole land into the remaining area (and returns home when the last dock closes); otherwise it keeps the
 *     point at the centre of the usable area centred. Call app.fitBounds()/app.flyTo() right after dock() to
 *     frame your own view instead.
 *   undock(side)            hide and empty that dock
 *   dockWidth(side) → px    its current width (0 when hidden)
 *   addTopButton({id, icon, label, onClick, title, menu, section, opens}) → HTMLButtonElement (opens: the feature id
 *     it opens, as data-opens; each feature has one visible opener, tools/regress.py "one opener")
 *     The top bar has four buttons (phase J): the slots #btn-game, #btn-journeys, #btn-data (SLOTS below) and the ⋯
 *     menu. An id that names a slot claims it: the slot keeps its own icon and label, takes `onClick` and `title`, and
 *     a click made before the claim is replayed now (`menu` / `section` are ignored). Any other id becomes an item of
 *     the ⋯ menu (role=menuitem) at the end of its `section`: "share", "data", "map" (the default) or "app"
 *     (MENU_SECTIONS); `icon` is an icons.js id (or a short text / emoji). Calling it again with the same id replaces
 *     the item (or the slot's handler). Ids, click() and focus() keep working (focus() on a closed menu's item lands
 *     on the ⋯ button). aria-pressed on a menu item is shown as menuitemcheckbox / aria-checked.
 *   toast(msg)              a short message under the top bar
 *   sheet(el)               phones: make an extension's own floating panel a bottom sheet like the docks (three
 *                           heights, a drag handle; while it shows, the map's usable area ends above it and the year
 *                           bar hides, body.dock-open). Desktop: no change. Show / hide it with el.hidden.
 *   sheetOpen() → bool      phones: such a panel is showing
 *   esc                     the Esc layer stack (createEscStack above): register({id, isOpen, close, el?})
 */
export function createUi(app, { toast, onLayout, sheets = null, onSlotWait = null }) {
  const escStack = createEscStack();
  const docks = { left: null, right: null };
  const widths = { left: 0, right: 0 };
  const isPhone = () => matchMedia(PHONE_QUERY).matches;
  const extSheets = new Set(); // app.ui.sheet(el)
  const sheetOpen = () => isPhone() && [...extSheets].some((el) => !el.hidden && el.isConnected);
  let wasSheet = false;

  const open = { left: false, right: false };
  function layout() {
    let changed = false;
    for (const side of ["left", "right"]) {
      const el = docks[side];
      const isOpen = !!(el && !el.hidden);
      const wpx = isOpen && !isPhone() ? Math.round(el.getBoundingClientRect().width) : 0;
      // Phones report width 0 (docks are bottom sheets), so opening / closing counts as a change too.
      if (wpx !== widths[side] || isOpen !== open[side]) changed = true;
      widths[side] = wpx;
      open[side] = isOpen;
      document.body.style.setProperty(`--dock-${side}`, `${wpx}px`);
    }
    const sh = sheetOpen();
    if (sh !== wasSheet) changed = true;
    wasSheet = sh;
    document.body.classList.toggle("dock-open", !!(docks.left && !docks.left.hidden) || !!(docks.right && !docks.right.hidden) || sh);
    if (changed) onLayout?.();
  }
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => layout()) : null;

  function dock(side = "left", { width = 380, label = "" } = {}) {
    if (side !== "left" && side !== "right") throw new Error('dock side must be "left" or "right"');
    let el = docks[side];
    if (!el) {
      el = document.createElement("aside");
      el.className = `panel app-dock app-dock-${side}`;
      el.dataset.side = side;
      el.setAttribute("role", "region");
      document.body.appendChild(el);
      docks[side] = el;
      ro?.observe(el);
      sheets?.attach(el);
    }
    if (label) el.setAttribute("aria-label", label);
    el.style.setProperty("--dock-w", `${Math.max(200, Math.round(width))}px`);
    el.hidden = false;
    // Phones: a dock opened now (e.g. from the province sheet's Charts / Compare tabs) comes above the selection sheet;
    // a new selection puts the sheet back on top (main.js afterSelect).
    document.body.classList.add("dock-front");
    layout();
    return el;
  }

  function undock(side) {
    const el = docks[side];
    if (!el || el.hidden) return;
    el.hidden = true;
    el.innerHTML = "";
    layout();
  }

  // The three primary slots (index.html .tb-primary): their icon and label here, their handler from the extension that
  // claims them; a click before that is held (aria-busy) and replayed by the claim.
  const slots = new Map();
  for (const [id, [ic, label]] of Object.entries(SLOTS)) {
    const b = document.getElementById(id);
    if (!b) continue;
    const s = { b, label: tr(label), run: null, held: null };
    slots.set(id, s);
    b.innerHTML = `<span class="emoji" aria-hidden="true">${ic}</span><span class="lbl">${esc(s.label)}</span><span class="tb-badge" hidden></span>`;
    b.setAttribute("aria-label", b.dataset.name = s.label);
    b.addEventListener("click", (e) => {
      if (s.run) return s.run(e, b);
      s.held = e;
      b.setAttribute("aria-busy", "true");
      onSlotWait?.(id);
    });
  }
  function addTopButton({ id, icon: ic, label = "", onClick, title = "", section = "", opens = "" } = {}) {
    const slot = slots.get(id);
    if (slot) {
      slot.run = onClick || null;
      if (title) { slot.b.title = title; slot.b.setAttribute("aria-label", slot.b.dataset.name = title.toLowerCase().startsWith(slot.label.toLowerCase()) ? title : `${slot.label}: ${title}`); }
      if (slot.held && slot.run) { const e = slot.held; slot.held = null; slot.b.removeAttribute("aria-busy"); slot.run(e, slot.b); }
      return slot.b;
    }
    const list = document.getElementById("tb-menu-list");
    if (!list) return null;
    if (id) document.getElementById(id)?.remove();
    const b = document.createElement("button");
    if (id) b.id = id;
    b.type = "button";
    b.className = "btn btn-ext" + (label ? "" : " btn-icon");
    if (title) b.title = title;
    // The spoken name starts with the visible label (WCAG 2.5.3: voice control says what it sees), then the title.
    const name = label && title && !title.toLowerCase().startsWith(label.toLowerCase()) ? `${label}: ${title}` : title || label || id || "button";
    b.setAttribute("aria-label", name);
    const glyph = ic ? (hasIcon(ic) ? icon(ic, "•", { size: 15 }) : `<span class="emoji" aria-hidden="true">${esc(ic)}</span>`) : "";
    b.innerHTML = `${glyph}${label ? `<span class="lbl">${esc(label)}</span>` : ""}`;
    if (onClick) b.addEventListener("click", (e) => onClick(e, b));
    if (opens) b.dataset.opens = opens;
    // Menu items go at the end of their section (MENU_SECTIONS), in the order they were added.
    b.setAttribute("role", "menuitem");
    const sec = list.querySelector(`.tbm-g[data-section="${section || MENU_DEFAULT[id] || "map"}"]`) || list;
    sec.appendChild(b);
    topMenu?.adopt(b);
    return b;
  }
  const topMenu = wireTopMenu();
  if (topMenu) escStack.register({ id: "menu", el: document.getElementById("tb-menu-list"), isOpen: () => topMenu.isOpen, close: () => topMenu.close() });

  addEventListener("resize", layout);
  return {
    dock,
    undock,
    dockWidth: (side) => widths[side] || 0,
    isDockOpen: (side) => !!(docks[side] && !docks[side].hidden),
    addTopButton,
    slotClaimed: (id) => !!slots.get(id)?.run,
    toast,
    sheet(el) {
      if (!el || extSheets.has(el)) return;
      extSheets.add(el);
      sheets?.attach(el);
      // opened over a province sheet: above it, like a dock (the season calendar opened under it, out of sight)
      const front = () => { if (!el.hidden) document.body.classList.add("dock-front"); };
      if (typeof MutationObserver === "function") new MutationObserver(() => { front(); layout(); }).observe(el, { attributes: true, attributeFilter: ["hidden"] });
      layout();
    },
    sheetOpen,
    esc: escStack,
    _layout: layout,
  };
}

/**
 * The top bar's "⋯" menu button (index.html #btn-more / #tb-menu-list): a WAI-ARIA menu button.
 * Enter / Space / ↓ open it on the first item, ↑ on the last; ↑ ↓ Home End move; Esc closes it and returns focus
 * to the button; Tab or a click outside closes it. Picking an item closes the menu and focuses the button before the
 * item's own click handler runs, so a dialog it opens returns focus to the button.
 */
function wireTopMenu() {
  const btn = document.getElementById("btn-more"), list = document.getElementById("tb-menu-list");
  if (!btn || !list) return null;
  const wrap = btn.parentElement;
  // Phones: a second opener in the bottom row (index.html #btn-more-b); the menu then opens above it.
  const alt = document.getElementById("btn-more-b");
  let opener = btn;
  if (alt) alt.innerHTML = `<span aria-hidden="true">⋯</span>`;
  // The list lives on <body>: inside the top bar (z-index 10) a city panel or dock (z-index 12) would cover it.
  document.body.appendChild(list);
  btn.innerHTML = `<span aria-hidden="true">⋯</span>`;
  btn.title = tr("More: share, help, language, the author");
  btn.setAttribute("aria-label", btn.title);
  alt?.setAttribute("aria-label", btn.title);
  alt && (alt.title = btn.title);
  // Labelled sections (round 16 IA): a role=group per MENU_SECTIONS entry; the static items of index.html go to their
  // data-section. A section with no visible item hides (syncSections, on open).
  const statics = [...list.querySelectorAll("[data-section]")];
  for (const [id, label] of MENU_SECTIONS) {
    const g = document.createElement("div");
    g.className = "tbm-g";
    g.dataset.section = id;
    g.setAttribute("role", "group");
    g.setAttribute("aria-labelledby", `tbm-h-${id}`);
    g.innerHTML = `<div class="tbm-h" id="tbm-h-${id}" aria-hidden="true">${esc(tr(label))}</div>`;
    list.appendChild(g);
    for (const b of statics) if (b.dataset.section === id) g.appendChild(b);
  }
  const syncSections = () => list.querySelectorAll(".tbm-g").forEach((g) => { g.hidden = ![...g.querySelectorAll("[role^=menuitem]")].some((b) => !b.hidden && getComputedStyle(b).display !== "none"); });
  const items = () => [...list.querySelectorAll("[role^=menuitem]")].filter((b) => !b.hidden && b.getClientRects().length); // (phone-only items are display: none on desktop)
  const isOpen = () => !list.hidden;
  function position() {
    const r = opener.getBoundingClientRect();
    list.style.maxHeight = opener === alt ? `${Math.round(r.top - 14)}px` : ""; // (scrolls on a landscape phone)
    list.style.top = `${Math.round(opener === alt ? Math.max(8, r.top - 6 - list.offsetHeight) : r.bottom + 6)}px`;
    list.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - list.offsetWidth - 8, r.right - list.offsetWidth)))}px`;
  }
  function open(at = 0, from = btn) {
    opener = from;
    syncSections();
    list.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    alt?.setAttribute("aria-expanded", "true");
    position();
    const it = items();
    if (it.length && at != null) it[at < 0 ? it.length - 1 : 0].focus();
  }
  function close(focusBtn = true) {
    if (!isOpen()) return;
    list.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    alt?.setAttribute("aria-expanded", "false");
    if (focusBtn) opener.focus();
  }
  // A keyboard click (detail 0) opens on the first item; a mouse / touch click just opens.
  btn.addEventListener("click", (e) => (isOpen() ? close() : open(e.detail === 0 ? 0 : null)));
  btn.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(e.key === "ArrowUp" ? -1 : 0); }
  });
  alt?.addEventListener("click", (e) => (isOpen() ? close() : open(e.detail === 0 ? -1 : null, alt)));
  alt?.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(e.key === "ArrowUp" ? -1 : 0, alt); }
  });
  // Esc on an opener (a tap opens the menu without moving focus into it) closes it too.
  for (const b of [btn, alt]) b?.addEventListener("keydown", (e) => { if (e.key === "Escape" && isOpen()) { e.preventDefault(); e.stopPropagation(); close(); } });
  list.addEventListener("keydown", (e) => {
    const it = items(), k = it.indexOf(document.activeElement);
    const go = (i) => { e.preventDefault(); it[(i + it.length) % it.length]?.focus(); };
    if (e.key === "ArrowDown") go(k + 1);
    else if (e.key === "ArrowUp") go(k - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(-1);
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Tab") { e.preventDefault(); close(); }
  });
  list.addEventListener("click", (e) => { if (e.target.closest?.("[role^=menuitem]")) close(); }, true);
  document.addEventListener("pointerdown", (e) => { if (isOpen() && !wrap.contains(e.target) && !list.contains(e.target) && !alt?.contains(e.target)) close(false); }, true);
  addEventListener("resize", () => close(false));
  // aria-pressed is not allowed on a menuitem: show a pressed item as a checked menuitemcheckbox instead.
  const pressed = (b) => {
    const v = b.getAttribute("aria-pressed");
    if (v == null) return;
    b.removeAttribute("aria-pressed");
    b.setAttribute("role", "menuitemcheckbox");
    b.setAttribute("aria-checked", v === "true" ? "true" : "false");
  };
  if (typeof MutationObserver === "function") {
    new MutationObserver((ms) => ms.forEach((m) => m.target !== list && list.contains(m.target) && pressed(m.target)))
      .observe(list, { subtree: true, attributes: true, attributeFilter: ["aria-pressed"] });
  }
  // Code that focuses an item of the closed menu (a dialog returning focus) lands on the More button.
  function adopt(b) {
    b.tabIndex = -1;
    b.focus = (o) => (isOpen() ? HTMLElement.prototype.focus.call(b, o) : btn.focus(o));
    pressed(b);
  }
  list.querySelectorAll("[role^=menuitem]").forEach(adopt);
  return { adopt, open, close, get isOpen() { return isOpen(); } };
}

// The top bar's primary slots (phase J, docs/DATA_CONTRACTS.md "Top bar"): id → [emoji, English label].
export const SLOTS = { "btn-game": ["🎮", "Role-play"], "btn-journeys": ["🎬", "Journeys"], "btn-data": ["📊", "Data"] };
// The ⋯ menu's sections, in order (id → English label), and where an item without a `section` goes.
const MENU_SECTIONS = [["share", "Share"], ["data", "Data"], ["map", "On the map"], ["app", "Other"]];
const MENU_DEFAULT = { "btn-video": "share", "btn-data-m": "data", "btn-minimap": "app", "btn-coffee": "app" };

// --- map layer toggles -------------------------------------------------------------------------------------------

/**
 * app.ui.addMapToggle({id, label, icon, get() → bool, set(on), title?, default?, group?, tier?, …}) → remove function
 *   A switch for a map layer. Extensions register their own switches (internal ids); the reader sees ITEMS
 *   (app/mapitems.js): one switch per item that drives all its members, under "Show on the map" in the "Map" panel
 *   (ui/lenses.js), in four sections (Happening now, Places to see, Infrastructure, Display). A switch the table does
 *   not list is its own item (in Infrastructure, or Display for group "display") and declares `tier` (clean | lively |
 *   everything | analysis | display; else Everything, with a warning: tests/test_mapia.py). New kinds of things join an
 *   item through the entity catalog (mapitems.js DOMAIN_ITEMS), never as a new switch.
 *   `set(on)` is yours: flip your layer's state (its visible()/sig() then change and the static map re-renders; main
 *   also calls app.requestDraw()). The default state is the Lively preset (the tier decides; `default` only counts for
 *   Display settings and switches the presets skip).
 *   The URL hash key `layers` lists the items that are on (`#layers=roads,rail,military`; `layers=none` = all off),
 *   written only while some switch differs from its default; an old id (a member's, e.g. `relics`) turns its whole item
 *   on; only item ids are written. A toggle added after the page loaded is set from the current hash right away.
 *   `hash: false`: a preference, not a layer (the Effects switch): never in the hash. Members of a merged Display item
 *   (Lively effects) are preferences too.
 *   `preset: false`: the Clean / Lively / Everything presets leave it alone. Tiers analysis and display, KEEP
 *   (military) and action rows are never touched by a preset either.
 *   `options: [{value, label}]` makes it a radio row instead of a switch (a setting with more than two states, such as
 *   the palette): get() → the current value, set(value); never in the hash.
 *   `nature: "measured" | "modelled" | "illustrative"` (+ `natureNote`): what the layer shows (app/provenance.js);
 *   every layer declares it (tests/test_licence.py); an item shows the weakest of its members' badges.
 *   `action: true` makes it a button row that opens a panel: a click calls set(!get()); get() → whether its panel is
 *   open. Never in the hash, never counted, presets skip it.
 *   Tier "analysis" switches (mapitems.js THEMES_ON_MAP: commune density, the detailed grid, night lights …) are not
 *   listed with the layers: the Data themes pick them, one theme at a time.
 * app.ui.setMapToggle(id, on) → bool       switch one member from code (an item id: the whole item); false if unknown
 * app.ui.setMapItem(id, on) → bool         switch a whole item (a member id: its item)
 * app.ui.mapToggles() → [{id, label, on, item, tier}]   every registered switch (members), for code and tests
 * app.ui.mapItems() → [{id, label, on, tier, top, members}]   the items as the panel shows them (analysis ones too)
 * app.ui.mapPreset() → "clean" | "lively" | "everything" | null    the preset the switches match (PRESETS below)
 *
 * opts: {hash: {register, update, value}, onChange()}. The returned object also has sections() (what the panel
 * draws: [{id, label, items: [{id, label, icon, title, on, nature, members}]}]), flip(id), applyPreset(id), preset(),
 * items(), count() and onList(fn) (the list or a state changed: the panel re-renders).
 */
export const TOPS = ITEM_TOPS;
const LAYER_TIERS = ["clean", "lively", "everything"];
const rank = (tier) => (TIERS.includes(tier) ? TIERS.indexOf(tier) : TIERS.indexOf("everything"));
// Presets at the top of "Show on the map" (owner, 2026-11-30): derived from the items' tiers (clean ⊂ lively ⊂
// everything); `on` lists the member switches each turns on. Every other layer goes off, except KEEP (military).
// Lively is the default state (no layers= in the URL).
export const PRESETS = [["clean", "Clean"], ["lively", "Lively"], ["everything", "Everything"]].map(([id, label]) => ({ id, label,
  on: ITEMS.filter((it) => LAYER_TIERS.includes(it.tier) && rank(it.tier) <= rank(id) && !KEEP.includes(it.id)).flatMap((it) => it.members) }));
// Ids the map no longer has (owner, 2026-11-30, present-first: the earthquakes since 1900): dropped from a link.
const GONE = new Set(["nature-quakes"]);

export function createMapToggles({ hash, onChange }) {
  const toggles = new Map(); // id → {id, label, icon, title, group, get, set, def, item, tier, keep, hash, …}
  const listeners = new Set();
  const itemById = new Map(ITEMS.map((it) => [it.id, it]));
  const itemOfMember = new Map(ITEMS.flatMap((it) => it.members.map((m) => [m, it])));
  // The item ids the URL asked for (a Set), or null when the URL has no layers= key. Ids whose switches are not
  // registered yet (an extension still loading) stay in the hash until they arrive.
  let wanted = null;

  const isOn = (t) => {
    if (t.options) return false; // (a radio setting has a value, not on / off)
    if (t.action) { try { return !!t.get(); } catch { return false; } }
    try { return !!t.get(); } catch (err) { console.error(`map toggle "${t.id}" get() failed`, err); return false; }
  };
  const setOn = (t, on) => {
    if (t.options) {
      let cur = null;
      try { cur = t.get(); } catch { /* reported by isOn's twin */ }
      if (String(cur) !== String(on) && t.options.some((o) => String(o.value) === String(on))) {
        try { t.set(on); } catch (err) { console.error(`map toggle "${t.id}" set() failed`, err); }
      }
      return;
    }
    if (!t.action && isOn(t) === !!on) return;
    try { t.set(!!on); } catch (err) { console.error(`map toggle "${t.id}" set() failed`, err); }
  };
  const render = () => listeners.forEach((fn) => { try { fn(); } catch (err) { console.error("map toggles listener failed", err); } });
  const membersOf = (it) => it.members.map((m) => toggles.get(m)).filter(Boolean);
  const itemOn = (it) => membersOf(it).some(isOn);
  /** The registered items: the table's order, then switches the table does not list, in registration order. */
  const items = () => [...new Set([...toggles.values()].map((t) => t.item))]
    .sort((a, b) => (itemById.has(a.id) ? ITEMS.indexOf(a) : 1e6) - (itemById.has(b.id) ? ITEMS.indexOf(b) : 1e6));
  const itemOf = (id) => itemById.get(id) || itemOfMember.get(id) || toggles.get(id)?.item || null;
  const toItem = (id) => itemOf(id)?.id ?? id;
  const isLayer = (it) => it.tier !== "analysis" && it.tier !== "display" && it.tier !== "live";

  // URL: layers=a,b (the items that are on) while anything differs from its default; "none" = every layer off.
  const registered = (id) => [...toggles.values()].some((t) => t.item.id === id);
  const pending = () => (wanted ? [...wanted].filter((id) => id !== "none" && !registered(id)) : []);
  const hashed = () => [...toggles.values()].filter((t) => t.hash);
  const valueOf = (t) => { try { return t.get(); } catch { return null; } };
  function hashGet() {
    const list = hashed();
    const waiting = pending();
    if (!waiting.length && list.every((t) => isOn(t) === t.def)) return wanted && !list.length ? [...wanted].join(",") : null;
    const on = [...new Set(list.filter(isOn).map((t) => t.item.id)), ...waiting];
    return on.length ? on.join(",") : "none";
  }
  const parse = (v) => new Set(String(v).split(",").map((s) => s.trim()).filter((s) => s && !GONE.has(s)).map(toItem));
  function hashSet(v) {
    const set = v == null ? null : parse(v);
    wanted = set && set.size ? set : null; // an empty layers= is the defaults; only "none" turns every layer off
    for (const t of hashed()) setOn(t, wanted ? wanted.has(t.item.id) : t.def);
    render();
    onChange?.();
  }
  // After a change in the panel the URL follows the switches (plus ids still waiting for their toggle).
  const syncWanted = () => {
    if (wanted) wanted = new Set([...hashed().filter(isOn).map((t) => t.item.id), ...pending()]);
  };
  hash.register("layers", { get: hashGet, set: hashSet });

  const weakest = (ms) => (ms.some((x) => x.nature === "illustrative") ? "illustrative" : ms.some((x) => x.nature === "modelled") ? "modelled"
    : ms.some((x) => x.nature) ? "measured" : "");
  function row(it) {
    const ms = membersOf(it), first = ms[0];
    return { id: it.id, label: it.label ? tr(it.label) : first.label, icon: it.icon || first.icon, members: ms.map((x) => x.id),
      title: ms.length > 1 ? tr("Includes: {list}", { list: ms.map((x) => x.label).join(" · ") }) : first.title,
      on: itemOn(it), hash: first.hash, action: first.action, nature: weakest(ms), natureNote: ms.length === 1 || weakest([first]) === weakest(ms) ? first.natureNote : "",
      ...(first.options ? { options: first.options, value: valueOf(first) } : {}) };
  }
  function sections() {
    const all = items();
    return Object.keys(TOPS).map((top) => ({ id: top, top, topLabel: tr(TOPS[top]), label: tr(TOPS[top]), items: all.filter((it) => it.top === top).map(row) }))
      .filter((s) => s.items.length);
  }

  function add({ id, label, icon: ic = "", get, set, title = "", default: def, group = "", groupLabel = "", hash: inHash = true, preset: inPreset = true, options = null, action = false, nature = "", natureNote = "", tier = "" } = {}) {
    if (!id || typeof get !== "function" || typeof set !== "function") throw new Error("addMapToggle({id, label, icon, get, set})");
    const sid = String(id);
    const display = group === "display" || !!action || !!options;
    let it = itemOfMember.get(sid);
    if (!it) {
      const tr0 = ANALYSIS.includes(sid) ? "analysis" : display ? "display" : TIERS.includes(tier) ? tier : "everything";
      if (tr0 === "everything" && !tier && !ANALYSIS.includes(sid)) console.warn(`map toggle "${sid}" is in no item of app/mapitems.js and declares no tier`);
      it = { id: sid, top: tr0 === "analysis" ? "analysis" : tr0 === "display" ? "display" : "infra", tier: tr0, label: null, icon: null, members: [sid], solo: true,
        undeclared: tr0 === "everything" && !tier }; // (listed with tier "": tools/regress.py fails on it)
    }
    const t = { id: sid, label: label || sid, icon: ic, title, group: group ? String(group) : "", groupLabel: groupLabel ? String(groupLabel) : "",
      get, set, def: false, item: it, tier: it.tier,
      hash: inHash !== false && !options && !action && !(it.tier === "display" && it.members.length > 1), action: !!action, nature: String(nature || ""), natureNote: String(natureNote || ""),
      keep: inPreset === false || !!action || !LAYER_TIERS.includes(it.tier) || KEEP.includes(it.id),
      options: Array.isArray(options) && options.length ? options.map((o) => ({ value: String(o.value), label: String(o.label ?? o.value) })) : null };
    t.def = def === undefined ? isOn(t) : !!def;
    if (!t.keep) t.def = rank(t.tier) <= rank("lively"); // the default state is the Lively preset
    else if (t.tier === "analysis" || t.tier === "live") t.def = false; // (the live feeds start off: Lúc này turns them on)
    const again = toggles.has(t.id); // (re-registered for a new label: a feed now loading keeps the state it was given)
    toggles.set(t.id, t);
    if (wanted && t.hash) setOn(t, wanted.has(it.id));
    else if (!again && !wanted && t.hash && !t.options && isOn(t) !== t.def) setOn(t, t.def);
    onChange?.();
    render();
    return () => {
      if (toggles.get(t.id) !== t) return;
      toggles.delete(t.id);
      render();
      hash.update();
    };
  }

  const changed = () => { syncWanted(); render(); onChange?.(); hash.update(); };
  /** Switch a whole item (or, given a member id, its item), as the panel does. false if unknown. */
  function setItem(id, on) {
    const it = itemOf(String(id));
    const ms = it ? membersOf(it) : [];
    if (!ms.length) return false;
    for (const t of ms) setOn(t, t.options ? on : !!on);
    changed();
    return true;
  }
  /** Switch one member from code (e.g. an advisor's "show forts" button); an item id switches the whole item. */
  function setToggle(id, on) {
    const t = toggles.get(String(id));
    if (!t) return setItem(id, on);
    setOn(t, t.options ? on : !!on); // (a radio setting takes its value)
    changed();
    return true;
  }

  // A preset: every switch but the kept ones set by its tier at once, then one re-render and one (debounced) hash write.
  function applyPreset(id) {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return false;
    for (const t of toggles.values()) if (!t.keep) setOn(t, rank(t.tier) <= rank(p.id));
    changed();
    return true;
  }
  /** The preset the switches match now, or null ("Custom"). */
  const preset = () => PRESETS.find((p) => hashed().every((t) => t.keep || isOn(t) === rank(t.tier) <= rank(p.id)))?.id ?? null;

  return {
    add,
    set: setToggle,
    setItem,
    applyPreset,
    preset,
    /** The panel's click: a whole item (a member id: that member alone). */
    flip: (id) => {
      const s = String(id), it = itemById.has(s) || !toggles.has(s) ? itemOf(s) : null;
      if (it) return setItem(it.id, !itemOn(it));
      const t = toggles.get(s);
      return t ? setToggle(t.id, !isOn(t)) : false;
    },
    list: () => [...toggles.values()].map((t) => ({ id: t.id, label: t.label, on: isOn(t), nature: t.nature, item: t.item.id, tier: t.item.undeclared ? "" : t.tier, ...(t.options ? { value: valueOf(t) } : {}) })),
    items: () => items().map((it) => ({ ...row(it), tier: it.tier, top: it.top })),
    sections,
    /** How many map layer items (not settings, not data themes) are on, and how many there are. */
    count: () => { const l = items().filter(isLayer); return { on: l.filter(itemOn).length, total: l.length }; },
    onList: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    refresh: render,
  };
}
