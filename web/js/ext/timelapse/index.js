// "Tua nhanh 2010 → nay / Fast-forward 2010 → now": a button on the timeline bar (⏩, after ▶) that sweeps the current
// theme through every year its series has figures for, from 2010, and ends on "now". Each step is the timeline's own
// year change, so the theme crossfades from one year's colours to the next (main.js refreshLens, ~380 ms); a year
// without a figure is never shown or interpolated (video/plan.js seriesYears). A theme without yearly figures (or the
// terrain view) switches to income per capita first. A small card names the theme and the year, with Stop, a sound
// switch and "Video" (ext/video's "the current theme, year by year" source films the same sweep).
// Sound: a soft soundtrack synthesised with WebAudio (sound.js, no audio files), muted unless the Ambient sound setting
// is on (or the card's 🔈 is pressed: a click, so the browser lets it start). Any click elsewhere on the map, a key or
// Esc stops the sweep where it is.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { seriesYears } from "../video/plan.js";
import { createTrack } from "./sound.js";

const STEP_MS = 1150; // per year
const FROM = 2010;
const FALLBACK = "income"; // income per capita (VHLSS): figures from 2010 on (the survey years only)
const HOLD_MS = 1600; // on "now" before the card goes

export function install(app) {
  const tl = app.timeline, turn = document.getElementById("turn");
  if (!tl?.data || !turn) return;
  const series = Object.values(tl.data.series || {});
  const yearsOf = (lens) => {
    const have = new Set(seriesYears(series.find((s) => s.lens === lens?.id)));
    return tl.data.years.filter((y) => y >= FROM && have.has(+y));
  };
  const track = createTrack();
  let timer = 0, years = [], i = 0, running = false, music = false;

  const label = t("Fast-forward {from} → now", { from: FROM });
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "tl-btn tl-lapse";
  btn.textContent = "⏩";
  btn.setAttribute("aria-label", label);
  btn.title = t("{label}: the theme year by year, with smooth transitions", { label });
  btn.setAttribute("aria-pressed", "false");
  (turn.querySelector(".tl-play") || turn.lastElementChild)?.after(btn);

  const card = document.createElement("div");
  card.className = "panel tlx-card";
  card.hidden = true;
  document.body.appendChild(card);

  // Built once per sweep and then only updated: re-rendering each year would drop keyboard focus from its buttons.
  // (No live region of its own: the year bar's label already announces each year.)
  function renderCard() {
    const lens = app.state.lens, y = tl.year;
    if (!card.firstChild) {
      card.innerHTML = `<span class="tlx-k"></span><span class="tlx-lens"></span><b class="tlx-y"></b>`
        + `<span class="tlx-btns"><button type="button" class="tlx-stop">■ ${esc(t("Stop"))}</button>`
        + `<button type="button" class="tlx-snd" aria-label="${esc(t("Soundtrack"))}" title="${esc(t("Soundtrack (synthesised in the browser)"))}"></button>`
        + (app.video ? `<button type="button" class="tlx-vid" title="${esc(t("Download this sweep as a 15-second video"))}">⬇ ${esc(t("Video"))}</button>` : "")
        + `</span>`;
      card.querySelector(".tlx-stop").onclick = () => stop();
      card.querySelector(".tlx-snd").onclick = () => { music = !music; music ? track.start() : track.stop(); renderCard(); };
      const v = card.querySelector(".tlx-vid");
      if (v) v.onclick = () => { stop(); app.video.open(btn); };
    }
    card.querySelector(".tlx-k").textContent = t("Fast-forward {from} → now", { from: years[0] ?? FROM });
    card.querySelector(".tlx-lens").textContent = t(lens?.name || "");
    card.querySelector(".tlx-y").textContent = y == null ? t("Now") : String(y);
    // up to 900 px the card sits just under the status chips (CSS): they wrap onto two rows on a 360 px phone and the
    // card covered the second; on a portrait tablet the bottom centre is taken by the legend and the minimap
    const cond = document.getElementById("conditions"), cr = cond?.getClientRects().length && getComputedStyle(cond).visibility !== "hidden" ? cond.getBoundingClientRect() : null;
    card.style.setProperty("--tlx-top", `${Math.round(cr && cr.height ? cr.bottom : document.getElementById("topbar")?.getBoundingClientRect().bottom || 56) + 8}px`);
    const snd = card.querySelector(".tlx-snd");
    snd.setAttribute("aria-pressed", String(music));
    snd.textContent = music ? "🔊" : "🔈";
  }

  function go(k) {
    i = k;
    const y = k < years.length ? years[k] : null;
    tl.setYear(y, { replace: k > 0, noReplay: true }); // (crossing into 2025 starts the merger replay: not in a sweep)
    if (music) track.step(k, years.length);
    renderCard();
  }
  function start() {
    let lens = app.state.lens;
    if (!yearsOf(lens).length) {
      app.setLens(FALLBACK); // (its values may still be loading: the year steps apply to it when they land)
      lens = { id: FALLBACK };
    }
    years = yearsOf(lens);
    if (!years.length) return;
    running = true;
    music = !!app.atmos?.sound?.on;
    if (music) track.start();
    card.hidden = false;
    btn.setAttribute("aria-pressed", "true");
    btn.textContent = "■";
    go(0);
    clearInterval(timer);
    timer = setInterval(() => {
      if (i + 1 < years.length) go(i + 1);
      else if (i + 1 === years.length) { go(i + 1); clearInterval(timer); timer = setTimeout(() => stop(), HOLD_MS); }
    }, STEP_MS);
    app.emit?.("timelapse", { on: true });
  }
  function stop() {
    if (!running) return;
    running = false;
    clearInterval(timer); clearTimeout(timer);
    track.stop();
    if (card.contains(document.activeElement)) btn.focus({ preventScroll: true }); // (Stop from the keyboard: focus stays near)
    card.hidden = true;
    btn.setAttribute("aria-pressed", "false");
    btn.textContent = "⏩";
    app.emit?.("timelapse", { on: false });
  }
  btn.addEventListener("click", () => (running ? stop() : start()));
  // anything else the user does stops it (the card and the button are the sweep's own controls)
  addEventListener("pointerdown", (e) => { if (running && !card.contains(e.target) && !btn.contains(e.target)) stop(); }, true);
  addEventListener("wheel", () => running && stop(), { capture: true, passive: true });
  app.ui?.esc?.register?.({ id: "timelapse", isOpen: () => running, close: stop, el: card });

  const st = document.createElement("style");
  st.id = "timelapse-style";
  st.textContent = `
#turn.tl .tl-lapse { font-size: 13px; }
.tlx-card { position: fixed; z-index: 18; left: 50%; transform: translateX(-50%); bottom: calc(var(--bottombar-h, 64px) + 70px);
  display: grid; grid-template-columns: auto auto; align-items: center; gap: 2px 14px; padding: 8px 12px; border-radius: 10px; max-width: calc(100vw - 24px); box-sizing: border-box; }
.tlx-card .tlx-k { grid-column: 1 / -1; font: 600 9.5px var(--sans); letter-spacing: .14em; text-transform: uppercase; color: var(--ink-dim); }
.tlx-card .tlx-lens { font-size: 13px; color: var(--ink); max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tlx-card .tlx-y { grid-row: 2 / 4; grid-column: 2; font: 600 30px var(--serif); color: var(--gold-bright); font-variant-numeric: tabular-nums; text-align: right; }
.tlx-card .tlx-btns { display: flex; gap: 6px; }
.tlx-card button { min-height: 28px; border: 1px solid var(--line); border-radius: 6px; background: none; color: var(--gold-bright); cursor: pointer; font: 12px var(--sans); padding: 0 8px; }
.tlx-card button:hover { background: rgba(201,164,92,.15); }
/* phones and portrait tablets: the legend (a sheet on phones) and the minimap take the bottom, so the card sits under
   the status chips (--tlx-top: renderCard) */
@media (max-width: 900px) { .tlx-card { bottom: auto; top: var(--tlx-top, calc(var(--topbar-h) + 50px)); } }`;
  document.head.appendChild(st);
  app.timelapse = { start, stop, get running() { return running; }, get years() { return years; }, track };
}
