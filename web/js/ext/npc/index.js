// NPC guides (phase F, depth): one fictional guide per province whose sentences are templates filled from the map's
// data (lines.js), each with its source. No AI. The guide is the province panel's "💬 Hỏi hướng dẫn viên" tab
// (ui/statePanel.js addStateTab): it tells the story around the panel's figures (ranks, places, seasons, history)
// rather than repeating them. The speech-bubble badge at each province's centre on the map at close zoom opens that
// province's panel on this tab.
//
// Extension point for a later "Hỏi thêm (AI) / Ask more (AI)" button (NOT implemented here, no AI calls):
//   app.npc.addAction({id, label, title?, onClick({province, idx, lines, append(line)})}) → remove()
// adds a button after the question buttons; `lines` is everything said so far (text + source), `append({text, src})`
// adds a reply to the conversation.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { addStateTab, showStateTab } from "../../ui/statePanel.js";
import { TOPICS, guideOf, intro, answer, centreOf, personLines, PERSON } from "./lines.js";

const FILES = ["relics", "geo", "seasons", "living", "disasters", "history"];

export function install(app) {
  const w = app.w, grid = w.grid;
  let D = null, loading = null, cur = -1, said = [], box = null, told = null; // told: a tiny person's words waiting for the pane
  const actions = [];

  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  function data() {
    loading ||= Promise.all(FILES.map((f) => app.loadData(f).catch(() => null))).then((got) => {
      if (got.includes(null) && !navigator.onLine) addEventListener("online", () => { loading = null; }, { once: true }); // the next ask fetches again
      D = { states: app.data.states, raw: w.raw, grid, sources: app.data.sources };
      FILES.forEach((f, k) => { D[f] = got[k]; });
      return D;
    });
    if (D) D.chapters = app.story?.chapters || []; // the stories may finish building after us
    return loading;
  }

  // a source link only for an http(s) URL (as the timeline's cite links): a data string never becomes a javascript: link
  const lineHtml = (l) => `<li class="npc-line">${esc(l.text)}${l.src ? ` <span class="npc-src">— ${/^https?:\/\//.test(l.src.url || "")
    ? `<a href="${esc(l.src.url)}" target="_blank" rel="noopener">${esc(l.src.label)}</a>` : esc(l.src.label)}</span>` : ""}${
    l.story ? ` <button type="button" class="npc-story" data-story="${esc(l.story)}">${esc(t("Open the story"))} ›</button>` : ""}</li>`;
  function say(lines, q) {
    const log = box?.querySelector(".npc-list");
    if (!log) return;
    if (q) log.insertAdjacentHTML("beforeend", `<li class="npc-q">${esc(q)}</li>`);
    log.insertAdjacentHTML("beforeend", lines.map(lineHtml).join(""));
    said.push(...lines);
    log.lastElementChild?.scrollIntoView?.({ block: "nearest" });
  }

  // the tab's content: the guide, the conversation, the question buttons
  async function pane(el, idx) {
    box = el;
    escLayer?.opened();
    el.classList.add("npc-pane");
    el.setAttribute("aria-busy", "true");
    await data();
    if (box !== el || !el.isConnected) return;
    el.removeAttribute("aria-busy");
    D.chapters = app.story?.chapters || [];
    if (!D.states?.[idx]) return;
    cur = idx; said = [];
    const g = guideOf(D, idx);
    el.innerHTML = `<div class="npc-head"><span class="npc-ava" aria-hidden="true">🧑‍🏫</span>
        <div><h3 class="npc-title">${esc(g.title)}</h3><p class="npc-note">${esc(t("A fictional guide: every answer is built from this map's data, with its source. No AI."))}</p></div></div>
      <div class="npc-log" role="log" aria-live="polite"><ul class="npc-list"></ul></div>
      <div class="npc-qs" role="group" aria-label="${esc(t("Questions"))}">${TOPICS.map((tp) => `<button type="button" class="npc-ask" data-topic="${tp.id}">${esc(t(tp.q))}</button>`).join("")}
        ${actions.map((a) => `<button type="button" class="npc-ask npc-act" data-act="${esc(a.id)}"${a.title ? ` title="${esc(a.title)}"` : ""}>${esc(a.label)}</button>`).join("")}</div>`;
    el.onclick = onClick;
    say(intro(D, idx));
    if (told?.idx === idx) { // a tapped tiny person (ext/people) speaks after the greeting
      const now = new Date();
      say(personLines(D, idx, told.who, now.getMonth() + 1, now.getFullYear()), `${t(PERSON[told.who.kind] || PERSON.farmer)} (${t("illustrative")})`);
    }
    told = null;
    el.querySelector(".npc-ask")?.focus({ preventScroll: true });
  }
  // Esc on the guide tab goes back to the figures (one layer); the next Esc closes the panel (app.ui.esc)
  const showing = () => !!box?.isConnected && !box.hidden && !app.panels.element?.hidden;
  const escLayer = app.ui.esc?.register({ id: "npc", isOpen: showing, close: () => close() });
  addStateTab({ id: "ask", order: 40, icon: "💬", label: t("Ask the guide"), title: t("A fictional local guide tells the story behind the figures"), pane });
  /** Open province idx's panel on the guide tab. */
  function open(idx) {
    const st = app.data.states?.[idx];
    if (!st) return false;
    if (app.state.selectedState !== idx || !app.panels.element || app.panels.element.hidden) app.selectState(st.abbr);
    return showStateTab("ask");
  }
  /** Back to the panel's figures (false when the guide is not showing). */
  function close() {
    if (!showing()) return false;
    cur = -1;
    return showStateTab("data");
  }
  function onClick(e) {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.topic) {
      const tp = TOPICS.find((x) => x.id === b.dataset.topic), now = new Date();
      say(answer(D, cur, tp.id, now.getMonth() + 1, now.getFullYear()), t(tp.q));
    } else if (b.dataset.story) {
      app.story?.open?.({ kind: "chapter", ch: b.dataset.story, i: 0 });
    } else if (b.dataset.act) {
      const a = actions.find((x) => x.id === b.dataset.act);
      a?.onClick({ province: D.states[cur], idx: cur, lines: [...said], append: (l) => say([l]) });
    }
  }

  // --- the map: a speech-bubble badge per province at close zoom (a switch, off by default: the panel's tab is the way in)
  let badges = false;
  app.ui.addMapToggle?.({ id: "npc", group: "living", icon: "💬", default: false, nature: "illustrative", natureNote: "A way to ask a province guide, not data", label: t("Guide badges"),
    title: t("A 💬 at each province's centre at close zoom: click it to ask that province's guide"), get: () => badges, set: (on) => { badges = !!on; app.requestDraw(); } });
  let spots = null; // [{idx, x, y, name}]
  const spotsOf = () => (spots ||= (app.data.states || []).map((s, idx) => {
    const c = centreOf({ raw: w.raw, grid }, idx);
    return c && { idx, x: c[0], y: c[1], name: s.name };
  }).filter(Boolean));
  const BADGE = 12, MIN_RPX = 12; // css px radius; drawn from this hex radius in px
  // The badges are drawn above the day–night shade (an app.motion item at z 95: the shade is z 90, the city banners
  // come after 100), so they stay bright at night (round 16: as a static layer they sat under the shade and dimmed).
  // Never active: drawn with whatever frame the map draws. The static layer below only answers hit / tooltip / click.
  app.motion?.register?.({
    id: "npc-badges", z: 95, ambient: false, active: () => false,
    draw(ctx, cam, _a, f) {
      if (!badges || grid.R * cam.scale < MIN_RPX) return;
      ctx.save();
      ctx.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
      ctx.font = "15px system-ui, 'Apple Color Emoji', 'Segoe UI Emoji', sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      for (const s of spotsOf()) {
        const [x, y] = cam.toScreen(s.x, s.y);
        if (x < -20 || y < -20 || x > cam.w + 20 || y > cam.h + 20) continue;
        ctx.beginPath(); ctx.arc(x, y, BADGE, 0, 7);
        ctx.fillStyle = "#ecd08e"; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = "#101923"; ctx.stroke();
        ctx.fillStyle = "#101923";
        ctx.fillText("💬", x, y + 1);
      }
      ctx.restore();
    },
  });
  app.registerStaticLayer({
    id: "npc-guides", z: 66, minRpx: MIN_RPX, snapshot: false, visible: () => badges,
    draw() {}, // (the badges: the motion item above)
    hit(x, y, Rpx) {
      const r = (BADGE * grid.R) / Rpx; // css px → map units
      return spotsOf().find((s) => Math.hypot(s.x - x, s.y - y) <= r) || null;
    },
    tooltip: (s) => ({ text: t("Guide of {province}: click to talk", { province: s.name }) }),
    click: (s) => { open(s.idx); return true; },
  });

  app.npc = {
    open,
    /** A tiny person on the map was tapped (ext/people): open province idx's guide, which passes on what they say. */
    tell(idx, who) { told = { idx, who }; if (!open(idx)) told = null; return !!told; },
    close,
    get province() { return cur; },
    addAction(a) { actions.push(a); return () => { const k = actions.indexOf(a); if (k >= 0) actions.splice(k, 1); }; },
  };
}

const CSS = `
.npc-pane { font-size: 13px; color: var(--ink); }
.npc-head { display: flex; gap: 10px; align-items: flex-start; padding: 4px 0 8px; border-bottom: 1px solid var(--line); }
.npc-ava { font-size: 28px; line-height: 1; }
.npc-head > div { flex: 1; min-width: 0; }
.npc-head .npc-title { margin: 0; font: 600 15px var(--serif); color: var(--gold-bright); }
.npc-note { margin: 2px 0 0; color: var(--ink-dim); font-size: 11px; }
.npc-log { padding: 8px 0; }
.npc-list { list-style: none; margin: 0; padding: 0; }
.npc-line { margin: 0 0 7px; line-height: 1.45; }
.npc-q { margin: 10px 0 6px; text-align: right; color: var(--gold-bright); font-weight: 600; }
.npc-src { color: var(--ink-dim); font-size: 11px; }
.npc-src a { color: var(--ink-dim); }
.npc-story { background: none; border: 1px solid var(--line); border-radius: 4px; color: var(--gold-bright); cursor: pointer; font: inherit; font-size: 12px; padding: 2px 8px; margin-left: 4px; }
.npc-qs { display: flex; flex-wrap: wrap; gap: 5px; padding: 8px 0 6px; border-top: 1px solid var(--line); }
.npc-ask { background: rgba(201,164,92,.10); border: 1px solid var(--line); border-radius: 14px; color: var(--gold-bright); cursor: pointer; min-height: 30px; padding: 0 11px; font: inherit; font-size: 12.5px; }
.npc-ask:hover, .npc-ask:focus-visible, .npc-story:focus-visible { background: rgba(201,164,92,.25); }`;
