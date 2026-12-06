// The zoom indicator (owner, 2026-12-06): the tier the map is at (core/tiers.js: Quốc gia, Vùng, Tỉnh, Thành phố, Phố),
// a scale bar, and − / + buttons that jump one tier out or in (app.zoomStep, as the − and + keys). Above the minimap
// on a desktop, above the bottom row on a phone. Not an opener: it opens nothing.
import { TIERS, tierOf, scaleBar, stepScale } from "../../core/tiers.js";
import { lang } from "../../i18n.js";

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
  // placed over the minimap (desktop) or the bottom row (phone), whichever shows; again on a resize
  function place() {
    const mm = document.getElementById("minimap-wrap"), row = document.getElementById("dock-row");
    const r = mm?.getBoundingClientRect(); // (a fixed element: no offsetParent; hidden, an empty box)
    if (r && r.height > 0) { el.style.left = `${Math.round(r.left)}px`; el.style.right = ""; el.style.bottom = `${Math.round(innerHeight - r.top + 8)}px`; return; }
    const q = row?.getBoundingClientRect();
    el.style.left = ""; el.style.right = "8px"; el.style.bottom = `${Math.round(q && q.height ? innerHeight - q.top + 8 : 72)}px`;
  }
  app.on("camera", show);
  addEventListener("resize", place);
  new ResizeObserver(place).observe(document.body);
  show(); place();
  app.zoombar = { el, show };
}
