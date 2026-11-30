// The one search box (top bar; "/" and Ctrl K / ⌘K focus it): places first (cities, provinces and the places and communes
// extensions add: prefix matches first, then word-prefix, then substring; ties by population), then the groups an
// extension supplies through setGroups (a group with a row named exactly as typed moves first, places included) (ext/guide: themes, layers, presets, history events, a typed year).
// Each group shows GROUP_MAX rows and a "more" row that opens the rest. WAI-ARIA combobox + listbox (option groups).
import { esc, kindOf, popShort, viOrder } from "../format.js";
import { icon } from "../ui/icon.js";
import { t } from "../i18n.js";
import { track } from "./telemetry.js";

/** "Hà Nội" → "ha noi": no diacritics, đ → d, words split on anything else (also matches URL names). */
export const norm = (s) => String(s || "").replace(/[đĐ]/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// The query as typed (lower case, diacritics kept): "Đà" should rank Đà Nẵng above Đắk Lắk. The tone mark of a final
// "oa", "oe" or "uy" sits on either vowel ("Hoà"/"Hòa", "Thuỷ"/"Thủy", "Quy" aside): both spellings put it on the first.
const TONE_LATE = /(^|[^q])(o)([ae])([\u0300\u0301\u0303\u0309\u0323])(?![\p{L}\p{M}])|(^|[^q])(u)(y)([\u0300\u0301\u0303\u0309\u0323])(?![\p{L}\p{M}])/gu;
export const exact = (s) => String(s || "").normalize("NFD").toLowerCase()
  .replace(TONE_LATE, (m, p1, o, a, t1, p2, u, y, t2) => (o ? p1 + o + t1 + a : p2 + u + t2 + y)).normalize("NFC").trim();
const MAX = 8;
const GROUP_MAX = 5, GROUP_ALL = 40; // rows per group, and when opened with its "more" row

/**
 * opts: {cities, states (list of {name, abbr, population?}), onPick({kind:'city'|'state', city?, index?}),
 *        onPicked(entry, marks)? (an extension's entry was picked), marks()? (main's marker counter)}
 */
export function initSearch(opts) {
  const input = document.getElementById("search-input");
  const box = document.getElementById("search-results");
  if (!input || !box) return { focus() {}, close() {}, get isOpen() { return false; } };
  // The full placeholder only fits the wide search box; narrower ones say just "Search".
  const narrow = matchMedia("(max-width: 1120px)");
  const setPlaceholder = () => (input.placeholder = t(narrow.matches ? "Search" : "Search places, themes, layers…"));
  setPlaceholder();
  narrow.addEventListener?.("change", setPlaceholder);

  const entries = [];
  for (const c of opts.cities || []) {
    entries.push({ kind: "city", city: c, name: c.name, n: norm(c.name), x: exact(c.name), full: norm(c.full), pop: c.population || 0,
      sub: String(c.full || "").replace("(former province)", t("(former province)")), label: c.name });
  }
  (opts.states || []).forEach((s, index) => {
    if (!s) return;
    entries.push({ kind: "state", index, name: s.name, n: norm(s.name), x: exact(s.name), full: norm(s.abbr), abbr: (s.abbr || "").toLowerCase(),
      pop: s.population || 0, sub: s.former && s.former.length > 1 ? `${kindOf(s)} · ${s.former.join(" + ")}` : kindOf(s), label: s.name });
  });

  // Extra entries from extensions: app.search.addEntries([{name, label?, sub, kind, icon?, emoji?, pop?, pick(), at?, line?, box?}])
  // → remove(). After pick() the place is marked on the map: at {x, y} (or [x, y]) a point, line [[x, y], …] a river,
  // box [x0, y0, x1, y1] its middle; without any, where pick() flies the camera. docs/DATA_CONTRACTS.md "Search".
  function addEntries(list) {
    const added = (list || []).filter((e) => e && e.name && typeof e.pick === "function").map((e) => ({
      ...e, n: norm(e.name), x: exact(e.name), full: norm(e.sub), pop: e.pop || 0, label: e.label || e.name, sub: e.sub || "" }));
    entries.push(...added);
    return () => added.forEach((e) => { const k = entries.indexOf(e); if (k >= 0) entries.splice(k, 1); });
  }

  let results = []; // the rows, in order: {e} a place, {x} another group's item, {more} a group's "more" row
  let sel = -1;
  let groupsFn = null; // raw → [{key, label, items: [{label, sub?, icon?, run()}]}]
  const moreGroups = []; // addGroups: more such functions (ext/timeseek: dishes, crafts, festivals by intent); an empty
  // box asks them too (raw ""), for their suggestions: rows with fill (a query to type) instead of run
  let opened = new Set(); // groups opened by their "more" row (until the text changes)
  let groups = []; // [{key, label, rows}] as rendered

  function score(e, q) {
    if (e.abbr && e.abbr === q) return 0;
    if (e.n.startsWith(q)) return e.n === q ? 0 : 1;
    if ((" " + e.n).includes(" " + q)) return 2;
    if ((" " + e.full).includes(" " + q)) return 3;
    if (e.n.includes(q)) return 4;
    if (e.full.includes(q)) return 5;
    // English spellings run the words together: "Hanoi", "Danang" for Hà Nội, Đà Nẵng
    if (!q.includes(" ") && (e.j ??= e.n.replace(/ /g, "")).startsWith(q)) return 6;
    return -1;
  }

  function query(raw) {
    const q = norm(raw), qx = exact(raw);
    if (!q) return [];
    const marked = qx !== q; // typed with diacritics (or capitals/punctuation): prefer names spelled that way
    const out = [];
    for (const e of entries) {
      const s = score(e, q);
      const miss = marked && !(e.x.startsWith(qx) || e.x.includes(" " + qx)) ? 1 : 0;
      if (s >= 0) out.push([s, miss, e]);
    }
    out.sort((a, b) => a[1] - b[1] || a[0] - b[0] || b[2].pop - a[2].pop || viOrder(a[2].name, b[2].name));
    return out.slice(0, MAX).map((x) => x[2]);
  }

  /** The grouped rows for the box's text: places, then the extension's groups, each cut to GROUP_MAX + "more". */
  function update(keepSel = false) {
    const raw = input.value;
    const q = norm(raw), places = query(raw);
    const all = [{ key: "places", label: t("Place names"), items: places.map((e) => ({ e })), exact: places.some((e) => e.n === q) }];
    for (const fn of [groupsFn, ...moreGroups]) {
      if (!fn || (!q && fn === groupsFn)) continue;
      try { for (const g of fn(raw) || []) all.push({ ...g, items: g.items.map((x) => ({ x })) }); } catch (err) { console.error("search groups failed", err); }
    }
    // a group with a row named exactly what was typed comes first ("lúa": the Rice theme before Phường Kỳ Lừa)
    all.sort((a, b) => !!b.exact - !!a.exact);
    groups = [];
    results = [];
    for (const g of all) {
      if (!g.items.length) continue;
      const n = opened.has(g.key) ? GROUP_ALL : GROUP_MAX;
      const rows = g.items.slice(0, n);
      if (g.items.length > n) rows.push({ more: g.key, n: Math.min(GROUP_ALL, g.items.length) - n });
      groups.push({ ...g, rows });
      results.push(...rows);
    }
    if (!keepSel) sel = results.length ? 0 : -1;
    else sel = Math.min(sel, results.length - 1);
    render();
  }

  function position() {
    const r = input.getBoundingClientRect();
    const width = Math.min(Math.max(r.width, 320), window.innerWidth - 16);
    box.style.top = r.bottom + 6 + "px";
    box.style.left = Math.max(8, Math.min(window.innerWidth - width - 8, r.left)) + "px";
    box.style.width = width + "px";
    // the on-screen keyboard shrinks only the visual viewport (iOS, Chrome Android): the list ends above it, or its last
    // rows sat under the keyboard where no scrolling could reach them (a landscape phone: ~120 px of a 270 px list)
    const vv = window.visualViewport, bottom = vv ? vv.offsetTop + vv.height : innerHeight;
    box.style.maxHeight = Math.max(96, Math.min(420, innerHeight * 0.7, bottom - r.bottom - 14)) + "px";
  }

  function render() {
    if (!results.length) {
      box.innerHTML = input.value.trim() ? `<div class="sr-empty">${esc(t("Nothing matches “{q}”", { q: input.value.trim() }))}</div>` : "";
      box.hidden = !input.value.trim();
      input.setAttribute("aria-expanded", String(!box.hidden));
      input.removeAttribute("aria-activedescendant");
      if (!box.hidden) position();
      return;
    }
    let i = 0;
    const row = (r) => {
      const k = i++, on = k === sel, a = `role="option" id="sr-${k}" aria-selected="${on}" data-i="${k}"`;
      if (r.more) return `<div class="sr-item sr-more${on ? " sel" : ""}" ${a}><span class="sr-ic" aria-hidden="true">⋯</span><span class="sr-main"><span>${esc(t("{n} more", { n: r.n }))}</span></span></div>`;
      if (r.x) return `<div class="sr-item${on ? " sel" : ""}" ${a}><span class="sr-ic sr-emo" aria-hidden="true">${esc(r.x.icon || "•")}</span>
        <span class="sr-main"><b>${esc(r.x.label)}</b>${r.x.sub ? `<span class="sr-sub">${esc(r.x.sub)}</span>` : ""}</span></div>`;
      const e = r.e;
      return `<div class="sr-item${on ? " sel" : ""}" ${a}>
        <span class="sr-ic">${e.icon ? icon(e.icon, e.emoji || "", { size: 16 }) : e.kind === "state" ? icon("terrain", "🗺️", { size: 16 }) : icon("pop", "🏙️", { size: 16 })}</span>
        <span class="sr-main"><b>${esc(e.label)}</b><span class="sr-sub">${esc(e.sub)}</span></span>
        <span class="sr-pop">${e.pop ? popShort(e.pop) : ""}</span></div>`;
    };
    box.innerHTML = groups.map((g) => `<div role="group" aria-labelledby="sr-g-${esc(g.key)}"><div class="sr-gh" id="sr-g-${esc(g.key)}" role="presentation">${esc(g.label)}</div>${g.rows.map(row).join("")}</div>`).join("");
    box.hidden = false;
    input.setAttribute("aria-expanded", "true");
    if (sel >= 0) input.setAttribute("aria-activedescendant", `sr-${sel}`);
    else input.removeAttribute("aria-activedescendant");
    position();
  }

  function choose(i) {
    const r = results[i];
    if (!r) return;
    if (r.more) { // open the group in place; the selection moves to its first new row
      opened.add(r.more);
      update(true);
      box.querySelector(".sel")?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (r.x?.fill) { // a suggestion: its query goes into the box ("ăn gì ở Huế"), the results follow
      input.value = r.x.fill;
      opened = new Set();
      update();
      return;
    }
    if (r.x) {
      track("search_used", { kind: "other" });
      close();
      input.value = "";
      input.blur();
      document.getElementById("map")?.focus?.({ preventScroll: true });
      try { r.x.run(); } catch (err) { console.error("search: action failed", err); }
      return;
    }
    const e = r.e;
    track("search_used", { kind: e.kind }); // the kind of result only, never the query
    close();
    input.value = "";
    input.blur();
    if (e.pick) {
      const marks = opts.marks?.();
      e.pick();
      opts.onPicked?.(e, marks); // main marks the place on the map (entry.at / entry.line / entry.box, see addEntries)
      document.getElementById("map")?.focus?.({ preventScroll: true });
      return;
    }
    opts.onPick(e.kind === "city" ? { kind: "city", city: e.city } : { kind: "state", index: e.index });
  }

  function close() {
    box.hidden = true;
    results = [];
    sel = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }

  input.addEventListener("input", () => {
    opened = new Set();
    update();
  });
  input.addEventListener("focus", () => {
    if (input.value.trim() || moreGroups.length) update();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!results.length) return;
      sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
      render();
      box.querySelector(".sel")?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (results.length) choose(Math.max(0, sel));
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (!box.hidden && input.value) { input.value = ""; close(); }
      else { close(); input.blur(); }
    }
  });
  input.addEventListener("blur", () => setTimeout(() => {
    if (document.activeElement !== input) close();
  }, 150));
  box.addEventListener("pointerdown", (e) => e.preventDefault()); // keep focus in the input
  box.addEventListener("click", (e) => {
    const it = e.target.closest(".sr-item");
    if (it) choose(+it.dataset.i);
  });
  box.addEventListener("pointermove", (e) => {
    const it = e.target.closest(".sr-item");
    if (it && +it.dataset.i !== sel) {
      sel = +it.dataset.i;
      box.querySelectorAll(".sr-item").forEach((x, i) => {
        x.classList.toggle("sel", i === sel);
        x.setAttribute("aria-selected", String(i === sel));
      });
    }
  });
  window.addEventListener("resize", () => !box.hidden && position());
  window.visualViewport?.addEventListener("resize", () => !box.hidden && position());

  return {
    focus() {
      input.focus();
      input.select();
    },
    close() {
      close();
      input.blur();
    },
    query,
    addEntries,
    /** fn(raw) → [{key, label, items: [{label, sub?, icon?, run()}]}]: the groups shown after the places. */
    setGroups(fn) { groupsFn = fn; },
    /** More group functions, asked after setGroups' (also with "" for an empty box's suggestions). */
    addGroups(fn) { moreGroups.push(fn); if (document.activeElement === input) update(); },
    /** Ask the groups again (one whose data just arrived), while the box is in use. */
    refresh() { if (document.activeElement === input) update(true); },
    get isOpen() { return document.activeElement === input || !box.hidden; },
  };
}
