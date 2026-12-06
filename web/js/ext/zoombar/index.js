// The zoom indicator (owner, 2026-12-06): the tier the map is at (core/tiers.js: Quốc gia, Vùng, Tỉnh, Thành phố, Phố),
// a scale bar, and − / + buttons that jump one tier out or in (app.zoomStep, as the − and + keys). Above the minimap
// on a desktop, above the bottom row on a phone. Not an opener: it opens nothing.
import { TIERS, tierOf, scaleBar, stepScale } from "../../core/tiers.js";
import { lang } from "../../i18n.js";
import { FLOATING } from "../../app/layout.js";

const vi = lang === "vi";
const name = (i) => (vi ? TIERS[i].vi : TIERS[i].en);

export function install(app) {
  const cam = app.cam;
  if (!cam || !app.zoomStep) return;
  const el = document.createElement("div");
  el.id = "zoombar";
  el.className = "zoombar panel";
  el.setAttribute("role", "group");
  el.setAttribute("aria-label", vi ? "Thu phóng" : "Zoom");
  el.innerHTML = `<button type="button" class="zb-out"><span aria-hidden="true">−</span></button>`
    + `<div class="zb-mid"><span class="zb-tier" aria-live="polite"></span><span class="zb-bar"><i></i><b></b></span></div>`
    + `<button type="button" class="zb-in"><span aria-hidden="true">+</span></button>`;
  document.body.append(el);
  const [out, inn] = [el.querySelector(".zb-out"), el.querySelector(".zb-in")];
  const tierEl = el.querySelector(".zb-tier"), barEl = el.querySelector(".zb-bar i"), lenEl = el.querySelector(".zb-bar b");
  out.addEventListener("click", () => app.zoomStep(-1));
  inn.addEventListener("click", () => app.zoomStep(1));

  let sig = "";
  function show() {
    const s = cam.scale, i = tierOf(s), b = scaleBar(s, 72);
    const canOut = stepScale(cam, -1) != null, canIn = stepScale(cam, 1) != null;
    const k = `${i}|${b.label}|${Math.round(b.px)}|${canOut}|${canIn}`;
    if (k === sig) return;
    sig = k;
    tierEl.textContent = name(i);
    el.dataset.tier = TIERS[i].id;
    barEl.style.width = `${Math.round(b.px)}px`;
    lenEl.textContent = b.label;
    out.disabled = !canOut; inn.disabled = !canIn;
    const tip = (d, j) => (j < 0 || j >= TIERS.length ? "" : `${vi ? (d < 0 ? "Thu nhỏ về" : "Phóng to tới") : d < 0 ? "Zoom out to" : "Zoom in to"} ${name(j)} (${d < 0 ? "−" : "+"})`);
    out.title = tip(-1, i - 1) || (vi ? "Thu nhỏ" : "Zoom out"); inn.title = tip(1, i + 1) || (vi ? "Phóng to" : "Zoom in");
    out.setAttribute("aria-label", out.title); inn.setAttribute("aria-label", inn.title);
  }
  // placed over the minimap (desktop) or the bottom row (phone), whichever shows; while a panel, a dock, a sheet or a
  // story card or any other floating box (layout.js FLOATING: the attribution chip, a toast…) covers that spot (at 1024 px a left dock is a sheet over the map and the minimap under it) it moves to
  // the first free one of: the bottom right over the bottom row, the bottom left, the top right under the top bar (and its chips);
  // with none free it steps out (hidden; the − and + keys still work). Again on a resize and whenever the page's panels
  // change (a class, hidden or style change outside the bar, at most every 50 ms). (regress: no visible overlay overlaps)
  const OVER = `${FLOATING}, .app-dock, .app-sheet, .jr-card`;
  const shown = (o) => { const cs = getComputedStyle(o); return cs.display !== "none" && cs.visibility !== "hidden" && +cs.opacity > 0; };
  const px = (v) => (v == null ? "" : `${Math.round(v)}px`);
  // → the shown panels the bar overlaps (none: a free spot), or [null] when the bar runs off the screen
  function hits() {
    const b = el.getBoundingClientRect();
    if (b.top < 0 || b.left < 0 || b.right > innerWidth || b.bottom > innerHeight) return [null];
    return [...document.querySelectorAll(OVER)].filter((o) => {
      if (o === el || el.contains(o) || o.contains(el)) return false;
      const a = o.getBoundingClientRect();
      return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2 && shown(o);
    });
  }
  function place() {
    for (const o of document.querySelectorAll(OVER)) if (o !== el) ro.observe(o); // (a fixed box growing as its data lands: no body resize; observing twice is a no-op)
    const mm = document.getElementById("minimap-wrap")?.getBoundingClientRect(), row = document.getElementById("dock-row")?.getBoundingClientRect();
    const bottom = row && row.height ? innerHeight - row.top + 8 : 72, top = (document.getElementById("topbar")?.getBoundingClientRect().bottom || 48) + 8;
    const spots = [{ right: 8, bottom }, { left: 12, bottom: 12 }, { right: 8, top }];
    if (mm && mm.height > 0) spots.unshift({ left: mm.left, bottom: innerHeight - mm.top + 8 }); // (a fixed element: hidden, an empty box)
    el.style.display = "";
    for (const sp of spots) {
      for (let k = 0; k < 3; k++) { // (the top spot slides down past the chips under the top bar)
        Object.assign(el.style, { left: px(sp.left), right: px(sp.right), top: px(sp.top), bottom: px(sp.bottom) });
        const h = hits();
        if (!h.length) return;
        if (sp.top == null || h[0] === null) break;
        sp.top = Math.max(...h.map((o) => o.getBoundingClientRect().bottom)) + 8;
      }
    }
    el.style.display = "none";
  }
  let queued = 0;
  // (a timer, not a frame: a page change while the window is unfocused must not wake the frame loop; regress 130)
  // (none while a view covers the map, the role-play: its DOM changes would re-place a bar no one sees; once it goes, once)
  const soon = () => { if (!app.motion?.paused?.()) queued ||= setTimeout(() => { queued = 0; place(); }, 50); };
  app.motion?.releasable?.({ id: "zoombar", release: () => { clearTimeout(queued); queued = 0; return false; }, restore: () => { const t = () => (app.motion.paused() ? setTimeout(t, 100) : soon()); t(); } }); // (restore runs before the cover's end is final)
  app.on("camera", show);
  addEventListener("resize", soon);
  // a dock or a sheet sliding or growing into place moves no class: the end of its transition or animation re-places too
  const moved = (e) => { if (!el.contains(e.target)) soon(); };
  addEventListener("transitionend", moved, true);
  addEventListener("animationend", moved, true);
  const ro = new ResizeObserver(soon);
  ro.observe(document.body);
  new MutationObserver((ms) => { if (ms.some((m) => !el.contains(m.target))) soon(); })
    .observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "hidden", "style"] });
  show(); place();
  app.zoombar = { el, show };
}
