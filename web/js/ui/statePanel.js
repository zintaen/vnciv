import { css } from "../color.js";
import { t } from "../i18n.js";
import { esc, kindOf, popShort } from "../format.js";
import { isCapital } from "../world.js";
import { addPhoto } from "../app/photo.js";
import { yieldGrid, amenities, industries, economyRows, latestRows, popLine, growthSpan, showPanel, fullName } from "./infoPanel.js";

// The panel's tab row under the name: "Số liệu" (the figures below) first, then the tabs extensions add, by `order`.
// A tab with `pane(el, idx)` fills the panel's body in place of the figures (the guide); one with `run(idx)` opens
// something else (the data hub's charts or two-province compare) and ends in "›".
const TABS = [];
/** addStateTab({id, order, icon, label, title?, pane?(el, idx), run?(idx)}) → remove(); also adds it to an open panel. */
export function addStateTab(tab) {
  TABS.push(tab);
  TABS.sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
  if (live()) tabRow(cur.panel, cur.idx);
  return () => { const k = TABS.indexOf(tab); if (k >= 0) TABS.splice(k, 1); if (live()) tabRow(cur.panel, cur.idx); };
}
const live = () => !!cur && cur.panel.isConnected && !cur.panel.hidden && cur.panel.dataset.kind === "state";
/** Show tab `id` ("data" = the figures) of the open province panel (false when no province panel or no such tab). */
export function showStateTab(id) {
  const b = live() && cur.panel.querySelector(`.cp-tab[data-tab="${id}"]`);
  if (!b) return false;
  b.click();
  return true;
}
let cur = null; // {panel, idx} of the open province panel
const CSS = `
.cp-tabs { display: flex; flex-wrap: wrap; gap: 5px; padding: 8px 16px 2px; }
.cp-tab { display: inline-flex; align-items: center; gap: 5px; min-height: 30px; padding: 0 10px; font: inherit; font-size: 12.5px; color: var(--gold-bright);
  background: rgba(201,164,92,.08); border: 1px solid var(--line); border-radius: 15px; cursor: pointer; }
.cp-tab:hover, .cp-tab:focus-visible { background: rgba(201,164,92,.22); }
.cp-tab[aria-pressed="true"] { background: rgba(201,164,92,.3); border-color: var(--gold-bright); }
.cp-pane { padding: 6px 16px 4px; }
.cp-pane[hidden], .cp-pane:not([hidden]) ~ .cp-section, .cp-pane:not([hidden]) ~ .cp-foot { display: none; }`;
function tabRow(panel, idx) {
  if (!document.getElementById("cp-tabs-style")) {
    const st = document.createElement("style");
    st.id = "cp-tabs-style";
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  panel.querySelector(".cp-tabs")?.remove();
  panel.querySelector(".cp-pane")?.remove();
  if (!TABS.length) return;
  const row = document.createElement("div");
  row.className = "cp-tabs";
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", t("Province views"));
  const all = [{ id: "data", icon: "", label: t("Figures"), pane: true }, ...TABS];
  row.innerHTML = all.map((x) => `<button type="button" class="cp-tab" data-tab="${esc(x.id)}"${x.pane ? ` aria-pressed="${x.id === "data"}"` : ""}${x.title ? ` title="${esc(x.title)}"` : ""}>${
    x.icon ? `<span aria-hidden="true">${esc(x.icon)}</span> ` : ""}${esc(x.label)}${x.pane ? "" : ' <span aria-hidden="true">›</span>'}</button>`).join("");
  const pane = document.createElement("div");
  pane.className = "cp-pane";
  pane.hidden = true;
  panel.querySelector(".cp-head").after(row, pane);
  row.onclick = (e) => {
    const b = e.target.closest(".cp-tab");
    const tab = b && all.find((x) => x.id === b.dataset.tab);
    if (!tab) return;
    if (!tab.pane) return tab.run?.(idx);
    row.querySelectorAll("[aria-pressed]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    const alt = tab.id !== "data";
    pane.hidden = !alt;
    pane.replaceChildren();
    if (alt) tab.pane(pane, idx);
    panel.scrollTop = 0;
  };
}

/**
 * Opens the panel for province `idx` (index into world.json states / states.json; Vietnam's 34 provinces of 2025).
 * ctx: {w, nation, states (states.json or null), cities, onClose, onPedia, onCity(city)}
 */
export function openStatePanel(idx, ctx) {
  const { w, nation } = ctx;
  const n = nation.nation;
  const geo = w.raw.states[idx] || {};
  // states.json is in the same order as world.json states; fall back to matching by fips.
  let st = ctx.states?.[idx];
  if (st && geo.fips && st.fips && st.fips !== geo.fips) st = ctx.states.find((s) => s.fips === geo.fips);
  st = st || { ...geo };
  const name = st.name || geo.name || t("Province");
  const abbr = st.abbr || geo.abbr || "";
  const count = ctx.states?.length || w.raw.states.length;

  // Its cities: the seats of the former provinces merged into it.
  const cities = (ctx.cities || []).filter((c) => (c.states || []).includes(abbr)).sort((a, b) => (b.population || 0) - (a.population || 0));
  const cityRows = cities.length
    ? `<div class="city-list">${cities
        .map((c) => {
          const multi = c.province_old && c.province_old !== c.name ? `<span class="muted"> · ${esc(c.province_old)}</span>` : "";
          return `<button class="city-row" data-city="${esc(c.id)}" title="${esc(fullName(c))}">
            <span class="cr-name">${isCapital(c) ? "★ " : ""}${esc(c.name)}${multi}</span>
            <span class="cr-pop">${popShort(c.population)}</span><span class="cr-go" aria-hidden="true">›</span></button>`;
        })
        .join("")}</div>`
    : `<p class="muted">${t("No cities in this province's data.")}</p>`;

  const hasEcon = st.population != null || st.yields;
  showPanel({
    kind: "state",
    kindLabel: kindOf(abbr),
    stripe: css(w.stateColor[idx] || [190, 190, 190]),
    title: name,
    sub: Array.isArray(st.former) && st.former.length
      ? (st.former.length > 1 ? t("Merged in July 2025 from {list}", { list: esc(st.former.join(", ")) }) : t("Kept its borders in the July 2025 merger"))
      : esc(abbr),
    headExtra: hasEcon ? popLine(st, growthSpan(st, n)) : "",
    sections: [
      st.yields && { title: t("Yields · rank among provinces"), html: `<div class="yield-grid">${yieldGrid(nation, st.yields, st.ranks, count)}</div>` },
      hasEcon && { title: t("Latest (2025–2026)"), html: `${latestRows(st, n)}<p class="muted" style="font-size:11px;margin:6px 0 0">${t("NSO publishes these only for the 34 provinces. Yearbook 2025 values are preliminary; the 2026 figures are estimates from NSO's monthly reports. VN = NSO's national figure for the same year, where it publishes one.")}</p>` },
      hasEcon && { title: t("Living standards"), html: amenities(st, n, ["hdi"]) },
      hasEcon && { title: t("Economy"), html: economyRows(st, n, ["fdi"]) },
      st.jobs && { title: t("Top industries · where people work"), html: industries(st, nation, 8) },
      { title: t("Cities · former province seats"), html: cityRows },
      !hasEcon && { title: t("Data"), html: `<p class="muted">${t("Province statistics are not in this data build (states.json is missing).")}</p>` },
    ],
    foot: `${t("Source: {src}", { src: esc(t(nation.vintage)) })}${nation.gdp_vintage ? `; GRDP: ${esc(t(nation.gdp_vintage))}` : ""}. ${t("Rates are NSO's own figures for the 34 provinces; totals add up the former provinces. Each figure shows its year and is compared only with Vietnam's figure for the same year.")} ${t("Ranks are among the {n} provinces (1 = largest).", { n: count })} ${esc(t(nation.currency?.note || ""))}`,
    onClose: ctx.onClose,
    onPedia: ctx.onPedia,
    wire(panel) {
      cur = { panel, idx };
      addPhoto(panel, `states:${abbr}`, { name, put: (f) => panel.querySelector(".cp-head")?.append(f) });
      tabRow(panel, idx);
      panel.querySelectorAll("[data-city]").forEach((b) => {
        b.onclick = () => {
          const c = ctx.cities.find((x) => x.id === b.dataset.city);
          if (c) ctx.onCity(c);
        };
      });
    },
  });
}
