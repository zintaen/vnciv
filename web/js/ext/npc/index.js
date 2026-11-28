// NPC guides (phase F, depth): one fictional guide per province whose sentences are templates filled from the map's
// data (lines.js), each with its source. No AI. Entries: a "Talk to the guide" button in the province panel, and a
// speech-bubble badge at each province's centre on the map at close zoom (click it). Esc closes and focus returns to
// where it came from.
//
// Extension point for a later "Hỏi thêm (AI) / Ask more (AI)" button (NOT implemented here, no AI calls):
//   app.npc.addAction({id, label, title?, onClick({province, idx, lines, append(line)})}) → remove()
// adds a button after the question buttons; `lines` is everything said so far (text + source), `append({text, src})`
// adds a reply to the conversation.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { stateIndex } from "../../world.js";
import { TOPICS, guideOf, intro, answer, centreOf } from "./lines.js";

const FILES = ["relics", "geo", "seasons", "living", "disasters", "history"];

export function install(app) {
  const w = app.w, grid = w.grid;
  let D = null, loading = null, cur = -1, opener = null, said = [];
  const actions = [];

  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  const dlg = document.createElement("div");
  dlg.className = "panel npc-dlg";
  dlg.hidden = true;
  dlg.setAttribute("role", "dialog");
  dlg.setAttribute("aria-labelledby", "npc-title");
  dlg.setAttribute("aria-describedby", "npc-note");
  document.body.appendChild(dlg);

  function data() {
    loading ||= Promise.all(FILES.map((f) => app.loadData(f).catch(() => null))).then((got) => {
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
    const log = dlg.querySelector(".npc-list");
    if (q) log.insertAdjacentHTML("beforeend", `<li class="npc-q">${esc(q)}</li>`);
    log.insertAdjacentHTML("beforeend", lines.map(lineHtml).join(""));
    said.push(...lines);
    log.lastElementChild?.scrollIntoView?.({ block: "nearest" });
  }

  async function open(idx, from) {
    if (!(idx >= 0)) return;
    opener = from || document.activeElement;
    await data();
    D.chapters = app.story?.chapters || [];
    const st = D.states?.[idx];
    if (!st) return;
    cur = idx; said = [];
    const g = guideOf(D, idx);
    dlg.innerHTML = `<div class="npc-head"><span class="npc-ava" aria-hidden="true">🧑‍🏫</span>
        <div><h2 id="npc-title">${esc(g.title)}</h2><p id="npc-note" class="npc-note">${esc(t("A fictional guide: every answer is built from this map's data, with its source. No AI."))}</p></div>
        <button type="button" class="icon-btn npc-x" aria-label="${esc(t("Close"))}" title="${esc(t("Close (Esc)"))}">✕</button></div>
      <div class="npc-log" role="log" aria-live="polite"><ul class="npc-list"></ul></div>
      <div class="npc-qs" role="group" aria-label="${esc(t("Questions"))}">${TOPICS.map((tp) => `<button type="button" class="npc-ask" data-topic="${tp.id}">${esc(t(tp.q))}</button>`).join("")}
        ${actions.map((a) => `<button type="button" class="npc-ask npc-act" data-act="${esc(a.id)}"${a.title ? ` title="${esc(a.title)}"` : ""}>${esc(a.label)}</button>`).join("")}</div>`;
    dlg.hidden = false;
    say(intro(D, idx));
    dlg.querySelector(".npc-ask")?.focus({ preventScroll: true });
  }
  function close() {
    if (dlg.hidden) return false;
    const had = dlg.contains(document.activeElement);
    dlg.hidden = true;
    cur = -1;
    if (had && opener?.isConnected && opener.getClientRects().length) opener.focus({ preventScroll: true });
    return true;
  }
  dlg.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.classList.contains("npc-x")) return void close();
    if (b.dataset.topic) {
      const tp = TOPICS.find((x) => x.id === b.dataset.topic), now = new Date();
      say(answer(D, cur, tp.id, now.getMonth() + 1, now.getFullYear()), t(tp.q));
    } else if (b.dataset.story) {
      close();
      app.story?.open?.({ kind: "chapter", ch: b.dataset.story, i: 0 });
    } else if (b.dataset.act) {
      const a = actions.find((x) => x.id === b.dataset.act);
      a?.onClick({ province: D.states[cur], idx: cur, lines: [...said], append: (l) => say([l]) });
    }
  });
  dlg.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
  app.on("escape", () => close());

  // --- the province panel: a button under the name ------------------------------------------------------------------
  const origState = app.panels.state;
  app.panels.state = (idx, ctx) => {
    origState(idx, ctx);
    addButton(idx);
  };
  // a #state= link opened the panel before this extension installed
  const pel = app.panels.element;
  const ref = new URLSearchParams(location.hash.slice(1)).get("state");
  if (pel && !pel.hidden && pel.dataset.kind === "state" && ref) addButton(stateIndex(w, ref));
  function addButton(idx) {
    if (!(idx >= 0)) return;
    const head = app.panels.element?.querySelector(".cp-head");
    if (!head || head.querySelector(".npc-open")) return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "npc-open";
    b.innerHTML = `<span aria-hidden="true">💬</span> ${esc(t("Talk to the guide"))}`;
    b.onclick = () => open(idx, b);
    head.appendChild(b);
  }

  // --- the map: a speech-bubble badge per province at close zoom ---------------------------------------------------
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
      if (grid.R * cam.scale < MIN_RPX) return;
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
    id: "npc-guides", z: 66, minRpx: MIN_RPX, snapshot: false,
    draw() {}, // (the badges: the motion item above)
    hit(x, y, Rpx) {
      const r = (BADGE * grid.R) / Rpx; // css px → map units
      return spotsOf().find((s) => Math.hypot(s.x - x, s.y - y) <= r) || null;
    },
    tooltip: (s) => ({ text: t("Guide of {province}: click to talk", { province: s.name }) }),
    click: (s) => { open(s.idx, document.getElementById("map")); return true; },
  });

  app.npc = {
    open: (idx) => open(idx),
    close,
    get province() { return cur; },
    addAction(a) { actions.push(a); return () => { const k = actions.indexOf(a); if (k >= 0) actions.splice(k, 1); }; },
  };
}

const CSS = `
.npc-open { display: inline-flex; align-items: center; gap: 6px; margin-top: 8px; background: rgba(201,164,92,.12); border: 1px solid var(--line); border-radius: 4px; color: var(--gold-bright); cursor: pointer; min-height: 30px; padding: 0 10px; font: inherit; font-size: 12.5px; }
.npc-open:hover, .npc-open:focus-visible { background: rgba(201,164,92,.25); }
.npc-dlg { position: fixed; right: calc(12px + 370px + 12px); top: calc(var(--topbar-h, 40px) + 12px); z-index: 25; width: min(380px, calc(100vw - 24px)); max-height: calc(100vh - var(--topbar-h, 40px) - 40px); display: flex; flex-direction: column; color: var(--ink); font-size: 13px; box-sizing: border-box; }
.npc-dlg[hidden] { display: none; }
.npc-head { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px 8px; border-bottom: 1px solid var(--line); }
.npc-ava { font-size: 28px; line-height: 1; }
.npc-head > div { flex: 1; min-width: 0; }
.npc-head h2 { margin: 0; font: 600 15px var(--serif); color: var(--gold-bright); }
.npc-note { margin: 2px 0 0; color: var(--ink-dim); font-size: 11px; }
.npc-log { padding: 8px 12px; overflow-y: auto; flex: 1; min-height: 60px; }
.npc-list { list-style: none; margin: 0; padding: 0; }
.npc-line { margin: 0 0 7px; line-height: 1.45; }
.npc-q { margin: 10px 0 6px; text-align: right; color: var(--gold-bright); font-weight: 600; }
.npc-src { color: var(--ink-dim); font-size: 11px; }
.npc-src a { color: var(--ink-dim); }
.npc-story { background: none; border: 1px solid var(--line); border-radius: 4px; color: var(--gold-bright); cursor: pointer; font: inherit; font-size: 12px; padding: 2px 8px; margin-left: 4px; }
.npc-qs { display: flex; flex-wrap: wrap; gap: 5px; padding: 8px 12px 10px; border-top: 1px solid var(--line); }
.npc-ask { background: rgba(201,164,92,.10); border: 1px solid var(--line); border-radius: 14px; color: var(--gold-bright); cursor: pointer; min-height: 30px; padding: 0 11px; font: inherit; font-size: 12.5px; }
.npc-ask:hover, .npc-ask:focus-visible, .npc-story:focus-visible { background: rgba(201,164,92,.25); }
@media (min-width: 901px) { .npc-dlg { width: min(380px, calc(100vw - 660px)); } } /* between the minimap (left) and the province panel (right) */
@media (max-width: 900px) { .npc-dlg { right: 12px; } }
@media (max-width: 700px), (max-height: 500px) and (max-width: 1000px) { .npc-dlg { left: 6px; right: 6px; width: auto; top: auto; bottom: 8px; max-height: 62vh; } }`;
