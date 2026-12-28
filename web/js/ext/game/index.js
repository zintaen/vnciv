// "Nhập vai / Role-play" (phase G0): a game mode, separate from the 3D view. This file is all the atlas loads at start
// (the menu item, and later the "N exploring" chip): three.js, the city data and the mode's code come only when the
// mode opens (./mode.js). The chip asks the Worker for the aggregated count once the first screen has settled (not
// before 6 s after load, in idle time), then every 60 s while the page is shown and focused; a host without the API
// (GitHub Pages, `pipeline serve`) answers with no JSON and the chip never appears. The count has no identities: a
// total, a number per city room and a number per home province (dots on the map).
import { t } from "../../i18n.js";
import { int, esc } from "../../format.js";
import { setSimWorker } from "../../core/simclient.js";
import { setAreaWorker, setCountryWorker, setDetailWorker, setPlanWorker } from "./detail/spawn.js";
import { ONLINE, apiHost } from "./online.js";
import { touchOnly } from "../../core/touch.js";

// the shared traffic sim runs in a module worker (an entry module starts it: tools/build.py gives entries worker URLs)
setSimWorker(() => new Worker(new URL("../../core/simworker.js", import.meta.url), { type: "module" }));
// C14: the street tiles' planner (detail/worker.js), started the same way
setDetailWorker(() => new Worker(new URL("./detail/worker.js", import.meta.url), { type: "module" }));
setPlanWorker(() => new Worker(new URL("./planworker.js", import.meta.url), { type: "module" }));
setCountryWorker(() => new Worker(new URL("./countryworker.js", import.meta.url), { type: "module" }));
setAreaWorker(() => new Worker(new URL("./farworker.js", import.meta.url), { type: "module" }));

const CSS = `
.gm-chip .cond-btn b { color: var(--gold-bright, #f0c040); }
.gm-chip .cond-more { min-width: 200px; }
.gm-chip ul { margin: 4px 0 8px; padding: 0 0 0 16px; font-size: 12px; }
`;

export function install(app) {
  let mode = null, counts = null, dots = [], loadingMode = null;
  const no = () => touchOnly() && (app.ui?.toast?.(t("The 3D mode is for computers: it needs a keyboard and a mouse. The map works here as before.")), true);
  function open(opts) {
    if (no()) return Promise.resolve();
    loadingMode ||= import("./mode.js").then((m) => (mode = m));
    return loadingMode.then((m) => m.open(app, { counts, ...opts })).catch((err) => { loadingMode = null; console.error("game: the mode did not load", err); if (!opts?.under) app.ui?.toast?.(t("The role-play mode could not load. Check the connection and try again.")); }); // (under: built unseen, nobody asked yet)
  }
  app.ui?.addTopButton?.({ id: "btn-game", menu: true, section: "map", icon: "🎮", label: t("Role-play (game)"),
    title: ONLINE ? t("Nhập vai: walk a 3D city built from open data, meet other explorers (Esc leaves)") : t("Nhập vai: walk a 3D city built from open data (Esc leaves)"), onClick: () => {
      if (no()) return;
      const c = app.twofive?.street?.id;
      app.twofive?.closeStreet?.(false);
      if (typeof location !== "undefined" && !/[?&](?:embed|overlay)=1\b/.test(location.search)) {
        location.assign(c ? `/travel#game=${encodeURIComponent(c)}` : "/travel");
        return;
      }
      open(c ? { city: c } : undefined);
    } }); // (from the 3D street view, A1: the mode opens on `/travel` where the player last was; in-page overlay stays available for embed/open())
  app.game = { open, get mode() { return mode; }, get counts() { return counts; } };
  // a link with game=<scene id> (#…&game=hn) opens the mode in that scene (an unknown id: the picker); so does Forward onto a game entry
  const fromLink = () => { const m = /[#&]game=([a-z0-9][a-z0-9-]{1,39})(?:&|$)/.exec(location.hash); if (m && !mode?.isOpen?.()) app.game.opened = open({ city: m[1] }); }; // (opened: main.js waits for it before the map's data)
  if (typeof location !== "undefined") { fromLink(); addEventListener("popstate", fromLink); addEventListener("hashchange", fromLink); }

  // --- the presence chip and province dots ----------------------------------------------------------------------------
  // only where the Worker runs and the switch is on (online.js); never in an embed
  if (!apiHost() || new URLSearchParams(location.search).has("embed")) return;
  let chip = null, timer = 0, dead = false;
  async function poll() {
    if (dead || document.hidden) return;
    try {
      const res = await fetch(new URL("api/presence/count", document.baseURI), { credentials: "omit" });
      if (!(res.headers.get("Content-Type") || "").includes("application/json")) { dead = true; return; }
      counts = await res.json();
      render();
    } catch { /* offline: try at the next tick */ }
  }
  function render() {
    const n = counts?.total | 0;
    if (!chip && n > 0) {
      const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
      chip = document.createElement("div");
      chip.className = "panel cond-chip gm-chip";
      (document.getElementById("conditions") || document.body).appendChild(chip);
    }
    if (chip) {
      chip.hidden = n <= 0;
      const top = Object.entries(counts.provinces || {}).sort((a, b) => b[1] - a[1]).slice(0, 5);
      const name = (abbr) => app.data.states.find((s) => s.abbr === abbr)?.name || abbr;
      const open0 = chip.querySelector(".cond-btn")?.getAttribute("aria-expanded") === "true";
      chip.innerHTML = `<button type="button" class="cond-btn" aria-expanded="${open0}" title="${esc(t("Players in the role-play mode right now (no names: a count per home province)"))}">👥 <b>${int(n)}</b> ${esc(t("exploring"))}</button>`
        + `<div class="cond-more"${open0 ? "" : " hidden"}><div class="muted">${esc(t("Home provinces of the explorers online"))}</div><ul>${top.map(([a, c]) => `<li>${esc(name(a))}: ${int(c)}</li>`).join("")}</ul></div>`; // (no 🎮 button here: the top bar's is the one way in)
    }
    placeDots();
    app.requestDraw?.();
  }
  async function placeDots() {
    const prov = counts?.provinces || {};
    if (!Object.keys(prov).length) { dots = []; return; }
    const { centreOf } = await import("../npc/lines.js");
    const D = { states: app.data.states, raw: app.w.raw, grid: app.w.grid };
    dots = Object.entries(prov).map(([abbr, c]) => {
      const idx = app.data.states.findIndex((s) => s.abbr === abbr), at = idx >= 0 ? centreOf(D, idx) : null;
      return at && { x: at[0], y: at[1], c };
    }).filter(Boolean);
    app.requestDraw?.();
  }
  // a motion item that never asks for frames: drawn on whatever frame the map draws
  app.motion?.register?.({
    id: "game-dots", z: 97, active: () => false,
    draw(ctx, cam, _a, f) {
      if (!dots.length) return;
      ctx.save();
      ctx.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
      for (const d of dots) {
        const [x, y] = cam.toScreen(d.x, d.y), r = 4 + Math.min(10, Math.sqrt(d.c) * 2.2);
        ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832);
        ctx.fillStyle = "#f0c04099"; ctx.fill();
        ctx.lineWidth = 1.5; ctx.strokeStyle = "#fff8e6"; ctx.stroke();
      }
      ctx.restore();
    },
  });
  const start = () => setTimeout(() => (window.requestIdleCallback || setTimeout)(() => { poll(); timer = setInterval(() => { if (document.hasFocus()) poll(); }, 60e3); }), 6000);
  if (document.readyState === "complete") start(); else addEventListener("load", start, { once: true });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && timer) poll(); });
}
