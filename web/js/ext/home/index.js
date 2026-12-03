// "Hôm nay ở quê bạn" (P1, home: the welcome card). For the reader's home province: today's lunar date and the days to
// the next rằm / mùng 1, the live weather there (stale → says so, never a guess), what is in season (rice stage, flowers
// and fruit, landscapes), a festival or market day today, and one sourced fact (ext/npc lines.js); "Xem trên bản đồ"
// flies there (the province panel), "Xem trong Nhập vai" opens the role-play (app.game.open({city}): the player stays
// where they are, a trip there is suggested; no teleport).
//   * First visit: a section inside the welcome card (app/welcome.js calls app.homeToday.mount); it asks for the province
//     once (a select, skippable).
//   * Later plain visits: the same, compact, as the one card on the map (slot bl, where "3 things to try" sits; ext/guide
//     stays away while app.homeToday.today). ✕ hides it until tomorrow (Vietnam date). Never in embed mode, on a link with a
//     view (a hash) or under navigator.webdriver (QA shows it with app.homeToday.show()).
// Storage (on this device only): localStorage "vnciv-home" = {p: states abbr, asked: 1, hid: "YYYY-MM-DD"}. The
// role-play character's home province (localStorage "vnciv-save") counts when none is set here. The card itself
// (card.js, today.js) loads on first need: most visits show none.
import { vnParts, isoDate } from "../../core/clock.js";

const KEY = "vnciv-home";
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "null") || {}; } catch { return {}; } };
// (core/gamestate.js KEY, or its v1 key before the game first migrates it; not imported: this file loads with the page)
const gameHome = () => { try { return ["vnciv-save", "vnciv-game"].map((k) => JSON.parse(localStorage.getItem(k) || "null")?.char?.home).find(Boolean) || null; } catch { return null; } };

export function install(app) {
  const mem = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { /* storage blocked: this visit only */ } };
  const home = () => mem.p || gameHome();
  const todayIso = () => isoDate(vnParts(Date.now()));
  let ui = null;
  /** Fill host with the section: the ask, or today in the home province. opts {compact, onClose (✕; compact only), done
   *  (before flying / opening the role-play: the welcome card closes)}. */
  const mount = (host, opts) => (ui ||= import("./card.js").then((m) => m.createCard(app, { mem, save, home }))).then((c) => c.mount(host, opts));

  // --- the compact card of later visits ---------------------------------------------------------------------------
  let card = null;
  const hideCard = () => { if (!card) return; const had = card.contains(document.activeElement); card.remove(); card = null; app.layout?.schedule?.(); if (had) document.getElementById("map")?.focus({ preventScroll: true }); };
  function show() {
    if (card) return;
    card = document.createElement("section");
    card.className = "panel hm-card";
    card.setAttribute("aria-labelledby", "hm-title-c");
    const map = document.getElementById("map"); // right after the map canvas: the next Tab from the map
    card.hidden = true; // (until its content is in)
    if (map) map.after(card); else document.body.appendChild(card);
    const el = card;
    mount(el, { compact: true, onClose: () => { mem.hid = todayIso(); save(); hideCard(); }, done: hideCard }).then(() => { el.hidden = false; }, (err) => { console.warn("home: card", err); hideCard(); });
  }
  let seenWelcome = false;
  try { seenWelcome = !!localStorage.getItem("vnciv-welcome"); } catch { /* blocked: the welcome card never shows either */ }
  const plain = !location.hash.replace(/^#/, "");
  // (an embed reads an empty in-memory storage, app/embed.js: never "seen the welcome card", so never a card there;
  // importing embed.js here would reorder the production chunks before i18n.js, tests/test_embed.py)
  const auto = !navigator.webdriver && plain && seenWelcome && (home() ? mem.hid !== todayIso() : !mem.asked);
  if (auto) show();
  app.ui.esc?.register({ id: "home-today", isOpen: () => !!card, close: () => hideCard() });
  app.layout?.add({ id: "home-today", el: () => card, slot: "bl", order: 1, minW: 240, minH: 100, kind: "ambient", priority: 2 });
  app.homeToday = { mount, show, hide: hideCard, today: auto, get province() { return home(); } };
}
